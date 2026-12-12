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

export const CONSORTIUM_FORMULA_VERSION = 'consortium-v1.0' as const;

export const CONSORTIUM_LIMITS = {
  maxCreditAmountBrl: new MoneyDecimal('100000000.00'),
  minTermMonths: 1,
  maxTermMonths: 240,
  maxAdminFeeTotalPercent: new MoneyDecimal('50'),
  maxReserveFundTotalPercent: new MoneyDecimal('20'),
  maxMonthlyInsurancePercent: new MoneyDecimal('5'),
} as const;

export type ConsortiumBidMode = 'reduce_installment' | 'reduce_term';

export interface ConsortiumInput {
  creditAmountBrl: DecimalInput;
  termMonths: number;
  adminFeeTotalPercent: DecimalInput;
  reserveFundTotalPercent?: DecimalInput;
  monthlyInsurancePercent?: DecimalInput;
  ownBidBrl?: DecimalInput;
  embeddedBidBrl?: DecimalInput;
  maxEmbeddedBidPercent?: DecimalInput;
  bidMode: ConsortiumBidMode;
}

export interface ConsortiumSummary {
  creditAmountBrl: string;
  netCreditReceivedBrl: string;
  termMonths: number;
  postBidTermMonths: number;
  monthsReduced: number;
  adminFeeTotalPercent: string;
  adminFeeTotalBrl: string;
  reserveFundTotalPercent: string;
  reserveFundTotalBrl: string;
  monthlyInsurancePercent: string;
  monthlyInsuranceBrl: string;
  totalCategoryValueBrl: string;
  ownBidBrl: string;
  embeddedBidBrl: string;
  totalBidBrl: string;
  bidPercentOfTotalDebt: string;
  remainingDebtAfterBidBrl: string;
  baseInstallmentWithoutInsuranceBrl: string;
  baseInstallmentBrl: string;
  postBidInstallmentWithoutInsuranceBrl: string;
  postBidInstallmentBrl: string;
  lastPostBidInstallmentBrl: string;
  totalInsuranceOutflowBrl: string;
  totalOutOfPocketBrl: string;
  effectiveCostOverNetCreditBrl: string;
  effectiveCostOverNetCreditPercent: string;
  contemplationProbability: null;
  reindexingGuaranteed: false;
}

export interface ConsortiumResult {
  meta: FormulaMetadata;
  summary: ConsortiumSummary;
  assumptions: string[];
  calculationMemory: {
    categoryValueFormula: string;
    netCreditFormula: string;
    bidImpactFormula: string;
    totalOutOfPocketFormula: string;
  };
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

export function calculateConsortium(input: ConsortiumInput): ConsortiumResult {
  const creditRaw = parseSafeDecimal(input.creditAmountBrl, 'creditAmountBrl');
  const adminFeePct = parseSafeDecimal(input.adminFeeTotalPercent, 'adminFeeTotalPercent');
  const reserveFundPct =
    input.reserveFundTotalPercent !== undefined
      ? parseSafeDecimal(input.reserveFundTotalPercent, 'reserveFundTotalPercent')
      : ZERO;
  const monthlyInsurancePct =
    input.monthlyInsurancePercent !== undefined
      ? parseSafeDecimal(input.monthlyInsurancePercent, 'monthlyInsurancePercent')
      : ZERO;
  const ownBidRaw =
    input.ownBidBrl !== undefined ? parseSafeDecimal(input.ownBidBrl, 'ownBidBrl') : ZERO;
  const embeddedBidRaw =
    input.embeddedBidBrl !== undefined
      ? parseSafeDecimal(input.embeddedBidBrl, 'embeddedBidBrl')
      : ZERO;
  const maxEmbeddedPct =
    input.maxEmbeddedBidPercent !== undefined
      ? parseSafeDecimal(input.maxEmbeddedBidPercent, 'maxEmbeddedBidPercent')
      : null;

  if (creditRaw.lte(ZERO) || creditRaw.gt(CONSORTIUM_LIMITS.maxCreditAmountBrl)) {
    throw new DomainError(
      'DOMAIN_RULE_VIOLATION',
      'O valor da carta de crédito deve ser positivo e dentro do limite permitido.',
      422,
      [{ field: 'creditAmountBrl', message: 'Deve estar entre 0.01 e 100000000.00.' }],
    );
  }

  if (
    !Number.isInteger(input.termMonths) ||
    input.termMonths < CONSORTIUM_LIMITS.minTermMonths ||
    input.termMonths > CONSORTIUM_LIMITS.maxTermMonths
  ) {
    throw new DomainError(
      'DOMAIN_RULE_VIOLATION',
      'O prazo do consórcio deve ser um inteiro entre 1 e 240 meses.',
      422,
      [{ field: 'termMonths', message: 'Deve estar entre 1 e 240 meses.' }],
    );
  }

  if (adminFeePct.lt(ZERO) || adminFeePct.gt(CONSORTIUM_LIMITS.maxAdminFeeTotalPercent)) {
    throw new DomainError(
      'DOMAIN_RULE_VIOLATION',
      'A taxa de administração total deve estar entre 0% e 50%.',
      422,
      [{ field: 'adminFeeTotalPercent', message: 'Deve estar entre 0 e 50 (%).' }],
    );
  }

  if (reserveFundPct.lt(ZERO) || reserveFundPct.gt(CONSORTIUM_LIMITS.maxReserveFundTotalPercent)) {
    throw new DomainError(
      'DOMAIN_RULE_VIOLATION',
      'O fundo de reserva total deve estar entre 0% e 20%.',
      422,
      [{ field: 'reserveFundTotalPercent', message: 'Deve estar entre 0 e 20 (%).' }],
    );
  }

  if (
    monthlyInsurancePct.lt(ZERO) ||
    monthlyInsurancePct.gt(CONSORTIUM_LIMITS.maxMonthlyInsurancePercent)
  ) {
    throw new DomainError(
      'DOMAIN_RULE_VIOLATION',
      'O seguro mensal deve estar entre 0% e 5% ao mês.',
      422,
      [{ field: 'monthlyInsurancePercent', message: 'Deve estar entre 0 e 5 (% a.m.).' }],
    );
  }

  if (ownBidRaw.lt(ZERO)) {
    throw new DomainError('DOMAIN_RULE_VIOLATION', 'O lance próprio não pode ser negativo.', 422, [
      { field: 'ownBidBrl', message: 'Deve ser maior ou igual a 0.00.' },
    ]);
  }

  if (embeddedBidRaw.lt(ZERO)) {
    throw new DomainError(
      'DOMAIN_RULE_VIOLATION',
      'O lance embutido não pode ser negativo.',
      422,
      [{ field: 'embeddedBidBrl', message: 'Deve ser maior ou igual a 0.00.' }],
    );
  }

  if (maxEmbeddedPct !== null && (maxEmbeddedPct.lt(ZERO) || maxEmbeddedPct.gte(HUNDRED))) {
    throw new DomainError(
      'DOMAIN_RULE_VIOLATION',
      'O percentual máximo de lance embutido deve estar entre 0% e menos de 100%.',
      422,
      [{ field: 'maxEmbeddedBidPercent', message: 'Deve ser >= 0 e < 100.' }],
    );
  }

  if (input.bidMode !== 'reduce_installment' && input.bidMode !== 'reduce_term') {
    throw new DomainError(
      'VALIDATION_ERROR',
      'Modalidade de abatimento de lance inválida. Use "reduce_installment" ou "reduce_term".',
      400,
      [{ field: 'bidMode', message: 'Deve ser "reduce_installment" ou "reduce_term".' }],
    );
  }

  const credit = creditRaw.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  const ownBid = ownBidRaw.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  const embeddedBid = embeddedBidRaw.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

  if (embeddedBid.gte(credit)) {
    throw new DomainError(
      'DOMAIN_RULE_VIOLATION',
      'O lance embutido deve ser estritamente inferior ao valor da carta de crédito para manter crédito líquido positivo.',
      422,
      [{ field: 'embeddedBidBrl', message: 'Deve ser menor que o valor da carta de crédito.' }],
    );
  }

  if (maxEmbeddedPct !== null) {
    const maxEmbeddedAllowed = credit
      .mul(maxEmbeddedPct)
      .div(HUNDRED)
      .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
    if (embeddedBid.gt(maxEmbeddedAllowed)) {
      throw new DomainError(
        'DOMAIN_RULE_VIOLATION',
        `O lance embutido excede o limite contratual informado (${roundDecimal(maxEmbeddedPct, 2)}% = R$ ${roundBrl(maxEmbeddedAllowed)}).`,
        422,
        [{ field: 'embeddedBidBrl', message: 'Excede maxEmbeddedBidPercent informado.' }],
      );
    }
  }

  const adminFeeTotal = credit.mul(adminFeePct).div(HUNDRED).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  const reserveFundTotal = credit
    .mul(reserveFundPct)
    .div(HUNDRED)
    .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  const totalCategoryValue = credit.plus(adminFeeTotal).plus(reserveFundTotal);
  const monthlyInsurance = credit
    .mul(monthlyInsurancePct)
    .div(HUNDRED)
    .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

  const totalBid = ownBid.plus(embeddedBid);
  if (totalBid.gt(totalCategoryValue)) {
    throw new DomainError(
      'DOMAIN_RULE_VIOLATION',
      'A soma de lance próprio e lance embutido não pode exceder o saldo total devido do consórcio.',
      422,
      [
        {
          field: 'ownBidBrl',
          message: `Soma dos lances (R$ ${roundBrl(totalBid)}) excede o saldo devido (R$ ${roundBrl(totalCategoryValue)}).`,
        },
      ],
    );
  }

  const netCreditReceived = credit.minus(embeddedBid);
  const remainingDebtAfterBid = totalCategoryValue.minus(totalBid);
  const baseInstallmentWithoutInsurance = totalCategoryValue
    .div(input.termMonths)
    .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  const baseInstallment = baseInstallmentWithoutInsurance.plus(monthlyInsurance);

  let postBidTermMonths: number;
  let postBidInstallmentWithoutInsurance: Decimal;
  let lastPostBidInstallment: Decimal;

  if (totalBid.isZero()) {
    postBidTermMonths = input.termMonths;
    postBidInstallmentWithoutInsurance = baseInstallmentWithoutInsurance;
    const remainder = remainingDebtAfterBid.minus(
      baseInstallmentWithoutInsurance.mul(Math.max(0, postBidTermMonths - 1)),
    );
    lastPostBidInstallment = Decimal.max(ZERO, remainder).plus(monthlyInsurance);
  } else if (remainingDebtAfterBid.isZero()) {
    postBidTermMonths = 0;
    postBidInstallmentWithoutInsurance = ZERO;
    lastPostBidInstallment = ZERO;
  } else if (input.bidMode === 'reduce_installment') {
    postBidTermMonths = input.termMonths;
    postBidInstallmentWithoutInsurance = remainingDebtAfterBid
      .div(input.termMonths)
      .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
    const priorSum = postBidInstallmentWithoutInsurance.mul(Math.max(0, postBidTermMonths - 1));
    const lastQuota = remainingDebtAfterBid.minus(priorSum);
    lastPostBidInstallment = Decimal.max(ZERO, lastQuota).plus(monthlyInsurance);
  } else {
    // reduce_term: preserves base monthly quota (without insurance) and shortens remaining installments
    const quota = baseInstallmentWithoutInsurance.gt(ZERO)
      ? baseInstallmentWithoutInsurance
      : remainingDebtAfterBid;
    const rawTerm = remainingDebtAfterBid.div(quota).ceil().toNumber();
    postBidTermMonths = Math.max(1, Math.min(input.termMonths, rawTerm));
    postBidInstallmentWithoutInsurance =
      postBidTermMonths === 1 ? remainingDebtAfterBid : quota;
    const priorSum = quota.mul(Math.max(0, postBidTermMonths - 1));
    const lastQuota = remainingDebtAfterBid.minus(priorSum);
    lastPostBidInstallment = Decimal.max(ZERO, lastQuota).plus(monthlyInsurance);
  }

  const postBidInstallment =
    postBidTermMonths === 0
      ? ZERO
      : postBidInstallmentWithoutInsurance.plus(monthlyInsurance);
  const monthsReduced = input.termMonths - postBidTermMonths;
  const totalInsuranceOutflow = monthlyInsurance.mul(postBidTermMonths);
  const totalOutOfPocket = ownBid.plus(remainingDebtAfterBid).plus(totalInsuranceOutflow);
  const effectiveCostOverNetCredit = totalOutOfPocket.minus(netCreditReceived);
  const effectiveCostOverNetCreditPercent = effectiveCostOverNetCredit
    .div(netCreditReceived)
    .mul(HUNDRED);
  const bidPercentOfTotalDebt = totalBid.div(totalCategoryValue).mul(HUNDRED);

  return {
    meta: {
      engine: 'ConsortiumEngine',
      formulaVersion: CONSORTIUM_FORMULA_VERSION,
      roundingPolicy: 'ROUND_HALF_UP_2DP',
      disclaimer: FINANCIAL_DISCLAIMER,
    },
    summary: {
      creditAmountBrl: roundBrl(credit),
      netCreditReceivedBrl: roundBrl(netCreditReceived),
      termMonths: input.termMonths,
      postBidTermMonths,
      monthsReduced,
      adminFeeTotalPercent: roundDecimal(adminFeePct, 4),
      adminFeeTotalBrl: roundBrl(adminFeeTotal),
      reserveFundTotalPercent: roundDecimal(reserveFundPct, 4),
      reserveFundTotalBrl: roundBrl(reserveFundTotal),
      monthlyInsurancePercent: roundDecimal(monthlyInsurancePct, 4),
      monthlyInsuranceBrl: roundBrl(monthlyInsurance),
      totalCategoryValueBrl: roundBrl(totalCategoryValue),
      ownBidBrl: roundBrl(ownBid),
      embeddedBidBrl: roundBrl(embeddedBid),
      totalBidBrl: roundBrl(totalBid),
      bidPercentOfTotalDebt: roundDecimal(bidPercentOfTotalDebt, 2),
      remainingDebtAfterBidBrl: roundBrl(remainingDebtAfterBid),
      baseInstallmentWithoutInsuranceBrl: roundBrl(baseInstallmentWithoutInsurance),
      baseInstallmentBrl: roundBrl(baseInstallment),
      postBidInstallmentWithoutInsuranceBrl: roundBrl(postBidInstallmentWithoutInsurance),
      postBidInstallmentBrl: roundBrl(postBidInstallment),
      lastPostBidInstallmentBrl: roundBrl(lastPostBidInstallment),
      totalInsuranceOutflowBrl: roundBrl(totalInsuranceOutflow),
      totalOutOfPocketBrl: roundBrl(totalOutOfPocket),
      effectiveCostOverNetCreditBrl: roundBrl(effectiveCostOverNetCredit),
      effectiveCostOverNetCreditPercent: roundDecimal(effectiveCostOverNetCreditPercent, 2),
      contemplationProbability: null,
      reindexingGuaranteed: false,
    },
    assumptions: [
      'A contemplação em consórcio depende exclusivamente de sorteio ou concorrência de lances em assembleia; este motor NÃO estima nem promete probabilidade de contemplação.',
      'Reajustes periódicos da carta de crédito e das parcelas (IPCA, tabela da montadora ou FIPE) não são garantidos nem projetados nesta simulação estática.',
      'O seguro mensal informado incide sobre o valor integral da carta de crédito durante as parcelas remanescentes.',
      'O lance embutido reduz o valor líquido recebido na carta de crédito e abate o saldo devedor sem desembolso adicional em dinheiro; o desembolso total efetivo considera lance próprio + saldo remanescente + seguros.',
      'Eventual devolução proporcional do fundo de reserva ao encerramento do grupo não é garantida e não foi abatida do custo total.',
    ],
    calculationMemory: {
      categoryValueFormula: `Saldo contratado = ${roundBrl(credit)} + taxa adm (${roundBrl(adminFeeTotal)}) + fundo reserva (${roundBrl(reserveFundTotal)}) = ${roundBrl(totalCategoryValue)}`,
      netCreditFormula: `Crédito líquido = ${roundBrl(credit)} - lance embutido (${roundBrl(embeddedBid)}) = ${roundBrl(netCreditReceived)}`,
      bidImpactFormula: `Saldo pós-lance = ${roundBrl(totalCategoryValue)} - (${roundBrl(ownBid)} + ${roundBrl(embeddedBid)}) = ${roundBrl(remainingDebtAfterBid)} (${input.bidMode})`,
      totalOutOfPocketFormula: `Desembolso próprio = lance próprio (${roundBrl(ownBid)}) + saldo remanescente (${roundBrl(remainingDebtAfterBid)}) + seguros (${roundBrl(totalInsuranceOutflow)}) = ${roundBrl(totalOutOfPocket)}`,
    },
  };
}
