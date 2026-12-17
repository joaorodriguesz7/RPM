import { randomUUID } from 'node:crypto';
import type { NextResponse } from 'next/server';
import {
  assertSameOriginMutation,
  buildClearSessionCookieHeader,
  createPrivateJsonResponse,
  getAuthService,
  handlePrivateRouteError,
  readStrictJsonBody,
} from '@/modules/identity';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function DELETE(request: Request): Promise<NextResponse> {
  const requestId = randomUUID();

  try {
    assertSameOriginMutation(request);
    const { user } = await getAuthService().requireAuthenticatedUser(request);
    const body = await readStrictJsonBody(request);
    const response = await getAuthService().deleteAccount(user.id, body, requestId);

    return createPrivateJsonResponse(response, 200, requestId, {
      'Set-Cookie': buildClearSessionCookieHeader(),
    });
  } catch (error: unknown) {
    return handlePrivateRouteError(
      error,
      requestId,
      '[api/v1/me]',
      'Erro interno ao excluir a conta do usuário.',
    );
  }
}
