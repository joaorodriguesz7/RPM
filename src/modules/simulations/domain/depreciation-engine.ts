import Decimal from 'decimal.js';
import { DomainError } from '@/shared/errors';
import {
  HUNDRED,
  MoneyDecimal,
  ONE,
  ZERO,
  roundBrl,
  roundDecimal,
  toDecimal,
  type DecimalInput,
} from '@/shared/money';
import { FINANCIAL_DISCLAIMER, type FormulaMetadata } from '@/shared/provenance';
import { computePercentageVariation } from '@/shared/units';

export const DEPRECIATION_FORMULA_VERSION = 'depreciation-v1.0' as const;

const REFERENCE_MONTH_REGEX = /^(\d{4})-(0[1-9]|1[0-2])$/;

export interface DepreciationSeriesPointInput {
  referenceMonth: string;
  priceBrl: DecimalInput | null;
}

export interface DepreciationScenarioInput {
  monthlyRatePercent: DecimalInput;
  horizonMonths: number;
}

export interface DepreciationInput {
  currency: 'BRL';
  identityLabel?: string;
  series: DepreciationSeriesPointInput[];
  hypotheticalScenario?: DepreciationScenarioInput;
}

export interface DepreciationPointResult {
  referenceMonth: string;
  priceBrl: string | null;
  status: 'observed' | 'gap';
  momVariationPercent: string | null;
  momDeltaBrl: string | null;
  cumulativeVariationPercent: string | null;
}

export interface DepreciationExtremePoint {
  referenceMonth: string;
  priceBrl: string;
}

export interface DepreciationObservedSummary {
  available: boolean;
  unavailableReason: 'EMPTY_SERIES' | 'NO_VALID_QUOTES' | 'SINGLE_OBSERVED_POINT' | null;
  currency: 'BRL';
  identityLabel: string | null;
  totalRecords: number;
  observedPointCount: number;
  gapPointCount: number;
  missingCalendarMonths: string[];
  firstObserved: DepreciationExtremePoint | null;
  lastObserved: DepreciationExtremePoint | null;
  minObserved: DepreciationExtremePoint | null;
  maxObserved: DepreciationExtremePoint | null;
  elapsedCalendarMonths: number | null;
  cumulativeVariationPercent: string | null;
  cumulativeDeltaBrl: string | null;
  averageMonthlySimpleVariationPercent: string | null;
  compoundMonthlyVariationPercent: string | null;
}

export interface DepreciationScenarioProjection {
  kind: 'hypothetical_scenario_not_observed';
  available: boolean;
  baseReferenceMonth: string | null;
  basePriceBrl: string | null;
  monthlyRatePercent: string;
  horizonMonths: number;
  points: Array<{
    monthOffset: number;
    referenceMonth: string;
    projectedPriceBrl: string;
  }>;
  disclaimer: string;
}

export interface DepreciationResult {
  meta: FormulaMetadata;
  observed: DepreciationObservedSummary;
  points: DepreciationPointResult[];
  hypotheticalScenario: DepreciationScenarioProjection | null;
  assumptions: string[];
  calculationMemory: {
    variationFormula: string;
    compoundRateFormula: string;
    gapHandlingPolicy: string;
  };
}

function parseMonthIndex(referenceMonth: string, index: number): number {
  const match = REFERENCE_MONTH_REGEX.exec(referenceMonth);
  if (!match) {
    throw new DomainError(
      'VALIDATION_ERROR',
      `Mês de referência inválido no índice ${index}: "${referenceMonth}". Use YYYY-MM.`,
      400,
      [{ field: `series[${index}].referenceMonth`, message: 'Formato esperado: YYYY-MM.' }],
    );
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  return year * 12 + (month - 1);
}

function formatMonthIndex(monthIndex: number): string {
  const year = Math.floor(monthIndex / 12);
  const month = (monthIndex % 12) + 1;
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}`;
}

export function calculateDepreciation(input: DepreciationInput): DepreciationResult {
  if (input.currency !== 'BRL') {
    throw new DomainError(
      'DOMAIN_RULE_VIOLATION',
      'A série histórica deve estar expressa exclusivamente na moeda BRL.',
      422,
      [{ field: 'currency', message: 'Apenas "BRL" é suportado.' }],
    );
  }

  if (input.series.length > 600) {
    throw new DomainError(
      'DOMAIN_RULE_VIOLATION',
      'A série excede o limite máximo de 600 meses por cálculo.',
      422,
      [{ field: 'series', message: 'Máximo de 600 registros permitidos.' }],
    );
  }

  const normalized: Array<{
    referenceMonth: string;
    monthIndex: number;
    price: Decimal | null;
  }> = [];

  for (let i = 0; i < input.series.length; i++) {
    const entry = input.series[i];
    if (!entry) continue;
    const monthIndex = parseMonthIndex(entry.referenceMonth, i);
    const prev = normalized[i - 1];
    if (prev && monthIndex <= prev.monthIndex) {
      throw new DomainError(
        'DOMAIN_RULE_VIOLATION',
        'A série histórica deve estar em ordem cronológica estritamente crescente sem meses duplicados.',
        422,
        [
          {
            field: `series[${i}].referenceMonth`,
            message: `Mês "${entry.referenceMonth}" deve ser posterior a "${prev.referenceMonth}".`,
          },
        ],
      );
    }

    let price: Decimal | null = null;
    if (entry.priceBrl !== null) {
      try {
        price = toDecimal(entry.priceBrl).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
      } catch {
        throw new DomainError(
          'VALIDATION_ERROR',
          `Preço inválido no índice ${i}.`,
          400,
          [{ field: `series[${i}].priceBrl`, message: 'Deve ser um decimal válido ou null.' }],
        );
      }
      if (price.lte(ZERO)) {
        throw new DomainError(
          'DOMAIN_RULE_VIOLATION',
          'Cotações observadas devem ser estritamente positivas; períodos sem cotação devem usar null (nunca zero).',
          422,
          [{ field: `series[${i}].priceBrl`, message: 'Use valor > 0 ou null para lacunas.' }],
        );
      }
    }

    normalized.push({ referenceMonth: entry.referenceMonth, monthIndex, price });
  }

  // Detect omitted calendar months between consecutive provided records
  const missingCalendarMonths: string[] = [];
  for (let i = 1; i < normalized.length; i++) {
    const prev = normalized[i - 1];
    const curr = normalized[i];
    if (!prev || !curr) continue;
    for (let m = prev.monthIndex + 1; m < curr.monthIndex; m++) {
      missingCalendarMonths.push(formatMonthIndex(m));
    }
  }

  const points: DepreciationPointResult[] = [];
  let firstObserved: { referenceMonth: string; monthIndex: number; price: Decimal } | null = null;
  let lastObserved: { referenceMonth: string; monthIndex: number; price: Decimal } | null = null;
  let minObserved: { referenceMonth: string; price: Decimal } | null = null;
  let maxObserved: { referenceMonth: string; price: Decimal } | null = null;
  let observedPointCount = 0;
  let gapPointCount = 0;
  const momVariations: Decimal[] = [];

  for (let i = 0; i < normalized.length; i++) {
    const curr = normalized[i];
    if (!curr) continue;

    if (curr.price === null) {
      gapPointCount++;
      points.push({
        referenceMonth: curr.referenceMonth,
        priceBrl: null,
        status: 'gap',
        momVariationPercent: null,
        momDeltaBrl: null,
        cumulativeVariationPercent: null,
      });
      continue;
    }

    observedPointCount++;
    if (!firstObserved) {
      firstObserved = {
        referenceMonth: curr.referenceMonth,
        monthIndex: curr.monthIndex,
        price: curr.price,
      };
    }
    lastObserved = {
      referenceMonth: curr.referenceMonth,
      monthIndex: curr.monthIndex,
      price: curr.price,
    };

    if (!minObserved || curr.price.lt(minObserved.price)) {
      minObserved = { referenceMonth: curr.referenceMonth, price: curr.price };
    }
    if (!maxObserved || curr.price.gt(maxObserved.price)) {
      maxObserved = { referenceMonth: curr.referenceMonth, price: curr.price };
    }

    // Month-over-month variation is computed ONLY when the immediately preceding calendar month has a valid quote
    const prevRecord = normalized[i - 1];
    let momVariationPercent: string | null = null;
    let momDeltaBrl: string | null = null;

    if (
      prevRecord &&
      prevRecord.price !== null &&
      curr.monthIndex - prevRecord.monthIndex === 1
    ) {
      const momPctDecimal = curr.price.div(prevRecord.price).minus(ONE).mul(HUNDRED);
      momVariations.push(momPctDecimal);
      momVariationPercent = roundDecimal(momPctDecimal, 2);
      momDeltaBrl = roundBrl(curr.price.minus(prevRecord.price));
    }

    const cumulativeVariationPercent =
      firstObserved && firstObserved.price.gt(ZERO)
        ? computePercentageVariation(firstObserved.price, curr.price)
        : null;

    points.push({
      referenceMonth: curr.referenceMonth,
      priceBrl: roundBrl(curr.price),
      status: 'observed',
      momVariationPercent,
      momDeltaBrl,
      cumulativeVariationPercent,
    });
  }

  let unavailableReason: DepreciationObservedSummary['unavailableReason'] = null;
  if (normalized.length === 0) {
    unavailableReason = 'EMPTY_SERIES';
  } else if (observedPointCount === 0) {
    unavailableReason = 'NO_VALID_QUOTES';
  } else if (observedPointCount === 1) {
    unavailableReason = 'SINGLE_OBSERVED_POINT';
  }

  const available = unavailableReason === null;
  const elapsedCalendarMonths =
    available && firstObserved && lastObserved
      ? lastObserved.monthIndex - firstObserved.monthIndex
      : null;

  const cumulativeVariationPercent =
    available && firstObserved && lastObserved
      ? computePercentageVariation(firstObserved.price, lastObserved.price)
      : null;
  const cumulativeDeltaBrl =
    available && firstObserved && lastObserved
      ? roundBrl(lastObserved.price.minus(firstObserved.price))
      : null;

  const averageMonthlySimpleVariationPercent =
    momVariations.length > 0
      ? roundDecimal(
          momVariations.reduce((acc, v) => acc.plus(v), ZERO).div(momVariations.length),
          4,
        )
      : null;

  let compoundMonthlyVariationPercent: string | null = null;
  if (
    available &&
    firstObserved &&
    lastObserved &&
    elapsedCalendarMonths !== null &&
    elapsedCalendarMonths > 0
  ) {
    const ratio = lastObserved.price.div(firstObserved.price);
    const exponent = ONE.div(elapsedCalendarMonths);
    const compoundRate = ratio.pow(exponent).minus(ONE).mul(HUNDRED);
    compoundMonthlyVariationPercent = roundDecimal(compoundRate, 4);
  }

  let hypotheticalScenario: DepreciationScenarioProjection | null = null;
  if (input.hypotheticalScenario) {
    let scenarioRate: Decimal;
    try {
      scenarioRate = toDecimal(input.hypotheticalScenario.monthlyRatePercent);
    } catch {
      throw new DomainError('VALIDATION_ERROR', 'Taxa mensal do cenário hipotético inválida.', 400, [
        { field: 'hypotheticalScenario.monthlyRatePercent', message: 'Decimal inválido.' },
      ]);
    }
    if (scenarioRate.lt(new MoneyDecimal('-20')) || scenarioRate.gt(new MoneyDecimal('20'))) {
      throw new DomainError(
        'DOMAIN_RULE_VIOLATION',
        'A taxa mensal do cenário hipotético deve estar entre -20% e +20% ao mês.',
        422,
        [
          {
            field: 'hypotheticalScenario.monthlyRatePercent',
            message: 'Deve estar entre -20 e 20 (% a.m.).',
          },
        ],
      );
    }
    if (
      !Number.isInteger(input.hypotheticalScenario.horizonMonths) ||
      input.hypotheticalScenario.horizonMonths < 1 ||
      input.hypotheticalScenario.horizonMonths > 60
    ) {
      throw new DomainError(
        'DOMAIN_RULE_VIOLATION',
        'O horizonte do cenário hipotético deve ser entre 1 e 60 meses.',
        422,
        [
          {
            field: 'hypotheticalScenario.horizonMonths',
            message: 'Deve ser inteiro entre 1 e 60.',
          },
        ],
      );
    }

    if (!lastObserved) {
      hypotheticalScenario = {
        kind: 'hypothetical_scenario_not_observed',
        available: false,
        baseReferenceMonth: null,
        basePriceBrl: null,
        monthlyRatePercent: roundDecimal(scenarioRate, 4),
        horizonMonths: input.hypotheticalScenario.horizonMonths,
        points: [],
        disclaimer:
          'Cenário hipotético indisponível porque não há cotação observada válida como base.',
      };
    } else {
      const rateFactor = ONE.plus(scenarioRate.div(HUNDRED));
      const projectedPoints: DepreciationScenarioProjection['points'] = [];
      let currentVal = lastObserved.price;
      for (let offset = 1; offset <= input.hypotheticalScenario.horizonMonths; offset++) {
        currentVal = currentVal.mul(rateFactor).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
        projectedPoints.push({
          monthOffset: offset,
          referenceMonth: formatMonthIndex(lastObserved.monthIndex + offset),
          projectedPriceBrl: roundBrl(currentVal),
        });
      }
      hypotheticalScenario = {
        kind: 'hypothetical_scenario_not_observed',
        available: true,
        baseReferenceMonth: lastObserved.referenceMonth,
        basePriceBrl: roundBrl(lastObserved.price),
        monthlyRatePercent: roundDecimal(scenarioRate, 4),
        horizonMonths: input.hypotheticalScenario.horizonMonths,
        points: projectedPoints,
        disclaimer:
          'Cenário hipotético estritamente separado dos dados observados. Variações passadas ou premissas informadas não constituem previsão de mercado.',
      };
    }
  }

  return {
    meta: {
      engine: 'DepreciationEngine',
      formulaVersion: DEPRECIATION_FORMULA_VERSION,
      roundingPolicy: 'ROUND_HALF_UP_2DP',
      disclaimer: FINANCIAL_DISCLAIMER,
    },
    observed: {
      available,
      unavailableReason,
      currency: 'BRL',
      identityLabel: input.identityLabel?.trim() || null,
      totalRecords: normalized.length,
      observedPointCount,
      gapPointCount,
      missingCalendarMonths,
      firstObserved: firstObserved
        ? {
            referenceMonth: firstObserved.referenceMonth,
            priceBrl: roundBrl(firstObserved.price),
          }
        : null,
      lastObserved: lastObserved
        ? {
            referenceMonth: lastObserved.referenceMonth,
            priceBrl: roundBrl(lastObserved.price),
          }
        : null,
      minObserved: minObserved
        ? {
            referenceMonth: minObserved.referenceMonth,
            priceBrl: roundBrl(minObserved.price),
          }
        : null,
      maxObserved: maxObserved
        ? {
            referenceMonth: maxObserved.referenceMonth,
            priceBrl: roundBrl(maxObserved.price),
          }
        : null,
      elapsedCalendarMonths,
      cumulativeVariationPercent,
      cumulativeDeltaBrl,
      averageMonthlySimpleVariationPercent,
      compoundMonthlyVariationPercent,
    },
    points,
    hypotheticalScenario,
    assumptions: [
      'Lacunas na série mensal (priceBrl = null) ou meses de calendário ausentes são preservados explicitamente e NUNCA substituídos por zero ou interpolados.',
      'A variação mês a mês (MoM) só é calculada quando o mês de calendário imediatamente anterior possui cotação válida.',
      'Estatísticas observadas e eventuais cenários hipotéticos são mantidos em estruturas separadas e não se misturam.',
    ],
    calculationMemory: {
      variationFormula: 'Variação percentual = ((valor_final / valor_inicial) - 1) * 100 (para base > 0)',
      compoundRateFormula:
        'Taxa média mensal composta = ((ultimo_observado / primeiro_observado)^(1 / meses_decorridos) - 1) * 100',
      gapHandlingPolicy:
        'Qualquer ponto null ou salto de calendário interrompe o cálculo MoM sem imputação artificial.',
    },
  };
}
