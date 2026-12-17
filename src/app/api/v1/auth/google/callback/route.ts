import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import {
  PRIVATE_NO_STORE_CACHE_CONTROL,
  buildClearOAuthStateCookieHeader,
  buildSessionSetCookieHeader,
  enforceAuthRateLimit,
  getAuthService,
  handlePrivateRouteError,
  readOAuthStateCookieFromRequest,
  readSessionTokenFromRequest,
} from '@/modules/identity';
import { DomainError } from '@/shared/errors';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

function resolveRedirectOrigin(requestOrigin: string): string {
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
  return requestOrigin;
}

export async function GET(request: Request): Promise<NextResponse> {
  const requestId = randomUUID();

  try {
    enforceAuthRateLimit(request, 'oauth');
    const url = new URL(request.url);
    const requestOrigin = url.origin;
    const targetOrigin = resolveRedirectOrigin(requestOrigin);
    const oauthError = url.searchParams.get('error');

    if (oauthError) {
      const redirectUrl = new URL('/garagem?auth_error=oauth_cancelled', targetOrigin);
      const response = NextResponse.redirect(redirectUrl, { status: 302 });
      response.headers.set('Cache-Control', PRIVATE_NO_STORE_CACHE_CONTROL);
      response.headers.set('X-Request-Id', requestId);
      response.headers.append('Set-Cookie', buildClearOAuthStateCookieHeader());
      return response;
    }

    const code = url.searchParams.get('code') ?? '';
    const state = url.searchParams.get('state') ?? '';
    const stateCookieHash = readOAuthStateCookieFromRequest(request);
    const existingRawSessionToken = readSessionTokenFromRequest(request);

    const { rawSessionToken } = await getAuthService().completeGoogleOAuth({
      code,
      state,
      stateCookieHash,
      requestOrigin,
      existingRawSessionToken,
    });

    const response = NextResponse.redirect(new URL('/garagem', targetOrigin), { status: 302 });
    response.headers.set('Cache-Control', PRIVATE_NO_STORE_CACHE_CONTROL);
    response.headers.set('X-Request-Id', requestId);
    response.headers.append('Set-Cookie', buildSessionSetCookieHeader(rawSessionToken));
    response.headers.append('Set-Cookie', buildClearOAuthStateCookieHeader());
    return response;
  } catch (error: unknown) {
    const errorResponse = handlePrivateRouteError(
      error,
      requestId,
      '[api/v1/auth/google/callback]',
      'Erro interno ao concluir autenticação com o Google.',
    );
    errorResponse.headers.append('Set-Cookie', buildClearOAuthStateCookieHeader());
    return errorResponse;
  }
}
