import { afterEach, describe, expect, it, vi } from 'vitest';
import { GET as getCatalog } from '@/app/api/v1/catalog/route';
import { GET as getCompare } from '@/app/api/v1/compare/route';
import { GET as getMarketHistory } from '@/app/api/v1/market/[id]/history/route';
import { GET as getMarketRankings } from '@/app/api/v1/market/rankings/route';
import { GET as getVehicleDetail } from '@/app/api/v1/vehicles/[id]/route';
import {
  createCatalogService,
  setCatalogServiceForTesting,
} from '@/modules/catalog/application/catalog-service';
import {
  encodeCatalogCursor,
  type CatalogRepository,
} from '@/modules/catalog/domain/catalog-contracts';
import { tokenizeCatalogSearchQuery } from '@/modules/catalog/infrastructure/drizzle-catalog-repository';
import {
  createMarketService,
  setMarketServiceForTesting,
} from '@/modules/market/application/market-service';
import type { MarketRepository } from '@/modules/market/domain/market-contracts';
import type {
  CatalogListResponse,
  CompareVehiclesResponse,
  MarketHistoryResponse,
  MarketRankingsResponse,
  VehicleDetailResponse,
} from '@/shared/api-contracts';
import { DomainError, type ApiErrorEnvelope } from '@/shared/errors';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SAMPLE_VEHICLE_ID = '11111111-1111-4111-8111-111111111111';
const SECOND_VEHICLE_ID = '33333333-3333-4333-8333-333333333333';
const MISSING_VEHICLE_ID = '22222222-2222-4222-8222-222222222222';

function createStubCatalogRepo(): CatalogRepository {
  return {
    async listVehicles(params) {
      return {
        items: [
          {
            id: SAMPLE_VEHICLE_ID,
            canonicalKey: 'honda::city::city-sedan-lx-1-5-flex-16v-4p-aut::2026::flex',
            manufacturer: 'Honda',
            manufacturerSlug: 'honda',
            model: 'City',
            versionName: 'City Sedan LX 1.5 Flex 16V 4p Aut.',
            modelYear: 2026,
            isZeroKm: false,
            bodyType: 'Sedan',
            fuelType: 'flex',
            fipeCode: '014109-7',
            latestFipePriceBrl: '119500.00',
            latestFipeReferenceMonth: '2026-12',
            fipeStatus: 'verified',
            pbevUrbanKmL: '12.8',
            pbevHighwayKmL: '15.5',
            pbevEnergyMjKm: '1.53',
            pbevFuelLabel: 'gasoline',
            coverageTier: 'fipe_pbev',
            verifiedSpecsCount: 3,
            photoUrl: null,
            photoAttribution: null,
          },
        ],
        facets: {
          manufacturers: [{ name: 'Honda', slug: 'honda', count: 1 }],
          bodyTypes: [{ name: 'Sedan', count: 1 }],
          fuels: [{ name: 'flex', count: 1 }],
          yearRange: { min: 2026, max: 2026 },
        },
        totalMatched: 2,
        hasMore: params.offset === 0 && params.limit === 1,
        latestReferenceMonth: '2026-12',
      };
    },
    async getVehicleDetail(idOrKey) {
      if (idOrKey === SECOND_VEHICLE_ID) {
        return {
          vehicle: {
            id: SECOND_VEHICLE_ID,
            canonicalKey: 'chevrolet::onix::onix-hatch-1-0-12v-flex-5p-mec::2025::flex',
            manufacturer: 'Chevrolet',
            manufacturerSlug: 'chevrolet',
            model: 'Onix',
            versionName: 'Onix Hatch 1.0 12V Flex 5p Mec.',
            modelYear: 2025,
            isZeroKm: false,
            bodyType: 'Hatch',
            fuelType: 'flex',
            fipeCode: '004519-5',
            latestFipePriceBrl: '80000.00',
            latestFipeReferenceMonth: '2026-12',
            fipeStatus: 'verified',
            pbevUrbanKmL: '13.3',
            pbevHighwayKmL: '16.5',
            pbevEnergyMjKm: '1.46',
            pbevFuelLabel: 'gasoline',
            coverageTier: 'curated_complete',
            verifiedSpecsCount: 6,
            photoUrl: null,
            photoAttribution: null,
            generationCode: 'FIPE-004519-5',
            market: 'BR',
            engineSummary: 'CSS Prime 1.0 · 999 cm³ · naturally_aspirated · 80 cv',
            transmissionSummary: 'MANUAL 6 marchas',
          },
          specs: [
            {
              key: 'power_cv',
              label: 'Potência máxima',
              group: 'motor',
              value: '80',
              unit: 'cv',
              fuel: 'ethanol',
              methodology: 'ficha_tecnica_montadora',
              status: 'verified',
              evidence: [],
            },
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
          consumption: [],
          provenanceSummary: [],
          latestReferenceMonth: '2026-12',
        };
      }
      if (idOrKey !== SAMPLE_VEHICLE_ID) return null;
      return {
        vehicle: {
          id: SAMPLE_VEHICLE_ID,
          canonicalKey: 'honda::city::city-sedan-lx-1-5-flex-16v-4p-aut::2026::flex',
          manufacturer: 'Honda',
          manufacturerSlug: 'honda',
          model: 'City',
          versionName: 'City Sedan LX 1.5 Flex 16V 4p Aut.',
          modelYear: 2026,
          isZeroKm: false,
          bodyType: 'Sedan',
          fuelType: 'flex',
          fipeCode: '014109-7',
          latestFipePriceBrl: '119500.00',
          latestFipeReferenceMonth: '2026-12',
          fipeStatus: 'verified',
          pbevUrbanKmL: '12.8',
          pbevHighwayKmL: '15.5',
          pbevEnergyMjKm: '1.53',
          pbevFuelLabel: 'gasoline',
          coverageTier: 'fipe_pbev',
          verifiedSpecsCount: 1,
          photoUrl: null,
          photoAttribution: null,
          generationCode: 'FIPE-014109-7',
          market: 'BR',
          engineSummary: null,
          transmissionSummary: 'CVT',
        },
        specs: [
          {
            key: 'pbev_energy_mj_km',
            label: 'Consumo energético (Inmetro PBEV)',
            group: 'consumo',
            value: '1.53',
            unit: 'MJ/km',
            fuel: 'flex',
            methodology: 'inmetro_pbev_2026',
            status: 'verified',
            evidence: [],
          },
        ],
        equipment: [
          {
            code: 'air_conditioning',
            name: 'Ar-condicionado',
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
            value: '12.8',
            unit: 'km/l',
            methodology: 'inmetro_pbev_2026',
            referenceYear: 2026,
            pbeGradeCategory: 'C',
            pbeGradeGeneral: 'C',
            electricRangeKm: null,
            evidence: [],
          },
        ],
        provenanceSummary: [],
        latestReferenceMonth: '2026-12',
      };
    },
  };
}

function createStubMarketRepo(): MarketRepository {
  return {
    async getVehicleMarketHistory(idOrKey) {
      if (idOrKey !== SAMPLE_VEHICLE_ID) return null;
      return {
        vehicleId: SAMPLE_VEHICLE_ID,
        identityLabel: 'Honda City Sedan LX 1.5 Flex 16V 4p Aut. (2026)',
        fipeCode: '014109-7',
        modelYear: 2026,
        isZeroKm: false,
        fuelType: 'flex',
        // Deliberate gap in 2026-10 to test explicit null gap preservation
        observedPoints: [
          { referenceMonth: '2026-09', priceBrl: '125000.00' },
          { referenceMonth: '2026-11', priceBrl: '121000.00' },
          { referenceMonth: '2026-12', priceBrl: '119500.00' },
        ],
        evidence: [
          {
            sourceId: 'fipex-api-v1',
            sourceName: 'fipeX API v1',
            sourceTier: 'intermediary',
            originalSourceId: 'fipe-official',
            url: 'https://api.fipex.com.br/v1/prices/history',
            licenseId: 'CC0-1.0',
            retrievedAt: '2026-12-12T00:00:00.000Z',
          },
        ],
        latestReferenceMonth: '2026-12',
        sourceWindowNote: 'Janela quente Neon PostgreSQL (36 meses).',
      };
    },
    async getMarketRankings() {
      return {
        items: [
          {
            rank: 1,
            vehicleId: SAMPLE_VEHICLE_ID,
            identityLabel: 'Honda City Sedan LX 1.5 Flex 16V 4p Aut. (2026)',
            manufacturer: 'Honda',
            model: 'City',
            versionName: 'City Sedan LX 1.5 Flex 16V 4p Aut.',
            modelYear: 2026,
            isZeroKm: false,
            fuelType: 'flex',
            fipeCode: '014109-7',
            currentPriceBrl: '119500.00',
            referenceMonth: '2026-12',
            baselinePriceBrl: '125000.00',
            baselineMonth: '2025-12',
            absoluteChangeBrl: '-5500.00',
            percentChange: '-4.40',
          },
        ],
        evaluatedCount: 42,
        totalActiveCatalogCount: 100,
        referenceMonth: '2026-12',
        baselineMonth: '2025-12',
      };
    },
  };
}

describe('HTTP v1 Catalog & Market Route Handlers', () => {
  const originalDatabaseUrl = process.env.DATABASE_URL;

  afterEach(() => {
    setCatalogServiceForTesting(null);
    setMarketServiceForTesting(null);
    vi.restoreAllMocks();
    if (originalDatabaseUrl === undefined) {
      delete process.env.DATABASE_URL;
    } else {
      process.env.DATABASE_URL = originalDatabaseUrl;
    }
  });

  it('returns honest not_configured responses with Cache-Control: no-store when DATABASE_URL is absent', async () => {
    delete process.env.DATABASE_URL;

    const catalogRes = await getCatalog(new Request('http://localhost/api/v1/catalog'));
    expect(catalogRes.status).toBe(200);
    expect(catalogRes.headers.get('cache-control')).toBe('no-store');
    expect(catalogRes.headers.get('x-request-id')).toMatch(UUID_REGEX);
    const catalogBody = (await catalogRes.json()) as CatalogListResponse;
    expect(catalogBody.data.databaseState).toBe('not_configured');
    expect(catalogBody.data.items).toEqual([]);

    const rankingsRes = await getMarketRankings(
      new Request('http://localhost/api/v1/market/rankings?metric=top_depreciation&period=1y'),
    );
    expect(rankingsRes.status).toBe(200);
    expect(rankingsRes.headers.get('cache-control')).toBe('no-store');
    const rankingsBody = (await rankingsRes.json()) as MarketRankingsResponse;
    expect(rankingsBody.data.databaseState).toBe('not_configured');
    expect(rankingsBody.data.items).toEqual([]);
    expect(rankingsBody.data.universe.evaluatedCount).toBe(0);

    const detailRes = await getVehicleDetail(
      new Request(`http://localhost/api/v1/vehicles/${SAMPLE_VEHICLE_ID}`),
      { params: Promise.resolve({ id: SAMPLE_VEHICLE_ID }) },
    );
    expect(detailRes.status).toBe(503);
    expect(detailRes.headers.get('cache-control')).toBe('no-store');
    const detailErr = (await detailRes.json()) as ApiErrorEnvelope;
    expect(detailErr.error.code).toBe('SERVICE_UNAVAILABLE');

    const histRes = await getMarketHistory(
      new Request(`http://localhost/api/v1/market/${SAMPLE_VEHICLE_ID}/history?period=1y`),
      { params: Promise.resolve({ id: SAMPLE_VEHICLE_ID }) },
    );
    expect(histRes.status).toBe(503);
    expect(histRes.headers.get('cache-control')).toBe('no-store');
  });

  it('rejects SQLi sort attempts, oversized limits, invalid cursors, and invalid periods with 400', async () => {
    setCatalogServiceForTesting(
      createCatalogService({
        repository: createStubCatalogRepo(),
        isDbConfigured: () => true,
      }),
    );
    setMarketServiceForTesting(
      createMarketService({
        repository: createStubMarketRepo(),
        isDbConfigured: () => true,
      }),
    );

    // 1. Arbitrary SQLi sort string
    const sqliSort = await getCatalog(
      new Request('http://localhost/api/v1/catalog?sort=name_asc;DROP+TABLE+users'),
    );
    expect(sqliSort.status).toBe(400);
    expect(((await sqliSort.json()) as ApiErrorEnvelope).error.code).toBe('VALIDATION_ERROR');

    // 2. Limit > 50
    const badLimit = await getCatalog(new Request('http://localhost/api/v1/catalog?limit=100'));
    expect(badLimit.status).toBe(400);

    // 3. Corrupted opaque cursor
    const badCursor = await getCatalog(
      new Request('http://localhost/api/v1/catalog?cursor=!!!not-base64url!!!'),
    );
    expect(badCursor.status).toBe(400);

    // 4. Cursor with mismatched sort criterion
    const mismatchedCursor = encodeCatalogCursor(20, 'fipe_desc');
    const wrongSortCursor = await getCatalog(
      new Request(`http://localhost/api/v1/catalog?sort=name_asc&cursor=${mismatchedCursor}`),
    );
    expect(wrongSortCursor.status).toBe(400);

    // 5. Invalid history period
    const badPeriod = await getMarketHistory(
      new Request(`http://localhost/api/v1/market/${SAMPLE_VEHICLE_ID}/history?period=99y`),
      { params: Promise.resolve({ id: SAMPLE_VEHICLE_ID }) },
    );
    expect(badPeriod.status).toBe(400);

    // 6. Invalid ranking metric / period
    const badRanking = await getMarketRankings(
      new Request('http://localhost/api/v1/market/rankings?metric=hacked&period=2y'),
    );
    expect(badRanking.status).toBe(400);

    // 7. Invalid vehicle ID injection
    const badId = await getVehicleDetail(
      new Request('http://localhost/api/v1/vehicles/bad;DROP%20TABLE'),
      { params: Promise.resolve({ id: 'bad;DROP TABLE' }) },
    );
    expect(badId.status).toBe(400);
  });

  it('serves ready catalog pagination, vehicle detail with coverage, gap-preserving FIPE history, and rankings', async () => {
    const fixedNow = () => new Date('2026-12-15T12:00:00.000Z');
    setCatalogServiceForTesting(
      createCatalogService({
        repository: createStubCatalogRepo(),
        isDbConfigured: () => true,
        now: fixedNow,
      }),
    );
    setMarketServiceForTesting(
      createMarketService({
        repository: createStubMarketRepo(),
        isDbConfigured: () => true,
        now: fixedNow,
      }),
    );

    // 1. Catalog list with pagination cursor, frontend filter aliases & public cache header
    const catRes = await getCatalog(
      new Request(
        'http://localhost/api/v1/catalog?q=city&yearFrom=2020&yearTo=2026&minFipeBrl=50000&maxFipeBrl=150000&onlyComplete=true&sort=fipe_desc&limit=1',
      ),
    );
    expect(catRes.status).toBe(200);
    expect(catRes.headers.get('cache-control')).toBe(
      'public, s-maxage=300, stale-while-revalidate=3600',
    );
    const catJson = (await catRes.json()) as CatalogListResponse;
    expect(catJson.data.databaseState).toBe('ready');
    expect(catJson.data.items).toHaveLength(1);
    expect(catJson.data.pagination.nextCursor).toBeTruthy();
    expect(catJson.meta.stale).toBe(false);

    // 2. Vehicle detail 200 & 404
    const detailRes = await getVehicleDetail(
      new Request(`http://localhost/api/v1/vehicles/${SAMPLE_VEHICLE_ID}`),
      { params: Promise.resolve({ id: SAMPLE_VEHICLE_ID }) },
    );
    expect(detailRes.status).toBe(200);
    expect(detailRes.headers.get('cache-control')).toBe(
      'public, s-maxage=300, stale-while-revalidate=3600',
    );
    const detailJson = (await detailRes.json()) as VehicleDetailResponse;
    expect(detailJson.data.coverage.tier).toBe('fipe_pbev');
    expect(detailJson.data.coverage.verifiedFields).toBe(2);

    const notFoundRes = await getVehicleDetail(
      new Request(`http://localhost/api/v1/vehicles/${MISSING_VEHICLE_ID}`),
      { params: Promise.resolve({ id: MISSING_VEHICLE_ID }) },
    );
    expect(notFoundRes.status).toBe(404);
    expect(notFoundRes.headers.get('cache-control')).toBe('no-store');

    // 3. Market history preserves missing calendar month 2026-10 explicitly as null gap
    const histRes = await getMarketHistory(
      new Request(`http://localhost/api/v1/market/${SAMPLE_VEHICLE_ID}/history?period=1y`),
      { params: Promise.resolve({ id: SAMPLE_VEHICLE_ID }) },
    );
    expect(histRes.status).toBe(200);
    expect(histRes.headers.get('cache-control')).toBe(
      'public, s-maxage=300, stale-while-revalidate=3600',
    );
    const histJson = (await histRes.json()) as MarketHistoryResponse;
    expect(histJson.data.series.observedCount).toBe(3);
    expect(histJson.data.series.gapCount).toBe(1);
    const gapPoint = histJson.data.series.points.find((p) => p.referenceMonth === '2026-10');
    expect(gapPoint).toEqual({ referenceMonth: '2026-10', priceBrl: null, status: 'gap' });
    expect(histJson.data.series.absoluteVariationBrl).toBe('-5500.00');
    expect(histJson.data.series.cumulativeVariationPercent).toBe('-4.40');

    // 4. Market rankings expose real universe coverage
    const rankRes = await getMarketRankings(
      new Request('http://localhost/api/v1/market/rankings?metric=top_depreciation&period=1y&limit=10'),
    );
    expect(rankRes.status).toBe(200);
    expect(rankRes.headers.get('cache-control')).toBe(
      'public, s-maxage=300, stale-while-revalidate=3600',
    );
    const rankJson = (await rankRes.json()) as MarketRankingsResponse;
    expect(rankJson.data.databaseState).toBe('ready');
    expect(rankJson.data.universe.evaluatedCount).toBe(42);
    expect(rankJson.data.universe.totalActiveCatalogCount).toBe(100);
    expect(rankJson.data.universe.coveragePercent).toBe(42);
    expect(rankJson.data.items[0]?.rank).toBe(1);
  });

  it('GET /api/v1/compare validates 1..4 IDs, deduplicates in order, computes exact ratios without inventing missing values, and handles not_configured/5xx', async () => {
    // 1. DATABASE_URL absent -> 200 not_configured + no-store
    delete process.env.DATABASE_URL;
    const unconfRes = await getCompare(
      new Request(`http://localhost/api/v1/compare?ids=${SAMPLE_VEHICLE_ID}`),
    );
    expect(unconfRes.status).toBe(200);
    expect(unconfRes.headers.get('cache-control')).toBe('no-store');
    const unconfJson = (await unconfRes.json()) as CompareVehiclesResponse;
    expect(unconfJson.data.databaseState).toBe('not_configured');
    expect(unconfJson.data.vehicles).toEqual([]);

    // 2. Validation errors (400)
    const missingIds = await getCompare(new Request('http://localhost/api/v1/compare'));
    expect(missingIds.status).toBe(400);

    const emptySegment = await getCompare(
      new Request(`http://localhost/api/v1/compare?ids=${SAMPLE_VEHICLE_ID},,`),
    );
    expect(emptySegment.status).toBe(400);

    const tooManyIds = await getCompare(
      new Request(
        'http://localhost/api/v1/compare?ids=11111111-1111-4111-8111-111111111111,22222222-2222-4222-8222-222222222222,33333333-3333-4333-8333-333333333333,44444444-4444-4444-8444-444444444444,55555555-5555-4555-8555-555555555555',
      ),
    );
    expect(tooManyIds.status).toBe(400);

    const badId = await getCompare(
      new Request('http://localhost/api/v1/compare?ids=bad;DROP%20TABLE'),
    );
    expect(badId.status).toBe(400);

    // 3. Ready comparison with deduplication, YoY 12m, deterministic weightToPower & costPerCv
    const fixedNow = () => new Date('2026-12-15T12:00:00.000Z');
    setCatalogServiceForTesting(
      createCatalogService({
        repository: createStubCatalogRepo(),
        isDbConfigured: () => true,
        now: fixedNow,
      }),
    );
    setMarketServiceForTesting(
      createMarketService({
        repository: createStubMarketRepo(),
        isDbConfigured: () => true,
        now: fixedNow,
      }),
    );

    const cmpRes = await getCompare(
      new Request(
        `http://localhost/api/v1/compare?ids=${SECOND_VEHICLE_ID},${SAMPLE_VEHICLE_ID},${SECOND_VEHICLE_ID}`,
      ),
    );
    expect(cmpRes.status).toBe(200);
    expect(cmpRes.headers.get('cache-control')).toBe(
      'public, s-maxage=300, stale-while-revalidate=3600',
    );
    const cmpJson = (await cmpRes.json()) as CompareVehiclesResponse;
    expect(cmpJson.data.databaseState).toBe('ready');
    // Deduplicated preserving requested order: [SECOND, SAMPLE]
    expect(cmpJson.data.vehicles).toHaveLength(2);
    expect(cmpJson.data.vehicles[0]?.detail.vehicle.id).toBe(SECOND_VEHICLE_ID);
    expect(cmpJson.data.vehicles[1]?.detail.vehicle.id).toBe(SAMPLE_VEHICLE_ID);
    // SECOND has curb_weight_kg=1040, power_cv=80, FIPE=80000.00 -> 13.00 kg/cv & 1000.00 R$/cv
    expect(cmpJson.data.vehicles[0]?.weightToPowerKgPerCv).toBe('13.00');
    expect(cmpJson.data.vehicles[0]?.costPerCvBrl).toBe('1000.00');
    expect(cmpJson.data.vehicles[0]?.yoy12mVariationPercent).toBeNull();
    // SAMPLE has no curb_weight_kg or power_cv -> NEVER invented (null), but has YoY 12m history (-4.40)
    expect(cmpJson.data.vehicles[1]?.weightToPowerKgPerCv).toBeNull();
    expect(cmpJson.data.vehicles[1]?.costPerCvBrl).toBeNull();
    expect(cmpJson.data.vehicles[1]?.yoy12mVariationPercent).toBe('-4.40');
    expect(cmpJson.meta.latestReferenceMonth).toBe('2026-12');

    // 4. Sanitized 5xx error with server logging
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const secretLeak = 'SECRET_COMPARE_DB_HOST_ep-999.neon.tech';
    setCatalogServiceForTesting(
      createCatalogService({
        repository: {
          async listVehicles() {
            throw new DomainError('INTERNAL_ERROR', secretLeak, 500);
          },
          async getVehicleDetail() {
            throw new DomainError('SERVICE_UNAVAILABLE', secretLeak, 503);
          },
        },
        isDbConfigured: () => true,
      }),
    );

    const errRes = await getCompare(
      new Request(`http://localhost/api/v1/compare?ids=${SAMPLE_VEHICLE_ID}`),
    );
    expect(errRes.status).toBe(503);
    expect(await errRes.text()).not.toContain(secretLeak);
    expect(consoleSpy).toHaveBeenCalled();
  });

  it('tokenizes multi-term and year catalog search queries cleanly (accent-free, max 6 tokens)', () => {
    expect(tokenizeCatalogSearchQuery('Honda Civic 2020')).toEqual(['honda', 'civic', '2020']);
    expect(tokenizeCatalogSearchQuery('  Citroën  C3  2026 ')).toEqual(['citroen', 'c3', '2026']);
    expect(tokenizeCatalogSearchQuery('004519-5')).toEqual(['004519-5']);
    expect(tokenizeCatalogSearchQuery('a b c d e f g h')).toHaveLength(6);
  });
});
