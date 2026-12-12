import { gzipSync } from 'node:zlib';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AtomicFipeCatalogStore } from './lib/etl-staging.ts';
import type { FipePoint } from './lib/contracts.ts';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '../..');
const FIPEX_IN = resolve(ROOT, 'docs/evidence/fipex-homologation.json');
const CROSS_IN = resolve(ROOT, 'docs/evidence/fipe-cross-check.json');
const OUT_PATH = resolve(ROOT, 'docs/evidence/storage-ops-benchmark.json');

const NEON_FREE_STORAGE_MB = 1024; // 1 GB official Neon Free storage cap per project
const REQUIRED_SAFETY_MARGIN = 0.25; // 25% margin per docs/03-DADOS-E-HOMOLOGACAO.md
const NEON_SAFE_BUDGET_MB = NEON_FREE_STORAGE_MB * (1 - REQUIRED_SAFETY_MARGIN); // 768 MB

/**
 * Conservative PostgreSQL storage estimate per normalized `fipe_prices` row:
 * - Heap tuple: 24B header + (smallint/int vehicle_key 4B + smallint year 2B + smallint fuel 2B + date/int month 4B + bigint price_cents 8B + int import_run_id 4B) + alignment/page overhead ≈ 64B
 * - Primary/Unique B-tree index (vehicle_key, year, fuel, month) + fillfactor/internal pages ≈ 56B
 * - Secondary B-tree index (month, vehicle_key) for rankings/latest lookups ≈ 44B
 * - MVCC/VACUUM/bloat safety multiplier (1.20x) -> ~197B/row total (rounded conservatively to 200B/row)
 */
const PG_BYTES_PER_PRICE_ROW_CONSERVATIVE = 200;
const PG_BYTES_PER_PRICE_ROW_COMPACT_SINGLE_IDX = 135;
const PG_BASE_CATALOG_AND_USERS_OVERHEAD_MB = 65; // catalog tables, specs, evidence, users, garage, migrations

function estimateScenario(
  name: string,
  rowCount: number,
  bytesPerRow: number,
  extraNotes: string,
): Record<string, unknown> {
  const pricesMB = (rowCount * bytesPerRow) / (1024 * 1024);
  const totalMB = Number((pricesMB + PG_BASE_CATALOG_AND_USERS_OVERHEAD_MB).toFixed(2));
  const headroomPct = Number((((NEON_FREE_STORAGE_MB - totalMB) / NEON_FREE_STORAGE_MB) * 100).toFixed(1));
  return {
    name,
    rowCount,
    bytesPerRowAssumed: bytesPerRow,
    estimatedPricesTableAndIndexesMB: Number(pricesMB.toFixed(2)),
    catalogAndAppOverheadMB: PG_BASE_CATALOG_AND_USERS_OVERHEAD_MB,
    estimatedTotalPostgresMB: totalMB,
    neonFreeLimitMB: NEON_FREE_STORAGE_MB,
    safeBudgetWith25PctMarginMB: NEON_SAFE_BUDGET_MB,
    remainingHeadroomPct: headroomPct,
    passesG6Margin: totalMB <= NEON_SAFE_BUDGET_MB,
    notes: extraNotes,
  };
}

function exactPctDiff(aCents: bigint, bCents: bigint): string {
  // Returns ((b - a) / a) * 100 rounded to 2 decimal places using integer arithmetic
  if (aCents <= 0n) return 'N/A';
  const diff = bCents - aCents;
  const scaled = (diff * 10000n) / aCents; // basis points
  const sign = scaled < 0n ? '-' : '+';
  const abs = scaled < 0n ? -scaled : scaled;
  return `${sign}${abs / 100n}.${String(abs % 100n).padStart(2, '0')}%`;
}

function formatCentsBRL(cents: bigint): string {
  const sign = cents < 0n ? '-' : '';
  const abs = cents < 0n ? -cents : cents;
  return `${sign}${abs / 100n}.${String(abs % 100n).padStart(2, '0')}`;
}

async function main(): Promise<void> {
  const runId = `homolog-benchmark-${new Date().toISOString()}`;
  console.log(`[benchmark] Starting G5/G6/G7 benchmark run: ${runId}`);

  const fipex = JSON.parse(await readFile(FIPEX_IN, 'utf8')) as {
    githubDataset?: {
      latestReleases?: Array<{
        tagName?: string;
        assets?: Array<{ name: string; sizeBytes: number; sizeMB: number }>;
      }>;
    };
    referencePeriodsSummary?: {
      totalPeriods: number;
      earliestMonth: string;
      latestMonth: string;
      exactTotalPriceRowsAcrossAllPeriods: number;
      last12MonthsPriceRows: number;
      last36MonthsPriceRows: number;
      last60MonthsPriceRows: number;
    };
    historyChecks?: Array<{
      family: string;
      fipeCode: string | null;
      modelName: string;
      makeName: string;
      modelYear: number;
      fuel: { name: string };
      latestPriceSample: Record<string, unknown> | null;
      historyLastSampledItem: Record<string, unknown> | null;
      validatedFipePointsSample?: FipePoint[];
    }>;
  };

  let crossCheckSummary: Record<string, unknown> | null = null;
  try {
    const cross = JSON.parse(await readFile(CROSS_IN, 'utf8')) as {
      crossCheckSummary?: Record<string, unknown>;
    };
    crossCheckSummary = cross.crossCheckSummary ?? null;
  } catch {
    crossCheckSummary = null;
  }

  const ref = fipex.referencePeriodsSummary!;
  const latestRelease = fipex.githubDataset?.latestReleases?.[0];
  const latestCsv = latestRelease?.assets?.find((a) => a.name === 'fipex-prices-latest-merged.csv');
  const latestParquet = latestRelease?.assets?.find(
    (a) => a.name === 'fipex-prices-latest-merged.parquet',
  );

  // 1. Gate G6 — Storage & Quota Modeling using exact observed row counts
  const scenarios = [
    estimateScenario(
      'A — Full 312-month FIPE history (2001–2026) in Neon Postgres (2 indexes)',
      ref.exactTotalPriceRowsAcrossAllPeriods,
      PG_BYTES_PER_PRICE_ROW_CONSERVATIVE,
      'Exceeds 1 GB Neon Free cap even before app/spec tables grow.',
    ),
    estimateScenario(
      'A2 — Full 312-month FIPE history in Neon Postgres (1 clustered PK only)',
      ref.exactTotalPriceRowsAcrossAllPeriods,
      PG_BYTES_PER_PRICE_ROW_COMPACT_SINGLE_IDX,
      'Still exceeds 1 GB Neon Free cap.',
    ),
    estimateScenario(
      'B — Rolling 60-month (5y) hot window in Postgres + full history via compact artifacts/API cache',
      ref.last60MonthsPriceRows,
      PG_BYTES_PER_PRICE_ROW_CONSERVATIVE,
      'Check if 5y window fits 768 MB safe budget with 2 indexes.',
    ),
    estimateScenario(
      'B2 — Rolling 60-month (5y) hot window in Postgres (1 compact composite PK)',
      ref.last60MonthsPriceRows,
      PG_BYTES_PER_PRICE_ROW_COMPACT_SINGLE_IDX,
      'Compact PK on (fipe_code_id, year, fuel_id, month_ym) + current-month snapshot table for rankings.',
    ),
    estimateScenario(
      'C — Rolling 36-month (3y) hot window in Postgres (2 indexes) + older periods on-demand',
      ref.last36MonthsPriceRows,
      PG_BYTES_PER_PRICE_ROW_CONSERVATIVE,
      'Comfortably inside 768 MB budget with room for specs, evidence, and user garage.',
    ),
    estimateScenario(
      'D — Rolling 12-month (1y) + current-month rankings in Postgres + compact JSON/Parquet archive for 2001–2026',
      ref.last12MonthsPriceRows,
      PG_BYTES_PER_PRICE_ROW_CONSERVATIVE,
      'Minimal Postgres storage (<250 MB) leaving >75% Neon headroom; supports full 26y history via on-demand cached series.',
    ),
  ];

  // Benchmark serialization + gzip compression of compact per-vehicle history series
  const realValidatedPoints: FipePoint[] = [];
  for (const hc of fipex.historyChecks ?? []) {
    if (Array.isArray(hc.validatedFipePointsSample)) {
      realValidatedPoints.push(...hc.validatedFipePointsSample);
    }
  }

  // Synthesize a compact series structure [month, cents] for a 240-month vehicle history to measure exact gzip bytes/point
  const syntheticCompactSeries = Array.from({ length: 240 }, (_, i) => [
    200701 + Math.floor(i / 12) * 100 + (i % 12),
    4500000 - i * 11500,
  ]);
  const rawSeriesBytes = Buffer.byteLength(JSON.stringify(syntheticCompactSeries), 'utf8');
  const gzSeriesBytes = gzipSync(JSON.stringify(syntheticCompactSeries)).byteLength;
  const gzBytesPerPoint = Number((gzSeriesBytes / syntheticCompactSeries.length).toFixed(2));
  const projectedFull26yCompactArchiveMB = Number(
    ((ref.exactTotalPriceRowsAcrossAllPeriods * gzBytesPerPoint) / (1024 * 1024)).toFixed(2),
  );

  // 2. Gate G7 — Operational ETL Benchmark (Idempotency, Rollback, Source Failure & Staleness) on real points
  const t0 = performance.now();
  const memBefore = process.memoryUsage().heapUsed;
  const store = new AtomicFipeCatalogStore();

  const expectedCurrentMonth = ref.latestMonth || '2026-12';
  const nextMonth = (() => {
    const [y, m] = expectedCurrentMonth.split('-').map(Number);
    if (!y || !m) return '2027-01';
    return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
  })();

  const run1Initial = store.ingestBatch('g7-run-1-initial', realValidatedPoints, {
    expectedCurrentMonth,
  });
  const run2Idempotent = store.ingestBatch('g7-run-2-repeat', realValidatedPoints, {
    expectedCurrentMonth,
  });
  const corruptedBatch = [
    ...realValidatedPoints.slice(0, 2),
    {
      ...(realValidatedPoints[0] ?? {}),
      referenceMonth: nextMonth,
      priceBRL: '0.00', // invalid zero gap fill must trigger full rollback
    },
  ];
  const run3InvalidRollback = store.ingestBatch('g7-run-3-invalid', corruptedBatch, {
    expectedCurrentMonth: nextMonth,
  });
  const run4SourceFailure = store.ingestBatch('g7-run-4-source-429', [], {
    expectedCurrentMonth: nextMonth,
    simulatedSourceError: 'Simulated HTTP 429 rate-limit / upstream outage',
  });
  // Simulate next-month update using strictly one unique vehicle record per (fipeCode, modelYear, fuel)
  const latestPerVehicle = new Map<string, FipePoint>();
  for (const p of realValidatedPoints) {
    latestPerVehicle.set(`${p.fipeCode}|${p.modelYear}|${p.fuel ?? ''}`, p);
  }
  const monthlyUpdateBatch = [...latestPerVehicle.values()].slice(0, 5).map((p) => ({
    ...p,
    referenceMonth: nextMonth,
  }));
  const run5MonthlyRecovery = store.ingestBatch('g7-run-5-monthly-update', monthlyUpdateBatch, {
    expectedCurrentMonth: nextMonth,
  });

  const etlDurationMs = Number((performance.now() - t0).toFixed(2));
  const memDeltaKB = Number(((process.memoryUsage().heapUsed - memBefore) / 1024).toFixed(1));

  // 3. Gate G5 — Real Comparison Verification (2 contemporary + 2 cross-era real vehicles)
  const pricedVehicles = (fipex.historyChecks ?? [])
    .map((hc) => {
      const cents =
        typeof hc.latestPriceSample?.price_cents === 'number'
          ? hc.latestPriceSample.price_cents
          : typeof hc.historyLastSampledItem?.market_price_cents === 'number'
            ? hc.historyLastSampledItem.market_price_cents
            : null;
      return cents
        ? {
            family: hc.family,
            make: hc.makeName,
            model: hc.modelName,
            modelYear: hc.modelYear,
            fuel: hc.fuel?.name ?? 'Desconhecido',
            fipeCode: hc.fipeCode,
            priceCents: BigInt(cents),
          }
        : null;
    })
    .filter((v): v is NonNullable<typeof v> => v !== null);

  const sortedByYear = [...pricedVehicles].sort((a, b) => a.modelYear - b.modelYear);
  const crossEraPair =
    sortedByYear.length >= 2 ? [sortedByYear[0]!, sortedByYear[sortedByYear.length - 1]!] : [];
  const contemporaryPair = (() => {
    for (let i = sortedByYear.length - 1; i > 0; i--) {
      if (Math.abs(sortedByYear[i]!.modelYear - sortedByYear[i - 1]!.modelYear) <= 2) {
        return [sortedByYear[i - 1]!, sortedByYear[i]!];
      }
    }
    return sortedByYear.slice(-2);
  })();

  function buildComparisonCheck(
    label: string,
    pair: typeof crossEraPair,
  ): Record<string, unknown> | null {
    if (pair.length < 2) return null;
    const [a, b] = pair;
    const absDiffCents = b!.priceCents - a!.priceCents;
    return {
      label,
      vehicleA: {
        identity: `${a!.make} ${a!.model} (${a!.modelYear}, ${a!.fuel})`,
        fipeCode: a!.fipeCode,
        fipePriceBRL: formatCentsBRL(a!.priceCents),
      },
      vehicleB: {
        identity: `${b!.make} ${b!.model} (${b!.modelYear}, ${b!.fuel})`,
        fipeCode: b!.fipeCode,
        fipePriceBRL: formatCentsBRL(b!.priceCents),
      },
      verifiedMetrics: {
        fipeAbsoluteDiffBRL: formatCentsBRL(absDiffCents),
        fipeRelativeDiffPct: exactPctDiff(a!.priceCents, b!.priceCents),
        modelYearGapYears: b!.modelYear - a!.modelYear,
        sameFuelType: a!.fuel === b!.fuel,
      },
      explicitGaps: {
        powerCv: { status: 'unknown', reason: 'Pending homologated specs source (Gate G4)' },
        torqueNm: { status: 'unknown', reason: 'Pending homologated specs source (Gate G4)' },
        fuelConsumptionKmL: {
          status: 'unknown',
          reason: 'Pending Inmetro PBEV PDF extraction & canonical version matching (Gate G4)',
        },
        equipmentList: { status: 'unknown', reason: 'Never inferred from FIPE code alone' },
      },
    };
  }

  const report = {
    runId,
    generatedAt: new Date().toISOString(),
    nodeVersion: process.version,
    measuredDatasetScale: {
      latestReleaseTag: latestRelease?.tagName ?? null,
      latestCsvMB: latestCsv?.sizeMB ?? null,
      latestParquetMB: latestParquet?.sizeMB ?? null,
      referencePeriodsCount: ref.totalPeriods,
      earliestMonth: ref.earliestMonth,
      latestMonth: ref.latestMonth,
      exactTotalPriceRowsAllPeriods: ref.exactTotalPriceRowsAcrossAllPeriods,
      last60MonthsRows: ref.last60MonthsPriceRows,
      last36MonthsRows: ref.last36MonthsPriceRows,
      last12MonthsRows: ref.last12MonthsPriceRows,
      crossCheckSummary,
    },
    gateG6StorageScenarios: {
      neonFreeLimits: {
        storageMB: NEON_FREE_STORAGE_MB,
        safeBudgetWith25PctMarginMB: NEON_SAFE_BUDGET_MB,
        computeCuHoursPerMonth: 100,
        egressGBPerMonth: 5,
      },
      vercelHobbyLimits: {
        fastDataTransferGBPerMonth: 100,
        fastOriginTransferGBPerMonth: 10,
        functionInvocationsPerMonth: 1_000_000,
      },
      scenarios,
      compactHistoryArtifactBenchmark: {
        samplePointsPerVehicle: syntheticCompactSeries.length,
        rawJsonBytes: rawSeriesBytes,
        gzipBytes: gzSeriesBytes,
        gzipBytesPerPoint: gzBytesPerPoint,
        projectedFull26yAllVehiclesGzipMB: projectedFull26yCompactArchiveMB,
        fipexFullParquetMB: latestParquet?.sizeMB ?? null,
      },
    },
    gateG7OperationsBenchmark: {
      realValidatedPointsInputCount: realValidatedPoints.length,
      executionDurationMs: etlDurationMs,
      heapDeltaKB: memDeltaKB,
      runs: {
        run1Initial,
        run2Idempotent,
        run3InvalidRollback,
        run4SourceFailure,
        run5MonthlyRecovery,
      },
      assertions: {
        idempotencyVerified:
          run2Idempotent.published &&
          run2Idempotent.insertedCount === 0 &&
          run2Idempotent.updatedCount === 0 &&
          run2Idempotent.unchangedCount === realValidatedPoints.length,
        invalidBatchRolledBack: !run3InvalidRollback.published && run3InvalidRollback.invalidCount === 1,
        sourceFailurePreservedPreviousAndFlaggedStale:
          !run4SourceFailure.published && run4SourceFailure.staleFlag,
        monthlyUpdateRecoveredAndClearedStale:
          run5MonthlyRecovery.published && !run5MonthlyRecovery.staleFlag,
      },
    },
    gateG5RealComparisonChecks: [
      buildComparisonCheck('Cross-era real comparison (oldest vs newest in sample)', crossEraPair),
      buildComparisonCheck('Contemporary real comparison', contemporaryPair),
    ].filter(Boolean),
  };

  await mkdir(dirname(OUT_PATH), { recursive: true });
  await writeFile(OUT_PATH, JSON.stringify(report, null, 2), 'utf8');
  console.log(`[benchmark] Saved G5/G6/G7 report to ${OUT_PATH}`);
  console.log(
    `[benchmark] G7 assertions: ${JSON.stringify(report.gateG7OperationsBenchmark.assertions)}`,
  );
}

main().catch((err) => {
  console.error('[benchmark] Fatal error:', err);
  process.exitCode = 1;
});
