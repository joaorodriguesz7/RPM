import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { migrate } from 'drizzle-orm/neon-http/migrator';
import { createNeonHttpClient } from '@/infrastructure/db/client';
import { loadLocalEnvFiles, sanitizeErrorMessage } from '@/infrastructure/db/env';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = resolve(__dirname, '../..');
const MIGRATIONS_DIR = resolve(PROJECT_ROOT, 'migrations');

export const EXPECTED_PUBLIC_TABLES = [
  'accounts',
  'comparisons',
  'data_imports',
  'data_sources',
  'engines',
  'favorites',
  'fipe_codes',
  'fipe_current_snapshots',
  'fipe_prices',
  'fipe_version_links',
  'fuel_consumption',
  'garage_expenses',
  'garage_odometer',
  'garage_refuels',
  'garage_services',
  'garage_vehicles',
  'manufacturers',
  'saved_simulations',
  'sessions',
  'source_evidence',
  'transmissions',
  'users',
  'vehicle_assets',
  'vehicle_equipment',
  'vehicle_generations',
  'vehicle_models',
  'vehicle_specs',
  'vehicle_versions',
  'verification_tokens',
] as const;

export const EXPECTED_CRITICAL_CONSTRAINTS = [
  'fipe_prices_positive_chk',
  'fipe_prices_identity_month_uq',
  'fipe_prices_zero_km_year_chk',
  'fipe_current_snapshots_identity_uq',
  'fipe_current_snapshots_price_chk',
  'fipe_version_links_identity_uq',
  'vehicle_versions_fuel_chk',
  'fuel_consumption_positive_chk',
  'data_imports_status_chk',
] as const;

export interface MigrationVerificationReport {
  ok: boolean;
  redactedUrl: string;
  migrationsFolder: string;
  expectedTablesCount: number;
  presentTablesCount: number;
  missingTables: string[];
  missingConstraints: string[];
  appliedMigrationsCount: number;
  executedAt: string;
}

export async function runMigrationsAndVerify(options?: {
  overrideUrl?: string;
  migrationsFolder?: string;
}): Promise<MigrationVerificationReport> {
  const migrationsFolder = options?.migrationsFolder ?? MIGRATIONS_DIR;
  const { db, sqlClient, connection } = createNeonHttpClient({
    preferUnpooled: true,
    overrideUrl: options?.overrideUrl,
  });

  await migrate(db, { migrationsFolder });

  const tableRows = await sqlClient`
    SELECT table_name
    FROM information_schema.tables
    WHERE table_schema = 'public'
      AND table_type = 'BASE TABLE'
    ORDER BY table_name ASC
  `;
  const presentSet = new Set(tableRows.map((row) => String(row.table_name)));
  const missingTables = EXPECTED_PUBLIC_TABLES.filter((table) => !presentSet.has(table));

  const constraintRows = await sqlClient`
    SELECT conname
    FROM pg_constraint c
    INNER JOIN pg_namespace n ON n.oid = c.connamespace
    WHERE n.nspname = 'public'
  `;
  const presentConstraints = new Set(constraintRows.map((row) => String(row.conname)));
  const missingConstraints = EXPECTED_CRITICAL_CONSTRAINTS.filter(
    (name) => !presentConstraints.has(name),
  );

  const migrationCountRows = await sqlClient`
    SELECT COUNT(*)::int AS total
    FROM drizzle.__drizzle_migrations
  `;
  const appliedMigrationsCount = Number(migrationCountRows[0]?.total ?? 0);

  const ok = missingTables.length === 0 && missingConstraints.length === 0;
  const report: MigrationVerificationReport = {
    ok,
    redactedUrl: connection.redactedUrl,
    migrationsFolder,
    expectedTablesCount: EXPECTED_PUBLIC_TABLES.length,
    presentTablesCount: EXPECTED_PUBLIC_TABLES.length - missingTables.length,
    missingTables,
    missingConstraints,
    appliedMigrationsCount,
    executedAt: new Date().toISOString(),
  };

  if (!ok) {
    throw new Error(
      `Validação pós-migration falhou. Tabelas ausentes: [${missingTables.join(', ')}]; Constraints ausentes: [${missingConstraints.join(', ')}].`,
    );
  }

  return report;
}

async function main(): Promise<void> {
  const loadedFiles = loadLocalEnvFiles();
  const report = await runMigrationsAndVerify();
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
