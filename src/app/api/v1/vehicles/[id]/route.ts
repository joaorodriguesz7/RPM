import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { sanitizeErrorMessage } from '@/infrastructure/db/env';
import { getCatalogService } from '@/modules/catalog/application/catalog-service';
import { DomainError, createApiErrorEnvelope } from '@/shared/errors';

export const dynamic = 'force-dynamic';

const READY_CACHE_CONTROL = 'public, s-maxage=300, stale-while-revalidate=3600';

export async function GET(
  _request: Request,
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
    const response = await getCatalogService().getVehicleDetail(decodedId, requestId);

    return NextResponse.json(response, {
      status: 200,
      headers: {
        'Cache-Control': READY_CACHE_CONTROL,
        'X-Request-Id': requestId,
      },
    });
  } catch (error: unknown) {
    if (error instanceof DomainError) {
      if (error.status >= 500) {
        console.error('[api/v1/vehicles/[id]]', {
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
            : 'Erro interno ao consultar a ficha do veículo.'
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

    console.error('[api/v1/vehicles/[id]]', {
      requestId,
      error: sanitizeErrorMessage(error),
    });

    return NextResponse.json(
      createApiErrorEnvelope(
        'INTERNAL_ERROR',
        'Erro interno ao consultar a ficha do veículo.',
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
