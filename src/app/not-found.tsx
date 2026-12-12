import Link from 'next/link';
import { Calculator, Compass, Home } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/states';

export default function NotFound() {
  return (
    <div className="mx-auto max-w-xl py-12">
      <EmptyState
        eyebrow="Erro 404"
        title="Página não encontrada no RPM"
        description="O endereço solicitado não corresponde a uma das 6 áreas da plataforma ou a um registro disponível nesta fase."
        icon={<Compass className="h-5 w-5 text-[#DC7387]" aria-hidden="true" />}
        action={
          <>
            <Link href="/">
              <Button variant="primary" size="sm">
                <Home className="h-3.5 w-3.5" aria-hidden="true" />
                Voltar ao início
              </Button>
            </Link>
            <Link href="/simuladores">
              <Button variant="secondary" size="sm">
                <Calculator className="h-3.5 w-3.5" aria-hidden="true" />
                Abrir simuladores
              </Button>
            </Link>
          </>
        }
      />
    </div>
  );
}
