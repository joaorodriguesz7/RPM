import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { sanitizeErrorMessage } from '@/infrastructure/db/env';
import { getMarketService } from '@/modules/market/application/market-service';
import { DomainError, createApiErrorEnvelope } from '@/shared/errors';

export const dynamic = 'force-dynamic';

const READY_CACHE_CONTROL = 'public, s-maxage=300, stale-while-revalidate=3600';

function searchParamsToRecord(searchParams: URLSearchParams): Record<string, string | undefined> {
  const out: Record<string, string | undefined> = {};
  for (const [key, value] of searchParams.entries()) {
    const trimmed = value.trim();
    if (trimmed.length > 0) {
      out[key] = trimmed;
    }
  }
  return out;
}

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const requestId = randomUUID();

  try {
    const { id } = await context.params;
    let decodedId: string;
    try {
      decodedId = decodeURIComponent(id);
    } catch {
      throw new DomainError('VALIDATION_ERROR', 'Identificador de veículo com codificação URL inválida.', 400);
    }
    const url = new URL(request.url);
    const queryRecord = searchParamsToRecord(url.searchParams);

    const response = await getMarketService().getVehicleHistory(
      decodedId,
      queryRecord,
      requestId,
    );

    const cacheControl =
      response.data.databaseState === 'ready' ? READY_CACHE_CONTROL : 'no-store';

    return NextResponse.json(response, {
      status: 200,
      headers: {
        'Cache-Control': cacheControl,
        'X-Request-Id': requestId,
      },
    });
  } catch (error: unknown) {
    if (error instanceof DomainError) {
      if (error.status >= 500) {
        console.error('[api/v1/market/[id]/history]', {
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
            : 'Erro interno ao consultar o histórico FIPE do veículo.'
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

    console.error('[api/v1/market/[id]/history]', {
      requestId,
      error: sanitizeErrorMessage(error),
    });

    return NextResponse.json(
      createApiErrorEnvelope(
        'INTERNAL_ERROR',
        'Erro interno ao consultar o histórico FIPE do veículo.',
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
