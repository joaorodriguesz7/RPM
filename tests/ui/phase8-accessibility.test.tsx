// @vitest-environment jsdom
import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import NotFound from '@/app/not-found';
import { HomeWorkspace } from '@/components/domain/home-workspace';
import { ProvenancePopover } from '@/components/domain/provenance-popover';
import { AppShell } from '@/components/layout/app-shell';
import { ButtonLink } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { TooltipProvider } from '@/components/ui/tooltip';
import type {
  CatalogListResponse,
  HealthCheckResponse,
  MarketRankingsResponse,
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
});
