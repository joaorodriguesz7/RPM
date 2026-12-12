// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { FINANCIAL_DISCLAIMER } from '@/shared/provenance';
import { SimulatorsWorkbench } from '@/components/simulators/simulators-workbench';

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
});
