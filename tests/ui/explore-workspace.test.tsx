// @vitest-environment jsdom
import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { CatalogListResponse } from '@/shared/api-contracts';
import { ExploreWorkspace } from '@/components/domain/explore-workspace';

const mockReplace = vi.fn();
let mockSearchParams = new URLSearchParams();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: mockReplace }),
  usePathname: () => '/explorar',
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

vi.mock('next/image', () => ({
  default: ({
    src,
    alt,
    className,
  }: {
    src: string;
    alt: string;
    className?: string;
  }) => (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt={alt} className={className} />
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
  mockReplace.mockReset();
  mockSearchParams = new URLSearchParams();
});

function renderExplore() {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, staleTime: 0 },
    },
  });
  return render(
    <QueryClientProvider client={client}>
      <ExploreWorkspace />
    </QueryClientProvider>,
  );
}

function makeCatalogResponse(
  overrides: Partial<CatalogListResponse['data']> = {},
  metaOverrides: Partial<CatalogListResponse['meta']> = {},
): CatalogListResponse {
  return {
    data: {
      items: [],
      facets: {
        manufacturers: [],
        bodyTypes: [],
        fuels: [],
        yearRange: { min: null, max: null },
      },
      pagination: {
        limit: 24,
        nextCursor: null,
        totalMatched: 0,
      },
      databaseState: 'ready',
      ...overrides,
    },
    meta: {
      requestId: 'req-cat-test',
      latestReferenceMonth: '2026-12',
      stale: false,
      generatedAt: '2026-12-12T12:00:00.000Z',
      ...metaOverrides,
    },
  };
}

describe('ExploreWorkspace', () => {
  it('renders honest not_configured state without fabricating any vehicle or FIPE price', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify(makeCatalogResponse({ databaseState: 'not_configured' })), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    renderExplore();

    expect(
      await screen.findByText('Banco PostgreSQL Neon ainda não conectado ao ambiente local'),
    ).toBeInTheDocument();
    expect(screen.getByText(/pnpm run db:migrate && pnpm run etl:run/i)).toBeInTheDocument();
    expect(screen.queryByText(/Ver ficha técnica/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/R\$\s*\d/)).not.toBeInTheDocument();
  });

  it('renders honest empty state when database is connected but awaiting first ETL load', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify(makeCatalogResponse({ databaseState: 'empty' })), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    renderExplore();

    expect(await screen.findByText('Catálogo aguardando primeira carga ETL')).toBeInTheDocument();
    expect(screen.queryByText(/Ver ficha técnica/i)).not.toBeInTheDocument();
  });

  it('renders real fixture catalog items, supports combinable filters, URL sync and cursor pagination', async () => {
    const page1 = makeCatalogResponse(
      {
        items: [
          {
            id: 'veh-corolla-2025',
            canonicalKey: 'toyota:corolla:xei-20:2025:flex',
            manufacturer: 'Toyota',
            manufacturerSlug: 'toyota',
            model: 'Corolla',
            versionName: 'XEi 2.0 Direct Shift',
            modelYear: 2025,
            isZeroKm: false,
            bodyType: 'Sedan',
            fuelType: 'Flex',
            fipeCode: '002111-3',
            latestFipePriceBrl: '154200.00',
            latestFipeReferenceMonth: '2026-12',
            fipeStatus: 'verified',
            pbevUrbanKmL: '11.6',
            pbevHighwayKmL: '14.1',
            pbevEnergyMjKm: '1.68',
            pbevFuelLabel: 'Gasolina',
            coverageTier: 'curated_complete',
            verifiedSpecsCount: 28,
            photoUrl: 'https://upload.wikimedia.org/wikipedia/commons/corolla.jpg',
            photoAttribution: 'Wikimedia Commons · CC BY-SA 4.0',
          },
          {
            id: 'veh-onix-0km',
            canonicalKey: 'chevrolet:onix:ltz-10t:0km:flex',
            manufacturer: 'Chevrolet',
            manufacturerSlug: 'chevrolet',
            model: 'Onix',
            versionName: 'LTZ 1.0 Turbo AT',
            modelYear: null,
            isZeroKm: true,
            bodyType: 'Hatch',
            fuelType: 'Flex',
            fipeCode: '004519-5',
            latestFipePriceBrl: null,
            latestFipeReferenceMonth: null,
            fipeStatus: 'unknown',
            pbevUrbanKmL: null,
            pbevHighwayKmL: null,
            pbevEnergyMjKm: null,
            pbevFuelLabel: null,
            coverageTier: 'fipe_only',
            verifiedSpecsCount: 0,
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
          yearRange: { min: 2020, max: 2026 },
        },
        pagination: {
          limit: 24,
          nextCursor: 'cur-page-2',
          totalMatched: 3,
        },
      },
      { stale: true, latestReferenceMonth: '2026-11' },
    );

    const page2 = makeCatalogResponse({
      items: [
        {
          id: 'veh-civic-2024',
          canonicalKey: 'honda:civic:touring:2024:hibrido',
          manufacturer: 'Honda',
          manufacturerSlug: 'honda',
          model: 'Civic',
          versionName: 'e:HEV Touring',
          modelYear: 2024,
          isZeroKm: false,
          bodyType: 'Sedan',
          fuelType: 'Híbrido',
          fipeCode: '014111-9',
          latestFipePriceBrl: '249500.00',
          latestFipeReferenceMonth: '2026-12',
          fipeStatus: 'verified',
          pbevUrbanKmL: '18.3',
          pbevHighwayKmL: '15.9',
          pbevEnergyMjKm: '1.15',
          pbevFuelLabel: 'Gasolina',
          coverageTier: 'fipe_pbev',
          verifiedSpecsCount: 12,
          photoUrl: null,
          photoAttribution: null,
        },
      ],
      pagination: {
        limit: 24,
        nextCursor: null,
        totalMatched: 3,
      },
    });

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      const body = url.includes('cursor=cur-page-2') ? page2 : page1;
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    renderExplore();

    expect(await screen.findByText('Corolla')).toBeInTheDocument();
    expect(
      screen.getByPlaceholderText(
        /Corolla 2026, Onix, 004519-5/i,
      ),
    ).toBeInTheDocument();
    const img = screen.getByAltText('Toyota Corolla XEi 2.0 Direct Shift');
    expect(img).toHaveAttribute('loading', 'lazy');
    expect(img).toHaveAttribute('referrerpolicy', 'no-referrer');
    expect(screen.getByText(/Wikimedia Commons · CC BY-SA 4\.0/)).toBeInTheDocument();
    expect(screen.getByText('versões no catálogo')).toBeInTheDocument();
    expect(screen.getByText('R$ 154.200,00')).toBeInTheDocument();
    expect(screen.getByText(/Urb\. 11,6 · Rod\. 14,1 km\/l/i)).toBeInTheDocument();
    expect(screen.getByText('Ficha verificada')).toBeInTheDocument();
    expect(screen.getByText('Onix')).toBeInTheDocument();
    expect(screen.getByText('0 km')).toBeInTheDocument();
    expect(screen.getByText('Referência defasada')).toBeInTheDocument();

    // Cursor pagination: load next page
    fireEvent.click(screen.getByRole('button', { name: 'Carregar mais' }));
    expect(await screen.findByText('Civic')).toBeInTheDocument();
    expect(screen.getByText('FIPE + PBEV')).toBeInTheDocument();

    // Toggle "Apenas com ficha completa" switch -> updates URL and refetches with onlyComplete=true
    const completeSwitch = screen.getByRole('switch', { name: 'Apenas com ficha completa' });
    fireEvent.click(completeSwitch);
    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith('/explorar?onlyComplete=true', { scroll: false });
      expect(
        fetchSpy.mock.calls.some(([callUrl]) => String(callUrl).includes('onlyComplete=true')),
      ).toBe(true);
    });
  });

  it('displays clear-filters action when filters return zero results and resets cleanly', async () => {
    mockSearchParams = new URLSearchParams('q=inexistente');

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify(
          makeCatalogResponse({
            items: [],
            pagination: { limit: 24, nextCursor: null, totalMatched: 0 },
            databaseState: 'ready',
          }),
        ),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    renderExplore();

    expect(
      await screen.findByText('Nenhum veículo corresponde aos filtros aplicados'),
    ).toBeInTheDocument();

    const clearButtons = screen.getAllByRole('button', { name: /Limpar filtros/i });
    expect(clearButtons.length).toBeGreaterThan(0);
    fireEvent.click(clearButtons[0]!);

    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith('/explorar', { scroll: false });
    });
  });

  it('renders ErrorState with requestId and retry action when catalog endpoint fails', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          error: {
            code: 'SERVICE_UNAVAILABLE',
            message: 'Serviço temporariamente indisponível.',
            requestId: 'req-err-99',
          },
        }),
        { status: 503, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    renderExplore();

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Serviço temporariamente indisponível.');
    expect(alert).toHaveTextContent('req-err-99');
    expect(screen.getByText('Falha ao consultar o catálogo')).toBeInTheDocument();
    expect(screen.queryByText(/0 versões/i)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Tentar novamente/i }));
    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledTimes(2);
    });
  });

  it('switches year and transmission dynamically inside VehicleCard and supports toggling Ver todas as versões', async () => {
    const groupedPage = makeCatalogResponse({
      items: [
        {
          id: 'onix-lt-mec-25',
          canonicalKey: 'chevrolet::onix::lt-mec::2025::flex',
          manufacturer: 'Chevrolet',
          manufacturerSlug: 'chevrolet',
          model: 'Onix',
          subModel: 'Onix',
          commercialTrim: 'Hatch LT',
          generationLabel: '2ª geração (2020+)',
          versionName: 'ONIX HATCH LT 1.0 12V TB Flex 5p Mec.',
          modelYear: 2025,
          isZeroKm: false,
          bodyType: 'Hatch',
          fuelType: 'flex',
          fipeCode: '004512-8',
          latestFipePriceBrl: '81650.00',
          latestFipeReferenceMonth: '2026-12',
          fipeStatus: 'verified',
          pbevUrbanKmL: null,
          pbevHighwayKmL: null,
          pbevEnergyMjKm: null,
          pbevFuelLabel: null,
          coverageTier: 'curated_complete',
          verifiedSpecsCount: 8,
          photoUrl: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/a/a0/onix-mec.jpg/960px-onix-mec.jpg',
          photoAttribution: 'Wikimedia Commons',
          transmissionLabel: 'Manual',
          transmissionCategory: 'manual',
          powertrainLabel: '1.0 Turbo Flex',
          familyHiddenGroups: 2,
          variants: [
            {
              id: 'onix-lt-mec-25',
              canonicalKey: 'chevrolet::onix::lt-mec::2025::flex',
              versionName: 'ONIX HATCH LT 1.0 12V TB Flex 5p Mec.',
              modelYear: 2025,
              isZeroKm: false,
              fuelType: 'flex',
              transmissionLabel: 'Manual',
              transmissionCategory: 'manual',
              powertrainLabel: '1.0 Turbo Flex',
              fipeCode: '004512-8',
              latestFipePriceBrl: '81650.00',
              latestFipeReferenceMonth: '2026-12',
              fipeStatus: 'verified',
              pbevUrbanKmL: null,
              pbevHighwayKmL: null,
              pbevEnergyMjKm: null,
              pbevFuelLabel: null,
              coverageTier: 'curated_complete',
              verifiedSpecsCount: 8,
              photoUrl: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/a/a0/onix-mec.jpg/960px-onix-mec.jpg',
              photoAttribution: 'Wikimedia Commons',
            },
            {
              id: 'onix-lt-aut-26',
              canonicalKey: 'chevrolet::onix::lt-aut::2026::flex',
              versionName: 'ONIX HATCH LT 1.0 12V TB Flex 5p Aut.',
              modelYear: 2026,
              isZeroKm: false,
              fuelType: 'flex',
              transmissionLabel: 'Automático',
              transmissionCategory: 'automatic',
              powertrainLabel: '1.0 Turbo Flex',
              fipeCode: '004514-4',
              latestFipePriceBrl: '88914.00',
              latestFipeReferenceMonth: '2026-12',
              fipeStatus: 'verified',
              pbevUrbanKmL: null,
              pbevHighwayKmL: null,
              pbevEnergyMjKm: null,
              pbevFuelLabel: null,
              coverageTier: 'fipe_only',
              verifiedSpecsCount: 0,
              photoUrl: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/a/a0/onix-aut.jpg/960px-onix-aut.jpg',
              photoAttribution: 'Wikimedia Commons',
            },
          ],
        },
      ],
      pagination: {
        limit: 24,
        nextCursor: null,
        totalMatched: 1,
        totalRawVersions: 2,
      },
      viewMode: 'curated',
    });

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify(groupedPage), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    renderExplore();

    expect(await screen.findByText('R$ 81.650,00')).toBeInTheDocument();
    expect(screen.getByText('2 registros FIPE agrupados')).toBeInTheDocument();

    // Switch to Automático -> updates FIPE price and version name dynamically
    fireEvent.click(screen.getByRole('button', { name: 'Automático' }));
    expect(await screen.findByText('R$ 88.914,00')).toBeInTheDocument();
    expect(screen.getByText('ONIX HATCH LT 1.0 12V TB Flex 5p Aut.')).toBeInTheDocument();

    // Switch back to 2025 -> restores 2025 Manual variant exact FIPE
    fireEvent.click(screen.getByRole('button', { name: '2025' }));
    expect(await screen.findByText('R$ 81.650,00')).toBeInTheDocument();

    // Click discrete "Ver todas as versões" toggle -> requests view=raw
    fireEvent.click(screen.getByRole('button', { name: 'Ver todas as versões' }));
    await waitFor(() => {
      expect(
        fetchSpy.mock.calls.some(([callUrl]) => String(callUrl).includes('view=raw')),
      ).toBe(true);
    });
  });
});
