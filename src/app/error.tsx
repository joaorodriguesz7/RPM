'use client';

import { useEffect } from 'react';
import { ErrorState } from '@/components/ui/states';

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    // Log minimal digest client-side without exposing sensitive payload details
    if (error.digest) {
      console.error('[rpm] App error boundary digest:', error.digest);
    }
  }, [error]);

  return (
    <div className="mx-auto max-w-xl py-12">
      <ErrorState
        title="Ocorreu uma instabilidade ao carregar esta tela"
        message="Tente recarregar a visualização. Nenhum dado pessoal ou simulação foi comprometido."
        requestId={error.digest}
        onRetry={reset}
        retryLabel="Tentar novamente"
      />
    </div>
  );
}
