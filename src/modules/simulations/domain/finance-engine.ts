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

export const FINANCE_FORMULA_VERSION = 'finance-v1.0' as const;

export const FINANCE_LIMITS = {
  maxVehiclePriceBrl: new MoneyDecimal('100000000.00'),
  maxFinancedFeesBrl: new MoneyDecimal('10000000.00'),
  minTermMonths: 1,
  maxTermMonths: 360,
  minMonthlyRatePercent: ZERO,
  maxMonthlyRatePercent: new MoneyDecimal('30'),
} as const;

export type AmortizationSystem = 'price' | 'sac';

export interface FinanceInput {
  vehiclePriceBrl: DecimalInput;
  downPaymentBrl: DecimalInput;
  financedFeesBrl?: DecimalInput;
  termMonths: number;
  monthlyInterestRatePercent: DecimalInput;
  system: AmortizationSystem;
}

export interface FinanceInstallmentRow {
  month: number;
  startingBalanceBrl: string;
  installmentBrl: string;
  amortizationBrl: string;
  interestBrl: string;
  endingBalanceBrl: string;
}

export interface FinanceSummary {
  vehiclePriceBrl: string;
  downPaymentBrl: string;
  financedFeesBrl: string;
  financedPrincipalBrl: string;
  system: AmortizationSystem;
  requestedTermMonths: number;
  effectiveInstallmentCount: number;
  monthlyInterestRatePercent: string;
  effectiveAnnualRatePercent: string;
  isCet: false;
  firstInstallmentBrl: string;
  lastInstallmentBrl: string;
  totalInterestBrl: string;
  totalFinancedPaymentBrl: string;
  totalAcquisitionCostBrl: string;
  sumAmortizationsBrl: string;
  finalBalanceBrl: string;
  lastInstallmentCentAdjustmentBrl: string;
}

export interface FinanceCalculationMemory {
  principalFormula: string;
  systemFormula: string;
  effectiveAnnualRateFormula: string;
  roundingSteps: string[];
  centAdjustmentNote: string;
}

export interface FinanceResult {
  meta: FormulaMetadata;
  summary: FinanceSummary;
  assumptions: string[];
  calculationMemory: FinanceCalculationMemory;
  schedule: FinanceInstallmentRow[];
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

export function buildAmortizationSchedule(params: {
  principal: Decimal;
  termMonths: number;
  monthlyRateDecimal: Decimal;
  system: AmortizationSystem;
}): {
  schedule: FinanceInstallmentRow[];
  nominalInstallmentBrl: string;
  totalInterest: Decimal;
  totalPayment: Decimal;
  sumAmortizations: Decimal;
  lastCentAdjustment: Decimal;
  deferredExtremeRateWarning: boolean;
} {
  const { principal, termMonths, monthlyRateDecimal: i, system } = params;

  if (principal.isZero()) {
    return {
      schedule: [],
      nominalInstallmentBrl: '0.00',
      totalInterest: ZERO,
      totalPayment: ZERO,
      sumAmortizations: ZERO,
      lastCentAdjustment: ZERO,
      deferredExtremeRateWarning: false,
    };
  }

  const schedule: FinanceInstallmentRow[] = [];
  let balance = principal;
  let totalInterest = ZERO;
  let totalPayment = ZERO;
  let sumAmortizations = ZERO;
  let deferredExtremeRateWarning = false;

  if (system === 'price') {
    let nominalPmt: Decimal;
    if (i.isZero()) {
      nominalPmt = principal.div(termMonths).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
    } else {
      const onePlusI = ONE.plus(i);
      const discountFactor = onePlusI.pow(-termMonths);
      const denominator = ONE.minus(discountFactor);
      const exactPmt = denominator.isZero()
        ? principal.mul(i)
        : principal.mul(i).div(denominator);
      nominalPmt = exactPmt.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
    }

    for (let month = 1; month <= termMonths; month++) {
      const startingBalance = balance;
      const isLastMonth = month === termMonths;

      let interest: Decimal;
      let amortization: Decimal;
      let installment: Decimal;

      if (startingBalance.isZero()) {
        interest = ZERO;
        amortization = ZERO;
        installment = ZERO;
      } else {
        interest = i.isZero()
          ? ZERO
          : startingBalance.mul(i).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

        if (isLastMonth) {
          amortization = startingBalance;
          installment = interest.plus(amortization);
        } else {
          const rawAmortization = nominalPmt.minus(interest);
          if (rawAmortization.gte(startingBalance)) {
            amortization = startingBalance;
            installment = interest.plus(amortization);
          } else if (rawAmortization.lte(ZERO)) {
            // Guards against negative amortization on extreme rates/terms after 2dp rounding.
            amortization = ZERO;
            installment = interest;
            if (!i.isZero()) {
              deferredExtremeRateWarning = true;
            }
          } else {
            amortization = rawAmortization;
            installment = nominalPmt;
          }
        }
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

    const lastRow = schedule[schedule.length - 1];
    const lastInstallment = lastRow ? toDecimal(lastRow.installmentBrl) : ZERO;
    const lastCentAdjustment = lastInstallment.minus(nominalPmt);

    return {
      schedule,
      nominalInstallmentBrl: roundBrl(nominalPmt),
      totalInterest,
      totalPayment,
      sumAmortizations,
      lastCentAdjustment,
      deferredExtremeRateWarning,
    };
  }

  // SAC: constant base amortization = PV / n, final month settles remaining balance exactly
  const baseAmortization = principal.div(termMonths).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  let nominalLastInstallment = ZERO;

  for (let month = 1; month <= termMonths; month++) {
    const startingBalance = balance;
    const isLastMonth = month === termMonths;

    let interest: Decimal;
    let amortization: Decimal;
    let installment: Decimal;

    if (startingBalance.isZero()) {
      interest = ZERO;
      amortization = ZERO;
      installment = ZERO;
    } else {
      interest = i.isZero()
        ? ZERO
        : startingBalance.mul(i).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
      amortization = isLastMonth
        ? startingBalance
        : Decimal.min(baseAmortization, startingBalance);
      installment = amortization.plus(interest);
      if (isLastMonth) {
        nominalLastInstallment = baseAmortization.plus(interest);
      }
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

  const lastRow = schedule[schedule.length - 1];
  const lastInstallment = lastRow ? toDecimal(lastRow.installmentBrl) : ZERO;
  const lastCentAdjustment = lastInstallment.minus(nominalLastInstallment);

  return {
    schedule,
    nominalInstallmentBrl: schedule[0]?.installmentBrl ?? '0.00',
    totalInterest,
    totalPayment,
    sumAmortizations,
    lastCentAdjustment,
    deferredExtremeRateWarning: false,
  };
}

export function calculateFinance(input: FinanceInput): FinanceResult {
  const vehiclePrice = parseSafeDecimal(input.vehiclePriceBrl, 'vehiclePriceBrl');
  const downPayment = parseSafeDecimal(input.downPaymentBrl, 'downPaymentBrl');
  const financedFees =
    input.financedFeesBrl !== undefined
      ? parseSafeDecimal(input.financedFeesBrl, 'financedFeesBrl')
      : ZERO;
  const monthlyRatePercent = parseSafeDecimal(
    input.monthlyInterestRatePercent,
    'monthlyInterestRatePercent',
  );

  if (vehiclePrice.lte(ZERO) || vehiclePrice.gt(FINANCE_LIMITS.maxVehiclePriceBrl)) {
    throw new DomainError(
      'DOMAIN_RULE_VIOLATION',
      'O valor do veículo deve ser positivo e respeitar o limite máximo permitido.',
      422,
      [{ field: 'vehiclePriceBrl', message: 'Deve estar entre 0.01 e 100000000.00.' }],
    );
  }

  if (downPayment.lt(ZERO)) {
    throw new DomainError(
      'DOMAIN_RULE_VIOLATION',
      'O valor de entrada não pode ser negativo.',
      422,
      [{ field: 'downPaymentBrl', message: 'Deve ser maior ou igual a 0.00.' }],
    );
  }

  if (downPayment.gt(vehiclePrice)) {
    throw new DomainError(
      'DOMAIN_RULE_VIOLATION',
      'O valor de entrada não pode exceder o preço do veículo.',
      422,
      [{ field: 'downPaymentBrl', message: 'Deve ser menor ou igual ao preço do veículo.' }],
    );
  }

  if (financedFees.lt(ZERO) || financedFees.gt(FINANCE_LIMITS.maxFinancedFeesBrl)) {
    throw new DomainError(
      'DOMAIN_RULE_VIOLATION',
      'Os encargos financiados devem ser não negativos e dentro do limite permitido.',
      422,
      [{ field: 'financedFeesBrl', message: 'Deve estar entre 0.00 e 10000000.00.' }],
    );
  }

  if (
    !Number.isInteger(input.termMonths) ||
    input.termMonths < FINANCE_LIMITS.minTermMonths ||
    input.termMonths > FINANCE_LIMITS.maxTermMonths
  ) {
    throw new DomainError(
      'DOMAIN_RULE_VIOLATION',
      `O prazo deve ser um número inteiro entre ${FINANCE_LIMITS.minTermMonths} e ${FINANCE_LIMITS.maxTermMonths} meses.`,
      422,
      [{ field: 'termMonths', message: 'Prazo fora do intervalo permitido (1..360 meses).' }],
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

  if (input.system !== 'price' && input.system !== 'sac') {
    throw new DomainError(
      'VALIDATION_ERROR',
      'Sistema de amortização inválido. Use "price" ou "sac".',
      400,
      [{ field: 'system', message: 'Deve ser "price" ou "sac".' }],
    );
  }

  const priceRounded = vehiclePrice.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  const downRounded = downPayment.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  const feesRounded = financedFees.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  const principal = priceRounded.minus(downRounded).plus(feesRounded);

  const monthlyRateDecimal = monthlyRatePercent.div(HUNDRED);
  const effectiveAnnualRate = ONE.plus(monthlyRateDecimal).pow(12).minus(ONE).mul(HUNDRED);

  const built = buildAmortizationSchedule({
    principal,
    termMonths: input.termMonths,
    monthlyRateDecimal,
    system: input.system,
  });

  const firstInstallmentBrl = built.schedule[0]?.installmentBrl ?? '0.00';
  const lastInstallmentBrl =
    built.schedule[built.schedule.length - 1]?.installmentBrl ?? '0.00';
  const totalAcquisitionCost = downRounded.plus(built.totalPayment);

  const assumptions: string[] = [
    'Cálculo determinístico com juros compostos mensais sobre saldo devedor anterior e arredondamento ROUND_HALF_UP em centavos a cada etapa.',
    'A taxa efetiva mensal/anual apresentada NÃO equivale ao CET (Custo Efetivo Total), pois não incorpora automaticamente IOF diário/adicional, seguros prestamistas, tarifa de cadastro ou datas irregulares de carência.',
    'A última parcela absorve o saldo devedor residual em centavos para assegurar saldo final exatamente R$ 0,00 e soma das amortizações exatamente igual ao principal financiado.',
  ];

  if (principal.isZero()) {
    assumptions.push(
      'Entrada integral sem encargos financiados (principal financiado = R$ 0,00): nenhuma parcela foi gerada.',
    );
  }

  if (built.deferredExtremeRateWarning) {
    assumptions.push(
      'A combinação de taxa mensal elevada e prazo longo gerou parcelas intermediárias em que os juros arredondados igualaram a prestação nominal; o principal residual foi concentrado na quitação final.',
    );
  }

  const centAdjustmentStr = roundBrl(built.lastCentAdjustment);

  return {
    meta: {
      engine: 'FinanceEngine',
      formulaVersion: FINANCE_FORMULA_VERSION,
      roundingPolicy: 'ROUND_HALF_UP_2DP',
      disclaimer: FINANCIAL_DISCLAIMER,
    },
    summary: {
      vehiclePriceBrl: roundBrl(priceRounded),
      downPaymentBrl: roundBrl(downRounded),
      financedFeesBrl: roundBrl(feesRounded),
      financedPrincipalBrl: roundBrl(principal),
      system: input.system,
      requestedTermMonths: input.termMonths,
      effectiveInstallmentCount: built.schedule.length,
      monthlyInterestRatePercent: roundDecimal(monthlyRatePercent, 4),
      effectiveAnnualRatePercent: roundDecimal(effectiveAnnualRate, 4),
      isCet: false,
      firstInstallmentBrl,
      lastInstallmentBrl,
      totalInterestBrl: roundBrl(built.totalInterest),
      totalFinancedPaymentBrl: roundBrl(built.totalPayment),
      totalAcquisitionCostBrl: roundBrl(totalAcquisitionCost),
      sumAmortizationsBrl: roundBrl(built.sumAmortizations),
      finalBalanceBrl: '0.00',
      lastInstallmentCentAdjustmentBrl: centAdjustmentStr,
    },
    assumptions,
    calculationMemory: {
      principalFormula: `PV = ${roundBrl(priceRounded)} - ${roundBrl(downRounded)} + ${roundBrl(feesRounded)} = ${roundBrl(principal)}`,
      systemFormula:
        input.system === 'price'
          ? monthlyRateDecimal.isZero()
            ? 'Price (i = 0): PMT = PV / n'
            : 'Price: PMT = PV * i / (1 - (1 + i)^(-n)); juros_t = saldo_(t-1) * i; amort_t = PMT - juros_t'
          : 'SAC: amort_base = PV / n; juros_t = saldo_(t-1) * i; PMT_t = amort_t + juros_t',
      effectiveAnnualRateFormula: `(1 + ${roundDecimal(monthlyRateDecimal, 6)})^12 - 1 = ${roundDecimal(effectiveAnnualRate, 4)}% a.a.`,
      roundingSteps: [
        '1. Entradas monetárias normalizadas para 2 casas decimais (ROUND_HALF_UP).',
        '2. Juros de cada período arredondados para centavos (ROUND_HALF_UP).',
        '3. Última parcela ajustada pelo saldo remanescente exato para zerar o contrato.',
      ],
      centAdjustmentNote:
        centAdjustmentStr === '0.00'
          ? 'Sem ajuste residual de centavos na última parcela.'
          : `Ajuste residual aplicado na última parcela: R$ ${centAdjustmentStr}.`,
    },
    schedule: built.schedule,
  };
}
