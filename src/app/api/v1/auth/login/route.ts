import { randomUUID } from 'node:crypto';
import type { NextResponse } from 'next/server';
import {
  assertSameOriginMutation,
  buildSessionSetCookieHeader,
  createPrivateJsonResponse,
  enforceAuthRateLimit,
  getAuthService,
  handlePrivateRouteError,
  readSessionTokenFromRequest,
  readStrictJsonBody,
} from '@/modules/identity';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(request: Request): Promise<NextResponse> {
  const requestId = randomUUID();

  try {
    assertSameOriginMutation(request);
    enforceAuthRateLimit(request, 'login');
    const body = await readStrictJsonBody(request);
    const existingRawToken = readSessionTokenFromRequest(request);

    const { response, rawSessionToken } = await getAuthService().login(
      body,
      requestId,
      existingRawToken,
    );

    return createPrivateJsonResponse(response, 200, requestId, {
      'Set-Cookie': buildSessionSetCookieHeader(rawSessionToken),
    });
  } catch (error: unknown) {
    return handlePrivateRouteError(
      error,
      requestId,
      '[api/v1/auth/login]',
      'Erro interno ao autenticar a conta.',
    );
  }
}
