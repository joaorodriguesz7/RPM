import { sanitizeErrorMessage } from '@/infrastructure/db/env';
import { deduplicateByCanonicalKey, type DeduplicationConflict } from '../domain/deduplicator';
import { matchVehicleRecord, type MatchableVehicle } from '../domain/matcher';
import {
  buildCanonicalKey,
  normalizeFipeRecord,
  normalizeManufacturerName,
  normalizePbevRecord,
} from '../domain/normalizer';
import type {
  ConsumptionDataProvider,
  CuratedVehicleSpecRecord,
  DataSourceRegistration,
  FipeDataProvider,
  IngestionRepository,
  MatchedPbevLink,
  NormalizedFipeRecord,
  NormalizedPbevRecord,
  SpecsEnrichmentProvider,
} from '../domain/ports';

export const ETL_PARSER_VERSION = 'rpm-etl-v3.0.0' as const;

export type EtlSourceSelection = 'fipe' | 'pbev' | 'curated' | 'all';

export interface RunEtlPipelineOptions {
  source: EtlSourceSelection;
  dryRun?: boolean;
  windowMonths?: number;
  families?: string[];
  maxModelsPerFamily?: number;
  pbevCycleYear?: number;
  pbevPdfPath?: string;
  pbevPdfUrl?: string;
  pbevPdfBuffer?: Uint8Array;
  curatedDir?: string;
  expectedCurrentMonth?: string;
  strictBatchValidation?: boolean;
}

export interface RunEtlPipelineDependencies {
  fipeProvider?: FipeDataProvider;
  consumptionProvider?: ConsumptionDataProvider;
  specsProvider?: SpecsEnrichmentProvider;
  repository?: IngestionRepository;
}

export interface EtlPipelineResult {
  status: 'succeeded' | 'failed' | 'dry_run';
  importRunId: string | null;
  source: EtlSourceSelection;
  published: boolean;
  previousBatchPreserved: boolean;
  stale: boolean;
  latestReferenceMonth: string | null;
  counts: {
    fipeRaw: number;
    fipeNormalized: number;
    fipeDuplicatesSkipped: number;
    fipeConflicts: number;
    pbevRaw: number;
    pbevNormalized: number;
    pbevMatchedExact: number;
    pbevReviewedCandidates: number;
    pbevAmbiguousBlocked: number;
    curatedLoaded: number;
    curatedRejectedFiles: number;
    validationErrors: number;
    inserted: number;
    updated: number;
    unchanged: number;
    snapshotsRefreshed: number;
  };
  validationErrors: string[];
  conflicts: Array<{ layer: 'fipe' | 'pbev'; key: string; reason: string }>;
  pbevReviewQueue: Array<{
    pbevCanonicalKey: string;
    classification: 'reviewed_candidate' | 'ambiguous_blocked';
    candidateKey: string | null;
    confidence: number;
    reasons: string[];
  }>;
  warnings: string[];
  errorSummary: string | null;
}

function getCurrentYearMonthUtc(): string {
  const now = new Date();
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
}

function fipeRecordDedupKey(r: NormalizedFipeRecord): string {
  return `${r.fipeCode}|${r.isZeroKm ? 'zero' : String(r.modelYear)}|${r.fuelType}|${r.referenceMonth}`;
}

function pbevRecordFingerprint(r: NormalizedPbevRecord): string {
  return [
    r.ethanolUrbanKmL ?? '',
    r.ethanolHighwayKmL ?? '',
    r.gasolineUrbanKmL ?? '',
    r.gasolineHighwayKmL ?? '',
    r.dieselUrbanKmL ?? '',
    r.dieselHighwayKmL ?? '',
    r.electricUrbanKmLe ?? '',
    r.electricHighwayKmLe ?? '',
    r.energyConsumptionMjKm ?? '',
    r.electricRangeKm ?? '',
  ].join('|');
}

function isMonthStale(latestMonth: string | null, expectedCurrentMonth: string): boolean {
  if (!latestMonth) return true;
  return latestMonth < expectedCurrentMonth;
}

/**
 * Orchestrates the 3-layer ETL pipeline:
 * staging -> validate -> normalize -> deduplicate -> match -> atomic persist -> refresh snapshots -> record data_imports.
 *
 * Strictly provider-agnostic: depends only on `FipeDataProvider`, `ConsumptionDataProvider`,
 * `SpecsEnrichmentProvider`, and `IngestionRepository` interfaces.
 */
export async function runEtlPipeline(
  options: RunEtlPipelineOptions,
  deps: RunEtlPipelineDependencies,
): Promise<EtlPipelineResult> {
  const dryRun = options.dryRun ?? false;
  const windowMonths = Math.max(1, Math.min(options.windowMonths ?? 36, 60));
  const strictBatchValidation = options.strictBatchValidation ?? true;
  const expectedCurrentMonth = options.expectedCurrentMonth ?? getCurrentYearMonthUtc();

  const includeFipe = options.source === 'fipe' || options.source === 'all';
  const includePbev = options.source === 'pbev' || options.source === 'all';
  const includeCurated = options.source === 'curated' || options.source === 'all';

  const activeSources: DataSourceRegistration[] = [];
  if (includeFipe && deps.fipeProvider) {
    activeSources.push(deps.fipeProvider.sourceMetadata);
    activeSources.push({
      id: 'fipe-official',
      name: 'Fundação Instituto de Pesquisas Econômicas — Tabela FIPE',
      sourceTier: 'primary',
      baseUrl: 'https://veiculos.fipe.org.br',
      licenseId: 'fipe-restricted-private-academic',
      termsUrl: 'https://www.fipe.org.br/pt-br/indices/veiculos/',
      attributionText: 'Referência original: Tabela FIPE (uso restrito conforme Gate G1).',
    });
  }
  if (includePbev && deps.consumptionProvider) {
    activeSources.push(deps.consumptionProvider.sourceMetadata);
  }
  if (includeCurated && deps.specsProvider) {
    activeSources.push(deps.specsProvider.sourceMetadata);
  }

  const primarySourceId =
    activeSources[0]?.id ??
    (includeFipe ? 'fipe-provider' : includePbev ? 'inmetro-pbev' : 'curated-oem-br');

  let importRunId: string | null = null;
  const validationErrors: string[] = [];
  const warnings: string[] = [];
  const conflictsReport: Array<{ layer: 'fipe' | 'pbev'; key: string; reason: string }> = [];
  const pbevReviewQueue: EtlPipelineResult['pbevReviewQueue'] = [];

  const counts: EtlPipelineResult['counts'] = {
    fipeRaw: 0,
    fipeNormalized: 0,
    fipeDuplicatesSkipped: 0,
    fipeConflicts: 0,
    pbevRaw: 0,
    pbevNormalized: 0,
    pbevMatchedExact: 0,
    pbevReviewedCandidates: 0,
    pbevAmbiguousBlocked: 0,
    curatedLoaded: 0,
    curatedRejectedFiles: 0,
    validationErrors: 0,
    inserted: 0,
    updated: 0,
    unchanged: 0,
    snapshotsRefreshed: 0,
  };

  const buildFailedResult = async (errorSummary: string): Promise<EtlPipelineResult> => {
    let previousLatestMonth: string | null = null;
    if (deps.repository) {
      try {
        const prevRun = await deps.repository.getLatestSucceededRun();
        previousLatestMonth = prevRun?.referencePeriod ?? null;
      } catch {
        previousLatestMonth = null;
      }
      if (importRunId && !dryRun) {
        try {
          await deps.repository.finishImportRun(importRunId, {
            status: 'failed',
            referencePeriod: previousLatestMonth,
            recordsProcessed: counts.fipeRaw + counts.pbevRaw + counts.curatedLoaded,
            recordsInserted: 0,
            recordsUpdated: 0,
            recordsRejected:
              counts.validationErrors + counts.fipeConflicts + counts.curatedRejectedFiles,
            coverageReport: {
              counts,
              conflicts: conflictsReport.slice(0, 50),
              warnings: warnings.slice(0, 50),
            },
            errorSummary,
          });
        } catch {
          // Never mask original pipeline failure
        }
      }
    }

    return {
      status: 'failed',
      importRunId,
      source: options.source,
      published: false,
      previousBatchPreserved: true,
      stale: isMonthStale(previousLatestMonth, expectedCurrentMonth),
      latestReferenceMonth: previousLatestMonth,
      counts,
      validationErrors,
      conflicts: conflictsReport,
      pbevReviewQueue,
      warnings,
      errorSummary,
    };
  };

  try {
    if (!dryRun && deps.repository) {
      for (const source of activeSources) {
        await deps.repository.ensureDataSource(source);
      }
      const started = await deps.repository.startImportRun({
        sourceId: primarySourceId,
        parserVersion: ETL_PARSER_VERSION,
        referencePeriod: null,
      });
      importRunId = started.id;
    }

    // ------------------------------------------------------------------
    // Layer 1: FIPE staging -> validate -> normalize -> deduplicate
    // ------------------------------------------------------------------
    let dedupedFipe: NormalizedFipeRecord[] = [];
    let latestReferenceMonth: string | null = null;

    if (includeFipe && deps.fipeProvider) {
      const fipeBatch = await deps.fipeProvider.fetchCatalogPrices({
        windowMonths,
        families: options.families,
        maxModelsPerFamily: options.maxModelsPerFamily,
      });
      counts.fipeRaw = fipeBatch.records.length;
      warnings.push(...fipeBatch.warnings);
      latestReferenceMonth = fipeBatch.latestReferenceMonth;

      const normalizedFipe: NormalizedFipeRecord[] = [];
      for (let i = 0; i < fipeBatch.records.length; i++) {
        const raw = fipeBatch.records[i]!;
        try {
          const norm = normalizeFipeRecord(raw);
          normalizedFipe.push(norm);
          if (!latestReferenceMonth || norm.referenceMonth > latestReferenceMonth) {
            latestReferenceMonth = norm.referenceMonth;
          }
        } catch (error: unknown) {
          validationErrors.push(`FIPE[${i}]: ${sanitizeErrorMessage(error)}`);
        }
      }

      const fipeDedup = deduplicateByCanonicalKey(normalizedFipe, {
        getKey: fipeRecordDedupKey,
        getFingerprint: (r) => r.priceCents.toString(),
        describeConflict: (key, fps) =>
          `Conflito de preço FIPE para ${key}: centavos divergentes (${fps.join(' vs ')}).`,
      });

      dedupedFipe = fipeDedup.uniqueItems;
      counts.fipeNormalized = dedupedFipe.length;
      counts.fipeDuplicatesSkipped = fipeDedup.duplicatesSkipped;
      counts.fipeConflicts = fipeDedup.conflicts.length;

      for (const c of fipeDedup.conflicts as DeduplicationConflict<NormalizedFipeRecord>[]) {
        conflictsReport.push({ layer: 'fipe', key: c.key, reason: c.reason });
      }
    }

    // ------------------------------------------------------------------
    // Layer 2: Inmetro PBEV staging -> validate -> normalize -> deduplicate
    // ------------------------------------------------------------------
    let dedupedPbev: NormalizedPbevRecord[] = [];
    if (includePbev && deps.consumptionProvider) {
      const pbevBatch = await deps.consumptionProvider.fetchCycleRecords({
        cycleYear: options.pbevCycleYear ?? 2026,
        pdfBuffer: options.pbevPdfBuffer,
        pdfPath: options.pbevPdfPath,
        pdfUrl: options.pbevPdfUrl,
      });
      counts.pbevRaw = pbevBatch.records.length;
      for (const rej of pbevBatch.rejectedLines) {
        warnings.push(`PBEV linha ${rej.lineNumber} ignorada: ${rej.reason}`);
      }

      const normalizedPbev: NormalizedPbevRecord[] = [];
      for (let i = 0; i < pbevBatch.records.length; i++) {
        const raw = pbevBatch.records[i]!;
        try {
          normalizedPbev.push(normalizePbevRecord(raw));
        } catch (error: unknown) {
          validationErrors.push(`PBEV[${i}]: ${sanitizeErrorMessage(error)}`);
        }
      }

      const pbevDedup = deduplicateByCanonicalKey(normalizedPbev, {
        getKey: (r) => r.canonicalKey,
        getFingerprint: pbevRecordFingerprint,
        describeConflict: (key, fps) =>
          `Conflito de consumo PBEV para ${key}: valores divergentes (${fps.join(' vs ')}).`,
      });

      dedupedPbev = pbevDedup.uniqueItems;
      counts.pbevNormalized = dedupedPbev.length;
      for (const c of pbevDedup.conflicts) {
        conflictsReport.push({ layer: 'pbev', key: c.key, reason: c.reason });
        counts.pbevAmbiguousBlocked += 1;
        warnings.push(`PBEV quarentena (homônimo ambíguo no PDF): ${c.reason}`);
      }
    }

    // ------------------------------------------------------------------
    // Layer 3: Curated OEM Specs validation
    // ------------------------------------------------------------------
    let curatedRecords: CuratedVehicleSpecRecord[] = [];
    if (includeCurated && deps.specsProvider) {
      const curatedBatch = await deps.specsProvider.loadCuratedSpecs({
        directory: options.curatedDir,
      });
      curatedRecords = curatedBatch.records;
      counts.curatedLoaded = curatedRecords.length;
      counts.curatedRejectedFiles = curatedBatch.rejectedFiles.length;

      for (const rej of curatedBatch.rejectedFiles) {
        validationErrors.push(`Curated[${rej.file}]: ${rej.errors.join('; ')}`);
      }
    }

    counts.validationErrors = validationErrors.length;

    // ------------------------------------------------------------------
    // Atomic Validation Gate: abort on corrupted batch or FIPE price conflict.
    // PBEV homonymous PDF lines (e.g. MY26/MY27 calibrations sharing identical
    // printed columns) are quarantined above and never silently overwritten.
    // ------------------------------------------------------------------
    const fatalConflicts = conflictsReport.filter((c) => c.layer === 'fipe');
    if (strictBatchValidation && (validationErrors.length > 0 || fatalConflicts.length > 0)) {
      const reason =
        validationErrors.length > 0
          ? `Lote rejeitado na validação (${validationErrors.length} erro(s)): ${validationErrors[0]}`
          : `Lote rejeitado por conflito de deduplicação FIPE (${fatalConflicts.length} conflito(s)): ${fatalConflicts[0]?.reason}`;
      return await buildFailedResult(reason);
    }

    // ------------------------------------------------------------------
    // Semi-Automated Matching: PBEV -> FIPE / Curated Catalog
    // ------------------------------------------------------------------
    const matchCatalogMap = new Map<string, MatchableVehicle>();
    for (const fipe of dedupedFipe) {
      if (!matchCatalogMap.has(fipe.canonicalKey)) {
        matchCatalogMap.set(fipe.canonicalKey, {
          canonicalKey: fipe.canonicalKey,
          fipeCode: fipe.fipeCode,
          manufacturer: fipe.manufacturer,
          model: fipe.model,
          versionName: fipe.versionName,
          modelYear: fipe.modelYear,
          isZeroKm: fipe.isZeroKm,
          fuelType: fipe.fuelType,
          engineSignature: fipe.engineSignature,
          transmissionSignature: fipe.transmissionSignature,
        });
      }
    }

    for (const cur of curatedRecords) {
      const mfg = normalizeManufacturerName(cur.manufacturer).canonicalName;
      const key =
        cur.canonicalKey ??
        buildCanonicalKey({
          manufacturer: mfg,
          model: cur.model,
          versionName: cur.versionName,
          modelYear: cur.modelYear,
          isZeroKm: false,
          fuelType: cur.fuelType,
        });
      if (!matchCatalogMap.has(key)) {
        matchCatalogMap.set(key, {
          canonicalKey: key,
          fipeCode: cur.fipeCode ?? null,
          manufacturer: mfg,
          model: cur.model,
          versionName: cur.versionName,
          modelYear: cur.modelYear,
          isZeroKm: false,
          fuelType: cur.fuelType,
        });
      }
    }

    const matchCatalog = [...matchCatalogMap.values()];
    const exactPbevLinks: MatchedPbevLink[] = [];

    for (const pbev of dedupedPbev) {
      const decision = matchVehicleRecord(
        {
          canonicalKey: pbev.canonicalKey,
          manufacturer: pbev.manufacturerCanonical,
          model: pbev.model,
          versionName: `${pbev.version} ${pbev.engineRaw ?? ''}`.trim(),
          modelYear: pbev.cycleYear,
          isZeroKm: false,
          fuelType: pbev.fuelType,
          engineSignature: pbev.engineSignature,
          transmissionSignature: pbev.transmissionSignature,
        },
        matchCatalog,
      );

      if (decision.classification === 'exact' && decision.matchedCandidateKey) {
        counts.pbevMatchedExact++;
        exactPbevLinks.push({
          pbevRecord: pbev,
          targetCanonicalKey: decision.matchedCandidateKey,
          classification: 'exact',
          confidence: decision.confidence,
          reasons: decision.reasons,
        });
      } else if (decision.classification === 'reviewed_candidate') {
        counts.pbevReviewedCandidates++;
        pbevReviewQueue.push({
          pbevCanonicalKey: pbev.canonicalKey,
          classification: 'reviewed_candidate',
          candidateKey: decision.matchedCandidateKey,
          confidence: decision.confidence,
          reasons: decision.reasons,
        });
      } else {
        counts.pbevAmbiguousBlocked++;
        pbevReviewQueue.push({
          pbevCanonicalKey: pbev.canonicalKey,
          classification: 'ambiguous_blocked',
          candidateKey: decision.matchedCandidateKey,
          confidence: decision.confidence,
          reasons: decision.reasons,
        });
      }
    }

    if (dryRun || !deps.repository) {
      return {
        status: 'dry_run',
        importRunId: null,
        source: options.source,
        published: false,
        previousBatchPreserved: true,
        stale: isMonthStale(latestReferenceMonth, expectedCurrentMonth),
        latestReferenceMonth,
        counts,
        validationErrors,
        conflicts: conflictsReport,
        pbevReviewQueue,
        warnings,
        errorSummary: null,
      };
    }

    // ------------------------------------------------------------------
    // Atomic Transactional Persistence + Snapshot Refresh
    // ------------------------------------------------------------------
    const persistStats = await deps.repository.persistAtomicBatch({
      importRunId: importRunId!,
      sources: activeSources,
      fipeRecords: dedupedFipe,
      pbevMatches: exactPbevLinks,
      curatedRecords,
    });

    counts.inserted = persistStats.insertedCount;
    counts.updated = persistStats.updatedCount;
    counts.unchanged = persistStats.unchangedCount;
    counts.snapshotsRefreshed = persistStats.snapshotsRefreshed;

    if (latestReferenceMonth && dedupedFipe.length > 0 && persistStats.snapshotsRefreshed === 0) {
      const snap = await deps.repository.refreshCurrentSnapshots(latestReferenceMonth);
      counts.snapshotsRefreshed = snap.updatedCount;
    }

    await deps.repository.finishImportRun(importRunId!, {
      status: 'succeeded',
      referencePeriod: latestReferenceMonth,
      recordsProcessed: counts.fipeRaw + counts.pbevRaw + counts.curatedLoaded,
      recordsInserted: counts.inserted,
      recordsUpdated: counts.updated,
      recordsRejected: counts.validationErrors + counts.fipeConflicts + counts.curatedRejectedFiles,
      coverageReport: {
        counts,
        pbevReviewQueueCount: pbevReviewQueue.length,
        warningsCount: warnings.length,
      },
      errorSummary: null,
    });

    return {
      status: 'succeeded',
      importRunId,
      source: options.source,
      published: true,
      previousBatchPreserved: false,
      stale: isMonthStale(latestReferenceMonth, expectedCurrentMonth),
      latestReferenceMonth,
      counts,
      validationErrors,
      conflicts: conflictsReport,
      pbevReviewQueue,
      warnings,
      errorSummary: null,
    };
  } catch (error: unknown) {
    return await buildFailedResult(sanitizeErrorMessage(error));
  }
}
