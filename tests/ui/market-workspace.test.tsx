// @vitest-environment jsdom
import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type {
  CatalogListResponse,
  MarketHistoryResponse,
  MarketRankingsResponse,
} from '@/shared/api-contracts';
import type { Evidence } from '@/shared/provenance';

const mockReplace = vi.fn();
let mockSearchParams = new URLSearchParams();

const mockSetOption = vi.fn();
const mockResize = vi.fn();
const mockDispose = vi.fn();

vi.mock('echarts/core', () => ({
  use: vi.fn(),
  init: vi.fn(() => ({
    setOption: mockSetOption,
    resize: mockResize,
    dispose: mockDispose,
  })),
  graphic: {
    LinearGradient: class MockLinearGradient {
      type = 'linear';
    },
  },
}));

vi.mock('echarts/charts', () => ({ LineChart: {} }));
vi.mock('echarts/components', () => ({
  DataZoomComponent: {},
  GridComponent: {},
  LegendComponent: {},
  TooltipComponent: {},
}));
vi.mock('echarts/renderers', () => ({ CanvasRenderer: {} }));

vi.mock('@/components/market/market-echarts-lazy', async () => {
  const { FipeEchartsChart } = await import('@/components/market/fipe-echarts-chart');
  return {
    FIPE_SERIES_COLORS: ['#DC7387', '#60A5FA', '#34D399', '#F59E0B'] as const,
    MarketEchartsLazy: FipeEchartsChart,
  };
});

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: mockReplace }),
  usePathname: () => '/mercado',
  useSearchParams: () => mockSearchParams,
}));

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

import { MarketWorkspace } from '@/components/domain/market-workspace';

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
  mockReplace.mockReset();
  mockSetOption.mockReset();
  mockResize.mockReset();
  mockDispose.mockReset();
  mockSearchParams = new URLSearchParams();
});

const FIPE_EVIDENCE: Evidence = {
  sourceId: 'fipe-ref-2026',
  sourceName: 'Tabela FIPE (via adaptador homologado)',
  sourceTier: 'intermediary',
  url: 'https://veiculos.fipe.org.br',
  documentLocator: 'Código 002111-3 · janela 2026',
  licenseId: 'FIPE-REF-PRIVATE',
  retrievedAt: '2026-12-10T12:00:00.000Z',
  referencePeriod: '2026-12',
  methodology: 'Preço médio nacional mensal em BRL',
};

function renderMarket() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 0 } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MarketWorkspace />
    </QueryClientProvider>,
  );
}

describe('MarketWorkspace', () => {
  it('renders honest not_configured state with zero fabricated curves or prices', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/api/v1/market/rankings')) {
        const res: MarketRankingsResponse = {
          data: {
            metric: 'top_appreciation',
            period: '1y',
            items: [],
            universe: {
              evaluatedCount: 0,
              totalActiveCatalogCount: 0,
              coveragePercent: 0,
              referenceMonth: null,
              baselineMonth: null,
              methodologyNote: 'Banco PostgreSQL ainda não conectado.',
            },
            databaseState: 'not_configured',
          },
          meta: {
            requestId: 'req-rk-nc',
            stale: false,
            generatedAt: '2026-12-12T12:00:00.000Z',
          },
        };
        return new Response(JSON.stringify(res), { status: 200 });
      }

      const cat: CatalogListResponse = {
        data: {
          items: [],
          facets: {
            manufacturers: [],
            bodyTypes: [],
            fuels: [],
            yearRange: { min: null, max: null },
          },
          pagination: { limit: 10, nextCursor: null, totalMatched: 0 },
          databaseState: 'not_configured',
        },
        meta: {
          requestId: 'req-cat-nc',
          latestReferenceMonth: null,
          stale: false,
          generatedAt: '2026-12-12T12:00:00.000Z',
        },
      };
      return new Response(JSON.stringify(cat), { status: 200 });
    });

    renderMarket();

    expect(
      await screen.findByText('Banco PostgreSQL Neon ainda não conectado ao ambiente local'),
    ).toBeInTheDocument();
    expect(mockSetOption).not.toHaveBeenCalled();
    expect(screen.queryByText(/R\$/i)).not.toBeInTheDocument();
  });

  it('renders ECharts with connectNulls=false, preserves FIPE gaps in the accessible data table, displays ranking universe coverage and ProvenancePopover', async () => {
    mockSearchParams = new URLSearchParams('v=veh-corolla-2025&period=1y');

    const historyFixture: MarketHistoryResponse = {
      data: {
        series: {
          vehicleId: 'veh-corolla-2025',
          identityLabel: 'Toyota Corolla XEi 2.0 (2025)',
          fipeCode: '002111-3',
          modelYear: 2025,
          isZeroKm: false,
          fuelType: 'Flex',
          currency: 'BRL',
          periodRequested: '1y',
          points: [
            { referenceMonth: '2026-09', priceBrl: '150000.00', status: 'observed' },
            { referenceMonth: '2026-10', priceBrl: null, status: 'gap' },
            { referenceMonth: '2026-11', priceBrl: '152800.00', status: 'observed' },
            { referenceMonth: '2026-12', priceBrl: '154200.00', status: 'observed' },
          ],
          observedCount: 3,
          gapCount: 1,
          earliestObservedMonth: '2026-09',
          latestObservedMonth: '2026-12',
          latestPriceBrl: '154200.00',
          minObservedPriceBrl: '150000.00',
          minObservedMonth: '2026-09',
          maxObservedPriceBrl: '154200.00',
          maxObservedMonth: '2026-12',
          absoluteVariationBrl: '4200.00',
          cumulativeVariationPercent: '2.80',
          evidence: [FIPE_EVIDENCE],
          disclaimer:
            'A Tabela FIPE é referência média mensal de mercado no Brasil — não é preço de anúncio nem previsão futura.',
        },
        databaseState: 'ready',
      },
      meta: {
        requestId: 'req-hist-1',
        latestReferenceMonth: '2026-12',
        stale: false,
        sourceWindowNote: 'Janela quente PostgreSQL 36 meses.',
        generatedAt: '2026-12-12T12:00:00.000Z',
      },
    };

    const rankingsFixture: MarketRankingsResponse = {
      data: {
        metric: 'top_appreciation',
        period: '1y',
        items: [
          {
            rank: 1,
            vehicleId: 'veh-civic-2024',
            identityLabel: 'Honda Civic e:HEV Touring (2024)',
            manufacturer: 'Honda',
            model: 'Civic',
            versionName: 'e:HEV Touring',
            modelYear: 2024,
            isZeroKm: false,
            fuelType: 'Híbrido',
            fipeCode: '014111-9',
            currentPriceBrl: '249500.00',
            referenceMonth: '2026-12',
            baselinePriceBrl: '240000.00',
            baselineMonth: '2025-12',
            absoluteChangeBrl: '9500.00',
            percentChange: '3.96',
          },
        ],
        universe: {
          evaluatedCount: 320,
          totalActiveCatalogCount: 1000,
          coveragePercent: 32,
          referenceMonth: '2026-12',
          baselineMonth: '2025-12',
          methodologyNote:
            'Considera exclusivamente veículos ativos com cotação observada no mês base e no mês de referência.',
        },
        databaseState: 'ready',
      },
      meta: {
        requestId: 'req-rk-1',
        stale: false,
        generatedAt: '2026-12-12T12:00:00.000Z',
      },
    };

    const catalogFixture: CatalogListResponse = {
      data: {
        items: [],
        facets: {
          manufacturers: [],
          bodyTypes: [],
          fuels: [],
          yearRange: { min: 2020, max: 2026 },
        },
        pagination: { limit: 10, nextCursor: null, totalMatched: 1000 },
        databaseState: 'ready',
      },
      meta: {
        requestId: 'req-cat-1',
        latestReferenceMonth: '2026-12',
        stale: false,
        generatedAt: '2026-12-12T12:00:00.000Z',
      },
    };

    const secondHistoryFixture: MarketHistoryResponse = {
      data: {
        series: {
          vehicleId: 'veh-civic-2024',
          identityLabel: 'Honda Civic e:HEV Touring (2024)',
          fipeCode: '014111-9',
          modelYear: 2024,
          isZeroKm: false,
          fuelType: 'Híbrido',
          currency: 'BRL',
          periodRequested: '1y',
          points: [
            { referenceMonth: '2026-09', priceBrl: '245000.00', status: 'observed' },
            { referenceMonth: '2026-10', priceBrl: '246500.00', status: 'observed' },
            { referenceMonth: '2026-11', priceBrl: '248000.00', status: 'observed' },
            { referenceMonth: '2026-12', priceBrl: '249500.00', status: 'observed' },
          ],
          observedCount: 4,
          gapCount: 0,
          earliestObservedMonth: '2026-09',
          latestObservedMonth: '2026-12',
          latestPriceBrl: '249500.00',
          minObservedPriceBrl: '245000.00',
          minObservedMonth: '2026-09',
          maxObservedPriceBrl: '249500.00',
          maxObservedMonth: '2026-12',
          absoluteVariationBrl: '4500.00',
          cumulativeVariationPercent: '1.84',
          evidence: [FIPE_EVIDENCE],
          disclaimer:
            'A Tabela FIPE é referência média mensal de mercado no Brasil — não é preço de anúncio nem previsão futura.',
        },
        databaseState: 'ready',
      },
      meta: {
        requestId: 'req-hist-2',
        latestReferenceMonth: '2026-12',
        stale: false,
        sourceWindowNote: 'Janela quente PostgreSQL 36 meses.',
        generatedAt: '2026-12-12T12:00:00.000Z',
      },
    };

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/api/v1/market/rankings')) {
        return new Response(JSON.stringify(rankingsFixture), { status: 200 });
      }
      if (url.includes('/api/v1/market/veh-civic-2024/history')) {
        return new Response(JSON.stringify(secondHistoryFixture), { status: 200 });
      }
      if (url.includes('/api/v1/market/')) {
        return new Response(JSON.stringify(historyFixture), { status: 200 });
      }
      return new Response(JSON.stringify(catalogFixture), { status: 200 });
    });

    const { unmount } = renderMarket();

    // Primary KPI cards loaded
    expect(await screen.findByText('+2,80%')).toBeInTheDocument();
    expect(screen.getByText('+R$ 4.200,00')).toBeInTheDocument();
    expect(screen.getAllByText('R$ 154.200,00').length).toBeGreaterThan(0);

    // ECharts received connectNulls: false and explicit null for the observed gap (2026-10)
    await waitFor(() => {
      expect(mockSetOption).toHaveBeenCalled();
    });
    const lastOptionCall = mockSetOption.mock.calls.at(-1)?.[0] as {
      series: Array<{ connectNulls: boolean; data: Array<number | null> }>;
    };
    expect(lastOptionCall.series[0]?.connectNulls).toBe(false);
    expect(lastOptionCall.series[0]?.data).toEqual([150000, null, 152800, 154200]);

    // Accessible data table toggle preserves exact BRL values AND explicit gap label "Sem cotação"
    const toggleBtn = screen.getByRole('button', { name: 'Ver tabela de dados' });
    fireEvent.click(toggleBtn);

    const tableRegion = screen.getByRole('region', {
      name: 'Tabela acessível da série histórica FIPE',
    });
    expect(within(tableRegion).getByText('2026-10')).toBeInTheDocument();
    expect(within(tableRegion).getByText('Sem cotação')).toBeInTheDocument();
    expect(within(tableRegion).getByText('R$ 150.000,00')).toBeInTheDocument();
    expect(within(tableRegion).getByText('R$ 154.200,00')).toBeInTheDocument();

    // Mandatory ranking universe coverage badge & methodology note
    expect(
      screen.getByText(/Avaliados: 320 de 1\.000 veículos ativos — 32% de cobertura/i),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        /Considera exclusivamente veículos ativos com cotação observada no mês base e no mês de referência\./i,
      ),
    ).toBeInTheDocument();

    // ProvenancePopover opens with real FIPE evidence
    fireEvent.click(screen.getByRole('button', { name: /Origem do indicador Valor FIPE/i }));
    expect(screen.getByText('Tabela FIPE (via adaptador homologado)')).toBeInTheDocument();

    // Clicking "Ver curva" on a ranking item adds it to the comparison URL
    fireEvent.click(screen.getByRole('button', { name: 'Ver curva' }));
    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith(
        '/mercado?v=veh-corolla-2025%2Cveh-civic-2024&period=1y',
        { scroll: false },
      );
    });

    // Unmount disposes ECharts instance cleanly (zero memory leak)
    unmount();
    expect(mockDispose).toHaveBeenCalledTimes(1);
  });

  it('renders honest ErrorState with retry when catalog picker and rankings endpoints return HTTP 500', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          error: {
            code: 'INTERNAL_ERROR',
            message: 'Falha ao consultar mercado FIPE.',
            requestId: 'req-mkt-500',
          },
        }),
        { status: 500, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    renderMarket();

    const alerts = await screen.findAllByRole('alert');
    expect(alerts.length).toBeGreaterThanOrEqual(2);
    expect(alerts[0]).toHaveTextContent('Falha ao consultar mercado FIPE.');
    expect(screen.getAllByRole('button', { name: /Tentar novamente/i }).length).toBeGreaterThan(0);
  });
});
