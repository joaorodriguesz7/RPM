import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { runEtlPipeline } from '@/modules/ingestion/application/run-etl-pipeline';
import type {
  AtomicBatchPersistInput,
  ConsumptionDataProvider,
  DataSourceRegistration,
  FipeDataProvider,
  FinishImportRunInput,
  IngestionRepository,
  LatestImportRunInfo,
  MatchedPbevLink,
  NormalizedFipeRecord,
  PersistBatchResult,
  RawFipePriceRecord,
  StartImportRunInput,
} from '@/modules/ingestion/domain/ports';
import { parsePbevTextLines } from '@/modules/ingestion/infrastructure/inmetro-pbev-parser';

/**
 * In-memory ACID test double for IngestionRepository to verify idempotency,
 * rollback preservation, staleness, and provider substitutability without network.
 */
class InMemoryTransactionalIngestionRepository implements IngestionRepository {
  sources = new Map<string, DataSourceRegistration>();
  runs: Array<{
    id: string;
    sourceId: string;
    status: string;
    referencePeriod: string | null;
    errorSummary: string | null;
    finishedAt: Date | null;
  }> = [];
  fipePrices = new Map<string, NormalizedFipeRecord>();
  pbevMatches = new Map<string, MatchedPbevLink>();
  snapshotsMonth: string | null = null;
  failNextPersist = false;

  async ensureDataSource(source: DataSourceRegistration): Promise<void> {
    this.sources.set(source.id, source);
  }

  async startImportRun(input: StartImportRunInput): Promise<{ id: string }> {
    const id = randomUUID();
    this.runs.push({
      id,
      sourceId: input.sourceId,
      status: 'running',
      referencePeriod: input.referencePeriod,
      errorSummary: null,
      finishedAt: null,
    });
    return { id };
  }

  async finishImportRun(id: string, input: FinishImportRunInput): Promise<void> {
    const run = this.runs.find((r) => r.id === id);
    if (!run) return;
    run.status = input.status;
    run.referencePeriod = input.referencePeriod ?? null;
    run.errorSummary = input.errorSummary ?? null;
    run.finishedAt = new Date();
  }

  async persistAtomicBatch(input: AtomicBatchPersistInput): Promise<PersistBatchResult> {
    if (this.failNextPersist) {
      this.failNextPersist = false;
      throw new Error('Simulated PostgreSQL constraint error during transaction');
    }

    // Clone current state so any failure rolls back completely
    const nextFipe = new Map(this.fipePrices);
    const nextPbev = new Map(this.pbevMatches);
    let insertedCount = 0;
    let updatedCount = 0;
    let unchangedCount = 0;

    for (const rec of input.fipeRecords) {
      const key = `${rec.fipeCode}|${rec.isZeroKm ? 'zero' : String(rec.modelYear)}|${rec.fuelType}|${rec.referenceMonth}`;
      const existing = nextFipe.get(key);
      if (!existing) {
        insertedCount++;
      } else if (existing.priceCents !== rec.priceCents) {
        updatedCount++;
      } else {
        unchangedCount++;
      }
      nextFipe.set(key, rec);
    }

    for (const match of input.pbevMatches) {
      const existing = nextPbev.get(match.targetCanonicalKey);
      if (!existing) insertedCount++;
      else unchangedCount++;
      nextPbev.set(match.targetCanonicalKey, match);
    }

    // Atomic swap
    this.fipePrices = nextFipe;
    this.pbevMatches = nextPbev;

    return {
      insertedCount,
      updatedCount,
      unchangedCount,
      snapshotsRefreshed: 0,
    };
  }

  async refreshCurrentSnapshots(referenceMonth: string): Promise<{ updatedCount: number }> {
    this.snapshotsMonth = referenceMonth;
    return { updatedCount: this.fipePrices.size };
  }

  async getLatestSucceededRun(sourceId?: string): Promise<LatestImportRunInfo | null> {
    const matching = this.runs
      .filter((r) => r.status === 'succeeded' && (!sourceId || r.sourceId === sourceId))
      .reverse();
    const latest = matching[0];
    if (!latest) return null;
    return {
      id: latest.id,
      sourceId: latest.sourceId,
      referencePeriod: latest.referencePeriod,
      finishedAt: latest.finishedAt,
    };
  }
}

function makeSampleFipeRecords(month = '2026-12', priceCents = 11950000): RawFipePriceRecord[] {
  return [
    {
      fipeCode: '014109-7',
      manufacturer: 'Honda',
      model: 'City',
      versionName: 'City Sedan LX 1.5 Flex 16V 4p Aut.',
      modelYear: 2026,
      isZeroKm: false,
      fuel: 'Flex',
      bodyType: 'Sedan',
      referenceMonth: month,
      priceCents,
      evidence: {
        sourceId: 'custom-fipe-adapter',
        sourceName: 'Custom FIPE Adapter',
        sourceTier: 'intermediary',
        originalSourceId: 'fipe-official',
        url: 'https://api.fipex.com.br/v1/prices/history',
        licenseId: 'CC0-1.0',
        retrievedAt: '2026-12-12T00:00:00.000Z',
        referencePeriod: month,
      },
    },
    {
      fipeCode: '004519-5',
      manufacturer: 'GM - Chevrolet',
      model: 'Onix',
      versionName: 'Onix Hatch 1.0 12V Flex 5p Mec.',
      modelYear: 2026,
      isZeroKm: false,
      fuel: 'Flex',
      bodyType: 'Hatch',
      referenceMonth: month,
      priceCents: 8950000,
      evidence: {
        sourceId: 'custom-fipe-adapter',
        sourceName: 'Custom FIPE Adapter',
        sourceTier: 'intermediary',
        originalSourceId: 'fipe-official',
        url: 'https://api.fipex.com.br/v1/prices/history',
        licenseId: 'CC0-1.0',
        retrievedAt: '2026-12-12T00:00:00.000Z',
        referencePeriod: month,
      },
    },
  ];
}

function createStubFipeProvider(
  providerId: string,
  recordsOrError: RawFipePriceRecord[] | Error,
  latestReferenceMonth = '2026-12',
): FipeDataProvider {
  return {
    providerId,
    sourceMetadata: {
      id: providerId,
      name: `Substitutable Provider (${providerId})`,
      sourceTier: 'intermediary',
      baseUrl: 'https://provider.example.test/v1',
      licenseId: 'test-license',
    },
    async fetchReferencePeriods() {
      return [{ referenceMonth: latestReferenceMonth, year: 2026, month: 12 }];
    },
    async fetchCatalogPrices() {
      if (recordsOrError instanceof Error) {
        throw recordsOrError;
      }
      return {
        latestReferenceMonth,
        records: recordsOrError,
        warnings: [],
      };
    },
  };
}

function createStubPbevProvider(rawLines: string): ConsumptionDataProvider {
  return {
    providerId: 'inmetro-pbev',
    sourceMetadata: {
      id: 'inmetro-pbev',
      name: 'Inmetro PBEV 2026',
      sourceTier: 'primary',
      baseUrl: 'https://www.gov.br/inmetro',
      licenseId: 'dados-abertos-gov-br',
    },
    async fetchCycleRecords() {
      const parsed = parsePbevTextLines(rawLines, 2026);
      return {
        cycleYear: 2026,
        records: parsed.records,
        rejectedLines: parsed.rejectedLines,
        contentHash: 'a'.repeat(64),
        sourceUrl: 'https://www.gov.br/inmetro/pbev-2026.pdf',
      };
    },
  };
}

describe('3-Layer ETL Pipeline (Idempotency, Rollback, Staleness & Provider Swapping)', () => {
  it('is strictly idempotent across repeated runs (2 runs -> 0 duplicates) and matches PBEV safely', async () => {
    const repo = new InMemoryTransactionalIngestionRepository();
    const fipeProvider = createStubFipeProvider('custom-fipe-adapter', makeSampleFipeRecords('2026-12'));
    // Line 1 matches Honda City exact; Line 2 is Onix 1.0 Turbo (must NOT auto-match Onix 1.0 Aspirado!)
    const pbevProvider = createStubPbevProvider(
      [
        'Médio HONDA CITY LX 1.5-16V Combustão CVT S E F 20 202 1 A 0 116 95 \\ 9,3 10,4 9,8 12,8 15,5 13,9 \\ \\ \\ \\ 1,53 \\ C C -',
        'Compacto CHEVROLET ONIX LTZ 1.0T Combustão A-6 S E F 18 175 1 A 0 109 92 \\ 8,4 10,5 9,3 12,1 15,1 13,3 \\ \\ \\ \\ 1,61 \\ B B -',
      ].join('\n'),
    );

    const run1 = await runEtlPipeline(
      { source: 'all', windowMonths: 36, expectedCurrentMonth: '2026-12' },
      { fipeProvider, consumptionProvider: pbevProvider, repository: repo },
    );

    expect(run1.status).toBe('succeeded');
    expect(run1.published).toBe(true);
    expect(run1.stale).toBe(false);
    expect(run1.counts.inserted).toBe(3); // 2 FIPE prices + 1 exact PBEV match
    expect(run1.counts.pbevMatchedExact).toBe(1);
    expect(run1.counts.pbevAmbiguousBlocked).toBe(1); // Turbo blocked from matching aspirated!
    expect(repo.fipePrices.size).toBe(2);
    expect(repo.pbevMatches.size).toBe(1);

    // Run 2 with identical data -> 0 duplicates, 0 inserts, 0 updates
    const run2 = await runEtlPipeline(
      { source: 'all', windowMonths: 36, expectedCurrentMonth: '2026-12' },
      { fipeProvider, consumptionProvider: pbevProvider, repository: repo },
    );

    expect(run2.status).toBe('succeeded');
    expect(run2.counts.inserted).toBe(0);
    expect(run2.counts.updated).toBe(0);
    expect(run2.counts.unchanged).toBe(3);
    expect(repo.fipePrices.size).toBe(2);
    expect(repo.pbevMatches.size).toBe(1);
  });

  it('rolls back corrupted batches atomically and preserves the previously published dataset', async () => {
    const repo = new InMemoryTransactionalIngestionRepository();
    const validRun = await runEtlPipeline(
      { source: 'fipe', expectedCurrentMonth: '2026-12' },
      {
        fipeProvider: createStubFipeProvider('custom-fipe-adapter', makeSampleFipeRecords('2026-11', 11800000), '2026-11'),
        repository: repo,
      },
    );
    expect(validRun.status).toBe('succeeded');
    expect(repo.fipePrices.size).toBe(2);

    // Corrupted batch containing a zero price (forbidden)
    const corruptedRecords: RawFipePriceRecord[] = [
      ...makeSampleFipeRecords('2026-12', 12000000),
      {
        ...makeSampleFipeRecords('2026-12')[0]!,
        fipeCode: '095007-6',
        priceCents: 0,
      },
    ];

    const failedRun = await runEtlPipeline(
      { source: 'fipe', expectedCurrentMonth: '2026-12' },
      {
        fipeProvider: createStubFipeProvider('custom-fipe-adapter', corruptedRecords, '2026-12'),
        repository: repo,
      },
    );

    expect(failedRun.status).toBe('failed');
    expect(failedRun.published).toBe(false);
    expect(failedRun.previousBatchPreserved).toBe(true);
    expect(failedRun.stale).toBe(true); // Last good batch is 2026-11 < 2026-12
    expect(failedRun.latestReferenceMonth).toBe('2026-11');
    // Previous batch remains 100% intact
    expect(repo.fipePrices.size).toBe(2);
    expect(repo.runs[repo.runs.length - 1]?.status).toBe('failed');
  });

  it('handles external provider outage gracefully, sets stale flag, and supports swapping FipeDataProvider', async () => {
    const repo = new InMemoryTransactionalIngestionRepository();

    // 1. Seed older batch (2026-10) via Provider A
    await runEtlPipeline(
      { source: 'fipe', expectedCurrentMonth: '2026-10' },
      {
        fipeProvider: createStubFipeProvider('provider-a', makeSampleFipeRecords('2026-10', 11700000), '2026-10'),
        repository: repo,
      },
    );

    // 2. Provider A suffers outage in 2026-12 -> preserves 2026-10 and marks stale=true
    const outage = await runEtlPipeline(
      { source: 'fipe', expectedCurrentMonth: '2026-12' },
      {
        fipeProvider: createStubFipeProvider('provider-a', new Error('HTTP 503 Service Unavailable'), '2026-12'),
        repository: repo,
      },
    );
    expect(outage.status).toBe('failed');
    expect(outage.published).toBe(false);
    expect(outage.stale).toBe(true);
    expect(outage.latestReferenceMonth).toBe('2026-10');
    expect(outage.errorSummary).toContain('503');

    // 3. Swap seamlessly to alternative FipeDataProvider ("official-fipe-licensed-v2") without changing domain
    const swapped = await runEtlPipeline(
      { source: 'fipe', expectedCurrentMonth: '2026-12' },
      {
        fipeProvider: createStubFipeProvider(
          'official-fipe-licensed-v2',
          makeSampleFipeRecords('2026-12', 12100000),
          '2026-12',
        ),
        repository: repo,
      },
    );
    expect(swapped.status).toBe('succeeded');
    expect(swapped.published).toBe(true);
    expect(swapped.stale).toBe(false);
    expect(swapped.latestReferenceMonth).toBe('2026-12');
    expect(repo.sources.has('official-fipe-licensed-v2')).toBe(true);
  });
});
