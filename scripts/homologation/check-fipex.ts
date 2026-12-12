import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { safeFetch } from './lib/http.ts';
import {
  HOMOLOGATION_MATRIX,
  centsToCanonicalDecimal,
  computeMissingMonths,
  FipePointSchema,
} from './lib/contracts.ts';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '../..');
const OUT_PATH = resolve(ROOT, 'docs/evidence/fipex-homologation.json');

interface AttemptRecord {
  step: string;
  url: string;
  status: number | null;
  ok: boolean;
  durationMs: number | null;
  bytes: number | null;
  sha256: string | null;
  error?: string;
}

interface ReferencePeriod {
  id: string;
  month: number;
  month_name: string;
  year: number;
  price_count: string;
  added: string;
  removed: string;
  fipe_id: number;
}

interface SearchLabelItem {
  id: string;
  name: string;
  slug: string;
}

interface ModelDetail {
  id: string;
  name: string;
  slug: string;
  make: { id: string; name: string; slug: string };
  type: { id: string; name: string; slug: string };
  year_fuels: Array<{
    model_year: number;
    is_zero_km?: boolean;
    fuels: Array<{ id: string; acronym: string; name: string }>;
  }>;
}

function summarizeKeys(item: unknown): string[] {
  if (item && typeof item === 'object' && !Array.isArray(item)) {
    return Object.keys(item as Record<string, unknown>).sort();
  }
  return [];
}

async function fetchJson<T>(
  step: string,
  url: string,
  attempts: AttemptRecord[],
  headers?: Record<string, string>,
): Promise<T | null> {
  try {
    const res = await safeFetch(url, {
      ...(headers ? { headers } : {}),
      minDelayMs: 220,
      timeoutMs: 20_000,
      maxBytes: 4_000_000,
    });
    attempts.push({
      step,
      url: res.finalUrl,
      status: res.status,
      ok: res.ok,
      durationMs: res.durationMs,
      bytes: res.bytes,
      sha256: res.sha256,
    });
    if (!res.ok) return null;
    return JSON.parse(res.bodyText) as T;
  } catch (err) {
    attempts.push({
      step,
      url,
      status: null,
      ok: false,
      durationMs: null,
      bytes: null,
      sha256: null,
      error: err instanceof Error ? err.message : String(err),
    });
    return null;
  }
}

function pickYearForDecadeTarget(
  yearFuels: ModelDetail['year_fuels'],
  targetDecades: number[],
): { modelYear: number; yearParam: string; fuel: { id: string; acronym: string; name: string } } | null {
  const valid = yearFuels.filter((yf) => yf.fuels.length > 0);
  if (valid.length === 0) return null;

  // Prefer a concrete non-zero-km year matching the oldest or mid target decade to test deep history
  for (const dec of targetDecades) {
    const match = valid.find(
      (yf) => !yf.is_zero_km && yf.model_year >= dec && yf.model_year < dec + 10 && yf.model_year <= 2026,
    );
    if (match) {
      return {
        modelYear: match.model_year,
        yearParam: String(match.model_year),
        fuel: match.fuels[0]!,
      };
    }
  }
  const fallback = valid.find((yf) => !yf.is_zero_km && yf.model_year <= 2026) ?? valid[0]!;
  return {
    modelYear: fallback.model_year,
    yearParam: fallback.is_zero_km || fallback.model_year === 32000 ? 'zero' : String(fallback.model_year),
    fuel: fallback.fuels[0]!,
  };
}

async function main(): Promise<void> {
  const runId = `homolog-fipex-${new Date().toISOString()}`;
  const attempts: AttemptRecord[] = [];
  const ghHeaders = { Accept: 'application/vnd.github+json' };

  console.log(`[fipeX] Starting complete G2/G3 homologation run: ${runId}`);

  // 1. GitHub repository & releases metadata
  const repoMeta = await fetchJson<Record<string, unknown>>(
    'github:repo',
    'https://api.github.com/repos/fipex-labs/dataset',
    attempts,
    ghHeaders,
  );
  const releases =
    (await fetchJson<Array<Record<string, unknown>>>(
      'github:releases',
      'https://api.github.com/repos/fipex-labs/dataset/releases?per_page=6',
      attempts,
      ghHeaders,
    )) ?? [];

  const latestReleasesSummary = releases.map((rel) => {
    const assets = Array.isArray(rel.assets) ? (rel.assets as Record<string, unknown>[]) : [];
    return {
      tagName: rel.tag_name,
      name: rel.name,
      publishedAt: rel.published_at,
      htmlUrl: rel.html_url,
      assets: assets.map((a) => ({
        name: a.name,
        sizeBytes: a.size,
        sizeMB: typeof a.size === 'number' ? Number((a.size / (1024 * 1024)).toFixed(2)) : null,
        contentType: a.content_type,
        downloadUrl: a.browser_download_url,
        updatedAt: a.updated_at,
      })),
    };
  });

  // 2. All 312 reference periods — exact count of historical FIPE price rows across 26 years!
  const allPeriods: ReferencePeriod[] = [];
  let totalPages = 1;
  for (let page = 1; page <= totalPages && page <= 10; page++) {
    const res = await fetchJson<{
      data: ReferencePeriod[];
      pagination: { total: number; limit: number; page: number; pages: number };
    }>(
      `fipex:reference-periods:p${page}`,
      `https://api.fipex.com.br/v1/reference-periods?limit=50&page=${page}`,
      attempts,
    );
    if (!res?.data) break;
    allPeriods.push(...res.data);
    totalPages = res.pagination.pages;
  }

  const periodMonths = allPeriods
    .map((p) => `${String(p.year).padStart(4, '0')}-${String(p.month).padStart(2, '0')}`)
    .sort();
  const uniquePeriodMonths = [...new Set(periodMonths)];

  let exactTotalPriceRowsAcrossAllPeriods = 0;
  let last12MonthsPriceRows = 0;
  let last36MonthsPriceRows = 0;
  let last60MonthsPriceRows = 0;
  const sortedPeriodsDesc = [...allPeriods].sort(
    (a, b) => b.year * 100 + b.month - (a.year * 100 + a.month),
  );
  for (let i = 0; i < sortedPeriodsDesc.length; i++) {
    const cnt = Number(sortedPeriodsDesc[i]!.price_count) || 0;
    exactTotalPriceRowsAcrossAllPeriods += cnt;
    if (i < 12) last12MonthsPriceRows += cnt;
    if (i < 36) last36MonthsPriceRows += cnt;
    if (i < 60) last60MonthsPriceRows += cnt;
  }

  // 3. Matrix of 10 mandatory families via /v1/search/labels?type=model&q=...
  const matrixCoverage: Array<Record<string, unknown>> = [];
  const historyChecks: Array<Record<string, unknown>> = [];

  for (const fam of HOMOLOGATION_MATRIX) {
    const searchRes = await fetchJson<{
      data: SearchLabelItem[];
      pagination: { total: number; limit: number; page: number; pages: number };
    }>(
      `fipex:search:${fam.family}`,
      `https://api.fipex.com.br/v1/search/labels?type=model&q=${encodeURIComponent(fam.query)}&limit=50`,
      attempts,
    );

    const candidates = searchRes?.data ?? [];
    const totalMatchingModels = searchRes?.pagination?.total ?? candidates.length;

    // Inspect up to 4 candidate models to find a real car from the expected brand and see decade spread
    let selectedDetail: ModelDetail | null = null;
    const inspectedCandidates: Array<{
      id: string;
      name: string;
      make: string;
      type: string;
      years: number[];
      hasZeroKm: boolean;
    }> = [];

    const expectedBrandToken = fam.brand.toLowerCase().includes('vw')
      ? 'vw'
      : fam.brand.toLowerCase().includes('gm')
        ? 'gm'
        : fam.brand.toLowerCase().split(' ')[0]!;

    // Pick spread of candidates (first, middle, last) to inspect multiple eras
    const probeIndexes = new Set<number>([
      0,
      Math.min(1, candidates.length - 1),
      Math.floor(candidates.length / 2),
      Math.max(0, candidates.length - 1),
    ]);

    for (const idx of probeIndexes) {
      const cand = candidates[idx];
      if (!cand) continue;
      const detailRes = await fetchJson<{ data: ModelDetail }>(
        `fipex:model-detail:${fam.family}:${idx}`,
        `https://api.fipex.com.br/v1/models/${encodeURIComponent(cand.id)}`,
        attempts,
      );
      const detail = detailRes?.data;
      if (!detail) continue;

      const years = detail.year_fuels.map((yf) => yf.model_year).sort((a, b) => a - b);
      const hasZeroKm = detail.year_fuels.some((yf) => yf.is_zero_km || yf.model_year === 32000);
      inspectedCandidates.push({
        id: detail.id,
        name: detail.name,
        make: detail.make.name,
        type: detail.type.slug,
        years,
        hasZeroKm,
      });

      const isCar = detail.type.slug === 'carro';
      const brandMatches = detail.make.name.toLowerCase().includes(expectedBrandToken);
      if (!selectedDetail && isCar && brandMatches && detail.year_fuels.length > 0) {
        selectedDetail = detail;
      }
    }

    if (!selectedDetail && inspectedCandidates.length > 0) {
      const firstCar = inspectedCandidates.find((c) => c.type === 'carro');
      if (firstCar) {
        const detailRes = await fetchJson<{ data: ModelDetail }>(
          `fipex:model-detail-fallback:${fam.family}`,
          `https://api.fipex.com.br/v1/models/${encodeURIComponent(firstCar.id)}`,
          attempts,
        );
        selectedDetail = detailRes?.data ?? null;
      }
    }

    let historySummary: Record<string, unknown> | null = null;
    if (selectedDetail) {
      const chosen = pickYearForDecadeTarget(selectedDetail.year_fuels, fam.expectedDecades);
      if (chosen) {
        // Fetch current/latest price record to get exact fipe_code, body_type and latest reference
        const priceUrl = `https://api.fipex.com.br/v1/prices?model_id=${encodeURIComponent(selectedDetail.id)}&fuel_id=${encodeURIComponent(chosen.fuel.id)}&year=${encodeURIComponent(chosen.yearParam)}`;
        const pricesRes = await fetchJson<{
          data: Record<string, unknown> | Array<Record<string, unknown>>;
        }>(`fipex:prices:${fam.family}`, priceUrl, attempts);
        const latestPrice = Array.isArray(pricesRes?.data)
          ? (pricesRes.data[0] ?? null)
          : (pricesRes?.data ?? null);

        // Fetch full monthly history
        const histBaseUrl = `https://api.fipex.com.br/v1/prices/history?model_id=${encodeURIComponent(selectedDetail.id)}&fuel_id=${encodeURIComponent(chosen.fuel.id)}&year=${encodeURIComponent(chosen.yearParam)}`;
        const histRes1 = await fetchJson<{
          data: Array<Record<string, unknown>>;
          pagination?: { total?: number; pages?: number };
        }>(`fipex:history:${fam.family}`, histBaseUrl, attempts);

        const histItems = [...(histRes1?.data ?? [])];
        const totalHistoryPoints = histRes1?.pagination?.total ?? histItems.length;

        const histMonths: string[] = [];
        const validatedPoints: unknown[] = [];
        const schemaErrors: string[] = [];

        const fipeCode =
          (latestPrice?.fipe_code as string | undefined) ??
          ((latestPrice?.model as Record<string, unknown> | undefined)?.fipe_code as string | undefined) ??
          (histItems[0]?.fipe_code as string | undefined) ??
          null;
        const bodyTypeName = (latestPrice?.body_type_name as string | undefined) ?? null;

        // Validate most recent 3 points (end of history array) against FipePointSchema
        const recentSlice = histItems.slice(-3);
        for (const item of histItems) {
          const rp = item.reference_period as Record<string, unknown> | undefined;
          const yr = Number(rp?.year ?? item.reference_year ?? item.year);
          const mo = Number(rp?.month ?? item.reference_month ?? item.month);
          const refMonth =
            Number.isFinite(yr) && Number.isFinite(mo) && yr >= 1980 && mo >= 1 && mo <= 12
              ? `${String(yr).padStart(4, '0')}-${String(mo).padStart(2, '0')}`
              : null;
          if (refMonth) histMonths.push(refMonth);
        }

        for (const item of recentSlice) {
          const yr = Number(item.year);
          const mo = Number(item.month);
          const refMonth =
            Number.isFinite(yr) && Number.isFinite(mo) && yr >= 1980 && mo >= 1 && mo <= 12
              ? `${String(yr).padStart(4, '0')}-${String(mo).padStart(2, '0')}`
              : null;
          const priceCents =
            typeof item.market_price_cents === 'number'
              ? item.market_price_cents
              : typeof item.price_cents === 'number'
                ? item.price_cents
                : null;
          if (fipeCode && refMonth && priceCents && priceCents > 0) {
            const parsed = FipePointSchema.safeParse({
              fipeCode,
              modelYear: chosen.yearParam,
              fuel: chosen.fuel.name,
              referenceMonth: refMonth,
              priceBRL: centsToCanonicalDecimal(priceCents),
              evidence: {
                sourceId: 'fipex-api-v1',
                originalSourceId: 'fipe-official',
                url: histBaseUrl,
                licenseId: 'CC0-1.0-aggregator-underlying-fipe-restricted',
                retrievedAt: new Date().toISOString(),
                referencePeriod: refMonth,
                market: 'BR',
                importRunId: runId,
              },
            });
            if (parsed.success) validatedPoints.push(parsed.data);
            else schemaErrors.push(parsed.error.message);
          }
        }

        const sortedMonths = [...new Set(histMonths)].sort();
        historySummary = {
          fipeCode,
          bodyTypeName,
          modelId: selectedDetail.id,
          modelName: selectedDetail.name,
          makeName: selectedDetail.make.name,
          modelYear: chosen.modelYear,
          yearParam: chosen.yearParam,
          fuel: chosen.fuel,
          latestPriceSample: latestPrice,
          historyTotalPointsReported: totalHistoryPoints,
          historySampledPoints: histItems.length,
          historySampleKeys: summarizeKeys(histItems[0]),
          historyFirstItem: histItems[0] ?? null,
          historyLastSampledItem: histItems[histItems.length - 1] ?? null,
          earliestMonthInSample: sortedMonths[0] ?? null,
          latestMonthInSample: sortedMonths[sortedMonths.length - 1] ?? null,
          missingMonthsInSample: computeMissingMonths(sortedMonths),
          validatedFipePointsCount: validatedPoints.length,
          validatedFipePointsSample: validatedPoints,
          schemaErrors: schemaErrors.slice(0, 3),
        };
        historyChecks.push({ family: fam.family, ...historySummary });
      }
    }

    const observedYears = [...new Set(inspectedCandidates.flatMap((c) => c.years))].sort((a, b) => a - b);
    const observedDecades = [...new Set(observedYears.filter((y) => y < 3000).map((y) => Math.floor(y / 10) * 10))];

    matrixCoverage.push({
      family: fam.family,
      expectedBrand: fam.brand,
      expectedDecades: fam.expectedDecades,
      totalMatchingModels,
      inspectedCandidates,
      observedYearsSample: observedYears,
      observedDecadesSample: observedDecades,
      hasZeroKmObserved: inspectedCandidates.some((c) => c.hasZeroKm),
      selectedModelName: selectedDetail?.name ?? null,
      historySummary,
    });
  }

  const report = {
    runId,
    generatedAt: new Date().toISOString(),
    nodeVersion: process.version,
    githubDataset: {
      fullName: repoMeta?.full_name ?? null,
      license: repoMeta?.license ?? null,
      pushedAt: repoMeta?.pushed_at ?? null,
      latestReleases: latestReleasesSummary,
    },
    referencePeriodsSummary: {
      totalPeriods: allPeriods.length,
      earliestMonth: uniquePeriodMonths[0] ?? null,
      latestMonth: uniquePeriodMonths[uniquePeriodMonths.length - 1] ?? null,
      latestPeriodRecord: sortedPeriodsDesc[0] ?? null,
      oldestPeriodRecord: sortedPeriodsDesc[sortedPeriodsDesc.length - 1] ?? null,
      calendarGaps: computeMissingMonths(uniquePeriodMonths),
      exactTotalPriceRowsAcrossAllPeriods,
      last12MonthsPriceRows,
      last36MonthsPriceRows,
      last60MonthsPriceRows,
    },
    matrixCoverage,
    historyChecks,
    attemptsSummary: {
      totalRequests: attempts.length,
      succeeded: attempts.filter((a) => a.ok).length,
      failed: attempts.filter((a) => !a.ok).length,
      failedAttempts: attempts.filter((a) => !a.ok),
    },
  };

  await mkdir(dirname(OUT_PATH), { recursive: true });
  await writeFile(OUT_PATH, JSON.stringify(report, null, 2), 'utf8');
  console.log(`[fipeX] Saved complete evidence report to ${OUT_PATH}`);
  console.log(
    `[fipeX] Requests: ${report.attemptsSummary.succeeded}/${report.attemptsSummary.totalRequests} OK | Total historical rows across ${allPeriods.length} months: ${exactTotalPriceRowsAcrossAllPeriods.toLocaleString('en-US')} | Families with history: ${historyChecks.length}/10`,
  );
}

main().catch((err) => {
  console.error('[fipeX] Fatal error:', err);
  process.exitCode = 1;
});
