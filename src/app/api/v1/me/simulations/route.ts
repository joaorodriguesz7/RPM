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

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request): Promise<NextResponse> {
  const requestId = randomUUID();

  try {
    const { user } = await getAuthService().requireAuthenticatedUser(request);
    const url = new URL(request.url);
    const rawType =
      url.searchParams.get('type') ?? url.searchParams.get('simulationType') ?? undefined;
    const payload = await getGarageService().listSavedSimulations(user.id, requestId, rawType);
    return createPrivateJsonResponse(payload, 200, requestId);
  } catch (error: unknown) {
    return handlePrivateRouteError(
      error,
      requestId,
      '[api/v1/me/simulations:GET]',
      'Erro interno ao listar simulações salvas.',
    );
  }
}

export async function POST(request: Request): Promise<NextResponse> {
  const requestId = randomUUID();

  try {
    assertSameOriginMutation(request);
    const { user } = await getAuthService().requireAuthenticatedUser(request);
    const body = await readStrictJsonBody(request);
    const payload = await getGarageService().createSavedSimulation(user.id, body, requestId);
    return createPrivateJsonResponse(payload, 201, requestId);
  } catch (error: unknown) {
    return handlePrivateRouteError(
      error,
      requestId,
      '[api/v1/me/simulations:POST]',
      'Erro interno ao salvar simulação.',
    );
  }
}
