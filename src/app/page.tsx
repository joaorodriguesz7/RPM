import { randomUUID } from 'node:crypto';
import type { Metadata } from 'next';
import { GET as getHealthRoute } from '@/app/api/v1/health/route';
import { HomeWorkspace } from '@/components/domain/home-workspace';
import { PageReveal } from '@/components/ui/motion-provider';
import { getCatalogService } from '@/modules/catalog/application/catalog-service';
import { getMarketService } from '@/modules/market/application/market-service';
import type {
  CatalogListResponse,
  HealthCheckResponse,
  MarketRankingsResponse,
} from '@/shared/api-contracts';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Início',
};

export default async function HomePage() {
  const requestId = randomUUID();

  const [catalogOutcome, rankingsOutcome, healthOutcome] = await Promise.allSettled([
    getCatalogService().listCatalog({ limit: '4', sort: 'relevance', view: 'curated' }, requestId),
    getMarketService().getRankings(
      { metric: 'top_depreciation', period: '1y', limit: '5' },
      requestId,
    ),
    getHealthRoute().then((response) => response.json() as Promise<HealthCheckResponse>),
  ]);

  const initialCatalog: CatalogListResponse | undefined =
    catalogOutcome.status === 'fulfilled' ? catalogOutcome.value : undefined;
  const initialRankings: MarketRankingsResponse | undefined =
    rankingsOutcome.status === 'fulfilled' ? rankingsOutcome.value : undefined;
  const initialHealth: HealthCheckResponse | undefined =
    healthOutcome.status === 'fulfilled' ? healthOutcome.value : undefined;

  return (
    <PageReveal>
      <HomeWorkspace
        initialCatalog={initialCatalog}
        initialRankings={initialRankings}
        initialHealth={initialHealth}
      />
    </PageReveal>
  );
}
