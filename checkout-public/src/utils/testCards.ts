export interface TestCard {
  label: string;
  number: string;
  exp: string;
  cvv: string;
  description: string;
  expectedOutcome: 'success' | 'insufficient_funds' | 'expired' | 'declined';
}

export const TEST_CARDS: TestCard[] = [
  {
    label: 'Éxito (4242)',
    number: '4242 4242 4242 4242',
    exp: '12/28',
    cvv: '123',
    description: 'Transacción aprobada (PaymentIntent SUCCEEDED)',
    expectedOutcome: 'success',
  },
  {
    label: 'Fondos Insuficientes (0002)',
    number: '4000 0000 0000 0002',
    exp: '12/28',
    cvv: '123',
    description: 'Rechazo por saldo insuficiente (INSUFFICIENT_FUNDS)',
    expectedOutcome: 'insufficient_funds',
  },
  {
    label: 'Tarjeta Expirada (0069)',
    number: '4000 0000 0000 0069',
    exp: '01/22',
    cvv: '123',
    description: 'Rechazo por plástico vencido (EXPIRED_CARD)',
    expectedOutcome: 'expired',
  },
  {
    label: 'Tarjeta Declinada (0051)',
    number: '4000 0000 0000 0051',
    exp: '12/28',
    cvv: '123',
    description: 'Rechazo por política de emisor (GENERIC_DECLINE)',
    expectedOutcome: 'declined',
  },
];
