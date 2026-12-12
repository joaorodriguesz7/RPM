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
import {
  FINANCE_LIMITS,
  buildAmortizationSchedule,
  type AmortizationSystem,
  type FinanceInstallmentRow,
} from './finance-engine';

export const AMORTIZATION_FORMULA_VERSION = 'amortization-v1.0' as const;

export type ExtraAmortizationMode = 'reduce_term' | 'reduce_installment';

export interface AmortizationInput {
  currentBalanceBrl: DecimalInput;
  remainingTermMonths: number;
  monthlyInterestRatePercent: DecimalInput;
  extraPaymentBrl: DecimalInput;
  system: AmortizationSystem;
  mode: ExtraAmortizationMode;
  effectiveDate: string;
}

export interface AmortizationScenarioSnapshot {
  principalBrl: string;
  termMonths: number;
  firstInstallmentBrl: string;
  lastInstallmentBrl: string;
  totalInterestBrl: string;
  totalPaymentBrl: string;
  sumAmortizationsBrl: string;
  finalBalanceBrl: string;
  schedule: FinanceInstallmentRow[];
}

export interface AmortizationComparisonSummary {
  effectiveDate: string;
  system: AmortizationSystem;
  mode: ExtraAmortizationMode;
  monthlyInterestRatePercent: string;
  currentBalanceBrl: string;
  extraPaymentBrl: string;
  postExtraBalanceBrl: string;
  isFullPayoff: boolean;
  interestSavedBrl: string;
  monthsReduced: number;
  firstInstallmentReductionBrl: string;
  totalOutflowBaselineBrl: string;
  totalOutflowRecalculatedWithExtraBrl: string;
}

export interface AmortizationResult {
  meta: FormulaMetadata;
  summary: AmortizationComparisonSummary;
  baseline: AmortizationScenarioSnapshot;
  recalculated: AmortizationScenarioSnapshot;
  assumptions: string[];
  calculationMemory: {
    baseRule: string;
    recalculationRule: string;
    savingsFormula: string;
  };
}

const ISO_DATE_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;

function assertValidIsoDate(dateStr: string, field: string): void {
  const match = ISO_DATE_REGEX.exec(dateStr);
  if (!match) {
    throw new DomainError(
      'VALIDATION_ERROR',
      `Data inválida no campo "${field}". Use o formato YYYY-MM-DD.`,
      400,
      [{ field, message: 'Formato esperado: YYYY-MM-DD.' }],
    );
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    throw new DomainError(
      'VALIDATION_ERROR',
      `Data de calendário inexistente no campo "${field}".`,
      400,
      [{ field, message: 'Informe uma data válida no calendário gregoriano.' }],
    );
  }
}

function parseSafeDecimal(value: DecimalInput, field: string): Decimal {
  try {
    return toDecimal(value);
  } catch {
    throw new DomainError('VALIDATION_ERROR', `Valor numérico inválido no campo "${field}".`, 400, [
      { field, message: 'Deve ser um número decimal finito válido.' },
    ]);
  }
}

function buildReducedTermSchedule(params: {
  newBalance: Decimal;
  maxTermMonths: number;
  monthlyRateDecimal: Decimal;
  system: AmortizationSystem;
  baselineFirstInstallment: Decimal;
  baselineBaseAmortization: Decimal;
}): {
  schedule: FinanceInstallmentRow[];
  totalInterest: Decimal;
  totalPayment: Decimal;
  sumAmortizations: Decimal;
} {
  const {
    newBalance,
    maxTermMonths,
    monthlyRateDecimal: i,
    system,
    baselineFirstInstallment,
    baselineBaseAmortization,
  } = params;

  if (newBalance.isZero()) {
    return {
      schedule: [],
      totalInterest: ZERO,
      totalPayment: ZERO,
      sumAmortizations: ZERO,
    };
  }

  const schedule: FinanceInstallmentRow[] = [];
  let balance = newBalance;
  let totalInterest = ZERO;
  let totalPayment = ZERO;
  let sumAmortizations = ZERO;

  for (let month = 1; month <= maxTermMonths && balance.gt(ZERO); month++) {
    const startingBalance = balance;
    const isHardStop = month === maxTermMonths;
    const interest = i.isZero()
      ? ZERO
      : startingBalance.mul(i).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

    let amortization: Decimal;
    let installment: Decimal;

    if (system === 'price') {
      const rawAmort = baselineFirstInstallment.minus(interest);
      if (isHardStop || rawAmort.gte(startingBalance)) {
        amortization = startingBalance;
        installment = interest.plus(amortization);
      } else if (rawAmort.lte(ZERO)) {
        amortization = ZERO;
        installment = interest;
      } else {
        amortization = rawAmort;
        installment = baselineFirstInstallment;
      }
    } else {
      // SAC reduce_term preserves the original constant amortization quota until balance hits zero
      const effectiveQuota = baselineBaseAmortization.gt(ZERO)
        ? baselineBaseAmortization
        : startingBalance;
      amortization = isHardStop ? startingBalance : Decimal.min(effectiveQuota, startingBalance);
      installment = amortization.plus(interest);
    }

    balance = startingBalance.minus(amortization);
    totalInterest = totalInterest.plus(interest);
    totalPayment = totalPayment.plus(installment);
    sumAmortizations = sumAmortizations.plus(amortization);

    schedule.push({
      month,
      startingBalanceBrl: roundBrl(startingBalance),
      installmentBrl: roundBrl(installment),
      amortizationBrl: roundBrl(amortization),
      interestBrl: roundBrl(interest),
      endingBalanceBrl: roundBrl(balance),
    });
  }

  return { schedule, totalInterest, totalPayment, sumAmortizations };
}

export function calculateExtraAmortization(input: AmortizationInput): AmortizationResult {
  assertValidIsoDate(input.effectiveDate, 'effectiveDate');

  const currentBalanceRaw = parseSafeDecimal(input.currentBalanceBrl, 'currentBalanceBrl');
  const extraPaymentRaw = parseSafeDecimal(input.extraPaymentBrl, 'extraPaymentBrl');
  const monthlyRatePercent = parseSafeDecimal(
    input.monthlyInterestRatePercent,
    'monthlyInterestRatePercent',
  );

  if (
    currentBalanceRaw.lte(ZERO) ||
    currentBalanceRaw.gt(FINANCE_LIMITS.maxVehiclePriceBrl)
  ) {
    throw new DomainError(
      'DOMAIN_RULE_VIOLATION',
      'O saldo devedor atual deve ser estritamente positivo e dentro do limite permitido.',
      422,
      [{ field: 'currentBalanceBrl', message: 'Deve estar entre 0.01 e 100000000.00.' }],
    );
  }

  if (
    !Number.isInteger(input.remainingTermMonths) ||
    input.remainingTermMonths < FINANCE_LIMITS.minTermMonths ||
    input.remainingTermMonths > FINANCE_LIMITS.maxTermMonths
  ) {
    throw new DomainError(
      'DOMAIN_RULE_VIOLATION',
      'O prazo restante deve ser um inteiro entre 1 e 360 meses.',
      422,
      [{ field: 'remainingTermMonths', message: 'Deve estar entre 1 e 360.' }],
    );
  }

  if (
    monthlyRatePercent.lt(FINANCE_LIMITS.minMonthlyRatePercent) ||
    monthlyRatePercent.gt(FINANCE_LIMITS.maxMonthlyRatePercent)
  ) {
    throw new DomainError(
      'DOMAIN_RULE_VIOLATION',
      'A taxa de juros mensal deve estar entre 0% e 30% ao mês.',
      422,
      [{ field: 'monthlyInterestRatePercent', message: 'Deve estar entre 0 e 30 (% a.m.).' }],
    );
  }

  const currentBalance = currentBalanceRaw.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  const extraPayment = extraPaymentRaw.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

  if (extraPayment.lte(ZERO)) {
    throw new DomainError(
      'DOMAIN_RULE_VIOLATION',
      'O aporte extraordinário deve ser estritamente positivo.',
      422,
      [{ field: 'extraPaymentBrl', message: 'Deve ser maior que 0.00.' }],
    );
  }

  if (extraPayment.gt(currentBalance)) {
    throw new DomainError(
      'DOMAIN_RULE_VIOLATION',
      'O aporte extraordinário não pode exceder o saldo devedor atual.',
      422,
      [{ field: 'extraPaymentBrl', message: 'Deve ser menor ou igual ao saldo devedor atual.' }],
    );
  }

  if (input.system !== 'price' && input.system !== 'sac') {
    throw new DomainError('VALIDATION_ERROR', 'Sistema inválido. Use "price" ou "sac".', 400, [
      { field: 'system', message: 'Deve ser "price" ou "sac".' },
    ]);
  }

  if (input.mode !== 'reduce_term' && input.mode !== 'reduce_installment') {
    throw new DomainError(
      'VALIDATION_ERROR',
      'Modalidade inválida. Use "reduce_term" ou "reduce_installment".',
      400,
      [{ field: 'mode', message: 'Deve ser "reduce_term" ou "reduce_installment".' }],
    );
  }

  const monthlyRateDecimal = monthlyRatePercent.div(HUNDRED);

  const baselineBuilt = buildAmortizationSchedule({
    principal: currentBalance,
    termMonths: input.remainingTermMonths,
    monthlyRateDecimal,
    system: input.system,
  });

  const baselineFirst = new MoneyDecimal(baselineBuilt.schedule[0]?.installmentBrl ?? '0.00');
  const baselineLast =
    baselineBuilt.schedule[baselineBuilt.schedule.length - 1]?.installmentBrl ?? '0.00';

  const baseline: AmortizationScenarioSnapshot = {
    principalBrl: roundBrl(currentBalance),
    termMonths: baselineBuilt.schedule.length,
    firstInstallmentBrl: roundBrl(baselineFirst),
    lastInstallmentBrl: baselineLast,
    totalInterestBrl: roundBrl(baselineBuilt.totalInterest),
    totalPaymentBrl: roundBrl(baselineBuilt.totalPayment),
    sumAmortizationsBrl: roundBrl(baselineBuilt.sumAmortizations),
    finalBalanceBrl: '0.00',
    schedule: baselineBuilt.schedule,
  };

  const postExtraBalance = currentBalance.minus(extraPayment);
  const isFullPayoff = postExtraBalance.isZero();

  let recalculated: AmortizationScenarioSnapshot;

  if (isFullPayoff) {
    recalculated = {
      principalBrl: '0.00',
      termMonths: 0,
      firstInstallmentBrl: '0.00',
      lastInstallmentBrl: '0.00',
      totalInterestBrl: '0.00',
      totalPaymentBrl: '0.00',
      sumAmortizationsBrl: '0.00',
      finalBalanceBrl: '0.00',
      schedule: [],
    };
  } else if (input.mode === 'reduce_installment') {
    const recBuilt = buildAmortizationSchedule({
      principal: postExtraBalance,
      termMonths: input.remainingTermMonths,
      monthlyRateDecimal,
      system: input.system,
    });
    recalculated = {
      principalBrl: roundBrl(postExtraBalance),
      termMonths: recBuilt.schedule.length,
      firstInstallmentBrl: recBuilt.schedule[0]?.installmentBrl ?? '0.00',
      lastInstallmentBrl: recBuilt.schedule[recBuilt.schedule.length - 1]?.installmentBrl ?? '0.00',
      totalInterestBrl: roundBrl(recBuilt.totalInterest),
      totalPaymentBrl: roundBrl(recBuilt.totalPayment),
      sumAmortizationsBrl: roundBrl(recBuilt.sumAmortizations),
      finalBalanceBrl: '0.00',
      schedule: recBuilt.schedule,
    };
  } else {
    const baselineBaseAmort = currentBalance
      .div(input.remainingTermMonths)
      .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
    const recReduced = buildReducedTermSchedule({
      newBalance: postExtraBalance,
      maxTermMonths: input.remainingTermMonths,
      monthlyRateDecimal,
      system: input.system,
      baselineFirstInstallment: baselineFirst,
      baselineBaseAmortization: baselineBaseAmort,
    });
    recalculated = {
      principalBrl: roundBrl(postExtraBalance),
      termMonths: recReduced.schedule.length,
      firstInstallmentBrl: recReduced.schedule[0]?.installmentBrl ?? '0.00',
      lastInstallmentBrl:
        recReduced.schedule[recReduced.schedule.length - 1]?.installmentBrl ?? '0.00',
      totalInterestBrl: roundBrl(recReduced.totalInterest),
      totalPaymentBrl: roundBrl(recReduced.totalPayment),
      sumAmortizationsBrl: roundBrl(recReduced.sumAmortizations),
      finalBalanceBrl: '0.00',
      schedule: recReduced.schedule,
    };
  }

  const interestSaved = new MoneyDecimal(baseline.totalInterestBrl).minus(
    new MoneyDecimal(recalculated.totalInterestBrl),
  );
  const monthsReduced = baseline.termMonths - recalculated.termMonths;
  const firstInstallmentReduction = new MoneyDecimal(baseline.firstInstallmentBrl).minus(
    new MoneyDecimal(recalculated.firstInstallmentBrl),
  );
  const totalOutflowRecalculatedWithExtra = extraPayment.plus(
    new MoneyDecimal(recalculated.totalPaymentBrl),
  );

  const assumptions = [
    `Premissa contratual simplificada: o aporte extraordinário de R$ ${roundBrl(extraPayment)} abate integralmente o saldo devedor na data efetiva ${input.effectiveDate}, sem juros pro-rata acumulados entre vencimentos.`,
    'Não considera correção monetária (TR/IPCA), seguros mensais, tarifas administrativas ou regras específicas de recálculo do banco financiador.',
    input.mode === 'reduce_term'
      ? input.system === 'price'
        ? 'No modo reduzir prazo (Price), mantém-se o valor da prestação original e encurta-se o número de meses até a quitação do novo saldo.'
        : 'No modo reduzir prazo (SAC), mantém-se a cota mensal de amortização original e encurta-se o número de meses até a quitação.'
      : 'No modo reduzir parcela, mantém-se o prazo restante original e recalcula-se o cronograma sobre o novo saldo devedor.',
  ];

  if (isFullPayoff) {
    assumptions.push(
      'O aporte equivale a 100% do saldo devedor atual, representando quitação antecipada integral na data efetiva.',
    );
  }

  return {
    meta: {
      engine: 'AmortizationEngine',
      formulaVersion: AMORTIZATION_FORMULA_VERSION,
      roundingPolicy: 'ROUND_HALF_UP_2DP',
      disclaimer: FINANCIAL_DISCLAIMER,
    },
    summary: {
      effectiveDate: input.effectiveDate,
      system: input.system,
      mode: input.mode,
      monthlyInterestRatePercent: roundDecimal(monthlyRatePercent, 4),
      currentBalanceBrl: roundBrl(currentBalance),
      extraPaymentBrl: roundBrl(extraPayment),
      postExtraBalanceBrl: roundBrl(postExtraBalance),
      isFullPayoff,
      interestSavedBrl: roundBrl(interestSaved),
      monthsReduced,
      firstInstallmentReductionBrl: roundBrl(firstInstallmentReduction),
      totalOutflowBaselineBrl: baseline.totalPaymentBrl,
      totalOutflowRecalculatedWithExtraBrl: roundBrl(totalOutflowRecalculatedWithExtra),
    },
    baseline,
    recalculated,
    assumptions,
    calculationMemory: {
      baseRule: `Cronograma base em ${input.system.toUpperCase()} sobre saldo R$ ${roundBrl(currentBalance)} por ${input.remainingTermMonths} meses a ${roundDecimal(monthlyRatePercent, 4)}% a.m.`,
      recalculationRule: `Novo saldo = ${roundBrl(currentBalance)} - ${roundBrl(extraPayment)} = ${roundBrl(postExtraBalance)} (${input.mode}).`,
      savingsFormula: `Economia de juros = ${baseline.totalInterestBrl} - ${recalculated.totalInterestBrl} = ${roundBrl(interestSaved)}.`,
    },
  };
}
