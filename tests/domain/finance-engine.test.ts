import { describe, expect, it } from 'vitest';
import {
  FINANCE_FORMULA_VERSION,
  calculateFinance,
} from '@/modules/simulations/domain';
import { DomainError } from '@/shared/errors';
import { MoneyDecimal, roundBrl } from '@/shared/money';

describe('FinanceEngine', () => {
  it('matches Banco Central Price reference (R$ 50.000,00 in 48x at 1,50% a.m. -> PMT R$ 1.468,75)', () => {
    const result = calculateFinance({
      vehiclePriceBrl: '50000.00',
      downPaymentBrl: '0.00',
      termMonths: 48,
      monthlyInterestRatePercent: '1.50',
      system: 'price',
    });

    expect(result.meta.formulaVersion).toBe(FINANCE_FORMULA_VERSION);
    expect(result.summary.isCet).toBe(false);
    expect(result.summary.financedPrincipalBrl).toBe('50000.00');
    expect(result.summary.firstInstallmentBrl).toBe('1468.75');
    expect(result.summary.effectiveAnnualRatePercent).toBe('19.5618');
    expect(result.summary.finalBalanceBrl).toBe('0.00');
    expect(result.summary.sumAmortizationsBrl).toBe('50000.00');
    expect(result.schedule).toHaveLength(48);
    expect(result.schedule.at(-1)?.endingBalanceBrl).toBe('0.00');

    // Verify row-by-row accounting identity across the full schedule
    const sumAmort = result.schedule.reduce(
      (acc, r) => acc.plus(new MoneyDecimal(r.amortizationBrl)),
      new MoneyDecimal(0),
    );
    const sumInterest = result.schedule.reduce(
      (acc, r) => acc.plus(new MoneyDecimal(r.interestBrl)),
      new MoneyDecimal(0),
    );
    const sumInstallments = result.schedule.reduce(
      (acc, r) => acc.plus(new MoneyDecimal(r.installmentBrl)),
      new MoneyDecimal(0),
    );

    expect(roundBrl(sumAmort)).toBe('50000.00');
    expect(roundBrl(sumInstallments)).toBe(roundBrl(sumAmort.plus(sumInterest)));
    expect(roundBrl(sumInterest)).toBe(result.summary.totalInterestBrl);
  });

  it('handles zero interest rate with exact centavos distribution and zero final balance', () => {
    const result = calculateFinance({
      vehiclePriceBrl: '100.00',
      downPaymentBrl: '0.00',
      termMonths: 3,
      monthlyInterestRatePercent: '0',
      system: 'price',
    });

    expect(result.summary.effectiveAnnualRatePercent).toBe('0.0000');
    expect(result.summary.totalInterestBrl).toBe('0.00');
    expect(result.summary.sumAmortizationsBrl).toBe('100.00');
    expect(result.summary.finalBalanceBrl).toBe('0.00');
    expect(result.schedule.map((r) => r.installmentBrl)).toEqual(['33.33', '33.33', '33.34']);
    expect(result.summary.lastInstallmentCentAdjustmentBrl).toBe('0.01');
  });

  it('handles full down payment (entrada integral) cleanly with PV = 0.00 and empty schedule', () => {
    const result = calculateFinance({
      vehiclePriceBrl: '85000.00',
      downPaymentBrl: '85000.00',
      financedFeesBrl: '0.00',
      termMonths: 36,
      monthlyInterestRatePercent: '1.80',
      system: 'price',
    });

    expect(result.summary.financedPrincipalBrl).toBe('0.00');
    expect(result.summary.effectiveInstallmentCount).toBe(0);
    expect(result.summary.firstInstallmentBrl).toBe('0.00');
    expect(result.summary.totalInterestBrl).toBe('0.00');
    expect(result.summary.totalAcquisitionCostBrl).toBe('85000.00');
    expect(result.summary.sumAmortizationsBrl).toBe('0.00');
    expect(result.summary.finalBalanceBrl).toBe('0.00');
    expect(result.schedule).toEqual([]);
  });

  it('computes SAC with decreasing installments, exact principal amortization, and lower total interest than Price', () => {
    const baseInput = {
      vehiclePriceBrl: '100000.00',
      downPaymentBrl: '20000.00',
      financedFeesBrl: '1200.00',
      termMonths: 36,
      monthlyInterestRatePercent: '1.40',
    };

    const sac = calculateFinance({ ...baseInput, system: 'sac' });
    const price = calculateFinance({ ...baseInput, system: 'price' });

    expect(sac.summary.financedPrincipalBrl).toBe('81200.00');
    expect(sac.summary.sumAmortizationsBrl).toBe('81200.00');
    expect(sac.summary.finalBalanceBrl).toBe('0.00');
    expect(sac.schedule.at(-1)?.endingBalanceBrl).toBe('0.00');

    // First installment in SAC is strictly greater than last installment when i > 0
    expect(new MoneyDecimal(sac.summary.firstInstallmentBrl).gt(sac.summary.lastInstallmentBrl)).toBe(
      true,
    );
    // SAC accumulates strictly less interest than Price for the same parameters
    expect(new MoneyDecimal(sac.summary.totalInterestBrl).lt(price.summary.totalInterestBrl)).toBe(
      true,
    );
  });

  it('handles extreme interest rate (30% a.m. over 360 months) without NaN, Infinity, or residual debt', () => {
    const result = calculateFinance({
      vehiclePriceBrl: '50000.00',
      downPaymentBrl: '0.00',
      termMonths: 360,
      monthlyInterestRatePercent: '30',
      system: 'price',
    });

    expect(result.schedule).toHaveLength(360);
    expect(result.summary.finalBalanceBrl).toBe('0.00');
    expect(result.summary.sumAmortizationsBrl).toBe('50000.00');
    expect(result.schedule.at(-1)?.endingBalanceBrl).toBe('0.00');
    expect(result.assumptions.some((a) => a.includes('quitação final'))).toBe(true);
  });

  it('rejects invalid term, negative values, down payment above price, and out-of-range interest', () => {
    expect(() =>
      calculateFinance({
        vehiclePriceBrl: '50000.00',
        downPaymentBrl: '0.00',
        termMonths: 0,
        monthlyInterestRatePercent: '1.5',
        system: 'price',
      }),
    ).toThrow(DomainError);

    expect(() =>
      calculateFinance({
        vehiclePriceBrl: '50000.00',
        downPaymentBrl: '0.00',
        termMonths: 361,
        monthlyInterestRatePercent: '1.5',
        system: 'price',
      }),
    ).toThrow(DomainError);

    expect(() =>
      calculateFinance({
        vehiclePriceBrl: '50000.00',
        downPaymentBrl: '0.00',
        termMonths: 12.5,
        monthlyInterestRatePercent: '1.5',
        system: 'price',
      }),
    ).toThrow(DomainError);

    expect(() =>
      calculateFinance({
        vehiclePriceBrl: '-1000.00',
        downPaymentBrl: '0.00',
        termMonths: 24,
        monthlyInterestRatePercent: '1.5',
        system: 'price',
      }),
    ).toThrow(DomainError);

    expect(() =>
      calculateFinance({
        vehiclePriceBrl: '50000.00',
        downPaymentBrl: '-100.00',
        termMonths: 24,
        monthlyInterestRatePercent: '1.5',
        system: 'price',
      }),
    ).toThrow(DomainError);

    expect(() =>
      calculateFinance({
        vehiclePriceBrl: '50000.00',
        downPaymentBrl: '60000.00',
        termMonths: 24,
        monthlyInterestRatePercent: '1.5',
        system: 'price',
      }),
    ).toThrow(DomainError);

    expect(() =>
      calculateFinance({
        vehiclePriceBrl: '50000.00',
        downPaymentBrl: '0.00',
        termMonths: 24,
        monthlyInterestRatePercent: '-0.5',
        system: 'price',
      }),
    ).toThrow(DomainError);

    expect(() =>
      calculateFinance({
        vehiclePriceBrl: '50000.00',
        downPaymentBrl: '0.00',
        termMonths: 24,
        monthlyInterestRatePercent: '31',
        system: 'price',
      }),
    ).toThrow(DomainError);
  });
});
