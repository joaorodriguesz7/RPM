import { afterEach, describe, expect, it } from 'vitest';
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
    if (originalDatabaseUrl === undefined) {
      delete process.env.DATABASE_URL;
    } else {
      process.env.DATABASE_URL = originalDatabaseUrl;
    }
  });

  it('GET /api/v1/health returns honest database status with Cache-Control: no-store', async () => {
    delete process.env.DATABASE_URL;
    expect(isDatabaseConfigured()).toBe(false);
    expect(() => getDb()).toThrow(DomainError);

    const res = await getHealth();
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');

    const json = (await res.json()) as {
      status: string;
      service: string;
      databaseConfigured: boolean;
      timestamp: string;
    };
    expect(json.status).toBe('ok');
    expect(json.service).toBe('rpm');
    expect(json.databaseConfigured).toBe(false);
    expect(Number.isNaN(Date.parse(json.timestamp))).toBe(false);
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
