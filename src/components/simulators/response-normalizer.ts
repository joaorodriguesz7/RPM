import { formatBrlDisplay, formatPercentDisplay } from '@/shared/money';
import { FINANCIAL_DISCLAIMER, type FormulaMetadata } from '@/shared/provenance';
import type {
  BreakdownItemView,
  ExcludedItemView,
  NormalizedSimulationResult,
  ScheduleRowView,
  SimulatorType,
  SummaryMetricView,
} from './types';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asString(value: unknown): string | null {
  if (typeof value === 'string' && value.trim().length > 0) return value.trim();
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return null;
}

function asNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim().length > 0) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function safeBrl(value: unknown): string {
  const str = asString(value);
  if (!str) return '—';
  try {
    return formatBrlDisplay(str);
  } catch {
    return str;
  }
}

function safePercent(value: unknown, decimals = 2): string {
  const str = asString(value);
  if (!str) return '—';
  try {
    return formatPercentDisplay(str, decimals);
  } catch {
    return `${str}%`;
  }
}

function extractMeta(raw: Record<string, unknown>, type: SimulatorType): FormulaMetadata {
  const metaRaw = isRecord(raw.meta) ? raw.meta : isRecord(raw.formula) ? raw.formula : {};
  const defaultEngines: Record<SimulatorType, string> = {
    finance: 'FinanceEngine',
    amortization: 'AmortizationEngine',
    consortium: 'ConsortiumEngine',
    fuel: 'FuelEngine',
    ownership: 'OwnershipEngine',
  };
  return {
    engine: asString(metaRaw.engine) ?? defaultEngines[type],
    formulaVersion: asString(metaRaw.formulaVersion) ?? `${type}-v1.0`,
    roundingPolicy: 'ROUND_HALF_UP_2DP',
    disclaimer: asString(metaRaw.disclaimer) ?? FINANCIAL_DISCLAIMER,
  };
}

const MEMORY_LABELS: Record<string, string> = {
  principalFormula: 'Principal financiado',
  systemFormula: 'Fórmula do sistema',
  effectiveAnnualRateFormula: 'Taxa anual efetiva',
  centAdjustmentNote: 'Ajuste de centavos',
  baseRule: 'Cronograma base',
  recalculationRule: 'Regra de recálculo',
  savingsFormula: 'Economia de juros',
  categoryValueFormula: 'Saldo contratado',
  netCreditFormula: 'Crédito líquido',
  bidImpactFormula: 'Impacto do lance',
  totalOutOfPocketFormula: 'Desembolso próprio',
  energyFormula: 'Energia / combustível consumido',
  costFormula: 'Custo total no período',
  costPerKmFormula: 'Custo por quilômetro',
  accountingRule: 'Regra contábil aplicada',
  totalFormula: 'Composição do total',
  monthlyFormula: 'Média mensal',
};

function extractMemory(raw: Record<string, unknown>): Array<{ label: string; value: string }> {
  const memRaw = raw.calculationMemory ?? raw.memory;
  if (!isRecord(memRaw)) return [];

  const lines: Array<{ label: string; value: string }> = [];
  for (const [key, val] of Object.entries(memRaw)) {
    if (Array.isArray(val)) {
      for (const step of val) {
        const str = asString(step);
        if (str) {
          lines.push({ label: 'Etapa de arredondamento', value: str });
        }
      }
    } else {
      const str = asString(val);
      if (str) {
        lines.push({ label: MEMORY_LABELS[key] ?? key, value: str });
      }
    }
  }
  return lines;
}

function extractSchedule(raw: Record<string, unknown>): ScheduleRowView[] {
  const candidate = Array.isArray(raw.schedule)
    ? raw.schedule
    : isRecord(raw.recalculated) && Array.isArray(raw.recalculated.schedule)
      ? raw.recalculated.schedule
      : [];

  const rows: ScheduleRowView[] = [];
  for (const item of candidate) {
    if (!isRecord(item)) continue;
    const month = asNumber(item.month);
    if (month === null) continue;
    rows.push({
      month,
      startingBalanceBrl: asString(item.startingBalanceBrl) ?? '0.00',
      installmentBrl: asString(item.installmentBrl) ?? '0.00',
      amortizationBrl: asString(item.amortizationBrl) ?? '0.00',
      interestBrl: asString(item.interestBrl) ?? '0.00',
      endingBalanceBrl: asString(item.endingBalanceBrl) ?? '0.00',
    });
  }
  return rows;
}

function extractBreakdown(raw: Record<string, unknown>): BreakdownItemView[] {
  if (!Array.isArray(raw.breakdown)) return [];
  const items: BreakdownItemView[] = [];
  for (const entry of raw.breakdown) {
    if (!isRecord(entry)) continue;
    items.push({
      category: asString(entry.category) ?? 'item',
      label: asString(entry.label) ?? asString(entry.category) ?? 'Item',
      totalBrl: asString(entry.totalBrl) ?? '0.00',
      monthlyBrl: asString(entry.monthlyBrl) ?? '0.00',
      sharePercent: asString(entry.sharePercent) ?? '0.00',
    });
  }
  return items;
}

const EXCLUDED_REASON_LABELS: Record<string, string> = {
  not_provided: 'Não informado',
  zero_value: 'Zerado pelo usuário',
  excluded_by_accounting_mode: 'Excluído pelo modo contábil (evita dupla contagem)',
};

function extractExcluded(raw: Record<string, unknown>): ExcludedItemView[] {
  const source = raw.excludedOrZeroItems ?? raw.excludedItems;
  if (!Array.isArray(source)) return [];
  const items: ExcludedItemView[] = [];
  for (const entry of source) {
    if (!isRecord(entry)) continue;
    const reasonKey = asString(entry.reason) ?? 'not_provided';
    items.push({
      category: asString(entry.category) ?? 'item',
      label: asString(entry.label) ?? asString(entry.category) ?? 'Item',
      reason: EXCLUDED_REASON_LABELS[reasonKey] ?? reasonKey,
    });
  }
  return items;
}

function extractAssumptions(raw: Record<string, unknown>): string[] {
  if (!Array.isArray(raw.assumptions)) return [];
  return raw.assumptions
    .map((item) => asString(item))
    .filter((item): item is string => item !== null);
}

export function normalizeSimulationResponse(
  type: SimulatorType,
  rawEnvelope: unknown,
): NormalizedSimulationResult {
  const top = isRecord(rawEnvelope) ? rawEnvelope : {};
  const payload = isRecord(top.data)
    ? top.data
    : isRecord(top.result)
      ? top.result
      : top;

  const summary = isRecord(payload.summary) ? payload.summary : {};
  const meta = extractMeta(payload, type);
  const assumptions = extractAssumptions(payload);
  const memoryLines = extractMemory(payload);
  const schedule = extractSchedule(payload);
  const breakdown = extractBreakdown(payload);
  const excludedItems = extractExcluded(payload);

  if (type === 'finance') {
    const systemLabel = summary.system === 'sac' ? 'SAC' : 'Tabela Price';
    const firstInst = safeBrl(summary.firstInstallmentBrl);
    const lastInst = safeBrl(summary.lastInstallmentBrl);
    const count = asNumber(summary.effectiveInstallmentCount) ?? asNumber(summary.requestedTermMonths) ?? 0;

    const metrics: SummaryMetricView[] = [
      { key: 'principal', label: 'Principal financiado', value: safeBrl(summary.financedPrincipalBrl) },
      { key: 'lastInstallment', label: 'Última parcela', value: lastInst },
      { key: 'totalInterest', label: 'Total de juros', value: safeBrl(summary.totalInterestBrl), highlight: true },
      { key: 'totalFinanced', label: 'Total das parcelas', value: safeBrl(summary.totalFinancedPaymentBrl) },
      { key: 'totalAcquisition', label: 'Custo total (com entrada)', value: safeBrl(summary.totalAcquisitionCostBrl) },
      {
        key: 'effectiveAnnual',
        label: 'Taxa anual efetiva (não CET)',
        value: `${safePercent(summary.effectiveAnnualRatePercent, 2)} a.a.`,
      },
    ];

    return {
      simulatorType: type,
      meta,
      headlineLabel: `1ª parcela estimada · ${systemLabel}`,
      headlineValue: firstInst,
      headlineSubtitle:
        count > 0
          ? `${count} parcelas · saldo final ${safeBrl(summary.finalBalanceBrl)}`
          : 'Entrada integral — sem saldo financiado',
      metrics,
      assumptions,
      memoryLines,
      schedule,
      breakdown,
      excludedItems,
    };
  }

  if (type === 'amortization') {
    const interestSaved = safeBrl(summary.interestSavedBrl);
    const monthsReduced = asNumber(summary.monthsReduced) ?? 0;
    const modeLabel =
      summary.mode === 'reduce_installment' ? 'Redução de parcela' : 'Redução de prazo';

    const metrics: SummaryMetricView[] = [
      { key: 'postExtra', label: 'Saldo após aporte', value: safeBrl(summary.postExtraBalanceBrl) },
      { key: 'monthsReduced', label: 'Meses reduzidos', value: `${monthsReduced} meses` },
      {
        key: 'installmentReduction',
        label: 'Redução na 1ª parcela',
        value: safeBrl(summary.firstInstallmentReductionBrl),
      },
      {
        key: 'baselineOutflow',
        label: 'Desembolso sem aporte',
        value: safeBrl(summary.totalOutflowBaselineBrl),
      },
      {
        key: 'recalcOutflow',
        label: 'Desembolso com aporte',
        value: safeBrl(summary.totalOutflowRecalculatedWithExtraBrl),
      },
      {
        key: 'effectiveDate',
        label: 'Data efetiva',
        value: asString(summary.effectiveDate) ?? '—',
      },
    ];

    return {
      simulatorType: type,
      meta,
      headlineLabel: `Economia estimada em juros · ${modeLabel}`,
      headlineValue: interestSaved,
      headlineSubtitle:
        summary.isFullPayoff === true
          ? 'Quitação antecipada integral do saldo devedor'
          : `${monthsReduced} meses eliminados do cronograma`,
      metrics,
      assumptions,
      memoryLines,
      schedule,
      breakdown,
      excludedItems,
    };
  }

  if (type === 'consortium') {
    const postBidInst = safeBrl(summary.postBidInstallmentBrl);
    const postBidTerm = asNumber(summary.postBidTermMonths) ?? asNumber(summary.termMonths) ?? 0;
    const monthsReduced = asNumber(summary.monthsReduced) ?? 0;

    const metrics: SummaryMetricView[] = [
      { key: 'netCredit', label: 'Crédito líquido recebido', value: safeBrl(summary.netCreditReceivedBrl) },
      { key: 'baseInst', label: 'Parcela base (sem lance)', value: safeBrl(summary.baseInstallmentBrl) },
      { key: 'adminFee', label: 'Taxa de administração', value: safeBrl(summary.adminFeeTotalBrl) },
      { key: 'reserveFund', label: 'Fundo de reserva', value: safeBrl(summary.reserveFundTotalBrl) },
      { key: 'totalOutOfPocket', label: 'Desembolso próprio total', value: safeBrl(summary.totalOutOfPocketBrl), highlight: true },
      {
        key: 'effectiveCost',
        label: 'Custo sobre crédito líquido',
        value: `${safeBrl(summary.effectiveCostOverNetCreditBrl)} (${safePercent(summary.effectiveCostOverNetCreditPercent, 2)})`,
      },
    ];

    return {
      simulatorType: type,
      meta,
      headlineLabel: 'Parcela estimada após lance',
      headlineValue: postBidInst,
      headlineSubtitle:
        postBidTerm > 0
          ? `${postBidTerm} parcelas restantes${monthsReduced > 0 ? ` (−${monthsReduced} meses)` : ''} · contemplação não garantida`
          : 'Saldo quitado integralmente com o lance informado',
      metrics,
      assumptions,
      memoryLines,
      schedule,
      breakdown,
      excludedItems,
    };
  }

  if (type === 'fuel') {
    const totalCost = safeBrl(summary.totalCostBrl);
    const energyConsumed = asString(summary.energyConsumed) ?? '—';
    const energyUnit = asString(summary.energyUnit) ?? '';
    const periodLabel = asString(summary.periodLabel) ?? 'Período informado';

    const metrics: SummaryMetricView[] = [
      { key: 'costPerKm', label: 'Custo por km', value: `${safeBrl(summary.costPerKmBrl)}/km`, highlight: true },
      { key: 'energyConsumed', label: 'Volume / energia necessária', value: `${energyConsumed} ${energyUnit}`.trim() },
      { key: 'distance', label: 'Distância considerada', value: `${asString(summary.distanceKm) ?? '—'} km` },
      {
        key: 'consumption',
        label: 'Consumo declarado',
        value: `${asString(summary.consumptionValue) ?? '—'} ${asString(summary.consumptionUnit) ?? ''}`.trim(),
      },
    ];

    return {
      simulatorType: type,
      meta,
      headlineLabel: `Gasto estimado · ${periodLabel}`,
      headlineValue: totalCost,
      headlineSubtitle: `${energyConsumed} ${energyUnit} · ${safeBrl(summary.costPerKmBrl)} por km rodado`,
      metrics,
      assumptions,
      memoryLines,
      schedule,
      breakdown,
      excludedItems,
    };
  }

  // ownership
  const modeLabel =
    summary.accountingMode === 'economic' ? 'Custo econômico' : 'Fluxo de caixa';
  const periodMonths = asNumber(summary.periodMonths) ?? 12;

  const costPerKm = asString(summary.costPerKmBrl);

  const metrics: SummaryMetricView[] = [
    {
      key: 'monthlyAvg',
      label: 'Custo médio mensal',
      value: safeBrl(summary.monthlyAverageCostBrl),
      highlight: true,
    },
    ...(costPerKm
      ? [{ key: 'costPerKm', label: 'Custo por km', value: `${safeBrl(costPerKm)}/km` }]
      : []),
    { key: 'period', label: 'Horizonte analisado', value: `${periodMonths} meses` },
    { key: 'mode', label: 'Regime contábil', value: modeLabel },
    {
      key: 'categories',
      label: 'Categorias incluídas',
      value: `${asNumber(summary.includedCategoryCount) ?? breakdown.length} ativas`,
    },
  ];

  return {
    simulatorType: type,
    meta,
    headlineLabel: `Custo total de propriedade · ${modeLabel}`,
    headlineValue: safeBrl(summary.totalCostBrl),
    headlineSubtitle: `Média de ${safeBrl(summary.monthlyAverageCostBrl)}/mês em ${periodMonths} meses`,
    metrics,
    assumptions,
    memoryLines,
    schedule,
    breakdown,
    excludedItems,
  };
}
