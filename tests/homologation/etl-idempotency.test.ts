import { describe, expect, it } from 'vitest';
import { AtomicFipeCatalogStore } from '../../scripts/homologation/lib/etl-staging.ts';
import type { FipePoint } from '../../scripts/homologation/lib/contracts.ts';

function samplePoint(overrides: Partial<FipePoint> = {}): FipePoint {
  return {
    fipeCode: '004519-5',
    modelYear: '2024',
    fuel: 'Flex',
    referenceMonth: '2026-11',
    priceBRL: '85432.00',
    evidence: {
      sourceId: 'fipex-api-v1',
      url: 'https://api.fipex.com.br/v1/prices',
      licenseId: 'CC0-1.0',
      retrievedAt: '2026-12-11T21:00:00.000Z',
      importRunId: 'run-test',
    },
    ...overrides,
  };
}

describe('Gate G7 — ETL Staging, Idempotency, Failure Preservation & Staleness', () => {
  it('commits valid staging batches and guarantees zero-diff idempotency on repeat', () => {
    const store = new AtomicFipeCatalogStore();
    const batch = [
      samplePoint({ referenceMonth: '2026-10', priceBRL: '84900.00' }),
      samplePoint({ referenceMonth: '2026-11', priceBRL: '85432.00' }),
    ];

    const run1 = store.ingestBatch('run-1', batch, { expectedCurrentMonth: '2026-11' });
    expect(run1.published).toBe(true);
    expect(run1.insertedCount).toBe(2);
    expect(run1.staleFlag).toBe(false);

    // Repeat identical batch: must be idempotent
    const run2 = store.ingestBatch('run-2', batch, { expectedCurrentMonth: '2026-11' });
    expect(run2.published).toBe(true);
    expect(run2.insertedCount).toBe(0);
    expect(run2.updatedCount).toBe(0);
    expect(run2.unchangedCount).toBe(2);
    expect(store.snapshot()).toHaveLength(2);
  });

  it('rolls back invalid or conflicting batches while preserving the previous valid batch', () => {
    const store = new AtomicFipeCatalogStore();
    store.ingestBatch('run-1', [samplePoint({ referenceMonth: '2026-11' })], {
      expectedCurrentMonth: '2026-11',
    });

    const invalidBatch = [
      samplePoint({ referenceMonth: '2026-12', priceBRL: '86000.00' }),
      samplePoint({ referenceMonth: '2026-12', priceBRL: '0.00' }), // invalid zero price
    ];

    const runInvalid = store.ingestBatch('run-2', invalidBatch, {
      expectedCurrentMonth: '2026-12',
    });
    expect(runInvalid.published).toBe(false);
    expect(runInvalid.invalidCount).toBe(1);
    expect(runInvalid.staleFlag).toBe(true); // still on 2026-11 while expected is 2026-12
    expect(store.getLastPublishedRunId()).toBe('run-1');
    expect(store.snapshot()).toHaveLength(1);
  });

  it('preserves previous valid data and marks stale when upstream source fails', () => {
    const store = new AtomicFipeCatalogStore();
    store.ingestBatch('run-1', [samplePoint({ referenceMonth: '2026-11' })], {
      expectedCurrentMonth: '2026-11',
    });

    const failedRun = store.ingestBatch('run-2', [], {
      expectedCurrentMonth: '2026-12',
      simulatedSourceError: 'HTTP 429 Too Many Requests from upstream provider',
    });
    expect(failedRun.published).toBe(false);
    expect(failedRun.staleFlag).toBe(true);
    expect(store.getLastPublishedRunId()).toBe('run-1');
    expect(store.getLastReferenceMonth()).toBe('2026-11');
  });

  it('clears stale flag once the new monthly update succeeds', () => {
    const store = new AtomicFipeCatalogStore();
    store.ingestBatch('run-1', [samplePoint({ referenceMonth: '2026-11' })], {
      expectedCurrentMonth: '2026-12',
    });
    expect(store.isStale('2026-12')).toBe(true);

    const decRun = store.ingestBatch(
      'run-2',
      [samplePoint({ referenceMonth: '2026-12', priceBRL: '85900.00' })],
      { expectedCurrentMonth: '2026-12' },
    );
    expect(decRun.published).toBe(true);
    expect(decRun.staleFlag).toBe(false);
    expect(store.getLastReferenceMonth()).toBe('2026-12');
  });
});
