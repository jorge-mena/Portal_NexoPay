import axios, { AxiosError } from 'axios';

// Cliente HTTP independiente sin cookies de sesión ni credenciales compartidas con el dashboard
const checkoutApi = axios.create({
  baseURL: '', // Utiliza el proxy de Vite en desarrollo (/vault y /payment_intents)
  headers: {
    'Content-Type': 'application/json',
  },
});

export interface TokenizeCardRequest {
  publishableKey: string;
  number: string;
  expMonth: number;
  expYear: number;
  cvv: string;
  holderName: string;
}

export interface TokenizeCardResponse {
  token: string;
  brand: string;
  last4: string;
  expMonth: number;
  expYear: number;
}

export interface PaymentIntentPublicStatus {
  id: string;
  object: string;
  amount: number;
  currency: string;
  status: string; // 'requires_payment_method' | 'requires_confirmation' | 'processing' | 'succeeded' | 'requires_capture' | 'canceled' | 'failed'
  failureReason?: string | null;
  cancellationReason?: string | null;
  statementDescriptor?: string | null;
  updatedAt: string;
}

/**
 * 1. Tokeniza los datos de la tarjeta directamente contra el Vault seguro usando la Publishable Key.
 */
export async function tokenizeCard(data: TokenizeCardRequest): Promise<TokenizeCardResponse> {
  try {
    const response = await checkoutApi.post('/vault/tokens', {
      number: data.number.replace(/\s/g, ''),
      expMonth: data.expMonth,
      expYear: data.expYear,
      cvv: data.cvv,
      holderName: data.holderName,
    }, {
      headers: {
        'x-publishable-key': data.publishableKey,
        'Authorization': `Bearer ${data.publishableKey}`,
      },
    });

    return response.data;
  } catch (error) {
    if (error instanceof AxiosError && error.response) {
      const msg = error.response.data?.message || 'Error al tokenizar la tarjeta';
      throw new Error(Array.isArray(msg) ? msg.join(', ') : msg);
    }
    throw new Error('Fallo de red al conectar con el Vault de tokenización');
  }
}

/**
 * 2. Confirma el PaymentIntent utilizando el token de tarjeta (tok_...) y el client_secret del cobro.
 */
export async function confirmPaymentIntent(
  paymentIntentId: string,
  clientSecret: string,
  paymentMethodToken: string,
): Promise<PaymentIntentPublicStatus> {
  try {
    const response = await checkoutApi.post(
      `/payment_intents/${paymentIntentId}/confirm`,
      {
        paymentMethodToken,
        client_secret: clientSecret,
      },
      {
        headers: {
          'x-client-secret': clientSecret,
        },
      },
    );

    return response.data;
  } catch (error) {
    if (error instanceof AxiosError && error.response) {
      // Manejar respuesta de error 404 u otros códigos de rechazo
      if (error.response.status === 404) {
        throw new Error('Orden de pago no encontrada o credenciales no válidas');
      }
      const msg = error.response.data?.message || 'Error al confirmar la transacción';
      throw new Error(Array.isArray(msg) ? msg.join(', ') : msg);
    }
    throw new Error('No fue posible comunicarse con el servicio de procesamiento');
  }
}

/**
 * 3. Consulta el estado del PaymentIntent por polling autenticado con client_secret.
 */
export async function getPaymentIntentStatus(
  paymentIntentId: string,
  clientSecret: string,
): Promise<PaymentIntentPublicStatus> {
  try {
    const response = await checkoutApi.get(`/payment_intents/${paymentIntentId}`, {
      headers: {
        'x-client-secret': clientSecret,
      },
    });

    return response.data;
  } catch (error) {
    if (error instanceof AxiosError && error.response) {
      if (error.response.status === 404) {
        throw new Error('Orden de pago no encontrada');
      }
      const msg = error.response.data?.message || 'Fallo al verificar estado de la transacción';
      throw new Error(Array.isArray(msg) ? msg.join(', ') : msg);
    }
    throw new Error('Fallo de red al consultar el estado de la transacción');
  }
}
