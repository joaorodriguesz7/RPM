import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { safeFetch } from './lib/http.ts';
import { centsToCanonicalDecimal, parseBrlToCanonicalDecimal } from './lib/contracts.ts';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '../..');
const FIPEX_IN = resolve(ROOT, 'docs/evidence/fipex-homologation.json');
const OUT_PATH = resolve(ROOT, 'docs/evidence/fipe-cross-check.json');

interface Attempt {
  source: string;
  url: string;
  status: number | null;
  ok: boolean;
  durationMs: number | null;
  headers: Record<string, string>;
  error?: string;
}

async function fetchJson<T>(
  source: string,
  url: string,
  attempts: Attempt[],
): Promise<T | null> {
  try {
    const res = await safeFetch(url, { minDelayMs: 650, timeoutMs: 20_000, maxBytes: 2_000_000 });
    attempts.push({
      source,
      url: res.finalUrl,
      status: res.status,
      ok: res.ok,
      durationMs: res.durationMs,
      headers: res.headers,
    });
    if (!res.ok) return null;
    return JSON.parse(res.bodyText) as T;
  } catch (err) {
    attempts.push({
      source,
      url,
      status: null,
      ok: false,
      durationMs: null,
      headers: {},
      error: err instanceof Error ? err.message : String(err),
    });
    return null;
  }
}

function normalizeFuel(raw: string | null | undefined): string {
  const s = (raw ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  if (s.includes('gasolina')) return 'gasolina';
  if (s.includes('diesel')) return 'diesel';
  if (s.includes('alcool') || s.includes('etanol')) return 'alcool';
  if (s.includes('flex')) return 'flex';
  if (s.includes('eletric')) return 'eletrico';
  if (s.includes('hibrid')) return 'hibrido';
  return s.trim();
}

async function main(): Promise<void> {
  const runId = `homolog-fipe-apis-${new Date().toISOString()}`;
  const attempts: Attempt[] = [];
  console.log(`[fipe-apis] Starting 3-way FIPE cross-check: ${runId}`);

  // 1. Metadata probes (minimal quota impact)
  const parallelumRefs = await fetchJson<Array<{ code: string; month: string }>>(
    'parallelum:references',
    'https://fipe.parallelum.com.br/api/v2/references',
    attempts,
  );
  const parallelumBrands = await fetchJson<Array<{ code: string; name: string }>>(
    'parallelum:cars:brands',
    'https://fipe.parallelum.com.br/api/v2/cars/brands',
    attempts,
  );
  const brasilApiTables = await fetchJson<Array<Record<string, unknown>>>(
    'brasilapi:tabelas',
    'https://brasilapi.com.br/api/fipe/tabelas/v1',
    attempts,
  );
  const brasilApiBrands = await fetchJson<Array<{ nome: string; valor: string }>>(
    'brasilapi:marcas:carros',
    'https://brasilapi.com.br/api/fipe/marcas/v1/carros',
    attempts,
  );

  // 2. Load real FIPE codes discovered from fipeX (5 diverse families/decades)
  const fipexRaw = JSON.parse(await readFile(FIPEX_IN, 'utf8')) as {
    historyChecks?: Array<{
      family: string;
      fipeCode: string | null;
      modelName: string;
      makeName: string;
      modelYear: number;
      yearParam: string;
      fuel: { id: string; acronym: string; name: string };
      latestPriceSample: Record<string, unknown> | null;
      historyFirstItem: Record<string, unknown> | null;
    }>;
  };

  const candidates = (fipexRaw.historyChecks ?? [])
    .filter((h) => typeof h.fipeCode === 'string' && /^\d{6}-\d$/.test(h.fipeCode))
    .slice(0, 6);

  const crossChecks: Array<Record<string, unknown>> = [];

  for (const item of candidates) {
    const code = item.fipeCode!;
    const fipexPriceCents =
      typeof item.latestPriceSample?.price_cents === 'number'
        ? item.latestPriceSample.price_cents
        : typeof item.historyFirstItem?.market_price_cents === 'number'
          ? item.historyFirstItem.market_price_cents
          : null;
    const fipexBRL = fipexPriceCents ? centsToCanonicalDecimal(fipexPriceCents) : null;

    // BrasilAPI: punctual lookup by FIPE code (never full scan)
    const brasilPrices =
      (await fetchJson<Array<Record<string, unknown>>>(
        `brasilapi:preco:${code}`,
        `https://brasilapi.com.br/api/fipe/preco/v1/${encodeURIComponent(code)}`,
        attempts,
      )) ?? [];

    // Parallelum v2: years for this FIPE code + matching year price
    const parallelumYears =
      (await fetchJson<Array<{ code: string; name: string }>>(
        `parallelum:years:${code}`,
        `https://fipe.parallelum.com.br/api/v2/cars/${encodeURIComponent(code)}/years`,
        attempts,
      )) ?? [];

    const targetYearStr = item.yearParam === 'zero' ? '32000' : String(item.modelYear);
    const matchingParallelumYear =
      parallelumYears.find((y) => y.code.startsWith(`${targetYearStr}-`)) ?? parallelumYears[0] ?? null;

    let parallelumDetail: Record<string, unknown> | null = null;
    if (matchingParallelumYear) {
      parallelumDetail = await fetchJson<Record<string, unknown>>(
        `parallelum:price:${code}:${matchingParallelumYear.code}`,
        `https://fipe.parallelum.com.br/api/v2/cars/${encodeURIComponent(code)}/years/${encodeURIComponent(matchingParallelumYear.code)}`,
        attempts,
      );
    }

    const expectedFuelNorm = normalizeFuel(item.fuel?.name);
    const matchingBrasil =
      brasilPrices.find(
        (b) =>
          Number(b.anoModelo) === Number(targetYearStr) &&
          normalizeFuel(String(b.combustivel ?? '')) === expectedFuelNorm,
      ) ??
      brasilPrices.find((b) => Number(b.anoModelo) === Number(targetYearStr)) ??
      null;

    const parallelumBRL =
      typeof parallelumDetail?.price === 'string'
        ? parseBrlToCanonicalDecimal(parallelumDetail.price)
        : null;
    const brasilApiBRL =
      typeof matchingBrasil?.valor === 'string'
        ? parseBrlToCanonicalDecimal(matchingBrasil.valor)
        : null;

    const fipexMatchesParallelum = fipexBRL && parallelumBRL ? fipexBRL === parallelumBRL : null;
    const fipexMatchesBrasilApi = fipexBRL && brasilApiBRL ? fipexBRL === brasilApiBRL : null;
    const parallelumMatchesBrasilApi =
      parallelumBRL && brasilApiBRL ? parallelumBRL === brasilApiBRL : null;

    crossChecks.push({
      family: item.family,
      fipeCode: code,
      modelName: item.modelName,
      makeName: item.makeName,
      modelYear: item.modelYear,
      fuel: item.fuel?.name ?? null,
      pricesBRL: {
        fipex: fipexBRL,
        parallelum: parallelumBRL,
        brasilApi: brasilApiBRL,
      },
      referenceMonths: {
        fipex:
          (item.latestPriceSample?.reference as Record<string, unknown> | undefined) ??
          item.historyFirstItem?.reference_period ??
          null,
        parallelum: parallelumDetail?.referenceMonth ?? null,
        brasilApi: matchingBrasil?.mesReferencia ?? null,
      },
      exactMatches: {
        fipexVsParallelum: fipexMatchesParallelum,
        fipexVsBrasilApi: fipexMatchesBrasilApi,
        parallelumVsBrasilApi: parallelumMatchesBrasilApi,
      },
      rawSamples: {
        parallelumDetail,
        brasilApiMatch: matchingBrasil,
      },
    });
  }

  const discrepancies = crossChecks.filter((c) => {
    const m = c.exactMatches as Record<string, boolean | null>;
    return m.fipexVsParallelum === false || m.fipexVsBrasilApi === false || m.parallelumVsBrasilApi === false;
  });

  const report = {
    runId,
    generatedAt: new Date().toISOString(),
    parallelum: {
      referencesCount: parallelumRefs?.length ?? 0,
      latestReference: parallelumRefs?.[0] ?? null,
      oldestReference: parallelumRefs?.[parallelumRefs.length - 1] ?? null,
      carBrandsCount: parallelumBrands?.length ?? 0,
    },
    brasilApi: {
      tablesEndpointOk: Array.isArray(brasilApiTables),
      tablesCount: brasilApiTables?.length ?? 0,
      carBrandsCount: brasilApiBrands?.length ?? 0,
    },
    crossCheckSummary: {
      testedCodesCount: crossChecks.length,
      discrepanciesCount: discrepancies.length,
      allCheckedMatchExactly: crossChecks.length > 0 && discrepancies.length === 0,
    },
    crossChecks,
    attemptsSummary: {
      totalRequests: attempts.length,
      succeeded: attempts.filter((a) => a.ok).length,
      failed: attempts.filter((a) => !a.ok).length,
      attempts,
    },
  };

  await mkdir(dirname(OUT_PATH), { recursive: true });
  await writeFile(OUT_PATH, JSON.stringify(report, null, 2), 'utf8');
  console.log(`[fipe-apis] Saved 3-way cross-check report to ${OUT_PATH}`);
  console.log(
    `[fipe-apis] Tested ${crossChecks.length} real FIPE codes | Discrepancies: ${discrepancies.length} | Requests: ${report.attemptsSummary.succeeded}/${report.attemptsSummary.totalRequests} OK`,
  );
}

main().catch((err) => {
  console.error('[fipe-apis] Fatal error:', err);
  process.exitCode = 1;
});
