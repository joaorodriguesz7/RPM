import { z } from 'zod';
import { DomainError } from '@/shared/errors';
import type { Evidence } from '@/shared/provenance';
import type {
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

const FipeXModelDetailSchema = z.object({
  data: z.object({
    id: z.string(),
    name: z.string(),
    slug: z.string().optional(),
    make: z.object({ id: z.string(), name: z.string(), slug: z.string().optional() }),
    type: z.object({ id: z.string(), name: z.string(), slug: z.string() }),
    year_fuels: z.array(
      z.object({
        model_year: z.number().int().nullable().optional(),
        is_zero_km: z.boolean().optional(),
        fuels: z.array(
          z.object({
            id: z.string(),
            acronym: z.string(),
            name: z.string(),
          }),
        ),
      }),
    ),
  }),
});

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

const FipeXHistoryPointSchema = z.object({
  year: z.number().int().min(1980).max(2100),
  month: z.number().int().min(1).max(12),
  market_price_cents: z.number().int().positive().nullable().optional(),
  price_cents: z.number().int().positive().nullable().optional(),
});

const FipeXHistoryResponseSchema = z.object({
  data: z.array(FipeXHistoryPointSchema),
});

const DEFAULT_FAMILIES = [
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

export interface FipeXProviderConfig {
  baseUrl?: string;
  fetcher?: IngestionFetcher;
  minDelayMs?: number;
  timeoutMs?: number;
  retries?: number;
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
      return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
    }
  }
  const firstToken = fullModelName.trim().split(/\s+/)[0];
  return firstToken || fullModelName.trim();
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

  constructor(config: FipeXProviderConfig = {}) {
    this.baseUrl = (config.baseUrl ?? FIPEX_BASE_URL).replace(/\/+$/, '');
    this.fetcher = config.fetcher ?? safeIngestionFetch;
    this.minDelayMs = config.minDelayMs ?? 300;
    this.timeoutMs = config.timeoutMs ?? 20_000;
    this.retries = config.retries ?? 3;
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
    const families = options.families && options.families.length > 0 ? options.families : [...DEFAULT_FAMILIES];
    const maxModelsPerFamily = Math.max(1, Math.min(options.maxModelsPerFamily ?? 3, 25));
    const windowMonths = Math.max(1, Math.min(options.windowMonths, 60));

    const periods = await this.fetchReferencePeriods();
    const latestReferenceMonth =
      options.referenceMonth ?? periods[periods.length - 1]?.referenceMonth ?? null;
    const cutoffMonth = latestReferenceMonth
      ? subtractMonths(latestReferenceMonth, windowMonths)
      : null;

    const records: RawFipePriceRecord[] = [];
    const warnings: string[] = [];

    for (const family of families) {
      const searchUrl = `${this.baseUrl}/search/labels?type=model&q=${encodeURIComponent(family)}&limit=30`;
      const { data: searchRes } = await this.fetchJson(searchUrl, FipeXSearchResponseSchema);
      const selectedLabels = searchRes.data.slice(0, maxModelsPerFamily);

      for (const label of selectedLabels) {
        const detailUrl = `${this.baseUrl}/models/${encodeURIComponent(label.id)}`;
        const { data: detailEnvelope } = await this.fetchJson(detailUrl, FipeXModelDetailSchema);
        const detail = detailEnvelope.data;
        const vehicleCategory = mapFipeXVehicleCategory(detail.type.slug);
        if (vehicleCategory !== 'cars') continue;

        // Inspect most recent non-zero-km year + zero-km if available
        const sortedYearFuels = [...detail.year_fuels]
          .filter((yf) => yf.fuels.length > 0)
          .sort((a, b) => {
            const ay = a.is_zero_km || a.model_year == null || a.model_year === 32000 ? 9999 : a.model_year;
            const by = b.is_zero_km || b.model_year == null || b.model_year === 32000 ? 9999 : b.model_year;
            return by - ay;
          })
          .slice(0, 2);

        for (const yf of sortedYearFuels) {
          const fuel = yf.fuels[0];
          if (!fuel) continue;

          const isZeroKm = Boolean(yf.is_zero_km) || yf.model_year == null || yf.model_year === 32000;
          const yearParam = isZeroKm ? 'zero' : String(yf.model_year);

          const priceUrl = `${this.baseUrl}/prices?model_id=${encodeURIComponent(detail.id)}&fuel_id=${encodeURIComponent(fuel.id)}&year=${encodeURIComponent(yearParam)}`;
          const priceSchema = z.object({
            data: z.union([FipeXLatestPriceItemSchema, z.array(FipeXLatestPriceItemSchema)]),
          });
          const { data: latestEnvelope } = await this.fetchJson(priceUrl, priceSchema);
          const latestItem = Array.isArray(latestEnvelope.data)
            ? latestEnvelope.data[0]
            : latestEnvelope.data;

          const fipeCode = latestItem?.fipe_code ?? latestItem?.model?.fipe_code;
          if (!fipeCode) {
            warnings.push(`Sem fipe_code para modelo ${detail.name} (${yearParam})`);
            continue;
          }

          const bodyType = latestItem?.body_type_name ?? null;
          const historyUrl = `${this.baseUrl}/prices/history?model_id=${encodeURIComponent(detail.id)}&fuel_id=${encodeURIComponent(fuel.id)}&year=${encodeURIComponent(yearParam)}`;
          const { data: historyEnvelope, sha256, finalUrl } = await this.fetchJson(
            historyUrl,
            FipeXHistoryResponseSchema,
          );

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
              model: deriveModelFamilyName(detail.name, family),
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
