import { createHash } from 'node:crypto';
import { NextResponse } from 'next/server';
import { createNeonHttpClient, isDatabaseConfigured } from '@/infrastructure/db/client';
import { sanitizeErrorMessage, validateDatabaseUrl } from '@/infrastructure/db/env';
import type { HealthCheckResponse, HealthDiagnosticCode } from '@/shared/api-contracts';
import { DomainError } from '@/shared/errors';

export const dynamic = 'force-dynamic';

function extractPgErrorCode(error: unknown): string | null {
  if (!error || typeof error !== 'object') return null;
  const direct = (error as { code?: unknown }).code;
  if (typeof direct === 'string' && /^[0-9A-Z]{5}$/.test(direct)) {
    return direct;
  }
  const cause = (error as { cause?: unknown }).cause;
  if (cause && typeof cause === 'object') {
    const causeCode = (cause as { code?: unknown }).code;
    if (typeof causeCode === 'string' && /^[0-9A-Z]{5}$/.test(causeCode)) {
      return causeCode;
    }
  }
  return null;
}

function classifyDatabaseError(error: unknown): HealthDiagnosticCode {
  if (error instanceof DomainError && error.code === 'VALIDATION_ERROR') {
    return 'invalid_url';
  }

  const pgCode = extractPgErrorCode(error);
  if (pgCode === '42P01' || pgCode === '42703') {
    return 'missing_schema';
  }
  if (pgCode === '28P01' || pgCode === '28000') {
    return 'auth_failed';
  }

  const sanitized = sanitizeErrorMessage(error);
  if (/relation\s+"[^"]+"\s+does not exist|undefined_table|42P01/i.test(sanitized)) {
    return 'missing_schema';
  }
  if (/password authentication failed|authentication failed|role\s+"[^"]+"\s+does not exist|28P01/i.test(sanitized)) {
    return 'auth_failed';
  }
  if (/sslmode|protocolo postgres|URL inv[áa]lido/i.test(sanitized)) {
    return 'invalid_url';
  }

  return 'connection_error';
}

function computeEndpointFingerprint(host: string, database: string): string {
  return createHash('sha256').update(`${host}/${database}`).digest('hex').slice(0, 8);
}

function jsonNoStore(body: HealthCheckResponse): NextResponse {
  return NextResponse.json(body, {
    status: 200,
    headers: {
      'Cache-Control': 'no-store',
    },
  });
}

export async function GET(): Promise<NextResponse> {
  const timestamp = new Date().toISOString();
  const databaseConfigured = isDatabaseConfigured();

  if (!databaseConfigured) {
    return jsonNoStore({
      status: 'ok',
      service: 'rpm',
      databaseConfigured: false,
      database: {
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
      },
      timestamp,
    });
  }

  const rawDatabaseUrl = process.env.DATABASE_URL?.trim() ?? '';
  let endpointFingerprint: string | null = null;
  try {
    const validated = validateDatabaseUrl(rawDatabaseUrl, 'DATABASE_URL');
    endpointFingerprint = computeEndpointFingerprint(validated.host, validated.database);
  } catch (error: unknown) {
    const diagnosticCode = classifyDatabaseError(error);
    console.error('[api/v1/health]', {
      diagnosticCode,
      endpointFingerprint: null,
      error: sanitizeErrorMessage(error),
    });
    return jsonNoStore({
      status: 'degraded',
      service: 'rpm',
      databaseConfigured: true,
      database: {
        reachable: false,
        schemaReady: false,
        tablesCount: 0,
        activeVersionsCount: 0,
        withFipeCount: 0,
        withPbevCount: 0,
        withCuratedSpecsCount: 0,
        latestReferenceMonth: null,
        endpointFingerprint: null,
        diagnosticCode,
      },
      timestamp,
    });
  }

  let tablesCount = 0;
  let reachable = false;

  try {
    const { sqlClient } = createNeonHttpClient({ preferUnpooled: false });

    const tableRows = await sqlClient`
      SELECT count(*)::int AS tables_count
      FROM information_schema.tables
      WHERE table_schema = 'public'
        AND table_type = 'BASE TABLE'
    `;
    reachable = true;
    tablesCount = Number(tableRows[0]?.tables_count ?? 0);

    const summaryRows = await sqlClient`
      SELECT
        (SELECT count(*)::int FROM vehicle_versions WHERE status = 'active') AS active_versions_count,
        (
          SELECT count(DISTINCT fcs.version_id)::int
          FROM fipe_current_snapshots fcs
          INNER JOIN vehicle_versions vv ON vv.id = fcs.version_id
          WHERE vv.status = 'active'
        ) AS with_fipe_count,
        (
          SELECT count(*)::int
          FROM vehicle_versions vv
          WHERE vv.status = 'active'
            AND (
              EXISTS (
                SELECT 1 FROM fuel_consumption fc
                WHERE fc.version_id = vv.id AND fc.status = 'verified'
              )
              OR EXISTS (
                SELECT 1 FROM vehicle_specs vs
                WHERE vs.version_id = vv.id
                  AND vs.status = 'verified'
                  AND vs.attribute_key LIKE 'pbev_%'
              )
            )
        ) AS with_pbev_count,
        (
          SELECT count(*)::int
          FROM vehicle_versions vv
          WHERE vv.status = 'active'
            AND EXISTS (
              SELECT 1 FROM vehicle_specs vs
              WHERE vs.version_id = vv.id
                AND vs.status = 'verified'
                AND vs.attribute_key NOT LIKE 'pbev_%'
            )
        ) AS with_curated_specs_count,
        (SELECT max(reference_month) FROM fipe_current_snapshots) AS latest_reference_month
    `;

    const summary = summaryRows[0];
    return jsonNoStore({
      status: 'ok',
      service: 'rpm',
      databaseConfigured: true,
      database: {
        reachable: true,
        schemaReady: true,
        tablesCount,
        activeVersionsCount: Number(summary?.active_versions_count ?? 0),
        withFipeCount: Number(summary?.with_fipe_count ?? 0),
        withPbevCount: Number(summary?.with_pbev_count ?? 0),
        withCuratedSpecsCount: Number(summary?.with_curated_specs_count ?? 0),
        latestReferenceMonth: summary?.latest_reference_month
          ? String(summary.latest_reference_month)
          : null,
        endpointFingerprint,
        diagnosticCode: 'ok',
      },
      timestamp,
    });
  } catch (error: unknown) {
    const diagnosticCode = classifyDatabaseError(error);
    console.error('[api/v1/health]', {
      diagnosticCode,
      endpointFingerprint,
      pgCode: extractPgErrorCode(error),
      error: sanitizeErrorMessage(error),
    });

    return jsonNoStore({
      status: 'degraded',
      service: 'rpm',
      databaseConfigured: true,
      database: {
        reachable,
        schemaReady: false,
        tablesCount,
        activeVersionsCount: 0,
        withFipeCount: 0,
        withPbevCount: 0,
        withCuratedSpecsCount: 0,
        latestReferenceMonth: null,
        endpointFingerprint,
        diagnosticCode,
      },
      timestamp,
    });
  }
}
