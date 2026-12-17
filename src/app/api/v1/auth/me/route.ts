import { randomUUID } from 'node:crypto';
import type { NextResponse } from 'next/server';
import {
  createPrivateJsonResponse,
  getAuthService,
  handlePrivateRouteError,
} from '@/modules/identity';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request): Promise<NextResponse> {
  const requestId = randomUUID();

  try {
    const response = await getAuthService().getSessionResponse(request, requestId);
    return createPrivateJsonResponse(response, 200, requestId);
  } catch (error: unknown) {
    return handlePrivateRouteError(
      error,
      requestId,
      '[api/v1/auth/me]',
      'Erro interno ao consultar a sessão atual.',
    );
  }
}
