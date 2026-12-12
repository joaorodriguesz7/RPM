import type { Metadata } from 'next';
import { PageHeader } from '@/components/layout/page-header';
import { ExploreWorkspace } from '@/components/domain/explore-workspace';
import { PageReveal } from '@/components/ui/motion-provider';

export const metadata: Metadata = {
  title: 'Explorar',
};

export default function ExplorarPage() {
  return (
    <PageReveal>
      <PageHeader
        title="Explorar veículos"
        description="A enciclopédia automotiva brasileira, organizada por fabricante, modelo, geração, versão e ano-modelo."
        breadcrumbs={[{ label: 'Início', href: '/' }, { label: 'Explorar' }]}
        statusLabel="Catálogo na Fase 3"
      />
      <ExploreWorkspace />
    </PageReveal>
  );
}
