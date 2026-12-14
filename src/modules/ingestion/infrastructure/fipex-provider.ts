import { z } from 'zod';
import { DomainError } from '@/shared/errors';
import type { Evidence } from '@/shared/provenance';
import { tokenizeVersion } from '../domain/matcher';
import {
  extractEngineSignature,
  normalizeFuelType,
  normalizeManufacturerName,
} from '../domain/normalizer';
import type {
  CanonicalFuelType,
  DataSourceRegistration,
  FipeBatchPayload,
  FipeDataProvider,
  FipeFetchOptions,
  FipeHistoryQuery,
  FipeReferencePeriod,
  RawFipePriceRecord,
} from '../domain/ports';
import { safeIngestionFetch, type IngestionFetcher } from './http-client';

const FIPEX_BASE_URL = 'https://api.fipex.com.br/v1';

const FipeXReferencePeriodSchema = z.object({
  id: z.string(),
  month: z.number().int().min(1).max(12),
  year: z.number().int().min(1990).max(2100),
  price_count: z.union([z.string(), z.number()]).optional(),
});

const FipeXReferencePeriodsResponseSchema = z.object({
  data: z.array(FipeXReferencePeriodSchema),
  pagination: z
    .object({
      pages: z.number().int().min(1).optional(),
    })
    .optional(),
});

const FipeXSearchLabelSchema = z.object({
  id: z.string(),
  name: z.string(),
  slug: z.string().optional(),
});

const FipeXSearchResponseSchema = z.object({
  data: z.array(FipeXSearchLabelSchema),
});

const FipeXModelsPageResponseSchema = z.object({
  data: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      slug: z.string().optional(),
      type: z.object({ slug: z.string() }).optional(),
    }),
  ),
  pagination: z
    .object({
      pages: z.number().int().min(1).optional(),
    })
    .optional(),
});

const FipeXYearFuelSchema = z.object({
  model_year: z.number().int().nullable().optional(),
  is_zero_km: z.boolean().optional(),
  fuels: z.array(
    z.object({
      id: z.string(),
      acronym: z.string(),
      name: z.string(),
    }),
  ),
});

const FipeXModelDetailDataSchema = z.object({
  id: z.string(),
  name: z.string(),
  slug: z.string().optional(),
  make: z.object({ id: z.string(), name: z.string(), slug: z.string().optional() }),
  type: z.object({ id: z.string(), name: z.string(), slug: z.string() }),
  year_fuels: z.array(FipeXYearFuelSchema),
});

const FipeXModelDetailSchema = z.object({
  data: FipeXModelDetailDataSchema,
});

type FipeXModelDetail = z.infer<typeof FipeXModelDetailDataSchema>;
type FipeXYearFuel = z.infer<typeof FipeXYearFuelSchema>;
type FipeXSearchLabel = z.infer<typeof FipeXSearchLabelSchema>;

const FipeXLatestPriceItemSchema = z.object({
  price_cents: z.number().int().positive().nullable().optional(),
  market_price_cents: z.number().int().positive().nullable().optional(),
  model_year: z.number().int().nullable().optional(),
  is_zero_km: z.boolean().optional(),
  fipe_code: z.string().nullable().optional(),
  body_type_name: z.string().nullable().optional(),
  model: z
    .object({
      fipe_code: z.string().optional(),
      name: z.string().optional(),
    })
    .optional(),
  make: z.object({ name: z.string().optional() }).optional(),
  fuel: z.object({ name: z.string().optional() }).optional(),
  reference: z
    .object({
      year: z.number().int(),
      month: z.number().int().min(1).max(12),
    })
    .optional(),
});

const FipeXPriceEnvelopeSchema = z.object({
  data: z.union([FipeXLatestPriceItemSchema, z.array(FipeXLatestPriceItemSchema)]),
});

const FipeXHistoryPointSchema = z.object({
  year: z.number().int().min(1980).max(2100),
  month: z.number().int().min(1).max(12),
  market_price_cents: z.number().int().positive().nullable().optional(),
  price_cents: z.number().int().positive().nullable().optional(),
});

const FipeXHistoryResponseSchema = z.object({
  data: z.array(FipeXHistoryPointSchema),
});

export const MATRIX10_FAMILIES = [
  'uno',
  'gol',
  'celta',
  'prisma',
  'civic',
  'corolla',
  'onix',
  'hb20',
  'strada',
  'dolphin',
] as const;

/**
 * Curated Brazilian automotive market preset (~58 popular families across ~16 major automakers).
 * Covers the 10 mandatory homologation families plus high-volume hatches, sedans, SUVs, pickups,
 * hybrids, EVs, and classic Brazilian used-market staples.
 */
export const BR_MARKET_FAMILIES = [
  ...MATRIX10_FAMILIES,
  'polo',
  'virtus',
  't-cross',
  'nivus',
  'saveiro',
  'argo',
  'mobi',
  'cronos',
  'pulse',
  'fastback',
  'toro',
  'tracker',
  'spin',
  'montana',
  's10',
  'creta',
  'kicks',
  'versa',
  'sentra',
  'city',
  'hr-v',
  'fit',
  'corolla cross',
  'yaris',
  'hilux',
  'renegade',
  'compass',
  'kwid',
  'kardian',
  'duster',
  'sandero',
  '208',
  '2008',
  'c3',
  'tiggo 5x',
  'tiggo 7',
  'tiggo 8',
  'song plus',
  'yuan plus',
  'haval h6',
  'ora 03',
  'ranger',
  'maverick',
  'fiesta',
  'ka',
  'fox',
  'palio',
  'corsa',
] as const;

export type FipePresetName = 'matrix10' | 'br-market';

export const FIPEX_PRESETS: Record<FipePresetName, readonly string[]> = {
  matrix10: MATRIX10_FAMILIES,
  'br-market': BR_MARKET_FAMILIES,
};

/**
 * Expected canonical manufacturer slug for short/ambiguous family names so substring search
 * (e.g. "strada" matching Ferrari "Stradale" or "pulse" matching Hyundai "Creta Pulse")
 * never mislabels cross-brand models.
 */
const EXPECTED_BRAND_BY_FAMILY: Record<string, string> = {
  uno: 'fiat',
  strada: 'fiat',
  argo: 'fiat',
  mobi: 'fiat',
  cronos: 'fiat',
  pulse: 'fiat',
  fastback: 'fiat',
  toro: 'fiat',
  palio: 'fiat',
  gol: 'volkswagen',
  polo: 'volkswagen',
  virtus: 'volkswagen',
  't-cross': 'volkswagen',
  nivus: 'volkswagen',
  saveiro: 'volkswagen',
  fox: 'volkswagen',
  celta: 'chevrolet',
  prisma: 'chevrolet',
  onix: 'chevrolet',
  tracker: 'chevrolet',
  spin: 'chevrolet',
  montana: 'chevrolet',
  s10: 'chevrolet',
  corsa: 'chevrolet',
  civic: 'honda',
  city: 'honda',
  'hr-v': 'honda',
  fit: 'honda',
  corolla: 'toyota',
  'corolla cross': 'toyota',
  yaris: 'toyota',
  hilux: 'toyota',
  hb20: 'hyundai',
  creta: 'hyundai',
  dolphin: 'byd',
  'song plus': 'byd',
  'yuan plus': 'byd',
  'haval h6': 'gwm',
  'ora 03': 'gwm',
  renegade: 'jeep',
  compass: 'jeep',
  kwid: 'renault',
  kardian: 'renault',
  duster: 'renault',
  sandero: 'renault',
  kicks: 'nissan',
  versa: 'nissan',
  sentra: 'nissan',
  '208': 'peugeot',
  '2008': 'peugeot',
  c3: 'citroen',
  'tiggo 5x': 'caoa-chery',
  'tiggo 7': 'caoa-chery',
  'tiggo 8': 'caoa-chery',
  ranger: 'ford',
  maverick: 'ford',
  fiesta: 'ford',
  ka: 'ford',
};

export interface CuratedFipeTarget {
  fipeCode?: string | null;
  manufacturer: string;
  model: string;
  versionName: string;
  modelYear: number;
  fuelType?: CanonicalFuelType;
}

export interface FipeXProviderConfig {
  baseUrl?: string;
  fetcher?: IngestionFetcher;
  minDelayMs?: number;
  timeoutMs?: number;
  retries?: number;
  /** Number of most recent year_fuels entries per model (default: 4 -> zero-km + 2027 + 2026 + 2025). */
  yearsPerModel?: number;
  /** Specific curated entries to fetch matching FIPE models/years for real price enrichment. */
  curatedTargets?: readonly CuratedFipeTarget[];
  /** Optional progressive crawl of `/v1/models?limit=50&page=1..N` for incremental catalog scaling. */
  allCarsPages?: number;
  /** When true and `options.families` is omitted, skip default family preset (useful for pure `--all-cars-pages`). */
  skipDefaultFamilies?: boolean;
}

function formatYearMonth(year: number, month: number): string {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}`;
}

function subtractMonths(referenceMonth: string, windowMonths: number): string {
  const [yStr, mStr] = referenceMonth.split('-');
  const year = Number(yStr);
  const month = Number(mStr);
  const totalMonths = year * 12 + (month - 1) - Math.max(0, windowMonths - 1);
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth = (totalMonths % 12) + 1;
  return formatYearMonth(targetYear, targetMonth);
}

function mapFipeXVehicleCategory(typeSlug: string): 'cars' | 'motorcycles' | 'trucks' {
  const lower = typeSlug.toLowerCase();
  if (lower.includes('moto')) return 'motorcycles';
  if (lower.includes('caminh')) return 'trucks';
  return 'cars';
}

function deriveModelFamilyName(fullModelName: string, searchFamily?: string): string {
  if (searchFamily) {
    const trimmed = searchFamily.trim();
    if (trimmed.length > 0) {
      return trimmed
        .split(/\s+/)
        .map((w) => (w.length <= 2 ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1)))
        .join(' ');
    }
  }
  const firstToken = fullModelName.trim().split(/\s+/)[0];
  return firstToken || fullModelName.trim();
}

function tokenOverlapScore(queryText: string, candidateText: string): number {
  const a = tokenizeVersion(queryText);
  const b = tokenizeVersion(candidateText);
  if (a.size === 0 || b.size === 0) return 0;
  let shared = 0;
  for (const tok of a) {
    if (b.has(tok)) shared++;
  }
  return shared / Math.max(a.size, b.size);
}

function pickPreferredFuel(
  yf: FipeXYearFuel,
  preferredFuel?: CanonicalFuelType,
  versionNameHint?: string,
): FipeXYearFuel['fuels'][number] | null {
  if (yf.fuels.length === 0) return null;
  if (!preferredFuel || yf.fuels.length === 1) return yf.fuels[0] ?? null;

  for (const fuel of yf.fuels) {
    try {
      const normalized = normalizeFuelType(fuel.name, { versionName: versionNameHint });
      if (normalized === preferredFuel) return fuel;
    } catch {
      // Ignore unrecognized label and try next
    }
  }
  return yf.fuels[0] ?? null;
}

function buildCuratedSearchQueries(target: CuratedFipeTarget): string[] {
  const queries: string[] = [];
  const cleanTokens = target.versionName
    .replace(/[()]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2);
  if (cleanTokens.length >= 2) {
    queries.push(cleanTokens.slice(0, 3).join(' '));
  }
  if (cleanTokens.length >= 1) {
    queries.push(cleanTokens.slice(0, 2).join(' '));
  }
  queries.push(target.model);
  return [...new Set(queries.map((q) => q.trim()).filter((q) => q.length > 0))];
}

/**
 * Concrete adapter implementing `FipeDataProvider` via `https://api.fipex.com.br/v1`.
 * Strictly isolated inside infrastructure so the domain has zero coupling to fipeX.
 */
export class FipeXProvider implements FipeDataProvider {
  readonly providerId = 'fipex-api-v1';
  readonly sourceMetadata: DataSourceRegistration = {
    id: 'fipex-api-v1',
    name: 'fipeX Public API v1 (agregador sobre Tabela FIPE)',
    sourceTier: 'intermediary',
    baseUrl: FIPEX_BASE_URL,
    licenseId: 'CC0-1.0-aggregator-underlying-fipe-restricted',
    termsUrl: 'https://www.fipex.com.br',
    attributionText:
      'Dados de referência FIPE obtidos via agregador fipeX (uso privado/acadêmico; sujeito ao Gate G1).',
  };

  private readonly baseUrl: string;
  private readonly fetcher: IngestionFetcher;
  private readonly minDelayMs: number;
  private readonly timeoutMs: number;
  private readonly retries: number;
  private readonly yearsPerModel: number;
  private readonly curatedTargets: readonly CuratedFipeTarget[];
  private readonly allCarsPages: number;
  private readonly skipDefaultFamilies: boolean;

  constructor(config: FipeXProviderConfig = {}) {
    this.baseUrl = (config.baseUrl ?? FIPEX_BASE_URL).replace(/\/+$/, '');
    this.fetcher = config.fetcher ?? safeIngestionFetch;
    this.minDelayMs = config.minDelayMs ?? 150;
    this.timeoutMs = config.timeoutMs ?? 20_000;
    this.retries = config.retries ?? 3;
    this.yearsPerModel = Math.max(1, Math.min(config.yearsPerModel ?? 4, 12));
    this.curatedTargets = config.curatedTargets ?? [];
    this.allCarsPages = Math.max(0, Math.min(config.allCarsPages ?? 0, 100));
    this.skipDefaultFamilies = config.skipDefaultFamilies ?? false;
  }

  private async fetchJson<T>(
    url: string,
    schema: z.ZodType<T>,
  ): Promise<{ data: T; sha256: string; finalUrl: string }> {
    const res = await this.fetcher(url, {
      minDelayMs: this.minDelayMs,
      timeoutMs: this.timeoutMs,
      retries: this.retries,
      maxBytes: 4_000_000,
    });

    if (!res.ok) {
      throw new DomainError(
        'SERVICE_UNAVAILABLE',
        `Provedor FIPE retornou HTTP ${res.status} para ${res.finalUrl}.`,
        502,
      );
    }

    let rawJson: unknown;
    try {
      rawJson = JSON.parse(res.bodyText);
    } catch {
      throw new DomainError(
        'SERVICE_UNAVAILABLE',
        `Resposta JSON malformada do provedor FIPE em ${res.finalUrl}.`,
        502,
      );
    }

    const parsed = schema.safeParse(rawJson);
    if (!parsed.success) {
      throw new DomainError(
        'VALIDATION_ERROR',
        `Contrato inesperado na resposta do provedor FIPE: ${parsed.error.issues[0]?.message ?? 'schema mismatch'}.`,
        502,
      );
    }

    return { data: parsed.data, sha256: res.sha256, finalUrl: res.finalUrl };
  }

  private async getModelDetailCached(
    modelId: string,
    cache: Map<string, FipeXModelDetail>,
  ): Promise<FipeXModelDetail> {
    const cached = cache.get(modelId);
    if (cached) return cached;
    const detailUrl = `${this.baseUrl}/models/${encodeURIComponent(modelId)}`;
    const { data: detailEnvelope } = await this.fetchJson(detailUrl, FipeXModelDetailSchema);
    cache.set(modelId, detailEnvelope.data);
    return detailEnvelope.data;
  }

  private async searchLabelsCached(
    query: string,
    limit: number,
    cache: Map<string, FipeXSearchLabel[]>,
  ): Promise<FipeXSearchLabel[]> {
    const cacheKey = `${query.toLowerCase()}|${limit}`;
    const cached = cache.get(cacheKey);
    if (cached) return cached;
    const searchUrl = `${this.baseUrl}/search/labels?type=model&q=${encodeURIComponent(query)}&limit=${limit}`;
    const { data: searchRes } = await this.fetchJson(searchUrl, FipeXSearchResponseSchema);
    cache.set(cacheKey, searchRes.data);
    return searchRes.data;
  }

  private async fetchYearFuelHistory(params: {
    detail: FipeXModelDetail;
    yf: FipeXYearFuel;
    fuel: FipeXYearFuel['fuels'][number];
    familyHint?: string;
    cutoffMonth: string | null;
    processedYearKeys: Set<string>;
    records: RawFipePriceRecord[];
    warnings: string[];
    expectedFipeCode?: string | null;
  }): Promise<{ fetched: boolean; fipeCode: string | null }> {
    const { detail, yf, fuel, familyHint, cutoffMonth, processedYearKeys, records, warnings } =
      params;

    const isZeroKm = Boolean(yf.is_zero_km) || yf.model_year == null || yf.model_year === 32000;
    const yearParam = isZeroKm ? 'zero' : String(yf.model_year);
    const yearKey = `${detail.id}|${fuel.id}|${yearParam}`;

    if (processedYearKeys.has(yearKey)) {
      return { fetched: false, fipeCode: null };
    }

    const priceUrl = `${this.baseUrl}/prices?model_id=${encodeURIComponent(detail.id)}&fuel_id=${encodeURIComponent(fuel.id)}&year=${encodeURIComponent(yearParam)}`;
    const { data: latestEnvelope } = await this.fetchJson(priceUrl, FipeXPriceEnvelopeSchema);
    const latestItem = Array.isArray(latestEnvelope.data)
      ? latestEnvelope.data[0]
      : latestEnvelope.data;

    const fipeCode = latestItem?.fipe_code ?? latestItem?.model?.fipe_code ?? null;
    if (!fipeCode) {
      warnings.push(`Sem fipe_code para modelo ${detail.name} (${yearParam})`);
      return { fetched: false, fipeCode: null };
    }

    if (params.expectedFipeCode && fipeCode !== params.expectedFipeCode) {
      return { fetched: false, fipeCode };
    }

    processedYearKeys.add(yearKey);

    const bodyType = latestItem?.body_type_name ?? null;
    const historyUrl = `${this.baseUrl}/prices/history?model_id=${encodeURIComponent(detail.id)}&fuel_id=${encodeURIComponent(fuel.id)}&year=${encodeURIComponent(yearParam)}`;
    const { data: historyEnvelope, sha256, finalUrl } = await this.fetchJson(
      historyUrl,
      FipeXHistoryResponseSchema,
    );

    const vehicleCategory = mapFipeXVehicleCategory(detail.type.slug);
    const retrievedAt = new Date().toISOString();

    for (const point of historyEnvelope.data) {
      const refMonth = formatYearMonth(point.year, point.month);
      if (cutoffMonth && refMonth < cutoffMonth) continue;

      const priceCents = point.market_price_cents ?? point.price_cents ?? null;
      if (!priceCents || priceCents <= 0) continue;

      const evidence: Evidence = {
        sourceId: this.providerId,
        sourceName: this.sourceMetadata.name,
        sourceTier: 'intermediary',
        originalSourceId: 'fipe-official',
        url: finalUrl,
        licenseId: this.sourceMetadata.licenseId,
        retrievedAt,
        referencePeriod: refMonth,
        methodology: 'Tabela FIPE mensal agregada via fipeX (centavos inteiros)',
        market: 'BR',
        contentHash: sha256,
      };

      records.push({
        fipeCode,
        manufacturer: detail.make.name,
        model: deriveModelFamilyName(detail.name, familyHint),
        versionName: detail.name,
        modelYear: isZeroKm ? null : (yf.model_year ?? null),
        isZeroKm,
        fuel: fuel.name,
        bodyType,
        vehicleCategory,
        referenceMonth: refMonth,
        priceCents,
        evidence,
      });
    }

    return { fetched: true, fipeCode };
  }

  private selectRecentYearFuels(detail: FipeXModelDetail): FipeXYearFuel[] {
    return [...detail.year_fuels]
      .filter((yf) => yf.fuels.length > 0)
      .sort((a, b) => {
        const ay =
          a.is_zero_km || a.model_year == null || a.model_year === 32000 ? 9999 : a.model_year;
        const by =
          b.is_zero_km || b.model_year == null || b.model_year === 32000 ? 9999 : b.model_year;
        return by - ay;
      })
      .slice(0, this.yearsPerModel);
  }

  async fetchReferencePeriods(): Promise<FipeReferencePeriod[]> {
    const periods: FipeReferencePeriod[] = [];
    let totalPages = 1;

    for (let page = 1; page <= totalPages && page <= 12; page++) {
      const url = `${this.baseUrl}/reference-periods?limit=50&page=${page}`;
      const { data } = await this.fetchJson(url, FipeXReferencePeriodsResponseSchema);
      for (const item of data.data) {
        periods.push({
          referenceMonth: formatYearMonth(item.year, item.month),
          year: item.year,
          month: item.month,
          priceCount: item.price_count !== undefined ? Number(item.price_count) : undefined,
          externalId: item.id,
        });
      }
      totalPages = data.pagination?.pages ?? 1;
    }

    return periods.sort((a, b) => a.referenceMonth.localeCompare(b.referenceMonth));
  }

  async fetchCatalogPrices(options: FipeFetchOptions): Promise<FipeBatchPayload> {
    const families =
      options.families !== undefined
        ? options.families
        : this.skipDefaultFamilies
          ? []
          : [...BR_MARKET_FAMILIES];
    const maxModelsPerFamily = Math.max(1, Math.min(options.maxModelsPerFamily ?? 3, 50));
    const windowMonths = Math.max(1, Math.min(options.windowMonths, 60));

    const periods = await this.fetchReferencePeriods();
    const latestReferenceMonth =
      options.referenceMonth ?? periods[periods.length - 1]?.referenceMonth ?? null;
    const cutoffMonth = latestReferenceMonth
      ? subtractMonths(latestReferenceMonth, windowMonths)
      : null;

    const records: RawFipePriceRecord[] = [];
    const warnings: string[] = [];
    const searchCache = new Map<string, FipeXSearchLabel[]>();
    const modelDetailCache = new Map<string, FipeXModelDetail>();
    const processedYearKeys = new Set<string>();

    // 1. Family-driven ingestion (preset matrix10 | br-market | custom --families)
    for (const family of families) {
      let labels: FipeXSearchLabel[];
      try {
        labels = await this.searchLabelsCached(family, 30, searchCache);
      } catch (error: unknown) {
        warnings.push(
          `Falha ao buscar família "${family}" no fipeX: ${error instanceof Error ? error.message : String(error)}`,
        );
        continue;
      }

      let carsFetchedForFamily = 0;
      const inspectLimit = Math.min(labels.length, Math.max(maxModelsPerFamily * 6, 18));

      for (let i = 0; i < inspectLimit && carsFetchedForFamily < maxModelsPerFamily; i++) {
        const label = labels[i];
        if (!label) continue;

        let detail: FipeXModelDetail;
        try {
          detail = await this.getModelDetailCached(label.id, modelDetailCache);
        } catch (error: unknown) {
          warnings.push(
            `Falha ao consultar detalhes do modelo ${label.name}: ${error instanceof Error ? error.message : String(error)}`,
          );
          continue;
        }

        const vehicleCategory = mapFipeXVehicleCategory(detail.type.slug);
        if (vehicleCategory !== 'cars') continue;

        const expectedBrandSlug = EXPECTED_BRAND_BY_FAMILY[family.toLowerCase().trim()];
        if (expectedBrandSlug && normalizeManufacturerName(detail.make.name).slug !== expectedBrandSlug) {
          continue;
        }

        carsFetchedForFamily++;
        const selectedYearFuels = this.selectRecentYearFuels(detail);

        for (const yf of selectedYearFuels) {
          const fuel = yf.fuels[0];
          if (!fuel) continue;
          try {
            await this.fetchYearFuelHistory({
              detail,
              yf,
              fuel,
              familyHint: family,
              cutoffMonth,
              processedYearKeys,
              records,
              warnings,
            });
          } catch (error: unknown) {
            warnings.push(
              `Falha ao obter histórico de ${detail.name} (${yf.is_zero_km ? 'zero' : String(yf.model_year)}): ${error instanceof Error ? error.message : String(error)}`,
            );
          }
        }
      }
    }

    // 2. Curated targets lookup (ensures curated Layer 3 vehicles also have real FIPE prices!)
    for (const target of this.curatedTargets) {
      try {
        const targetMfgSlug = normalizeManufacturerName(target.manufacturer).slug;
        const targetEngine = extractEngineSignature(
          `${target.model} ${target.versionName}`,
          target.fuelType,
        );
        const queries = buildCuratedSearchQueries(target);
        const candidateLabelsMap = new Map<string, FipeXSearchLabel>();

        for (const q of queries) {
          const hits = await this.searchLabelsCached(q, target.fipeCode ? 40 : 20, searchCache);
          for (const h of hits) {
            if (!candidateLabelsMap.has(h.id)) {
              candidateLabelsMap.set(h.id, h);
            }
          }
          if (!target.fipeCode && candidateLabelsMap.size >= 15) break;
        }

        const rankedLabels = [...candidateLabelsMap.values()]
          .map((lbl) => ({
            label: lbl,
            score: tokenOverlapScore(target.versionName, lbl.name),
          }))
          .sort((a, b) => b.score - a.score)
          .slice(0, target.fipeCode ? 18 : 6);

        let matched = false;
        for (const { label } of rankedLabels) {
          const detail = await this.getModelDetailCached(label.id, modelDetailCache);
          if (mapFipeXVehicleCategory(detail.type.slug) !== 'cars') continue;
          if (normalizeManufacturerName(detail.make.name).slug !== targetMfgSlug) continue;

          if (!target.fipeCode) {
            const detailEngine = extractEngineSignature(detail.name, target.fuelType);
            if (targetEngine.isTurbo !== detailEngine.isTurbo) continue;
            if (
              targetEngine.displacementLiters &&
              detailEngine.displacementLiters &&
              targetEngine.displacementLiters !== detailEngine.displacementLiters
            ) {
              continue;
            }
          }

          const yearEntry = detail.year_fuels.find(
            (yf) => !yf.is_zero_km && yf.model_year === target.modelYear && yf.fuels.length > 0,
          );
          if (!yearEntry) continue;

          const preferredFuel = pickPreferredFuel(yearEntry, target.fuelType, detail.name);
          if (!preferredFuel) continue;

          const result = await this.fetchYearFuelHistory({
            detail,
            yf: yearEntry,
            fuel: preferredFuel,
            familyHint: target.model,
            cutoffMonth,
            processedYearKeys,
            records,
            warnings,
            expectedFipeCode: target.fipeCode ?? undefined,
          });

          if (result.fetched || (target.fipeCode && result.fipeCode === target.fipeCode)) {
            matched = true;
            break;
          }
        }

        if (!matched) {
          warnings.push(
            `Curated target sem correspondência FIPE direta no fipeX: ${target.manufacturer} ${target.versionName} (${target.modelYear}${target.fipeCode ? `, FIPE ${target.fipeCode}` : ''})`,
          );
        }
      } catch (error: unknown) {
        warnings.push(
          `Erro ao buscar target curado ${target.versionName} (${target.modelYear}): ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }

    // 3. Optional progressive `/v1/models` pagination (`--all-cars-pages=N`) for incremental scaling
    if (this.allCarsPages > 0) {
      let totalRemotePages = this.allCarsPages;
      for (let page = 1; page <= this.allCarsPages && page <= totalRemotePages; page++) {
        try {
          const modelsPageUrl = `${this.baseUrl}/models?limit=50&page=${page}`;
          const { data: pageRes } = await this.fetchJson(
            modelsPageUrl,
            FipeXModelsPageResponseSchema,
          );
          if (pageRes.pagination?.pages) {
            totalRemotePages = pageRes.pagination.pages;
          }

          for (const item of pageRes.data) {
            if (item.type && mapFipeXVehicleCategory(item.type.slug) !== 'cars') continue;
            const detail = await this.getModelDetailCached(item.id, modelDetailCache);
            if (mapFipeXVehicleCategory(detail.type.slug) !== 'cars') continue;

            const selectedYearFuels = this.selectRecentYearFuels(detail);
            for (const yf of selectedYearFuels) {
              const fuel = yf.fuels[0];
              if (!fuel) continue;
              try {
                await this.fetchYearFuelHistory({
                  detail,
                  yf,
                  fuel,
                  cutoffMonth,
                  processedYearKeys,
                  records,
                  warnings,
                });
              } catch (error: unknown) {
                warnings.push(
                  `Falha em /models page ${page} (${detail.name}): ${error instanceof Error ? error.message : String(error)}`,
                );
              }
            }
          }
        } catch (error: unknown) {
          warnings.push(
            `Falha ao paginar /v1/models página ${page}: ${error instanceof Error ? error.message : String(error)}`,
          );
          break;
        }
      }
    }

    return {
      latestReferenceMonth,
      records,
      warnings,
    };
  }

  async fetchPriceHistory(query: FipeHistoryQuery): Promise<RawFipePriceRecord[]> {
    if (!query.externalModelId || !query.fuelId || !query.fipeCode) {
      throw new DomainError(
        'VALIDATION_ERROR',
        'fetchPriceHistory no fipeX requer externalModelId, fuelId e fipeCode.',
        400,
      );
    }

    const yearParam = query.isZeroKm || query.modelYear === null ? 'zero' : String(query.modelYear);
    const historyUrl = `${this.baseUrl}/prices/history?model_id=${encodeURIComponent(query.externalModelId)}&fuel_id=${encodeURIComponent(query.fuelId)}&year=${encodeURIComponent(yearParam)}`;
    const { data, sha256, finalUrl } = await this.fetchJson(
      historyUrl,
      FipeXHistoryResponseSchema,
    );

    const retrievedAt = new Date().toISOString();
    const sorted = [...data.data].sort((a, b) => a.year * 100 + a.month - (b.year * 100 + b.month));
    const slice = query.windowMonths ? sorted.slice(-query.windowMonths) : sorted;

    const out: RawFipePriceRecord[] = [];
    for (const point of slice) {
      const priceCents = point.market_price_cents ?? point.price_cents ?? null;
      if (!priceCents || priceCents <= 0) continue;
      const refMonth = formatYearMonth(point.year, point.month);
      out.push({
        fipeCode: query.fipeCode,
        manufacturer: 'Desconhecido',
        model: 'Desconhecido',
        versionName: query.fipeCode,
        modelYear: query.isZeroKm ? null : query.modelYear,
        isZeroKm: query.isZeroKm,
        fuel: 'Gasolina',
        referenceMonth: refMonth,
        priceCents,
        evidence: {
          sourceId: this.providerId,
          sourceName: this.sourceMetadata.name,
          sourceTier: 'intermediary',
          originalSourceId: 'fipe-official',
          url: finalUrl,
          licenseId: this.sourceMetadata.licenseId,
          retrievedAt,
          referencePeriod: refMonth,
          market: 'BR',
          contentHash: sha256,
        },
      });
    }

    return out;
  }
}
