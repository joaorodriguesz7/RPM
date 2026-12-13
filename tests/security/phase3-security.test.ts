import { afterEach, describe, expect, it, vi } from 'vitest';
import { GET as getCatalog } from '@/app/api/v1/catalog/route';
import { GET as getMarketHistory } from '@/app/api/v1/market/[id]/history/route';
import { GET as getMarketRankings } from '@/app/api/v1/market/rankings/route';
import { GET as getVehicleDetail } from '@/app/api/v1/vehicles/[id]/route';
import {
  redactDatabaseUrl,
  sanitizeErrorMessage,
  validateDatabaseUrl,
} from '@/infrastructure/db/env';
import {
  createCatalogService,
  setCatalogServiceForTesting,
} from '@/modules/catalog/application/catalog-service';
import type { CatalogRepository } from '@/modules/catalog/domain/catalog-contracts';
import {
  assertAllowedIngestionUrl,
  safeIngestionFetch,
} from '@/modules/ingestion/infrastructure/http-client';
import {
  createMarketService,
  setMarketServiceForTesting,
} from '@/modules/market/application/market-service';
import type { MarketRepository } from '@/modules/market/domain/market-contracts';
import { DomainError, type ApiErrorEnvelope } from '@/shared/errors';

describe('Phase 3 Security Hardening Regression Suite (SENTINEL Gate)', () => {
  afterEach(() => {
    setCatalogServiceForTesting(null);
    setMarketServiceForTesting(null);
    vi.restoreAllMocks();
  });

  describe('Database URL redaction and TLS enforcement', () => {
    it('never leaks credentials when password contains slashes or URL is unparseable', () => {
      const leaky = 'postgresql://rpm_user:super/secret/pw@ep-demo.us-east-2.aws.neon.tech/neondb';
      const redacted = redactDatabaseUrl(leaky);
      expect(redacted).toBe('<unparseable-database-url>');
      expect(redacted).not.toContain('super');
      expect(redacted).not.toContain('secret');
      expect(redacted).not.toContain('rpm_user');

      const valid =
        'postgresql://rpm_user:TopSecret123@ep-demo.aws.neon.tech/neondb?sslmode=require&token=abc999&auth=xyz888&access_token=bearerVal777';
      const validRedacted = redactDatabaseUrl(valid);
      expect(validRedacted).not.toContain('TopSecret123');
      expect(validRedacted).not.toContain('abc999');
      expect(validRedacted).not.toContain('xyz888');
      expect(validRedacted).not.toContain('bearerVal777');
    });

    it('sanitizes auth, access_token, and postgres URLs from arbitrary error messages', () => {
      const sanitized = sanitizeErrorMessage(
        new Error(
          'connect failed for postgresql://u:p/w@db.neon.tech/rpm with auth=sec123&access_token=bearer999',
        ),
      );
      expect(sanitized).not.toContain('p/w');
      expect(sanitized).not.toContain('sec123');
      expect(sanitized).not.toContain('bearer999');
    });

    it('rejects duplicate sslmode query parameter pollution on remote PostgreSQL hosts', () => {
      expect(() =>
        validateDatabaseUrl(
          'postgresql://user:pass@ep-demo.aws.neon.tech/neondb?sslmode=require&sslmode=disable',
        ),
      ).toThrowError(DomainError);

      expect(() =>
        validateDatabaseUrl(
          'postgresql://user:pass@ep-demo.aws.neon.tech/neondb?sslmode=require',
        ),
      ).not.toThrow();
    });
  });

  describe('SSRF port & allowlist guards and streaming size limits', () => {
    it('blocks non-443 ports, non-HTTPS, credentials in URL, and unapproved hosts', () => {
      expect(() => assertAllowedIngestionUrl('https://api.fipex.com.br:8443/v1/brands')).toThrowError(
        /Porta não autorizada/,
      );
      expect(() => assertAllowedIngestionUrl('https://api.fipex.com.br:5432/')).toThrowError(
        /Porta não autorizada/,
      );
      expect(() => assertAllowedIngestionUrl('http://api.fipex.com.br/v1/brands')).toThrowError(
        /HTTPS/,
      );
      expect(() =>
        assertAllowedIngestionUrl('https://user:pass@api.fipex.com.br/v1/brands'),
      ).toThrowError(/Credenciais/);
      expect(() => assertAllowedIngestionUrl('https://169.254.169.254/latest/meta-data')).toThrowError(
        /allowlist/,
      );
      expect(() => assertAllowedIngestionUrl('https://api.fipex.com.br/v1/brands')).not.toThrow();
      expect(() => assertAllowedIngestionUrl('https://api.fipex.com.br:443/v1/brands')).not.toThrow();
    });

    it('aborts immediately without retrying when response payload exceeds maxBytes (413)', async () => {
      const oversizedChunk = new Uint8Array(2048);
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(
        async () =>
          new Response(
            new ReadableStream<Uint8Array>({
              start(controller) {
                controller.enqueue(oversizedChunk);
                controller.close();
              },
            }),
            { status: 200, headers: { 'content-type': 'application/octet-stream' } },
          ),
      );

      await expect(
        safeIngestionFetch('https://api.fipex.com.br/v1/oversized', {
          maxBytes: 1024,
          retries: 3,
          minDelayMs: 0,
        }),
      ).rejects.toMatchObject({
        code: 'DOMAIN_RULE_VIOLATION',
        status: 413,
      });

      expect(fetchSpy).toHaveBeenCalledTimes(1);
    });
  });

  describe('API v1 URI validation and 5xx error sanitization', () => {
    it('returns HTTP 400 VALIDATION_ERROR for malformed percent-encoded vehicle IDs', async () => {
      const detailRes = await getVehicleDetail(
        new Request('http://localhost/api/v1/vehicles/%E0%A4%A'),
        { params: Promise.resolve({ id: '%E0%A4%A' }) },
      );
      expect(detailRes.status).toBe(400);
      const detailBody = (await detailRes.json()) as ApiErrorEnvelope;
      expect(detailBody.error.code).toBe('VALIDATION_ERROR');

      const histRes = await getMarketHistory(
        new Request('http://localhost/api/v1/market/%E0%A4%A/history'),
        { params: Promise.resolve({ id: '%E0%A4%A' }) },
      );
      expect(histRes.status).toBe(400);
      const histBody = (await histRes.json()) as ApiErrorEnvelope;
      expect(histBody.error.code).toBe('VALIDATION_ERROR');
    });

    it('never reflects internal DomainError 5xx messages on any Phase 3 v1 endpoint', async () => {
      const secretLeak = 'SENSITIVE_INTERNAL_DB_HOST_ep-secret-999.neon.tech';

      const failingCatalogRepo: CatalogRepository = {
        async listVehicles() {
          throw new DomainError('INTERNAL_ERROR', secretLeak, 500);
        },
        async getVehicleDetail() {
          throw new DomainError('SERVICE_UNAVAILABLE', secretLeak, 503);
        },
      };
      const failingMarketRepo: MarketRepository = {
        async getVehicleMarketHistory() {
          throw new DomainError('SERVICE_UNAVAILABLE', secretLeak, 503);
        },
        async getMarketRankings() {
          throw new DomainError('INTERNAL_ERROR', secretLeak, 500);
        },
      };

      setCatalogServiceForTesting(
        createCatalogService({
          repository: failingCatalogRepo,
          isDbConfigured: () => true,
        }),
      );
      setMarketServiceForTesting(
        createMarketService({
          repository: failingMarketRepo,
          isDbConfigured: () => true,
        }),
      );

      const r1 = await getCatalog(new Request('http://localhost/api/v1/catalog'));
      expect(r1.status).toBe(500);
      expect(await r1.text()).not.toContain(secretLeak);

      const r2 = await getVehicleDetail(
        new Request('http://localhost/api/v1/vehicles/11111111-1111-4111-8111-111111111111'),
        { params: Promise.resolve({ id: '11111111-1111-4111-8111-111111111111' }) },
      );
      expect(r2.status).toBe(503);
      expect(await r2.text()).not.toContain(secretLeak);

      const r3 = await getMarketHistory(
        new Request('http://localhost/api/v1/market/11111111-1111-4111-8111-111111111111/history'),
        { params: Promise.resolve({ id: '11111111-1111-4111-8111-111111111111' }) },
      );
      expect(r3.status).toBe(503);
      expect(await r3.text()).not.toContain(secretLeak);

      const r4 = await getMarketRankings(new Request('http://localhost/api/v1/market/rankings'));
      expect(r4.status).toBe(500);
      expect(await r4.text()).not.toContain(secretLeak);
    });
  });
});
