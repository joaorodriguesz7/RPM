import { z } from 'zod';
import type {
  CatalogFacets,
  CatalogRelatedTrim,
  CatalogSort,
  CatalogVariantOption,
  CatalogVehicleSummary,
  CatalogViewMode,
  CoverageTier,
  VehicleConsumptionRecord,
  VehicleEquipmentItem,
  VehicleSpecItem,
} from '@/shared/api-contracts';
import { DomainError } from '@/shared/errors';
import { NonNegativeDecimalStringSchema, type Evidence } from '@/shared/provenance';

export const CATALOG_MAX_LIMIT = 50;
export const CATALOG_DEFAULT_LIMIT = 20;

export const ALLOWED_CATALOG_SORTS = [
  'relevance',
  'name_asc',
  'name_desc',
  'year_desc',
  'year_asc',
  'fipe_desc',
  'fipe_asc',
] as const;

export const ALLOWED_CATALOG_VIEWS = ['curated', 'all_groups', 'raw'] as const;

export const ALLOWED_FUEL_FILTERS = [
  'gasoline',
  'ethanol',
  'flex',
  'diesel',
  'electric',
  'hybrid',
  'plug_in_hybrid',
] as const;

export const CatalogSortSchema = z.enum(ALLOWED_CATALOG_SORTS);
export const CatalogViewSchema = z.enum(ALLOWED_CATALOG_VIEWS);

export const CatalogQuerySchema = z
  .strictObject({
    q: z.string().trim().max(120, 'Termo de busca excede 120 caracteres.').optional(),
    manufacturer: z
      .string()
      .trim()
      .max(80)
      .regex(/^[a-zA-Z0-9\s._-]+$/, 'Fabricante contém caracteres inválidos.')
      .optional(),
    model: z
      .string()
      .trim()
      .max(80)
      .regex(/^[a-zA-ZÀ-ÿ0-9\s._/-]+$/, 'Modelo contém caracteres inválidos.')
      .optional(),
    bodyType: z
      .string()
      .trim()
      .max(60)
      .regex(/^[a-zA-ZÀ-ÿ0-9\s/-]+$/, 'Carroceria contém caracteres inválidos.')
      .optional(),
    fuel: z.enum(ALLOWED_FUEL_FILTERS).optional(),
    yearMin: z.coerce.number().int().min(1950).max(2100).optional(),
    yearMax: z.coerce.number().int().min(1950).max(2100).optional(),
    yearFrom: z.coerce.number().int().min(1950).max(2100).optional(),
    yearTo: z.coerce.number().int().min(1950).max(2100).optional(),
    priceMinBrl: NonNegativeDecimalStringSchema.optional(),
    priceMaxBrl: NonNegativeDecimalStringSchema.optional(),
    minFipeBrl: NonNegativeDecimalStringSchema.optional(),
    maxFipeBrl: NonNegativeDecimalStringSchema.optional(),
    onlyComplete: z
      .enum(['true', 'false'])
      .transform((v) => v === 'true')
      .optional(),
    view: CatalogViewSchema.default('curated'),
    sort: CatalogSortSchema.default('relevance'),
    limit: z.coerce
      .number()
      .int('Limite deve ser um número inteiro.')
      .min(1, 'Limite mínimo é 1.')
      .max(CATALOG_MAX_LIMIT, `Limite máximo permitido é ${CATALOG_MAX_LIMIT}.`)
      .default(CATALOG_DEFAULT_LIMIT),
    cursor: z.string().trim().min(1).max(256).optional(),
  })
  .superRefine((val, ctx) => {
    const effYearMin = val.yearFrom ?? val.yearMin;
    const effYearMax = val.yearTo ?? val.yearMax;
    if (effYearMin !== undefined && effYearMax !== undefined && effYearMin > effYearMax) {
      ctx.addIssue({
        code: 'custom',
        path: ['yearFrom'],
        message: 'Ano inicial não pode ser maior que ano final.',
      });
    }
    const effPriceMin = val.minFipeBrl ?? val.priceMinBrl;
    const effPriceMax = val.maxFipeBrl ?? val.priceMaxBrl;
    if (
      effPriceMin !== undefined &&
      effPriceMax !== undefined &&
      Number(effPriceMin) > Number(effPriceMax)
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['minFipeBrl'],
        message: 'Preço FIPE mínimo não pode ser maior que o máximo.',
      });
    }
  });

export type CatalogQueryInput = z.infer<typeof CatalogQuerySchema>;

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CANONICAL_SLUG_REGEX = /^[a-z0-9][a-z0-9:._-]{2,199}$/;

export const VehicleIdParamSchema = z
  .string()
  .trim()
  .refine(
    (v) => UUID_REGEX.test(v) || CANONICAL_SLUG_REGEX.test(v),
    'Identificador de veículo inválido. Informe um UUID ou canonicalKey válida.',
  );

export function isUuid(value: string): boolean {
  return UUID_REGEX.test(value);
}

const CursorPayloadSchema = z.strictObject({
  v: z.literal(1),
  offset: z.number().int().min(0).max(100_000),
  sort: CatalogSortSchema,
});

export type CatalogCursorPayload = z.infer<typeof CursorPayloadSchema>;

export function encodeCatalogCursor(offset: number, sort: CatalogSort): string {
  const payload: CatalogCursorPayload = { v: 1, offset, sort };
  return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
}

export function decodeCatalogCursor(rawCursor: string, expectedSort: CatalogSort): number {
  let decodedText: string;
  try {
    if (!/^[A-Za-z0-9_-]+$/.test(rawCursor)) {
      throw new Error('non-base64url');
    }
    decodedText = Buffer.from(rawCursor, 'base64url').toString('utf8');
  } catch {
    throw new DomainError('VALIDATION_ERROR', 'Cursor de paginação inválido ou corrompido.', 400, [
      { field: 'cursor', message: 'Cursor base64url malformado.' },
    ]);
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(decodedText);
  } catch {
    throw new DomainError('VALIDATION_ERROR', 'Cursor de paginação inválido ou corrompido.', 400, [
      { field: 'cursor', message: 'Payload JSON do cursor inválido.' },
    ]);
  }

  const validated = CursorPayloadSchema.safeParse(parsedJson);
  if (!validated.success) {
    throw new DomainError('VALIDATION_ERROR', 'Cursor de paginação fora do formato esperado.', 400, [
      { field: 'cursor', message: 'Estrutura de cursor inválida.' },
    ]);
  }

  if (validated.data.sort !== expectedSort) {
    throw new DomainError(
      'VALIDATION_ERROR',
      'Cursor de paginação não corresponde à ordenação (sort) solicitada.',
      400,
      [{ field: 'cursor', message: 'Reinicie a paginação ao alterar o critério de ordenação.' }],
    );
  }

  return validated.data.offset;
}

export interface CatalogListRepoParams {
  q?: string;
  manufacturer?: string;
  model?: string;
  bodyType?: string;
  fuel?: string;
  yearMin?: number;
  yearMax?: number;
  priceMinCents?: bigint;
  priceMaxCents?: bigint;
  onlyComplete?: boolean;
  viewMode?: CatalogViewMode;
  sort: CatalogSort;
  limit: number;
  offset: number;
}

export interface CatalogListRepoResult {
  items: CatalogVehicleSummary[];
  facets: CatalogFacets;
  totalMatched: number;
  totalRawVersions?: number;
  totalAllGroups?: number;
  hasMore: boolean;
  latestReferenceMonth: string | null;
}

export interface VehicleDetailRepoRecord {
  vehicle: CatalogVehicleSummary & {
    generationCode: string | null;
    market: string;
    engineSummary: string | null;
    transmissionSummary: string | null;
  };
  specs: VehicleSpecItem[];
  equipment: VehicleEquipmentItem[];
  consumption: VehicleConsumptionRecord[];
  provenanceSummary: Evidence[];
  siblingVariants?: CatalogVariantOption[];
  relatedTrims?: CatalogRelatedTrim[];
  latestReferenceMonth: string | null;
}

export interface CatalogRepository {
  listVehicles(params: CatalogListRepoParams): Promise<CatalogListRepoResult>;
  getVehicleDetail(idOrCanonicalKey: string): Promise<VehicleDetailRepoRecord | null>;
}

/**
 * Computes transparent coverage tier & completeness percentage without inventing fields.
 */
export function computeCoverageMetrics(input: {
  specs: readonly VehicleSpecItem[];
  consumption: readonly VehicleConsumptionRecord[];
  hasCuratedNonPbevSpecs: boolean;
}): {
  tier: CoverageTier;
  verifiedFields: number;
  unknownFields: number;
  totalTrackedFields: number;
  completenessPercent: number;
} {
  const TRACKED_BASELINE_FIELDS = 18;
  const verifiedSpecs = input.specs.filter((s) => s.status === 'verified').length;
  const verifiedConsumption = input.consumption.length;
  const verifiedFields = verifiedSpecs + verifiedConsumption;
  const explicitUnknown = input.specs.filter((s) => s.status === 'unknown').length;
  const totalTrackedFields = Math.max(TRACKED_BASELINE_FIELDS, verifiedFields + explicitUnknown);
  const unknownFields = Math.max(explicitUnknown, totalTrackedFields - verifiedFields);
  const completenessPercent =
    totalTrackedFields > 0
      ? Math.min(100, Math.round((verifiedFields / totalTrackedFields) * 10000) / 100)
      : 0;

  let tier: CoverageTier = 'fipe_only';
  if (input.hasCuratedNonPbevSpecs && verifiedSpecs >= 6) {
    tier = 'curated_complete';
  } else if (verifiedConsumption > 0 || input.specs.some((s) => s.key.startsWith('pbev_'))) {
    tier = 'fipe_pbev';
  }

  return {
    tier,
    verifiedFields,
    unknownFields,
    totalTrackedFields,
    completenessPercent,
  };
}
