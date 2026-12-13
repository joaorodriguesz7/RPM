/**
 * Deterministic deduplication by canonical key with explicit conflict quarantine.
 * Conflicting values/units for the same key are NEVER silently overwritten —
 * they are quarantined and returned in the conflict review report.
 */

export interface DeduplicationConflict<T> {
  key: string;
  reason: string;
  fingerprints: string[];
  items: T[];
}

export interface DeduplicationResult<T> {
  uniqueItems: T[];
  duplicatesSkipped: number;
  conflicts: DeduplicationConflict<T>[];
  hasConflicts: boolean;
}

export interface DeduplicationOptions<T> {
  getKey: (item: T) => string;
  getFingerprint: (item: T) => string;
  describeConflict?: (key: string, fingerprints: string[]) => string;
}

export function deduplicateByCanonicalKey<T>(
  items: readonly T[],
  options: DeduplicationOptions<T>,
): DeduplicationResult<T> {
  const grouped = new Map<
    string,
    {
      firstItem: T;
      firstFingerprint: string;
      fingerprints: Set<string>;
      allItems: T[];
      duplicateCount: number;
    }
  >();

  for (const item of items) {
    const key = options.getKey(item);
    const fingerprint = options.getFingerprint(item);
    const existing = grouped.get(key);

    if (!existing) {
      grouped.set(key, {
        firstItem: item,
        firstFingerprint: fingerprint,
        fingerprints: new Set([fingerprint]),
        allItems: [item],
        duplicateCount: 0,
      });
      continue;
    }

    existing.allItems.push(item);
    if (existing.fingerprints.has(fingerprint)) {
      existing.duplicateCount++;
    } else {
      existing.fingerprints.add(fingerprint);
    }
  }

  const uniqueItems: T[] = [];
  const conflicts: DeduplicationConflict<T>[] = [];
  let duplicatesSkipped = 0;

  for (const [key, group] of grouped.entries()) {
    if (group.fingerprints.size > 1) {
      const fingerprints = [...group.fingerprints].sort();
      conflicts.push({
        key,
        reason: options.describeConflict
          ? options.describeConflict(key, fingerprints)
          : `Conflito de valor/unidade para chave canônica "${key}" (${fingerprints.join(' vs ')}).`,
        fingerprints,
        items: group.allItems,
      });
      continue;
    }

    uniqueItems.push(group.firstItem);
    duplicatesSkipped += group.duplicateCount;
  }

  return {
    uniqueItems,
    duplicatesSkipped,
    conflicts,
    hasConflicts: conflicts.length > 0,
  };
}
