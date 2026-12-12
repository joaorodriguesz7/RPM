import { createHash } from 'node:crypto';

/**
 * Explicit allowlist of external hosts authorized for Phase 1 homologation.
 * Enforces SSRF protection per docs/07-QUALIDADE-E-SEGURANCA.md.
 */
export const ALLOWED_HOSTS = new Set<string>([
  'api.github.com',
  'github.com',
  'raw.githubusercontent.com',
  'objects.githubusercontent.com',
  'release-assets.githubusercontent.com',
  'api.fipex.com.br',
  'www.fipex.com.br',
  'fipex.com.br',
  'fipe.parallelum.com.br',
  'fipe.api.br',
  'brasilapi.com.br',
  'automoveisbrasil.com.br',
  'www.automoveisbrasil.com.br',
  'api.automoveisbrasil.com.br',
  'www.gov.br',
  'gov.br',
  'api.bcb.gov.br',
  'servicodados.ibge.gov.br',
  'www.latinncap.com',
  'latinncap.com',
  'huggingface.co',
]);

const DEFAULT_USER_AGENT = 'RPM-Homologation/0.1 (personal-non-commercial; contact=local-dev)';
const MAX_REDIRECTS = 5;

const lastRequestByHost = new Map<string, number>();

export interface SafeFetchOptions {
  method?: 'GET' | 'HEAD';
  timeoutMs?: number;
  maxBytes?: number;
  minDelayMs?: number;
  retries?: number;
  headers?: Record<string, string>;
}

export interface SafeFetchResult {
  url: string;
  finalUrl: string;
  status: number;
  ok: boolean;
  durationMs: number;
  bytes: number;
  sha256: string;
  contentType: string | null;
  headers: Record<string, string>;
  bodyText: string;
  truncated: boolean;
}

export function assertAllowedUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(`Invalid URL rejected by SSRF guard: ${rawUrl}`);
  }
  if (parsed.protocol !== 'https:') {
    throw new Error(`Non-HTTPS protocol rejected by SSRF guard: ${parsed.protocol} (${rawUrl})`);
  }
  if (parsed.username || parsed.password) {
    throw new Error(`Credentials in URL rejected by SSRF guard: ${parsed.hostname}`);
  }
  if (!ALLOWED_HOSTS.has(parsed.hostname.toLowerCase())) {
    throw new Error(`Host not in allowlist: ${parsed.hostname}`);
  }
  return parsed;
}

async function waitForHostSlot(hostname: string, minDelayMs: number): Promise<void> {
  if (minDelayMs <= 0) return;
  const now = Date.now();
  const prev = lastRequestByHost.get(hostname) ?? 0;
  const wait = prev + minDelayMs - now;
  if (wait > 0) {
    await new Promise((resolve) => setTimeout(resolve, wait));
  }
  lastRequestByHost.set(hostname, Date.now());
}

function extractSafeHeaders(headers: Headers): Record<string, string> {
  const keep = [
    'content-type',
    'content-length',
    'cache-control',
    'etag',
    'last-modified',
    'x-ratelimit-limit',
    'x-ratelimit-remaining',
    'x-ratelimit-reset',
    'retry-after',
    'access-control-allow-origin',
  ];
  const out: Record<string, string> = {};
  for (const key of keep) {
    const val = headers.get(key);
    if (val !== null) {
      out[key] = val;
    }
  }
  return out;
}

export async function safeFetch(
  rawUrl: string,
  options: SafeFetchOptions = {},
): Promise<SafeFetchResult> {
  const method = options.method ?? 'GET';
  const timeoutMs = options.timeoutMs ?? 15_000;
  const maxBytes = options.maxBytes ?? 2_000_000;
  const minDelayMs = options.minDelayMs ?? 300;
  const retries = options.retries ?? 2;

  let attempt = 0;
  let lastError: unknown;

  while (attempt <= retries) {
    attempt++;
    const started = performance.now();
    try {
      let currentUrl = assertAllowedUrl(rawUrl);
      let response: Response | null = null;

      for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
        await waitForHostSlot(currentUrl.hostname.toLowerCase(), minDelayMs);

        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        try {
          response = await fetch(currentUrl, {
            method,
            redirect: 'manual',
            signal: controller.signal,
            headers: {
              'User-Agent': DEFAULT_USER_AGENT,
              Accept: 'application/json, text/plain, text/html;q=0.9, */*;q=0.8',
              ...options.headers,
            },
          });
        } finally {
          clearTimeout(timer);
        }

        if (response.status >= 300 && response.status < 400) {
          const location = response.headers.get('location');
          if (!location) break;
          const next = new URL(location, currentUrl);
          currentUrl = assertAllowedUrl(next.toString());
          if (hop === MAX_REDIRECTS) {
            throw new Error(`Exceeded max redirects (${MAX_REDIRECTS}) for ${rawUrl}`);
          }
          continue;
        }
        break;
      }

      if (!response) {
        throw new Error(`No HTTP response received for ${rawUrl}`);
      }

      if ((response.status === 429 || response.status >= 500) && attempt <= retries) {
        const retryAfter = Number(response.headers.get('retry-after') ?? '0');
        const backoff = Math.max(retryAfter * 1000, 600 * Math.pow(2, attempt - 1));
        await new Promise((resolve) => setTimeout(resolve, Math.min(backoff, 5000)));
        continue;
      }

      let bytes = 0;
      let truncated = false;
      const chunks: Uint8Array[] = [];
      const hash = createHash('sha256');

      if (method !== 'HEAD' && response.body) {
        const reader = response.body.getReader();
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (!value) continue;
          if (bytes + value.byteLength > maxBytes) {
            const remaining = Math.max(0, maxBytes - bytes);
            if (remaining > 0) {
              const slice = value.subarray(0, remaining);
              chunks.push(slice);
              hash.update(slice);
              bytes += slice.byteLength;
            }
            truncated = true;
            await reader.cancel();
            break;
          }
          chunks.push(value);
          hash.update(value);
          bytes += value.byteLength;
        }
      }

      const buffer = Buffer.concat(chunks);
      const durationMs = Math.round(performance.now() - started);

      return {
        url: rawUrl,
        finalUrl: currentUrl.toString(),
        status: response.status,
        ok: response.ok,
        durationMs,
        bytes,
        sha256: hash.digest('hex'),
        contentType: response.headers.get('content-type'),
        headers: extractSafeHeaders(response.headers),
        bodyText: buffer.toString('utf8'),
        truncated,
      };
    } catch (err) {
      lastError = err;
      if (attempt <= retries) {
        const isAllowlistError =
          err instanceof Error &&
          (err.message.includes('SSRF guard') || err.message.includes('not in allowlist'));
        if (isAllowlistError) throw err;
        await new Promise((resolve) => setTimeout(resolve, 500 * attempt));
      }
    }
  }

  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}
