import { randomUUID } from 'node:crypto';
import { Suspense } from 'react';
import type { Metadata } from 'next';
import { PageHeader } from '@/components/layout/page-header';
import { CompareWorkspace } from '@/components/domain/compare-workspace';
import { PageReveal } from '@/components/ui/motion-provider';
import { Skeleton } from '@/components/ui/skeleton';
import { VehicleIdParamSchema } from '@/modules/catalog/domain/catalog-contracts';
import { getComparisonService } from '@/modules/comparison/application/comparison-service';
import type { CompareVehiclesResponse } from '@/shared/api-contracts';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Comparar',
};

function parseInitialVehicleIds(raw: string | string[] | undefined): string[] {
  const entries = Array.isArray(raw) ? raw : raw ? [raw] : [];
  const unique: string[] = [];

  for (const entry of entries) {
    for (const part of entry.split(',')) {
      const trimmed = part.trim();
      if (!trimmed || unique.length >= 4) continue;
      const parsed = VehicleIdParamSchema.safeParse(trimmed);
      if (parsed.success && !unique.includes(parsed.data)) {
        unique.push(parsed.data);
      }
    }
  }

  return unique;
}

function parseOnlyDifferences(raw: string | string[] | undefined): boolean {
  const candidate = Array.isArray(raw) ? raw[0] : raw;
  const normalized = candidate?.trim().toLowerCase();
  return normalized === 'true' || normalized === '1';
}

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

export default async function CompararPage({
  searchParams,
}: {
  searchParams: Promise<{ v?: string | string[]; diff?: string | string[] }>;
}) {
  const resolvedParams = await searchParams;
  const initialVehicleIds = parseInitialVehicleIds(resolvedParams?.v);
  const initialOnlyDifferences = parseOnlyDifferences(resolvedParams?.diff);

  let initialComparison: CompareVehiclesResponse | undefined;
  if (initialVehicleIds.length >= 1) {
    try {
      initialComparison = await getComparisonService().compareVehicles(
        { ids: initialVehicleIds, onlyDifferences: initialOnlyDifferences },
        randomUUID(),
      );
    } catch {
      initialComparison = undefined;
    }
  }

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
        <CompareWorkspace
          initialComparison={initialComparison}
          initialVehicleIds={initialVehicleIds}
          initialOnlyDifferences={initialOnlyDifferences}
        />
      </Suspense>
    </PageReveal>
  );
}
