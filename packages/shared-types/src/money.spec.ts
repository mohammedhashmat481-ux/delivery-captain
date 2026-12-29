import { describe, expect, it } from 'vitest';
import {
  assertNonNegativePaise,
  assertPositivePaise,
  createPaise,
  formatPaiseAsInr,
  rupeesStringToPaise,
} from './money';

describe('money minor-unit helpers (paise)', () => {
  it('converts rupee strings accurately without floating point drift', () => {
    expect(rupeesStringToPaise('250')).toBe(25000n);
    expect(rupeesStringToPaise('19.99')).toBe(1999n);
    expect(rupeesStringToPaise('0.1')).toBe(10n);
    expect(rupeesStringToPaise('2030.00')).toBe(203000n);
    expect(rupeesStringToPaise('-140.50')).toBe(-14050n);
  });

  it('rejects non-integer numbers and malformed strings', () => {
    expect(() => createPaise(12.34)).toThrow(RangeError);
    expect(() => rupeesStringToPaise('12.345')).toThrow();
    expect(() => assertPositivePaise(0n)).toThrow(RangeError);
    expect(() => assertNonNegativePaise(-1n)).toThrow(RangeError);
  });

  it('formats paise into exact INR display strings', () => {
    expect(formatPaiseAsInr(212000n)).toBe('₹2120.00');
    expect(formatPaiseAsInr(5n)).toBe('₹0.05');
    expect(formatPaiseAsInr(-14000n)).toBe('-₹140.00');
  });
});
