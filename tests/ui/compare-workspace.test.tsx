// @vitest-environment jsdom
import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type {
  AuthSessionResponse,
  CatalogListResponse,
  CompareVehicleColumnData,
  CompareVehiclesResponse,
  SavedComparisonsListResponse,
} from '@/shared/api-contracts';
import type { Evidence } from '@/shared/provenance';
import { compareVehicleVersions } from '@/modules/comparison/domain/comparison-engine';
import { AuthProvider } from '@/components/providers/auth-provider';
import { ToastProvider } from '@/components/ui/toast';
import {
  buildComparisonCsv,
  buildComparisonMarkdown,
  neutralizeCsvFormula,
} from '@/components/domain/compare-export';
import { CompareWorkspace } from '@/components/domain/compare-workspace';

const mockReplace = vi.fn();
let mockSearchParams = new URLSearchParams();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: mockReplace }),
  usePathname: () => '/comparar',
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

const SAMPLE_EVIDENCE: Evidence = {
  sourceId: 'oem-br-test',
  sourceName: 'Ficha Oficial Montadora BR',
  sourceTier: 'primary',
  url: 'https://www.toyota.com.br',
  licenseId: 'factual-oem-specifications-br',
  retrievedAt: '2026-12-12T10:00:00.000Z',
};

const COROLLA_COL: CompareVehicleColumnData = {
  detail: {
    vehicle: {
      id: 'veh-corolla-2025',
      canonicalKey: 'toyota:corolla:xei:2025:flex',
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
      verifiedSpecsCount: 16,
      photoUrl: 'https://upload.wikimedia.org/wikipedia/commons/corolla.jpg',
      photoAttribution: 'Wikimedia Commons · CC BY-SA 4.0',
      generationCode: 'E210',
      market: 'BR',
      engineSummary: 'Dynamic Force 2.0 · 1987 cm³ · naturally_aspirated · 175 cv',
      transmissionSummary: 'CVT 10 marchas',
    },
    specs: [
      {
        key: 'power_cv',
        label: 'Potência máxima',
        group: 'motor',
        value: '175',
        unit: 'cv',
        fuel: 'Etanol',
        methodology: 'ABNT NBR ISO 1585',
        status: 'verified',
        evidence: [SAMPLE_EVIDENCE],
      },
      {
        key: 'torque_nm',
        label: 'Torque máximo',
        group: 'motor',
        value: '209',
        unit: 'Nm',
        fuel: 'Etanol',
        methodology: null,
        status: 'verified',
        evidence: [SAMPLE_EVIDENCE],
      },
      {
        key: 'acceleration_0_100_s',
        label: 'Aceleração 0–100 km/h',
        group: 'desempenho',
        value: '9.2',
        unit: 's',
        fuel: null,
        methodology: null,
        status: 'verified',
        evidence: [SAMPLE_EVIDENCE],
      },
      {
        key: 'top_speed_kmh',
        label: 'Velocidade máxima',
        group: 'desempenho',
        value: '205',
        unit: 'km/h',
        fuel: null,
        methodology: null,
        status: 'verified',
        evidence: [SAMPLE_EVIDENCE],
      },
      {
        key: 'latin_ncap_rating',
        label: 'Latin NCAP',
        group: 'seguranca',
        value: '5 estrelas',
        unit: 'estrelas',
        fuel: null,
        methodology: 'Latin NCAP 2019',
        status: 'verified',
        evidence: [SAMPLE_EVIDENCE],
      },
    ],
    equipment: [
      {
        code: 'esc',
        name: 'Controle eletrônico de estabilidade (ESC)',
        category: 'Segurança',
        status: 'standard',
        notes: null,
        evidence: [SAMPLE_EVIDENCE],
      },
      {
        code: 'airbags_7',
        name: '7 airbags de série',
        category: 'Segurança',
        status: 'standard',
        notes: null,
        evidence: [SAMPLE_EVIDENCE],
      },
      {
        code: 'air_conditioning',
        name: 'Ar-condicionado',
        category: 'Conforto',
        status: 'standard',
        notes: null,
        evidence: [SAMPLE_EVIDENCE],
      },
      {
        code: 'acc_safety',
        name: 'Piloto automático adaptativo (ACC)',
        category: 'Assistência',
        status: 'standard',
        notes: null,
        evidence: [SAMPLE_EVIDENCE],
      },
    ],
    consumption: [
      {
        fuel: 'Gasolina',
        cycle: 'urban',
        value: '11.6',
        unit: 'km/l',
        methodology: 'PBEV 2026',
        referenceYear: 2026,
        pbeGradeCategory: 'A',
        pbeGradeGeneral: 'B',
        electricRangeKm: null,
        evidence: [SAMPLE_EVIDENCE],
      },
      {
        fuel: 'Gasolina',
        cycle: 'highway',
        value: '14.1',
        unit: 'km/l',
        methodology: 'PBEV 2026',
        referenceYear: 2026,
        pbeGradeCategory: 'A',
        pbeGradeGeneral: 'B',
        electricRangeKm: null,
        evidence: [SAMPLE_EVIDENCE],
      },
    ],
    coverage: {
      tier: 'curated_complete',
      verifiedFields: 16,
      unknownFields: 4,
      totalTrackedFields: 20,
      completenessPercent: 80,
    },
    provenanceSummary: [SAMPLE_EVIDENCE],
  },
  yoy12mVariationPercent: '-3.40',
  weightToPowerKgPerCv: '8.03',
  costPerCvBrl: '881.14',
};

const UNO_COL: CompareVehicleColumnData = {
  detail: {
    vehicle: {
      id: 'veh-uno-2013',
      canonicalKey: 'fiat:uno:mille:2013:flex',
      manufacturer: 'Fiat',
      manufacturerSlug: 'fiat',
      model: 'Uno',
      versionName: 'Mille Fire Economy 1.0',
      modelYear: 2013,
      isZeroKm: false,
      bodyType: 'Hatch',
      fuelType: 'Flex',
      fipeCode: '001161-4',
      latestFipePriceBrl: '27500.00',
      latestFipeReferenceMonth: '2026-12',
      fipeStatus: 'verified',
      pbevUrbanKmL: null,
      pbevHighwayKmL: null,
      pbevEnergyMjKm: null,
      pbevFuelLabel: null,
      coverageTier: 'curated_complete',
      verifiedSpecsCount: 10,
      photoUrl: null,
      photoAttribution: null,
      generationCode: '146-Mille',
      market: 'BR',
      engineSummary: 'Fire 1.0 8V · 999 cm³ · naturally_aspirated · 66 cv',
      transmissionSummary: 'MANUAL 5 marchas',
    },
    specs: [
      {
        key: 'power_cv',
        label: 'Potência máxima',
        group: 'motor',
        value: '66',
        unit: 'cv',
        fuel: 'Etanol',
        methodology: null,
        status: 'verified',
        evidence: [SAMPLE_EVIDENCE],
      },
      {
        key: 'torque_nm',
        label: 'Torque máximo',
        group: 'motor',
        value: '90.22',
        unit: 'Nm',
        fuel: 'Etanol',
        methodology: null,
        status: 'verified',
        evidence: [SAMPLE_EVIDENCE],
      },
    ],
    equipment: [
      {
        code: 'esc',
        name: 'Controle eletrônico de estabilidade (ESC)',
        category: 'Segurança',
        status: 'absent',
        notes: null,
        evidence: [SAMPLE_EVIDENCE],
      },
      {
        code: 'air_conditioning',
        name: 'Ar-condicionado',
        category: 'Conforto',
        status: 'optional',
        notes: null,
        evidence: [SAMPLE_EVIDENCE],
      },
    ],
    consumption: [],
    coverage: {
      tier: 'curated_complete',
      verifiedFields: 10,
      unknownFields: 10,
      totalTrackedFields: 20,
      completenessPercent: 50,
    },
    provenanceSummary: [SAMPLE_EVIDENCE],
  },
  yoy12mVariationPercent: '2.15',
  weightToPowerKgPerCv: '12.58',
  costPerCvBrl: '416.67',
};

const DOLPHIN_CATALOG_ITEM: CatalogListResponse = {
  data: {
    items: [
      {
        id: 'veh-dolphin-2025',
        canonicalKey: 'byd:dolphin:gs:2025:electric',
        manufacturer: 'BYD',
        manufacturerSlug: 'byd',
        model: 'Dolphin',
        versionName: 'GS 180EV',
        modelYear: 2025,
        isZeroKm: false,
        bodyType: 'Hatch',
        fuelType: 'electric',
        fipeCode: '095007-6',
        latestFipePriceBrl: '149800.00',
        latestFipeReferenceMonth: '2026-12',
        fipeStatus: 'verified',
        pbevUrbanKmL: '51.9',
        pbevHighwayKmL: '43.5',
        pbevEnergyMjKm: '0.42',
        pbevFuelLabel: 'Elétrico',
        coverageTier: 'fipe_pbev',
        verifiedSpecsCount: 8,
        photoUrl: null,
        photoAttribution: null,
      },
    ],
    facets: {
      manufacturers: [{ name: 'BYD', slug: 'byd', count: 1 }],
      bodyTypes: [{ name: 'Hatch', count: 1 }],
      fuels: [{ name: 'electric', count: 1 }],
      yearRange: { min: 2025, max: 2025 },
    },
    pagination: { limit: 8, nextCursor: null, totalMatched: 1 },
    databaseState: 'ready',
  },
  meta: {
    requestId: 'req-cat-dolphin',
    latestReferenceMonth: '2026-12',
    stale: false,
    generatedAt: '2026-12-13T01:00:00.000Z',
  },
};

const DOLPHIN_COL: CompareVehicleColumnData = {
  detail: {
    vehicle: {
      ...DOLPHIN_CATALOG_ITEM.data.items[0]!,
      generationCode: 'EA1',
      market: 'BR',
      engineSummary: 'Elétrico dianteiro · 95 cv',
      transmissionSummary: 'Redução direta 1 marcha',
    },
    specs: [
      {
        key: 'pbev_electric_range_km',
        label: 'Autonomia elétrica',
        group: 'consumo',
        value: '291',
        unit: 'km',
        fuel: null,
        methodology: 'PBEV 2026',
        status: 'verified',
        evidence: [SAMPLE_EVIDENCE],
      },
    ],
    equipment: [],
    consumption: [
      {
        fuel: 'Elétrico',
        cycle: 'urban',
        value: '51.9',
        unit: 'km/le',
        methodology: 'PBEV 2026',
        referenceYear: 2026,
        pbeGradeCategory: 'A',
        pbeGradeGeneral: 'A',
        electricRangeKm: '291',
        evidence: [SAMPLE_EVIDENCE],
      },
    ],
    coverage: {
      tier: 'fipe_pbev',
      verifiedFields: 8,
      unknownFields: 12,
      totalTrackedFields: 20,
      completenessPercent: 40,
    },
    provenanceSummary: [SAMPLE_EVIDENCE],
  },
  yoy12mVariationPercent: null,
  weightToPowerKgPerCv: null,
  costPerCvBrl: '1576.84',
};

function renderCompare() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 0 } },
  });
  return render(
    <QueryClientProvider client={client}>
      <CompareWorkspace />
    </QueryClientProvider>,
  );
}

describe('CompareWorkspace', () => {
  it('loads vehicles from URL (?v=...), populates all 5 tabs with real data, preserves Desconhecido, and filters real differences', async () => {
    mockSearchParams = new URLSearchParams('v=veh-corolla-2025&v=veh-uno-2013');

    const compareResponse: CompareVehiclesResponse = {
      data: {
        vehicles: [COROLLA_COL, UNO_COL],
        databaseState: 'ready',
      },
      meta: {
        requestId: 'req-cmp-1',
        latestReferenceMonth: '2026-12',
        generatedAt: '2026-12-13T01:00:00.000Z',
      },
    };

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify(compareResponse), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    renderCompare();

    // Resumo tab populated with real values
    expect(await screen.findByText('8,03')).toBeInTheDocument();
    expect(screen.getByText('12,58')).toBeInTheDocument();
    expect(screen.getByText('16/20')).toBeInTheDocument();
    expect(screen.getByText('10/20')).toBeInTheDocument();
    expect(screen.getAllByText('R$ 154.200,00').length).toBeGreaterThan(0);
    expect(screen.getAllByText('R$ 27.500,00').length).toBeGreaterThan(0);

    // Licensed photo on CompareHeader slot
    const img = screen.getByAltText(/Toyota Corolla XEi 2\.0 Direct Shift/i);
    expect(img).toHaveAttribute('loading', 'lazy');
    expect(img).toHaveAttribute('referrerpolicy', 'no-referrer');

    // No obsolete Phase 3 strings
    expect(screen.queryByText(/Fase 3/i)).not.toBeInTheDocument();

    // Switch to Equipamentos tab: verifies ESC (De série vs Ausente), Ar-condicionado (De série vs Opcional),
    // union item (ACC: De série vs Desconhecido), and all-unknown rows (Central multimídia -> Desconhecido)
    const equipTab = screen.getByRole('tab', { name: /Equipamentos/i });
    fireEvent.mouseDown(equipTab);
    fireEvent.click(equipTab);

    const equipRegion = await screen.findByRole('region', {
      name: 'Comparação técnica — Equipamentos',
    });
    expect(within(equipRegion).getByText('Controle de estabilidade (ESC)')).toBeInTheDocument();
    expect(within(equipRegion).getByText('Piloto automático adaptativo (ACC)')).toBeInTheDocument();
    expect(within(equipRegion).getByText('Central multimídia')).toBeInTheDocument();
    expect(within(equipRegion).getAllByText('Desconhecido').length).toBeGreaterThan(0);
    expect(within(equipRegion).getByText('Ausente')).toBeInTheDocument();
    expect(within(equipRegion).getByText('Opcional')).toBeInTheDocument();

    // Toggle "Somente diferenças": keeps ESC & Ar-condicionado (confirmed differences), hides all-unknown Central multimídia!
    const diffSwitch = screen.getByRole('switch', { name: 'Somente diferenças' });
    fireEvent.click(diffSwitch);

    expect(screen.getByText('Controle de estabilidade (ESC)')).toBeInTheDocument();
    expect(screen.getByText('Ar-condicionado')).toBeInTheDocument();
    expect(screen.queryByText('Central multimídia')).not.toBeInTheDocument();

    // Turn off filter, switch to Custos tab and check YoY + simulator link
    fireEvent.click(diffSwitch);
    const custosTab = screen.getByRole('tab', { name: /Custos/i });
    fireEvent.mouseDown(custosTab);
    fireEvent.click(custosTab);

    expect(await screen.findByText('-3,40%')).toBeInTheDocument();
    expect(screen.getByText('+2,15%')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Simular financiamento e posse/i })).toHaveAttribute(
      'href',
      '/simuladores?v=veh-corolla-2025',
    );
  });

  it('supports adding up to 4 slots, searching /api/v1/catalog, updating URL, and rendering EV PBEV metrics', async () => {
    mockSearchParams = new URLSearchParams('v=veh-corolla-2025&v=veh-uno-2013');

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/api/v1/catalog')) {
        return new Response(JSON.stringify(DOLPHIN_CATALOG_ITEM), { status: 200 });
      }
      const vehicles = url.includes('veh-dolphin-2025')
        ? [COROLLA_COL, UNO_COL, DOLPHIN_COL]
        : [COROLLA_COL, UNO_COL];
      return new Response(
        JSON.stringify({
          data: { vehicles, databaseState: 'ready' },
          meta: {
            requestId: 'req-cmp-3',
            latestReferenceMonth: '2026-12',
            generatedAt: '2026-12-13T01:00:00.000Z',
          },
        } satisfies CompareVehiclesResponse),
        { status: 200 },
      );
    });

    renderCompare();

    expect(await screen.findByText('8,03')).toBeInTheDocument();

    // Add 3rd slot
    fireEvent.click(screen.getByRole('button', { name: /\+ Adicionar veículo/i }));
    expect(screen.getAllByText('Veículo 3').length).toBeGreaterThanOrEqual(2);

    // Open picker for 3rd slot and pick BYD Dolphin
    const selectButtons = screen.getAllByRole('button', { name: /Selecionar veículo/i });
    fireEvent.click(selectButtons[0]!);

    const listbox = await screen.findByRole('listbox', {
      name: /Resultados do catálogo para Veículo 3/i,
    });
    const dolphinOpt = await within(listbox).findByRole('option', { name: /BYD Dolphin/i });
    fireEvent.click(dolphinOpt);

    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith(
        '/comparar?v=veh-corolla-2025&v=veh-uno-2013&v=veh-dolphin-2025',
        { scroll: false },
      );
    });

    // Switch to Consumo tab and verify electric km/le, MJ/km and range km
    const consumoTab = await screen.findByRole('tab', { name: /Consumo/i });
    fireEvent.mouseDown(consumoTab);
    fireEvent.click(consumoTab);

    expect(await screen.findByText('51,9')).toBeInTheDocument();
    expect(screen.getByText('km/le')).toBeInTheDocument();
    expect(screen.getByText('0,42')).toBeInTheDocument();
    expect(screen.getByText('291')).toBeInTheDocument();
  });

  it('renders honest ErrorState with retry button when /api/v1/compare returns HTTP 500', async () => {
    mockSearchParams = new URLSearchParams('v=veh-corolla-2025&v=veh-uno-2013');

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          error: {
            code: 'INTERNAL_ERROR',
            message: 'Erro ao montar comparação técnica.',
            requestId: 'req-cmp-500',
          },
        }),
        { status: 500, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    renderCompare();

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Erro ao montar comparação técnica.');
    expect(alert).toHaveTextContent('req-cmp-500');

    fireEvent.click(screen.getByRole('button', { name: /Tentar novamente/i }));
    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledTimes(2);
    });
  });

  it('renders engineAnalysis derived indicators with factual deltas, comparability summary, and methodological incompatibility badge', async () => {
    mockSearchParams = new URLSearchParams('v=veh-corolla-2025&v=veh-uno-2013');

    const engineAnalysis = compareVehicleVersions([
      {
        versionId: 'veh-corolla-2025',
        displayName: 'Toyota Corolla XEi 2.0 Direct Shift (2025)',
        manufacturer: 'Toyota',
        model: 'Corolla',
        modelYear: 2025,
        fuelType: 'flex',
        fipePrice: { valueBrl: '154200.00', referenceMonth: '2026-12', status: 'verified' },
        coreMetrics: {
          curbWeightKg: { value: '1405', unit: 'kg', status: 'verified' },
          power: { value: '175', unit: 'cv', status: 'verified' },
          torque: { value: '209', unit: 'Nm', status: 'verified' },
          displacementCc: { value: '1987', unit: 'cc', status: 'verified' },
        },
        specs: [
          {
            key: 'power_cv',
            label: 'Potência máxima',
            group: 'motor',
            value: '175',
            unit: 'cv',
            status: 'verified',
          },
          {
            key: 'latin_ncap_rating',
            label: 'Avaliação Latin NCAP',
            group: 'seguranca',
            value: '5 estrelas',
            unit: 'estrelas',
            methodology: 'Latin NCAP 2019',
            status: 'verified',
          },
        ],
        equipment: [],
      },
      {
        versionId: 'veh-uno-2013',
        displayName: 'Fiat Uno Mille Fire Economy 1.0 (2013)',
        manufacturer: 'Fiat',
        model: 'Uno',
        modelYear: 2013,
        fuelType: 'flex',
        fipePrice: { valueBrl: '27500.00', referenceMonth: '2026-12', status: 'verified' },
        coreMetrics: {
          curbWeightKg: { value: '830', unit: 'kg', status: 'verified' },
          power: { value: '66', unit: 'cv', status: 'verified' },
          torque: { value: '90.22', unit: 'Nm', status: 'verified' },
          displacementCc: { value: '999', unit: 'cc', status: 'verified' },
        },
        specs: [
          {
            key: 'power_cv',
            label: 'Potência máxima',
            group: 'motor',
            value: '66',
            unit: 'cv',
            status: 'verified',
          },
          {
            key: 'latin_ncap_rating',
            label: 'Avaliação Latin NCAP',
            group: 'seguranca',
            value: '0 estrelas',
            unit: 'estrelas',
            methodology: 'Latin NCAP 2011',
            status: 'verified',
          },
        ],
        equipment: [],
      },
    ]);

    const compareResponse: CompareVehiclesResponse = {
      data: {
        vehicles: [
          { ...COROLLA_COL, specificPowerCvPerLiter: '88.07', specificTorqueNmPerLiter: '105.18' },
          { ...UNO_COL, specificPowerCvPerLiter: '66.07', specificTorqueNmPerLiter: '90.31' },
        ],
        engineAnalysis,
        databaseState: 'ready',
      },
      meta: {
        requestId: 'req-cmp-engine',
        latestReferenceMonth: '2026-12',
        generatedAt: '2026-12-14T12:00:00.000Z',
      },
    };

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify(compareResponse), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    renderCompare();

    // Derived indicators table populated from ComparisonEngine with factual deltaNote
    const derivedRegion = await screen.findByRole('region', {
      name: 'Indicadores derivados (ComparisonEngine)',
    });
    expect(within(derivedRegion).getByText('Relação peso-potência (kg/cv)')).toBeInTheDocument();
    expect(within(derivedRegion).getByText('Potência específica (cv/L)')).toBeInTheDocument();
    expect(within(derivedRegion).getByText('Torque específico (Nm/L)')).toBeInTheDocument();
    expect(within(derivedRegion).getByText('Custo por cv (R$/cv)')).toBeInTheDocument();
    expect(within(derivedRegion).getByText('88,07')).toBeInTheDocument();
    expect(within(derivedRegion).getByText('105,18')).toBeInTheDocument();
    expect(within(derivedRegion).getAllByText('Menor valor').length).toBeGreaterThan(0);
    expect(within(derivedRegion).getAllByText(/\+.*% vs menor/).length).toBeGreaterThan(0);

    // Comparability summary strip (factual counts & policy, no global winner)
    expect(screen.getByText('Resumo de comparabilidade')).toBeInTheDocument();
    expect(screen.getByText('1 comparáveis')).toBeInTheDocument();
    expect(screen.getByText('1 metodologia incompatível')).toBeInTheDocument();
    expect(screen.getByText(engineAnalysis.editorialPolicy)).toBeInTheDocument();

    // Switch to Equipamentos tab to verify Latin NCAP methodological incompatibility badge
    const equipTab = screen.getByRole('tab', { name: /Equipamentos/i });
    fireEvent.mouseDown(equipTab);
    fireEvent.click(equipTab);

    const equipRegion = await screen.findByRole('region', {
      name: 'Comparação técnica — Equipamentos',
    });
    expect(within(equipRegion).getByText('Metodologia incompatível')).toBeInTheDocument();
    expect(
      within(equipRegion).getByText(/Sem delta numérico: metodologias\/protocolos distintos\./i),
    ).toBeInTheDocument();
  });

  it('copies shareable comparison link and triggers CSV and Markdown exports from the toolbar', async () => {
    mockSearchParams = new URLSearchParams('v=veh-corolla-2025&v=veh-uno-2013');

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          data: {
            vehicles: [COROLLA_COL, UNO_COL],
            databaseState: 'ready',
          },
          meta: {
            requestId: 'req-cmp-export',
            latestReferenceMonth: '2026-12',
            generatedAt: '2026-12-14T12:00:00.000Z',
          },
        } satisfies CompareVehiclesResponse),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const writeTextMock = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: writeTextMock },
      configurable: true,
    });

    const createObjectUrlMock = vi.fn().mockReturnValue('blob:mock-rpm-export');
    const revokeObjectUrlMock = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', {
      value: createObjectUrlMock,
      configurable: true,
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      value: revokeObjectUrlMock,
      configurable: true,
    });
    const anchorClickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => {});

    renderCompare();

    expect(await screen.findByText('8,03')).toBeInTheDocument();

    // Copy link
    fireEvent.click(screen.getByRole('button', { name: /Copiar link/i }));
    await waitFor(() => {
      expect(writeTextMock).toHaveBeenCalledTimes(1);
    });
    expect(writeTextMock.mock.calls[0]?.[0]).toContain(
      '/comparar?v=veh-corolla-2025&v=veh-uno-2013',
    );
    expect(await screen.findByText('Link copiado')).toBeInTheDocument();

    // Export CSV & Markdown
    fireEvent.click(screen.getByRole('button', { name: /Exportar CSV/i }));
    fireEvent.click(screen.getByRole('button', { name: /Exportar Markdown/i }));

    expect(createObjectUrlMock).toHaveBeenCalledTimes(2);
    expect(anchorClickSpy).toHaveBeenCalledTimes(2);
    expect(revokeObjectUrlMock).toHaveBeenCalledTimes(2);
  });

  it('neutralizes OWASP CSV formula injection payloads and builds complete CSV & Markdown reports', () => {
    expect(neutralizeCsvFormula('=SUM(A1:A2)')).toBe("'=SUM(A1:A2)");
    expect(neutralizeCsvFormula('+1+1')).toBe("'+1+1");
    expect(neutralizeCsvFormula('-3,40%')).toBe("'-3,40%");
    expect(neutralizeCsvFormula('@CMD')).toBe("'@CMD");
    expect(neutralizeCsvFormula('\t=1+1')).toBe("'\t=1+1");
    expect(neutralizeCsvFormula('\r=1+1')).toBe("'\r=1+1");
    expect(neutralizeCsvFormula('  =HYPERLINK("http://x")')).toBe('\'  =HYPERLINK("http://x")');
    expect(neutralizeCsvFormula('Toyota Corolla')).toBe('Toyota Corolla');

    const maliciousCol: CompareVehicleColumnData = {
      ...COROLLA_COL,
      detail: {
        ...COROLLA_COL.detail,
        vehicle: {
          ...COROLLA_COL.detail.vehicle,
          versionName: '=HYPERLINK("http://evil.example","Oferta")',
        },
      },
    };

    const csv = buildComparisonCsv([maliciousCol, UNO_COL], null);
    // UTF-8 BOM for pt-BR Excel compatibility
    expect(csv.startsWith('\uFEFF')).toBe(true);
    // Formula prefix neutralized AND quotes doubled per RFC-4180
    expect(csv).toContain('"\'=HYPERLINK(""http://evil.example"",""Oferta"")"');
    // Explicit provenance labels preserved
    expect(csv).toContain('De série');
    expect(csv).toContain('Ausente');
    expect(csv).toContain('Opcional');
    expect(csv).toContain('Desconhecido');
    expect(csv).toContain('Desconhecido ≠ Ausente');
    expect(csv).toContain('Sem vencedor global arbitrário');

    const md = buildComparisonMarkdown([COROLLA_COL, UNO_COL], null);
    expect(md).toContain('# Comparação técnica — RPM');
    expect(md).toContain('002111-3');
    expect(md).toContain('2026-12');
    expect(md).toContain('Relação peso-potência (kg/cv)');
    expect(md).toContain('Desconhecido ≠ Ausente');
  });

  it('resolves real dynamic comparison presets in empty state and hides incomplete pairs', async () => {
    mockSearchParams = new URLSearchParams();

    const civicItem = {
      ...COROLLA_COL.detail.vehicle,
      id: 'veh-civic-2025',
      canonicalKey: 'honda:civic:touring:2025:hybrid',
      manufacturer: 'Honda',
      manufacturerSlug: 'honda',
      model: 'Civic',
      versionName: 'e:HEV Touring',
      latestFipePriceBrl: '245000.00',
    };

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/api/v1/catalog')) {
        const parsed = new URL(url, 'http://localhost');
        const q = (parsed.searchParams.get('q') ?? '').toLowerCase();
        const items =
          q === 'corolla'
            ? [COROLLA_COL.detail.vehicle]
            : q === 'civic'
              ? [civicItem]
              : q === 'onix'
                ? [{ ...UNO_COL.detail.vehicle, id: 'veh-onix-2025', manufacturer: 'Chevrolet', model: 'Onix' }]
                : [];
        return new Response(
          JSON.stringify({
            data: {
              items,
              facets: {
                manufacturers: [],
                bodyTypes: [],
                fuels: [],
                yearRange: { min: 2025, max: 2025 },
              },
              pagination: { limit: 5, nextCursor: null, totalMatched: items.length },
              databaseState: 'ready',
            },
            meta: {
              requestId: 'req-preset',
              latestReferenceMonth: '2026-12',
              stale: false,
              generatedAt: '2026-12-14T12:00:00.000Z',
            },
          } satisfies CatalogListResponse),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(
        JSON.stringify({
          data: { vehicles: [COROLLA_COL], databaseState: 'ready' },
          meta: {
            requestId: 'req-cmp-preset',
            latestReferenceMonth: '2026-12',
            generatedAt: '2026-12-14T12:00:00.000Z',
          },
        } satisfies CompareVehiclesResponse),
        { status: 200 },
      );
    });

    renderCompare();

    // Only Corolla vs Civic resolved BOTH real DB items; Onix vs HB20 (missing HB20) must NOT render
    const presetButton = await screen.findByRole('button', { name: /Corolla vs Civic/i });
    expect(presetButton).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Onix vs HB20/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Dolphin vs Song Plus/i })).not.toBeInTheDocument();

    fireEvent.click(presetButton);
    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith(
        '/comparar?v=veh-corolla-2025&v=veh-civic-2025',
        { scroll: false },
      );
    });
  });

  it('hydrates synchronously from SSR initialComparison without firing a client /api/v1/compare fetch', () => {
    mockSearchParams = new URLSearchParams('v=veh-corolla-2025&v=veh-uno-2013');
    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    const ssrResponse: CompareVehiclesResponse = {
      data: {
        vehicles: [COROLLA_COL, UNO_COL],
        databaseState: 'ready',
      },
      meta: {
        requestId: 'req-ssr-cmp',
        latestReferenceMonth: '2026-12',
        generatedAt: '2026-12-16T20:00:00.000Z',
      },
    };

    const client = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: 0 } },
    });

    render(
      <QueryClientProvider client={client}>
        <CompareWorkspace
          initialComparison={ssrResponse}
          initialVehicleIds={['veh-corolla-2025', 'veh-uno-2013']}
        />
      </QueryClientProvider>,
    );

    expect(screen.getByText('8,03')).toBeInTheDocument();
    expect(screen.getByText('12,58')).toBeInTheDocument();
    expect(screen.getAllByText('R$ 154.200,00').length).toBeGreaterThan(0);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('saves comparisons via POST /api/v1/me/comparisons and lazily loads + deletes inside Minhas comparações salvas', async () => {
    mockSearchParams = new URLSearchParams('v=veh-corolla-2025&v=veh-uno-2013');

    const sessionPayload: AuthSessionResponse = {
      data: {
        authenticated: true,
        user: {
          id: '11111111-1111-4111-8111-111111111111',
          name: 'Ana RPM',
          email: 'ana@rpm.local',
          image: null,
          role: 'user',
          createdAt: '2026-12-01T10:00:00.000Z',
        },
        providers: { credentials: true, google: false },
        databaseState: 'ready',
      },
      meta: { requestId: 'req-cmp-auth', generatedAt: '2026-12-16T20:00:00.000Z' },
    };

    let savedList: SavedComparisonsListResponse['data']['items'] = [];
    const postBodies: unknown[] = [];
    let getComparisonsCount = 0;
    let deletedId: string | null = null;

    const ssrResponse: CompareVehiclesResponse = {
      data: {
        vehicles: [COROLLA_COL, UNO_COL],
        databaseState: 'ready',
      },
      meta: {
        requestId: 'req-ssr-save-cmp',
        latestReferenceMonth: '2026-12',
        generatedAt: '2026-12-16T20:00:00.000Z',
      },
    };

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const method = (init?.method ?? 'GET').toUpperCase();

      if (url.includes('/api/v1/auth/me')) {
        return new Response(JSON.stringify(sessionPayload), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/me/favorites')) {
        return new Response(
          JSON.stringify({
            data: { items: [], total: 0 },
            meta: { requestId: 'req-fav', generatedAt: '2026-12-16T20:00:00.000Z' },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.endsWith('/api/v1/me/comparisons') && method === 'GET') {
        getComparisonsCount += 1;
        const payload: SavedComparisonsListResponse = {
          data: { items: savedList, total: savedList.length },
          meta: { requestId: 'req-saved-list', generatedAt: '2026-12-16T20:01:00.000Z' },
        };
        return new Response(JSON.stringify(payload), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.endsWith('/api/v1/me/comparisons') && method === 'POST') {
        const parsed = JSON.parse(String(init?.body)) as {
          versionIds: string[];
          onlyDifferences: boolean;
          title: string;
        };
        postBodies.push({ body: parsed, headers: init?.headers });
        savedList = [
          {
            id: 'cmp-saved-1',
            title: parsed.title,
            versionIds: parsed.versionIds,
            onlyDifferences: parsed.onlyDifferences,
            vehicles: [COROLLA_COL.detail.vehicle, UNO_COL.detail.vehicle],
            createdAt: '2026-12-16T20:05:00.000Z',
            updatedAt: '2026-12-16T20:05:00.000Z',
          },
        ];
        return new Response(
          JSON.stringify({
            data: { item: savedList[0] },
            meta: { requestId: 'req-saved-post', generatedAt: '2026-12-16T20:05:00.000Z' },
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.endsWith('/api/v1/me/comparisons/cmp-saved-1') && method === 'DELETE') {
        deletedId = 'cmp-saved-1';
        savedList = [];
        return new Response(
          JSON.stringify({
            data: { deleted: true },
            meta: { requestId: 'req-saved-del', generatedAt: '2026-12-16T20:06:00.000Z' },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify(ssrResponse), { status: 200 });
    });

    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={client}>
        <ToastProvider>
          <AuthProvider>
            <CompareWorkspace
              initialComparison={ssrResponse}
              initialVehicleIds={['veh-corolla-2025', 'veh-uno-2013']}
            />
          </AuthProvider>
        </ToastProvider>
      </QueryClientProvider>,
    );

    const toggleSavedButton = await screen.findByRole('button', {
      name: /Minhas comparações salvas/i,
    });
    expect(toggleSavedButton).toHaveAttribute('aria-expanded', 'false');
    expect(getComparisonsCount).toBe(0);

    // Save current comparison
    fireEvent.click(screen.getByRole('button', { name: /Salvar comparação/i }));
    await waitFor(() => {
      expect(postBodies).toHaveLength(1);
    });
    expect(postBodies[0]).toEqual(
      expect.objectContaining({
        headers: expect.objectContaining({ 'X-Requested-With': 'RPM' }),
        body: {
          versionIds: ['veh-corolla-2025', 'veh-uno-2013'],
          onlyDifferences: false,
          title: 'Toyota Corolla vs Fiat Uno',
        },
      }),
    );

    // Expand saved comparisons drawer -> renders saved entry and deletes it cleanly
    fireEvent.click(toggleSavedButton);
    const savedListEl = await screen.findByRole('list');
    expect(within(savedListEl).getByText('Toyota Corolla vs Fiat Uno')).toBeInTheDocument();

    fireEvent.click(
      within(savedListEl).getByRole('button', {
        name: /Excluir comparação salva Toyota Corolla vs Fiat Uno/i,
      }),
    );
    await waitFor(() => {
      expect(deletedId).toBe('cmp-saved-1');
    });
  });
});
