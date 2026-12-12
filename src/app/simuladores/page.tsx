import type { Metadata } from 'next';
import { PageHeader } from '@/components/layout/page-header';
import { SimulatorsWorkbench } from '@/components/simulators/simulators-workbench';
import { PageReveal } from '@/components/ui/motion-provider';

export const metadata: Metadata = {
  title: 'Simuladores',
};

export default function SimuladoresPage() {
  return (
    <PageReveal>
      <PageHeader
        title="Simuladores"
        description="Planeje financiamento, amortização extraordinária, consórcio, combustível e custo de propriedade com memória de cálculo determinística e sem recomendações comerciais."
        breadcrumbs={[{ label: 'Início', href: '/' }, { label: 'Simuladores' }]}
        statusLabel="Motores ativos · Fase 2"
        statusVariant="verified"
      />
      <SimulatorsWorkbench />
    </PageReveal>
  );
}
