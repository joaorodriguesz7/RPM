import { Suspense } from 'react';
import type { Metadata } from 'next';
import { PageHeader } from '@/components/layout/page-header';
import { CompareWorkspace } from '@/components/domain/compare-workspace';
import { PageReveal } from '@/components/ui/motion-provider';
import { Skeleton } from '@/components/ui/skeleton';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Comparar',
};

function CompareFallback() {
  return (
    <div className="space-y-4" role="status" aria-label="Preparando comparador de veículos">
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <Skeleton className="h-52 w-full rounded-[14px]" />
        <Skeleton className="h-52 w-full rounded-[14px]" />
      </div>
      <Skeleton className="h-72 w-full rounded-[14px]" />
    </div>
  );
}

export default function CompararPage() {
  return (
    <PageReveal>
      <PageHeader
        title="Comparar veículos"
        description="Escolha de 2 a 4 versões reais e visualize diferenças verificadas em unidades compatíveis, preservando lacunas e origem de cada dado."
        breadcrumbs={[{ label: 'Início', href: '/' }, { label: 'Comparar' }]}
        statusLabel="2 a 4 versões · FIPE + PBEV"
        statusVariant="ruby"
      />
      <Suspense fallback={<CompareFallback />}>
        <CompareWorkspace />
      </Suspense>
    </PageReveal>
  );
}
