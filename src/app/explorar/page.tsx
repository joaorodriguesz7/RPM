import { Suspense } from 'react';
import type { Metadata } from 'next';
import { PageHeader } from '@/components/layout/page-header';
import { ExploreWorkspace } from '@/components/domain/explore-workspace';
import { PageReveal } from '@/components/ui/motion-provider';
import { Skeleton } from '@/components/ui/skeleton';

export const metadata: Metadata = {
  title: 'Explorar',
};

function ExploreFallback() {
  return (
    <div className="space-y-5" role="status" aria-label="Preparando catálogo Explorar">
      <Skeleton className="h-36 w-full rounded-[16px]" />
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {Array.from({ length: 6 }).map((_, index) => (
          <Skeleton key={index} className="h-80 w-full rounded-[16px]" />
        ))}
      </div>
    </div>
  );
}

export default function ExplorarPage() {
  return (
    <PageReveal>
      <PageHeader
        title="Explorar veículos"
        description="A enciclopédia automotiva brasileira, organizada por fabricante, modelo, geração, versão e ano-modelo."
        breadcrumbs={[{ label: 'Início', href: '/' }, { label: 'Explorar' }]}
        statusLabel="Catálogo FIPE + PBEV"
      />
      <Suspense fallback={<ExploreFallback />}>
        <ExploreWorkspace />
      </Suspense>
    </PageReveal>
  );
}
