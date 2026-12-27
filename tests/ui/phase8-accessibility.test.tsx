// @vitest-environment jsdom
import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import NotFound from '@/app/not-found';
import {
  AutomotivePhotoFrame,
  HorizontalDiscoveryRail,
} from '@/components/domain/automotive-stage';
import { HomeWorkspace } from '@/components/domain/home-workspace';
import { ProvenancePopover } from '@/components/domain/provenance-popover';
import { VehicleDetailWorkspace } from '@/components/domain/vehicle-detail-workspace';
import { AppShell } from '@/components/layout/app-shell';
import { ButtonLink } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { TooltipProvider } from '@/components/ui/tooltip';
import type {
  CatalogListResponse,
  HealthCheckResponse,
  MarketRankingsResponse,
  VehicleDetailResponse,
} from '@/shared/api-contracts';

vi.mock('next/navigation', () => ({
  usePathname: () => '/',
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
    width,
    height,
    className,
  }: {
    src: string;
    alt: string;
    width?: number;
    height?: number;
    className?: string;
  }) => (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt={alt} width={width} height={height} className={className} />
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
});

const MOCK_HEALTH: HealthCheckResponse = {
  status: 'ok',
  service: 'rpm',
  databaseConfigured: true,
  timestamp: '2026-12-18T12:00:00.000Z',
  database: {
    reachable: true,
    schemaReady: true,
    tablesCount: 29,
    activeVersionsCount: 584,
    withFipeCount: 583,
    withPbevCount: 52,
    withCuratedSpecsCount: 30,
    latestReferenceMonth: '2026-12',
    endpointFingerprint: 'test',
    diagnosticCode: 'ok',
  },
};

const MOCK_CATALOG: CatalogListResponse = {
  data: {
    items: [],
    facets: {
      manufacturers: [],
      bodyTypes: [],
      fuels: [],
      yearRange: { min: 2020, max: 2026 },
    },
    pagination: { limit: 6, nextCursor: null, totalMatched: 0 },
    databaseState: 'ready',
  },
  meta: {
    requestId: 'req-p8-home',
    latestReferenceMonth: '2026-12',
    stale: false,
    generatedAt: '2026-12-18T12:00:00.000Z',
  },
};

const MOCK_RANKINGS: MarketRankingsResponse = {
  data: {
    metric: 'top_depreciation',
    period: '1y',
    items: [],
    universe: {
      evaluatedCount: 0,
      totalActiveCatalogCount: 584,
      coveragePercent: 0,
      referenceMonth: '2026-12',
      baselineMonth: '2025-12',
      methodologyNote: 'Teste estrutural',
    },
    databaseState: 'ready',
  },
  meta: {
    requestId: 'req-p8-radar',
    stale: false,
    generatedAt: '2026-12-18T12:00:00.000Z',
  },
};

describe('Phase 8 — Visual Excellence, Semantic Controls & WCAG 2.2 AA Regression', () => {
  it('renders ButtonLink as a pure anchor without nested interactive buttons (P0.5)', () => {
    const { container } = render(
      <ButtonLink href="/explorar" variant="primary" size="lg">
        Explorar catálogo
      </ButtonLink>,
    );

    const link = screen.getByRole('link', { name: 'Explorar catálogo' });
    expect(link).toHaveAttribute('href', '/explorar');
    expect(container.querySelectorAll('a button, button a')).toHaveLength(0);
    expect(link.className).toContain('rpm-btn-ruby');
  });

  it('renders NotFound page without nested interactive elements', () => {
    const { container } = render(<NotFound />);
    expect(screen.getByRole('link', { name: /Voltar ao início/i })).toHaveAttribute('href', '/');
    expect(screen.getByRole('link', { name: /Abrir simuladores/i })).toHaveAttribute(
      'href',
      '/simuladores',
    );
    expect(container.querySelectorAll('a button, button a')).toHaveLength(0);
  });

  it('supports Automotive Precision open and studio Card variants cleanly', () => {
    const { rerender, container } = render(<Card variant="open">Superfície aberta</Card>);
    expect(container.firstElementChild?.className).toContain('bg-transparent');

    rerender(<Card variant="studio">Palco automotivo</Card>);
    expect(container.firstElementChild?.className).toContain('rpm-studio-hero');
  });

  it('enforces WCAG 2.2 SC 2.5.3 Label in Name on all 6 AppShell navigation items across mobile and desktop (SENTINEL H1)', () => {
    render(
      <TooltipProvider>
        <AppShell>
          <h1>Conteúdo</h1>
        </AppShell>
      </TooltipProvider>,
    );

    const primaryNav = screen.getByRole('navigation', { name: 'Navegação principal' });
    const links = within(primaryNav).getAllByRole('link');
    expect(links).toHaveLength(6);

    for (const link of links) {
      const accessibleName = (link.getAttribute('aria-label') ?? '').toLowerCase();
      expect(accessibleName.length).toBeGreaterThan(0);

      const visibleSpans = Array.from(link.querySelectorAll('span')).filter(
        (span) => (span.textContent ?? '').trim().length > 0,
      );
      expect(visibleSpans.length).toBeGreaterThan(0);

      for (const span of visibleSpans) {
        const visibleText = (span.textContent ?? '').trim().toLowerCase();
        expect(accessibleName).toContain(visibleText);
      }
    }
  });

  it('uses valid HTML5 <dl> children (DT/DD only) in HomeWorkspace coverage summary (SENTINEL M1)', () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const { container } = render(
      <QueryClientProvider client={queryClient}>
        <HomeWorkspace
          initialCatalog={MOCK_CATALOG}
          initialRankings={MOCK_RANKINGS}
          initialHealth={MOCK_HEALTH}
        />
      </QueryClientProvider>,
    );

    const dls = container.querySelectorAll('dl');
    expect(dls.length).toBeGreaterThan(0);
    for (const dl of dls) {
      for (const child of Array.from(dl.children)) {
        if (child.tagName === 'DIV') {
          for (const nested of Array.from(child.children)) {
            expect(['DT', 'DD']).toContain(nested.tagName);
          }
        } else {
          expect(['DT', 'DD']).toContain(child.tagName);
        }
      }
    }
  });

  it('enforces WCAG 2.2 SC 2.5.3 Label in Name ("Fonte") and clean wording in ProvenancePopover (SENTINEL M2)', () => {
    const { rerender } = render(<ProvenancePopover />);
    const defaultTrigger = screen.getByRole('button', {
      name: /Fonte — Origem e rastreabilidade/i,
    });
    fireEvent.click(defaultTrigger);
    expect(screen.getByText('Sem evidência vinculada')).toBeInTheDocument();
    expect(screen.queryByText(/Fase 3/i)).not.toBeInTheDocument();

    rerender(<ProvenancePopover triggerLabel="Origem do indicador FIPE" />);
    const prefixedTrigger = screen.getByRole('button', {
      name: 'Fonte — Origem do indicador FIPE',
    });
    expect(prefixedTrigger).toBeInTheDocument();
  });

  it('renders AutomotivePhotoFrame with honest studio fallback and HorizontalDiscoveryRail with accessible scroll buttons', () => {
    render(
      <HorizontalDiscoveryRail title="Destaques do catálogo" ariaLabel="Destaques do catálogo">
        <AutomotivePhotoFrame
          src={null}
          alt="Fiat Uno 1995"
          manufacturer="Fiat"
          breakout
          showTurntable
        />
      </HorizontalDiscoveryRail>,
    );

    expect(screen.getByRole('heading', { name: 'Destaques do catálogo' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Rolar para a esquerda' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Rolar para a direita' })).toBeInTheDocument();
    expect(screen.getByText('Fotografia em curadoria')).toBeInTheDocument();
  });

  it('closes HeroSearchSpotlight popover on Escape from result link and on blur outside container, exposing aria-expanded and aria-controls (SENTINEL H1)', async () => {
    const searchResponse: CatalogListResponse = {
      data: {
        items: [
          {
            id: 'veh-208-2024',
            canonicalKey: 'peugeot:208:active:2024:flex',
            manufacturer: 'Peugeot',
            manufacturerSlug: 'peugeot',
            model: '208',
            versionName: 'Active 1.0 Flex 5p Mec.',
            modelYear: 2024,
            isZeroKm: false,
            bodyType: 'Hatch',
            fuelType: 'flex',
            fipeCode: '024278-0',
            latestFipePriceBrl: '80709.00',
            latestFipeReferenceMonth: '2026-12',
            fipeStatus: 'verified',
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
          manufacturers: [],
          bodyTypes: [],
          fuels: [],
          yearRange: { min: 2024, max: 2024 },
        },
        pagination: { limit: 6, nextCursor: null, totalMatched: 1 },
        databaseState: 'ready',
      },
      meta: {
        requestId: 'req-spotlight-1',
        latestReferenceMonth: '2026-12',
        stale: false,
        generatedAt: '2026-12-27T17:00:00.000Z',
      },
    };

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify(searchResponse), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <HomeWorkspace
          initialCatalog={MOCK_CATALOG}
          initialRankings={MOCK_RANKINGS}
          initialHealth={MOCK_HEALTH}
        />
        <button type="button">Elemento externo</button>
      </QueryClientProvider>,
    );

    const input = screen.getByRole('combobox', { name: 'Buscar veículo real no catálogo RPM' });
    expect(input).toHaveAttribute('aria-expanded', 'false');
    expect(input).not.toHaveAttribute('aria-controls');

    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: '208' } });

    const region = await screen.findByRole('region', { name: 'Resultados rápidos do catálogo' });
    expect(input).toHaveAttribute('aria-expanded', 'true');
    expect(input).toHaveAttribute('aria-controls', region.id);

    const resultLink = await within(region).findByRole('link', { name: /Peugeot 208/i });
    resultLink.focus();
    fireEvent.keyDown(resultLink, { key: 'Escape' });

    await waitFor(() => {
      expect(
        screen.queryByRole('region', { name: 'Resultados rápidos do catálogo' }),
      ).not.toBeInTheDocument();
    });
    expect(input).toHaveAttribute('aria-expanded', 'false');

    // Re-open and verify blur to external element dismisses popover (WCAG 2.2 SC 2.4.11)
    fireEvent.focus(input);
    const reopened = await screen.findByRole('region', { name: 'Resultados rápidos do catálogo' });
    expect(reopened).toBeInTheDocument();

    const outsideButton = screen.getByRole('button', { name: 'Elemento externo' });
    fireEvent.blur(input, { relatedTarget: outsideButton });

    await waitFor(() => {
      expect(
        screen.queryByRole('region', { name: 'Resultados rápidos do catálogo' }),
      ).not.toBeInTheDocument();
    });

    fetchSpy.mockRestore();
  });

  it('offers opt-in 3D inspection ONLY for Gate G8 eligible vehicles and preserves Label in Name on Favoritar button (SENTINEL M2 & L4)', async () => {
    const eligible208Detail: VehicleDetailResponse = {
      data: {
        vehicle: {
          id: 'veh-208-2024',
          canonicalKey: 'peugeot:208:active:2024:flex',
          manufacturer: 'Peugeot',
          manufacturerSlug: 'peugeot',
          model: '208',
          subModel: null,
          generationCode: 'CMP',
          generationLabel: '2ª geração',
          versionName: 'Active 1.0 Flex 5p Mec.',
          modelYear: 2024,
          isZeroKm: false,
          bodyType: 'Hatch',
          fuelType: 'flex',
          fipeCode: '024278-0',
          latestFipePriceBrl: '80709.00',
          latestFipeReferenceMonth: '2026-12',
          fipeStatus: 'verified',
          pbevUrbanKmL: null,
          pbevHighwayKmL: null,
          pbevEnergyMjKm: null,
          pbevFuelLabel: null,
          coverageTier: 'fipe_only',
          verifiedSpecsCount: 0,
          photoUrl: null,
          photoAttribution: null,
          market: 'BR',
          engineSummary: null,
          transmissionSummary: null,
        },
        specs: [],
        equipment: [],
        consumption: [],
        coverage: {
          tier: 'fipe_only',
          verifiedFields: 0,
          unknownFields: 18,
          totalTrackedFields: 18,
          completenessPercent: 0,
        },
        provenanceSummary: [],
        siblingVariants: [],
        relatedTrims: [],
      },
      meta: {
        requestId: 'req-detail-208',
        latestReferenceMonth: '2026-12',
        stale: false,
        generatedAt: '2026-12-27T17:00:00.000Z',
      },
    };

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify(eligible208Detail), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <VehicleDetailWorkspace vehicleId="veh-208-2024" />
      </QueryClientProvider>,
    );

    // Eligible model exposes opt-in 3D button without loading WebGL on initial render
    const inspect3dButton = await screen.findByRole('button', {
      name: /Inspecionar em 3D/i,
    });
    expect(inspect3dButton).toBeInTheDocument();

    // WCAG 2.2 SC 2.5.3 Label in Name on Favoritar button ("Favoritar" ⊂ accessible name)
    const favButton = screen.getByRole('button', { name: /Favoritar/i });
    expect((favButton.getAttribute('aria-label') ?? '').toLowerCase()).toContain('favoritar');

    // In JSDOM (no WebGL context), clicking 3D falls back gracefully without crashing
    fireEvent.click(inspect3dButton);
    expect(await screen.findByRole('status')).toHaveTextContent(/WebGL/i);

    fetchSpy.mockRestore();
  });
});
