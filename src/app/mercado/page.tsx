import { Suspense } from 'react';
import type { Metadata } from 'next';
import { PageHeader } from '@/components/layout/page-header';
import { MarketWorkspace } from '@/components/domain/market-workspace';
import { PageReveal } from '@/components/ui/motion-provider';
import { Skeleton, SkeletonCard } from '@/components/ui/skeleton';

export const metadata: Metadata = {
  title: 'Mercado e FIPE',
};

function MarketFallback() {
  return (
    <div className="space-y-5" role="status" aria-label="Preparando painel Mercado FIPE">
      <Skeleton className="h-20 w-full rounded-[16px]" />
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <SkeletonCard />
        <SkeletonCard />
        <SkeletonCard />
      </div>
      <Skeleton className="h-[400px] w-full rounded-[16px]" />
    </div>
  );
}

export default function MercadoPage() {
  return (
    <PageReveal>
      <PageHeader
        title="Mercado e FIPE"
        description="Entenda o valor de referência dos automóveis no Brasil ao longo do tempo, com mês, fonte e lacunas sempre explícitos."
        breadcrumbs={[{ label: 'Início', href: '/' }, { label: 'Mercado' }]}
        statusLabel="Referência FIPE · BRL"
      />
      <Suspense fallback={<MarketFallback />}>
        <MarketWorkspace />
      </Suspense>
    </PageReveal>
  );
}
