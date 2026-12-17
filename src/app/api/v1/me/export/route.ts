import { randomUUID } from 'node:crypto';
import type { NextResponse } from 'next/server';
import { getGarageService } from '@/modules/garage';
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
    const { user } = await getAuthService().requireAuthenticatedUser(request);
    const payload = await getGarageService().exportAccountData(user, requestId);

    return createPrivateJsonResponse(payload, 200, requestId, {
      'Content-Disposition': 'attachment; filename="rpm-meus-dados.json"',
    });
  } catch (error: unknown) {
    return handlePrivateRouteError(
      error,
      requestId,
      '[api/v1/me/export]',
      'Erro interno ao exportar os dados da conta.',
    );
  }
}
