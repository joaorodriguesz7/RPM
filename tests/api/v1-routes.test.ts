import { afterEach, describe, expect, it, vi } from 'vitest';
import type * as DbClientModule from '@/infrastructure/db/client';
import type { HealthCheckResponse } from '@/shared/api-contracts';

const mockState: {
  createNeonHttpClientOverride: ((...args: unknown[]) => unknown) | null;
} = {
  createNeonHttpClientOverride: null,
};

vi.mock('@/infrastructure/db/client', async (importOriginal) => {
  const actual = await importOriginal<typeof DbClientModule>();
  return {
    ...actual,
    createNeonHttpClient: (...args: Parameters<typeof actual.createNeonHttpClient>) => {
      if (mockState.createNeonHttpClientOverride) {
        return mockState.createNeonHttpClientOverride(...args) as ReturnType<
          typeof actual.createNeonHttpClient
        >;
      }
      return actual.createNeonHttpClient(...args);
    },
  };
});

import { GET as getHealth } from '@/app/api/v1/health/route';
import { POST as postSimulation } from '@/app/api/v1/simulations/[type]/route';
import { getDb, isDatabaseConfigured } from '@/infrastructure/db/client';
import { DomainError } from '@/shared/errors';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function makePostRequest(body: unknown): Request {
  return new Request('http://localhost/api/v1/simulations/test', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

describe('HTTP v1 Route Handlers & Lazy DB Client', () => {
  const originalDatabaseUrl = process.env.DATABASE_URL;

  afterEach(() => {
    mockState.createNeonHttpClientOverride = null;
    vi.restoreAllMocks();
    if (originalDatabaseUrl === undefined) {
      delete process.env.DATABASE_URL;
    } else {
      process.env.DATABASE_URL = originalDatabaseUrl;
    }
  });

  it('GET /api/v1/health returns honest database status with Cache-Control: no-store when unconfigured', async () => {
    delete process.env.DATABASE_URL;
    expect(isDatabaseConfigured()).toBe(false);
    expect(() => getDb()).toThrow(DomainError);

    const res = await getHealth();
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');

    const json = (await res.json()) as HealthCheckResponse;
    expect(json.status).toBe('ok');
    expect(json.service).toBe('rpm');
    expect(json.databaseConfigured).toBe(false);
    expect(json.database).toEqual({
      reachable: false,
      schemaReady: false,
      tablesCount: 0,
      activeVersionsCount: 0,
      withFipeCount: 0,
      withPbevCount: 0,
      withCuratedSpecsCount: 0,
      latestReferenceMonth: null,
      endpointFingerprint: null,
      diagnosticCode: 'not_configured',
    });
    expect(Number.isNaN(Date.parse(json.timestamp))).toBe(false);
  });

  it('GET /api/v1/health returns full diagnostics and safe 8-char endpointFingerprint when database is healthy', async () => {
    const secretHost = 'ep-secret-cluster-123.us-east-2.aws.neon.tech';
    const secretPass = 'UltraSecretPassword999!';
    process.env.DATABASE_URL = `postgresql://neondb_owner:${secretPass}@${secretHost}/neondb?sslmode=require`;

    let callIndex = 0;
    mockState.createNeonHttpClientOverride = () => ({
      sqlClient: async () => {
        callIndex++;
        if (callIndex === 1) {
          return [{ tables_count: 29 }];
        }
        return [
          {
            active_versions_count: 148,
            with_fipe_count: 140,
            with_pbev_count: 62,
            with_curated_specs_count: 29,
            latest_reference_month: '2026-12',
          },
        ];
      },
    });

    const res = await getHealth();
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const rawText = await res.text();
    expect(rawText).not.toContain(secretHost);
    expect(rawText).not.toContain(secretPass);

    const json = JSON.parse(rawText) as HealthCheckResponse;
    expect(json.status).toBe('ok');
    expect(json.databaseConfigured).toBe(true);
    expect(json.database.reachable).toBe(true);
    expect(json.database.schemaReady).toBe(true);
    expect(json.database.tablesCount).toBe(29);
    expect(json.database.activeVersionsCount).toBe(148);
    expect(json.database.withFipeCount).toBe(140);
    expect(json.database.withPbevCount).toBe(62);
    expect(json.database.withCuratedSpecsCount).toBe(29);
    expect(json.database.latestReferenceMonth).toBe('2026-12');
    expect(json.database.endpointFingerprint).toMatch(/^[0-9a-f]{8}$/);
    expect(json.database.diagnosticCode).toBe('ok');
  });

  it('GET /api/v1/health reports degraded diagnostic codes (invalid_url, missing_schema, auth_failed) without leaking credentials', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    // 1. invalid_url (missing sslmode=require on remote host)
    process.env.DATABASE_URL = 'postgresql://user:SecretPW1@ep-demo.aws.neon.tech/neondb';
    const invalidRes = await getHealth();
    expect(invalidRes.status).toBe(200);
    const invalidText = await invalidRes.text();
    expect(invalidText).not.toContain('SecretPW1');
    const invalidJson = JSON.parse(invalidText) as HealthCheckResponse;
    expect(invalidJson.status).toBe('degraded');
    expect(invalidJson.database.diagnosticCode).toBe('invalid_url');
    expect(invalidJson.database.reachable).toBe(false);

    // 2. missing_schema (PG 42P01)
    process.env.DATABASE_URL =
      'postgresql://user:SecretPW2@ep-demo.aws.neon.tech/neondb?sslmode=require';
    let callIdx = 0;
    mockState.createNeonHttpClientOverride = () => ({
      sqlClient: async () => {
        callIdx++;
        if (callIdx === 1) return [{ tables_count: 0 }];
        const err = Object.assign(new Error('relation "vehicle_versions" does not exist'), {
          code: '42P01',
        });
        throw err;
      },
    });
    const missingRes = await getHealth();
    expect(missingRes.status).toBe(200);
    const missingJson = (await missingRes.json()) as HealthCheckResponse;
    expect(missingJson.status).toBe('degraded');
    expect(missingJson.database.reachable).toBe(true);
    expect(missingJson.database.schemaReady).toBe(false);
    expect(missingJson.database.diagnosticCode).toBe('missing_schema');
    expect(missingJson.database.endpointFingerprint).toMatch(/^[0-9a-f]{8}$/);

    // 3. auth_failed (PG 28P01)
    mockState.createNeonHttpClientOverride = () => ({
      sqlClient: async () => {
        const err = Object.assign(new Error('password authentication failed for user "neondb"'), {
          code: '28P01',
        });
        throw err;
      },
    });
    const authRes = await getHealth();
    expect(authRes.status).toBe(200);
    const authJson = (await authRes.json()) as HealthCheckResponse;
    expect(authJson.status).toBe('degraded');
    expect(authJson.database.reachable).toBe(false);
    expect(authJson.database.diagnosticCode).toBe('auth_failed');

    expect(consoleSpy).toHaveBeenCalled();
  });

  it('POST /api/v1/simulations/finance returns 200 with Banco Central Price reference and meta envelope', async () => {
    const res = await postSimulation(
      makePostRequest({
        vehiclePriceBrl: '50000.00',
        downPaymentBrl: '0.00',
        termMonths: 48,
        monthlyInterestRatePercent: '1.50',
        system: 'price',
      }),
      { params: Promise.resolve({ type: 'finance' }) },
    );

    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('x-request-id')).toMatch(UUID_REGEX);

    const json = (await res.json()) as {
      data: { summary: { firstInstallmentBrl: string; finalBalanceBrl: string } };
      meta: { requestId: string; simulationType: string; formulaVersion: string };
    };
    expect(json.data.summary.firstInstallmentBrl).toBe('1468.75');
    expect(json.data.summary.finalBalanceBrl).toBe('0.00');
    expect(json.meta.simulationType).toBe('finance');
    expect(json.meta.formulaVersion).toBe('finance-v1.0');
    expect(json.meta.requestId).toMatch(UUID_REGEX);
  });

  it('POST /api/v1/simulations/[type] supports amortization, consortium, fuel, ownership, and depreciation', async () => {
    const cases: Array<{ type: string; body: Record<string, unknown>; expectedVersion: string }> = [
      {
        type: 'amortization',
        body: {
          currentBalanceBrl: '50000.00',
          remainingTermMonths: 48,
          monthlyInterestRatePercent: '1.50',
          extraPaymentBrl: '10000.00',
          system: 'price',
          mode: 'reduce_term',
          effectiveDate: '2026-12-15',
        },
        expectedVersion: 'amortization-v1.0',
      },
      {
        type: 'consortium',
        body: {
          creditAmountBrl: '80000.00',
          termMonths: 60,
          adminFeeTotalPercent: '15',
          bidMode: 'reduce_installment',
        },
        expectedVersion: 'consortium-v1.0',
      },
      {
        type: 'fuel',
        body: {
          distanceKm: '1000',
          consumptionValue: '12.5',
          consumptionUnit: 'km/l',
          energyPriceBrl: '6.00',
          fuelType: 'gasoline',
        },
        expectedVersion: 'fuel-v1.0',
      },
      {
        type: 'ownership',
        body: {
          periodMonths: 12,
          accountingMode: 'economic',
          depreciationTotalBrl: '6000.00',
          fuelTotalBrl: '4800.00',
        },
        expectedVersion: 'ownership-v1.0',
      },
      {
        type: 'depreciation',
        body: {
          currency: 'BRL',
          series: [
            { referenceMonth: '2026-01', priceBrl: '70000.00' },
            { referenceMonth: '2026-02', priceBrl: '69300.00' },
          ],
        },
        expectedVersion: 'depreciation-v1.0',
      },
    ];

    for (const c of cases) {
      const res = await postSimulation(makePostRequest(c.body), {
        params: Promise.resolve({ type: c.type }),
      });
      expect(res.status).toBe(200);
      const json = (await res.json()) as { meta: { formulaVersion: string } };
      expect(json.meta.formulaVersion).toBe(c.expectedVersion);
    }
  });

  it('returns 404 for unknown simulation types, 400 for invalid JSON/extra fields, and 422 for domain violations', async () => {
    // 404 unknown type
    const notFound = await postSimulation(makePostRequest({}), {
      params: Promise.resolve({ type: 'crypto-loan' }),
    });
    expect(notFound.status).toBe(404);
    expect(notFound.headers.get('cache-control')).toBe('no-store');
    const nfJson = (await notFound.json()) as {
      error: { code: string; requestId: string };
    };
    expect(nfJson.error.code).toBe('NOT_FOUND');
    expect(nfJson.error.requestId).toMatch(UUID_REGEX);

    // 400 malformed JSON
    const badJson = await postSimulation(makePostRequest('{bad json'), {
      params: Promise.resolve({ type: 'finance' }),
    });
    expect(badJson.status).toBe(400);
    const badJsonBody = (await badJson.json()) as { error: { code: string } };
    expect(badJsonBody.error.code).toBe('VALIDATION_ERROR');

    // 400 strict schema rejects unexpected properties (mass assignment protection)
    const extraProp = await postSimulation(
      makePostRequest({
        vehiclePriceBrl: '50000.00',
        downPaymentBrl: '0.00',
        termMonths: 48,
        monthlyInterestRatePercent: '1.50',
        system: 'price',
        injectedAdminFlag: true,
      }),
      { params: Promise.resolve({ type: 'finance' }) },
    );
    expect(extraProp.status).toBe(400);

    // 422 domain violation (cashflow + depreciation double-counting)
    const domainErr = await postSimulation(
      makePostRequest({
        periodMonths: 12,
        accountingMode: 'cashflow',
        acquisitionOutflowTotalBrl: '20000.00',
        depreciationTotalBrl: '5000.00',
      }),
      { params: Promise.resolve({ type: 'ownership' }) },
    );
    expect(domainErr.status).toBe(422);
    const domainBody = (await domainErr.json()) as {
      error: { code: string; requestId: string; fieldErrors?: Array<{ field: string }> };
    };
    expect(domainBody.error.code).toBe('DOMAIN_RULE_VIOLATION');
    expect(domainBody.error.requestId).toMatch(UUID_REGEX);
    expect(domainBody.error.fieldErrors?.[0]?.field).toBe('depreciationTotalBrl');
    // Confirm no stack trace leaked
    expect(JSON.stringify(domainBody)).not.toContain('at ');
  });
});
