import { isDatabaseConfigured } from '@/infrastructure/db/client';
import type { CatalogListResponse, VehicleDetailResponse } from '@/shared/api-contracts';
import { DomainError } from '@/shared/errors';
import { brlToCents } from '@/shared/money';
import {
  CatalogQuerySchema,
  VehicleIdParamSchema,
  computeCoverageMetrics,
  decodeCatalogCursor,
  encodeCatalogCursor,
  type CatalogRepository,
} from '../domain/catalog-contracts';
import { DrizzleCatalogRepository } from '../infrastructure/drizzle-catalog-repository';

export interface CatalogServiceDependencies {
  repository: CatalogRepository;
  isDbConfigured: () => boolean;
  now?: () => Date;
}

function getCurrentYearMonth(now: Date): string {
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
}

function isReferenceMonthStale(refMonth: string | null, now: Date): boolean {
  if (!refMonth) return true;
  // Allow 1-month lag for FIPE publication cadence before flagging stale
  const current = getCurrentYearMonth(now);
  const [cy, cm] = current.split('-').map(Number);
  const [ry, rm] = refMonth.split('-').map(Number);
  if (!cy || !cm || !ry || !rm) return true;
  const diffMonths = cy * 12 + cm - (ry * 12 + rm);
  return diffMonths > 1;
}

export class CatalogService {
  private readonly repository: CatalogRepository;
  private readonly isDbConfigured: () => boolean;
  private readonly now: () => Date;

  constructor(deps: CatalogServiceDependencies) {
    this.repository = deps.repository;
    this.isDbConfigured = deps.isDbConfigured;
    this.now = deps.now ?? (() => new Date());
  }

  async listCatalog(
    rawQuery: Record<string, string | undefined>,
    requestId: string,
  ): Promise<CatalogListResponse> {
    const parsed = CatalogQuerySchema.safeParse(rawQuery);
    if (!parsed.success) {
      throw new DomainError(
        'VALIDATION_ERROR',
        'Parâmetros de consulta do catálogo inválidos.',
        400,
        parsed.error.issues.map((issue) => ({
          field: issue.path.length > 0 ? issue.path.join('.') : 'query',
          message: issue.message,
        })),
      );
    }

    const query = parsed.data;
    const offset = query.cursor ? decodeCatalogCursor(query.cursor, query.sort) : 0;
    const generatedAt = this.now().toISOString();

    if (!this.isDbConfigured()) {
      return {
        data: {
          items: [],
          facets: {
            manufacturers: [],
            bodyTypes: [],
            fuels: [],
            yearRange: { min: null, max: null },
          },
          pagination: {
            limit: query.limit,
            nextCursor: null,
            totalMatched: 0,
          },
          databaseState: 'not_configured',
        },
        meta: {
          requestId,
          latestReferenceMonth: null,
          stale: false,
          generatedAt,
        },
      };
    }

    const effYearMin = query.yearFrom ?? query.yearMin;
    const effYearMax = query.yearTo ?? query.yearMax;
    const effPriceMin = query.minFipeBrl ?? query.priceMinBrl;
    const effPriceMax = query.maxFipeBrl ?? query.priceMaxBrl;

    const repoResult = await this.repository.listVehicles({
      q: query.q,
      manufacturer: query.manufacturer,
      model: query.model,
      bodyType: query.bodyType,
      fuel: query.fuel,
      yearMin: effYearMin,
      yearMax: effYearMax,
      priceMinCents: effPriceMin !== undefined ? brlToCents(effPriceMin) : undefined,
      priceMaxCents: effPriceMax !== undefined ? brlToCents(effPriceMax) : undefined,
      onlyComplete: query.onlyComplete,
      viewMode: query.view,
      sort: query.sort,
      limit: query.limit,
      offset,
    });

    const databaseState =
      repoResult.totalMatched === 0 && repoResult.facets.manufacturers.length === 0
        ? 'empty'
        : 'ready';
    const nextCursor = repoResult.hasMore
      ? encodeCatalogCursor(offset + query.limit, query.sort)
      : null;

    return {
      data: {
        items: repoResult.items,
        facets: repoResult.facets,
        pagination: {
          limit: query.limit,
          nextCursor,
          totalMatched: repoResult.totalMatched,
          ...(repoResult.totalRawVersions !== undefined
            ? { totalRawVersions: repoResult.totalRawVersions }
            : {}),
          ...(repoResult.totalAllGroups !== undefined
            ? { totalAllGroups: repoResult.totalAllGroups }
            : {}),
        },
        viewMode: query.view,
        databaseState,
      },
      meta: {
        requestId,
        latestReferenceMonth: repoResult.latestReferenceMonth,
        stale:
          databaseState === 'ready'
            ? isReferenceMonthStale(repoResult.latestReferenceMonth, this.now())
            : false,
        generatedAt,
      },
    };
  }

  async getVehicleDetail(rawId: string, requestId: string): Promise<VehicleDetailResponse> {
    const parsedId = VehicleIdParamSchema.safeParse(rawId);
    if (!parsedId.success) {
      throw new DomainError(
        'VALIDATION_ERROR',
        parsedId.error.issues[0]?.message ?? 'Identificador de veículo inválido.',
        400,
        [{ field: 'id', message: parsedId.error.issues[0]?.message ?? 'ID inválido.' }],
      );
    }

    if (!this.isDbConfigured()) {
      throw new DomainError(
        'SERVICE_UNAVAILABLE',
        'Banco de dados não configurado neste ambiente (DATABASE_URL ausente).',
        503,
      );
    }

    const record = await this.repository.getVehicleDetail(parsedId.data);
    if (!record) {
      throw new DomainError(
        'NOT_FOUND',
        `Veículo não encontrado no catálogo: "${parsedId.data}".`,
        404,
      );
    }

    const hasCuratedNonPbevSpecs = record.specs.some(
      (s) => s.status === 'verified' && !s.key.startsWith('pbev_'),
    );
    const coverage = computeCoverageMetrics({
      specs: record.specs,
      consumption: record.consumption,
      hasCuratedNonPbevSpecs,
    });

    return {
      data: {
        vehicle: record.vehicle,
        specs: record.specs,
        equipment: record.equipment,
        consumption: record.consumption,
        coverage,
        provenanceSummary: record.provenanceSummary,
        ...(record.siblingVariants ? { siblingVariants: record.siblingVariants } : {}),
        ...(record.relatedTrims ? { relatedTrims: record.relatedTrims } : {}),
      },
      meta: {
        requestId,
        latestReferenceMonth: record.latestReferenceMonth,
        stale: isReferenceMonthStale(record.latestReferenceMonth, this.now()),
        generatedAt: this.now().toISOString(),
      },
    };
  }
}

export function createCatalogService(
  overrides?: Partial<CatalogServiceDependencies>,
): CatalogService {
  return new CatalogService({
    repository: overrides?.repository ?? new DrizzleCatalogRepository(),
    isDbConfigured: overrides?.isDbConfigured ?? isDatabaseConfigured,
    now: overrides?.now,
  });
}

let activeCatalogService: CatalogService = createCatalogService();

export function getCatalogService(): CatalogService {
  return activeCatalogService;
}

/**
 * Allows contract tests to inject a deterministic service/repository without altering production defaults.
 */
export function setCatalogServiceForTesting(service: CatalogService | null): void {
  activeCatalogService = service ?? createCatalogService();
}
