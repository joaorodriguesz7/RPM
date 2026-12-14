import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { sanitizeErrorMessage } from '@/infrastructure/db/env';
import { VehicleIdParamSchema } from '@/modules/catalog/domain/catalog-contracts';
import {
  COMPARISON_LIMITS,
  getComparisonService,
  isDbNotConfiguredError,
} from '@/modules/comparison';
import type { ComparePostRequest, CompareVehiclesResponse } from '@/shared/api-contracts';
import { DomainError, createApiErrorEnvelope, type FieldError } from '@/shared/errors';

export const dynamic = 'force-dynamic';

const READY_GET_CACHE_CONTROL = 'public, s-maxage=300, stale-while-revalidate=3600';
const MAX_COMPARE_IDS = COMPARISON_LIMITS.maxVersions;
const MIN_POST_COMPARE_IDS = COMPARISON_LIMITS.minVersions;
const MAX_POST_BODY_BYTES = 8_192;

const CompareQuerySchema = z.strictObject({
  ids: z
    .string({ error: 'Informe o parâmetro ids com 1 a 4 identificadores separados por vírgula.' })
    .trim()
    .min(1, 'Informe pelo menos 1 identificador de veículo em ids.')
    .max(1024, 'Parâmetro ids excede o tamanho máximo permitido.'),
  onlyDifferences: z
    .enum(['true', 'false'], {
      error: 'O parâmetro onlyDifferences deve ser "true" ou "false".',
    })
    .transform((value) => value === 'true')
    .optional(),
});

const ComparePostBodySchema = z.strictObject({
  ids: z
    .array(VehicleIdParamSchema, {
      error: `Informe o campo ids como uma lista com ${MIN_POST_COMPARE_IDS} a ${MAX_COMPARE_IDS} identificadores de veículos.`,
    })
    .min(
      MIN_POST_COMPARE_IDS,
      `A comparação exige entre ${MIN_POST_COMPARE_IDS} e ${MAX_COMPARE_IDS} identificadores de veículos.`,
    )
    .max(
      MAX_COMPARE_IDS,
      `A comparação aceita no máximo ${MAX_COMPARE_IDS} identificadores de veículos por requisição.`,
    ),
  onlyDifferences: z
    .boolean({ error: 'O campo onlyDifferences deve ser um valor booleano.' })
    .optional(),
});

function zodIssuesToFieldErrors(error: z.ZodError, defaultField: string): FieldError[] {
  return error.issues.map((issue) => ({
    field: issue.path.length > 0 ? issue.path.join('.') : defaultField,
    message: issue.message,
  }));
}

function deduplicatePreservingOrder(ids: readonly string[]): string[] {
  const unique: string[] = [];
  const seen = new Set<string>();
  for (const id of ids) {
    if (!seen.has(id)) {
      seen.add(id);
      unique.push(id);
    }
  }
  return unique;
}

function parseCompareQuery(searchParams: URLSearchParams): {
  ids: string[];
  onlyDifferences: boolean;
} {
  const rawRecord: Record<string, string> = {};
  const seenParams = new Set<string>();

  for (const [key, value] of searchParams.entries()) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
      throw new DomainError(
        'VALIDATION_ERROR',
        'Parâmetros de comparação inválidos.',
        400,
        [{ field: key, message: `Parâmetro não permitido: "${key}".` }],
      );
    }
    if (seenParams.has(key)) {
      throw new DomainError(
        'VALIDATION_ERROR',
        `Parâmetro duplicado na consulta: "${key}".`,
        400,
        [{ field: key, message: `Informe o parâmetro "${key}" apenas uma vez.` }],
      );
    }
    seenParams.add(key);
    Object.defineProperty(rawRecord, key, {
      value,
      enumerable: true,
      configurable: true,
      writable: true,
    });
  }

  const parsedQuery = CompareQuerySchema.safeParse(rawRecord);
  if (!parsedQuery.success) {
    throw new DomainError(
      'VALIDATION_ERROR',
      'Parâmetros de comparação inválidos.',
      400,
      zodIssuesToFieldErrors(parsedQuery.error, 'ids'),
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

  const validatedIds: string[] = [];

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
      const message =
        validatedId.error.issues[0]?.message ?? 'Identificador de veículo inválido.';
      throw new DomainError('VALIDATION_ERROR', message, 400, [
        { field: `ids[${idx}]`, message },
      ]);
    }

    validatedIds.push(validatedId.data);
  }

  const uniqueIds = deduplicatePreservingOrder(validatedIds);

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

  return {
    ids: uniqueIds,
    onlyDifferences: parsedQuery.data.onlyDifferences ?? false,
  };
}

function buildPayloadTooLargeResponse(requestId: string): NextResponse {
  return NextResponse.json(
    {
      error: {
        code: 'PAYLOAD_TOO_LARGE',
        message: `O corpo da requisição excede o limite máximo permitido (${MAX_POST_BODY_BYTES} bytes).`,
        requestId,
      },
    },
    {
      status: 413,
      headers: {
        'Cache-Control': 'no-store',
        'X-Request-Id': requestId,
      },
    },
  );
}

type ReadBodyResult =
  | { ok: true; text: string }
  | { ok: false; reason: 'too_large' | 'read_failed' };

async function readBoundedBodyText(
  request: Request,
  maxBytes: number,
): Promise<ReadBodyResult> {
  if (!request.body) {
    return { ok: true, text: '' };
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;

      if (totalBytes + value.byteLength > maxBytes) {
        await reader.cancel().catch(() => undefined);
        return { ok: false, reason: 'too_large' };
      }

      chunks.push(value);
      totalBytes += value.byteLength;
    }

    return { ok: true, text: Buffer.concat(chunks).toString('utf8') };
  } catch {
    return { ok: false, reason: 'read_failed' };
  }
}

function buildNotConfiguredResponse(requestId: string, generatedAt: string): NextResponse {
  const payload: CompareVehiclesResponse = {
    data: {
      vehicles: [],
      engineAnalysis: null,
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

function handleCompareRouteError(
  error: unknown,
  requestId: string,
  generatedAt: string,
): NextResponse {
  if (isDbNotConfiguredError(error)) {
    return buildNotConfiguredResponse(requestId, generatedAt);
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

export async function GET(request: Request): Promise<NextResponse> {
  const requestId = randomUUID();
  const generatedAt = new Date().toISOString();

  try {
    const url = new URL(request.url);
    const { ids, onlyDifferences } = parseCompareQuery(url.searchParams);

    const payload = await getComparisonService().compareVehicles(
      { ids, onlyDifferences, minIds: 1 },
      requestId,
    );

    return NextResponse.json(payload, {
      status: 200,
      headers: {
        'Cache-Control':
          payload.data.databaseState === 'ready' ? READY_GET_CACHE_CONTROL : 'no-store',
        'X-Request-Id': requestId,
      },
    });
  } catch (error: unknown) {
    return handleCompareRouteError(error, requestId, generatedAt);
  }
}

export async function POST(request: Request): Promise<NextResponse> {
  const requestId = randomUUID();
  const generatedAt = new Date().toISOString();

  try {
    const rawContentType = request.headers.get('content-type') ?? '';
    const mediaType = rawContentType.split(';')[0]?.trim().toLowerCase() ?? '';
    if (mediaType !== 'application/json') {
      return NextResponse.json(
        createApiErrorEnvelope(
          'VALIDATION_ERROR',
          'Cabeçalho Content-Type deve ser application/json.',
          requestId,
          [{ field: 'content-type', message: 'Utilize Content-Type: application/json.' }],
        ),
        {
          status: 415,
          headers: {
            'Cache-Control': 'no-store',
            'X-Request-Id': requestId,
          },
        },
      );
    }

    const contentLengthHeader = request.headers.get('content-length');
    if (contentLengthHeader !== null) {
      const declaredLength = Number(contentLengthHeader.trim());
      if (Number.isFinite(declaredLength) && declaredLength > MAX_POST_BODY_BYTES) {
        return buildPayloadTooLargeResponse(requestId);
      }
    }

    const bodyRead = await readBoundedBodyText(request, MAX_POST_BODY_BYTES);
    if (!bodyRead.ok) {
      if (bodyRead.reason === 'too_large') {
        return buildPayloadTooLargeResponse(requestId);
      }
      return NextResponse.json(
        createApiErrorEnvelope(
          'VALIDATION_ERROR',
          'Não foi possível ler o corpo da requisição.',
          requestId,
        ),
        {
          status: 400,
          headers: {
            'Cache-Control': 'no-store',
            'X-Request-Id': requestId,
          },
        },
      );
    }

    let rawBody: unknown;
    try {
      rawBody = JSON.parse(bodyRead.text);
    } catch {
      return NextResponse.json(
        createApiErrorEnvelope(
          'VALIDATION_ERROR',
          'Corpo JSON inválido ou malformado.',
          requestId,
        ),
        {
          status: 400,
          headers: {
            'Cache-Control': 'no-store',
            'X-Request-Id': requestId,
          },
        },
      );
    }

    if (typeof rawBody !== 'object' || rawBody === null || Array.isArray(rawBody)) {
      return NextResponse.json(
        createApiErrorEnvelope(
          'VALIDATION_ERROR',
          'O corpo da requisição deve ser um objeto JSON.',
          requestId,
        ),
        {
          status: 400,
          headers: {
            'Cache-Control': 'no-store',
            'X-Request-Id': requestId,
          },
        },
      );
    }

    const parsedBody = ComparePostBodySchema.safeParse(rawBody);
    if (!parsedBody.success) {
      throw new DomainError(
        'VALIDATION_ERROR',
        'Corpo de comparação inválido.',
        400,
        zodIssuesToFieldErrors(parsedBody.error, 'body'),
      );
    }

    const validatedRequest: ComparePostRequest = {
      ids: deduplicatePreservingOrder(parsedBody.data.ids),
      onlyDifferences: parsedBody.data.onlyDifferences ?? false,
    };

    if (validatedRequest.ids.length < MIN_POST_COMPARE_IDS) {
      throw new DomainError(
        'VALIDATION_ERROR',
        `Informe entre ${MIN_POST_COMPARE_IDS} e ${MAX_COMPARE_IDS} identificadores únicos de veículos para comparação.`,
        400,
        [
          {
            field: 'ids',
            message: `Recebido ${validatedRequest.ids.length} identificador único após deduplicação; mínimo exigido é ${MIN_POST_COMPARE_IDS}.`,
          },
        ],
      );
    }

    // Strictly read-only execution: zero implicit DB persistence on POST /api/v1/compare.
    const payload = await getComparisonService().compareVehicles(
      {
        ids: validatedRequest.ids,
        onlyDifferences: validatedRequest.onlyDifferences,
        minIds: MIN_POST_COMPARE_IDS,
      },
      requestId,
    );

    return NextResponse.json(payload, {
      status: 200,
      headers: {
        'Cache-Control': 'no-store',
        'X-Request-Id': requestId,
      },
    });
  } catch (error: unknown) {
    return handleCompareRouteError(error, requestId, generatedAt);
  }
}
