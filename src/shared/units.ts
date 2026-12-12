import Decimal from 'decimal.js';
import { MoneyDecimal, toDecimal, type DecimalInput } from './money';

/**
 * Automotive unit conversions and derived engineering ratios.
 * Strictly preserves distinction between metric cv (PS) and mechanical hp,
 * kgfm and Nm, and never mixes incompatible fuel/efficiency cycles.
 */

export type PowerUnit = 'cv' | 'hp' | 'kW';
export type TorqueUnit = 'kgfm' | 'Nm';
export type ConsumptionUnit = 'km/l' | 'kWh/100km';
export type FuelType = 'gasoline' | 'ethanol' | 'flex' | 'diesel' | 'electric' | 'hybrid';

// Exact physical conversion factors (DIN/ISO)
const HP_TO_CV = new MoneyDecimal('1.0138696654'); // 1 mechanical hp = 1.01387 metric cv
const KW_TO_CV = new MoneyDecimal('1.3596216173'); // 1 kW = 1.35962 metric cv
const KGFM_TO_NM = new MoneyDecimal('9.80665'); // exact standard gravity g_n

export function normalizePowerToCv(value: DecimalInput, unit: PowerUnit): Decimal {
  const d = toDecimal(value);
  if (d.lte(0)) throw new RangeError('Power must be strictly positive');
  if (unit === 'cv') return d;
  if (unit === 'hp') return d.mul(HP_TO_CV);
  return d.mul(KW_TO_CV);
}

export function normalizeTorqueToNm(value: DecimalInput, unit: TorqueUnit): Decimal {
  const d = toDecimal(value);
  if (d.lte(0)) throw new RangeError('Torque must be strictly positive');
  if (unit === 'Nm') return d;
  return d.mul(KGFM_TO_NM);
}

export function normalizeTorqueToKgfm(value: DecimalInput, unit: TorqueUnit): Decimal {
  const d = toDecimal(value);
  if (d.lte(0)) throw new RangeError('Torque must be strictly positive');
  if (unit === 'kgfm') return d;
  return d.div(KGFM_TO_NM);
}

/** Weight-to-power ratio in kg/cv (lower is faster). Returns null if inputs missing or <= 0. */
export function computeWeightToPowerKgPerCv(
  curbWeightKg: DecimalInput | null | undefined,
  powerCv: DecimalInput | null | undefined,
): string | null {
  if (curbWeightKg == null || powerCv == null) return null;
  const w = toDecimal(curbWeightKg);
  const p = toDecimal(powerCv);
  if (w.lte(0) || p.lte(0)) return null;
  return w.div(p).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);
}

/** Specific power in cv/L. Returns null if displacement <= 0 (e.g., EV) or missing. */
export function computeSpecificPowerCvPerLiter(
  powerCv: DecimalInput | null | undefined,
  displacementCc: DecimalInput | null | undefined,
): string | null {
  if (powerCv == null || displacementCc == null) return null;
  const p = toDecimal(powerCv);
  const cc = toDecimal(displacementCc);
  if (p.lte(0) || cc.lte(0)) return null;
  const liters = cc.div(1000);
  return p.div(liters).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);
}

/** Specific torque in Nm/L. Returns null if displacement <= 0 or missing. */
export function computeSpecificTorqueNmPerLiter(
  torqueNm: DecimalInput | null | undefined,
  displacementCc: DecimalInput | null | undefined,
): string | null {
  if (torqueNm == null || displacementCc == null) return null;
  const t = toDecimal(torqueNm);
  const cc = toDecimal(displacementCc);
  if (t.lte(0) || cc.lte(0)) return null;
  const liters = cc.div(1000);
  return t.div(liters).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);
}

/** Cost per metric horsepower (R$/cv) requiring FIPE price and power of the exact same canonical identity. */
export function computeCostPerCvBrl(
  fipePriceBrl: DecimalInput | null | undefined,
  powerCv: DecimalInput | null | undefined,
): string | null {
  if (fipePriceBrl == null || powerCv == null) return null;
  const price = toDecimal(fipePriceBrl);
  const p = toDecimal(powerCv);
  if (price.lte(0) || p.lte(0)) return null;
  return price.div(p).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);
}

/** Percentage variation ((final / initial) - 1) * 100 for positive base; null if base <= 0. */
export function computePercentageVariation(
  initialValue: DecimalInput | null | undefined,
  finalValue: DecimalInput | null | undefined,
): string | null {
  if (initialValue == null || finalValue == null) return null;
  const a = toDecimal(initialValue);
  const b = toDecimal(finalValue);
  if (a.lte(0)) return null;
  return b.div(a).minus(1).mul(100).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);
}
