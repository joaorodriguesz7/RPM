import { describe, expect, it } from 'vitest';
import {
  COMPARISON_FORMULA_VERSION,
  compareVehicleVersions,
  type ComparableVehicleVersion,
} from '@/modules/comparison/domain';
import { DomainError } from '@/shared/errors';

const versionCombustion: ComparableVehicleVersion = {
  versionId: 'ver-corolla-2025',
  displayName: 'Toyota Corolla XEi 2.0 2025',
  manufacturer: 'Toyota',
  model: 'Corolla',
  modelYear: 2025,
  fuelType: 'flex',
  fipePrice: {
    valueBrl: '150000.00',
    referenceMonth: '2026-11',
    status: 'verified',
  },
  coreMetrics: {
    curbWeightKg: { value: '1405', unit: 'kg', status: 'verified' },
    power: { value: '175', unit: 'cv', fuelContext: 'ethanol', status: 'verified' },
    torque: { value: '21.3', unit: 'kgfm', fuelContext: 'ethanol', status: 'verified' },
    displacementCc: { value: '1987', unit: 'cc', status: 'verified' },
  },
  specs: [
    {
      key: 'trunk_volume',
      label: 'Porta-malas',
      group: 'dimensions',
      value: '470',
      unit: 'L',
      status: 'verified',
    },
    {
      key: 'consumption_urban',
      label: 'Consumo urbano',
      group: 'efficiency',
      value: '12.3',
      unit: 'km/l',
      fuelContext: 'gasoline',
      methodology: 'INMETRO_PBEV_2025',
      status: 'verified',
    },
    {
      key: 'latin_ncap_stars',
      label: 'Nota Latin NCAP',
      group: 'safety',
      value: '5',
      unit: 'estrelas',
      methodology: 'LATIN_NCAP_2019',
      status: 'verified',
    },
    {
      key: 'drag_coefficient',
      label: 'Coeficiente aerodinâmico',
      group: 'aerodynamics',
      value: '0.28',
      unit: 'Cx',
      status: 'stale',
    },
  ],
  equipment: [
    { key: 'acc', label: 'Controle de cruzeiro adaptativo', group: 'adas', status: 'standard' },
    { key: 'sunroof', label: 'Teto solar', group: 'comfort', status: 'absent' },
    { key: 'hud', label: 'Head-up display', group: 'tech', status: 'conflict' },
  ],
};

const versionElectric: ComparableVehicleVersion = {
  versionId: 'ver-byd-dolphin-2025',
  displayName: 'BYD Dolphin GS 2025',
  manufacturer: 'BYD',
  model: 'Dolphin',
  modelYear: 2025,
  fuelType: 'electric',
  fipePrice: {
    valueBrl: '150000.00',
    referenceMonth: '2026-11',
    status: 'verified',
  },
  coreMetrics: {
    curbWeightKg: { value: '1405', unit: 'kg', status: 'verified' },
    power: { value: '95', unit: 'cv', status: 'verified' },
    torque: { value: '180', unit: 'Nm', status: 'verified' },
    displacementCc: { value: null, unit: 'cc', status: 'not_applicable' },
  },
  specs: [
    {
      key: 'trunk_volume',
      label: 'Porta-malas',
      group: 'dimensions',
      value: '345',
      unit: 'L',
      status: 'verified',
    },
    {
      key: 'consumption_urban',
      label: 'Consumo urbano',
      group: 'efficiency',
      value: '14.5',
      unit: 'kWh/100km',
      fuelContext: 'electric',
      methodology: 'INMETRO_PBEV_2025',
      status: 'verified',
    },
    {
      key: 'latin_ncap_stars',
      label: 'Nota Latin NCAP',
      group: 'safety',
      value: '5',
      unit: 'estrelas',
      methodology: 'LATIN_NCAP_2020',
      status: 'verified',
    },
    {
      key: 'drag_coefficient',
      label: 'Coeficiente aerodinâmico',
      group: 'aerodynamics',
      value: null,
      unit: 'Cx',
      status: 'unknown',
    },
  ],
  equipment: [
    { key: 'acc', label: 'Controle de cruzeiro adaptativo', group: 'adas', status: 'optional' },
    { key: 'sunroof', label: 'Teto solar', group: 'comfort', status: 'absent' },
    { key: 'hud', label: 'Head-up display', group: 'tech', status: 'not_applicable' },
  ],
};

describe('ComparisonEngine', () => {
  it('flags incompatible consumption units/fuels and safety protocols without computing diffs, and never picks a global winner', () => {
    const result = compareVehicleVersions([versionCombustion, versionElectric]);

    expect(result.meta.formulaVersion).toBe(COMPARISON_FORMULA_VERSION);
    expect(result.globalWinner).toBeNull();

    // Compatible numeric spec computes exact spread and deltas
    const trunk = result.specRows.find((r) => r.key === 'trunk_volume');
    expect(trunk?.comparability).toBe('comparable');
    expect(trunk?.minValue).toBe('345.00');
    expect(trunk?.maxValue).toBe('470.00');
    expect(trunk?.absoluteSpread).toBe('125.00');
    expect(trunk?.relativeSpreadPercent).toBe('36.23');

    // Incompatible consumption unit (km/l vs kWh/100km) & fuel context
    const consumption = result.specRows.find((r) => r.key === 'consumption_urban');
    expect(consumption?.comparability).toBe('incompatible_methodology');
    expect(consumption?.incompatibilityReasons).toEqual(
      expect.arrayContaining(['unit_mismatch', 'fuel_context_mismatch']),
    );
    expect(consumption?.absoluteSpread).toBeNull();
    expect(consumption?.relativeSpreadPercent).toBeNull();

    // Incompatible safety protocol (LATIN_NCAP_2019 vs LATIN_NCAP_2020)
    const safety = result.specRows.find((r) => r.key === 'latin_ncap_stars');
    expect(safety?.comparability).toBe('incompatible_methodology');
    expect(safety?.incompatibilityReasons).toEqual(['methodology_mismatch']);
    expect(safety?.absoluteSpread).toBeNull();

    // Preserves stale and unknown states
    const drag = result.specRows.find((r) => r.key === 'drag_coefficient');
    expect(drag?.comparability).toBe('insufficient_data');
    expect(drag?.cells.map((c) => c.status)).toEqual(['stale', 'unknown']);

    // Derived indicators: kg/cv, cv/L, Nm/L, R$/cv
    const w2p = result.derivedRows.find((r) => r.key === 'weight_to_power_kg_per_cv');
    expect(w2p?.comparability).toBe('comparable');
    expect(w2p?.cells[0]?.value).toBe('8.03'); // 1405 / 175
    expect(w2p?.cells[1]?.value).toBe('14.79'); // 1405 / 95

    const specPower = result.derivedRows.find((r) => r.key === 'specific_power_cv_per_liter');
    expect(specPower?.cells[0]?.value).toBe('88.07'); // 175 / 1.987
    expect(specPower?.cells[1]?.status).toBe('not_applicable'); // EV has no displacement

    const specTorque = result.derivedRows.find((r) => r.key === 'specific_torque_nm_per_liter');
    // 21.3 kgfm * 9.80665 = 208.881645 Nm / 1.987 L = 105.12 Nm/L
    expect(specTorque?.cells[0]?.value).toBe('105.12');
    expect(specTorque?.cells[1]?.status).toBe('not_applicable');

    const costPerCv = result.derivedRows.find((r) => r.key === 'cost_per_cv_brl');
    expect(costPerCv?.cells[0]?.value).toBe('857.14'); // 150000 / 175
    expect(costPerCv?.cells[1]?.value).toBe('1578.95'); // 150000 / 95

    // Preserves all equipment statuses
    const acc = result.equipmentRows.find((r) => r.key === 'acc');
    expect(acc?.cells.map((c) => c.status)).toEqual(['standard', 'optional']);
    const hud = result.equipmentRows.find((r) => r.key === 'hud');
    expect(hud?.cells.map((c) => c.status)).toEqual(['conflict', 'not_applicable']);
  });

  it('filters identical rows when onlyDifferences is true', () => {
    const result = compareVehicleVersions([versionCombustion, versionElectric], {
      onlyDifferences: true,
    });

    // Sunroof is 'absent' on both -> hidden under onlyDifferences
    expect(result.equipmentRows.some((r) => r.key === 'sunroof')).toBe(false);
    expect(result.equipmentRows.some((r) => r.key === 'acc')).toBe(true);
    expect(result.stats.equipmentRowsTotal).toBe(3);
    expect(result.stats.equipmentRowsShown).toBe(2);
  });

  it('rejects fewer than 2 versions, more than 4 versions, and duplicate versionIds', () => {
    expect(() => compareVehicleVersions([versionCombustion])).toThrow(DomainError);
    expect(() => compareVehicleVersions([versionCombustion, versionCombustion])).toThrow(
      DomainError,
    );
    expect(() =>
      compareVehicleVersions([
        versionCombustion,
        versionElectric,
        { ...versionCombustion, versionId: 'v3' },
        { ...versionCombustion, versionId: 'v4' },
        { ...versionCombustion, versionId: 'v5' },
      ]),
    ).toThrow(DomainError);
  });
});
