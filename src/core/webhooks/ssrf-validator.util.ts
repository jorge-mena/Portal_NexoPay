import { BadRequestException } from '@nestjs/common';
import * as dns from 'dns/promises';
import * as net from 'net';

export class SsrfValidatorUtil {
  /**
   * Previene ataques de SSRF (Server-Side Request Forgery) y DNS Rebinding.
   * Valida protocolo HTTPS y verifica que el destino no pertenezca a direcciones IP privadas, loopback o link-local.
   */
  static async validateUrl(targetUrl: string): Promise<string> {
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(targetUrl);
    } catch {
      throw new BadRequestException(`URL de Webhook inválida: ${targetUrl}`);
    }

    const allowHttp = process.env.ALLOW_HTTP_WEBHOOKS === 'true';

    if (!allowHttp && parsedUrl.protocol !== 'https:') {
      throw new BadRequestException(
        `Seguridad Webhook: Solo se permiten URLs bajo el protocolo HTTPS (${targetUrl})`,
      );
    }

    const hostname = parsedUrl.hostname;

    // 1. Si la URL incluye una dirección IP directamente (ej: 127.0.0.1 o 10.0.0.1)
    if (net.isIP(hostname)) {
      this.assertPublicIp(hostname);
      return targetUrl;
    }

    // 2. DNS Resolution & Protección contra DNS Rebinding:
    // Resolvemos el nombre de dominio a su dirección IP real ANTES de iniciar la solicitud HTTP.
    try {
      const addresses = await dns.lookup(hostname, { all: true });

      if (!addresses || addresses.length === 0) {
        throw new BadRequestException(`No se pudo resolver el dominio ${hostname}`);
      }

      for (const record of addresses) {
        this.assertPublicIp(record.address);
      }
    } catch (error: any) {
      if (error instanceof BadRequestException) throw error;
      throw new BadRequestException(
        `Fallo al resolver la IP para validación SSRF del host ${hostname}: ${error?.message}`,
      );
    }

    return targetUrl;
  }

  /**
   * Verifica si una IP es pública o si pertenece a rangos reservados/privados (RFC 1918, Loopback, Link-Local).
   */
  private static assertPublicIp(ip: string): void {
    // IPv4 Loopback (127.0.0.0/8)
    if (ip.startsWith('127.')) {
      throw new BadRequestException(`SSRF Block: Dirección Loopback prohibida (${ip})`);
    }

    // RFC 1918 Private Ranges
    // 10.0.0.0/8
    if (ip.startsWith('10.')) {
      throw new BadRequestException(`SSRF Block: Red privada 10.0.0.0/8 prohibida (${ip})`);
    }

    // 192.168.0.0/16
    if (ip.startsWith('192.168.')) {
      throw new BadRequestException(`SSRF Block: Red privada 192.168.0.0/16 prohibida (${ip})`);
    }

    // 172.16.0.0/12 (172.16.0.0 - 172.31.255.255)
    if (ip.startsWith('172.')) {
      const parts = ip.split('.').map(Number);
      if (parts[1] >= 16 && parts[1] <= 31) {
        throw new BadRequestException(`SSRF Block: Red privada 172.16.0.0/12 prohibida (${ip})`);
      }
    }

    // Link-Local (169.254.0.0/16) - Utilizado por AWS Metadata Endpoints (169.254.169.254)
    if (ip.startsWith('169.254.')) {
      throw new BadRequestException(`SSRF Block: Dirección Link-Local / Metadata AWS prohibida (${ip})`);
    }

    // Localhost / Unspecified
    if (ip === '0.0.0.0' || ip === '::1' || ip === '::') {
      throw new BadRequestException(`SSRF Block: Dirección Unspecified/Localhost prohibida (${ip})`);
    }
  }
}
