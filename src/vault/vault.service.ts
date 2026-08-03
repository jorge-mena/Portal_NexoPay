import { Injectable, Logger, BadRequestException, ConflictException, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../core/database/prisma.service';
import { CardBrand } from '@prisma/client';
import { createHmac, randomUUID } from 'crypto';

/**
 * ============================================================================
 * TARJETAS DE PRUEBA SIMULADAS (Stripe Test Card Pattern)
 * ============================================================================
 *
 * Comportamiento determinístico basado en los últimos 4 dígitos (last4):
 *
 * | Número completo          | Last4  | Brand      | Comportamiento                       |
 * |--------------------------|--------|------------|--------------------------------------|
 * | 4242 4242 4242 4242      | 4242   | Visa       | ✅ Siempre aprobada                  |
 * | 4000 0000 0000 0002      | 0002   | Visa       | ❌ Rechazada: fondos insuficientes    |
 * | 4000 0000 0000 0069      | 0069   | Visa       | ❌ Rechazada: tarjeta vencida         |
 * | 4000 0000 0000 0127      | 0127   | Visa       | ❌ Rechazada: CVV incorrecto          |
 * | 5555 5555 5555 4444      | 4444   | Mastercard | ✅ Siempre aprobada                  |
 * | 3782 8224 6310 005       | 0005   | Amex       | ✅ Siempre aprobada                  |
 * | 4000 0000 0000 9995      | 9995   | Visa       | ❌ Rechazada: riesgo de fraude        |
 *
 * Todas las demás tarjetas con un número Luhn-válido se tratan como aprobadas.
 */

/**
 * Mapa de tarjetas de prueba: last4 → motivo de rechazo simulado.
 * Si una tarjeta no aparece en este mapa, se considera aprobada.
 */
export const TEST_CARD_REJECTIONS: Record<string, string> = {
  '0002': 'insufficient_funds',
  '0069': 'expired_card',
  '0127': 'incorrect_cvv',
  '9995': 'fraud_risk',
};

@Injectable()
export class VaultService implements OnModuleInit {
  private readonly logger = new Logger(VaultService.name);
  private fingerprintSecret: string;

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Valida que el secreto de fingerprint esté configurado al iniciar el módulo.
   * Sin este secreto, el servicio NO puede operar de forma segura.
   */
  onModuleInit() {
    const secret = process.env.VAULT_FINGERPRINT_SECRET;
    if (!secret || secret.length < 32) {
      throw new Error(
        'VAULT_FINGERPRINT_SECRET no está configurado o es demasiado corto (mín. 32 caracteres). '
        + 'El Vault no puede operar sin este secreto.',
      );
    }
    this.fingerprintSecret = secret;
    this.logger.log('[VAULT] Fingerprint secret cargado correctamente');
  }

  /**
   * Tokeniza una tarjeta de crédito/débito.
   *
   * FLUJO:
   * 1. Valida el número con el algoritmo de Luhn
   * 2. Deriva la marca (brand) del BIN/prefijo
   * 3. Genera un fingerprint HMAC-SHA256(PAN, VAULT_FINGERPRINT_SECRET)
   * 4. Genera un token opaco (tok_ + UUID)
   * 5. Persiste SOLO datos no sensibles (token, last4, brand, expMonth, expYear, fingerprint)
   * 6. DESCARTA inmediatamente el PAN y CVV de memoria
   *
   * @returns PaymentMethod creado (sin PAN ni CVV)
   */
  async tokenizeCard(
    customerId: string,
    pan: string,
    expMonth: number,
    expYear: number,
    _cvv: string, // Prefijo _ indica que NO se persiste — solo se usa para validaciones futuras en memoria
  ) {
    // -----------------------------------------------------------------------
    // PASO 1: Validación del algoritmo de Luhn
    // -----------------------------------------------------------------------
    if (!this.isValidLuhn(pan)) {
      throw new BadRequestException('Número de tarjeta inválido: no pasa la validación de Luhn');
    }

    // -----------------------------------------------------------------------
    // PASO 2: Derivar la marca (Brand) del BIN/prefijo
    // -----------------------------------------------------------------------
    const brand = this.detectCardBrand(pan);

    // -----------------------------------------------------------------------
    // PASO 3: Extraer last4 y generar fingerprint SHA-256 irreversible
    // -----------------------------------------------------------------------
    const last4 = pan.slice(-4);
    // HMAC-SHA256 con secreto de entorno — resistente a rainbow tables
    // sobre el espacio reducido de PANs Luhn-válidos (~10^10 combinaciones)
    const fingerprint = createHmac('sha256', this.fingerprintSecret)
      .update(pan)
      .digest('hex');

    // -----------------------------------------------------------------------
    // PASO 4: Verificar si la tarjeta ya fue registrada para este cliente
    // (detección de duplicados por fingerprint)
    // -----------------------------------------------------------------------
    const existingMethod = await this.prisma.paymentMethod.findFirst({
      where: {
        customerId,
        fingerprint,
      },
    });

    if (existingMethod) {
      throw new ConflictException({
        statusCode: 409,
        message: 'Esta tarjeta ya ha sido registrada para este cliente',
        existingToken: existingMethod.token,
      });
    }

    // -----------------------------------------------------------------------
    // PASO 5: Generar token opaco
    // -----------------------------------------------------------------------
    const token = `tok_${randomUUID().replace(/-/g, '')}`;

    // -----------------------------------------------------------------------
    // PASO 6: Verificar que el customer exista
    // -----------------------------------------------------------------------
    const customer = await this.prisma.customer.findUnique({
      where: { id: customerId },
    });

    if (!customer) {
      throw new BadRequestException(`Customer con ID ${customerId} no encontrado`);
    }

    // -----------------------------------------------------------------------
    // PASO 7: Persistir SOLO datos no sensibles
    // -----------------------------------------------------------------------
    const isFirstMethod = (await this.prisma.paymentMethod.count({
      where: { customerId },
    })) === 0;

    const paymentMethod = await this.prisma.paymentMethod.create({
      data: {
        customerId,
        token,
        last4,
        brand,
        expMonth,
        expYear,
        fingerprint,
        isDefault: isFirstMethod, // Primera tarjeta del cliente es default automáticamente
      },
    });

    // -----------------------------------------------------------------------
    // SEGURIDAD: El PAN y CVV NUNCA se loguean. Solo logeamos datos tokenizados.
    // -----------------------------------------------------------------------
    this.logger.log(
      `[TOKENIZE] Tarjeta tokenizada exitosamente: token=${token}, brand=${brand}, last4=****${last4}, fingerprint=${fingerprint.substring(0, 12)}...`,
    );

    return paymentMethod;
  }

  /**
   * Consulta el comportamiento simulado de una tarjeta de prueba.
   * Devuelve el motivo de rechazo si la tarjeta es de prueba, o null si es aprobada.
   */
  getTestCardRejection(last4: string): string | null {
    return TEST_CARD_REJECTIONS[last4] || null;
  }

  /**
   * Algoritmo de Luhn — Validación del checksum del PAN.
   *
   * Pasos:
   * 1. Se recorre el número de derecha a izquierda
   * 2. Se duplican los dígitos en posiciones alternas (desde el penúltimo)
   * 3. Si el dígito duplicado es >= 10, se restan 9
   * 4. Se suman todos los dígitos
   * 5. Si la suma total es divisible entre 10, el número es válido
   */
  private isValidLuhn(pan: string): boolean {
    const digits = pan.split('').map(Number);
    let sum = 0;

    for (let i = digits.length - 1; i >= 0; i--) {
      let digit = digits[i];
      // Posición impar desde la derecha (0-indexed desde el final): duplicar
      if ((digits.length - 1 - i) % 2 === 1) {
        digit *= 2;
        if (digit > 9) {
          digit -= 9;
        }
      }
      sum += digit;
    }

    return sum % 10 === 0;
  }

  /**
   * Detecta la marca de la tarjeta basándose en el BIN (Bank Identification Number).
   *
   * Reglas de detección por prefijo:
   * - Visa: Empieza con 4
   * - Mastercard: Empieza con 51-55 o 2221-2720
   * - American Express: Empieza con 34 o 37
   * - Discover: Empieza con 6011 o 65
   */
  private detectCardBrand(pan: string): CardBrand {
    if (/^4/.test(pan)) return CardBrand.VISA;

    const mc2 = parseInt(pan.substring(0, 2), 10);
    const mc4 = parseInt(pan.substring(0, 4), 10);
    if ((mc2 >= 51 && mc2 <= 55) || (mc4 >= 2221 && mc4 <= 2720)) {
      return CardBrand.MASTERCARD;
    }

    if (/^3[47]/.test(pan)) return CardBrand.AMEX;

    if (/^6011/.test(pan) || /^65/.test(pan)) return CardBrand.DISCOVER;

    return CardBrand.UNKNOWN;
  }
}
