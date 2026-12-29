/**
 * Canonical integer minor-unit money representation (paise for INR).
 * Money MUST NEVER be represented or calculated as floating-point values.
 */
export type MinorUnits = bigint;

export type CurrencyCode = 'INR';

export interface MoneyValue {
  readonly amountMinor: bigint;
  readonly currencyCode: CurrencyCode;
}

export function createPaise(amount: bigint | number): bigint {
  if (typeof amount === 'number') {
    if (!Number.isSafeInteger(amount)) {
      throw new RangeError(`Money minor unit must be a safe integer, received: ${amount}`);
    }
    return BigInt(amount);
  }
  return amount;
}

export function assertNonNegativePaise(amount: bigint, label = 'amountMinor'): void {
  if (amount < 0n) {
    throw new RangeError(`${label} cannot be negative: ${amount.toString()}`);
  }
}

export function assertPositivePaise(amount: bigint, label = 'amountMinor'): void {
  if (amount <= 0n) {
    throw new RangeError(`${label} must be strictly positive: ${amount.toString()}`);
  }
}

/**
 * Deterministic string-based rupees-to-paise conversion without floating-point arithmetic.
 * Accepts strings like "250", "250.5", "250.50".
 */
export function rupeesStringToPaise(rupees: string): bigint {
  const trimmed = rupees.trim();
  if (!/^-?\d+(\.\d{1,2})?$/.test(trimmed)) {
    throw new Error(`Invalid rupee string format: "${rupees}"`);
  }
  const negative = trimmed.startsWith('-');
  const unsigned = negative ? trimmed.slice(1) : trimmed;
  const [wholePart, fracPart = ''] = unsigned.split('.');
  const paddedFrac = fracPart.padEnd(2, '0');
  const paise = BigInt(wholePart) * 100n + BigInt(paddedFrac);
  return negative ? -paise : paise;
}

export function formatPaiseAsInr(paise: bigint): string {
  const negative = paise < 0n;
  const abs = negative ? -paise : paise;
  const whole = abs / 100n;
  const frac = (abs % 100n).toString().padStart(2, '0');
  return `${negative ? '-' : ''}₹${whole.toString()}.${frac}`;
}
