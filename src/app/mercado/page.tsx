import type { Metadata } from 'next';
import { PageHeader } from '@/components/layout/page-header';
import { MarketWorkspace } from '@/components/domain/market-workspace';
import { PageReveal } from '@/components/ui/motion-provider';

export const metadata: Metadata = {
  title: 'Mercado e FIPE',
};

export default function MercadoPage() {
  return (
    <PageReveal>
      <PageHeader
        title="Mercado e FIPE"
        description="Entenda o valor de referência dos automóveis no Brasil ao longo do tempo, com mês, fonte e lacunas sempre explícitos."
        breadcrumbs={[{ label: 'Início', href: '/' }, { label: 'Mercado' }]}
        statusLabel="Ingestão FIPE · Fase 3"
      />
      <MarketWorkspace />
    </PageReveal>
  );
}
