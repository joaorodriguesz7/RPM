import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';
import { and, eq, lte } from 'drizzle-orm';
import { getDb, type DatabaseClient } from '@/infrastructure/db/client';
import { sanitizeErrorMessage } from '@/infrastructure/db/env';
import { accounts, sessions, users, verificationTokens } from '@/infrastructure/db/schema';
import { DomainError, createApiErrorEnvelope } from '@/shared/errors';
import {
  CREDENTIALS_PROVIDER,
  GOOGLE_PROVIDER,
  normalizeEmail,
  normalizeUserRole,
  type CredentialsAccountRecord,
  type IdentityRepository,
  type IdentityUserRecord,
  type SessionWithUserRecord,
  type VerificationTokenRecord,
} from '../domain/auth-contracts';

export const SESSION_COOKIE_NAME = 'rpm_session';
export const OAUTH_STATE_COOKIE_NAME = 'rpm_oauth_state';
export const SESSION_TTL_SECONDS = 1_209_600; // 14 days
export const OAUTH_STATE_TTL_SECONDS = 600; // 10 minutes
export const PRIVATE_NO_STORE_CACHE_CONTROL = 'private, no-store';
export const MAX_JSON_BODY_BYTES = 16_384; // 16 KB

const OPAQUE_TOKEN_REGEX = /^[A-Za-z0-9_-]{16,256}$/;
const SAFE_HOST_REGEX = /^[a-z0-9.-]+(?::\d{1,5})?$/i;
const FORBIDDEN_JSON_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export class PayloadTooLargeError extends Error {
  readonly maxBytes: number;

  constructor(maxBytes: number) {
    super(`O corpo da requisição excede o limite máximo permitido (${maxBytes} bytes).`);
    this.name = 'PayloadTooLargeError';
    this.maxBytes = maxBytes;
  }
}

export class RateLimitExceededError extends Error {
  readonly retryAfterSeconds: number;

  constructor(retryAfterSeconds: number) {
    super('Muitas tentativas em um curto intervalo. Aguarde antes de tentar novamente.');
    this.name = 'RateLimitExceededError';
    this.retryAfterSeconds = Math.max(1, Math.ceil(retryAfterSeconds));
  }
}

export function generateOpaqueToken(numBytes = 32): string {
  return randomBytes(numBytes).toString('base64url');
}

export function hashOpaqueToken(rawToken: string): string {
  return createHash('sha256').update(rawToken, 'utf8').digest('hex');
}

export function computePkceS256Challenge(codeVerifier: string): string {
  return createHash('sha256').update(codeVerifier, 'utf8').digest('base64url');
}

export function constantTimeEqualStrings(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) {
    return false;
  }
  return timingSafeEqual(bufA, bufB);
}

export function readCookieValue(request: Request, cookieName: string): string | null {
  const header = request.headers.get('cookie');
  if (!header) return null;

  const pairs = header.split(';');
  for (const pair of pairs) {
    const eqIndex = pair.indexOf('=');
    if (eqIndex <= 0) continue;
    const name = pair.slice(0, eqIndex).trim();
    if (name !== cookieName) continue;
    const rawValue = pair.slice(eqIndex + 1).trim();
    if (!rawValue) return null;
    try {
      return decodeURIComponent(rawValue);
    } catch {
      return rawValue;
    }
  }
  return null;
}

export function readSessionTokenFromRequest(request: Request): string | null {
  const value = readCookieValue(request, SESSION_COOKIE_NAME);
  if (!value || !OPAQUE_TOKEN_REGEX.test(value)) {
    return null;
  }
  return value;
}

export function readOAuthStateCookieFromRequest(request: Request): string | null {
  const value = readCookieValue(request, OAUTH_STATE_COOKIE_NAME);
  if (!value || !/^[0-9a-f]{64}$/i.test(value)) {
    return null;
  }
  return value.toLowerCase();
}

function isProductionEnv(): boolean {
  return process.env.NODE_ENV === 'production';
}

export function buildSessionSetCookieHeader(
  rawToken: string,
  maxAgeSeconds = SESSION_TTL_SECONDS,
): string {
  const parts = [
    `${SESSION_COOKIE_NAME}=${rawToken}`,
    'HttpOnly',
    ...(isProductionEnv() ? ['Secure'] : []),
    'SameSite=Lax',
    'Path=/',
    `Max-Age=${Math.max(0, Math.trunc(maxAgeSeconds))}`,
  ];
  return parts.join('; ');
}

export function buildClearSessionCookieHeader(): string {
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'HttpOnly',
    ...(isProductionEnv() ? ['Secure'] : []),
    'SameSite=Lax',
    'Path=/',
    'Max-Age=0',
  ];
  return parts.join('; ');
}

export function buildOAuthStateCookieHeader(
  stateHash: string,
  maxAgeSeconds = OAUTH_STATE_TTL_SECONDS,
): string {
  const parts = [
    `${OAUTH_STATE_COOKIE_NAME}=${stateHash}`,
    'HttpOnly',
    ...(isProductionEnv() ? ['Secure'] : []),
    'SameSite=Lax',
    'Path=/api/v1/auth/google/callback',
    `Max-Age=${Math.max(0, Math.trunc(maxAgeSeconds))}`,
  ];
  return parts.join('; ');
}

export function buildClearOAuthStateCookieHeader(): string {
  const parts = [
    `${OAUTH_STATE_COOKIE_NAME}=`,
    'HttpOnly',
    ...(isProductionEnv() ? ['Secure'] : []),
    'SameSite=Lax',
    'Path=/api/v1/auth/google/callback',
    'Max-Age=0',
  ];
  return parts.join('; ');
}

function collectAllowedHosts(request: Request): Set<string> {
  const allowed = new Set<string>();

  const appUrl = process.env.NEXT_PUBLIC_APP_URL?.trim();
  let hasConfiguredAppUrl = false;
  if (appUrl) {
    try {
      const parsedAppUrl = new URL(appUrl);
      if (parsedAppUrl.host) {
        allowed.add(parsedAppUrl.host.toLowerCase());
        hasConfiguredAppUrl = true;
      }
    } catch {
      // Ignore malformed NEXT_PUBLIC_APP_URL
    }
  }

  try {
    const reqUrl = new URL(request.url);
    if (reqUrl.host) {
      allowed.add(reqUrl.host.toLowerCase());
    }
  } catch {
    // Ignore unparseable request URL
  }

  const hostHeader = request.headers.get('host')?.trim().toLowerCase();
  if (hostHeader && SAFE_HOST_REGEX.test(hostHeader)) {
    allowed.add(hostHeader);
  }

  // Only consult X-Forwarded-Host when NEXT_PUBLIC_APP_URL is NOT explicitly configured,
  // using the rightmost hop appended by the trusted edge proxy.
  if (!hasConfiguredAppUrl) {
    const forwardedParts = (request.headers.get('x-forwarded-host') ?? '')
      .split(',')
      .map((part) => part.trim().toLowerCase())
      .filter(Boolean);
    const rightmostForwardedHost = forwardedParts[forwardedParts.length - 1];
    if (rightmostForwardedHost && SAFE_HOST_REGEX.test(rightmostForwardedHost)) {
      allowed.add(rightmostForwardedHost);
    }
  }

  return allowed;
}

function isAllowedOriginScheme(protocol: string): boolean {
  if (process.env.NODE_ENV === 'production') {
    return protocol === 'https:';
  }
  return protocol === 'http:' || protocol === 'https:';
}

/**
 * Enforces strict same-origin CSRF protection on all state-changing mutations (`POST`, `PATCH`, `DELETE`).
 * - Rejects any `Sec-Fetch-Site` value other than `'same-origin'` (`cross-site`, `same-site`, `none`).
 * - Validates `Origin` or `Referer` against allowed hosts and protocol (`https:` in production).
 * - Fails closed (`403 FORBIDDEN`) when both `Origin` and `Referer` are absent unless the
 *   non-simple custom header `X-Requested-With: RPM` is explicitly present.
 */
export function assertSameOriginMutation(request: Request): void {
  const secFetchSite = request.headers.get('sec-fetch-site')?.trim().toLowerCase();
  if (secFetchSite && secFetchSite !== 'same-origin') {
    throw new DomainError(
      'FORBIDDEN',
      'Requisição cross-site ou same-site não autorizada pela proteção CSRF (CSRF_REJECTED).',
      403,
    );
  }

  const allowedHosts = collectAllowedHosts(request);

  const originHeader = request.headers.get('origin')?.trim();
  if (originHeader !== undefined && originHeader.length > 0) {
    if (originHeader.toLowerCase() === 'null') {
      throw new DomainError(
        'FORBIDDEN',
        'Cabeçalho Origin nulo rejeitado pela proteção CSRF (CSRF_REJECTED).',
        403,
      );
    }
    let parsedOrigin: URL;
    try {
      parsedOrigin = new URL(originHeader);
    } catch {
      throw new DomainError(
        'FORBIDDEN',
        'Cabeçalho Origin inválido rejeitado pela proteção CSRF (CSRF_REJECTED).',
        403,
      );
    }
    if (
      !isAllowedOriginScheme(parsedOrigin.protocol) ||
      !allowedHosts.has(parsedOrigin.host.toLowerCase())
    ) {
      throw new DomainError(
        'FORBIDDEN',
        'Origem da requisição não autorizada pela proteção CSRF (CSRF_REJECTED).',
        403,
      );
    }
    return;
  }

  const refererHeader = request.headers.get('referer')?.trim();
  if (refererHeader !== undefined && refererHeader.length > 0) {
    let parsedReferer: URL;
    try {
      parsedReferer = new URL(refererHeader);
    } catch {
      throw new DomainError(
        'FORBIDDEN',
        'Cabeçalho Referer inválido rejeitado pela proteção CSRF (CSRF_REJECTED).',
        403,
      );
    }
    if (
      !isAllowedOriginScheme(parsedReferer.protocol) ||
      !allowedHosts.has(parsedReferer.host.toLowerCase())
    ) {
      throw new DomainError(
        'FORBIDDEN',
        'Origem Referer não autorizada pela proteção CSRF (CSRF_REJECTED).',
        403,
      );
    }
    return;
  }

  // Fail closed when both Origin and Referer are missing: require explicit custom header
  // (browsers cannot attach X-Requested-With cross-origin without triggering CORS preflight).
  const requestedWith = request.headers.get('x-requested-with')?.trim();
  if (requestedWith === 'RPM') {
    return;
  }

  throw new DomainError(
    'FORBIDDEN',
    'Cabeçalhos de origem ausentes na requisição mutável (CSRF_REJECTED).',
    403,
  );
}

export class SlidingWindowRateLimiter {
  private readonly maxAttempts: number;
  private readonly windowMs: number;
  private readonly maxKeys: number;
  private readonly buckets = new Map<string, number[]>();
  private lastPruneAtMs = 0;

  constructor(maxAttempts = 10, windowMs = 15 * 60 * 1000, maxKeys = 5_000) {
    this.maxAttempts = maxAttempts;
    this.windowMs = windowMs;
    this.maxKeys = maxKeys;
  }

  get size(): number {
    return this.buckets.size;
  }

  consume(
    key: string,
    nowMs = Date.now(),
  ): { allowed: boolean; remaining: number; retryAfterSeconds: number } {
    if (this.buckets.size >= this.maxKeys && nowMs - this.lastPruneAtMs >= 60_000) {
      this.prune(nowMs);
      this.lastPruneAtMs = nowMs;
    }

    const cutoff = nowMs - this.windowMs;
    const existing = this.buckets.get(key) ?? [];
    const active = existing.filter((ts) => ts > cutoff);

    if (!this.buckets.has(key) && this.buckets.size >= this.maxKeys) {
      // Bounded memory O(1) eviction of oldest inserted bucket prevents heap/CPU DoS
      const oldestKey = this.buckets.keys().next().value;
      if (oldestKey !== undefined) {
        this.buckets.delete(oldestKey);
      }
    }

    if (active.length >= this.maxAttempts) {
      const oldestActive = active[0] ?? nowMs;
      const retryAfterMs = Math.max(1_000, oldestActive + this.windowMs - nowMs);
      this.buckets.delete(key);
      this.buckets.set(key, active);
      return {
        allowed: false,
        remaining: 0,
        retryAfterSeconds: Math.ceil(retryAfterMs / 1000),
      };
    }

    active.push(nowMs);
    this.buckets.delete(key);
    this.buckets.set(key, active);
    return {
      allowed: true,
      remaining: Math.max(0, this.maxAttempts - active.length),
      retryAfterSeconds: 0,
    };
  }

  private prune(nowMs: number): void {
    const cutoff = nowMs - this.windowMs;
    for (const [key, timestamps] of this.buckets.entries()) {
      const active = timestamps.filter((ts) => ts > cutoff);
      if (active.length === 0) {
        this.buckets.delete(key);
      } else {
        this.buckets.set(key, active);
      }
    }
  }

  reset(): void {
    this.buckets.clear();
    this.lastPruneAtMs = 0;
  }
}

export const AUTH_RATE_LIMIT_MAX = 10;
export const AUTH_RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;

export const authRateLimiter = new SlidingWindowRateLimiter(
  AUTH_RATE_LIMIT_MAX,
  AUTH_RATE_LIMIT_WINDOW_MS,
);

export function resetAuthRateLimiterForTesting(): void {
  authRateLimiter.reset();
}

export function extractRateLimitClientKey(request: Request, scope: string): string {
  // Prefer single-IP edge-overwritten headers; when falling back to X-Forwarded-For,
  // select the RIGHTMOST entry (reverse-proxy append order) to prevent leftmost spoofing.
  const vercelIp = request.headers
    .get('x-vercel-forwarded-for')
    ?.split(',')
    .map((part) => part.trim())
    .filter(Boolean)
    .at(-1);
  const cfIp = request.headers.get('cf-connecting-ip')?.trim();
  const realIp = request.headers.get('x-real-ip')?.trim();
  const forwardedRightmost = request.headers
    .get('x-forwarded-for')
    ?.split(',')
    .map((part) => part.trim())
    .filter(Boolean)
    .at(-1);

  const clientIdentifier = vercelIp || cfIp || realIp || forwardedRightmost || 'local';
  const digest = createHash('sha256').update(clientIdentifier, 'utf8').digest('hex').slice(0, 16);
  return `${scope}:${digest}`;
}

export function enforceAuthRateLimit(request: Request, scope: 'login' | 'register' | 'oauth'): void {
  const key = extractRateLimitClientKey(request, scope);
  const verdict = authRateLimiter.consume(key);
  if (!verdict.allowed) {
    throw new RateLimitExceededError(verdict.retryAfterSeconds);
  }
}

export function enforceEmailAuthRateLimit(
  normalizedEmail: string,
  scope: 'login' | 'register',
): void {
  const digest = createHash('sha256').update(normalizedEmail, 'utf8').digest('hex').slice(0, 16);
  const verdict = authRateLimiter.consume(`${scope}:email:${digest}`);
  if (!verdict.allowed) {
    throw new RateLimitExceededError(verdict.retryAfterSeconds);
  }
}

function hasForbiddenPrototypeKeys(value: unknown, depth = 0): boolean {
  if (depth > 8 || value === null || typeof value !== 'object') {
    return false;
  }
  if (Array.isArray(value)) {
    return value.some((item) => hasForbiddenPrototypeKeys(item, depth + 1));
  }
  const keys = Object.keys(value as Record<string, unknown>);
  for (const key of keys) {
    if (FORBIDDEN_JSON_KEYS.has(key)) {
      return true;
    }
    if (hasForbiddenPrototypeKeys((value as Record<string, unknown>)[key], depth + 1)) {
      return true;
    }
  }
  return false;
}

async function readBoundedBodyText(request: Request, maxBytes: number): Promise<string> {
  const contentLengthHeader = request.headers.get('content-length');
  if (contentLengthHeader !== null) {
    const declaredLength = Number(contentLengthHeader.trim());
    if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
      throw new PayloadTooLargeError(maxBytes);
    }
  }

  if (!request.body) {
    return '';
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;

      if (totalBytes + value.byteLength > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw new PayloadTooLargeError(maxBytes);
      }

      chunks.push(value);
      totalBytes += value.byteLength;
    }
  } catch (error: unknown) {
    if (error instanceof PayloadTooLargeError) {
      throw error;
    }
    throw new DomainError('VALIDATION_ERROR', 'Não foi possível ler o corpo da requisição.', 400);
  }

  return Buffer.concat(chunks).toString('utf8');
}

/**
 * Enforces `Content-Type: application/json` (415), bounded payload size <= 16 KB (413),
 * valid JSON object parsing (400), and prototype-pollution key rejection (400).
 */
export async function readStrictJsonBody(
  request: Request,
  maxBytes = MAX_JSON_BODY_BYTES,
): Promise<Record<string, unknown>> {
  const rawContentType = request.headers.get('content-type') ?? '';
  const mediaType = rawContentType.split(';')[0]?.trim().toLowerCase() ?? '';
  if (mediaType !== 'application/json') {
    throw new DomainError(
      'VALIDATION_ERROR',
      'Cabeçalho Content-Type deve ser application/json.',
      415,
      [{ field: 'content-type', message: 'Utilize Content-Type: application/json.' }],
    );
  }

  const text = await readBoundedBodyText(request, maxBytes);
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new DomainError('VALIDATION_ERROR', 'Corpo JSON inválido ou malformado.', 400);
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new DomainError(
      'VALIDATION_ERROR',
      'O corpo da requisição deve ser um objeto JSON.',
      400,
    );
  }

  if (hasForbiddenPrototypeKeys(parsed)) {
    throw new DomainError(
      'VALIDATION_ERROR',
      'O corpo da requisição contém chaves não permitidas.',
      400,
    );
  }

  return parsed as Record<string, unknown>;
}

export function createPrivateJsonResponse(
  payload: unknown,
  status: number,
  requestId: string,
  extraHeaders?: Record<string, string | string[]>,
): NextResponse {
  const headers = new Headers();
  headers.set('Cache-Control', PRIVATE_NO_STORE_CACHE_CONTROL);
  headers.set('X-Request-Id', requestId);

  if (extraHeaders) {
    for (const [key, value] of Object.entries(extraHeaders)) {
      if (Array.isArray(value)) {
        for (const item of value) {
          headers.append(key, item);
        }
      } else {
        headers.set(key, value);
      }
    }
  }

  return NextResponse.json(payload, { status, headers });
}

export function handlePrivateRouteError(
  error: unknown,
  requestId: string,
  routeTag: string,
  fallbackMessage = 'Erro interno ao processar a solicitação.',
): NextResponse {
  if (error instanceof PayloadTooLargeError) {
    return NextResponse.json(
      {
        error: {
          code: 'PAYLOAD_TOO_LARGE',
          message: error.message,
          requestId,
        },
      },
      {
        status: 413,
        headers: {
          'Cache-Control': PRIVATE_NO_STORE_CACHE_CONTROL,
          'X-Request-Id': requestId,
        },
      },
    );
  }

  if (error instanceof RateLimitExceededError) {
    return NextResponse.json(
      createApiErrorEnvelope('RATE_LIMITED', error.message, requestId),
      {
        status: 429,
        headers: {
          'Cache-Control': PRIVATE_NO_STORE_CACHE_CONTROL,
          'X-Request-Id': requestId,
          'Retry-After': String(error.retryAfterSeconds),
        },
      },
    );
  }

  if (error instanceof DomainError) {
    if (error.status >= 500) {
      console.error(routeTag, {
        requestId,
        code: error.code,
        status: error.status,
        error: sanitizeErrorMessage(error),
      });
    }

    const safeMessage =
      error.status >= 500
        ? error.status === 503
          ? error.message.includes('Google OAuth')
            ? error.message
            : 'Serviço temporariamente indisponível.'
          : fallbackMessage
        : error.message;

    return NextResponse.json(
      createApiErrorEnvelope(
        error.code,
        safeMessage,
        requestId,
        error.status < 500 ? error.fieldErrors : undefined,
      ),
      {
        status: error.status,
        headers: {
          'Cache-Control': PRIVATE_NO_STORE_CACHE_CONTROL,
          'X-Request-Id': requestId,
        },
      },
    );
  }

  console.error(routeTag, {
    requestId,
    error: sanitizeErrorMessage(error),
  });

  return NextResponse.json(
    createApiErrorEnvelope('INTERNAL_ERROR', fallbackMessage, requestId),
    {
      status: 500,
      headers: {
        'Cache-Control': PRIVATE_NO_STORE_CACHE_CONTROL,
        'X-Request-Id': requestId,
      },
    },
  );
}

function isPostgresUniqueViolation(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const candidate = error as { code?: unknown; cause?: { code?: unknown } };
  return candidate.code === '23505' || candidate.cause?.code === '23505';
}

function mapUserRow(row: typeof users.$inferSelect): IdentityUserRecord {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    emailVerified: row.emailVerified,
    image: row.image,
    role: normalizeUserRole(row.role),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export class DrizzleIdentityRepository implements IdentityRepository {
  private readonly getDbClient: () => DatabaseClient;

  constructor(getDbClient: () => DatabaseClient = getDb) {
    this.getDbClient = getDbClient;
  }

  async findUserById(userId: string): Promise<IdentityUserRecord | null> {
    const db = this.getDbClient();
    const rows = await db.select().from(users).where(eq(users.id, userId)).limit(1);
    const row = rows[0];
    return row ? mapUserRow(row) : null;
  }

  async findUserByEmail(normalizedEmail: string): Promise<IdentityUserRecord | null> {
    const db = this.getDbClient();
    const email = normalizeEmail(normalizedEmail);
    const rows = await db.select().from(users).where(eq(users.email, email)).limit(1);
    const row = rows[0];
    return row ? mapUserRow(row) : null;
  }

  async findCredentialsAccount(normalizedEmail: string): Promise<CredentialsAccountRecord | null> {
    const db = this.getDbClient();
    const email = normalizeEmail(normalizedEmail);
    const rows = await db
      .select({
        userId: accounts.userId,
        providerAccountId: accounts.providerAccountId,
        refreshToken: accounts.refreshToken,
      })
      .from(accounts)
      .where(
        and(eq(accounts.provider, CREDENTIALS_PROVIDER), eq(accounts.providerAccountId, email)),
      )
      .limit(1);

    const row = rows[0];
    if (!row || !row.refreshToken) {
      return null;
    }

    return {
      userId: row.userId,
      normalizedEmail: row.providerAccountId,
      passwordHash: row.refreshToken,
    };
  }

  async createUserWithCredentials(input: {
    email: string;
    name: string | null;
    passwordHash: string;
  }): Promise<IdentityUserRecord> {
    const db = this.getDbClient();
    const email = normalizeEmail(input.email);

    let insertedUser: typeof users.$inferSelect | undefined;
    try {
      const createdUsers = await db
        .insert(users)
        .values({
          email,
          name: input.name,
          role: 'user',
        })
        .returning();
      insertedUser = createdUsers[0];
    } catch (error: unknown) {
      if (isPostgresUniqueViolation(error)) {
        throw new DomainError(
          'CONFLICT',
          'Já existe uma conta cadastrada com este e-mail.',
          409,
        );
      }
      throw error;
    }

    if (!insertedUser) {
      throw new DomainError('INTERNAL_ERROR', 'Falha ao criar conta de usuário.', 500);
    }

    try {
      await db.insert(accounts).values({
        userId: insertedUser.id,
        type: CREDENTIALS_PROVIDER,
        provider: CREDENTIALS_PROVIDER,
        providerAccountId: email,
        refreshToken: input.passwordHash,
      });
    } catch (error: unknown) {
      await db.delete(users).where(eq(users.id, insertedUser.id)).catch(() => undefined);
      if (isPostgresUniqueViolation(error)) {
        throw new DomainError(
          'CONFLICT',
          'Já existe uma conta cadastrada com este e-mail.',
          409,
        );
      }
      throw error;
    }

    return mapUserRow(insertedUser);
  }

  async upsertGoogleUser(input: {
    googleSub: string;
    email: string;
    name: string | null;
    image: string | null;
    emailVerifiedAt: Date;
  }): Promise<IdentityUserRecord> {
    const db = this.getDbClient();
    const email = normalizeEmail(input.email);

    const existingOAuthRows = await db
      .select({ userId: accounts.userId })
      .from(accounts)
      .where(
        and(eq(accounts.provider, GOOGLE_PROVIDER), eq(accounts.providerAccountId, input.googleSub)),
      )
      .limit(1);

    const linkedUserId = existingOAuthRows[0]?.userId;
    if (linkedUserId) {
      const existingUser = await this.findUserById(linkedUserId);
      if (existingUser) {
        if (!existingUser.emailVerified || (!existingUser.image && input.image) || (!existingUser.name && input.name)) {
          const updated = await db
            .update(users)
            .set({
              emailVerified: existingUser.emailVerified ?? input.emailVerifiedAt,
              name: existingUser.name ?? input.name,
              image: existingUser.image ?? input.image,
              updatedAt: new Date(),
            })
            .where(eq(users.id, existingUser.id))
            .returning();
          if (updated[0]) {
            return mapUserRow(updated[0]);
          }
        }
        return existingUser;
      }
    }

    // Fail closed against Pre-Account Takeover (OWASP ASVS V2.8):
    // Never silently link an unverified credentials account to a new Google sub by email match.
    const userByEmail = await this.findUserByEmail(email);
    if (userByEmail) {
      throw new DomainError(
        'CONFLICT',
        'Já existe uma conta cadastrada com este e-mail. Entre com e-mail e senha.',
        409,
      );
    }

    const createdUsers = await db
      .insert(users)
      .values({
        email,
        name: input.name,
        image: input.image,
        emailVerified: input.emailVerifiedAt,
        role: 'user',
      })
      .returning();

    const created = createdUsers[0];
    if (!created) {
      throw new DomainError('INTERNAL_ERROR', 'Falha ao criar conta Google.', 500);
    }

    try {
      await db.insert(accounts).values({
        userId: created.id,
        type: 'oauth',
        provider: GOOGLE_PROVIDER,
        providerAccountId: input.googleSub,
      });
    } catch (error: unknown) {
      await db.delete(users).where(eq(users.id, created.id)).catch(() => undefined);
      throw error;
    }

    return mapUserRow(created);
  }

  async createSession(input: {
    sessionTokenHash: string;
    userId: string;
    expires: Date;
  }): Promise<void> {
    const db = this.getDbClient();
    await db.insert(sessions).values({
      sessionToken: input.sessionTokenHash,
      userId: input.userId,
      expires: input.expires,
    });
  }

  async findSessionWithUser(sessionTokenHash: string): Promise<SessionWithUserRecord | null> {
    const db = this.getDbClient();
    const rows = await db
      .select({
        sessionToken: sessions.sessionToken,
        userId: sessions.userId,
        expires: sessions.expires,
        user: users,
      })
      .from(sessions)
      .innerJoin(users, eq(sessions.userId, users.id))
      .where(eq(sessions.sessionToken, sessionTokenHash))
      .limit(1);

    const row = rows[0];
    if (!row) return null;

    return {
      sessionTokenHash: row.sessionToken,
      userId: row.userId,
      expires: row.expires,
      user: mapUserRow(row.user),
    };
  }

  async deleteSession(sessionTokenHash: string): Promise<void> {
    const db = this.getDbClient();
    await db.delete(sessions).where(eq(sessions.sessionToken, sessionTokenHash));
  }

  async saveVerificationToken(input: VerificationTokenRecord): Promise<void> {
    const db = this.getDbClient();
    // Opportunistically sweep expired verification tokens to protect Neon Free storage budget.
    await db
      .delete(verificationTokens)
      .where(lte(verificationTokens.expires, new Date()))
      .catch(() => undefined);
    await db.insert(verificationTokens).values({
      identifier: input.identifier,
      token: input.token,
      expires: input.expires,
    });
  }

  async consumeVerificationTokenByIdentifier(
    identifier: string,
  ): Promise<VerificationTokenRecord | null> {
    const db = this.getDbClient();
    const deleted = await db
      .delete(verificationTokens)
      .where(eq(verificationTokens.identifier, identifier))
      .returning();

    const row = deleted[0];
    if (!row) return null;

    return {
      identifier: row.identifier,
      token: row.token,
      expires: row.expires,
    };
  }

  async deleteUserById(userId: string): Promise<boolean> {
    const db = this.getDbClient();
    const deleted = await db
      .delete(users)
      .where(eq(users.id, userId))
      .returning({ id: users.id });
    return deleted.length > 0;
  }
}
