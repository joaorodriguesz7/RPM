import type { Metadata } from 'next';
import { PageHeader } from '@/components/layout/page-header';
import { GarageWorkspace } from '@/components/domain/garage-workspace';
import { PageReveal } from '@/components/ui/motion-provider';

export const metadata: Metadata = {
  title: 'Minha garagem',
};

export default function GaragemPage() {
  return (
    <PageReveal>
      <PageHeader
        title="Minha garagem"
        description="Acompanhe seu automóvel vinculado à versão real, quilometragem, abastecimentos, manutenção e palco Ruby Studio sob demanda."
        breadcrumbs={[{ label: 'Início', href: '/' }, { label: 'Minha garagem' }]}
        statusLabel="Ruby Studio · Garagem pessoal"
        statusVariant="verified"
      />
      <GarageWorkspace />
    </PageReveal>
  );
}
