import { randomUUID } from 'node:crypto';
import type { NextResponse } from 'next/server';
import {
  assertSameOriginMutation,
  buildClearSessionCookieHeader,
  createPrivateJsonResponse,
  getAuthService,
  handlePrivateRouteError,
} from '@/modules/identity';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(request: Request): Promise<NextResponse> {
  const requestId = randomUUID();

  try {
    assertSameOriginMutation(request);
    const response = await getAuthService().logout(request, requestId);

    return createPrivateJsonResponse(response, 200, requestId, {
      'Set-Cookie': buildClearSessionCookieHeader(),
    });
  } catch (error: unknown) {
    return handlePrivateRouteError(
      error,
      requestId,
      '[api/v1/auth/logout]',
      'Erro interno ao encerrar a sessão.',
    );
  }
}
