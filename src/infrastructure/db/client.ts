import { neon, Pool, type NeonQueryFunction } from '@neondatabase/serverless';
import { drizzle as drizzleHttp, type NeonHttpDatabase } from 'drizzle-orm/neon-http';
import { drizzle as drizzleServerless, type NeonDatabase } from 'drizzle-orm/neon-serverless';
import { DomainError } from '@/shared/errors';
import { validateDatabaseUrl, type ValidatedDatabaseUrl } from './env';
import { dbSchema, type DbSchema } from './schema';

export type DatabaseClient = NeonHttpDatabase<DbSchema>;
export type TransactionalDatabaseClient = NeonDatabase<DbSchema>;
export type RawNeonSqlClient = NeonQueryFunction<false, false>;

let cachedClient: DatabaseClient | null = null;
let cachedUrl: string | null = null;

function assertServerContext(): void {
  if (typeof window !== 'undefined') {
    throw new DomainError(
      'INTERNAL_ERROR',
      'O cliente de banco de dados só pode ser utilizado em contexto server-only.',
      500,
    );
  }
}

/**
 * Checks whether a Postgres/Neon connection string is present in server env.
 * Never throws at import/build time.
 */
export function isDatabaseConfigured(): boolean {
  const url = process.env.DATABASE_URL?.trim();
  return Boolean(url && url.length > 0);
}

/**
 * Resets cached HTTP client (intended for test isolation).
 */
export function resetDbClientCache(): void {
  cachedClient = null;
  cachedUrl = null;
}

/**
 * Lazy server-only Drizzle ORM client over @neondatabase/serverless HTTP transport.
 * Enforces TLS validation for remote Neon hosts and never leaks credentials in errors.
 */
export function getDb(): DatabaseClient {
  assertServerContext();

  const rawConnectionUrl = process.env.DATABASE_URL?.trim();
  if (!rawConnectionUrl) {
    throw new DomainError(
      'SERVICE_UNAVAILABLE',
      'Banco de dados não configurado neste ambiente (DATABASE_URL ausente).',
      503,
    );
  }

  const validated = validateDatabaseUrl(rawConnectionUrl, 'DATABASE_URL');

  if (cachedClient && cachedUrl === validated.url) {
    return cachedClient;
  }

  const sqlClient = neon(validated.url);
  cachedClient = drizzleHttp(sqlClient, { schema: dbSchema });
  cachedUrl = validated.url;
  return cachedClient;
}

/**
 * Creates a raw Neon HTTP SQL client and validated connection metadata.
 * Prefers `DATABASE_URL_UNPOOLED` when `preferUnpooled` is true (e.g. migrations/DDL).
 */
export function createNeonHttpClient(options?: {
  preferUnpooled?: boolean;
  overrideUrl?: string;
}): {
  sqlClient: RawNeonSqlClient;
  db: DatabaseClient;
  connection: ValidatedDatabaseUrl;
} {
  assertServerContext();

  const preferUnpooled = options?.preferUnpooled ?? false;
  const rawOverride = options?.overrideUrl?.trim();
  const rawUnpooled = process.env.DATABASE_URL_UNPOOLED?.trim();
  const rawPooled = process.env.DATABASE_URL?.trim();

  let selectedRaw: string | undefined;
  let envName: 'DATABASE_URL' | 'DATABASE_URL_UNPOOLED' = 'DATABASE_URL';

  if (rawOverride) {
    selectedRaw = rawOverride;
  } else if (preferUnpooled && rawUnpooled) {
    selectedRaw = rawUnpooled;
    envName = 'DATABASE_URL_UNPOOLED';
  } else if (rawPooled) {
    selectedRaw = rawPooled;
    envName = 'DATABASE_URL';
  } else if (rawUnpooled) {
    selectedRaw = rawUnpooled;
    envName = 'DATABASE_URL_UNPOOLED';
  }

  if (!selectedRaw) {
    throw new DomainError(
      'SERVICE_UNAVAILABLE',
      'Banco de dados não configurado neste ambiente (DATABASE_URL/DATABASE_URL_UNPOOLED ausentes).',
      503,
    );
  }

  const connection = validateDatabaseUrl(selectedRaw, envName);
  const sqlClient = neon(connection.url);
  const db = drizzleHttp(sqlClient, { schema: dbSchema });

  return { sqlClient, db, connection };
}

/**
 * Creates a WebSocket-backed Neon Pool + Drizzle client supporting full ACID interactive
 * transactions (`BEGIN / COMMIT / ROLLBACK`), intended for ETL runs and integration tests.
 * Callers MUST invoke `close()` in a `finally` block.
 */
export function createTransactionalDb(options?: {
  preferUnpooled?: boolean;
  overrideUrl?: string;
}): {
  pool: Pool;
  db: TransactionalDatabaseClient;
  connection: ValidatedDatabaseUrl;
  close: () => Promise<void>;
} {
  assertServerContext();

  const preferUnpooled = options?.preferUnpooled ?? true;
  const rawOverride = options?.overrideUrl?.trim();
  const rawUnpooled = process.env.DATABASE_URL_UNPOOLED?.trim();
  const rawPooled = process.env.DATABASE_URL?.trim();

  let selectedRaw: string | undefined;
  let envName: 'DATABASE_URL' | 'DATABASE_URL_UNPOOLED' = 'DATABASE_URL';

  if (rawOverride) {
    selectedRaw = rawOverride;
  } else if (preferUnpooled && rawUnpooled) {
    selectedRaw = rawUnpooled;
    envName = 'DATABASE_URL_UNPOOLED';
  } else if (rawPooled) {
    selectedRaw = rawPooled;
    envName = 'DATABASE_URL';
  } else if (rawUnpooled) {
    selectedRaw = rawUnpooled;
    envName = 'DATABASE_URL_UNPOOLED';
  }

  if (!selectedRaw) {
    throw new DomainError(
      'SERVICE_UNAVAILABLE',
      'Banco de dados não configurado neste ambiente (DATABASE_URL ausente).',
      503,
    );
  }

  const connection = validateDatabaseUrl(selectedRaw, envName);
  const pool = new Pool({ connectionString: connection.url });
  const db = drizzleServerless(pool, { schema: dbSchema });

  return {
    pool,
    db,
    connection,
    close: async () => {
      await pool.end();
    },
  };
}

export { dbSchema };
