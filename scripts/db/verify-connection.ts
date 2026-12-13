import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createNeonHttpClient } from '@/infrastructure/db/client';
import {
  getDatabaseEnvConfig,
  loadLocalEnvFiles,
  sanitizeErrorMessage,
} from '@/infrastructure/db/env';

export interface ConnectionVerificationReport {
  ok: boolean;
  redactedUrl: string;
  host: string;
  database: string;
  isNeon: boolean;
  isRemote: boolean;
  sslModeConfigured: string | null;
  sslActive: string | null;
  transportSecurity: 'neon-https-tls' | 'postgres-ssl' | 'local';
  serverVersion: string;
  postgresMajorVersion: number | null;
  publicTablesCount: number;
  publicTables: string[];
  checkedAt: string;
}

function parsePostgresMajorVersion(serverVersion: string): number | null {
  const match = /^(\d+)/.exec(serverVersion.trim());
  if (!match?.[1]) return null;
  const parsed = Number.parseInt(match[1], 10);
  return Number.isFinite(parsed) ? parsed : null;
}

export async function verifyNeonConnection(options?: {
  preferUnpooled?: boolean;
  overrideUrl?: string;
}): Promise<ConnectionVerificationReport> {
  const { sqlClient, connection } = createNeonHttpClient(options);

  const pingRows = await sqlClient`SELECT 1 AS ok`;
  const pingOk = Number(pingRows[0]?.ok) === 1;
  if (!pingOk) {
    throw new Error('SELECT 1 não retornou valor esperado.');
  }

  const versionRows = await sqlClient`
    SELECT
      current_setting('server_version') AS server_version,
      current_setting('ssl', true) AS ssl_active,
      current_database() AS database_name
  `;
  const serverVersion = String(versionRows[0]?.server_version ?? '');
  const sslActive = versionRows[0]?.ssl_active ? String(versionRows[0].ssl_active) : null;
  const postgresMajorVersion = parsePostgresMajorVersion(serverVersion);

  if (postgresMajorVersion === null || postgresMajorVersion < 15) {
    throw new Error(
      `PostgreSQL >= 15 é obrigatório (para UNIQUE NULLS NOT DISTINCT). Detectado: ${serverVersion || 'desconhecido'}.`,
    );
  }

  // `@neondatabase/serverless` connects to *.neon.tech exclusively over HTTPS/TLS 1.3;
  // behind Neon's TLS-terminating edge proxy, the internal Postgres GUC `ssl` reports `off`.
  // Non-Neon remote Postgres servers must still report `ssl=on`.
  if (connection.isRemote && !connection.isNeon && sslActive && sslActive.toLowerCase() !== 'on') {
    throw new Error(
      `Conexão remota sem TLS ativo no servidor (ssl=${sslActive}) para ${connection.redactedUrl}.`,
    );
  }

  const transportSecurity: ConnectionVerificationReport['transportSecurity'] = connection.isNeon
    ? 'neon-https-tls'
    : connection.isRemote
      ? 'postgres-ssl'
      : 'local';

  const tableRows = await sqlClient`
    SELECT table_name
    FROM information_schema.tables
    WHERE table_schema = 'public'
      AND table_type = 'BASE TABLE'
    ORDER BY table_name ASC
  `;
  const publicTables = tableRows.map((row) => String(row.table_name));

  return {
    ok: true,
    redactedUrl: connection.redactedUrl,
    host: connection.host,
    database: String(versionRows[0]?.database_name ?? connection.database),
    isNeon: connection.isNeon,
    isRemote: connection.isRemote,
    sslModeConfigured: connection.sslMode,
    sslActive,
    transportSecurity,
    serverVersion,
    postgresMajorVersion,
    publicTablesCount: publicTables.length,
    publicTables,
    checkedAt: new Date().toISOString(),
  };
}

async function main(): Promise<void> {
  const loadedFiles = loadLocalEnvFiles();
  const envConfig = getDatabaseEnvConfig();

  if (!envConfig.databaseUrl && !envConfig.databaseUrlUnpooled) {
    console.error(
      JSON.stringify(
        {
          ok: false,
          error: 'DATABASE_URL não configurada no ambiente ou em .env.local/.env.',
          loadedEnvFiles: loadedFiles,
        },
        null,
        2,
      ),
    );
    process.exitCode = 1;
    return;
  }

  const report = await verifyNeonConnection({ preferUnpooled: false });
  console.log(
    JSON.stringify(
      {
        loadedEnvFiles: loadedFiles,
        hasUnpooledUrl: Boolean(envConfig.databaseUrlUnpooled),
        unpooledRedactedUrl: envConfig.databaseUrlUnpooled?.redactedUrl ?? null,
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
