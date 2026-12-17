import { describe, expect, it } from 'vitest';
import { sanitizeErrorMessage } from '@/infrastructure/db/env';
import { listHomologated3dAssets, resolveHomologated3dAsset } from '@/engine3d/asset-manifest';
import {
  ALLOWED_SAVED_SIMULATION_TYPES,
  AddFavoriteBodySchema,
  CreateGarageExpenseSchema,
  CreateGarageOdometerSchema,
  CreateGarageRefuelSchema,
  CreateGarageServiceSchema,
  CreateGarageVehicleSchema,
  CreateSavedComparisonSchema,
  CreateSavedSimulationSchema,
  MAX_SIMULATION_SNAPSHOT_JSON_CHARS,
  UpdateGarageVehicleSchema,
  computeGarageFuelAverages,
  computeGarageVehicleMetrics,
  computeNextServiceAlert,
  computeRefuelTotalCostCents,
  deduplicateVersionIds,
  formatCentsToBrlDecimal,
  parseBrlDecimalToCents,
  type GarageExpenseRecord,
  type GarageRefuelRecord,
  type GarageServiceRecord,
} from '@/modules/garage';
import {
  DUMMY_PASSWORD_HASH,
  RegisterRequestSchema,
  hashPassword,
  verifyPassword,
  verifyPasswordTimingSafe,
} from '@/modules/identity';

const SAMPLE_UUID = '11111111-1111-4111-8111-111111111111';
const SAMPLE_UUID_2 = '22222222-2222-4222-8222-222222222222';
const SAMPLE_UUID_3 = '33333333-3333-4333-8333-333333333333';
const SAMPLE_UUID_4 = '44444444-4444-4444-8444-444444444444';
const SAMPLE_UUID_5 = '55555555-5555-4555-8555-555555555555';

describe('Identity password hashing (scrypt + timingSafeEqual)', () => {
  it('hashes with scrypt$16384$8$1 format, unique 16-byte salts, and verifies correctly', async () => {
    const hashA = await hashPassword('MinhaSenhaForte#2026');
    const hashB = await hashPassword('MinhaSenhaForte#2026');

    expect(hashA).toMatch(/^scrypt\$16384\$8\$1\$[0-9a-f]{32}\$[0-9a-f]{128}$/);
    expect(hashB).toMatch(/^scrypt\$16384\$8\$1\$[0-9a-f]{32}\$[0-9a-f]{128}$/);
    expect(hashA).not.toBe(hashB);

    await expect(verifyPassword('MinhaSenhaForte#2026', hashA)).resolves.toBe(true);
    await expect(verifyPassword('MinhaSenhaForte#2026', hashB)).resolves.toBe(true);
    await expect(verifyPassword('SenhaErrada#2026', hashA)).resolves.toBe(false);
  });

  it('rejects tampered hashes, malformed encodings, and unknown parameters without throwing', async () => {
    const validHash = await hashPassword('TesteIntegridade99!');
    const parts = validHash.split('$');
    const tamperedHashBit = `${parts[0]}$${parts[1]}$${parts[2]}$${parts[3]}$${parts[4]}$${parts[5]!.slice(0, -2)}${parts[5]!.endsWith('00') ? 'ff' : '00'}`;
    const tamperedSalt = `${parts[0]}$${parts[1]}$${parts[2]}$${parts[3]}$${'ff'.repeat(16)}$${parts[5]}`;
    const tamperedScheme = validHash.replace(/^scrypt\$/, 'pbkdf2$');
    const truncated = validHash.slice(0, 40);

    await expect(verifyPassword('TesteIntegridade99!', tamperedHashBit)).resolves.toBe(false);
    await expect(verifyPassword('TesteIntegridade99!', tamperedSalt)).resolves.toBe(false);
    await expect(verifyPassword('TesteIntegridade99!', tamperedScheme)).resolves.toBe(false);
    await expect(verifyPassword('TesteIntegridade99!', truncated)).resolves.toBe(false);
    await expect(verifyPassword('', validHash)).resolves.toBe(false);
    await expect(verifyPassword('QualquerSenha123', DUMMY_PASSWORD_HASH)).resolves.toBe(false);
    await expect(verifyPasswordTimingSafe('QualquerSenha123', null)).resolves.toBe(false);
    await expect(verifyPasswordTimingSafe('QualquerSenha123', undefined)).resolves.toBe(false);
  });
});

describe('Garage monetary exact Decimal.js arithmetic', () => {
  it('converts canonical BRL strings to bigint centavos without IEEE-754 drift', () => {
    expect(parseBrlDecimalToCents('0')).toBe(0n);
    expect(parseBrlDecimalToCents('0.00')).toBe(0n);
    expect(parseBrlDecimalToCents('19.99')).toBe(1999n);
    expect(parseBrlDecimalToCents('0.29')).toBe(29n);
    expect(parseBrlDecimalToCents('125430.55')).toBe(12543055n);
    // 5.899 rounds HALF_UP to 5.90 (590 cents)
    expect(parseBrlDecimalToCents('5.899')).toBe(590n);
    expect(parseBrlDecimalToCents('5.895')).toBe(590n);
    expect(formatCentsToBrlDecimal(12543055n)).toBe('125430.55');
    expect(formatCentsToBrlDecimal(0n)).toBe('0.00');
  });

  it('computes exact refuel totalCostCents using Decimal.js multiplication when omitted', () => {
    // 37.455 * 5.89 = 220.60995 -> ROUND_HALF_UP => 220.61 => 22061n
    expect(computeRefuelTotalCostCents('37.455', '5.89')).toBe(22061n);
    // Explicit total overrides computed product
    expect(computeRefuelTotalCostCents('40.000', '5.89', '235.50')).toBe(23550n);
  });
});

describe('Garage real fuel consumption averages & next service alert', () => {
  function makeRefuel(
    id: string,
    overrides: Partial<GarageRefuelRecord> & {
      refuelDate: string;
      odometerKm: number;
      fuelType: string;
      quantity: string;
      quantityUnit: 'L' | 'kWh';
      fullTank: boolean;
    },
  ): GarageRefuelRecord {
    return {
      id,
      ownerId: 'owner-1',
      garageVehicleId: 'veh-1',
      unitPriceCents: 589n,
      totalCostCents: 20000n,
      createdAt: new Date(`${overrides.refuelDate}T12:00:00.000Z`),
      ...overrides,
    };
  }

  it('computes km/l and kWh/100km strictly separated by (fuelType, quantityUnit) and handles partial fills', () => {
    const refuels: GarageRefuelRecord[] = [
      // Gasolina: leading partial fill (ignored before first full tank)
      makeRefuel('r0', {
        refuelDate: '2026-01-01',
        odometerKm: 9800,
        fuelType: 'Gasolina',
        quantity: '15.000',
        quantityUnit: 'L',
        fullTank: false,
      }),
      // Gasolina: first full tank anchor at 10,000 km
      makeRefuel('r1', {
        refuelDate: '2026-01-05',
        odometerKm: 10000,
        fuelType: 'Gasolina',
        quantity: '40.000',
        quantityUnit: 'L',
        fullTank: true,
      }),
      // Gasolina: partial fill 15 L at 10,250 km
      makeRefuel('r2', {
        refuelDate: '2026-01-12',
        odometerKm: 10250,
        fuelType: 'Gasolina',
        quantity: '15.000',
        quantityUnit: 'L',
        fullTank: false,
      }),
      // Gasolina: full tank 25 L at 10,500 km -> 500 km / (15 + 25 = 40 L) = 12.50 km/l
      makeRefuel('r3', {
        refuelDate: '2026-01-20',
        odometerKm: 10500,
        fuelType: 'Gasolina',
        quantity: '25.000',
        quantityUnit: 'L',
        fullTank: true,
      }),
      // Etanol: anchor at 11,000 km -> full at 11,360 km with 40 L => 360 / 40 = 9.00 km/l
      makeRefuel('r4', {
        refuelDate: '2026-02-01',
        odometerKm: 11000,
        fuelType: 'Etanol',
        quantity: '42.000',
        quantityUnit: 'L',
        fullTank: true,
      }),
      makeRefuel('r5', {
        refuelDate: '2026-02-10',
        odometerKm: 11360,
        fuelType: 'Etanol',
        quantity: '40.000',
        quantityUnit: 'L',
        fullTank: true,
      }),
      // Electric kWh (PHEV/EV): anchor 12,000 km -> full 12,250 km with 37.500 kWh
      // => (37.5 / 250) * 100 = 15.00 kWh/100km
      makeRefuel('r6', {
        refuelDate: '2026-03-01',
        odometerKm: 12000,
        fuelType: 'Elétrico',
        quantity: '40.000',
        quantityUnit: 'kWh',
        fullTank: true,
      }),
      makeRefuel('r7', {
        refuelDate: '2026-03-08',
        odometerKm: 12250,
        fuelType: 'Elétrico',
        quantity: '37.500',
        quantityUnit: 'kWh',
        fullTank: true,
      }),
    ];

    const averages = computeGarageFuelAverages(refuels);
    expect(averages).toEqual([
      {
        fuelType: 'Etanol',
        unit: 'km/l',
        averageValue: '9.00',
        sampleIntervals: 1,
        totalDistanceKm: 360,
      },
      {
        fuelType: 'Gasolina',
        unit: 'km/l',
        averageValue: '12.50',
        sampleIntervals: 1,
        totalDistanceKm: 500,
      },
      {
        fuelType: 'Elétrico',
        unit: 'kWh/100km',
        averageValue: '15.00',
        sampleIntervals: 1,
        totalDistanceKm: 250,
      },
    ]);
  });

  it('strictly ignores non-increasing odometer intervals without crashing or corrupting averages', () => {
    const refuels: GarageRefuelRecord[] = [
      makeRefuel('r1', {
        refuelDate: '2026-04-01',
        odometerKm: 20000,
        fuelType: 'Gasolina',
        quantity: '40.000',
        quantityUnit: 'L',
        fullTank: true,
      }),
      // Invalid equal odometer -> ignored
      makeRefuel('r2', {
        refuelDate: '2026-04-05',
        odometerKm: 20000,
        fuelType: 'Gasolina',
        quantity: '10.000',
        quantityUnit: 'L',
        fullTank: true,
      }),
      // Invalid decreasing odometer -> ignored
      makeRefuel('r3', {
        refuelDate: '2026-04-06',
        odometerKm: 19500,
        fuelType: 'Gasolina',
        quantity: '30.000',
        quantityUnit: 'L',
        fullTank: true,
      }),
      // Valid next full tank at 20,400 km -> 400 / 32 = 12.50 km/l
      makeRefuel('r4', {
        refuelDate: '2026-04-12',
        odometerKm: 20400,
        fuelType: 'Gasolina',
        quantity: '32.000',
        quantityUnit: 'L',
        fullTank: true,
      }),
    ];

    const averages = computeGarageFuelAverages(refuels);
    expect(averages).toEqual([
      {
        fuelType: 'Gasolina',
        unit: 'km/l',
        averageValue: '12.50',
        sampleIntervals: 1,
        totalDistanceKm: 400,
      },
    ]);
  });

  it('resets active interval anchor when a flex vehicle alternates between Gasolina and Etanol (F-08)', () => {
    const refuels: GarageRefuelRecord[] = [
      // Gasolina anchor at 10,000 km
      makeRefuel('f1', {
        refuelDate: '2026-05-01',
        odometerKm: 10000,
        fuelType: 'Gasolina',
        quantity: '40.000',
        quantityUnit: 'L',
        fullTank: true,
      }),
      // Switch to Etanol at 10,500 km -> breaks Gasolina continuity!
      makeRefuel('f2', {
        refuelDate: '2026-05-08',
        odometerKm: 10500,
        fuelType: 'Etanol',
        quantity: '45.000',
        quantityUnit: 'L',
        fullTank: true,
      }),
      // Switch back to Gasolina at 11,000 km -> MUST start a new Gasolina anchor (NOT 1,000 km interval!)
      makeRefuel('f3', {
        refuelDate: '2026-05-15',
        odometerKm: 11000,
        fuelType: 'Gasolina',
        quantity: '40.000',
        quantityUnit: 'L',
        fullTank: true,
      }),
      // Consecutive Gasolina full tank at 11,480 km -> real 480 km / 40 L = 12.00 km/l
      makeRefuel('f4', {
        refuelDate: '2026-05-22',
        odometerKm: 11480,
        fuelType: 'Gasolina',
        quantity: '40.000',
        quantityUnit: 'L',
        fullTank: true,
      }),
    ];

    const averages = computeGarageFuelAverages(refuels);
    expect(averages).toEqual([
      {
        fuelType: 'Gasolina',
        unit: 'km/l',
        averageValue: '12.00',
        sampleIntervals: 1,
        totalDistanceKm: 480,
      },
    ]);
  });

  it('computes exact spend totals and nextServiceAlert remainingKm', () => {
    const services: GarageServiceRecord[] = [
      {
        id: 's1',
        ownerId: 'u1',
        garageVehicleId: 'v1',
        serviceDate: '2026-01-10',
        odometerKm: 40000,
        category: 'revisao',
        description: 'Revisão 40 mil km',
        costCents: 95050n,
        nextServiceDate: '2026-07-10',
        nextServiceKm: 50000,
        createdAt: new Date('2026-01-10T10:00:00Z'),
      },
      {
        id: 's2',
        ownerId: 'u1',
        garageVehicleId: 'v1',
        serviceDate: '2026-07-15',
        odometerKm: 50100,
        category: 'oleo',
        description: 'Troca de óleo e filtros',
        costCents: 42025n,
        nextServiceDate: '2027-01-15',
        nextServiceKm: 60000,
        createdAt: new Date('2026-07-15T10:00:00Z'),
      },
    ];
    const expenses: GarageExpenseRecord[] = [
      {
        id: 'e1',
        ownerId: 'u1',
        garageVehicleId: 'v1',
        expenseDate: '2026-02-01',
        category: 'ipva',
        description: 'IPVA anual',
        amountCents: 320000n,
        createdAt: new Date('2026-02-01T10:00:00Z'),
      },
    ];
    const refuels: GarageRefuelRecord[] = [
      makeRefuel('r1', {
        refuelDate: '2026-08-01',
        odometerKm: 52500,
        fuelType: 'Gasolina',
        quantity: '40.000',
        quantityUnit: 'L',
        totalCostCents: 23560n,
        fullTank: true,
      }),
    ];

    const metrics = computeGarageVehicleMetrics({
      services,
      refuels,
      expenses,
      currentOdometerKm: 52500,
    });

    expect(metrics.totalServicesCostBrl).toBe('1370.75');
    expect(metrics.totalRefuelsCostBrl).toBe('235.60');
    expect(metrics.totalExpensesCostBrl).toBe('3200.00');
    expect(metrics.totalTrackedSpendBrl).toBe('4806.35');
    expect(metrics.nextServiceAlert).toEqual({
      serviceDescription: 'Troca de óleo e filtros',
      nextServiceDate: '2027-01-15',
      nextServiceKm: 60000,
      remainingKm: 7500,
    });

    expect(computeNextServiceAlert([], 52500)).toBeNull();
  });
});

describe('Strict zero-PII & anti-mass-assignment Zod schemas', () => {
  const forbiddenPayloads = [
    { key: 'placa', value: 'ABC1D23' },
    { key: 'plate', value: 'ABC1D23' },
    { key: 'renavam', value: '00123456789' },
    { key: 'cpf', value: '123.456.789-00' },
    { key: 'ownerId', value: SAMPLE_UUID },
    { key: 'role', value: 'admin' },
  ] as const;

  it.each(forbiddenPayloads)(
    'strictly rejects unknown field "$key" across auth and garage body schemas',
    ({ key, value }) => {
      expect(
        RegisterRequestSchema.safeParse({
          name: 'Ana Silva',
          email: 'ana@example.com',
          password: 'PasswordForte123!',
          [key]: value,
        }).success,
      ).toBe(false);

      expect(
        CreateGarageVehicleSchema.safeParse({
          nickname: 'Meu Uno',
          [key]: value,
        }).success,
      ).toBe(false);

      expect(
        UpdateGarageVehicleSchema.safeParse({
          nickname: 'Meu Uno Atualizado',
          [key]: value,
        }).success,
      ).toBe(false);

      expect(
        CreateGarageServiceSchema.safeParse({
          serviceDate: '2026-10-01',
          category: 'oleo',
          description: 'Troca de óleo',
          costBrl: '350.00',
          [key]: value,
        }).success,
      ).toBe(false);

      expect(
        CreateGarageRefuelSchema.safeParse({
          refuelDate: '2026-10-01',
          odometerKm: 50000,
          fuelType: 'Gasolina',
          quantity: '40.000',
          unitPriceBrl: '5.89',
          [key]: value,
        }).success,
      ).toBe(false);

      expect(
        CreateGarageExpenseSchema.safeParse({
          expenseDate: '2026-10-01',
          category: 'insurance',
          amountBrl: '2400.00',
          [key]: value,
        }).success,
      ).toBe(false);

      expect(
        CreateGarageOdometerSchema.safeParse({
          recordedDate: '2026-10-01',
          odometerKm: 51000,
          [key]: value,
        }).success,
      ).toBe(false);

      expect(
        AddFavoriteBodySchema.safeParse({
          versionId: SAMPLE_UUID,
          [key]: value,
        }).success,
      ).toBe(false);

      expect(
        CreateSavedComparisonSchema.safeParse({
          title: 'Comparativo Urbano',
          versionIds: [SAMPLE_UUID, SAMPLE_UUID_2],
          onlyDifferences: true,
          [key]: value,
        }).success,
      ).toBe(false);

      expect(
        CreateSavedSimulationSchema.safeParse({
          simulationType: 'finance',
          formulaVersion: 'finance-v1.0',
          title: 'Financiamento 48x',
          versionId: SAMPLE_UUID,
          assumptionsSnapshot: { principalBrl: '100000.00', months: 48 },
          resultSummarySnapshot: { monthlyInstallmentBrl: '2890.10' },
          [key]: value,
        }).success,
      ).toBe(false);
    },
  );

  it('validates CreateSavedComparisonSchema bounds, uniqueness, and order-preserving deduplication', () => {
    expect(
      CreateSavedComparisonSchema.safeParse({
        title: '  Uno vs Corolla  ',
        versionIds: [SAMPLE_UUID, SAMPLE_UUID_2],
        onlyDifferences: true,
      }).success,
    ).toBe(true);

    expect(
      CreateSavedComparisonSchema.safeParse({
        versionIds: [SAMPLE_UUID, SAMPLE_UUID_2, SAMPLE_UUID_3, SAMPLE_UUID_4],
      }).success,
    ).toBe(true);

    // Fewer than 2 or more than 4 UUIDs rejected
    expect(CreateSavedComparisonSchema.safeParse({ versionIds: [SAMPLE_UUID] }).success).toBe(false);
    expect(
      CreateSavedComparisonSchema.safeParse({
        versionIds: [SAMPLE_UUID, SAMPLE_UUID_2, SAMPLE_UUID_3, SAMPLE_UUID_4, SAMPLE_UUID_5],
      }).success,
    ).toBe(false);

    // Duplicate-only list (even with mixed casing) resolves to < 2 unique UUIDs and is rejected
    expect(
      CreateSavedComparisonSchema.safeParse({
        versionIds: [SAMPLE_UUID, SAMPLE_UUID],
      }).success,
    ).toBe(false);
    expect(
      CreateSavedComparisonSchema.safeParse({
        versionIds: [SAMPLE_UUID.toUpperCase(), SAMPLE_UUID.toLowerCase()],
      }).success,
    ).toBe(false);

    // Blank title or oversized title rejected; null/omitted accepted
    expect(
      CreateSavedComparisonSchema.safeParse({
        title: '   ',
        versionIds: [SAMPLE_UUID, SAMPLE_UUID_2],
      }).success,
    ).toBe(false);
    expect(
      CreateSavedComparisonSchema.safeParse({
        title: 'a'.repeat(121),
        versionIds: [SAMPLE_UUID, SAMPLE_UUID_2],
      }).success,
    ).toBe(false);
    expect(
      CreateSavedComparisonSchema.safeParse({
        title: null,
        versionIds: [SAMPLE_UUID, SAMPLE_UUID_2],
      }).success,
    ).toBe(true);

    // Order-preserving deduplication
    expect(deduplicateVersionIds([SAMPLE_UUID_2, SAMPLE_UUID, SAMPLE_UUID_2.toUpperCase()])).toEqual([
      SAMPLE_UUID_2,
      SAMPLE_UUID,
    ]);
  });

  it('validates CreateSavedSimulationSchema types, snapshot size bounds, and prototype key safety', () => {
    for (const simulationType of ALLOWED_SAVED_SIMULATION_TYPES) {
      const parsed = CreateSavedSimulationSchema.safeParse({
        simulationType,
        formulaVersion: `${simulationType}-v1.0`,
        title: `Simulação ${simulationType}`,
        versionId: SAMPLE_UUID,
        assumptionsSnapshot: { input: 100 },
        resultSummarySnapshot: { output: 200 },
      });
      expect(parsed.success).toBe(true);
    }

    // Invalid simulation type rejected
    expect(
      CreateSavedSimulationSchema.safeParse({
        simulationType: 'crypto_lease',
        formulaVersion: 'v1',
        assumptionsSnapshot: {},
        resultSummarySnapshot: {},
      }).success,
    ).toBe(false);

    // Empty or oversized formulaVersion rejected
    expect(
      CreateSavedSimulationSchema.safeParse({
        simulationType: 'fuel',
        formulaVersion: '   ',
        assumptionsSnapshot: {},
        resultSummarySnapshot: {},
      }).success,
    ).toBe(false);
    expect(
      CreateSavedSimulationSchema.safeParse({
        simulationType: 'fuel',
        formulaVersion: 'v'.repeat(49),
        assumptionsSnapshot: {},
        resultSummarySnapshot: {},
      }).success,
    ).toBe(false);

    // Bounded snapshot size: exact 8192 allowed, 8193 rejected
    const overhead = '{"pad":""}'.length;
    const exactMaxSnapshot = { pad: 'x'.repeat(MAX_SIMULATION_SNAPSHOT_JSON_CHARS - overhead) };
    expect(JSON.stringify(exactMaxSnapshot).length).toBe(MAX_SIMULATION_SNAPSHOT_JSON_CHARS);
    expect(
      CreateSavedSimulationSchema.safeParse({
        simulationType: 'ownership',
        formulaVersion: 'tco-v1',
        assumptionsSnapshot: exactMaxSnapshot,
        resultSummarySnapshot: { totalBrl: '42000.00' },
      }).success,
    ).toBe(true);

    const oversizedSnapshot = { pad: 'x'.repeat(MAX_SIMULATION_SNAPSHOT_JSON_CHARS - overhead + 1) };
    expect(JSON.stringify(oversizedSnapshot).length).toBe(MAX_SIMULATION_SNAPSHOT_JSON_CHARS + 1);
    expect(
      CreateSavedSimulationSchema.safeParse({
        simulationType: 'ownership',
        formulaVersion: 'tco-v1',
        assumptionsSnapshot: oversizedSnapshot,
        resultSummarySnapshot: { totalBrl: '42000.00' },
      }).success,
    ).toBe(false);
    expect(
      CreateSavedSimulationSchema.safeParse({
        simulationType: 'ownership',
        formulaVersion: 'tco-v1',
        assumptionsSnapshot: { ok: true },
        resultSummarySnapshot: oversizedSnapshot,
      }).success,
    ).toBe(false);

    // Prototype-polluting keys inside snapshot rejected (top-level and nested)
    for (const rawJson of [
      '{"__proto__":{"polluted":true}}',
      '{"nested":{"constructor":{"prototype":{"polluted":true}}}}',
      '{"prototype":{"x":1}}',
    ]) {
      const pollutedSnapshot = JSON.parse(rawJson) as Record<string, unknown>;
      expect(
        CreateSavedSimulationSchema.safeParse({
          simulationType: 'depreciation',
          formulaVersion: 'dep-v1',
          assumptionsSnapshot: pollutedSnapshot,
          resultSummarySnapshot: { ok: true },
        }).success,
      ).toBe(false);
    }
  });

  it('resolves all 4 homologated CC BY 4.0 3D assets strictly by generation and never substitutes other models', () => {
    const manifestAssets = listHomologated3dAssets();
    expect(manifestAssets).toHaveLength(4);
    for (const asset of manifestAssets) {
      expect(asset.licenseId).toBe('CC-BY-4.0');
      expect(asset.checksumSha256).toMatch(/^[0-9a-f]{64}$/);
    }

    // 1. Fiat Uno 1st gen (Tipo 146 / Mille) vs Novo Uno (Projeto 327)
    const uno2001 = resolveHomologated3dAsset({
      manufacturer: 'Fiat',
      model: 'Uno',
      versionName: 'Mille Smart 1.0',
      modelYear: 2001,
    });
    expect(uno2001?.assetId).toBe('fiat-uno-2001-bma-cc-by-4');
    expect(uno2001?.author).toBe('B.M.A');

    const novoUno2015 = resolveHomologated3dAsset({
      manufacturer: 'Fiat',
      model: 'Uno',
      versionName: 'Uno Way 1.4 Evo',
      modelYear: 2015,
    });
    expect(novoUno2015).toBeNull();

    const novoUno2012Keyword = resolveHomologated3dAsset({
      manufacturer: 'Fiat',
      model: 'Uno',
      versionName: 'Vivace 1.0 Evo Flex',
      modelYear: 2012,
    });
    expect(novoUno2012Keyword).toBeNull();

    // 2. Honda Civic 5th gen (EG6, 1991–1995) vs Civic G10/G11 (2021)
    const civic1995 = resolveHomologated3dAsset({
      manufacturer: 'Honda',
      model: 'Civic',
      versionName: 'EX 1.6 16V',
      modelYear: 1995,
    });
    expect(civic1995?.assetId).toBe('honda-civic-eg6-rifdanzz-cc-by-4');
    expect(civic1995?.author).toBe('rifdanzz');

    const civic2021 = resolveHomologated3dAsset({
      manufacturer: 'Honda',
      model: 'Civic',
      versionName: 'Touring 1.5 Turbo',
      modelYear: 2021,
    });
    expect(civic2021).toBeNull();

    const civic1996 = resolveHomologated3dAsset({
      manufacturer: 'Honda',
      model: 'Civic',
      versionName: 'LX 1.6',
      modelYear: 1996,
    });
    expect(civic1996).toBeNull();

    // 3. Peugeot 208 2nd gen (CMP, 2020+) vs Peugeot 208 1st gen (2018)
    const peugeot208_2025 = resolveHomologated3dAsset({
      manufacturer: 'Peugeot',
      model: '208',
      versionName: 'GT Turbo 200 CVT',
      modelYear: 2025,
    });
    expect(peugeot208_2025?.assetId).toBe('peugeot-208-muha692-cc-by-4');
    expect(peugeot208_2025?.author).toBe('muha692');

    const peugeot208_2018 = resolveHomologated3dAsset({
      manufacturer: 'Peugeot',
      model: '208',
      versionName: 'Active Pack 1.2 Flex',
      modelYear: 2018,
    });
    expect(peugeot208_2018).toBeNull();

    // 4. Lamborghini Gallardo (1st gen Coupé)
    const gallardo = resolveHomologated3dAsset({
      manufacturer: 'Lamborghini',
      model: 'Gallardo',
      versionName: 'LP 560-4 Coupé 5.2 V10',
      modelYear: 2009,
    });
    expect(gallardo?.assetId).toBe('lamborghini-gallardo-alieeen-cc-by-4');
    expect(gallardo?.author).toBe('ALIEEEN');

    // Non-homologated models MUST return null (never substitute a generic mesh)
    const corolla = resolveHomologated3dAsset({
      manufacturer: 'Toyota',
      model: 'Corolla',
      versionName: 'XEi 2.0 Flex',
      modelYear: 2025,
    });
    expect(corolla).toBeNull();

    const onix = resolveHomologated3dAsset({
      manufacturer: 'Chevrolet',
      model: 'Onix',
      versionName: 'LTZ 1.0 Turbo Aut.',
      modelYear: 2025,
    });
    expect(onix).toBeNull();

    expect(resolveHomologated3dAsset(null)).toBeNull();
  });

  it('masks Bearer tokens, scrypt PHC hashes, and OAuth code_verifier in sanitizeErrorMessage (F-09c)', () => {
    const raw = new Error(
      'Auth failed Bearer eyJhbGciOi.secret.sig with hash scrypt$16384$8$1$aabbcc$ddeeff and code_verifier=pkceSecret999&refresh_token=tok123',
    );
    const sanitized = sanitizeErrorMessage(raw);
    expect(sanitized).toContain('Bearer ***');
    expect(sanitized).toContain('scrypt$***');
    expect(sanitized).toContain('code_verifier=***');
    expect(sanitized).toContain('refresh_token=***');
    expect(sanitized).not.toContain('eyJhbGciOi');
    expect(sanitized).not.toContain('aabbcc');
    expect(sanitized).not.toContain('pkceSecret999');
    expect(sanitized).not.toContain('tok123');
  });
});
