import { describe, expect, it } from 'vitest';
import { sanitizeErrorMessage } from '@/infrastructure/db/env';
import { resolveHomologated3dAsset } from '@/engine3d/asset-manifest';
import {
  AddFavoriteBodySchema,
  CreateGarageExpenseSchema,
  CreateGarageOdometerSchema,
  CreateGarageRefuelSchema,
  CreateGarageServiceSchema,
  CreateGarageVehicleSchema,
  UpdateGarageVehicleSchema,
  computeGarageFuelAverages,
  computeGarageVehicleMetrics,
  computeNextServiceAlert,
  computeRefuelTotalCostCents,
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
    },
  );

  it('resolves homologated 3D asset strictly for Fiat Uno 1st gen and never substitutes others', () => {
    const uno2001 = resolveHomologated3dAsset({
      manufacturer: 'Fiat',
      model: 'Uno',
      versionName: 'Mille Smart 1.0',
      modelYear: 2001,
    });
    expect(uno2001?.assetId).toBe('fiat-uno-2001-bma-cc-by-4');

    const novoUno = resolveHomologated3dAsset({
      manufacturer: 'Fiat',
      model: 'Uno',
      versionName: 'Uno Way 1.4 Evo',
      modelYear: 2015,
    });
    expect(novoUno).toBeNull();

    const corolla = resolveHomologated3dAsset({
      manufacturer: 'Toyota',
      model: 'Corolla',
      versionName: 'XEi 2.0 Flex',
      modelYear: 2025,
    });
    expect(corolla).toBeNull();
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
