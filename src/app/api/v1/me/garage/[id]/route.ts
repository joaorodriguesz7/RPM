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
    const payload = await getGarageService().getGarageVehicleDetail(
      user.id,
      decodeRouteParam(id, 'id'),
      requestId,
    );
    return createPrivateJsonResponse(payload, 200, requestId);
  } catch (error: unknown) {
    return handlePrivateRouteError(
      error,
      requestId,
      '[api/v1/me/garage/[id]:GET]',
      'Erro interno ao consultar detalhes do veículo.',
    );
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const requestId = randomUUID();

  try {
    assertSameOriginMutation(request);
    const { user } = await getAuthService().requireAuthenticatedUser(request);
    const { id } = await context.params;
    const body = await readStrictJsonBody(request);
    const payload = await getGarageService().updateGarageVehicle(
      user.id,
      decodeRouteParam(id, 'id'),
      body,
      requestId,
    );
    return createPrivateJsonResponse(payload, 200, requestId);
  } catch (error: unknown) {
    return handlePrivateRouteError(
      error,
      requestId,
      '[api/v1/me/garage/[id]:PATCH]',
      'Erro interno ao atualizar veículo da garagem.',
    );
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const requestId = randomUUID();

  try {
    assertSameOriginMutation(request);
    const { user } = await getAuthService().requireAuthenticatedUser(request);
    const { id } = await context.params;
    const payload = await getGarageService().deleteGarageVehicle(
      user.id,
      decodeRouteParam(id, 'id'),
      requestId,
    );
    return createPrivateJsonResponse(payload, 200, requestId);
  } catch (error: unknown) {
    return handlePrivateRouteError(
      error,
      requestId,
      '[api/v1/me/garage/[id]:DELETE]',
      'Erro interno ao excluir veículo da garagem.',
    );
  }
}
