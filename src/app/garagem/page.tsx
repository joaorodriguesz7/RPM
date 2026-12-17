import type { Metadata } from 'next';
import { PageHeader } from '@/components/layout/page-header';
import { GarageWorkspace } from '@/components/domain/garage-workspace';
import { PageReveal } from '@/components/ui/motion-provider';

export const metadata: Metadata = {
  title: 'Minha garagem',
};

export default async function GaragemPage({
  searchParams,
}: {
  searchParams: Promise<{ auth_error?: string | string[] }>;
}) {
  const resolved = await searchParams;
  const rawAuthError = Array.isArray(resolved?.auth_error)
    ? resolved.auth_error[0]
    : resolved?.auth_error;
  const initialAuthError =
    rawAuthError === 'oauth_cancelled' ? 'oauth_cancelled' : undefined;

  return (
    <PageReveal>
      <PageHeader
        title="Minha garagem"
        description="Acompanhe seu automóvel vinculado à versão real, quilometragem, abastecimentos, manutenção e palco Ruby Studio sob demanda."
        breadcrumbs={[{ label: 'Início', href: '/' }, { label: 'Minha garagem' }]}
        statusLabel="Ruby Studio · Garagem pessoal"
        statusVariant="verified"
      />
      <GarageWorkspace initialAuthError={initialAuthError} />
    </PageReveal>
  );
}
