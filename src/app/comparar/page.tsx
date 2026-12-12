import type { Metadata } from 'next';
import { PageHeader } from '@/components/layout/page-header';
import { CompareWorkspace } from '@/components/domain/compare-workspace';
import { PageReveal } from '@/components/ui/motion-provider';

export const metadata: Metadata = {
  title: 'Comparar',
};

export default function CompararPage() {
  return (
    <PageReveal>
      <PageHeader
        title="Comparar veículos"
        description="Escolha versões equivalentes e visualize diferenças reais em unidades compatíveis, preservando lacunas e origem de cada dado."
        breadcrumbs={[{ label: 'Início', href: '/' }, { label: 'Comparar' }]}
        statusLabel="Seleção na Fase 3"
      />
      <CompareWorkspace />
    </PageReveal>
  );
}
