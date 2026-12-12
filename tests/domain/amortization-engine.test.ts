import { describe, expect, it } from 'vitest';
import {
  AMORTIZATION_FORMULA_VERSION,
  calculateExtraAmortization,
} from '@/modules/simulations/domain';
import { DomainError } from '@/shared/errors';
import { MoneyDecimal } from '@/shared/money';

describe('AmortizationEngine', () => {
  it('proves reduce_term saves strictly more interest than reduce_installment in Price', () => {
    const common = {
      currentBalanceBrl: '50000.00',
      remainingTermMonths: 48,
      monthlyInterestRatePercent: '1.50',
      extraPaymentBrl: '10000.00',
      system: 'price' as const,
      effectiveDate: '2026-12-15',
    };

    const reduceTerm = calculateExtraAmortization({ ...common, mode: 'reduce_term' });
    const reduceInst = calculateExtraAmortization({ ...common, mode: 'reduce_installment' });

    expect(reduceTerm.meta.formulaVersion).toBe(AMORTIZATION_FORMULA_VERSION);
    expect(reduceTerm.summary.postExtraBalanceBrl).toBe('40000.00');
    expect(reduceTerm.summary.monthsReduced).toBeGreaterThan(0);
    expect(reduceTerm.recalculated.finalBalanceBrl).toBe('0.00');
    expect(reduceTerm.recalculated.sumAmortizationsBrl).toBe('40000.00');

    expect(reduceInst.summary.monthsReduced).toBe(0);
    expect(new MoneyDecimal(reduceInst.summary.firstInstallmentReductionBrl).gt(0)).toBe(true);
    expect(reduceInst.recalculated.sumAmortizationsBrl).toBe('40000.00');

    expect(
      new MoneyDecimal(reduceTerm.summary.interestSavedBrl).gt(
        reduceInst.summary.interestSavedBrl,
      ),
    ).toBe(true);
  });

  it('proves reduce_term saves strictly more interest than reduce_installment in SAC', () => {
    const common = {
      currentBalanceBrl: '60000.00',
      remainingTermMonths: 60,
      monthlyInterestRatePercent: '1.20',
      extraPaymentBrl: '10000.00',
      system: 'sac' as const,
      effectiveDate: '2026-12-15',
    };

    const reduceTerm = calculateExtraAmortization({ ...common, mode: 'reduce_term' });
    const reduceInst = calculateExtraAmortization({ ...common, mode: 'reduce_installment' });

    expect(reduceTerm.summary.monthsReduced).toBe(10);
    expect(reduceTerm.recalculated.termMonths).toBe(50);
    expect(reduceTerm.recalculated.sumAmortizationsBrl).toBe('50000.00');
    expect(reduceInst.summary.monthsReduced).toBe(0);
    expect(
      new MoneyDecimal(reduceTerm.summary.interestSavedBrl).gt(
        reduceInst.summary.interestSavedBrl,
      ),
    ).toBe(true);
  });

  it('handles full payoff (extraPayment === currentBalance) saving 100% of remaining interest', () => {
    const result = calculateExtraAmortization({
      currentBalanceBrl: '25000.00',
      remainingTermMonths: 24,
      monthlyInterestRatePercent: '1.50',
      extraPaymentBrl: '25000.00',
      system: 'price',
      mode: 'reduce_term',
      effectiveDate: '2026-12-20',
    });

    expect(result.summary.isFullPayoff).toBe(true);
    expect(result.summary.postExtraBalanceBrl).toBe('0.00');
    expect(result.summary.monthsReduced).toBe(24);
    expect(result.summary.interestSavedBrl).toBe(result.baseline.totalInterestBrl);
    expect(result.recalculated.schedule).toEqual([]);
  });

  it('handles zero interest rate with zero interest saved', () => {
    const result = calculateExtraAmortization({
      currentBalanceBrl: '12000.00',
      remainingTermMonths: 12,
      monthlyInterestRatePercent: '0',
      extraPaymentBrl: '3000.00',
      system: 'sac',
      mode: 'reduce_term',
      effectiveDate: '2026-12-20',
    });

    expect(result.summary.interestSavedBrl).toBe('0.00');
    expect(result.summary.monthsReduced).toBe(3);
    expect(result.recalculated.termMonths).toBe(9);
  });

  it('rejects extra payment <= 0, extra payment > balance, and invalid calendar dates', () => {
    expect(() =>
      calculateExtraAmortization({
        currentBalanceBrl: '20000.00',
        remainingTermMonths: 24,
        monthlyInterestRatePercent: '1.50',
        extraPaymentBrl: '0.00',
        system: 'price',
        mode: 'reduce_term',
        effectiveDate: '2026-12-15',
      }),
    ).toThrow(DomainError);

    expect(() =>
      calculateExtraAmortization({
        currentBalanceBrl: '20000.00',
        remainingTermMonths: 24,
        monthlyInterestRatePercent: '1.50',
        extraPaymentBrl: '20000.01',
        system: 'price',
        mode: 'reduce_term',
        effectiveDate: '2026-12-15',
      }),
    ).toThrow(DomainError);

    expect(() =>
      calculateExtraAmortization({
        currentBalanceBrl: '20000.00',
        remainingTermMonths: 24,
        monthlyInterestRatePercent: '1.50',
        extraPaymentBrl: '5000.00',
        system: 'price',
        mode: 'reduce_term',
        effectiveDate: '2026-02-30',
      }),
    ).toThrow(DomainError);
  });
});
