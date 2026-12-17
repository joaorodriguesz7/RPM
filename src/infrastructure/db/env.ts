import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { DomainError } from '@/shared/errors';

export const NEON_FREE_LIMIT_MB = 1024;
export const NEON_SAFE_BUDGET_MB = 768; // 25% mandatory free headroom (Gate G6 / ADR-0003)

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);
const ALLOWED_PROTOCOLS = new Set(['postgres:', 'postgresql:']);
const REQUIRED_REMOTE_SSL_MODES = new Set(['require', 'verify-ca', 'verify-full']);
const SENSITIVE_QUERY_KEYS = new Set([
  'password',
  'pass',
  'secret',
  'token',
  'apikey',
  'api_key',
  'auth',
  'access_token',
]);

export interface ValidatedDatabaseUrl {
  url: string;
  host: string;
  database: string;
  isRemote: boolean;
  isNeon: boolean;
  sslMode: string | null;
  redactedUrl: string;
}

export interface DatabaseEnvConfig {
  databaseUrl: ValidatedDatabaseUrl | null;
  databaseUrlUnpooled: ValidatedDatabaseUrl | null;
  migrationUrl: ValidatedDatabaseUrl | null;
}

/**
 * Loads `.env.local` and `.env` in CLI scripts using Node's native `process.loadEnvFile()`.
 * Existing shell environment variables keep precedence; missing files are safely ignored.
 */
export function loadLocalEnvFiles(baseDir = process.cwd()): string[] {
  const loaded: string[] = [];
  const loadEnv = (process as NodeJS.Process & { loadEnvFile?: (path?: string) => void }).loadEnvFile;
  if (typeof loadEnv !== 'function') {
    return loaded;
  }

  for (const filename of ['.env.local', '.env']) {
    const filePath = resolve(/*turbopackIgnore: true*/ baseDir, filename);
    if (!existsSync(/*turbopackIgnore: true*/ filePath)) continue;
    try {
      loadEnv(/*turbopackIgnore: true*/ filePath);
      loaded.push(filename);
    } catch (error: unknown) {
      const code = (error as NodeJS.ErrnoException | null)?.code;
      if (code === 'ENOENT') continue;
      throw new DomainError(
        'INTERNAL_ERROR',
        `Falha ao carregar arquivo de ambiente ${filename} (detalhes omitidos por segurança).`,
        500,
      );
    }
  }

  return loaded;
}

/**
 * Masks credentials and sensitive query parameters from any PostgreSQL connection string.
 * Safe for logs, telemetry, and error messages.
 */
export function redactDatabaseUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '<empty-database-url>';

  try {
    const parsed = new URL(trimmed);
    const hasAuth = Boolean(parsed.username || parsed.password);
    if (hasAuth) {
      parsed.username = '***';
      parsed.password = '***';
    }
    for (const key of [...parsed.searchParams.keys()]) {
      if (SENSITIVE_QUERY_KEYS.has(key.toLowerCase())) {
        parsed.searchParams.set(key, '***');
      }
    }
    return parsed.toString();
  } catch {
    return '<unparseable-database-url>';
  }
}

/**
 * Sanitizes arbitrary error messages so credentials in connection strings can never leak.
 */
export function sanitizeErrorMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  return raw
    .replace(/postgres(?:ql)?:\/\/[^\s"'`]+/gi, (match) => redactDatabaseUrl(match))
    .replace(/\bBearer\s+\S+/gi, 'Bearer ***')
    .replace(/scrypt\$[^\s"'`]+/gi, 'scrypt$***')
    .replace(
      /(password|pass|secret|token|auth|access_token|refresh_token|code_verifier|apikey|api_key)=([^&\s]+)/gi,
      '$1=***',
    );
}

/**
 * Validates a PostgreSQL / Neon URL and enforces TLS (`sslmode=require` or stricter)
 * for all remote hosts (including `*.neon.tech`). Never includes credentials in errors.
 */
export function validateDatabaseUrl(
  rawUrl: string,
  envVarName: 'DATABASE_URL' | 'DATABASE_URL_UNPOOLED' = 'DATABASE_URL',
): ValidatedDatabaseUrl {
  const trimmed = rawUrl.trim();
  const redacted = redactDatabaseUrl(trimmed);

  if (!trimmed) {
    throw new DomainError(
      'SERVICE_UNAVAILABLE',
      `Variável ${envVarName} está vazia ou não configurada.`,
      503,
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new DomainError(
      'VALIDATION_ERROR',
      `${envVarName} possui formato de URL inválido (${redacted}).`,
      500,
    );
  }

  if (!ALLOWED_PROTOCOLS.has(parsed.protocol)) {
    throw new DomainError(
      'VALIDATION_ERROR',
      `${envVarName} deve usar protocolo postgres:// ou postgresql:// (${redacted}).`,
      500,
    );
  }

  const host = parsed.hostname.toLowerCase();
  if (!host) {
    throw new DomainError(
      'VALIDATION_ERROR',
      `${envVarName} não informa um host PostgreSQL válido (${redacted}).`,
      500,
    );
  }

  const database = parsed.pathname.replace(/^\/+/, '');
  if (!database) {
    throw new DomainError(
      'VALIDATION_ERROR',
      `${envVarName} deve especificar o nome do banco de dados (${redacted}).`,
      500,
    );
  }

  const isLocal = LOCAL_HOSTS.has(host);
  const isRemote = !isLocal;
  const isNeon = host.endsWith('.neon.tech') || host === 'neon.tech';
  const sslModes = parsed.searchParams
    .getAll('sslmode')
    .map((m) => m.trim().toLowerCase())
    .filter((m) => m.length > 0);
  const sslMode = sslModes[sslModes.length - 1] ?? null;

  if (
    isRemote &&
    (sslModes.length === 0 || !sslModes.every((mode) => REQUIRED_REMOTE_SSL_MODES.has(mode)))
  ) {
    throw new DomainError(
      'VALIDATION_ERROR',
      `${envVarName} para host remoto (${host}) exige TLS explícito com sslmode=require (ou verify-ca/verify-full). URL: ${redacted}`,
      500,
    );
  }

  return {
    url: trimmed,
    host,
    database,
    isRemote,
    isNeon,
    sslMode,
    redactedUrl: redacted,
  };
}

/**
 * Reads and validates `DATABASE_URL` and `DATABASE_URL_UNPOOLED` from `process.env`.
 */
export function getDatabaseEnvConfig(): DatabaseEnvConfig {
  const rawPooled = process.env.DATABASE_URL?.trim();
  const rawUnpooled = process.env.DATABASE_URL_UNPOOLED?.trim();

  const databaseUrl = rawPooled ? validateDatabaseUrl(rawPooled, 'DATABASE_URL') : null;
  const databaseUrlUnpooled = rawUnpooled
    ? validateDatabaseUrl(rawUnpooled, 'DATABASE_URL_UNPOOLED')
    : null;

  return {
    databaseUrl,
    databaseUrlUnpooled,
    migrationUrl: databaseUrlUnpooled ?? databaseUrl,
  };
}
