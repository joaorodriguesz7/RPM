import { createHash } from 'node:crypto';
import { DomainError } from '@/shared/errors';

/**
 * Explicit HTTPS host allowlist for Phase 3 ingestion adapters (SSRF defense).
 */
export const INGESTION_ALLOWED_HOSTS = new Set<string>([
  'api.fipex.com.br',
  'www.gov.br',
  'gov.br',
]);

const DEFAULT_USER_AGENT = 'RPM-ETL/0.3 (private-academic; +https://github.com/rpm-project)';
const MAX_REDIRECTS = 5;

const lastRequestAtByHost = new Map<string, number>();

export interface IngestionFetchOptions {
  timeoutMs?: number;
  maxBytes?: number;
  minDelayMs?: number;
  retries?: number;
  headers?: Record<string, string>;
  allowedHosts?: ReadonlySet<string>;
}

export interface IngestionFetchResult {
  url: string;
  finalUrl: string;
  status: number;
  ok: boolean;
  bytes: number;
  sha256: string;
  contentType: string | null;
  buffer: Uint8Array;
  bodyText: string;
}

export type IngestionFetcher = (
  url: string,
  options?: IngestionFetchOptions,
) => Promise<IngestionFetchResult>;

export function assertAllowedIngestionUrl(
  rawUrl: string,
  allowedHosts: ReadonlySet<string> = INGESTION_ALLOWED_HOSTS,
): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new DomainError('VALIDATION_ERROR', `URL inválida rejeitada pela guarda SSRF.`, 400);
  }

  if (parsed.protocol !== 'https:') {
    throw new DomainError(
      'FORBIDDEN',
      `Protocolo não HTTPS rejeitado pela guarda SSRF: ${parsed.protocol}`,
      403,
    );
  }

  if (parsed.username || parsed.password) {
    throw new DomainError(
      'FORBIDDEN',
      `Credenciais em URL rejeitadas pela guarda SSRF (${parsed.hostname}).`,
      403,
    );
  }

  if (parsed.port && parsed.port !== '443') {
    throw new DomainError(
      'FORBIDDEN',
      `Porta não autorizada rejeitada pela guarda SSRF: ${parsed.port}`,
      403,
    );
  }

  if (!allowedHosts.has(parsed.hostname.toLowerCase())) {
    throw new DomainError(
      'FORBIDDEN',
      `Host fora da allowlist de ingestão: ${parsed.hostname}`,
      403,
    );
  }

  return parsed;
}

async function waitForHostRateLimit(hostname: string, minDelayMs: number): Promise<void> {
  if (minDelayMs <= 0) return;
  const now = Date.now();
  const prev = lastRequestAtByHost.get(hostname) ?? 0;
  const waitMs = prev + minDelayMs - now;
  if (waitMs > 0) {
    await new Promise((resolve) => setTimeout(resolve, waitMs));
  }
  lastRequestAtByHost.set(hostname, Date.now());
}

export async function safeIngestionFetch(
  rawUrl: string,
  options: IngestionFetchOptions = {},
): Promise<IngestionFetchResult> {
  const timeoutMs = options.timeoutMs ?? 20_000;
  const maxBytes = options.maxBytes ?? 15_000_000;
  const minDelayMs = options.minDelayMs ?? 300;
  const retries = options.retries ?? 3;
  const allowedHosts = options.allowedHosts ?? INGESTION_ALLOWED_HOSTS;

  let attempt = 0;
  let lastError: unknown;

  while (attempt <= retries) {
    attempt++;
    try {
      let currentUrl = assertAllowedIngestionUrl(rawUrl, allowedHosts);
      let response: Response | null = null;

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);

      try {
        for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
          await waitForHostRateLimit(currentUrl.hostname.toLowerCase(), minDelayMs);

          response = await fetch(currentUrl, {
            method: 'GET',
            redirect: 'manual',
            signal: controller.signal,
            headers: {
              'User-Agent': DEFAULT_USER_AGENT,
              Accept: 'application/json, application/pdf, text/plain;q=0.9, */*;q=0.8',
              ...options.headers,
            },
          });

          if (response.status >= 300 && response.status < 400) {
            const location = response.headers.get('location');
            await response.body?.cancel().catch(() => undefined);
            if (!location) break;
            const next = new URL(location, currentUrl);
            currentUrl = assertAllowedIngestionUrl(next.toString(), allowedHosts);
            if (hop === MAX_REDIRECTS) {
              throw new DomainError(
                'SERVICE_UNAVAILABLE',
                `Limite de redirecionamentos (${MAX_REDIRECTS}) excedido ao consultar provedor externo.`,
                502,
              );
            }
            continue;
          }
          break;
        }

        if (!response) {
          throw new DomainError(
            'SERVICE_UNAVAILABLE',
            'Nenhuma resposta HTTP recebida do provedor externo.',
            502,
          );
        }

        if ((response.status === 429 || response.status >= 500) && attempt <= retries) {
          const retryAfterSec = Number(response.headers.get('retry-after') ?? '0');
          await response.body?.cancel().catch(() => undefined);
          const jitterMs = Math.floor(Math.random() * 250);
          const backoffMs =
            Math.max(retryAfterSec * 1000, 600 * Math.pow(2, attempt - 1)) + jitterMs;
          await new Promise((resolve) => setTimeout(resolve, Math.min(backoffMs, 8_000)));
          continue;
        }

        const chunks: Uint8Array[] = [];
        let totalBytes = 0;
        const hash = createHash('sha256');

        if (response.body) {
          const reader = response.body.getReader();
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (!value) continue;
            if (totalBytes + value.byteLength > maxBytes) {
              await reader.cancel();
              throw new DomainError(
                'DOMAIN_RULE_VIOLATION',
                `Payload do provedor excede o limite de segurança de ${maxBytes} bytes.`,
                413,
              );
            }
            chunks.push(value);
            hash.update(value);
            totalBytes += value.byteLength;
          }
        }

        const buffer = new Uint8Array(Buffer.concat(chunks));
        const bodyText = Buffer.from(buffer).toString('utf8');

        return {
          url: rawUrl,
          finalUrl: currentUrl.toString(),
          status: response.status,
          ok: response.ok,
          bytes: totalBytes,
          sha256: hash.digest('hex'),
          contentType: response.headers.get('content-type'),
          buffer,
          bodyText,
        };
      } finally {
        clearTimeout(timer);
      }
    } catch (error: unknown) {
      lastError = error;
      if (
        error instanceof DomainError &&
        (error.code === 'FORBIDDEN' ||
          error.code === 'VALIDATION_ERROR' ||
          error.code === 'DOMAIN_RULE_VIOLATION' ||
          error.status === 413)
      ) {
        throw error;
      }
      if (attempt <= retries) {
        const backoffMs = 500 * Math.pow(2, attempt - 1) + Math.floor(Math.random() * 200);
        await new Promise((resolve) => setTimeout(resolve, Math.min(backoffMs, 6_000)));
      }
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new DomainError('SERVICE_UNAVAILABLE', 'Falha ao consultar provedor externo.', 503);
}
