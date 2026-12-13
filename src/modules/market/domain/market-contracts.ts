import { z } from 'zod';
import type {
  MarketHistoryPoint,
  MarketHistorySeries,
  MarketPeriod,
  MarketRankingItem,
  MarketRankingMetric,
  MarketRankingPeriod,
} from '@/shared/api-contracts';
import type { Evidence } from '@/shared/provenance';
import { calculateDepreciation } from '@/modules/simulations/domain/depreciation-engine';
import { ALLOWED_FUEL_FILTERS } from '@/modules/catalog/domain/catalog-contracts';

export const MARKET_DISCLAIMER =
  'A Tabela FIPE expressa preços médios anunciados de referência no mercado brasileiro (moeda BRL), não constituindo oferta comercial, avaliação individual do estado do veículo nem previsão futura. Lacunas mensais são preservadas explicitamente como null sem interpolação.';

export const MARKET_MAX_RANKING_LIMIT = 50;
export const MARKET_DEFAULT_RANKING_LIMIT = 20;

export const MarketPeriodSchema = z.enum(['6m', '1y', '3y', '5y', 'max']);
export const MarketRankingMetricSchema = z.enum([
  'top_appreciation',
  'top_depreciation',
  'highest_price',
  'lowest_price',
]);
export const MarketRankingPeriodSchema = z.enum(['1m', '6m', '1y']);

export const MarketHistoryQuerySchema = z.strictObject({
  period: MarketPeriodSchema.default('1y'),
});

export const MarketRankingsQuerySchema = z.strictObject({
  metric: MarketRankingMetricSchema.default('top_depreciation'),
  period: MarketRankingPeriodSchema.default('1y'),
  fuel: z.enum(ALLOWED_FUEL_FILTERS).optional(),
  manufacturer: z
    .string()
    .trim()
    .max(80)
    .regex(/^[a-zA-Z0-9\s._-]+$/, 'Fabricante contém caracteres inválidos.')
    .optional(),
  limit: z.coerce
    .number()
    .int('Limite deve ser inteiro.')
    .min(1, 'Limite mínimo é 1.')
    .max(MARKET_MAX_RANKING_LIMIT, `Limite máximo é ${MARKET_MAX_RANKING_LIMIT}.`)
    .default(MARKET_DEFAULT_RANKING_LIMIT),
});

export type MarketHistoryQueryInput = z.infer<typeof MarketHistoryQuerySchema>;
export type MarketRankingsQueryInput = z.infer<typeof MarketRankingsQuerySchema>;

export interface RawObservedPricePoint {
  referenceMonth: string; // YYYY-MM
  priceBrl: string; // canonical positive BRL string
}

export interface VehicleMarketHistoryRepoRecord {
  vehicleId: string;
  identityLabel: string;
  fipeCode: string | null;
  modelYear: number | null;
  isZeroKm: boolean;
  fuelType: string;
  observedPoints: RawObservedPricePoint[];
  evidence: Evidence[];
  latestReferenceMonth: string | null;
  sourceWindowNote: string;
}

export interface MarketRankingsRepoParams {
  metric: MarketRankingMetric;
  period: MarketRankingPeriod;
  fuel?: string;
  manufacturer?: string;
  limit: number;
}

export interface MarketRankingsRepoResult {
  items: MarketRankingItem[];
  evaluatedCount: number;
  totalActiveCatalogCount: number;
  referenceMonth: string | null;
  baselineMonth: string | null;
}

export interface MarketRepository {
  getVehicleMarketHistory(idOrCanonicalKey: string): Promise<VehicleMarketHistoryRepoRecord | null>;
  getMarketRankings(params: MarketRankingsRepoParams): Promise<MarketRankingsRepoResult>;
}

const PERIOD_WINDOW_MONTHS: Record<MarketPeriod, number | null> = {
  '6m': 6,
  '1y': 12,
  '3y': 36,
  '5y': 60,
  max: null,
};

function monthToIndex(ym: string): number {
  const [yStr, mStr] = ym.split('-');
  return Number(yStr) * 12 + (Number(mStr) - 1);
}

function indexToMonth(idx: number): string {
  const year = Math.floor(idx / 12);
  const month = (idx % 12) + 1;
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}`;
}

export function subtractCalendarMonths(referenceMonth: string, monthsBack: number): string {
  return indexToMonth(monthToIndex(referenceMonth) - monthsBack);
}

/**
 * Slices observed monthly FIPE quotes to the requested window, expands missing calendar months
 * as explicit `{ priceBrl: null, status: 'gap' }`, and computes exact summary statistics via
 * `DepreciationEngine` (`calculateDepreciation`).
 */
export function buildMarketHistorySeries(input: {
  vehicleId: string;
  identityLabel: string;
  fipeCode: string | null;
  modelYear: number | null;
  isZeroKm: boolean;
  fuelType: string;
  periodRequested: MarketPeriod;
  observedPoints: readonly RawObservedPricePoint[];
  evidence: Evidence[];
}): MarketHistorySeries {
  // Deduplicate & sort chronologically ascending
  const byMonth = new Map<string, string>();
  for (const pt of input.observedPoints) {
    byMonth.set(pt.referenceMonth, pt.priceBrl);
  }
  const sortedMonths = [...byMonth.keys()].sort();

  if (sortedMonths.length === 0) {
    return {
      vehicleId: input.vehicleId,
      identityLabel: input.identityLabel,
      fipeCode: input.fipeCode,
      modelYear: input.modelYear,
      isZeroKm: input.isZeroKm,
      fuelType: input.fuelType,
      currency: 'BRL',
      periodRequested: input.periodRequested,
      points: [],
      observedCount: 0,
      gapCount: 0,
      earliestObservedMonth: null,
      latestObservedMonth: null,
      latestPriceBrl: null,
      minObservedPriceBrl: null,
      minObservedMonth: null,
      maxObservedPriceBrl: null,
      maxObservedMonth: null,
      absoluteVariationBrl: null,
      cumulativeVariationPercent: null,
      evidence: input.evidence,
      disclaimer: MARKET_DISCLAIMER,
    };
  }

  const latestMonth = sortedMonths[sortedMonths.length - 1]!;
  const windowSize = PERIOD_WINDOW_MONTHS[input.periodRequested];
  const cutoffMonth =
    windowSize !== null ? subtractCalendarMonths(latestMonth, windowSize - 1) : null;

  const filteredMonths = cutoffMonth
    ? sortedMonths.filter((m) => m >= cutoffMonth)
    : sortedMonths;

  const firstIdx = monthToIndex(filteredMonths[0]!);
  const lastIdx = monthToIndex(filteredMonths[filteredMonths.length - 1]!);

  const contiguousInput: Array<{ referenceMonth: string; priceBrl: string | null }> = [];
  for (let idx = firstIdx; idx <= lastIdx; idx++) {
    const ym = indexToMonth(idx);
    const price = byMonth.get(ym) ?? null;
    contiguousInput.push({ referenceMonth: ym, priceBrl: price });
  }

  const depreciation = calculateDepreciation({
    currency: 'BRL',
    identityLabel: input.identityLabel,
    series: contiguousInput,
  });

  const points: MarketHistoryPoint[] = depreciation.points.map((pt) => ({
    referenceMonth: pt.referenceMonth,
    priceBrl: pt.priceBrl,
    status: pt.status,
  }));

  return {
    vehicleId: input.vehicleId,
    identityLabel: input.identityLabel,
    fipeCode: input.fipeCode,
    modelYear: input.modelYear,
    isZeroKm: input.isZeroKm,
    fuelType: input.fuelType,
    currency: 'BRL',
    periodRequested: input.periodRequested,
    points,
    observedCount: depreciation.observed.observedPointCount,
    gapCount: depreciation.observed.gapPointCount,
    earliestObservedMonth: depreciation.observed.firstObserved?.referenceMonth ?? null,
    latestObservedMonth: depreciation.observed.lastObserved?.referenceMonth ?? null,
    latestPriceBrl: depreciation.observed.lastObserved?.priceBrl ?? null,
    minObservedPriceBrl: depreciation.observed.minObserved?.priceBrl ?? null,
    minObservedMonth: depreciation.observed.minObserved?.referenceMonth ?? null,
    maxObservedPriceBrl: depreciation.observed.maxObserved?.priceBrl ?? null,
    maxObservedMonth: depreciation.observed.maxObserved?.referenceMonth ?? null,
    absoluteVariationBrl: depreciation.observed.cumulativeDeltaBrl,
    cumulativeVariationPercent: depreciation.observed.cumulativeVariationPercent,
    evidence: input.evidence,
    disclaimer: MARKET_DISCLAIMER,
  };
}
