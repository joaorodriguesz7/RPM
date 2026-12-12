import Decimal from 'decimal.js';

/**
 * Global precision settings for deterministic financial & automotive calculations.
 * Never use native JS IEEE-754 float as the canonical monetary representation.
 */
export const MoneyDecimal = Decimal.clone({
  precision: 28,
  rounding: Decimal.ROUND_HALF_UP,
  toExpNeg: -9,
  toExpPos: 21,
});

export type DecimalInput = string | number | Decimal;

const DECIMAL_STRING_REGEX = /^-?\d+(?:\.\d+)?$/;

export function toDecimal(value: DecimalInput): Decimal {
  if (value instanceof Decimal) {
    if (!value.isFinite()) throw new RangeError('Non-finite decimal value');
    return new MoneyDecimal(value);
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new RangeError(`Non-finite numeric value: ${value}`);
    return new MoneyDecimal(value.toString());
  }
  const trimmed = value.trim();
  if (!DECIMAL_STRING_REGEX.test(trimmed)) {
    throw new RangeError(`Invalid canonical decimal string: "${value}"`);
  }
  return new MoneyDecimal(trimmed);
}

/**
 * Rounds to 2 decimal places (BRL centavos) using ROUND_HALF_UP and returns canonical string.
 */
export function roundBrl(value: DecimalInput): string {
  const d = toDecimal(value).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  return d.isZero() ? '0.00' : d.toFixed(2);
}

export function roundDecimal(value: DecimalInput, places = 4): string {
  const d = toDecimal(value).toDecimalPlaces(places, Decimal.ROUND_HALF_UP);
  return d.isZero() ? (0).toFixed(places) : d.toFixed(places);
}

export function brlToCents(value: DecimalInput): bigint {
  const rounded = toDecimal(value).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  const centsStr = rounded.mul(100).toFixed(0);
  return BigInt(centsStr);
}

export function centsToBrl(cents: bigint | number): string {
  const b = typeof cents === 'bigint' ? cents : BigInt(Math.trunc(cents));
  const negative = b < 0n;
  const abs = negative ? -b : b;
  const intPart = abs / 100n;
  const decPart = String(abs % 100n).padStart(2, '0');
  return `${negative ? '-' : ''}${intPart}.${decPart}`;
}

export function formatBrlDisplay(canonicalBrl: string): string {
  const d = toDecimal(canonicalBrl).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  const negative = d.isNegative();
  const abs = d.abs();
  const [intPart = '0', decPart = '00'] = abs.toFixed(2).split('.');
  const formattedInt = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${negative ? '-' : ''}R$ ${formattedInt},${decPart}`;
}

export function formatPercentDisplay(percentValue: string, decimals = 2): string {
  const d = toDecimal(percentValue).toDecimalPlaces(decimals, Decimal.ROUND_HALF_UP);
  const formatted = d.toFixed(decimals).replace('.', ',');
  return `${formatted}%`;
}

export const ZERO = new MoneyDecimal(0);
export const ONE = new MoneyDecimal(1);
export const HUNDRED = new MoneyDecimal(100);
