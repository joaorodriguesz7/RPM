// @vitest-environment jsdom
import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { VehicleDetailResponse } from '@/shared/api-contracts';
import type { Evidence } from '@/shared/provenance';
import { VehicleDetailWorkspace } from '@/components/domain/vehicle-detail-workspace';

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
  default: ({ src, alt, className }: { src: string; alt: string; className?: string }) => (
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
});

const FIPE_EVIDENCE: Evidence = {
  sourceId: 'fipe-ref-2026-12',
  sourceName: 'Tabela FIPE (via adaptador homologado)',
  sourceTier: 'intermediary',
  url: 'https://veiculos.fipe.org.br',
  documentLocator: 'Código 002111-3 · referência 2026-12',
  licenseId: 'FIPE-REF-PRIVATE',
  retrievedAt: '2026-12-10T10:00:00.000Z',
  referencePeriod: '2026-12',
  methodology: 'Preço médio mensal nacional em BRL',
};

const PBEV_EVIDENCE: Evidence = {
  sourceId: 'inmetro-pbev-2026',
  sourceName: 'Inmetro PBEV 2026',
  sourceTier: 'primary',
  url: 'https://www.gov.br/inmetro/pt-br',
  documentLocator: 'Tabela PBEV 2026 · página 18',
  licenseId: 'PUBLIC-GOV-BR',
  retrievedAt: '2026-12-10T10:30:00.000Z',
  referencePeriod: '2026',
  methodology: 'NBR 7024 · ciclo urbano e rodoviário',
};

const VEHICLE_DETAIL_FIXTURE: VehicleDetailResponse = {
  data: {
    vehicle: {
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
      verifiedSpecsCount: 17,
      photoUrl: null,
      photoAttribution: null,
      generationCode: 'E210',
      market: 'BR',
      engineSummary: '2.0 16V Aspirado Dynamic Force',
      transmissionSummary: 'CVT Direct Shift 10 marchas simuladas',
    },
    specs: [
      {
        key: 'power_cv',
        label: 'Potência máxima (etanol)',
        group: 'motor',
        value: '175',
        unit: 'cv',
        fuel: 'Etanol',
        methodology: 'ABNT NBR ISO 1585',
        status: 'verified',
        evidence: [PBEV_EVIDENCE],
      },
      {
        key: 'accel_0_100',
        label: 'Aceleração 0–100 km/h',
        group: 'desempenho',
        value: null,
        unit: 's',
        fuel: null,
        methodology: null,
        status: 'unknown',
        evidence: [],
      },
    ],
    equipment: [
      {
        code: 'esc',
        name: 'Controle de estabilidade (ESC)',
        category: 'Segurança',
        status: 'standard',
        notes: null,
        evidence: [PBEV_EVIDENCE],
      },
      {
        code: 'sunroof',
        name: 'Teto solar elétrico',
        category: 'Conforto',
        status: 'absent',
        notes: 'Disponível somente na versão Altis Premium.',
        evidence: [PBEV_EVIDENCE],
      },
      {
        code: 'hud',
        name: 'Head-up display',
        category: 'Tecnologia',
        status: 'unknown',
        notes: null,
        evidence: [],
      },
      {
        code: 'paint_pearl',
        name: 'Pintura perolizada',
        category: 'Acabamento',
        status: 'optional',
        notes: null,
        evidence: [PBEV_EVIDENCE],
      },
      {
        code: 'regen_ev',
        name: 'Carregador embarcado AC',
        category: 'Propulsão',
        status: 'not_applicable',
        notes: 'Versão flex a combustão.',
        evidence: [],
      },
      {
        code: 'spare_tire',
        name: 'Estepe de uso temporário',
        category: 'Segurança',
        status: 'conflict',
        notes: 'Divergência entre catálogo 2025 e comunicado de linha.',
        evidence: [],
      },
    ],
    consumption: [
      {
        fuel: 'Gasolina',
        cycle: 'urban',
        value: '11.6',
        unit: 'km/l',
        methodology: 'NBR 7024',
        referenceYear: 2026,
        pbeGradeCategory: 'A',
        pbeGradeGeneral: 'B',
        electricRangeKm: null,
        evidence: [PBEV_EVIDENCE],
      },
    ],
    coverage: {
      tier: 'curated_complete',
      verifiedFields: 17,
      unknownFields: 3,
      totalTrackedFields: 20,
      completenessPercent: 85,
    },
    provenanceSummary: [FIPE_EVIDENCE, PBEV_EVIDENCE],
  },
  meta: {
    requestId: 'req-veh-1',
    latestReferenceMonth: '2026-12',
    stale: false,
    generatedAt: '2026-12-12T12:00:00.000Z',
  },
};

function renderDetail(id = 'veh-corolla-2025') {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 0 } },
  });
  return render(
    <QueryClientProvider client={client}>
      <VehicleDetailWorkspace vehicleId={id} />
    </QueryClientProvider>,
  );
}

describe('VehicleDetailWorkspace', () => {
  it('renders vehicle identity, honest media state, FIPE disclaimer, shortcuts and distinguishes all 6 equipment states including unknown vs absent', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify(VEHICLE_DETAIL_FIXTURE), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    renderDetail();

    expect(await screen.findByRole('heading', { name: 'Toyota Corolla' })).toBeInTheDocument();
    expect(screen.getAllByText('XEi 2.0 Direct Shift').length).toBeGreaterThan(0);
    expect(screen.getByText('Foto licenciada indisponível')).toBeInTheDocument();
    expect(screen.getByText('R$ 154.200,00')).toBeInTheDocument();
    expect(screen.getByText('85%')).toBeInTheDocument();
    expect(
      screen.getByText(/Referência média de mercado — não é preço de anúncio/i),
    ).toBeInTheDocument();

    // Direct links to /mercado and /comparar
    expect(screen.getByRole('link', { name: /Ver histórico FIPE/i })).toHaveAttribute(
      'href',
      '/mercado?v=veh-corolla-2025',
    );
    expect(screen.getByRole('link', { name: /Abrir no Comparador/i })).toHaveAttribute(
      'href',
      '/comparar?v=veh-corolla-2025',
    );

    // Open ProvenancePopover from FIPE MetricCard
    fireEvent.click(screen.getByRole('button', { name: /Origem do indicador FIPE vigente/i }));
    expect(screen.getByText('Tabela FIPE (via adaptador homologado)')).toBeInTheDocument();
    expect(screen.getByText('FIPE-REF-PRIVATE')).toBeInTheDocument();

    // Switch to Ficha técnica tab: verifies verified value and unknown status
    const fichaTab = screen.getByRole('tab', { name: /Ficha técnica/i });
    fireEvent.mouseDown(fichaTab);
    fireEvent.click(fichaTab);

    expect(await screen.findByText('Potência máxima (etanol)')).toBeInTheDocument();
    expect(screen.getByText('175')).toBeInTheDocument();
    expect(screen.getByText('Aceleração 0–100 km/h')).toBeInTheDocument();

    // Switch to Equipamentos tab: verifies all 6 equipment states explicitly
    const equipTab = screen.getByRole('tab', { name: /Equipamentos/i });
    fireEvent.mouseDown(equipTab);
    fireEvent.click(equipTab);

    expect(await screen.findByText('Controle de estabilidade (ESC)')).toBeInTheDocument();
    expect(screen.getByText('Teto solar elétrico')).toBeInTheDocument();
    expect(screen.getByText('Head-up display')).toBeInTheDocument();
    expect(screen.getAllByText('De série').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Opcional').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Ausente').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Desconhecido').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Não aplicável').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Conflitante').length).toBeGreaterThan(0);

    // Switch to Consumo PBEV tab
    const pbevTab = screen.getByRole('tab', { name: /Consumo PBEV/i });
    fireEvent.mouseDown(pbevTab);
    fireEvent.click(pbevTab);

    expect(await screen.findByText('Urbano')).toBeInTheDocument();
    expect(screen.getByText('Cat. A')).toBeInTheDocument();
  });

  it('renders honest 404 empty state when vehicle does not exist', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          error: {
            code: 'NOT_FOUND',
            message: 'Veículo não encontrado.',
            requestId: 'req-404',
          },
        }),
        { status: 404, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    renderDetail('id-inexistente');

    expect(await screen.findByText('Versão indisponível no catálogo')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Voltar ao Explorar/i })).toHaveAttribute(
      'href',
      '/explorar',
    );
  });
});
