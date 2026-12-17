import { randomUUID } from 'node:crypto';
import type { NextResponse } from 'next/server';
import { getGarageService } from '@/modules/garage';
import {
  assertSameOriginMutation,
  createPrivateJsonResponse,
  getAuthService,
  handlePrivateRouteError,
  readStrictJsonBody,
} from '@/modules/identity';
import { DomainError } from '@/shared/errors';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

function decodeRouteParam(value: string, paramName: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    throw new DomainError(
      'VALIDATION_ERROR',
      `Parâmetro ${paramName} com codificação URL inválida.`,
      400,
    );
  }
}

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const requestId = randomUUID();

  try {
    const { user } = await getAuthService().requireAuthenticatedUser(request);
    const { id } = await context.params;
    const payload = await getGarageService().listOdometer(
      user.id,
      decodeRouteParam(id, 'id'),
      requestId,
    );
    return createPrivateJsonResponse(payload, 200, requestId);
  } catch (error: unknown) {
    return handlePrivateRouteError(
      error,
      requestId,
      '[api/v1/me/garage/[id]/odometer:GET]',
      'Erro interno ao listar leituras de hodômetro.',
    );
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const requestId = randomUUID();

  try {
    assertSameOriginMutation(request);
    const { user } = await getAuthService().requireAuthenticatedUser(request);
    const { id } = await context.params;
    const body = await readStrictJsonBody(request);
    const payload = await getGarageService().addOdometer(
      user.id,
      decodeRouteParam(id, 'id'),
      body,
      requestId,
    );
    return createPrivateJsonResponse(payload, 201, requestId);
  } catch (error: unknown) {
    return handlePrivateRouteError(
      error,
      requestId,
      '[api/v1/me/garage/[id]/odometer:POST]',
      'Erro interno ao registrar leitura de hodômetro.',
    );
  }
}
