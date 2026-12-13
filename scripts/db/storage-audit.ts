import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createNeonHttpClient, type RawNeonSqlClient } from '@/infrastructure/db/client';
import {
  NEON_FREE_LIMIT_MB,
  NEON_SAFE_BUDGET_MB,
  loadLocalEnvFiles,
  sanitizeErrorMessage,
} from '@/infrastructure/db/env';

const BYTES_PER_MB = 1024 * 1024;

export interface TableStorageEntry {
  tableName: string;
  totalBytes: number;
  tableBytes: number;
  indexesBytes: number;
  totalMb: number;
  estimatedRows: number;
}

export interface StorageAuditReport {
  ok: boolean;
  withinSafeBudget: boolean;
  redactedUrl: string;
  databaseName: string;
  totalDatabaseBytes: number;
  totalDatabaseMb: number;
  neonFreeLimitMb: number;
  safeBudgetMb: number;
  percentOfNeonFreeLimit: number;
  percentOfSafeBudget: number;
  freeHeadroomMb: number;
  tables: TableStorageEntry[];
  auditedAt: string;
}

function roundTwo(value: number): number {
  return Math.round(value * 100) / 100;
}

export async function runStorageAudit(options?: {
  sqlClient?: RawNeonSqlClient;
  redactedUrl?: string;
  overrideUrl?: string;
  limitMb?: number;
  safeBudgetMb?: number;
}): Promise<StorageAuditReport> {
  const limitMb = options?.limitMb ?? NEON_FREE_LIMIT_MB;
  const safeBudgetMb = options?.safeBudgetMb ?? NEON_SAFE_BUDGET_MB;

  let sqlClient = options?.sqlClient;
  let redactedUrl = options?.redactedUrl ?? '<injected-sql-client>';

  if (!sqlClient) {
    const created = createNeonHttpClient({
      preferUnpooled: false,
      overrideUrl: options?.overrideUrl,
    });
    sqlClient = created.sqlClient;
    redactedUrl = created.connection.redactedUrl;
  }

  const dbSizeRows = await sqlClient`
    SELECT
      current_database() AS database_name,
      pg_database_size(current_database())::bigint AS total_bytes
  `;
  const databaseName = String(dbSizeRows[0]?.database_name ?? 'unknown');
  const totalDatabaseBytes = Number(dbSizeRows[0]?.total_bytes ?? 0);
  const totalDatabaseMb = roundTwo(totalDatabaseBytes / BYTES_PER_MB);

  const tableRows = await sqlClient`
    SELECT
      c.relname AS table_name,
      pg_total_relation_size(c.oid)::bigint AS total_bytes,
      pg_relation_size(c.oid)::bigint AS table_bytes,
      pg_indexes_size(c.oid)::bigint AS indexes_bytes,
      GREATEST(c.reltuples::bigint, 0) AS estimated_rows
    FROM pg_class c
    INNER JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relkind = 'r'
    ORDER BY pg_total_relation_size(c.oid) DESC, c.relname ASC
  `;

  const tables: TableStorageEntry[] = tableRows.map((row) => {
    const totalBytes = Number(row.total_bytes ?? 0);
    const tableBytes = Number(row.table_bytes ?? 0);
    const indexesBytes = Number(row.indexes_bytes ?? 0);
    return {
      tableName: String(row.table_name),
      totalBytes,
      tableBytes,
      indexesBytes,
      totalMb: roundTwo(totalBytes / BYTES_PER_MB),
      estimatedRows: Number(row.estimated_rows ?? 0),
    };
  });

  const percentOfNeonFreeLimit = roundTwo((totalDatabaseMb / limitMb) * 100);
  const percentOfSafeBudget = roundTwo((totalDatabaseMb / safeBudgetMb) * 100);
  const freeHeadroomMb = roundTwo(limitMb - totalDatabaseMb);
  const withinSafeBudget = totalDatabaseMb <= safeBudgetMb;

  return {
    ok: withinSafeBudget,
    withinSafeBudget,
    redactedUrl,
    databaseName,
    totalDatabaseBytes,
    totalDatabaseMb,
    neonFreeLimitMb: limitMb,
    safeBudgetMb,
    percentOfNeonFreeLimit,
    percentOfSafeBudget,
    freeHeadroomMb,
    tables,
    auditedAt: new Date().toISOString(),
  };
}

async function main(): Promise<void> {
  const loadedFiles = loadLocalEnvFiles();
  const report = await runStorageAudit();

  console.log(
    JSON.stringify(
      {
        loadedEnvFiles: loadedFiles,
        ...report,
      },
      null,
      2,
    ),
  );

  if (!report.withinSafeBudget) {
    console.error(
      `[storage-audit] BLOQUEADO (Gate G6): banco ocupa ${report.totalDatabaseMb} MB (${report.percentOfNeonFreeLimit}% de ${report.neonFreeLimitMb} MB), acima do orçamento seguro de ${report.safeBudgetMb} MB (margem mínima 25%).`,
    );
    process.exitCode = 1;
  }
}

const isDirectExecution =
  typeof process.argv[1] === 'string' &&
  fileURLToPath(import.meta.url) === resolve(process.argv[1]);

if (isDirectExecution) {
  main().catch((error: unknown) => {
    console.error(
      JSON.stringify(
        {
          ok: false,
          error: sanitizeErrorMessage(error),
        },
        null,
        2,
      ),
    );
    process.exitCode = 1;
  });
}
