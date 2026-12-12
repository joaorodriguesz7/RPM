import { describe, expect, it } from 'vitest';
import {
  FUEL_FORMULA_VERSION,
  calculateFuelCost,
} from '@/modules/simulations/domain';
import { DomainError } from '@/shared/errors';

describe('FuelEngine', () => {
  it('calculates exact fuel consumption and cost in km/l for combustion vehicles', () => {
    const result = calculateFuelCost({
      distanceKm: '1200',
      consumptionValue: '12.5',
      consumptionUnit: 'km/l',
      energyPriceBrl: '6.25',
      fuelType: 'gasoline',
      cycleLabel: 'urban',
      periodLabel: 'monthly',
    });

    expect(result.meta.formulaVersion).toBe(FUEL_FORMULA_VERSION);
    expect(result.summary.energyConsumed).toBe('96.00');
    expect(result.summary.energyUnit).toBe('L');
    expect(result.summary.totalCostBrl).toBe('600.00');
    expect(result.summary.costPerKmBrl).toBe('0.50');
    expect(result.summary.costPerKmExactBrl).toBe('0.5000');
  });

  it('calculates exact energy consumption and cost in kWh/100km for electric vehicles', () => {
    const result = calculateFuelCost({
      distanceKm: '1500',
      consumptionValue: '16.0',
      consumptionUnit: 'kWh/100km',
      energyPriceBrl: '0.85',
      fuelType: 'electric',
      cycleLabel: 'combined',
    });

    expect(result.summary.energyConsumed).toBe('240.00');
    expect(result.summary.energyUnit).toBe('kWh');
    expect(result.summary.totalCostBrl).toBe('204.00');
    expect(result.summary.costPerKmBrl).toBe('0.14');
    expect(result.summary.costPerKmExactBrl).toBe('0.1360');
  });

  it('rejects missing consumption, zero consumption (division by zero), and negative inputs', () => {
    expect(() =>
      calculateFuelCost({
        distanceKm: '500',
        consumptionValue: null,
        consumptionUnit: 'km/l',
        energyPriceBrl: '6.00',
        fuelType: 'flex',
      }),
    ).toThrow(DomainError);

    expect(() =>
      calculateFuelCost({
        distanceKm: '500',
        consumptionValue: '0',
        consumptionUnit: 'km/l',
        energyPriceBrl: '6.00',
        fuelType: 'flex',
      }),
    ).toThrow(DomainError);

    expect(() =>
      calculateFuelCost({
        distanceKm: '-100',
        consumptionValue: '10',
        consumptionUnit: 'km/l',
        energyPriceBrl: '6.00',
        fuelType: 'gasoline',
      }),
    ).toThrow(DomainError);
  });

  it('prevents mixing electric vehicles with km/l or combustion fuels with kWh/100km', () => {
    expect(() =>
      calculateFuelCost({
        distanceKm: '500',
        consumptionValue: '15',
        consumptionUnit: 'km/l',
        energyPriceBrl: '0.90',
        fuelType: 'electric',
      }),
    ).toThrow(DomainError);

    expect(() =>
      calculateFuelCost({
        distanceKm: '500',
        consumptionValue: '15',
        consumptionUnit: 'kWh/100km',
        energyPriceBrl: '6.00',
        fuelType: 'diesel',
      }),
    ).toThrow(DomainError);
  });
});
