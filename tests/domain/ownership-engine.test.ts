import { describe, expect, it } from 'vitest';
import {
  OWNERSHIP_FORMULA_VERSION,
  calculateOwnershipCost,
} from '@/modules/simulations/domain';
import { DomainError } from '@/shared/errors';

describe('OwnershipEngine', () => {
  it('computes cashflow mode with explicit exclusions and never defaults omitted items', () => {
    const result = calculateOwnershipCost({
      periodMonths: 12,
      accountingMode: 'cashflow',
      acquisitionOutflowTotalBrl: '24000.00',
      fuelTotalBrl: '7200.00',
      maintenanceTotalBrl: '1800.00',
      insuranceTotalBrl: '3000.00',
      taxesAndIpvaTotalBrl: '0.00',
      totalDistanceKm: '12000',
    });

    expect(result.meta.formulaVersion).toBe(OWNERSHIP_FORMULA_VERSION);
    expect(result.summary.accountingMode).toBe('cashflow');
    expect(result.summary.totalCostBrl).toBe('36000.00');
    expect(result.summary.monthlyAverageCostBrl).toBe('3000.00');
    expect(result.summary.costPerKmBrl).toBe('3.00');
    expect(result.breakdown).toHaveLength(4);

    // Explicitly tracks excluded-by-mode, zero-value, and not-provided categories
    expect(result.excludedOrZeroItems).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          category: 'depreciation',
          reason: 'excluded_by_accounting_mode',
        }),
        expect.objectContaining({ category: 'taxes_ipva', reason: 'zero_value' }),
        expect.objectContaining({ category: 'parking_tolls', reason: 'not_provided' }),
      ]),
    );
  });

  it('computes economic mode cleanly with depreciation and financing interest', () => {
    const result = calculateOwnershipCost({
      periodMonths: 24,
      accountingMode: 'economic',
      depreciationTotalBrl: '14000.00',
      financingInterestTotalBrl: '6000.00',
      fuelTotalBrl: '12000.00',
      insuranceTotalBrl: '4000.00',
    });

    expect(result.summary.totalCostBrl).toBe('36000.00');
    expect(result.summary.monthlyAverageCostBrl).toBe('1500.00');
    expect(result.excludedOrZeroItems).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          category: 'acquisition_outflow',
          reason: 'excluded_by_accounting_mode',
        }),
      ]),
    );
  });

  it('forbids double counting purchase/financing and depreciation in either accountingMode', () => {
    expect(() =>
      calculateOwnershipCost({
        periodMonths: 12,
        accountingMode: 'cashflow',
        acquisitionOutflowTotalBrl: '24000.00',
        depreciationTotalBrl: '8000.00',
      }),
    ).toThrow(DomainError);

    expect(() =>
      calculateOwnershipCost({
        periodMonths: 12,
        accountingMode: 'economic',
        acquisitionOutflowTotalBrl: '24000.00',
        depreciationTotalBrl: '8000.00',
      }),
    ).toThrow(DomainError);
  });
});
