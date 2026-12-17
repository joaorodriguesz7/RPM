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
    const payload = await getGarageService().listGarageVehicles(user.id, requestId);
    return createPrivateJsonResponse(payload, 200, requestId);
  } catch (error: unknown) {
    return handlePrivateRouteError(
      error,
      requestId,
      '[api/v1/me/garage:GET]',
      'Erro interno ao listar os veículos da garagem.',
    );
  }
}

export async function POST(request: Request): Promise<NextResponse> {
  const requestId = randomUUID();

  try {
    assertSameOriginMutation(request);
    const { user } = await getAuthService().requireAuthenticatedUser(request);
    const body = await readStrictJsonBody(request);
    const payload = await getGarageService().createGarageVehicle(user.id, body, requestId);
    return createPrivateJsonResponse(payload, 201, requestId);
  } catch (error: unknown) {
    return handlePrivateRouteError(
      error,
      requestId,
      '[api/v1/me/garage:POST]',
      'Erro interno ao cadastrar veículo na garagem.',
    );
  }
}
