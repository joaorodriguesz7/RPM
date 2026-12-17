import { randomUUID } from 'node:crypto';
import type { NextResponse } from 'next/server';
import { getGarageService } from '@/modules/garage';
import {
  assertSameOriginMutation,
  createPrivateJsonResponse,
  getAuthService,
  handlePrivateRouteError,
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

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string; entryId: string }> },
): Promise<NextResponse> {
  const requestId = randomUUID();

  try {
    assertSameOriginMutation(request);
    const { user } = await getAuthService().requireAuthenticatedUser(request);
    const { id, entryId } = await context.params;
    const payload = await getGarageService().deleteService(
      user.id,
      decodeRouteParam(id, 'id'),
      decodeRouteParam(entryId, 'entryId'),
      requestId,
    );
    return createPrivateJsonResponse(payload, 200, requestId);
  } catch (error: unknown) {
    return handlePrivateRouteError(
      error,
      requestId,
      '[api/v1/me/garage/[id]/services/[entryId]:DELETE]',
      'Erro interno ao excluir registro de manutenção.',
    );
  }
}
