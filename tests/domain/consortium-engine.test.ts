import { describe, expect, it } from 'vitest';
import {
  CONSORTIUM_FORMULA_VERSION,
  calculateConsortium,
} from '@/modules/simulations/domain';
import { DomainError } from '@/shared/errors';

describe('ConsortiumEngine', () => {
  it('computes base scenario, embedded bid net credit reduction, and exact out-of-pocket accounting', () => {
    const result = calculateConsortium({
      creditAmountBrl: '100000.00',
      termMonths: 60,
      adminFeeTotalPercent: '15',
      reserveFundTotalPercent: '2',
      monthlyInsurancePercent: '0.05',
      ownBidBrl: '10000.00',
      embeddedBidBrl: '20000.00',
      bidMode: 'reduce_installment',
    });

    expect(result.meta.formulaVersion).toBe(CONSORTIUM_FORMULA_VERSION);
    expect(result.summary.totalCategoryValueBrl).toBe('117000.00');
    expect(result.summary.netCreditReceivedBrl).toBe('80000.00');
    expect(result.summary.totalBidBrl).toBe('30000.00');
    expect(result.summary.remainingDebtAfterBidBrl).toBe('87000.00');
    expect(result.summary.monthlyInsuranceBrl).toBe('50.00');
    expect(result.summary.totalInsuranceOutflowBrl).toBe('3000.00');
    // Out-of-pocket = ownBid (10k) + remainingDebt (87k) + insurance (3k) = 100k
    expect(result.summary.totalOutOfPocketBrl).toBe('100000.00');
    // Effective cost over net credit (80k) = 20k = admin (15k) + reserve (2k) + insurance (3k)
    expect(result.summary.effectiveCostOverNetCreditBrl).toBe('20000.00');
    expect(result.summary.effectiveCostOverNetCreditPercent).toBe('25.00');
    expect(result.summary.contemplationProbability).toBeNull();
    expect(result.summary.reindexingGuaranteed).toBe(false);
  });

  it('reduces remaining term and total monthly insurance when bidMode is reduce_term', () => {
    const result = calculateConsortium({
      creditAmountBrl: '100000.00',
      termMonths: 50,
      adminFeeTotalPercent: '10',
      reserveFundTotalPercent: '0',
      monthlyInsurancePercent: '0.10',
      ownBidBrl: '22000.00',
      embeddedBidBrl: '0.00',
      bidMode: 'reduce_term',
    });

    // Total debt = 110,000 -> base quota = 2,200/month; 22,000 bid removes exactly 10 months
    expect(result.summary.baseInstallmentWithoutInsuranceBrl).toBe('2200.00');
    expect(result.summary.postBidTermMonths).toBe(40);
    expect(result.summary.monthsReduced).toBe(10);
    expect(result.summary.totalInsuranceOutflowBrl).toBe('4000.00');
    expect(result.summary.totalOutOfPocketBrl).toBe('114000.00');
  });

  it('rejects bids exceeding total debt, embedded bid >= credit, and embedded bid exceeding contractual cap', () => {
    // Embedded bid == credit -> net credit would be 0
    expect(() =>
      calculateConsortium({
        creditAmountBrl: '80000.00',
        termMonths: 60,
        adminFeeTotalPercent: '15',
        embeddedBidBrl: '80000.00',
        bidMode: 'reduce_installment',
      }),
    ).toThrow(DomainError);

    // Embedded bid exceeds contractual cap
    expect(() =>
      calculateConsortium({
        creditAmountBrl: '80000.00',
        termMonths: 60,
        adminFeeTotalPercent: '15',
        embeddedBidBrl: '25000.00',
        maxEmbeddedBidPercent: '30',
        bidMode: 'reduce_installment',
      }),
    ).toThrow(DomainError);

    // Own bid + embedded bid > total category debt (80k * 1.15 = 92k)
    expect(() =>
      calculateConsortium({
        creditAmountBrl: '80000.00',
        termMonths: 60,
        adminFeeTotalPercent: '15',
        ownBidBrl: '80000.00',
        embeddedBidBrl: '15000.00',
        bidMode: 'reduce_term',
      }),
    ).toThrow(DomainError);
  });
});
