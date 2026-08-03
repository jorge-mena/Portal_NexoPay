import * as crypto from 'crypto';

export interface SignedWebhookPayload {
  headers: {
    'x-nexopay-timestamp': string;
    'x-nexopay-signature': string;
    'Content-Type': string;
  };
  payloadString: string;
}

export class HmacSignerUtil {
  /**
   * Genera el timestamp y la firma criptográfica HMAC-SHA256 para el envío seguro de webhooks.
   * 
   * DOCUMENTACIÓN DE SEGURIDAD PARA EL CLIENTE INTEGRADOR (ANTI-REPLAY ATTACKS):
   * 
   * Para verificar la autenticidad y prevenir ataques de re-transmisión (Replay Attacks):
   * 1. El cliente debe extraer el header 'x-nexopay-timestamp'.
   * 2. Verificar que |current_time - timestamp| <= 300 segundos (5 minutos). Si supera el umbral, descartar la petición.
   * 3. Concatenar string = `${timestamp}.${raw_body_string}`.
   * 4. Calcular HMAC-SHA256 usando la clave secreta provista al registrar el WebhookEndpoint.
   * 5. Comparar la firma calculada con el header 'x-nexopay-signature' usando timingSafeEqual().
   */
  static sign(payload: any, secret: string): SignedWebhookPayload {
    const timestamp = Date.now().toString();
    const payloadString = JSON.stringify(payload);

    // Concatenación anti-replay: timestamp + "." + body
    const signedData = `${timestamp}.${payloadString}`;

    const signature = crypto
      .createHmac('sha256', secret)
      .update(signedData, 'utf8')
      .digest('hex');

    return {
      headers: {
        'x-nexopay-timestamp': timestamp,
        'x-nexopay-signature': signature,
        'Content-Type': 'application/json',
      },
      payloadString,
    };
  }
}
