import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import {
  PRIVATE_NO_STORE_CACHE_CONTROL,
  buildOAuthStateCookieHeader,
  enforceAuthRateLimit,
  getAuthService,
  handlePrivateRouteError,
} from '@/modules/identity';
import { DomainError } from '@/shared/errors';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

function resolveOAuthRequestOrigin(requestUrl: string): string {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (configured) {
    try {
      const parsed = new URL(configured);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return parsed.origin;
      }
    } catch {
      // Fall through to validation below
    }
  }
  if (process.env.NODE_ENV === 'production') {
    throw new DomainError(
      'SERVICE_UNAVAILABLE',
      'NEXT_PUBLIC_APP_URL não configurada para redirecionamento OAuth seguro.',
      503,
    );
  }
  return new URL(requestUrl).origin;
}

export async function GET(request: Request): Promise<NextResponse> {
  const requestId = randomUUID();

  try {
    enforceAuthRateLimit(request, 'oauth');
    const requestOrigin = resolveOAuthRequestOrigin(request.url);
    const { authorizationUrl, stateHash } =
      await getAuthService().initiateGoogleOAuth(requestOrigin);

    const response = NextResponse.redirect(authorizationUrl, { status: 302 });
    response.headers.set('Cache-Control', PRIVATE_NO_STORE_CACHE_CONTROL);
    response.headers.set('X-Request-Id', requestId);
    response.headers.append('Set-Cookie', buildOAuthStateCookieHeader(stateHash));
    return response;
  } catch (error: unknown) {
    return handlePrivateRouteError(
      error,
      requestId,
      '[api/v1/auth/google]',
      'Erro interno ao iniciar autenticação com o Google.',
    );
  }
}
