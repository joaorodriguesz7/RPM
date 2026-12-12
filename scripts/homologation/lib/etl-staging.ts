import { createHash } from 'node:crypto';
import { FipePointSchema, type FipePoint } from './contracts.ts';

export interface StagingBatchResult {
  runId: string;
  contentHash: string;
  validCount: number;
  invalidCount: number;
  errors: Array<{ index: number; message: string }>;
  published: boolean;
  insertedCount: number;
  updatedCount: number;
  unchangedCount: number;
  staleFlag: boolean;
  reason?: string;
}

/**
 * In-memory transactional store simulating staging -> validate -> diff -> atomic swap
 * for Gate G7 operational idempotency, failure preservation, and staleness detection.
 */
export class AtomicFipeCatalogStore {
  private records = new Map<string, FipePoint>();
  private lastPublishedRunId: string | null = null;
  private lastReferenceMonth: string | null = null;
  private history: StagingBatchResult[] = [];

  static keyOf(point: Pick<FipePoint, 'fipeCode' | 'modelYear' | 'fuel' | 'referenceMonth'>): string {
    return `${point.fipeCode}|${point.modelYear}|${point.fuel ?? 'UNSPECIFIED'}|${point.referenceMonth}`;
  }

  snapshot(): FipePoint[] {
    return [...this.records.values()];
  }

  getLastPublishedRunId(): string | null {
    return this.lastPublishedRunId;
  }

  getLastReferenceMonth(): string | null {
    return this.lastReferenceMonth;
  }

  getRunHistory(): readonly StagingBatchResult[] {
    return this.history;
  }

  isStale(expectedCurrentMonth: string): boolean {
    if (!this.lastReferenceMonth) return true;
    return this.lastReferenceMonth < expectedCurrentMonth;
  }

  /**
   * Executes: hash -> staging validation -> diff -> atomic commit (or rollback on any invalid row).
   * Never publishes a partially invalid batch (per docs/02-ARQUITETURA.md).
   */
  ingestBatch(
    runId: string,
    rawRows: unknown[],
    options: { expectedCurrentMonth: string; simulatedSourceError?: string },
  ): StagingBatchResult {
    const contentHash = createHash('sha256')
      .update(JSON.stringify(rawRows))
      .digest('hex');

    if (options.simulatedSourceError) {
      const result: StagingBatchResult = {
        runId,
        contentHash,
        validCount: 0,
        invalidCount: 0,
        errors: [{ index: -1, message: options.simulatedSourceError }],
        published: false,
        insertedCount: 0,
        updatedCount: 0,
        unchangedCount: 0,
        staleFlag: this.isStale(options.expectedCurrentMonth),
        reason: `Source failure preserved previous published batch (${this.lastPublishedRunId ?? 'none'})`,
      };
      this.history.push(result);
      return result;
    }

    const staged = new Map<string, FipePoint>();
    const errors: Array<{ index: number; message: string }> = [];

    for (let i = 0; i < rawRows.length; i++) {
      const parsed = FipePointSchema.safeParse(rawRows[i]);
      if (!parsed.success) {
        errors.push({ index: i, message: parsed.error.issues.map((e) => e.message).join('; ') });
        continue;
      }
      const key = AtomicFipeCatalogStore.keyOf(parsed.data);
      const existingInBatch = staged.get(key);
      if (existingInBatch && existingInBatch.priceBRL !== parsed.data.priceBRL) {
        errors.push({
          index: i,
          message: `Conflicting duplicate key in batch: ${key} (${existingInBatch.priceBRL} vs ${parsed.data.priceBRL})`,
        });
        continue;
      }
      staged.set(key, parsed.data);
    }

    if (errors.length > 0 || staged.size === 0) {
      const result: StagingBatchResult = {
        runId,
        contentHash,
        validCount: staged.size,
        invalidCount: errors.length,
        errors,
        published: false,
        insertedCount: 0,
        updatedCount: 0,
        unchangedCount: 0,
        staleFlag: this.isStale(options.expectedCurrentMonth),
        reason:
          staged.size === 0
            ? 'Empty batch rejected; previous published dataset preserved'
            : 'Invalid or conflicting rows in staging; transaction rolled back',
      };
      this.history.push(result);
      return result;
    }

    // Diff against live dataset and commit atomically
    let insertedCount = 0;
    let updatedCount = 0;
    let unchangedCount = 0;
    const nextRecords = new Map(this.records);
    let maxMonth = this.lastReferenceMonth ?? '';

    for (const [key, point] of staged.entries()) {
      const prev = this.records.get(key);
      if (!prev) {
        insertedCount++;
      } else if (prev.priceBRL !== point.priceBRL) {
        updatedCount++;
      } else {
        unchangedCount++;
      }
      nextRecords.set(key, point);
      if (point.referenceMonth > maxMonth) {
        maxMonth = point.referenceMonth;
      }
    }

    this.records = nextRecords;
    this.lastPublishedRunId = runId;
    this.lastReferenceMonth = maxMonth || null;

    const result: StagingBatchResult = {
      runId,
      contentHash,
      validCount: staged.size,
      invalidCount: 0,
      errors: [],
      published: true,
      insertedCount,
      updatedCount,
      unchangedCount,
      staleFlag: this.isStale(options.expectedCurrentMonth),
    };
    this.history.push(result);
    return result;
  }
}
