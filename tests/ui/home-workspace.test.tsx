// @vitest-environment jsdom
import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type {
  AuthSessionResponse,
  CatalogListResponse,
  FavoritesListResponse,
  HealthCheckResponse,
  MarketRankingsResponse,
} from '@/shared/api-contracts';
import { AuthProvider } from '@/components/providers/auth-provider';
import { HomeWorkspace } from '@/components/domain/home-workspace';
import { mapCatalogSummaryToCardData, VehicleCard } from '@/components/domain/vehicle-card';
import { ToastProvider } from '@/components/ui/toast';

vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children: ReactNode;
    [key: string]: unknown;
  }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

beforeAll(() => {
  if (typeof globalThis.ResizeObserver === 'undefined') {
    globalThis.ResizeObserver = class ResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  }
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const HEALTH_FIXTURE: HealthCheckResponse = {
  status: 'ok',
  service: 'rpm',
  databaseConfigured: true,
  database: {
    reachable: true,
    schemaReady: true,
    tablesCount: 16,
    activeVersionsCount: 2450,
    withFipeCount: 2400,
    withPbevCount: 412,
    withCuratedSpecsCount: 20,
    latestReferenceMonth: '2026-12',
    endpointFingerprint: 'neon-ep-test',
    diagnosticCode: 'ok',
  },
  timestamp: '2026-12-13T01:00:00.000Z',
};

const CATALOG_FIXTURE: CatalogListResponse = {
  data: {
    items: [
      {
        id: 'veh-corolla-2026',
        canonicalKey: 'toyota:corolla:xei-20:2026:flex',
        manufacturer: 'Toyota',
        manufacturerSlug: 'toyota',
        model: 'Corolla',
        versionName: 'XEi 2.0 Direct Shift',
        modelYear: 2026,
        isZeroKm: false,
        bodyType: 'Sedan',
        fuelType: 'Flex',
        fipeCode: '002111-3',
        latestFipePriceBrl: '162500.00',
        latestFipeReferenceMonth: '2026-12',
        fipeStatus: 'verified',
        pbevUrbanKmL: '11.6',
        pbevHighwayKmL: '14.1',
        pbevEnergyMjKm: '1.68',
        pbevFuelLabel: 'Gasolina',
        coverageTier: 'curated_complete',
        verifiedSpecsCount: 18,
        photoUrl: 'https://upload.wikimedia.org/wikipedia/commons/corolla.jpg',
        photoAttribution: 'Wikimedia Commons · CC BY-SA 4.0',
      },
      {
        id: 'veh-onix-2026',
        canonicalKey: 'chevrolet:onix:ltz-10t:2026:flex',
        manufacturer: 'Chevrolet',
        manufacturerSlug: 'chevrolet',
        model: 'Onix',
        versionName: 'LTZ 1.0 Turbo AT',
        modelYear: 2026,
        isZeroKm: false,
        bodyType: 'Hatch',
        fuelType: 'Flex',
        fipeCode: '004519-5',
        latestFipePriceBrl: '114900.00',
        latestFipeReferenceMonth: '2026-12',
        fipeStatus: 'verified',
        pbevUrbanKmL: '11.9',
        pbevHighwayKmL: '15.1',
        pbevEnergyMjKm: '1.52',
        pbevFuelLabel: 'Gasolina',
        coverageTier: 'fipe_pbev',
        verifiedSpecsCount: 6,
        photoUrl: null,
        photoAttribution: null,
      },
    ],
    facets: {
      manufacturers: [
        { name: 'Toyota', slug: 'toyota', count: 1 },
        { name: 'Chevrolet', slug: 'chevrolet', count: 1 },
      ],
      bodyTypes: [
        { name: 'Sedan', count: 1 },
        { name: 'Hatch', count: 1 },
      ],
      fuels: [{ name: 'Flex', count: 2 }],
      yearRange: { min: 2013, max: 2026 },
    },
    pagination: {
      limit: 4,
      nextCursor: null,
      totalMatched: 2450,
    },
    databaseState: 'ready',
  },
  meta: {
    requestId: 'req-home-cat',
    latestReferenceMonth: '2026-12',
    stale: false,
    generatedAt: '2026-12-13T01:00:00.000Z',
  },
};

function makeRankingsFixture(metric: MarketRankingsResponse['data']['metric']): MarketRankingsResponse {
  return {
    data: {
      metric,
      period: '1y',
      items: [
        {
          rank: 1,
          vehicleId: metric === 'top_appreciation' ? 'veh-corolla-2026' : 'veh-onix-2026',
          identityLabel:
            metric === 'top_appreciation'
              ? 'Toyota Corolla XEi 2.0 (2026)'
              : 'Chevrolet Onix LTZ 1.0 Turbo (2026)',
          manufacturer: metric === 'top_appreciation' ? 'Toyota' : 'Chevrolet',
          model: metric === 'top_appreciation' ? 'Corolla' : 'Onix',
          versionName: metric === 'top_appreciation' ? 'XEi 2.0 Direct Shift' : 'LTZ 1.0 Turbo AT',
          modelYear: 2026,
          isZeroKm: false,
          fuelType: 'Flex',
          fipeCode: metric === 'top_appreciation' ? '002111-3' : '004519-5',
          currentPriceBrl: metric === 'top_appreciation' ? '162500.00' : '114900.00',
          referenceMonth: '2026-12',
          baselinePriceBrl: metric === 'top_appreciation' ? '156000.00' : '125000.00',
          baselineMonth: '2025-12',
          absoluteChangeBrl: metric === 'top_appreciation' ? '6500.00' : '-10100.00',
          percentChange: metric === 'top_appreciation' ? '4.17' : '-8.08',
        },
      ],
      universe: {
        evaluatedCount: 1820,
        totalActiveCatalogCount: 2450,
        coveragePercent: 74,
        referenceMonth: '2026-12',
        baselineMonth: '2025-12',
        methodologyNote: 'Calculado sobre veículos ativos com cotação nos dois extremos.',
      },
      databaseState: 'ready',
    },
    meta: {
      requestId: 'req-home-rk',
      stale: false,
      generatedAt: '2026-12-13T01:00:00.000Z',
    },
  };
}

function renderHome() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 0 } },
  });
  return render(
    <QueryClientProvider client={client}>
      <HomeWorkspace />
    </QueryClientProvider>,
  );
}

describe('HomeWorkspace', () => {
  it('renders live telemetry separating total catalog from enriched specs, removes obsolete Phase 2/3 copy, and renders licensed photos + radar', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/api/v1/health')) {
        return new Response(JSON.stringify(HEALTH_FIXTURE), { status: 200 });
      }
      if (url.includes('/api/v1/market/rankings')) {
        const metric = url.includes('metric=top_appreciation')
          ? 'top_appreciation'
          : url.includes('metric=highest_price')
            ? 'highest_price'
            : 'top_depreciation';
        return new Response(JSON.stringify(makeRankingsFixture(metric)), { status: 200 });
      }
      return new Response(JSON.stringify(CATALOG_FIXTURE), { status: 200 });
    });

    renderHome();

    // Real telemetry separated clearly inside Panorama: total catalog vs FIPE vs curated enriched specs
    const panorama = screen.getByRole('region', { name: 'Panorama da plataforma' });
    expect(await within(panorama).findByText('2.450')).toBeInTheDocument();
    expect(within(panorama).getByText('2.400')).toBeInTheDocument();
    expect(within(panorama).getByText('20')).toBeInTheDocument();
    expect(within(panorama).getByText('Versões no catálogo')).toBeInTheDocument();
    expect(within(panorama).getByText('Ficha técnica enriquecida')).toBeInTheDocument();
    expect(within(panorama).getByText('412 com consumo PBEV')).toBeInTheDocument();

    // Strictly zero stale Phase 2 / Phase 3 strings
    expect(screen.queryByText(/Fase 2/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Aguardando catálogo/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Aguardando ingestão FIPE/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Nenhuma série FIPE carregada ainda/i)).not.toBeInTheDocument();

    // Featured catalog renders real licensed image with attribution and referrerPolicy
    const img = screen.getByAltText('Toyota Corolla XEi 2.0 Direct Shift');
    expect(img).toHaveAttribute('src', 'https://upload.wikimedia.org/wikipedia/commons/corolla.jpg');
    expect(img).toHaveAttribute('loading', 'lazy');
    expect(img).toHaveAttribute('referrerpolicy', 'no-referrer');
    expect(screen.getByText(/Wikimedia Commons · CC BY-SA 4\.0/)).toBeInTheDocument();

    // Market radar default (top_depreciation) + switch to Maior alta (top_appreciation)
    expect(await screen.findByText('-8,08%')).toBeInTheDocument();
    const radarLink = screen.getByRole('link', { name: /Chevrolet Onix LTZ 1\.0 Turbo/i });
    expect(radarLink).toHaveAttribute('href', '/mercado?v=veh-onix-2026');

    fireEvent.click(screen.getByRole('button', { name: 'Maior alta' }));
    expect(await screen.findByText('+4,17%')).toBeInTheDocument();
  });

  it('connects the Quick Comparator to /api/v1/catalog and enables direct navigation to /comparar?v=id1&v=id2', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/api/v1/health')) {
        return new Response(JSON.stringify(HEALTH_FIXTURE), { status: 200 });
      }
      if (url.includes('/api/v1/market/rankings')) {
        return new Response(JSON.stringify(makeRankingsFixture('top_depreciation')), { status: 200 });
      }
      return new Response(JSON.stringify(CATALOG_FIXTURE), { status: 200 });
    });

    renderHome();

    const compareBtnDisabled = await screen.findByRole('button', { name: /Comparar agora/i });
    expect(compareBtnDisabled).toBeDisabled();

    // Pick Vehicle 1
    const input1 = screen.getByRole('combobox', { name: 'Veículo 1' });
    fireEvent.focus(input1);
    const listbox1 = await screen.findByRole('listbox', { name: 'Opções para Veículo 1' });
    const corollaOption = await within(listbox1).findByRole('option', { name: /Toyota Corolla/i });
    fireEvent.click(corollaOption);

    // Pick Vehicle 2
    const input2 = screen.getByRole('combobox', { name: 'Veículo 2' });
    fireEvent.focus(input2);
    const listbox2 = await screen.findByRole('listbox', { name: 'Opções para Veículo 2' });
    const onixOption = await within(listbox2).findByRole('option', { name: /Chevrolet Onix/i });
    fireEvent.click(onixOption);

    const compareLink = await screen.findByRole('link', { name: /Comparar agora/i });
    expect(compareLink).toHaveAttribute(
      'href',
      '/comparar?v=veh-corolla-2026&v=veh-onix-2026',
    );
  });

  it('displays honest ErrorState with retry button when API endpoints return HTTP 500 instead of pretending empty', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          error: {
            code: 'INTERNAL_ERROR',
            message: 'Falha temporária no servidor.',
            requestId: 'req-500-home',
          },
        }),
        { status: 500, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    renderHome();

    const alerts = await screen.findAllByRole('alert');
    expect(alerts.length).toBeGreaterThanOrEqual(2);
    expect(alerts[0]).toHaveTextContent('Falha temporária no servidor.');

    const retryButtons = screen.getAllByRole('button', { name: /Tentar novamente/i });
    expect(retryButtons.length).toBeGreaterThan(0);

    const callsBefore = fetchSpy.mock.calls.length;
    fireEvent.click(retryButtons[0]!);
    await waitFor(() => {
      expect(fetchSpy.mock.calls.length).toBeGreaterThan(callsBefore);
    });
  });

  it('hydrates synchronously from SSR initialData without firing duplicate client fetches', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: 0 } },
    });

    render(
      <QueryClientProvider client={client}>
        <HomeWorkspace
          initialCatalog={CATALOG_FIXTURE}
          initialRankings={makeRankingsFixture('top_depreciation')}
          initialHealth={HEALTH_FIXTURE}
        />
      </QueryClientProvider>,
    );

    const panorama = screen.getByRole('region', { name: 'Panorama da plataforma' });
    expect(within(panorama).getByText('2.450')).toBeInTheDocument();
    expect(within(panorama).getByText('2.400')).toBeInTheDocument();
    expect(within(panorama).getByText('20')).toBeInTheDocument();
    expect(screen.getByText('-8,08%')).toBeInTheDocument();
    expect(screen.getByText('Corolla')).toBeInTheDocument();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('syncs accessible VehicleCard favorite toggle with AuthProvider and /api/v1/me/favorites', async () => {
    let isFavoritedInBackend = false;
    const mutationCalls: Array<{ url: string; method: string; headers: HeadersInit | undefined }> = [];

    const sessionPayload: AuthSessionResponse = {
      data: {
        authenticated: true,
        user: {
          id: '11111111-1111-4111-8111-111111111111',
          name: 'Carla RPM',
          email: 'carla@rpm.local',
          image: null,
          role: 'user',
          createdAt: '2026-12-01T10:00:00.000Z',
        },
        providers: { credentials: true, google: false },
        databaseState: 'ready',
      },
      meta: { requestId: 'req-fav-auth', generatedAt: '2026-12-16T20:00:00.000Z' },
    };

    const corollaItem = CATALOG_FIXTURE.data.items[0]!;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const method = (init?.method ?? 'GET').toUpperCase();

      if (url.includes('/api/v1/auth/me')) {
        return new Response(JSON.stringify(sessionPayload), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.endsWith('/api/v1/me/favorites') && method === 'GET') {
        const list: FavoritesListResponse = {
          data: {
            items: isFavoritedInBackend
              ? [
                  {
                    id: 'fav-1',
                    versionId: corollaItem.id,
                    createdAt: '2026-12-16T21:00:00.000Z',
                    vehicle: corollaItem,
                  },
                ]
              : [],
            total: isFavoritedInBackend ? 1 : 0,
          },
          meta: { requestId: 'req-fav-list', generatedAt: '2026-12-16T21:00:00.000Z' },
        };
        return new Response(JSON.stringify(list), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.endsWith('/api/v1/me/favorites') && method === 'POST') {
        isFavoritedInBackend = true;
        mutationCalls.push({ url, method, headers: init?.headers });
        return new Response(
          JSON.stringify({
            data: { versionId: corollaItem.id, favorited: true },
            meta: { requestId: 'req-fav-post', generatedAt: '2026-12-16T21:01:00.000Z' },
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes(`/api/v1/me/favorites/${corollaItem.id}`) && method === 'DELETE') {
        isFavoritedInBackend = false;
        mutationCalls.push({ url, method, headers: init?.headers });
        return new Response(
          JSON.stringify({
            data: { versionId: corollaItem.id, favorited: false },
            meta: { requestId: 'req-fav-del', generatedAt: '2026-12-16T21:02:00.000Z' },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify({}), { status: 404 });
    });

    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={client}>
        <ToastProvider>
          <AuthProvider>
            <VehicleCard vehicle={mapCatalogSummaryToCardData(corollaItem)} />
          </AuthProvider>
        </ToastProvider>
      </QueryClientProvider>,
    );

    const favButton = await screen.findByRole('button', { name: 'Salvar nos favoritos' });
    expect(favButton).toHaveAttribute('aria-pressed', 'false');

    // Wait for session auth hydration before toggling
    await waitFor(() => {
      expect(globalThis.fetch).toHaveBeenCalledWith(
        '/api/v1/me/favorites',
        expect.objectContaining({ method: 'GET' }),
      );
    });

    fireEvent.click(favButton);

    const activeFavButton = await screen.findByRole('button', { name: 'Remover dos favoritos' });
    expect(activeFavButton).toHaveAttribute('aria-pressed', 'true');
    expect(mutationCalls[0]).toEqual(
      expect.objectContaining({
        url: '/api/v1/me/favorites',
        method: 'POST',
        headers: expect.objectContaining({ 'X-Requested-With': 'RPM' }),
      }),
    );

    fireEvent.click(activeFavButton);
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Salvar nos favoritos' })).toHaveAttribute(
        'aria-pressed',
        'false',
      );
    });
    expect(mutationCalls[1]?.method).toBe('DELETE');
  });
});
