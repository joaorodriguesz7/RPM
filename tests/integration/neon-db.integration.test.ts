import { describe, expect, it } from 'vitest';
import { createTransactionalDb } from '@/infrastructure/db/client';
import {
  NEON_SAFE_BUDGET_MB,
  loadLocalEnvFiles,
} from '@/infrastructure/db/env';
import { EXPECTED_PUBLIC_TABLES } from '../../scripts/db/migrate';
import { runStorageAudit } from '../../scripts/db/storage-audit';
import { verifyNeonConnection } from '../../scripts/db/verify-connection';

loadLocalEnvFiles();

const hasDatabaseUrl = Boolean(process.env.DATABASE_URL?.trim());

describe.skipIf(!hasDatabaseUrl)('Neon Free PostgreSQL Live Integration', () => {
  it('verifies TLS connection, PostgreSQL >= 15, and presence of all 29 migration 0000 tables', async () => {
    const report = await verifyNeonConnection({ preferUnpooled: false });

    expect(report.ok).toBe(true);
    expect(report.postgresMajorVersion).toBeGreaterThanOrEqual(15);
    if (report.isRemote) {
      expect(report.sslModeConfigured).toMatch(/require|verify-ca|verify-full/);
      if (report.isNeon) {
        expect(report.transportSecurity).toBe('neon-https-tls');
      } else {
        expect(report.sslActive?.toLowerCase()).toBe('on');
      }
    }

    const presentSet = new Set(report.publicTables);
    const missing = EXPECTED_PUBLIC_TABLES.filter((table) => !presentSet.has(table));
    expect(missing).toEqual([]);
  });

  it('enforces CHECK (price_cents > 0), UNIQUE NULLS NOT DISTINCT for is_zero_km, and transactional idempotency with rollback cleanup', async () => {
    const conn = createTransactionalDb({ preferUnpooled: true });
    const client = await conn.pool.connect();

    try {
      await client.query('BEGIN');

      const testFipeCode = '999999-9';
      await client.query(
        `
        INSERT INTO fipe_codes (fipe_code, vehicle_category, manufacturer_name, model_name)
        VALUES ($1, 'cars', 'RPM Integration Test', 'Constraint Probe')
        ON CONFLICT (fipe_code) DO NOTHING
        `,
        [testFipeCode],
      );

      // 1. CHECK (price_cents > 0) MUST reject zero price (isolated in SAVEPOINT)
      await client.query('SAVEPOINT sp_check_zero');
      await expect(
        client.query(
          `
          INSERT INTO fipe_prices (fipe_code, is_zero_km, model_year, fuel_code, reference_month, currency, price_cents)
          VALUES ($1, false, 2026, 'flex', '2026-12', 'BRL', 0)
          `,
          [testFipeCode],
        ),
      ).rejects.toThrow(/fipe_prices_positive_chk|check constraint/i);
      await client.query('ROLLBACK TO SAVEPOINT sp_check_zero');

      // 2. UNIQUE NULLS NOT DISTINCT MUST reject duplicate zero-km rows where model_year IS NULL
      await client.query('SAVEPOINT sp_zero_km');
      await client.query(
        `
        INSERT INTO fipe_prices (fipe_code, is_zero_km, model_year, fuel_code, reference_month, currency, price_cents)
        VALUES ($1, true, NULL, 'electric', '2026-12', 'BRL', 15000000)
        `,
        [testFipeCode],
      );

      await client.query('SAVEPOINT sp_zero_km_dup');
      await expect(
        client.query(
          `
          INSERT INTO fipe_prices (fipe_code, is_zero_km, model_year, fuel_code, reference_month, currency, price_cents)
          VALUES ($1, true, NULL, 'electric', '2026-12', 'BRL', 15000000)
          `,
          [testFipeCode],
        ),
      ).rejects.toThrow(/fipe_prices_identity_month_uq|duplicate key|unique constraint/i);
      await client.query('ROLLBACK TO SAVEPOINT sp_zero_km_dup');
      await client.query('ROLLBACK TO SAVEPOINT sp_zero_km');

      // 3. Idempotent upsert produces single row after 2 identical writes
      for (let attempt = 0; attempt < 2; attempt++) {
        await client.query(
          `
          INSERT INTO fipe_prices (fipe_code, is_zero_km, model_year, fuel_code, reference_month, currency, price_cents)
          VALUES ($1, true, NULL, 'electric', '2026-12', 'BRL', 15000000)
          ON CONFLICT (fipe_code, is_zero_km, model_year, fuel_code, reference_month)
          DO UPDATE SET price_cents = EXCLUDED.price_cents
          `,
          [testFipeCode],
        );
      }

      const countRes = await client.query<{ total: string }>(
        `
        SELECT COUNT(*)::text AS total
        FROM fipe_prices
        WHERE fipe_code = $1 AND is_zero_km = true AND model_year IS NULL AND reference_month = '2026-12'
        `,
        [testFipeCode],
      );
      expect(Number(countRes.rows[0]?.total ?? 0)).toBe(1);
    } finally {
      // Always roll back test transaction so Neon stays 100% clean
      await client.query('ROLLBACK');
      client.release();
      await conn.close();
    }
  });

  it('audits Neon Free storage budget (<= 768 MB safe ceiling, >= 25% free headroom)', async () => {
    const audit = await runStorageAudit();
    expect(audit.withinSafeBudget).toBe(true);
    expect(audit.totalDatabaseMb).toBeLessThanOrEqual(NEON_SAFE_BUDGET_MB);
    expect(audit.neonFreeLimitMb).toBe(1024);
  });
});
