export type CardBrand = 'visa' | 'mastercard' | 'amex' | 'discover' | 'unknown';

/**
 * Algoritmo de Luhn para validación previa de números de tarjeta en el cliente.
 */
export function validateLuhn(cardNumber: string): boolean {
  const digits = cardNumber.replace(/\D/g, '');
  if (!digits || digits.length < 13 || digits.length > 19) return false;

  let sum = 0;
  let shouldDouble = false;

  for (let i = digits.length - 1; i >= 0; i--) {
    let digit = parseInt(digits.charAt(i), 10);

    if (shouldDouble) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }

    sum += digit;
    shouldDouble = !shouldDouble;
  }

  return sum % 10 === 0;
}

/**
 * Detección en vivo de la franquicia bancaria (BIN) a partir de los primeros dígitos del PAN.
 */
export function detectCardBrand(cardNumber: string): CardBrand {
  const clean = cardNumber.replace(/\D/g, '');
  if (!clean) return 'unknown';

  if (/^4/.test(clean)) return 'visa';
  if (/^(5[1-5]|222[1-9]|22[3-9]|2[3-6]|27[0-1]|2720)/.test(clean)) return 'mastercard';
  if (/^3[47]/.test(clean)) return 'amex';
  if (/^(6011|65|64[4-9])/.test(clean)) return 'discover';

  return 'unknown';
}

/**
 * Formatea dinámicamente el número de tarjeta añadiendo espaciado visual.
 */
export function formatCardNumber(value: string): string {
  const digits = value.replace(/\D/g, '').slice(0, 19);
  const brand = detectCardBrand(digits);

  if (brand === 'amex') {
    // Formato Amex: 4 - 6 - 5 dígitos (ej. 3782 822463 81005)
    const part1 = digits.slice(0, 4);
    const part2 = digits.slice(4, 10);
    const part3 = digits.slice(10, 15);
    return [part1, part2, part3].filter(Boolean).join(' ');
  }

  // Formato estándar: grupos de 4 dígitos (ej. 4242 4242 4242 4242)
  return digits.match(/.{1,4}/g)?.join(' ') || digits;
}

/**
 * Formatea la fecha de vencimiento en formato MM/YY.
 */
export function formatExpiryDate(value: string): string {
  const digits = value.replace(/\D/g, '').slice(0, 4);
  if (digits.length >= 2) {
    const month = parseInt(digits.slice(0, 2), 10);
    const validMonth = Math.min(Math.max(month, 1), 12).toString().padStart(2, '0');
    const year = digits.slice(2);
    return year ? `${validMonth}/${year}` : validMonth;
  }
  return digits;
}
