import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { sanitizeErrorMessage } from '@/infrastructure/db/env';
import { getCatalogService } from '@/modules/catalog/application/catalog-service';
import { VehicleIdParamSchema } from '@/modules/catalog/domain/catalog-contracts';
import { getMarketService } from '@/modules/market/application/market-service';
import type {
  CompareVehicleColumnData,
  CompareVehiclesResponse,
  VehicleDetailResponse,
} from '@/shared/api-contracts';
import { DomainError, createApiErrorEnvelope } from '@/shared/errors';
import { computeCostPerCvBrl, computeWeightToPowerKgPerCv } from '@/shared/units';

export const dynamic = 'force-dynamic';

const READY_CACHE_CONTROL = 'public, s-maxage=300, stale-while-revalidate=3600';
const MAX_COMPARE_IDS = 4;
const NUMERIC_PATTERN = /^\d+(?:\.\d+)?$/;

const CompareQuerySchema = z.strictObject({
  ids: z
    .string({ error: 'Informe o parâmetro ids com 1 a 4 identificadores separados por vírgula.' })
    .trim()
    .min(1, 'Informe pelo menos 1 identificador de veículo em ids.')
    .max(1024, 'Parâmetro ids excede o tamanho máximo permitido.'),
});

function parseCompareIds(searchParams: URLSearchParams): string[] {
  const rawRecord: Record<string, string> = {};
  for (const [key, value] of searchParams.entries()) {
    rawRecord[key] = value;
  }

  const parsedQuery = CompareQuerySchema.safeParse(rawRecord);
  if (!parsedQuery.success) {
    throw new DomainError(
      'VALIDATION_ERROR',
      'Parâmetros de comparação inválidos.',
      400,
      parsedQuery.error.issues.map((issue) => ({
        field: issue.path.length > 0 ? issue.path.join('.') : 'ids',
        message: issue.message,
      })),
    );
  }

  const rawParts = parsedQuery.data.ids.split(',');
  if (rawParts.length > MAX_COMPARE_IDS * 2) {
    throw new DomainError(
      'VALIDATION_ERROR',
      `A comparação aceita entre 1 e ${MAX_COMPARE_IDS} veículos por requisição.`,
      400,
      [{ field: 'ids', message: `Máximo de ${MAX_COMPARE_IDS} identificadores permitido.` }],
    );
  }

  const uniqueIds: string[] = [];
  const seen = new Set<string>();

  for (let idx = 0; idx < rawParts.length; idx++) {
    const rawSegment = rawParts[idx]?.trim() ?? '';
    if (!rawSegment) {
      throw new DomainError(
        'VALIDATION_ERROR',
        'Identificador vazio encontrado no parâmetro ids.',
        400,
        [{ field: `ids[${idx}]`, message: 'Não informe separadores vazios em ids.' }],
      );
    }

    let decoded: string;
    try {
      decoded = decodeURIComponent(rawSegment);
    } catch {
      throw new DomainError(
        'VALIDATION_ERROR',
        'Identificador de veículo com codificação URL inválida.',
        400,
        [{ field: `ids[${idx}]`, message: 'Codificação URL inválida.' }],
      );
    }

    const validatedId = VehicleIdParamSchema.safeParse(decoded);
    if (!validatedId.success) {
      throw new DomainError(
        'VALIDATION_ERROR',
        validatedId.error.issues[0]?.message ?? 'Identificador de veículo inválido.',
        400,
        [
          {
            field: `ids[${idx}]`,
            message: validatedId.error.issues[0]?.message ?? 'Identificador inválido.',
          },
        ],
      );
    }

    if (!seen.has(validatedId.data)) {
      seen.add(validatedId.data);
      uniqueIds.push(validatedId.data);
    }
  }

  if (uniqueIds.length < 1 || uniqueIds.length > MAX_COMPARE_IDS) {
    throw new DomainError(
      'VALIDATION_ERROR',
      `Informe entre 1 e ${MAX_COMPARE_IDS} identificadores únicos de veículos para comparação.`,
      400,
      [
        {
          field: 'ids',
          message: `Recebido ${uniqueIds.length} identificador(es); permitido de 1 a ${MAX_COMPARE_IDS}.`,
        },
      ],
    );
  }

  return uniqueIds;
}

function extractVerifiedNumericSpec(
  detail: VehicleDetailResponse['data'],
  keys: readonly string[],
): string | null {
  for (const key of keys) {
    const found = detail.specs.find(
      (spec) => spec.key === key && spec.status === 'verified' && spec.value !== null,
    );
    if (found?.value) {
      const trimmed = found.value.trim();
      if (NUMERIC_PATTERN.test(trimmed)) {
        return trimmed;
      }
    }
  }
  return null;
}

function extractVerifiedPowerCv(detail: VehicleDetailResponse['data']): string | null {
  const fromSpec = extractVerifiedNumericSpec(detail, ['power_cv', 'power_cv_gasoline']);
  if (fromSpec) return fromSpec;

  const summary = detail.vehicle.engineSummary;
  if (summary) {
    const match = /\b(\d+(?:\.\d+)?)\s*cv\b/i.exec(summary);
    if (match?.[1] && NUMERIC_PATTERN.test(match[1])) {
      return match[1];
    }
  }

  return null;
}

function isDbNotConfiguredError(error: unknown): boolean {
  return (
    error instanceof DomainError &&
    error.code === 'SERVICE_UNAVAILABLE' &&
    error.message.includes('DATABASE_URL ausente')
  );
}

export async function GET(request: Request): Promise<NextResponse> {
  const requestId = randomUUID();
  const generatedAt = new Date().toISOString();

  try {
    const url = new URL(request.url);
    const ids = parseCompareIds(url.searchParams);

    const catalogService = getCatalogService();
    const marketService = getMarketService();

    const detailResults = await Promise.all(
      ids.map(async (id) => {
        try {
          return await catalogService.getVehicleDetail(id, requestId);
        } catch (error: unknown) {
          if (error instanceof DomainError && error.code === 'NOT_FOUND') {
            return null;
          }
          throw error;
        }
      }),
    );

    const foundDetails = detailResults.filter(
      (res): res is VehicleDetailResponse => res !== null,
    );

    const vehicles: CompareVehicleColumnData[] = await Promise.all(
      foundDetails.map(async (detailRes) => {
        const detail = detailRes.data;

        let yoy12mVariationPercent: string | null = null;
        try {
          const histRes = await marketService.getVehicleHistory(
            detail.vehicle.id,
            { period: '1y' },
            requestId,
          );
          if (
            histRes.data.series.observedCount >= 2 &&
            histRes.data.series.cumulativeVariationPercent !== null
          ) {
            yoy12mVariationPercent = histRes.data.series.cumulativeVariationPercent;
          }
        } catch (error: unknown) {
          if (!(error instanceof DomainError && error.code === 'NOT_FOUND')) {
            console.error('[api/v1/compare:history]', {
              requestId,
              vehicleId: detail.vehicle.id,
              error: sanitizeErrorMessage(error),
            });
          }
        }

        const curbWeightKg = extractVerifiedNumericSpec(detail, ['curb_weight_kg']);
        const powerCv = extractVerifiedPowerCv(detail);
        const fipePriceBrl =
          detail.vehicle.fipeStatus === 'verified' ? detail.vehicle.latestFipePriceBrl : null;

        return {
          detail,
          yoy12mVariationPercent,
          weightToPowerKgPerCv: computeWeightToPowerKgPerCv(curbWeightKg, powerCv),
          costPerCvBrl: computeCostPerCvBrl(fipePriceBrl, powerCv),
        };
      }),
    );

    let latestReferenceMonth: string | null = null;
    for (const col of vehicles) {
      const refMonth = col.detail.vehicle.latestFipeReferenceMonth;
      if (refMonth && (!latestReferenceMonth || refMonth > latestReferenceMonth)) {
        latestReferenceMonth = refMonth;
      }
    }

    const databaseState: CompareVehiclesResponse['data']['databaseState'] =
      vehicles.length > 0 ? 'ready' : 'empty';

    const payload: CompareVehiclesResponse = {
      data: {
        vehicles,
        databaseState,
      },
      meta: {
        requestId,
        latestReferenceMonth,
        generatedAt,
      },
    };

    return NextResponse.json(payload, {
      status: 200,
      headers: {
        'Cache-Control': databaseState === 'ready' ? READY_CACHE_CONTROL : 'no-store',
        'X-Request-Id': requestId,
      },
    });
  } catch (error: unknown) {
    if (isDbNotConfiguredError(error)) {
      const payload: CompareVehiclesResponse = {
        data: {
          vehicles: [],
          databaseState: 'not_configured',
        },
        meta: {
          requestId,
          latestReferenceMonth: null,
          generatedAt,
        },
      };
      return NextResponse.json(payload, {
        status: 200,
        headers: {
          'Cache-Control': 'no-store',
          'X-Request-Id': requestId,
        },
      });
    }

    if (error instanceof DomainError) {
      if (error.status >= 500) {
        console.error('[api/v1/compare]', {
          requestId,
          code: error.code,
          status: error.status,
          error: sanitizeErrorMessage(error),
        });
      }
      const safeMessage =
        error.status >= 500
          ? error.status === 503
            ? 'Serviço de banco de dados temporariamente indisponível.'
            : 'Erro interno ao comparar os veículos solicitados.'
          : error.message;
      return NextResponse.json(
        createApiErrorEnvelope(
          error.code,
          safeMessage,
          requestId,
          error.status < 500 ? error.fieldErrors : undefined,
        ),
        {
          status: error.status,
          headers: {
            'Cache-Control': 'no-store',
            'X-Request-Id': requestId,
          },
        },
      );
    }

    console.error('[api/v1/compare]', {
      requestId,
      error: sanitizeErrorMessage(error),
    });

    return NextResponse.json(
      createApiErrorEnvelope(
        'INTERNAL_ERROR',
        'Erro interno ao comparar os veículos solicitados.',
        requestId,
      ),
      {
        status: 500,
        headers: {
          'Cache-Control': 'no-store',
          'X-Request-Id': requestId,
        },
      },
    );
  }
}
