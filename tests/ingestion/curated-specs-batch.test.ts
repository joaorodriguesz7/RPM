import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FileSystemCuratedSpecsProvider } from '@/modules/ingestion/infrastructure/curated-specs-provider';

const REQUIRED_10_FAMILIES = [
  'uno',
  'gol',
  'celta',
  'prisma',
  'civic',
  'corolla',
  'onix',
  'hb20',
  'strada',
  'dolphin',
];

describe('Layer 3 — Audited Curated Specs Initial Matrix Batch (20+ versions)', () => {
  it('loads the initial 10-family validation batch with zero rejected files and full primary evidence', async () => {
    const provider = new FileSystemCuratedSpecsProvider(
      resolve(process.cwd(), 'data/curated-specs'),
    );
    const batch = await provider.loadCuratedSpecs();

    expect(batch.rejectedFiles).toEqual([]);
    expect(batch.records.length).toBeGreaterThanOrEqual(20);

    const coveredFamilies = new Set(
      batch.records.map((r) => r.model.toLowerCase().split(' ')[0]!),
    );
    for (const family of REQUIRED_10_FAMILIES) {
      expect(coveredFamilies.has(family)).toBe(true);
    }

    for (const record of batch.records) {
      expect(record.evidence.length).toBeGreaterThanOrEqual(1);
      for (const ev of record.evidence) {
        expect(ev.sourceTier).toBe('primary');
        expect(ev.url.startsWith('https://')).toBe(true);
        expect(ev.documentLocator?.length).toBeGreaterThan(0);
      }
      expect(record.specs.length).toBeGreaterThanOrEqual(1);
    }
  });
});
