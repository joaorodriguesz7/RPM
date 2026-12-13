import { isDatabaseConfigured } from '@/infrastructure/db/client';
import type { MarketHistoryResponse, MarketRankingsResponse } from '@/shared/api-contracts';
import { DomainError } from '@/shared/errors';
import { VehicleIdParamSchema } from '@/modules/catalog/domain/catalog-contracts';
import {
  MarketHistoryQuerySchema,
  MarketRankingsQuerySchema,
  buildMarketHistorySeries,
  type MarketRepository,
} from '../domain/market-contracts';
import { DrizzleMarketRepository } from '../infrastructure/drizzle-market-repository';

export interface MarketServiceDependencies {
  repository: MarketRepository;
  isDbConfigured: () => boolean;
  now?: () => Date;
}

function isReferenceMonthStale(refMonth: string | null, now: Date): boolean {
  if (!refMonth) return true;
  const cy = now.getUTCFullYear();
  const cm = now.getUTCMonth() + 1;
  const [ry, rm] = refMonth.split('-').map(Number);
  if (!ry || !rm) return true;
  return cy * 12 + cm - (ry * 12 + rm) > 1;
}

export class MarketService {
  private readonly repository: MarketRepository;
  private readonly isDbConfigured: () => boolean;
  private readonly now: () => Date;

  constructor(deps: MarketServiceDependencies) {
    this.repository = deps.repository;
    this.isDbConfigured = deps.isDbConfigured;
    this.now = deps.now ?? (() => new Date());
  }

  async getVehicleHistory(
    rawId: string,
    rawQuery: Record<string, string | undefined>,
    requestId: string,
  ): Promise<MarketHistoryResponse> {
    const parsedId = VehicleIdParamSchema.safeParse(rawId);
    if (!parsedId.success) {
      throw new DomainError(
        'VALIDATION_ERROR',
        parsedId.error.issues[0]?.message ?? 'Identificador de veículo inválido.',
        400,
        [{ field: 'id', message: parsedId.error.issues[0]?.message ?? 'ID inválido.' }],
      );
    }

    const parsedQuery = MarketHistoryQuerySchema.safeParse(rawQuery);
    if (!parsedQuery.success) {
      throw new DomainError(
        'VALIDATION_ERROR',
        'Parâmetros de histórico FIPE inválidos.',
        400,
        parsedQuery.error.issues.map((issue) => ({
          field: issue.path.length > 0 ? issue.path.join('.') : 'query',
          message: issue.message,
        })),
      );
    }

    if (!this.isDbConfigured()) {
      throw new DomainError(
        'SERVICE_UNAVAILABLE',
        'Banco de dados não configurado neste ambiente (DATABASE_URL ausente).',
        503,
      );
    }

    const record = await this.repository.getVehicleMarketHistory(parsedId.data);
    if (!record) {
      throw new DomainError(
        'NOT_FOUND',
        `Veículo não encontrado para histórico de mercado: "${parsedId.data}".`,
        404,
      );
    }

    const series = buildMarketHistorySeries({
      vehicleId: record.vehicleId,
      identityLabel: record.identityLabel,
      fipeCode: record.fipeCode,
      modelYear: record.modelYear,
      isZeroKm: record.isZeroKm,
      fuelType: record.fuelType,
      periodRequested: parsedQuery.data.period,
      observedPoints: record.observedPoints,
      evidence: record.evidence,
    });

    const databaseState = series.observedCount > 0 ? 'ready' : 'empty';

    return {
      data: {
        series,
        databaseState,
      },
      meta: {
        requestId,
        latestReferenceMonth: record.latestReferenceMonth,
        stale:
          databaseState === 'ready'
            ? isReferenceMonthStale(record.latestReferenceMonth, this.now())
            : false,
        sourceWindowNote: record.sourceWindowNote,
        generatedAt: this.now().toISOString(),
      },
    };
  }

  async getRankings(
    rawQuery: Record<string, string | undefined>,
    requestId: string,
  ): Promise<MarketRankingsResponse> {
    const parsedQuery = MarketRankingsQuerySchema.safeParse(rawQuery);
    if (!parsedQuery.success) {
      throw new DomainError(
        'VALIDATION_ERROR',
        'Parâmetros de ranking de mercado inválidos.',
        400,
        parsedQuery.error.issues.map((issue) => ({
          field: issue.path.length > 0 ? issue.path.join('.') : 'query',
          message: issue.message,
        })),
      );
    }

    const query = parsedQuery.data;
    const generatedAt = this.now().toISOString();

    if (!this.isDbConfigured()) {
      return {
        data: {
          metric: query.metric,
          period: query.period,
          items: [],
          universe: {
            evaluatedCount: 0,
            totalActiveCatalogCount: 0,
            coveragePercent: 0,
            referenceMonth: null,
            baselineMonth: null,
            methodologyNote:
              'Banco de dados não configurado neste ambiente. Nenhum ranking fictício é exibido.',
          },
          databaseState: 'not_configured',
        },
        meta: {
          requestId,
          stale: false,
          generatedAt,
        },
      };
    }

    const repoRes = await this.repository.getMarketRankings({
      metric: query.metric,
      period: query.period,
      fuel: query.fuel,
      manufacturer: query.manufacturer,
      limit: query.limit,
    });

    const coveragePercent =
      repoRes.totalActiveCatalogCount > 0
        ? Math.min(
            100,
            Math.round((repoRes.evaluatedCount / repoRes.totalActiveCatalogCount) * 10000) / 100,
          )
        : 0;

    const databaseState =
      repoRes.totalActiveCatalogCount === 0 || repoRes.items.length === 0 ? 'empty' : 'ready';

    const methodologyNote =
      repoRes.evaluatedCount > 0
        ? `Ranking calculado sobre ${repoRes.evaluatedCount} de ${repoRes.totalActiveCatalogCount} versões ativas no catálogo (${coveragePercent}% de cobertura) comparando ${repoRes.baselineMonth ?? 'N/A'} → ${repoRes.referenceMonth ?? 'N/A'} na mesma identidade canônica FIPE (moeda BRL).`
        : 'Nenhuma versão elegível com cotações FIPE suficientes no período selecionado.';

    return {
      data: {
        metric: query.metric,
        period: query.period,
        items: repoRes.items,
        universe: {
          evaluatedCount: repoRes.evaluatedCount,
          totalActiveCatalogCount: repoRes.totalActiveCatalogCount,
          coveragePercent,
          referenceMonth: repoRes.referenceMonth,
          baselineMonth: repoRes.baselineMonth,
          methodologyNote,
        },
        databaseState,
      },
      meta: {
        requestId,
        stale:
          databaseState === 'ready'
            ? isReferenceMonthStale(repoRes.referenceMonth, this.now())
            : false,
        generatedAt,
      },
    };
  }
}

export function createMarketService(overrides?: Partial<MarketServiceDependencies>): MarketService {
  return new MarketService({
    repository: overrides?.repository ?? new DrizzleMarketRepository(),
    isDbConfigured: overrides?.isDbConfigured ?? isDatabaseConfigured,
    now: overrides?.now,
  });
}

let activeMarketService: MarketService = createMarketService();

export function getMarketService(): MarketService {
  return activeMarketService;
}

/**
 * Allows route contract tests to inject a deterministic service/repository without production mocks.
 */
export function setMarketServiceForTesting(service: MarketService | null): void {
  activeMarketService = service ?? createMarketService();
}
