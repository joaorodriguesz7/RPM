import { neon } from '@neondatabase/serverless';
import { drizzle, type NeonHttpDatabase } from 'drizzle-orm/neon-http';
import { DomainError } from '@/shared/errors';
import { dbSchema, type DbSchema } from './schema';

export type DatabaseClient = NeonHttpDatabase<DbSchema>;

let cachedClient: DatabaseClient | null = null;
let cachedUrl: string | null = null;

/**
 * Checks whether a Postgres/Neon connection string is present in server env.
 * Never throws at import/build time.
 */
export function isDatabaseConfigured(): boolean {
  const url = process.env.DATABASE_URL?.trim();
  return Boolean(url && url.length > 0);
}

/**
 * Lazy server-only Drizzle ORM client over @neondatabase/serverless HTTP transport.
 * Safe to import during Next.js static builds when DATABASE_URL is absent;
 * throws explicit 503 DomainError only when invoked without configuration.
 */
export function getDb(): DatabaseClient {
  if (typeof window !== 'undefined') {
    throw new DomainError(
      'INTERNAL_ERROR',
      'O cliente de banco de dados só pode ser utilizado em contexto server-only.',
      500,
    );
  }

  const connectionUrl = process.env.DATABASE_URL?.trim();
  if (!connectionUrl) {
    throw new DomainError(
      'SERVICE_UNAVAILABLE',
      'Banco de dados não configurado neste ambiente (DATABASE_URL ausente).',
      503,
    );
  }

  if (cachedClient && cachedUrl === connectionUrl) {
    return cachedClient;
  }

  const sqlClient = neon(connectionUrl);
  cachedClient = drizzle(sqlClient, { schema: dbSchema });
  cachedUrl = connectionUrl;
  return cachedClient;
}

export { dbSchema };
