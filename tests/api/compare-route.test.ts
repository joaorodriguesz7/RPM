import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  CompareVehiclesResponse,
  MarketHistoryResponse,
  VehicleDetailResponse,
} from '@/shared/api-contracts';
import { DomainError, type ApiErrorEnvelope } from '@/shared/errors';

const getVehicleDetailMock = vi.fn<
  (rawId: string, requestId: string) => Promise<VehicleDetailResponse>
>();
const getVehicleHistoryMock = vi.fn<
  (
    rawId: string,
    rawQuery: Record<string, string | undefined>,
    requestId: string,
  ) => Promise<MarketHistoryResponse>
>();

vi.mock('@/modules/catalog/application/catalog-service', () => ({
  getCatalogService: () => ({
    getVehicleDetail: getVehicleDetailMock,
  }),
}));

vi.mock('@/modules/market/application/market-service', () => ({
  getMarketService: () => ({
    getVehicleHistory: getVehicleHistoryMock,
  }),
}));

import { GET as getCompare, POST as postCompare } from '@/app/api/v1/compare/route';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const ID_COROLLA = '11111111-1111-4111-8111-111111111111';
const ID_CIVIC = '22222222-2222-4222-8222-222222222222';
const ID_DOLPHIN_EV = '33333333-3333-4333-8333-333333333333';
const ID_ONIX = '44444444-4444-4444-8444-444444444444';
const ID_FIFTH = '55555555-5555-4555-8555-555555555555';
const ID_MISSING = '99999999-9999-4999-8999-999999999999';

function makePostRequest(
  body: unknown,
  headers: Record<string, string> = { 'content-type': 'application/json' },
): Request {
  return new Request('http://localhost/api/v1/compare', {
    method: 'POST',
    headers,
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

function createVehicleDetailFixture(
  id: string,
  requestId = 'req-fixture',
): VehicleDetailResponse | null {
  const generatedAt = '2026-12-15T12:00:00.000Z';

  if (id === ID_COROLLA) {
    return {
      data: {
        vehicle: {
          id: ID_COROLLA,
          canonicalKey: 'toyota::corolla::xei-2-0-flex-aut::2025::flex',
          manufacturer: 'Toyota',
          manufacturerSlug: 'toyota',
          model: 'Corolla',
          versionName: 'XEi 2.0 Flex Aut.',
          modelYear: 2025,
          isZeroKm: false,
          bodyType: 'Sedan',
          fuelType: 'flex',
          fipeCode: '002111-3',
          latestFipePriceBrl: '150000.00',
          latestFipeReferenceMonth: '2026-12',
          fipeStatus: 'verified',
          pbevUrbanKmL: '12.3',
          pbevHighwayKmL: '14.9',
          pbevEnergyMjKm: '1.60',
          pbevFuelLabel: 'gasoline',
          coverageTier: 'curated_complete',
          verifiedSpecsCount: 8,
          photoUrl: null,
          photoAttribution: null,
          generationCode: 'E210',
          market: 'BR',
          engineSummary: 'M20A-FKB · 1987 cm³ · naturally_aspirated · 175 cv',
          transmissionSummary: 'CVT 10 marchas',
        },
        specs: [
          {
            key: 'curb_weight_kg',
            label: 'Peso em ordem de marcha',
            group: 'dimensoes',
            value: '1405',
            unit: 'kg',
            fuel: null,
            methodology: 'ficha_tecnica_montadora',
            status: 'verified',
            evidence: [],
          },
          {
            key: 'power_cv',
            label: 'Potência máxima',
            group: 'motor',
            value: '175',
            unit: 'cv',
            fuel: 'ethanol',
            methodology: 'ficha_tecnica_montadora',
            status: 'verified',
            evidence: [],
          },
          {
            key: 'torque_kgfm',
            label: 'Torque máximo',
            group: 'motor',
            value: '21.3',
            unit: 'kgfm',
            fuel: 'ethanol',
            methodology: 'ficha_tecnica_montadora',
            status: 'verified',
            evidence: [],
          },
          {
            key: 'trunk_liters',
            label: 'Porta-malas',
            group: 'dimensoes',
            value: '470',
            unit: 'L',
            fuel: null,
            methodology: 'vda',
            status: 'verified',
            evidence: [],
          },
          {
            key: 'latin_ncap_rating',
            label: 'Avaliação Latin NCAP',
            group: 'seguranca',
            value: '5',
            unit: 'estrelas',
            fuel: null,
            methodology: 'LATIN_NCAP_2019',
            status: 'verified',
            evidence: [],
          },
        ],
        equipment: [
          {
            code: 'acc',
            name: 'Controle de cruzeiro adaptativo',
            category: 'adas',
            status: 'standard',
            notes: null,
            evidence: [],
          },
          {
            code: 'sunroof',
            name: 'Teto solar',
            category: 'conforto',
            status: 'absent',
            notes: null,
            evidence: [],
          },
          {
            code: 'wireless_charger',
            name: 'Carregador por indução',
            category: 'tecnologia',
            status: 'optional',
            notes: null,
            evidence: [],
          },
        ],
        consumption: [
          {
            fuel: 'gasoline',
            cycle: 'urban',
            value: '12.3',
            unit: 'km/l',
            methodology: 'inmetro_pbev_2025',
            referenceYear: 2025,
            pbeGradeCategory: 'B',
            pbeGradeGeneral: 'B',
            electricRangeKm: null,
            evidence: [],
          },
          {
            fuel: 'ethanol',
            cycle: 'urban',
            value: '8.6',
            unit: 'km/l',
            methodology: 'inmetro_pbev_2025',
            referenceYear: 2025,
            pbeGradeCategory: 'B',
            pbeGradeGeneral: 'B',
            electricRangeKm: null,
            evidence: [],
          },
          {
            fuel: 'gasoline',
            cycle: 'highway',
            value: '14.9',
            unit: 'km/l',
            methodology: 'inmetro_pbev_2025',
            referenceYear: 2025,
            pbeGradeCategory: 'B',
            pbeGradeGeneral: 'B',
            electricRangeKm: null,
            evidence: [],
          },
        ],
        coverage: {
          tier: 'curated_complete',
          verifiedFields: 8,
          unknownFields: 10,
          totalTrackedFields: 18,
          completenessPercent: 44.44,
        },
        provenanceSummary: [],
      },
      meta: {
        requestId,
        latestReferenceMonth: '2026-12',
        stale: false,
        generatedAt,
      },
    };
  }

  if (id === ID_CIVIC) {
    return {
      data: {
        vehicle: {
          id: ID_CIVIC,
          canonicalKey: 'honda::civic::touring-1-5-turbo::2025::gasoline',
          manufacturer: 'Honda',
          manufacturerSlug: 'honda',
          model: 'Civic',
          versionName: 'Touring 1.5 Turbo',
          modelYear: 2025,
          isZeroKm: false,
          bodyType: 'Sedan',
          fuelType: 'gasoline',
          fipeCode: '014098-8',
          latestFipePriceBrl: '175000.00',
          latestFipeReferenceMonth: '2026-12',
          fipeStatus: 'verified',
          pbevUrbanKmL: '11.8',
          pbevHighwayKmL: '14.5',
          pbevEnergyMjKm: '1.66',
          pbevFuelLabel: 'gasoline',
          coverageTier: 'curated_complete',
          verifiedSpecsCount: 8,
          photoUrl: null,
          photoAttribution: null,
          generationCode: 'FE',
          market: 'BR',
          engineSummary: 'L15B7 · 1498 cc · turbo · 173 cv',
          transmissionSummary: 'CVT',
        },
        specs: [
          {
            key: 'curb_weight_kg',
            label: 'Peso em ordem de marcha',
            group: 'dimensoes',
            value: '1329',
            unit: 'kg',
            fuel: null,
            methodology: 'ficha_tecnica_montadora',
            status: 'verified',
            evidence: [],
          },
          {
            key: 'power_cv_gasoline',
            label: 'Potência máxima (gasolina)',
            group: 'motor',
            value: '173',
            unit: 'cv',
            fuel: 'gasoline',
            methodology: 'ficha_tecnica_montadora',
            status: 'verified',
            evidence: [],
          },
          {
            key: 'torque_nm',
            label: 'Torque máximo',
            group: 'motor',
            value: '220',
            unit: 'Nm',
            fuel: 'gasoline',
            methodology: 'ficha_tecnica_montadora',
            status: 'verified',
            evidence: [],
          },
          {
            key: 'displacement_cc',
            label: 'Cilindrada',
            group: 'motor',
            value: '1498',
            unit: 'cm³',
            fuel: null,
            methodology: 'ficha_tecnica_montadora',
            status: 'verified',
            evidence: [],
          },
          {
            key: 'trunk_liters',
            label: 'Porta-malas',
            group: 'dimensoes',
            value: '470',
            unit: 'L',
            fuel: null,
            methodology: 'vda',
            status: 'verified',
            evidence: [],
          },
          {
            key: 'latin_ncap_rating',
            label: 'Avaliação Latin NCAP',
            group: 'seguranca',
            value: '5',
            unit: 'estrelas',
            fuel: null,
            methodology: 'LATIN_NCAP_2019',
            status: 'verified',
            evidence: [],
          },
        ],
        equipment: [
          {
            code: 'acc',
            name: 'Controle de cruzeiro adaptativo',
            category: 'adas',
            status: 'standard',
            notes: null,
            evidence: [],
          },
          {
            code: 'sunroof',
            name: 'Teto solar',
            category: 'conforto',
            status: 'standard',
            notes: null,
            evidence: [],
          },
        ],
        consumption: [
          {
            fuel: 'gasoline',
            cycle: 'urban',
            value: '11.8',
            unit: 'km/l',
            methodology: 'inmetro_pbev_2025',
            referenceYear: 2025,
            pbeGradeCategory: 'B',
            pbeGradeGeneral: 'B',
            electricRangeKm: null,
            evidence: [],
          },
          {
            fuel: 'gasoline',
            cycle: 'highway',
            value: '14.5',
            unit: 'km/l',
            methodology: 'inmetro_pbev_2025',
            referenceYear: 2025,
            pbeGradeCategory: 'B',
            pbeGradeGeneral: 'B',
            electricRangeKm: null,
            evidence: [],
          },
        ],
        coverage: {
          tier: 'curated_complete',
          verifiedFields: 8,
          unknownFields: 10,
          totalTrackedFields: 18,
          completenessPercent: 44.44,
        },
        provenanceSummary: [],
      },
      meta: {
        requestId,
        latestReferenceMonth: '2026-12',
        stale: false,
        generatedAt,
      },
    };
  }

  if (id === ID_DOLPHIN_EV) {
    return {
      data: {
        vehicle: {
          id: ID_DOLPHIN_EV,
          canonicalKey: 'byd::dolphin::gs-ev::2025::electric',
          manufacturer: 'BYD',
          manufacturerSlug: 'byd',
          model: 'Dolphin',
          versionName: 'Dolphin GS EV',
          modelYear: 2025,
          isZeroKm: false,
          bodyType: 'Hatch',
          fuelType: 'electric',
          fipeCode: '095007-6',
          latestFipePriceBrl: '150000.00',
          latestFipeReferenceMonth: '2026-12',
          fipeStatus: 'verified',
          pbevUrbanKmL: null,
          pbevHighwayKmL: null,
          pbevEnergyMjKm: '0.42',
          pbevFuelLabel: 'electric',
          coverageTier: 'curated_complete',
          verifiedSpecsCount: 6,
          photoUrl: null,
          photoAttribution: null,
          generationCode: 'EA1',
          market: 'BR',
          engineSummary: 'Elétrico dianteiro · 95 cv',
          transmissionSummary: 'SINGLE_SPEED',
        },
        specs: [
          {
            key: 'curb_weight_kg',
            label: 'Peso em ordem de marcha',
            group: 'dimensoes',
            value: '1405',
            unit: 'kg',
            fuel: null,
            methodology: 'ficha_tecnica_montadora',
            status: 'verified',
            evidence: [],
          },
          {
            key: 'torque_nm',
            label: 'Torque máximo',
            group: 'motor',
            value: '180',
            unit: 'Nm',
            fuel: 'electric',
            methodology: 'ficha_tecnica_montadora',
            status: 'verified',
            evidence: [],
          },
          {
            key: 'trunk_liters',
            label: 'Porta-malas',
            group: 'dimensoes',
            value: '345',
            unit: 'L',
            fuel: null,
            methodology: 'vda',
            status: 'verified',
            evidence: [],
          },
          {
            key: 'latin_ncap_rating',
            label: 'Avaliação Latin NCAP',
            group: 'seguranca',
            value: '5',
            unit: 'estrelas',
            fuel: null,
            methodology: 'LATIN_NCAP_2020',
            status: 'verified',
            evidence: [],
          },
        ],
        equipment: [
          {
            code: 'acc',
            name: 'Controle de cruzeiro adaptativo',
            category: 'adas',
            status: 'optional',
            notes: null,
            evidence: [],
          },
          {
            code: 'sunroof',
            name: 'Teto solar',
            category: 'conforto',
            status: 'absent',
            notes: null,
            evidence: [],
          },
        ],
        consumption: [
          {
            fuel: 'electric',
            cycle: 'urban',
            value: '14.5',
            unit: 'kWh/100km',
            methodology: 'inmetro_pbev_2025',
            referenceYear: 2025,
            pbeGradeCategory: 'A',
            pbeGradeGeneral: 'A',
            electricRangeKm: '291',
            evidence: [],
          },
          {
            fuel: 'electric',
            cycle: 'highway',
            value: '16.2',
            unit: 'kWh/100km',
            methodology: 'inmetro_pbev_2025',
            referenceYear: 2025,
            pbeGradeCategory: 'A',
            pbeGradeGeneral: 'A',
            electricRangeKm: '291',
            evidence: [],
          },
        ],
        coverage: {
          tier: 'curated_complete',
          verifiedFields: 6,
          unknownFields: 12,
          totalTrackedFields: 18,
          completenessPercent: 33.33,
        },
        provenanceSummary: [],
      },
      meta: {
        requestId,
        latestReferenceMonth: '2026-12',
        stale: false,
        generatedAt,
      },
    };
  }

  if (id === ID_ONIX) {
    return {
      data: {
        vehicle: {
          id: ID_ONIX,
          canonicalKey: 'chevrolet::onix::1-0-flex-mt::2025::flex',
          manufacturer: 'Chevrolet',
          manufacturerSlug: 'chevrolet',
          model: 'Onix',
          versionName: 'Onix 1.0 Flex MT',
          modelYear: 2025,
          isZeroKm: false,
          bodyType: 'Hatch',
          fuelType: 'flex',
          fipeCode: '004519-5',
          latestFipePriceBrl: '80000.00',
          latestFipeReferenceMonth: '2026-11',
          fipeStatus: 'verified',
          pbevUrbanKmL: '13.3',
          pbevHighwayKmL: '16.5',
          pbevEnergyMjKm: '1.46',
          pbevFuelLabel: 'gasoline',
          coverageTier: 'fipe_pbev',
          verifiedSpecsCount: 2,
          photoUrl: null,
          photoAttribution: null,
          generationCode: 'GEM',
          market: 'BR',
          engineSummary: 'CSS Prime 1.0 · 999 cm³ · naturally_aspirated · 80 cv',
          transmissionSummary: 'MANUAL 6 marchas',
        },
        specs: [
          {
            key: 'curb_weight_kg',
            label: 'Peso em ordem de marcha',
            group: 'dimensoes',
            value: '1040',
            unit: 'kg',
            fuel: null,
            methodology: 'ficha_tecnica_montadora',
            status: 'verified',
            evidence: [],
          },
        ],
        equipment: [],
        consumption: [
          {
            fuel: 'gasoline',
            cycle: 'urban',
            value: '13.3',
            unit: 'km/l',
            methodology: 'inmetro_pbev_2025',
            referenceYear: 2025,
            pbeGradeCategory: 'A',
            pbeGradeGeneral: 'A',
            electricRangeKm: null,
            evidence: [],
          },
        ],
        coverage: {
          tier: 'fipe_pbev',
          verifiedFields: 2,
          unknownFields: 16,
          totalTrackedFields: 18,
          completenessPercent: 11.11,
        },
        provenanceSummary: [],
      },
      meta: {
        requestId,
        latestReferenceMonth: '2026-11',
        stale: false,
        generatedAt,
      },
    };
  }

  return null;
}

function createMarketHistoryFixture(
  vehicleId: string,
  requestId = 'req-fixture',
): MarketHistoryResponse {
  const variationByVehicle: Record<string, string | null> = {
    [ID_COROLLA]: '-4.25',
    [ID_CIVIC]: '-2.10',
    [ID_DOLPHIN_EV]: '-6.50',
    [ID_ONIX]: null,
  };
  const variation = variationByVehicle[vehicleId] ?? null;

  return {
    data: {
      series: {
        vehicleId,
        identityLabel: `Vehicle ${vehicleId}`,
        fipeCode: '000000-0',
        modelYear: 2025,
        isZeroKm: false,
        fuelType: 'flex',
        currency: 'BRL',
        periodRequested: '1y',
        points:
          variation !== null
            ? [
                { referenceMonth: '2025-12', priceBrl: '100000.00', status: 'observed' },
                { referenceMonth: '2026-12', priceBrl: '95750.00', status: 'observed' },
              ]
            : [],
        observedCount: variation !== null ? 2 : 0,
        gapCount: 0,
        earliestObservedMonth: variation !== null ? '2025-12' : null,
        latestObservedMonth: variation !== null ? '2026-12' : null,
        latestPriceBrl: variation !== null ? '95750.00' : null,
        minObservedPriceBrl: variation !== null ? '95750.00' : null,
        minObservedMonth: variation !== null ? '2026-12' : null,
        maxObservedPriceBrl: variation !== null ? '100000.00' : null,
        maxObservedMonth: variation !== null ? '2025-12' : null,
        absoluteVariationBrl: variation !== null ? '-4250.00' : null,
        cumulativeVariationPercent: variation,
        evidence: [],
        disclaimer: 'Histórico FIPE de referência.',
      },
      databaseState: variation !== null ? 'ready' : 'empty',
    },
    meta: {
      requestId,
      latestReferenceMonth: '2026-12',
      stale: false,
      sourceWindowNote: 'Test fixture',
      generatedAt: '2026-12-15T12:00:00.000Z',
    },
  };
}

describe('GET & POST /api/v1/compare', () => {
  beforeEach(() => {
    getVehicleDetailMock.mockReset();
    getVehicleHistoryMock.mockReset();

    getVehicleDetailMock.mockImplementation(async (rawId, requestId) => {
      const found = createVehicleDetailFixture(rawId, requestId);
      if (!found) {
        throw new DomainError('NOT_FOUND', `Veículo não encontrado: ${rawId}`, 404);
      }
      return found;
    });

    getVehicleHistoryMock.mockImplementation(async (rawId, _query, requestId) =>
      createMarketHistoryFixture(rawId, requestId),
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('GET with 1 vehicle returns column derived ratios and engineAnalysis: null with public cache', async () => {
    const res = await getCompare(new Request(`http://localhost/api/v1/compare?ids=${ID_COROLLA}`));
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe(
      'public, s-maxage=300, stale-while-revalidate=3600',
    );
    expect(res.headers.get('x-request-id')).toMatch(UUID_REGEX);

    const body = (await res.json()) as CompareVehiclesResponse;
    expect(body.data.databaseState).toBe('ready');
    expect(body.data.vehicles).toHaveLength(1);
    expect(body.data.engineAnalysis).toBeNull();

    const col = body.data.vehicles[0]!;
    expect(col.weightToPowerKgPerCv).toBe('8.03'); // 1405 / 175
    expect(col.costPerCvBrl).toBe('857.14'); // 150000 / 175
    expect(col.specificPowerCvPerLiter).toBe('88.07'); // 175 / 1.987 (from engineSummary cm³)
    expect(col.specificTorqueNmPerLiter).toBe('105.12'); // 21.3 * 9.80665 / 1.987
    expect(col.yoy12mVariationPercent).toBe('-4.25');
    expect(body.meta.requestId).toBe(res.headers.get('x-request-id'));
  });

  it('GET with 2 vehicles populates engineAnalysis with kg/cv, cv/L, Nm/L, R$/cv derivedRows and globalWinner === null', async () => {
    const res = await getCompare(
      new Request(`http://localhost/api/v1/compare?ids=${ID_COROLLA},${ID_CIVIC}`),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe(
      'public, s-maxage=300, stale-while-revalidate=3600',
    );

    const body = (await res.json()) as CompareVehiclesResponse;
    expect(body.data.databaseState).toBe('ready');
    expect(body.data.vehicles).toHaveLength(2);
    expect(body.data.engineAnalysis).not.toBeNull();

    const analysis = body.data.engineAnalysis!;
    expect(analysis.globalWinner).toBeNull();
    expect(analysis.meta.engine).toBe('ComparisonEngine');
    expect(analysis.options.onlyDifferences).toBe(false);

    const w2p = analysis.derivedRows.find((r) => r.key === 'weight_to_power_kg_per_cv');
    expect(w2p?.comparability).toBe('comparable');
    expect(w2p?.cells.map((c) => c.value)).toEqual(['8.03', '7.68']); // 1329 / 173 = 7.68

    const specPower = analysis.derivedRows.find((r) => r.key === 'specific_power_cv_per_liter');
    expect(specPower?.comparability).toBe('comparable');
    expect(specPower?.cells.map((c) => c.value)).toEqual(['88.07', '115.49']); // 173 / 1.498

    const specTorque = analysis.derivedRows.find((r) => r.key === 'specific_torque_nm_per_liter');
    expect(specTorque?.comparability).toBe('comparable');
    expect(specTorque?.cells.map((c) => c.value)).toEqual(['105.12', '146.86']); // 220 / 1.498

    const costPerCv = analysis.derivedRows.find((r) => r.key === 'cost_per_cv_brl');
    expect(costPerCv?.comparability).toBe('comparable');
    expect(costPerCv?.cells.map((c) => c.value)).toEqual(['857.14', '1011.56']); // 175000 / 173

    // Equipment: wireless_charger is optional on Corolla and missing on Civic -> Civic MUST be 'unknown' (not 'absent')
    const chargerRow = analysis.equipmentRows.find((r) => r.key === 'wireless_charger');
    expect(chargerRow?.cells.map((c) => c.status)).toEqual(['optional', 'unknown']);

    // GET with onlyDifferences=true filters identical spec/equipment rows
    const diffRes = await getCompare(
      new Request(
        `http://localhost/api/v1/compare?ids=${ID_COROLLA},${ID_CIVIC}&onlyDifferences=true`,
      ),
    );
    expect(diffRes.status).toBe(200);
    const diffBody = (await diffRes.json()) as CompareVehiclesResponse;
    expect(diffBody.data.engineAnalysis?.options.onlyDifferences).toBe(true);
    expect(diffBody.data.engineAnalysis?.specRows.some((r) => r.key === 'trunk_liters')).toBe(
      false,
    );
    expect(diffBody.data.engineAnalysis?.equipmentRows.some((r) => r.key === 'acc')).toBe(false);
  });

  it('POST with 2 to 4 vehicles returns enriched engineAnalysis, respects onlyDifferences true/false, and always sends Cache-Control: no-store', async () => {
    // 2 vehicles with onlyDifferences: true hides identical trunk_liters (470 L) and identical acc ('standard')
    const resDiff = await postCompare(
      makePostRequest({
        ids: [ID_COROLLA, ID_CIVIC, ID_COROLLA], // deduplicates preserving order -> [Corolla, Civic]
        onlyDifferences: true,
      }),
    );
    expect(resDiff.status).toBe(200);
    expect(resDiff.headers.get('cache-control')).toBe('no-store');
    expect(resDiff.headers.get('x-request-id')).toMatch(UUID_REGEX);

    const diffBody = (await resDiff.json()) as CompareVehiclesResponse;
    expect(diffBody.data.vehicles.map((v) => v.detail.vehicle.id)).toEqual([ID_COROLLA, ID_CIVIC]);
    const diffAnalysis = diffBody.data.engineAnalysis!;
    expect(diffAnalysis.globalWinner).toBeNull();
    expect(diffAnalysis.options.onlyDifferences).toBe(true);
    expect(diffAnalysis.specRows.some((r) => r.key === 'trunk_liters')).toBe(false);
    expect(diffAnalysis.equipmentRows.some((r) => r.key === 'acc')).toBe(false);
    expect(diffAnalysis.equipmentRows.some((r) => r.key === 'sunroof')).toBe(true);
    expect(diffAnalysis.stats.specRowsTotal).toBeGreaterThan(diffAnalysis.stats.specRowsShown);

    // 4 vehicles with onlyDifferences: false keeps all rows and computes valid derived columns without inventing missing torque
    const resFour = await postCompare(
      makePostRequest({
        ids: [ID_COROLLA, ID_CIVIC, ID_DOLPHIN_EV, ID_ONIX],
        onlyDifferences: false,
      }),
    );
    expect(resFour.status).toBe(200);
    expect(resFour.headers.get('cache-control')).toBe('no-store');

    const fourBody = (await resFour.json()) as CompareVehiclesResponse;
    expect(fourBody.data.vehicles).toHaveLength(4);
    expect(fourBody.data.engineAnalysis?.versions).toHaveLength(4);
    expect(fourBody.data.engineAnalysis?.globalWinner).toBeNull();
    expect(fourBody.data.engineAnalysis?.specRows.some((r) => r.key === 'trunk_liters')).toBe(true);

    // Onix has engineSummary '999 cm³ ... 80 cv' and no torque spec -> specificPower computed, specificTorque null (never 0)
    const onixCol = fourBody.data.vehicles[3]!;
    expect(onixCol.weightToPowerKgPerCv).toBe('13.00');
    expect(onixCol.costPerCvBrl).toBe('1000.00');
    expect(onixCol.specificPowerCvPerLiter).toBe('80.08');
    expect(onixCol.specificTorqueNmPerLiter).toBeNull();
  });

  it('detects methodological incompatibility for EV (kWh/100km) vs Flex (km/l) and distinct Latin NCAP protocols', async () => {
    const res = await postCompare(
      makePostRequest({
        ids: [ID_COROLLA, ID_DOLPHIN_EV],
      }),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');

    const body = (await res.json()) as CompareVehiclesResponse;
    const analysis = body.data.engineAnalysis!;
    expect(analysis.globalWinner).toBeNull();

    // EV kWh/100km vs Flex gasoline km/l on pbev_consumption_urban & pbev_consumption_highway
    const urbanRow = analysis.specRows.find((r) => r.key === 'pbev_consumption_urban');
    expect(urbanRow).toBeDefined();
    expect(urbanRow?.comparability).toBe('incompatible_methodology');
    expect(urbanRow?.incompatibilityReasons).toEqual(
      expect.arrayContaining(['unit_mismatch', 'fuel_context_mismatch']),
    );
    expect(urbanRow?.absoluteSpread).toBeNull();
    expect(urbanRow?.relativeSpreadPercent).toBeNull();

    const highwayRow = analysis.specRows.find((r) => r.key === 'pbev_consumption_highway');
    expect(highwayRow?.comparability).toBe('incompatible_methodology');
    expect(highwayRow?.incompatibilityReasons).toEqual(
      expect.arrayContaining(['unit_mismatch', 'fuel_context_mismatch']),
    );

    // Distinct Latin NCAP protocol years (2019 vs 2020)
    const ncapRow = analysis.specRows.find((r) => r.key === 'latin_ncap_rating');
    expect(ncapRow?.comparability).toBe('incompatible_methodology');
    expect(ncapRow?.incompatibilityReasons).toEqual(['methodology_mismatch']);
    expect(ncapRow?.absoluteSpread).toBeNull();

    expect(analysis.stats.incompatibleSpecRowCount).toBeGreaterThanOrEqual(3);

    // EV derived displacement indicators must be not_applicable in engineAnalysis and null on column
    const evCol = body.data.vehicles[1]!;
    expect(evCol.weightToPowerKgPerCv).toBe('14.79'); // 1405 / 95 (power extracted from verified '95 cv')
    expect(evCol.costPerCvBrl).toBe('1578.95'); // 150000 / 95
    expect(evCol.specificPowerCvPerLiter).toBeNull();
    expect(evCol.specificTorqueNmPerLiter).toBeNull();

    const specPowerRow = analysis.derivedRows.find((r) => r.key === 'specific_power_cv_per_liter');
    expect(specPowerRow?.cells[1]?.status).toBe('not_applicable');
    expect(specPowerRow?.cells[1]?.value).toBeNull();
  });

  it('rejects unknown query/body fields, invalid JSON, wrong Content-Type, < 2 unique IDs on POST, > 4 IDs, and SQLi IDs', async () => {
    // 1. Unknown query param on GET -> 400
    const unknownQuery = await getCompare(
      new Request(`http://localhost/api/v1/compare?ids=${ID_COROLLA}&injected=1`),
    );
    expect(unknownQuery.status).toBe(400);
    expect(((await unknownQuery.json()) as ApiErrorEnvelope).error.code).toBe('VALIDATION_ERROR');

    // 2. Invalid onlyDifferences on GET -> 400
    const badOnlyDiff = await getCompare(
      new Request(`http://localhost/api/v1/compare?ids=${ID_COROLLA}&onlyDifferences=maybe`),
    );
    expect(badOnlyDiff.status).toBe(400);

    // 3. Unknown body property on POST (mass-assignment defense) -> 400
    const extraBodyField = await postCompare(
      makePostRequest({
        ids: [ID_COROLLA, ID_CIVIC],
        onlyDifferences: false,
        persistToDatabase: true,
      }),
    );
    expect(extraBodyField.status).toBe(400);
    expect(((await extraBodyField.json()) as ApiErrorEnvelope).error.code).toBe('VALIDATION_ERROR');

    // 4. Invalid JSON on POST -> 400
    const invalidJson = await postCompare(makePostRequest('{invalid json'));
    expect(invalidJson.status).toBe(400);
    expect(((await invalidJson.json()) as ApiErrorEnvelope).error.code).toBe('VALIDATION_ERROR');

    // 5. Wrong Content-Type on POST -> 415
    const wrongContentType = await postCompare(
      makePostRequest({ ids: [ID_COROLLA, ID_CIVIC] }, { 'content-type': 'text/plain' }),
    );
    expect(wrongContentType.status).toBe(415);

    // 6. < 2 unique IDs on POST (single ID and duplicate pair) -> 400
    const singleIdPost = await postCompare(makePostRequest({ ids: [ID_COROLLA] }));
    expect(singleIdPost.status).toBe(400);

    const duplicateOnlyPost = await postCompare(
      makePostRequest({ ids: [ID_COROLLA, ID_COROLLA] }),
    );
    expect(duplicateOnlyPost.status).toBe(400);
    expect(((await duplicateOnlyPost.json()) as ApiErrorEnvelope).error.code).toBe(
      'VALIDATION_ERROR',
    );

    // 7. > 4 IDs on POST and GET -> 400
    const fiveIdsPost = await postCompare(
      makePostRequest({ ids: [ID_COROLLA, ID_CIVIC, ID_DOLPHIN_EV, ID_ONIX, ID_FIFTH] }),
    );
    expect(fiveIdsPost.status).toBe(400);

    const fiveIdsGet = await getCompare(
      new Request(
        `http://localhost/api/v1/compare?ids=${ID_COROLLA},${ID_CIVIC},${ID_DOLPHIN_EV},${ID_ONIX},${ID_FIFTH}`,
      ),
    );
    expect(fiveIdsGet.status).toBe(400);

    // 8. SQLi / malformed vehicle IDs on GET and POST -> 400
    const sqliGet = await getCompare(
      new Request(`http://localhost/api/v1/compare?ids=${ID_COROLLA},bad;DROP%20TABLE%20users`),
    );
    expect(sqliGet.status).toBe(400);

    const sqliPost = await postCompare(
      makePostRequest({ ids: [ID_COROLLA, "1' OR '1'='1; DROP TABLE vehicle_versions;--"] }),
    );
    expect(sqliPost.status).toBe(400);
    expect(getVehicleDetailMock).not.toHaveBeenCalled();
  });

  it('rejects oversized POST body (> 8KB) with HTTP 413 PAYLOAD_TOO_LARGE', async () => {
    const oversizedPayload = JSON.stringify({
      ids: [ID_COROLLA, ID_CIVIC],
      padding: 'x'.repeat(9_000),
    });

    const res = await postCompare(makePostRequest(oversizedPayload));
    expect(res.status).toBe(413);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('x-request-id')).toMatch(UUID_REGEX);

    const json = (await res.json()) as {
      error: { code: string; message: string; requestId: string };
    };
    expect(json.error.code).toBe('PAYLOAD_TOO_LARGE');
    expect(json.error.requestId).toBe(res.headers.get('x-request-id'));
    expect(getVehicleDetailMock).not.toHaveBeenCalled();
  });

  it('handles DATABASE_URL ausente cleanly with HTTP 200, databaseState: not_configured, engineAnalysis: null, and no-store', async () => {
    getVehicleDetailMock.mockRejectedValue(
      new DomainError(
        'SERVICE_UNAVAILABLE',
        'Banco de dados não configurado neste ambiente (DATABASE_URL ausente).',
        503,
      ),
    );

    const getRes = await getCompare(
      new Request(`http://localhost/api/v1/compare?ids=${ID_COROLLA},${ID_CIVIC}`),
    );
    expect(getRes.status).toBe(200);
    expect(getRes.headers.get('cache-control')).toBe('no-store');
    const getBody = (await getRes.json()) as CompareVehiclesResponse;
    expect(getBody.data).toEqual({
      vehicles: [],
      engineAnalysis: null,
      databaseState: 'not_configured',
    });

    const postRes = await postCompare(makePostRequest({ ids: [ID_COROLLA, ID_CIVIC] }));
    expect(postRes.status).toBe(200);
    expect(postRes.headers.get('cache-control')).toBe('no-store');
    const postBody = (await postRes.json()) as CompareVehiclesResponse;
    expect(postBody.data).toEqual({
      vehicles: [],
      engineAnalysis: null,
      databaseState: 'not_configured',
    });
  });

  it('returns empty state when no vehicles match and sanitizes 500/503 responses without leaking credentials or stack traces', async () => {
    // Missing IDs -> 200 empty, no-store, engineAnalysis: null
    const emptyRes = await postCompare(makePostRequest({ ids: [ID_MISSING, ID_FIFTH] }));
    expect(emptyRes.status).toBe(200);
    expect(emptyRes.headers.get('cache-control')).toBe('no-store');
    const emptyBody = (await emptyRes.json()) as CompareVehiclesResponse;
    expect(emptyBody.data).toEqual({
      vehicles: [],
      engineAnalysis: null,
      databaseState: 'empty',
    });

    // Only 1 of 2 requested IDs exists -> 200 ready with 1 vehicle and engineAnalysis: null (never throws 422)
    const partialRes = await postCompare(makePostRequest({ ids: [ID_COROLLA, ID_MISSING] }));
    expect(partialRes.status).toBe(200);
    expect(partialRes.headers.get('cache-control')).toBe('no-store');
    const partialBody = (await partialRes.json()) as CompareVehiclesResponse;
    expect(partialBody.data.databaseState).toBe('ready');
    expect(partialBody.data.vehicles).toHaveLength(1);
    expect(partialBody.data.engineAnalysis).toBeNull();

    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const leakedSecret = 'postgresql://neondb_owner:SuperSecret99@ep-private-1.neon.tech/neondb';

    // 503 DomainError sanitized
    getVehicleDetailMock.mockRejectedValueOnce(
      new DomainError('SERVICE_UNAVAILABLE', `Connection refused to ${leakedSecret}`, 503),
    );
    const res503 = await postCompare(makePostRequest({ ids: [ID_COROLLA, ID_CIVIC] }));
    expect(res503.status).toBe(503);
    expect(res503.headers.get('cache-control')).toBe('no-store');
    const text503 = await res503.text();
    expect(text503).not.toContain('SuperSecret99');
    expect(text503).not.toContain('ep-private-1.neon.tech');
    expect(text503).not.toContain('at ');
    const json503 = JSON.parse(text503) as ApiErrorEnvelope;
    expect(json503.error.code).toBe('SERVICE_UNAVAILABLE');
    expect(json503.error.requestId).toMatch(UUID_REGEX);

    // Unexpected 500 Error sanitized
    getVehicleDetailMock.mockRejectedValueOnce(
      new Error(`Unhandled PG error on ${leakedSecret}`),
    );
    const res500 = await getCompare(
      new Request(`http://localhost/api/v1/compare?ids=${ID_COROLLA}`),
    );
    expect(res500.status).toBe(500);
    expect(res500.headers.get('cache-control')).toBe('no-store');
    const text500 = await res500.text();
    expect(text500).not.toContain('SuperSecret99');
    expect(text500).not.toContain('ep-private-1.neon.tech');
    expect(text500).not.toContain('Unhandled PG error');
    const json500 = JSON.parse(text500) as ApiErrorEnvelope;
    expect(json500.error.code).toBe('INTERNAL_ERROR');
    expect(json500.error.requestId).toMatch(UUID_REGEX);

    expect(consoleSpy).toHaveBeenCalled();
    const loggedText = JSON.stringify(consoleSpy.mock.calls);
    expect(loggedText).not.toContain('SuperSecret99');
  });

  it('rejects prototype-polluting query parameter keys (__proto__, constructor, prototype) on GET', async () => {
    for (const forbiddenKey of ['__proto__', 'constructor', 'prototype']) {
      const res = await getCompare(
        new Request(`http://localhost/api/v1/compare?ids=${ID_COROLLA}&${forbiddenKey}=1`),
      );
      expect(res.status).toBe(400);
      expect(res.headers.get('cache-control')).toBe('no-store');
      const body = (await res.json()) as ApiErrorEnvelope;
      expect(body.error.code).toBe('VALIDATION_ERROR');
    }
  });
});
