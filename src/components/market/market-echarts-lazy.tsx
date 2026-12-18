'use client';

import dynamic from 'next/dynamic';
import { Skeleton } from '@/components/ui/skeleton';

export const FIPE_SERIES_COLORS = ['#DC7387', '#60A5FA', '#34D399', '#F59E0B'] as const;

export const MarketEchartsLazy = dynamic(
  () => import('./fipe-echarts-chart').then((mod) => mod.FipeEchartsChart),
  {
    ssr: false,
    loading: () => (
      <div
        role="status"
        aria-label="Carregando gráfico histórico FIPE"
        className="space-y-3 rounded-[14px] border border-white/[0.08] bg-rpm-surface p-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Skeleton className="h-4 w-44" />
            <Skeleton className="h-4 w-32" />
          </div>
          <Skeleton className="h-8 w-36" />
        </div>
        <Skeleton className="h-[320px] sm:h-[360px] w-full rounded-[12px]" />
        <span className="sr-only">Carregando gráfico interativo FIPE sob demanda...</span>
      </div>
    ),
  },
);
