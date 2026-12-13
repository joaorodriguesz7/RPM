// @vitest-environment jsdom
import type { ReactNode } from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { CatalogListResponse } from '@/shared/api-contracts';
import { AppShell } from '@/components/layout/app-shell';
import { TooltipProvider } from '@/components/ui/tooltip';

let mockPathname = '/';

vi.mock('next/navigation', () => ({
  usePathname: () => mockPathname,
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
  vi.restoreAllMocks();
  mockPathname = '/';
});

function renderShell(pathname = '/') {
  mockPathname = pathname;
  return render(
    <TooltipProvider>
      <AppShell>
        <h1>Conteúdo principal de teste</h1>
      </AppShell>
    </TooltipProvider>,
  );
}

describe('AppShell', () => {
  it('renders exactly 6 primary navigation areas with aria-current on the active route', () => {
    renderShell('/');

    const primaryNav = screen.getByRole('navigation', { name: 'Navegação principal' });
    const links = within(primaryNav).getAllByRole('link');
    expect(links).toHaveLength(6);

    const expectedRoutes = [
      { name: /^Início$/i, href: '/' },
      { name: /^Explorar$/i, href: '/explorar' },
      { name: /^Comparar$/i, href: '/comparar' },
      { name: /^Mercado$/i, href: '/mercado' },
      { name: /^Simuladores$/i, href: '/simuladores' },
      { name: /^Minha garagem$/i, href: '/garagem' },
    ];

    expectedRoutes.forEach(({ name, href }, index) => {
      const link = links[index];
      expect(link).toBeDefined();
      expect(link).toHaveAccessibleName(name);
      expect(link).toHaveAttribute('href', href);
    });

    expect(links[0]).toHaveAttribute('aria-current', 'page');
    expect(links[4]).not.toHaveAttribute('aria-current', 'page');
  });

  it('marks /simuladores as current page when active', () => {
    renderShell('/simuladores');

    const primaryNav = screen.getByRole('navigation', { name: 'Navegação principal' });
    const simulatorsLink = within(primaryNav).getByRole('link', { name: /^Simuladores$/i });
    const homeLink = within(primaryNav).getByRole('link', { name: /^Início$/i });

    expect(simulatorsLink).toHaveAttribute('aria-current', 'page');
    expect(homeLink).not.toHaveAttribute('aria-current', 'page');
  });

  it('uses the official prepared transparent logo asset and exposes honest visitor state without fabricated personal initials', () => {
    renderShell('/');

    const logos = screen.getAllByAltText('RPM');
    expect(logos.length).toBeGreaterThan(0);
    for (const logo of logos) {
      expect(logo).toHaveAttribute('src', '/brand/rpm-logo-mark.webp');
    }

    expect(screen.getByRole('button', { name: /Visitante/i })).toBeInTheDocument();
    expect(screen.queryByText('JP')).not.toBeInTheDocument();
  });

  it('opens the accessible search dialog with Ctrl+K and Meta+K and queries real catalog vehicles', async () => {
    const catalogHit: CatalogListResponse = {
      data: {
        items: [
          {
            id: 'veh-corolla-2026',
            canonicalKey: 'toyota:corolla:xei:2026:flex',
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
            pbevUrbanKmL: null,
            pbevHighwayKmL: null,
            pbevEnergyMjKm: null,
            pbevFuelLabel: null,
            coverageTier: 'curated_complete',
            verifiedSpecsCount: 18,
            photoUrl: null,
            photoAttribution: null,
          },
        ],
        facets: {
          manufacturers: [],
          bodyTypes: [],
          fuels: [],
          yearRange: { min: 2026, max: 2026 },
        },
        pagination: { limit: 6, nextCursor: null, totalMatched: 1 },
        databaseState: 'ready',
      },
      meta: {
        requestId: 'req-search-1',
        latestReferenceMonth: '2026-12',
        stale: false,
        generatedAt: '2026-12-13T01:00:00.000Z',
      },
    };

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify(catalogHit), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    renderShell('/');

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    const dialog = screen.getByRole('dialog');
    expect(dialog).toBeInTheDocument();
    const input = within(dialog).getByLabelText('Pesquisar veículos ou áreas do RPM');
    expect(input).toBeInTheDocument();

    fireEvent.change(input, { target: { value: 'Corolla' } });

    const vehicleLink = await within(dialog).findByRole('link', { name: /Toyota Corolla/i });
    expect(vehicleLink).toHaveAttribute('href', '/explorar/veh-corolla-2026');
    expect(within(dialog).getByText('R$ 162.500,00')).toBeInTheDocument();
    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        '/api/v1/catalog?q=Corolla&limit=6',
        expect.objectContaining({ method: 'GET' }),
      );
    });

    fireEvent.click(within(dialog).getByRole('button', { name: 'Fechar' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'k', metaKey: true });
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('shows honest error alert with retry when global Ctrl+K catalog search fails with HTTP 500', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          error: {
            code: 'INTERNAL_ERROR',
            message: 'Falha temporária na pesquisa.',
            requestId: 'req-k-500',
          },
        }),
        { status: 500, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    renderShell('/');
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    const dialog = screen.getByRole('dialog');
    const input = within(dialog).getByLabelText('Pesquisar veículos ou áreas do RPM');

    fireEvent.change(input, { target: { value: 'Onix' } });

    const alert = await within(dialog).findByRole('alert');
    expect(alert).toHaveTextContent('Falha temporária na pesquisa.');

    fireEvent.click(within(dialog).getByRole('button', { name: /Tentar novamente/i }));
    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledTimes(2);
    });
  });
});
