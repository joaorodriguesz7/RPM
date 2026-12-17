// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type {
  AuthSessionResponse,
  CatalogListResponse,
  SavedSimulationsListResponse,
  VehicleDetailResponse,
} from '@/shared/api-contracts';
import { FINANCIAL_DISCLAIMER } from '@/shared/provenance';
import { AuthProvider } from '@/components/providers/auth-provider';
import { SimulatorsWorkbench } from '@/components/simulators/simulators-workbench';
import { ToastProvider } from '@/components/ui/toast';

const originalFetch = globalThis.fetch;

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
  globalThis.fetch = originalFetch;
  vi.restoreAllMocks();
});

describe('SimulatorsWorkbench', () => {
  it('exposes all 5 accessible simulator tabs and renders legal disclaimer', () => {
    render(<SimulatorsWorkbench />);

    expect(screen.getByRole('tab', { name: 'Financiamento' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(screen.getByRole('tab', { name: 'Amortização' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Consórcio' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Combustível' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Custo de propriedade' })).toBeInTheDocument();

    expect(screen.getByText(FINANCIAL_DISCLAIMER)).toBeInTheDocument();
  });

  it('validates missing required inputs client-side without calling fetch', async () => {
    const fetchSpy = vi.fn();
    globalThis.fetch = fetchSpy as unknown as typeof fetch;

    render(<SimulatorsWorkbench />);
    fireEvent.click(screen.getByRole('button', { name: /Calcular cenário/i }));

    expect(await screen.findByText('Informe um valor positivo para o veículo.')).toBeInTheDocument();
    expect(screen.getByText('Informe um prazo inteiro entre 1 e 360 meses.')).toBeInTheDocument();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('submits finance payload to POST /api/v1/simulations/finance and renders summary, memory and schedule', async () => {
    const mockApiResponse = {
      data: {
        meta: {
          engine: 'FinanceEngine',
          formulaVersion: 'finance-v1.0',
          roundingPolicy: 'ROUND_HALF_UP_2DP',
          disclaimer: FINANCIAL_DISCLAIMER,
        },
        summary: {
          vehiclePriceBrl: '80000.00',
          downPaymentBrl: '20000.00',
          financedFeesBrl: '0.00',
          financedPrincipalBrl: '60000.00',
          system: 'price',
          requestedTermMonths: 48,
          effectiveInstallmentCount: 48,
          monthlyInterestRatePercent: '1.4900',
          effectiveAnnualRatePercent: '19.4209',
          isCet: false,
          firstInstallmentBrl: '1758.24',
          lastInstallmentBrl: '1758.11',
          totalInterestBrl: '24395.39',
          totalFinancedPaymentBrl: '84395.39',
          totalAcquisitionCostBrl: '104395.39',
          sumAmortizationsBrl: '60000.00',
          finalBalanceBrl: '0.00',
          lastInstallmentCentAdjustmentBrl: '-0.13',
        },
        assumptions: ['A taxa efetiva mensal/anual apresentada NÃO equivale ao CET.'],
        calculationMemory: {
          principalFormula: 'PV = 80000.00 - 20000.00 + 0.00 = 60000.00',
          systemFormula: 'Price: PMT = PV * i / (1 - (1 + i)^(-n))',
          effectiveAnnualRateFormula: '(1 + 0.014900)^12 - 1 = 19.4209% a.a.',
          roundingSteps: ['1. Entradas normalizadas para 2 casas decimais.'],
          centAdjustmentNote: 'Ajuste residual aplicado na última parcela: R$ -0.13.',
        },
        schedule: [
          {
            month: 1,
            startingBalanceBrl: '60000.00',
            installmentBrl: '1758.24',
            amortizationBrl: '864.24',
            interestBrl: '894.00',
            endingBalanceBrl: '59135.76',
          },
        ],
      },
    };

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => mockApiResponse,
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    render(<SimulatorsWorkbench />);

    fireEvent.change(screen.getByLabelText('Valor do veículo'), { target: { value: '80000.00' } });
    fireEvent.change(screen.getByLabelText('Entrada'), { target: { value: '20000.00' } });
    fireEvent.change(screen.getByLabelText('Prazo'), { target: { value: '48' } });
    fireEvent.change(screen.getByLabelText('Taxa mensal efetiva'), { target: { value: '1.49' } });

    fireEvent.click(screen.getByRole('button', { name: /Calcular cenário/i }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/v1/simulations/finance');
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({
      vehiclePriceBrl: '80000.00',
      downPaymentBrl: '20000.00',
      financedFeesBrl: '0',
      termMonths: 48,
      monthlyInterestRatePercent: '1.49',
      system: 'price',
    });

    expect(await screen.findAllByText('R$ 1.758,24')).toHaveLength(2);
    expect(screen.getByText('R$ 24.395,39')).toBeInTheDocument();
    expect(screen.getByText('Memória de cálculo')).toBeInTheDocument();
    expect(
      screen.getByText('PV = 80000.00 - 20000.00 + 0.00 = 60000.00'),
    ).toBeInTheDocument();
    expect(screen.getByText('FinanceEngine · finance-v1.0')).toBeInTheDocument();
  });

  it('surfaces ApiErrorEnvelope errors and fieldErrors safely', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      status: 422,
      json: async () => ({
        error: {
          code: 'DOMAIN_RULE_VIOLATION',
          message: 'A taxa de juros mensal deve estar entre 0% e 30% ao mês.',
          requestId: 'req-err-99',
          fieldErrors: [
            { field: 'monthlyInterestRatePercent', message: 'Deve estar entre 0 e 30 (% a.m.).' },
          ],
        },
      }),
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    render(<SimulatorsWorkbench />);
    fireEvent.click(screen.getByRole('button', { name: /Preencher exemplo hipotético/i }));
    fireEvent.change(screen.getByLabelText('Taxa mensal efetiva'), { target: { value: '50' } });
    fireEvent.click(screen.getByRole('button', { name: /Calcular cenário/i }));

    expect(
      await screen.findByText('A taxa de juros mensal deve estar entre 0% e 30% ao mês.'),
    ).toBeInTheDocument();
    expect(screen.getByText('req-err-99')).toBeInTheDocument();
    expect(screen.getByText('Deve estar entre 0 e 30 (% a.m.).')).toBeInTheDocument();
  });

  it('prevents double-counting in Ownership simulator when switching accounting modes', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        data: {
          meta: {
            engine: 'OwnershipEngine',
            formulaVersion: 'ownership-v1.0',
            roundingPolicy: 'ROUND_HALF_UP_2DP',
            disclaimer: FINANCIAL_DISCLAIMER,
          },
          summary: {
            accountingMode: 'economic',
            periodMonths: 12,
            totalCostBrl: '12000.00',
            monthlyAverageCostBrl: '1000.00',
            costPerKmBrl: null,
            includedCategoryCount: 2,
            excludedOrZeroCategoryCount: 8,
          },
          breakdown: [
            {
              category: 'depreciation',
              label: 'Depreciação no período (custo econômico)',
              totalBrl: '8000.00',
              monthlyBrl: '666.67',
              sharePercent: '66.67',
            },
            {
              category: 'fuel',
              label: 'Combustível / energia',
              totalBrl: '4000.00',
              monthlyBrl: '333.33',
              sharePercent: '33.33',
            },
          ],
          excludedOrZeroItems: [
            {
              category: 'acquisition_outflow',
              label: 'Aquisição / parcelas de financiamento (fluxo de caixa)',
              reason: 'excluded_by_accounting_mode',
            },
          ],
          assumptions: ['Modo contábil "economic" (custo econômico).'],
          calculationMemory: {
            accountingRule: 'Custo econômico: depreciação + despesas operacionais.',
            totalFormula: 'Total = 12000.00',
            monthlyFormula: 'Média mensal = 1000.00',
          },
        },
      }),
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    render(<SimulatorsWorkbench />);

    const ownershipTab = screen.getByRole('tab', { name: 'Custo de propriedade' });
    fireEvent.mouseDown(ownershipTab);
    fireEvent.click(ownershipTab);

    const modeSelect = await screen.findByLabelText('Regime contábil');
    const acquisitionInput = screen.getByLabelText('Aquisição / parcelas no período');
    const depreciationInput = screen.getByLabelText('Depreciação total no período');

    expect(acquisitionInput).not.toBeDisabled();
    expect(depreciationInput).toBeDisabled();

    fireEvent.change(modeSelect, { target: { value: 'economic' } });
    expect(acquisitionInput).toBeDisabled();
    expect(depreciationInput).not.toBeDisabled();

    fireEvent.change(depreciationInput, { target: { value: '8000.00' } });
    fireEvent.change(screen.getByLabelText('Combustível / energia no período'), {
      target: { value: '4000.00' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Calcular cenário/i }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/v1/simulations/ownership');
    const sent = JSON.parse(String(init.body)) as Record<string, unknown>;
    expect(sent.accountingMode).toBe('economic');
    expect(sent.acquisitionOutflowTotalBrl).toBeNull();
    expect(sent.depreciationTotalBrl).toBe('8000.00');
    expect(sent.fuelTotalBrl).toBe('4000.00');

    expect(await screen.findByText('R$ 12.000,00')).toBeInTheDocument();
    expect(screen.getByText('Excluído pelo modo contábil (evita dupla contagem)')).toBeInTheDocument();
  });

  it('pre-fills editable FIPE and PBEV premises across tabs when initialVehicleId is provided and supports clearing', async () => {
    const vehicleDetailFixture: VehicleDetailResponse = {
      data: {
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
          photoUrl: null,
          photoAttribution: null,
          generationCode: 'E210',
          market: 'BR',
          engineSummary: '2.0 16V Dynamic Force',
          transmissionSummary: 'CVT 10 marchas',
        },
        specs: [],
        equipment: [],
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
            evidence: [],
          },
          {
            fuel: 'Etanol',
            cycle: 'urban',
            value: '8.2',
            unit: 'km/l',
            methodology: 'PBEV 2026',
            referenceYear: 2026,
            pbeGradeCategory: 'A',
            pbeGradeGeneral: 'B',
            electricRangeKm: null,
            evidence: [],
          },
        ],
        coverage: {
          tier: 'curated_complete',
          verifiedFields: 16,
          unknownFields: 4,
          totalTrackedFields: 20,
          completenessPercent: 80,
        },
        provenanceSummary: [],
      },
      meta: {
        requestId: 'req-veh-sim-1',
        latestReferenceMonth: '2026-12',
        stale: false,
        generatedAt: '2026-12-14T12:00:00.000Z',
      },
    };

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => vehicleDetailFixture,
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    render(<SimulatorsWorkbench initialVehicleId="veh-corolla-2025" />);

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/v1/vehicles/veh-corolla-2025');

    // Loaded vehicle banner with FIPE code, reference month, price and explicit disclosure
    expect(await screen.findByText(/Toyota Corolla/i)).toBeInTheDocument();
    expect(screen.getByText(/FIPE 002111-3/i)).toBeInTheDocument();
    expect(screen.getByText(/Ref\. 2026-12/i)).toBeInTheDocument();
    expect(screen.getByText('R$ 154.200,00')).toBeInTheDocument();
    expect(
      screen.getByText(
        'Premissas iniciais carregadas da base real do RPM. Taxas de juros, seguro, IPVA e demais parâmetros permanecem editáveis.',
      ),
    ).toBeInTheDocument();

    // Financiamento input pre-filled & editable
    const vehiclePriceInput = screen.getByLabelText('Valor do veículo') as HTMLInputElement;
    expect(vehiclePriceInput.value).toBe('154200.00');
    fireEvent.change(vehiclePriceInput, { target: { value: '150000.00' } });
    expect(vehiclePriceInput.value).toBe('150000.00');

    // Consórcio tab pre-filled with FIPE price
    const consortiumTab = screen.getByRole('tab', { name: 'Consórcio' });
    fireEvent.mouseDown(consortiumTab);
    fireEvent.click(consortiumTab);
    expect((await screen.findByLabelText('Carta de crédito') as HTMLInputElement).value).toBe(
      '154200.00',
    );

    // Custo de propriedade tab pre-filled in cashflow mode
    const ownershipTab = screen.getByRole('tab', { name: 'Custo de propriedade' });
    fireEvent.mouseDown(ownershipTab);
    fireEvent.click(ownershipTab);
    expect(
      (await screen.findByLabelText('Aquisição / parcelas no período') as HTMLInputElement).value,
    ).toBe('154200.00');

    // Combustível tab pre-filled with verified urban gasoline PBEV and switches to verified ethanol PBEV chip
    const fuelTab = screen.getByRole('tab', { name: 'Combustível' });
    fireEvent.mouseDown(fuelTab);
    fireEvent.click(fuelTab);
    const consumptionInput = (await screen.findByLabelText('Consumo declarado')) as HTMLInputElement;
    expect(consumptionInput.value).toBe('11.6');

    fireEvent.click(screen.getByRole('button', { name: /Etanol · urbano \(8,2 km\/l\)/i }));
    expect(consumptionInput.value).toBe('8.2');

    // Clearing vehicle detaches banner and returns catalog selector trigger
    fireEvent.click(screen.getByRole('button', { name: /Limpar veículo/i }));
    expect(
      screen.getByRole('button', { name: /Selecionar veículo do catálogo/i }),
    ).toBeInTheDocument();
    expect(consumptionInput.value).toBe('');
  });

  it('opens lazy catalog picker only on user click, fetches /api/v1/catalog, and loads chosen vehicle', async () => {
    const catalogFixture: CatalogListResponse = {
      data: {
        items: [
          {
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
            photoUrl: null,
            photoAttribution: null,
          },
        ],
        facets: {
          manufacturers: [],
          bodyTypes: [],
          fuels: [],
          yearRange: { min: 2025, max: 2025 },
        },
        pagination: { limit: 6, nextCursor: null, totalMatched: 1 },
        databaseState: 'ready',
      },
      meta: {
        requestId: 'req-cat-sim-1',
        latestReferenceMonth: '2026-12',
        stale: false,
        generatedAt: '2026-12-14T12:00:00.000Z',
      },
    };

    const detailFixture: VehicleDetailResponse = {
      data: {
        vehicle: {
          ...catalogFixture.data.items[0]!,
          generationCode: 'E210',
          market: 'BR',
          engineSummary: '2.0 16V',
          transmissionSummary: 'CVT',
        },
        specs: [],
        equipment: [],
        consumption: [],
        coverage: {
          tier: 'curated_complete',
          verifiedFields: 16,
          unknownFields: 4,
          totalTrackedFields: 20,
          completenessPercent: 80,
        },
        provenanceSummary: [],
      },
      meta: {
        requestId: 'req-veh-sim-2',
        latestReferenceMonth: '2026-12',
        stale: false,
        generatedAt: '2026-12-14T12:00:00.000Z',
      },
    };

    const fetchMock = vi.fn().mockImplementation(async (input: string | URL | Request) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/api/v1/catalog')) {
        return { ok: true, status: 200, json: async () => catalogFixture };
      }
      return { ok: true, status: 200, json: async () => detailFixture };
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    render(<SimulatorsWorkbench />);

    // Zero unprompted fetches on initial mount
    expect(fetchMock).not.toHaveBeenCalled();

    // Open lazy picker
    fireEvent.click(screen.getByRole('button', { name: /Selecionar veículo do catálogo/i }));

    const listbox = await screen.findByRole('listbox', {
      name: /Resultados do catálogo para pré-preenchimento/i,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('/api/v1/catalog?limit=6');

    const option = await within(listbox).findByRole('option', { name: /Toyota Corolla/i });
    fireEvent.click(option);

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });
    expect(String(fetchMock.mock.calls[1]?.[0])).toBe('/api/v1/vehicles/veh-corolla-2025');
    expect((screen.getByLabelText('Valor do veículo') as HTMLInputElement).value).toBe('154200.00');
  });

  it('clears stale FIPE and PBEV values when switching to an EV without FIPE or compatible kWh/100km, and ignores invalid dot-segment initialVehicleId', async () => {
    const noopFetch = vi.fn();
    globalThis.fetch = noopFetch as unknown as typeof fetch;

    // Dot-segment IDs must never trigger /api/v1/vehicles/..
    render(<SimulatorsWorkbench initialVehicleId=".." />);
    expect(noopFetch).not.toHaveBeenCalled();
    cleanup();

    const corollaDetail: VehicleDetailResponse = {
      data: {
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
          photoUrl: null,
          photoAttribution: null,
          generationCode: 'E210',
          market: 'BR',
          engineSummary: '2.0 16V',
          transmissionSummary: 'CVT',
        },
        specs: [],
        equipment: [],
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
            evidence: [],
          },
        ],
        coverage: {
          tier: 'curated_complete',
          verifiedFields: 16,
          unknownFields: 4,
          totalTrackedFields: 20,
          completenessPercent: 80,
        },
        provenanceSummary: [],
      },
      meta: {
        requestId: 'req-switch-1',
        latestReferenceMonth: '2026-12',
        stale: false,
        generatedAt: '2026-12-14T12:00:00.000Z',
      },
    };

    const evNoFipeDetail: VehicleDetailResponse = {
      data: {
        vehicle: {
          id: 'veh-ev-kmle-only',
          canonicalKey: 'byd:dolphin:gs:2025:electric',
          manufacturer: 'BYD',
          manufacturerSlug: 'byd',
          model: 'Dolphin',
          versionName: 'GS EV',
          modelYear: 2025,
          isZeroKm: false,
          bodyType: 'Hatch',
          fuelType: 'electric',
          fipeCode: null,
          latestFipePriceBrl: null,
          latestFipeReferenceMonth: null,
          fipeStatus: 'unknown',
          pbevUrbanKmL: '51.9',
          pbevHighwayKmL: '43.5',
          pbevEnergyMjKm: '0.42',
          pbevFuelLabel: 'Elétrico',
          coverageTier: 'fipe_pbev',
          verifiedSpecsCount: 4,
          photoUrl: null,
          photoAttribution: null,
          generationCode: 'EA1',
          market: 'BR',
          engineSummary: 'Elétrico 95 cv',
          transmissionSummary: 'Automático',
        },
        specs: [],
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
            evidence: [],
          },
        ],
        coverage: {
          tier: 'fipe_pbev',
          verifiedFields: 4,
          unknownFields: 16,
          totalTrackedFields: 20,
          completenessPercent: 20,
        },
        provenanceSummary: [],
      },
      meta: {
        requestId: 'req-switch-2',
        latestReferenceMonth: '2026-12',
        stale: false,
        generatedAt: '2026-12-14T12:00:00.000Z',
      },
    };

    const catalogSwitchFixture: CatalogListResponse = {
      data: {
        items: [evNoFipeDetail.data.vehicle],
        facets: {
          manufacturers: [],
          bodyTypes: [],
          fuels: [],
          yearRange: { min: 2025, max: 2025 },
        },
        pagination: { limit: 6, nextCursor: null, totalMatched: 1 },
        databaseState: 'ready',
      },
      meta: {
        requestId: 'req-switch-cat',
        latestReferenceMonth: '2026-12',
        stale: false,
        generatedAt: '2026-12-14T12:00:00.000Z',
      },
    };

    const fetchMock = vi.fn().mockImplementation(async (input: string | URL | Request) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/api/v1/catalog')) {
        return { ok: true, status: 200, json: async () => catalogSwitchFixture };
      }
      if (url.includes('veh-ev-kmle-only')) {
        return { ok: true, status: 200, json: async () => evNoFipeDetail };
      }
      return { ok: true, status: 200, json: async () => corollaDetail };
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    render(<SimulatorsWorkbench initialVehicleId="veh-corolla-2025" />);
    expect(await screen.findByText(/Toyota Corolla/i)).toBeInTheDocument();
    expect((screen.getByLabelText('Valor do veículo') as HTMLInputElement).value).toBe('154200.00');

    // Switch to EV with missing FIPE and km/le-only PBEV
    fireEvent.click(screen.getByRole('button', { name: /Trocar veículo/i }));
    const listbox = await screen.findByRole('listbox', {
      name: /Resultados do catálogo para pré-preenchimento/i,
    });
    fireEvent.click(await within(listbox).findByRole('option', { name: /BYD Dolphin/i }));

    expect(await screen.findByText(/BYD Dolphin/i)).toBeInTheDocument();
    expect(screen.getByText('FIPE indisponível')).toBeInTheDocument();
    // FIPE price from Corolla MUST be cleared (never leaked under BYD Dolphin)
    expect((screen.getByLabelText('Valor do veículo') as HTMLInputElement).value).toBe('');

    // Fuel consumption from Corolla (11.6 km/l) MUST be cleared when switching to EV kWh/100km
    const fuelTab = screen.getByRole('tab', { name: 'Combustível' });
    fireEvent.mouseDown(fuelTab);
    fireEvent.click(fuelTab);
    expect((await screen.findByLabelText('Consumo declarado') as HTMLInputElement).value).toBe('');
  });

  it('hydrates synchronously from SSR initialVehicleDetail with zero client fetch and pre-filled FIPE/PBEV inputs', () => {
    const fetchSpy = vi.fn();
    globalThis.fetch = fetchSpy as unknown as typeof fetch;

    const ssrDetail: VehicleDetailResponse['data'] = {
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
        photoUrl: null,
        photoAttribution: null,
        generationCode: 'E210',
        market: 'BR',
        engineSummary: '2.0 16V',
        transmissionSummary: 'CVT',
      },
      specs: [],
      equipment: [],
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
          evidence: [],
        },
      ],
      coverage: {
        tier: 'curated_complete',
        verifiedFields: 16,
        unknownFields: 4,
        totalTrackedFields: 20,
        completenessPercent: 80,
      },
      provenanceSummary: [],
    };

    render(
      <SimulatorsWorkbench
        initialVehicleId="veh-corolla-2025"
        initialVehicleDetail={ssrDetail}
      />,
    );

    expect(screen.getByText(/Toyota Corolla/i)).toBeInTheDocument();
    expect(screen.getByText('R$ 154.200,00')).toBeInTheDocument();
    expect((screen.getByLabelText('Valor do veículo') as HTMLInputElement).value).toBe('154200.00');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('saves a calculated simulation via POST /api/v1/me/simulations and lazily fetches + deletes in Simulações salvas', async () => {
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
      meta: { requestId: 'req-sim-auth', generatedAt: '2026-12-16T20:00:00.000Z' },
    };

    let savedList: SavedSimulationsListResponse['data']['items'] = [];
    let getSavedSimsCount = 0;
    let deletedSimId: string | null = null;
    const savedPosts: Array<{ body: Record<string, unknown>; headers: HeadersInit | undefined }> = [];

    const fetchMock = vi.fn().mockImplementation(async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      const method = (init?.method ?? 'GET').toUpperCase();

      if (url.includes('/api/v1/auth/me')) {
        return { ok: true, status: 200, json: async () => sessionPayload };
      }
      if (url.includes('/api/v1/me/favorites')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            data: { items: [], total: 0 },
            meta: { requestId: 'req-fav', generatedAt: '2026-12-16T20:00:00.000Z' },
          }),
        };
      }
      if (url.endsWith('/api/v1/simulations/finance') && method === 'POST') {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            data: {
              meta: {
                engine: 'FinanceEngine',
                formulaVersion: 'finance-v1.0',
                roundingPolicy: 'ROUND_HALF_UP_2DP',
                disclaimer: FINANCIAL_DISCLAIMER,
              },
              summary: {
                vehiclePriceBrl: '80000.00',
                downPaymentBrl: '20000.00',
                financedFeesBrl: '0.00',
                financedPrincipalBrl: '60000.00',
                system: 'price',
                requestedTermMonths: 48,
                effectiveInstallmentCount: 48,
                monthlyInterestRatePercent: '1.4900',
                effectiveAnnualRatePercent: '19.4209',
                isCet: false,
                firstInstallmentBrl: '1758.24',
                lastInstallmentBrl: '1758.11',
                totalInterestBrl: '24395.39',
                totalFinancedPaymentBrl: '84395.39',
                totalAcquisitionCostBrl: '104395.39',
                sumAmortizationsBrl: '60000.00',
                finalBalanceBrl: '0.00',
                lastInstallmentCentAdjustmentBrl: '-0.13',
              },
              assumptions: ['Taxa informada pelo usuário.'],
              calculationMemory: {
                principalFormula: 'PV = 60000.00',
                systemFormula: 'Price',
                effectiveAnnualRateFormula: '19.4209%',
                roundingSteps: [],
              },
              schedule: [],
            },
          }),
        };
      }
      if (url.endsWith('/api/v1/me/simulations') && method === 'POST') {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        savedPosts.push({ body, headers: init?.headers });
        savedList = [
          {
            id: 'sim-saved-1',
            simulationType: 'finance',
            formulaVersion: String(body.formulaVersion),
            title: String(body.title),
            versionId: null,
            vehicleLabel: null,
            assumptionsSnapshot: (body.assumptionsSnapshot as Record<string, unknown>) ?? {},
            resultSummarySnapshot: (body.resultSummarySnapshot as Record<string, unknown>) ?? {},
            createdAt: '2026-12-16T21:00:00.000Z',
            updatedAt: '2026-12-16T21:00:00.000Z',
          },
        ];
        return {
          ok: true,
          status: 201,
          json: async () => ({
            data: { item: savedList[0] },
            meta: { requestId: 'req-sim-save', generatedAt: '2026-12-16T21:00:00.000Z' },
          }),
        };
      }
      if (url.endsWith('/api/v1/me/simulations') && method === 'GET') {
        getSavedSimsCount += 1;
        return {
          ok: true,
          status: 200,
          json: async () => ({
            data: { items: savedList, total: savedList.length },
            meta: { requestId: 'req-sim-list', generatedAt: '2026-12-16T21:01:00.000Z' },
          }),
        };
      }
      if (url.endsWith('/api/v1/me/simulations/sim-saved-1') && method === 'DELETE') {
        deletedSimId = 'sim-saved-1';
        savedList = [];
        return {
          ok: true,
          status: 200,
          json: async () => ({
            data: { deleted: true },
            meta: { requestId: 'req-sim-del', generatedAt: '2026-12-16T21:02:00.000Z' },
          }),
        };
      }
      return { ok: false, status: 404, json: async () => ({}) };
    });

    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <ToastProvider>
          <AuthProvider>
            <SimulatorsWorkbench />
          </AuthProvider>
        </ToastProvider>
      </QueryClientProvider>,
    );

    const savedDrawerToggle = await screen.findByRole('button', { name: /Simulações salvas/i });
    expect(savedDrawerToggle).toHaveAttribute('aria-expanded', 'false');
    // Strictly lazy: zero GET /api/v1/me/simulations on mount
    expect(getSavedSimsCount).toBe(0);

    // Fill example, compute, and save simulation
    fireEvent.click(screen.getByRole('button', { name: /Preencher exemplo hipotético/i }));
    fireEvent.click(screen.getByRole('button', { name: /Calcular cenário/i }));

    const saveButton = await screen.findByRole('button', { name: /Salvar simulação/i });
    fireEvent.click(saveButton);

    await waitFor(() => {
      expect(savedPosts).toHaveLength(1);
    });
    expect(savedPosts[0]?.headers).toEqual(expect.objectContaining({ 'X-Requested-With': 'RPM' }));
    expect(savedPosts[0]?.body).toEqual(
      expect.objectContaining({
        simulationType: 'finance',
        formulaVersion: 'finance-v1.0',
        versionId: null,
      }),
    );

    // Expand Simulações salvas drawer -> lazily fetches and displays saved simulation + delete
    fireEvent.click(savedDrawerToggle);
    expect(await screen.findByText('finance-v1.0')).toBeInTheDocument();
    expect(getSavedSimsCount).toBe(1);

    fireEvent.click(screen.getByRole('button', { name: /Excluir simulação salva/i }));
    await waitFor(() => {
      expect(deletedSimId).toBe('sim-saved-1');
    });
  });
});
