import Decimal from 'decimal.js';
import { DomainError } from '@/shared/errors';
import {
  HUNDRED,
  MoneyDecimal,
  ZERO,
  roundBrl,
  roundDecimal,
  toDecimal,
  type DecimalInput,
} from '@/shared/money';
import { FINANCIAL_DISCLAIMER, type FormulaMetadata } from '@/shared/provenance';

export const OWNERSHIP_FORMULA_VERSION = 'ownership-v1.0' as const;

export const OWNERSHIP_LIMITS = {
  minPeriodMonths: 1,
  maxPeriodMonths: 240,
  maxCategoryAmountBrl: new MoneyDecimal('100000000.00'),
  maxDistanceKm: new MoneyDecimal('5000000'),
} as const;

export type OwnershipAccountingMode = 'cashflow' | 'economic';

export interface OwnershipInput {
  periodMonths: number;
  accountingMode: OwnershipAccountingMode;
  /** Cashflow mode only: down payment + purchase cash + financing installments paid in the period. */
  acquisitionOutflowTotalBrl?: DecimalInput | null;
  /** Economic mode only: estimated or observed loss of vehicle market value in the period. */
  depreciationTotalBrl?: DecimalInput | null;
  /** Economic mode only: financing interest paid in the period (excludes principal). */
  financingInterestTotalBrl?: DecimalInput | null;
  /** Economic mode only: optional capital opportunity cost in the period. */
  opportunityCostTotalBrl?: DecimalInput | null;
  /** Recurring operating costs for the declared period (never defaulted automatically). */
  fuelTotalBrl?: DecimalInput | null;
  maintenanceTotalBrl?: DecimalInput | null;
  insuranceTotalBrl?: DecimalInput | null;
  taxesAndIpvaTotalBrl?: DecimalInput | null;
  parkingAndTollsTotalBrl?: DecimalInput | null;
  otherOperatingTotalBrl?: DecimalInput | null;
  totalDistanceKm?: DecimalInput | null;
}

export interface OwnershipBreakdownItem {
  category: string;
  label: string;
  totalBrl: string;
  monthlyBrl: string;
  sharePercent: string;
}

export interface OwnershipExcludedItem {
  category: string;
  label: string;
  reason: 'not_provided' | 'zero_value' | 'excluded_by_accounting_mode';
}

export interface OwnershipResult {
  meta: FormulaMetadata;
  summary: {
    accountingMode: OwnershipAccountingMode;
    periodMonths: number;
    totalCostBrl: string;
    monthlyAverageCostBrl: string;
    costPerKmBrl: string | null;
    includedCategoryCount: number;
    excludedOrZeroCategoryCount: number;
  };
  breakdown: OwnershipBreakdownItem[];
  excludedOrZeroItems: OwnershipExcludedItem[];
  assumptions: string[];
  calculationMemory: {
    accountingRule: string;
    totalFormula: string;
    monthlyFormula: string;
  };
}

function parseOptionalNonNegative(
  value: DecimalInput | null | undefined,
  field: string,
): Decimal | null {
  if (value === null || value === undefined) return null;
  let parsed: Decimal;
  try {
    parsed = toDecimal(value);
  } catch {
    throw new DomainError('VALIDATION_ERROR', `Valor numérico inválido no campo "${field}".`, 400, [
      { field, message: 'Deve ser um número decimal finito válido.' },
    ]);
  }
  if (parsed.lt(ZERO) || parsed.gt(OWNERSHIP_LIMITS.maxCategoryAmountBrl)) {
    throw new DomainError(
      'DOMAIN_RULE_VIOLATION',
      `O campo "${field}" não pode ser negativo nem exceder o limite permitido.`,
      422,
      [{ field, message: 'Deve estar entre 0.00 e 100000000.00.' }],
    );
  }
  return parsed.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
}

interface CategorySpec {
  category: string;
  label: string;
  value: Decimal | null;
  allowedInMode: boolean;
}

export function calculateOwnershipCost(input: OwnershipInput): OwnershipResult {
  if (input.accountingMode !== 'cashflow' && input.accountingMode !== 'economic') {
    throw new DomainError(
      'VALIDATION_ERROR',
      'Modo contábil obrigatório: informe "cashflow" ou "economic".',
      400,
      [{ field: 'accountingMode', message: 'Deve ser "cashflow" ou "economic".' }],
    );
  }

  if (
    !Number.isInteger(input.periodMonths) ||
    input.periodMonths < OWNERSHIP_LIMITS.minPeriodMonths ||
    input.periodMonths > OWNERSHIP_LIMITS.maxPeriodMonths
  ) {
    throw new DomainError(
      'DOMAIN_RULE_VIOLATION',
      'O período deve ser um inteiro entre 1 e 240 meses.',
      422,
      [{ field: 'periodMonths', message: 'Deve estar entre 1 e 240 meses.' }],
    );
  }

  const acquisitionOutflow = parseOptionalNonNegative(
    input.acquisitionOutflowTotalBrl,
    'acquisitionOutflowTotalBrl',
  );
  const depreciation = parseOptionalNonNegative(input.depreciationTotalBrl, 'depreciationTotalBrl');
  const financingInterest = parseOptionalNonNegative(
    input.financingInterestTotalBrl,
    'financingInterestTotalBrl',
  );
  const opportunityCost = parseOptionalNonNegative(
    input.opportunityCostTotalBrl,
    'opportunityCostTotalBrl',
  );

  // Enforce strict mutual exclusion between full acquisition outflow and economic depreciation
  if (input.accountingMode === 'cashflow') {
    if (depreciation !== null && depreciation.gt(ZERO)) {
      throw new DomainError(
        'DOMAIN_RULE_VIOLATION',
        'No modo "cashflow", não é permitido somar depreciação ao desembolso de aquisição/financiamento para evitar dupla contagem.',
        422,
        [
          {
            field: 'depreciationTotalBrl',
            message: 'Remova depreciationTotalBrl ou altere accountingMode para "economic".',
          },
        ],
      );
    }
    if (
      (financingInterest !== null && financingInterest.gt(ZERO)) ||
      (opportunityCost !== null && opportunityCost.gt(ZERO))
    ) {
      throw new DomainError(
        'DOMAIN_RULE_VIOLATION',
        'No modo "cashflow", juros isolados ou custo de oportunidade econômico não devem ser somados separadamente das parcelas pagas.',
        422,
        [
          {
            field: 'accountingMode',
            message: 'Use "economic" para analisar depreciação, juros isolados e custo de oportunidade.',
          },
        ],
      );
    }
  } else {
    if (acquisitionOutflow !== null && acquisitionOutflow.gt(ZERO)) {
      throw new DomainError(
        'DOMAIN_RULE_VIOLATION',
        'No modo "economic", não é permitido somar o desembolso integral de compra/financiamento com depreciação para evitar dupla contagem.',
        422,
        [
          {
            field: 'acquisitionOutflowTotalBrl',
            message: 'Remova acquisitionOutflowTotalBrl ou altere accountingMode para "cashflow".',
          },
        ],
      );
    }
  }

  const fuel = parseOptionalNonNegative(input.fuelTotalBrl, 'fuelTotalBrl');
  const maintenance = parseOptionalNonNegative(input.maintenanceTotalBrl, 'maintenanceTotalBrl');
  const insurance = parseOptionalNonNegative(input.insuranceTotalBrl, 'insuranceTotalBrl');
  const taxes = parseOptionalNonNegative(input.taxesAndIpvaTotalBrl, 'taxesAndIpvaTotalBrl');
  const parking = parseOptionalNonNegative(input.parkingAndTollsTotalBrl, 'parkingAndTollsTotalBrl');
  const other = parseOptionalNonNegative(input.otherOperatingTotalBrl, 'otherOperatingTotalBrl');

  let totalDistance: Decimal | null = null;
  if (input.totalDistanceKm !== null && input.totalDistanceKm !== undefined) {
    try {
      totalDistance = toDecimal(input.totalDistanceKm);
    } catch {
      throw new DomainError('VALIDATION_ERROR', 'Distância total inválida.', 400, [
        { field: 'totalDistanceKm', message: 'Deve ser um número decimal finito válido.' },
      ]);
    }
    if (totalDistance.lte(ZERO) || totalDistance.gt(OWNERSHIP_LIMITS.maxDistanceKm)) {
      throw new DomainError(
        'DOMAIN_RULE_VIOLATION',
        'A distância total informada deve ser estritamente positiva.',
        422,
        [{ field: 'totalDistanceKm', message: 'Deve ser > 0 e <= 5000000 km.' }],
      );
    }
  }

  const categories: CategorySpec[] = [
    {
      category: 'acquisition_outflow',
      label: 'Aquisição / parcelas de financiamento (fluxo de caixa)',
      value: acquisitionOutflow,
      allowedInMode: input.accountingMode === 'cashflow',
    },
    {
      category: 'depreciation',
      label: 'Depreciação no período (custo econômico)',
      value: depreciation,
      allowedInMode: input.accountingMode === 'economic',
    },
    {
      category: 'financing_interest',
      label: 'Juros de financiamento (custo econômico)',
      value: financingInterest,
      allowedInMode: input.accountingMode === 'economic',
    },
    {
      category: 'opportunity_cost',
      label: 'Custo de oportunidade de capital (custo econômico)',
      value: opportunityCost,
      allowedInMode: input.accountingMode === 'economic',
    },
    { category: 'fuel', label: 'Combustível / energia', value: fuel, allowedInMode: true },
    { category: 'maintenance', label: 'Manutenção e revisões', value: maintenance, allowedInMode: true },
    { category: 'insurance', label: 'Seguro', value: insurance, allowedInMode: true },
    { category: 'taxes_ipva', label: 'IPVA, licenciamento e impostos', value: taxes, allowedInMode: true },
    { category: 'parking_tolls', label: 'Estacionamento e pedágios', value: parking, allowedInMode: true },
    { category: 'other_operating', label: 'Outros custos operacionais', value: other, allowedInMode: true },
  ];

  let totalCost = ZERO;
  const includedRaw: Array<{ category: string; label: string; amount: Decimal }> = [];
  const excludedOrZeroItems: OwnershipExcludedItem[] = [];

  for (const item of categories) {
    if (!item.allowedInMode) {
      excludedOrZeroItems.push({
        category: item.category,
        label: item.label,
        reason: 'excluded_by_accounting_mode',
      });
      continue;
    }

    if (item.value === null) {
      excludedOrZeroItems.push({
        category: item.category,
        label: item.label,
        reason: 'not_provided',
      });
      continue;
    }

    if (item.value.isZero()) {
      excludedOrZeroItems.push({
        category: item.category,
        label: item.label,
        reason: 'zero_value',
      });
      continue;
    }

    totalCost = totalCost.plus(item.value);
    includedRaw.push({ category: item.category, label: item.label, amount: item.value });
  }

  const monthlyAverage = totalCost.div(input.periodMonths);
  const costPerKm = totalDistance ? roundBrl(totalCost.div(totalDistance)) : null;

  const breakdown: OwnershipBreakdownItem[] = includedRaw.map((entry) => ({
    category: entry.category,
    label: entry.label,
    totalBrl: roundBrl(entry.amount),
    monthlyBrl: roundBrl(entry.amount.div(input.periodMonths)),
    sharePercent: totalCost.gt(ZERO)
      ? roundDecimal(entry.amount.div(totalCost).mul(HUNDRED), 2)
      : '0.00',
  }));

  const assumptions = [
    input.accountingMode === 'cashflow'
      ? 'Modo contábil "cashflow" (fluxo de caixa): soma desembolsos efetivos de aquisição/parcelas e custos operacionais informados; depreciação e juros isolados são explicitamente excluídos para evitar dupla contagem.'
      : 'Modo contábil "economic" (custo econômico): soma perda de valor (depreciação), juros isolados, custo de oportunidade e custos operacionais; o valor integral de compra/principal não é somado para evitar dupla contagem.',
    'Nenhum valor universal ou presumido foi preenchido para seguro, IPVA ou manutenção; itens não informados ou zerados constam explicitamente na lista de exclusões.',
  ];

  return {
    meta: {
      engine: 'OwnershipEngine',
      formulaVersion: OWNERSHIP_FORMULA_VERSION,
      roundingPolicy: 'ROUND_HALF_UP_2DP',
      disclaimer: FINANCIAL_DISCLAIMER,
    },
    summary: {
      accountingMode: input.accountingMode,
      periodMonths: input.periodMonths,
      totalCostBrl: roundBrl(totalCost),
      monthlyAverageCostBrl: roundBrl(monthlyAverage),
      costPerKmBrl: costPerKm,
      includedCategoryCount: breakdown.length,
      excludedOrZeroCategoryCount: excludedOrZeroItems.length,
    },
    breakdown,
    excludedOrZeroItems,
    assumptions,
    calculationMemory: {
      accountingRule:
        input.accountingMode === 'cashflow'
          ? 'Fluxo de caixa: aquisição/parcelas + despesas operacionais informadas (exclui depreciação).'
          : 'Custo econômico: depreciação + juros + oportunidade + despesas operacionais (exclui compra/principal integral).',
      totalFormula:
        breakdown.length > 0
          ? `Total = ${breakdown.map((b) => `${b.category}(${b.totalBrl})`).join(' + ')} = ${roundBrl(totalCost)}`
          : 'Total = 0.00 (nenhuma categoria com valor positivo informada)',
      monthlyFormula: `Média mensal = ${roundBrl(totalCost)} / ${input.periodMonths} meses = ${roundBrl(monthlyAverage)}`,
    },
  };
}
