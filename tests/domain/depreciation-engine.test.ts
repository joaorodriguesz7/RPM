import { describe, expect, it } from 'vitest';
import {
  DEPRECIATION_FORMULA_VERSION,
  calculateDepreciation,
} from '@/modules/simulations/domain';
import { DomainError } from '@/shared/errors';

describe('DepreciationEngine', () => {
  it('preserves null gaps and calendar skips without filling zero, and computes observed stats accurately', () => {
    const result = calculateDepreciation({
      currency: 'BRL',
      identityLabel: 'Fiat Cronos Drive 1.3 2024',
      series: [
        { referenceMonth: '2026-01', priceBrl: '80000.00' },
        { referenceMonth: '2026-02', priceBrl: '78400.00' }, // -2.00% MoM
        { referenceMonth: '2026-03', priceBrl: null }, // explicit gap
        { referenceMonth: '2026-04', priceBrl: '76000.00' }, // after gap -> MoM must be null
        // 2026-05 omitted completely -> missingCalendarMonths must report 2026-05
        { referenceMonth: '2026-06', priceBrl: '72000.00' }, // after calendar skip -> MoM must be null
      ],
    });

    expect(result.meta.formulaVersion).toBe(DEPRECIATION_FORMULA_VERSION);
    expect(result.observed.available).toBe(true);
    expect(result.observed.observedPointCount).toBe(4);
    expect(result.observed.gapPointCount).toBe(1);
    expect(result.observed.missingCalendarMonths).toEqual(['2026-05']);
    expect(result.observed.cumulativeVariationPercent).toBe('-10.00');
    expect(result.observed.cumulativeDeltaBrl).toBe('-8000.00');
    expect(result.observed.maxObserved).toEqual({
      referenceMonth: '2026-01',
      priceBrl: '80000.00',
    });
    expect(result.observed.minObserved).toEqual({
      referenceMonth: '2026-06',
      priceBrl: '72000.00',
    });
    expect(result.observed.averageMonthlySimpleVariationPercent).toBe('-2.0000');
    expect(result.observed.elapsedCalendarMonths).toBe(5);
    expect(result.observed.compoundMonthlyVariationPercent).toBe('-2.0852');

    // Verify gap integrity
    expect(result.points[2]).toEqual({
      referenceMonth: '2026-03',
      priceBrl: null,
      status: 'gap',
      momVariationPercent: null,
      momDeltaBrl: null,
      cumulativeVariationPercent: null,
    });
    expect(result.points[3]?.momVariationPercent).toBeNull();
    expect(result.points[4]?.momVariationPercent).toBeNull();
    expect(result.hypotheticalScenario).toBeNull();
  });

  it('returns explicit unavailable states for empty, all-null, and single-point series without division by zero', () => {
    const empty = calculateDepreciation({ currency: 'BRL', series: [] });
    expect(empty.observed.available).toBe(false);
    expect(empty.observed.unavailableReason).toBe('EMPTY_SERIES');
    expect(empty.observed.cumulativeVariationPercent).toBeNull();

    const allNull = calculateDepreciation({
      currency: 'BRL',
      series: [
        { referenceMonth: '2026-01', priceBrl: null },
        { referenceMonth: '2026-02', priceBrl: null },
      ],
    });
    expect(allNull.observed.available).toBe(false);
    expect(allNull.observed.unavailableReason).toBe('NO_VALID_QUOTES');

    const single = calculateDepreciation({
      currency: 'BRL',
      series: [{ referenceMonth: '2026-01', priceBrl: '50000.00' }],
    });
    expect(single.observed.available).toBe(false);
    expect(single.observed.unavailableReason).toBe('SINGLE_OBSERVED_POINT');
    expect(single.observed.firstObserved?.priceBrl).toBe('50000.00');
    expect(single.observed.cumulativeVariationPercent).toBeNull();
  });

  it('strictly separates hypothetical scenario projection from observed series', () => {
    const result = calculateDepreciation({
      currency: 'BRL',
      series: [
        { referenceMonth: '2026-01', priceBrl: '100000.00' },
        { referenceMonth: '2026-02', priceBrl: '99000.00' },
      ],
      hypotheticalScenario: {
        monthlyRatePercent: '-1.0',
        horizonMonths: 2,
      },
    });

    expect(result.observed.observedPointCount).toBe(2);
    expect(result.hypotheticalScenario?.kind).toBe('hypothetical_scenario_not_observed');
    expect(result.hypotheticalScenario?.available).toBe(true);
    expect(result.hypotheticalScenario?.points).toEqual([
      { monthOffset: 1, referenceMonth: '2026-03', projectedPriceBrl: '98010.00' },
      { monthOffset: 2, referenceMonth: '2026-04', projectedPriceBrl: '97029.90' },
    ]);
  });

  it('rejects zero/negative observed prices and unsorted/duplicate months', () => {
    expect(() =>
      calculateDepreciation({
        currency: 'BRL',
        series: [{ referenceMonth: '2026-01', priceBrl: '0.00' }],
      }),
    ).toThrow(DomainError);

    expect(() =>
      calculateDepreciation({
        currency: 'BRL',
        series: [
          { referenceMonth: '2026-02', priceBrl: '50000.00' },
          { referenceMonth: '2026-01', priceBrl: '51000.00' },
        ],
      }),
    ).toThrow(DomainError);
  });
});
