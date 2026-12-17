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

export async function DELETE(
  request: Request,
  context: { params: Promise<{ versionId: string }> },
): Promise<NextResponse> {
  const requestId = randomUUID();

  try {
    assertSameOriginMutation(request);
    const { user } = await getAuthService().requireAuthenticatedUser(request);
    const { versionId } = await context.params;
    let decodedVersionId: string;
    try {
      decodedVersionId = decodeURIComponent(versionId);
    } catch {
      throw new DomainError('VALIDATION_ERROR', 'Parâmetro versionId com codificação URL inválida.', 400);
    }

    const payload = await getGarageService().removeFavorite(user.id, decodedVersionId, requestId);
    return createPrivateJsonResponse(payload, 200, requestId);
  } catch (error: unknown) {
    return handlePrivateRouteError(
      error,
      requestId,
      '[api/v1/me/favorites/[versionId]:DELETE]',
      'Erro interno ao remover favorito.',
    );
  }
}
