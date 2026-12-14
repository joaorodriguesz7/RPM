import { createHash } from 'node:crypto';
import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import { createTransactionalDb, type TransactionalDatabaseClient } from '@/infrastructure/db/client';
import {
  dataImports,
  dataSources,
  engines,
  fipeCodes,
  fipeVersionLinks,
  fuelConsumption,
  manufacturers,
  sourceEvidence,
  transmissions,
  vehicleEquipment,
  vehicleGenerations,
  vehicleModels,
  vehicleSpecs,
  vehicleVersions,
} from '@/infrastructure/db/schema';
import type { Evidence } from '@/shared/provenance';
import { matchVehicleRecord, type MatchableVehicle } from '../domain/matcher';
import {
  buildCanonicalKey,
  normalizeManufacturerName,
  slugify,
  toDbFuelType,
} from '../domain/normalizer';
import type {
  AtomicBatchPersistInput,
  CanonicalFuelType,
  DataSourceRegistration,
  FinishImportRunInput,
  IngestionRepository,
  LatestImportRunInfo,
  PersistBatchResult,
  StartImportRunInput,
} from '../domain/ports';

type TxClient = Parameters<Parameters<TransactionalDatabaseClient['transaction']>[0]>[0];

function computeEvidenceHash(evidence: Evidence): string {
  if (evidence.contentHash && evidence.contentHash.length >= 16) {
    return evidence.contentHash;
  }
  return createHash('sha256')
    .update(
      `${evidence.sourceId}|${evidence.url}|${evidence.documentLocator ?? ''}|${evidence.referencePeriod ?? ''}`,
    )
    .digest('hex');
}

function deriveYearForVersion(modelYear: number | null, referenceMonth: string): number {
  if (modelYear !== null && modelYear >= 1950 && modelYear <= 2100) {
    return modelYear;
  }
  const refYear = Number.parseInt(referenceMonth.slice(0, 4), 10);
  if (Number.isInteger(refYear) && refYear >= 1950 && refYear <= 2100) {
    return refYear;
  }
  return new Date().getUTCFullYear();
}

/**
 * PostgreSQL / Neon transactional implementation of `IngestionRepository`.
 * Uses Neon WebSocket Pool (`createTransactionalDb`) so every batch commit runs inside a real
 * ACID `BEGIN / COMMIT / ROLLBACK` transaction.
 */
export class DrizzleIngestionRepository implements IngestionRepository {
  private readonly overrideUrl?: string;

  constructor(options?: { overrideUrl?: string }) {
    this.overrideUrl = options?.overrideUrl;
  }

  private async withDb<T>(fn: (db: TransactionalDatabaseClient) => Promise<T>): Promise<T> {
    const conn = createTransactionalDb({ preferUnpooled: true, overrideUrl: this.overrideUrl });
    try {
      return await fn(conn.db);
    } finally {
      await conn.close();
    }
  }

  async ensureDataSource(source: DataSourceRegistration): Promise<void> {
    await this.withDb(async (db) => {
      await db
        .insert(dataSources)
        .values({
          id: source.id,
          name: source.name,
          sourceTier: source.sourceTier,
          baseUrl: source.baseUrl,
          licenseId: source.licenseId,
          termsUrl: source.termsUrl ?? null,
          attributionText: source.attributionText ?? null,
          isActive: true,
        })
        .onConflictDoUpdate({
          target: dataSources.id,
          set: {
            name: source.name,
            sourceTier: source.sourceTier,
            baseUrl: source.baseUrl,
            licenseId: source.licenseId,
            termsUrl: source.termsUrl ?? null,
            attributionText: source.attributionText ?? null,
            updatedAt: new Date(),
          },
        });
    });
  }

  async startImportRun(input: StartImportRunInput): Promise<{ id: string }> {
    return await this.withDb(async (db) => {
      const inserted = await db
        .insert(dataImports)
        .values({
          sourceId: input.sourceId,
          parserVersion: input.parserVersion,
          status: 'running',
          referencePeriod: input.referencePeriod,
        })
        .returning({ id: dataImports.id });

      const row = inserted[0];
      if (!row) throw new Error('Falha ao registrar início de execução em data_imports.');
      return { id: row.id };
    });
  }

  async finishImportRun(id: string, input: FinishImportRunInput): Promise<void> {
    await this.withDb(async (db) => {
      await db
        .update(dataImports)
        .set({
          status: input.status,
          referencePeriod: input.referencePeriod ?? null,
          recordsProcessed: input.recordsProcessed,
          recordsInserted: input.recordsInserted,
          recordsUpdated: input.recordsUpdated,
          recordsRejected: input.recordsRejected,
          coverageReport: input.coverageReport ?? null,
          errorSummary: input.errorSummary ?? null,
          finishedAt: new Date(),
        })
        .where(eq(dataImports.id, id));
    });
  }

  async getLatestSucceededRun(sourceId?: string): Promise<LatestImportRunInfo | null> {
    return await this.withDb(async (db) => {
      const whereClause = sourceId
        ? and(eq(dataImports.status, 'succeeded'), eq(dataImports.sourceId, sourceId))
        : eq(dataImports.status, 'succeeded');

      const rows = await db
        .select({
          id: dataImports.id,
          sourceId: dataImports.sourceId,
          referencePeriod: dataImports.referencePeriod,
          finishedAt: dataImports.finishedAt,
        })
        .from(dataImports)
        .where(whereClause)
        .orderBy(desc(dataImports.finishedAt), desc(dataImports.startedAt))
        .limit(1);

      return rows[0] ?? null;
    });
  }

  private async upsertEvidenceTx(
    tx: TxClient,
    evidence: Evidence,
    importRunId: string,
    cache: Map<string, string>,
    knownSourceIds: Set<string>,
  ): Promise<string> {
    const hash = computeEvidenceHash(evidence);
    const cacheKey = `${evidence.sourceId}|${evidence.url}|${hash}`;
    const cached = cache.get(cacheKey);
    if (cached) return cached;

    if (!knownSourceIds.has(evidence.sourceId)) {
      let baseUrl = evidence.url;
      try {
        baseUrl = new URL(evidence.url).origin;
      } catch {
        // Keep provided URL string as fallback
      }
      await tx
        .insert(dataSources)
        .values({
          id: evidence.sourceId,
          name: evidence.sourceName || evidence.sourceId,
          sourceTier: evidence.sourceTier,
          baseUrl,
          licenseId: evidence.licenseId,
          isActive: true,
        })
        .onConflictDoNothing({ target: dataSources.id });
      knownSourceIds.add(evidence.sourceId);
    }

    if (evidence.originalSourceId && !knownSourceIds.has(evidence.originalSourceId)) {
      await tx
        .insert(dataSources)
        .values({
          id: evidence.originalSourceId,
          name: evidence.originalSourceId,
          sourceTier: 'primary',
          baseUrl: evidence.url,
          licenseId: evidence.licenseId,
          isActive: true,
        })
        .onConflictDoNothing({ target: dataSources.id });
      knownSourceIds.add(evidence.originalSourceId);
    }

    const inserted = await tx
      .insert(sourceEvidence)
      .values({
        sourceId: evidence.sourceId,
        originalSourceId: evidence.originalSourceId ?? null,
        importRunId,
        url: evidence.url,
        documentLocator: evidence.documentLocator ?? null,
        licenseId: evidence.licenseId,
        retrievedAt: new Date(evidence.retrievedAt),
        referencePeriod: evidence.referencePeriod ?? null,
        methodology: evidence.methodology ?? null,
        market: evidence.market ?? 'BR',
        contentHash: hash,
      })
      .onConflictDoNothing({
        target: [sourceEvidence.sourceId, sourceEvidence.url, sourceEvidence.contentHash],
      })
      .returning({ id: sourceEvidence.id });

    let id = inserted[0]?.id;
    if (!id) {
      const existing = await tx
        .select({ id: sourceEvidence.id })
        .from(sourceEvidence)
        .where(
          and(
            eq(sourceEvidence.sourceId, evidence.sourceId),
            eq(sourceEvidence.url, evidence.url),
            eq(sourceEvidence.contentHash, hash),
          ),
        )
        .limit(1);
      id = existing[0]?.id;
    }

    if (!id) {
      throw new Error(`Falha ao resolver source_evidence para ${evidence.sourceId}.`);
    }
    cache.set(cacheKey, id);
    return id;
  }

  async persistAtomicBatch(input: AtomicBatchPersistInput): Promise<PersistBatchResult> {
    return await this.withDb(async (db) => {
      return await db.transaction(async (tx) => {
        const evidenceCache = new Map<string, string>();
        const knownSourceIds = new Set<string>();
        const manufacturerCache = new Map<string, string>();
        const modelCache = new Map<string, string>();
        const generationCache = new Map<string, string>();
        const fipeCodeCache = new Set<string>();
        const fipeLinkCache = new Set<string>();
        const versionIdByCanonicalKey = new Map<string, string>();

        let insertedCount = 0;
        let updatedCount = 0;
        let unchangedCount = 0;

        // 1. Ensure all registered data sources exist inside tx
        for (const source of input.sources) {
          await tx
            .insert(dataSources)
            .values({
              id: source.id,
              name: source.name,
              sourceTier: source.sourceTier,
              baseUrl: source.baseUrl,
              licenseId: source.licenseId,
              termsUrl: source.termsUrl ?? null,
              attributionText: source.attributionText ?? null,
              isActive: true,
            })
            .onConflictDoNothing({ target: dataSources.id });
          knownSourceIds.add(source.id);
        }

        const ensureManufacturer = async (
          name: string,
          slug: string,
          countryCode: string | null,
        ): Promise<string> => {
          const cached = manufacturerCache.get(slug);
          if (cached) return cached;

          const res = await tx
            .insert(manufacturers)
            .values({ name, slug, countryCode })
            .onConflictDoUpdate({
              target: manufacturers.slug,
              set: { name, updatedAt: new Date() },
            })
            .returning({ id: manufacturers.id });

          const id = res[0]!.id;
          manufacturerCache.set(slug, id);
          return id;
        };

        const ensureModel = async (
          manufacturerId: string,
          name: string,
          slug: string,
        ): Promise<string> => {
          const key = `${manufacturerId}|${slug}`;
          const cached = modelCache.get(key);
          if (cached) return cached;

          const res = await tx
            .insert(vehicleModels)
            .values({ manufacturerId, name, slug })
            .onConflictDoUpdate({
              target: [vehicleModels.manufacturerId, vehicleModels.slug],
              set: { name, updatedAt: new Date() },
            })
            .returning({ id: vehicleModels.id });

          const id = res[0]!.id;
          modelCache.set(key, id);
          return id;
        };

        const ensureGeneration = async (
          modelId: string,
          generationCode: string,
          yearStart: number,
          yearEnd: number | null,
          bodyStyle: string | null,
        ): Promise<string> => {
          const key = `${modelId}|BR|${generationCode}`;
          const cached = generationCache.get(key);
          if (cached) return cached;

          const res = await tx
            .insert(vehicleGenerations)
            .values({
              modelId,
              market: 'BR',
              generationCode,
              yearStart,
              yearEnd,
              bodyStyle,
            })
            .onConflictDoUpdate({
              target: [
                vehicleGenerations.modelId,
                vehicleGenerations.market,
                vehicleGenerations.generationCode,
              ],
              set: {
                bodyStyle: sql`COALESCE(EXCLUDED.body_style, ${vehicleGenerations.bodyStyle})`,
                updatedAt: new Date(),
              },
            })
            .returning({ id: vehicleGenerations.id });

          const id = res[0]!.id;
          generationCache.set(key, id);
          return id;
        };

        // 2. Persist Layer 1 FIPE catalog & monthly prices (deduped catalog + batched prices)
        // Compute max reference month BEFORE creating zero-km versions so zero-km always uses the
        // latest observed reference year (e.g. 2026) instead of the oldest historical point (e.g. 2024).
        let maxReferenceMonth: string | null = null;
        const maxRefMonthByCanonicalKey = new Map<string, string>();
        for (const rec of input.fipeRecords) {
          if (!maxReferenceMonth || rec.referenceMonth > maxReferenceMonth) {
            maxReferenceMonth = rec.referenceMonth;
          }
          const prev = maxRefMonthByCanonicalKey.get(rec.canonicalKey);
          if (!prev || rec.referenceMonth > prev) {
            maxRefMonthByCanonicalKey.set(rec.canonicalKey, rec.referenceMonth);
          }
        }

        for (const rec of input.fipeRecords) {
          const evidenceId = await this.upsertEvidenceTx(
            tx,
            rec.evidence,
            input.importRunId,
            evidenceCache,
            knownSourceIds,
          );

          let versionId = versionIdByCanonicalKey.get(rec.canonicalKey);
          if (!versionId) {
            const mfgId = await ensureManufacturer(
              rec.manufacturer,
              rec.manufacturerSlug,
              rec.countryCode,
            );
            const modelId = await ensureModel(mfgId, rec.model, rec.modelSlug);
            const latestMonthForVersion =
              maxRefMonthByCanonicalKey.get(rec.canonicalKey) ??
              maxReferenceMonth ??
              rec.referenceMonth;
            const versionYear = deriveYearForVersion(
              rec.isZeroKm ? null : rec.modelYear,
              latestMonthForVersion,
            );
            // Isolate zero-km under a dedicated generation code so zero-km (e.g. modelYear 2026)
            // never violates vehicle_versions_identity_uq against concrete 2026 rows of the same fipeCode.
            const generationCode = rec.isZeroKm
              ? `FIPE-${rec.fipeCode}-0KM`
              : `FIPE-${rec.fipeCode}`;
            const genId = await ensureGeneration(
              modelId,
              generationCode,
              versionYear,
              null,
              rec.bodyType,
            );

            const verRes = await tx
              .insert(vehicleVersions)
              .values({
                generationId: genId,
                modelYear: versionYear,
                name: rec.versionName,
                canonicalSlug: rec.canonicalKey,
                fuelType: rec.dbFuelType,
                status: 'active',
              })
              .onConflictDoUpdate({
                target: vehicleVersions.canonicalSlug,
                set: {
                  generationId: genId,
                  modelYear: versionYear,
                  name: rec.versionName,
                  updatedAt: new Date(),
                },
              })
              .returning({ id: vehicleVersions.id });

            versionId = verRes[0]!.id;
            versionIdByCanonicalKey.set(rec.canonicalKey, versionId);
          }

          if (!fipeCodeCache.has(rec.fipeCode)) {
            await tx
              .insert(fipeCodes)
              .values({
                fipeCode: rec.fipeCode,
                vehicleCategory: rec.vehicleCategory,
                manufacturerName: rec.manufacturer,
                modelName: rec.versionName,
              })
              .onConflictDoUpdate({
                target: fipeCodes.fipeCode,
                set: {
                  manufacturerName: rec.manufacturer,
                  modelName: rec.versionName,
                  updatedAt: new Date(),
                },
              });
            fipeCodeCache.add(rec.fipeCode);
          }

          const linkKey = `${rec.fipeCode}|${rec.isZeroKm}|${rec.isZeroKm ? 'null' : String(rec.modelYear)}|${rec.fuelType}`;
          if (!fipeLinkCache.has(linkKey)) {
            await tx
              .insert(fipeVersionLinks)
              .values({
                fipeCode: rec.fipeCode,
                isZeroKm: rec.isZeroKm,
                modelYear: rec.isZeroKm ? null : rec.modelYear,
                fuelCode: rec.fuelType,
                versionId,
                confidence: '1.000',
                matchStatus: 'verified',
                evidenceId,
              })
              .onConflictDoNothing();
            fipeLinkCache.add(linkKey);
          }
        }

        const PRICE_BATCH_SIZE = 250;
        for (let offset = 0; offset < input.fipeRecords.length; offset += PRICE_BATCH_SIZE) {
          const chunk = input.fipeRecords.slice(offset, offset + PRICE_BATCH_SIZE);
          const valueTuples = chunk.map(
            (rec) =>
              sql`(${rec.fipeCode}, ${rec.isZeroKm}, ${rec.isZeroKm ? null : rec.modelYear}, ${rec.fuelType}, ${rec.referenceMonth}, 'BRL', ${rec.priceCents}, ${input.importRunId}::uuid)`,
          );

          const upsertPrices = await tx.execute(sql`
            INSERT INTO fipe_prices (
              fipe_code, is_zero_km, model_year, fuel_code, reference_month, currency, price_cents, import_run_id
            ) VALUES ${sql.join(valueTuples, sql`, `)}
            ON CONFLICT (fipe_code, is_zero_km, model_year, fuel_code, reference_month)
            DO UPDATE SET
              price_cents = EXCLUDED.price_cents,
              import_run_id = EXCLUDED.import_run_id
            WHERE fipe_prices.price_cents IS DISTINCT FROM EXCLUDED.price_cents
            RETURNING (xmax = 0) AS inserted
          `);

          const changedRows = upsertPrices.rows as Array<{ inserted?: boolean }>;
          let chunkInserted = 0;
          let chunkUpdated = 0;
          for (const row of changedRows) {
            if (row.inserted) chunkInserted++;
            else chunkUpdated++;
          }
          insertedCount += chunkInserted;
          updatedCount += chunkUpdated;
          unchangedCount += chunk.length - changedRows.length;
        }

        // 3. Persist Layer 2 exact PBEV matches
        for (const match of input.pbevMatches) {
          if (match.classification !== 'exact') continue;
          let primaryVersionId = versionIdByCanonicalKey.get(match.targetCanonicalKey);
          if (!primaryVersionId) {
            const existingVer = await tx
              .select({ id: vehicleVersions.id })
              .from(vehicleVersions)
              .where(eq(vehicleVersions.canonicalSlug, match.targetCanonicalKey))
              .limit(1);
            primaryVersionId = existingVer[0]?.id;
          }
          if (!primaryVersionId) continue;

          const pbev = match.pbevRecord;
          const targetVersionIds = new Set<string>([primaryVersionId]);

          // Propagate current-cycle PBEV metrics between concrete cycleYear and 0 km siblings
          // sharing the exact same (fipe_code, fuel_code) — never across distinct concrete years.
          const primaryLinks = await tx
            .select({
              fipeCode: fipeVersionLinks.fipeCode,
              fuelCode: fipeVersionLinks.fuelCode,
              isZeroKm: fipeVersionLinks.isZeroKm,
              modelYear: fipeVersionLinks.modelYear,
            })
            .from(fipeVersionLinks)
            .where(
              and(
                eq(fipeVersionLinks.versionId, primaryVersionId),
                eq(fipeVersionLinks.matchStatus, 'verified'),
              ),
            )
            .orderBy(desc(fipeVersionLinks.confidence))
            .limit(1);

          const primaryLink = primaryLinks[0];
          if (primaryLink && (primaryLink.isZeroKm || primaryLink.modelYear === pbev.cycleYear)) {
            const siblingCondition = primaryLink.isZeroKm
              ? and(
                  eq(fipeVersionLinks.fipeCode, primaryLink.fipeCode),
                  eq(fipeVersionLinks.fuelCode, primaryLink.fuelCode),
                  eq(fipeVersionLinks.isZeroKm, false),
                  eq(fipeVersionLinks.modelYear, pbev.cycleYear),
                  eq(fipeVersionLinks.matchStatus, 'verified'),
                )
              : and(
                  eq(fipeVersionLinks.fipeCode, primaryLink.fipeCode),
                  eq(fipeVersionLinks.fuelCode, primaryLink.fuelCode),
                  eq(fipeVersionLinks.isZeroKm, true),
                  isNull(fipeVersionLinks.modelYear),
                  eq(fipeVersionLinks.matchStatus, 'verified'),
                );

            const siblingLinks = await tx
              .select({ versionId: fipeVersionLinks.versionId })
              .from(fipeVersionLinks)
              .where(siblingCondition)
              .limit(2);

            for (const sib of siblingLinks) {
              targetVersionIds.add(sib.versionId);
            }
          }

          const evidenceId = await this.upsertEvidenceTx(
            tx,
            pbev.evidence,
            input.importRunId,
            evidenceCache,
            knownSourceIds,
          );
          const methodology = `inmetro_pbev_${pbev.cycleYear}`;

          const consumptionPairs: Array<{
            fuelType: string;
            cycle: 'urban' | 'highway' | 'combined';
            value: string | null;
            unit: 'km/l' | 'kWh/100km';
          }> = [
            { fuelType: 'ethanol', cycle: 'urban', value: pbev.ethanolUrbanKmL, unit: 'km/l' },
            { fuelType: 'ethanol', cycle: 'highway', value: pbev.ethanolHighwayKmL, unit: 'km/l' },
            { fuelType: 'ethanol', cycle: 'combined', value: pbev.ethanolCombinedKmL, unit: 'km/l' },
            { fuelType: 'gasoline', cycle: 'urban', value: pbev.gasolineUrbanKmL, unit: 'km/l' },
            { fuelType: 'gasoline', cycle: 'highway', value: pbev.gasolineHighwayKmL, unit: 'km/l' },
            {
              fuelType: 'gasoline',
              cycle: 'combined',
              value: pbev.gasolineCombinedKmL,
              unit: 'km/l',
            },
            { fuelType: 'diesel', cycle: 'urban', value: pbev.dieselUrbanKmL, unit: 'km/l' },
            { fuelType: 'diesel', cycle: 'highway', value: pbev.dieselHighwayKmL, unit: 'km/l' },
            { fuelType: 'diesel', cycle: 'combined', value: pbev.dieselCombinedKmL, unit: 'km/l' },
            {
              fuelType: 'electric',
              cycle: 'combined',
              value: pbev.electricKwhPer100Km,
              unit: 'kWh/100km',
            },
          ];

          const pbevSpecs: Array<{
            key: string;
            group: string;
            valueNumeric: string | null;
            valueText: string | null;
            unit: string | null;
          }> = [
            {
              key: 'pbev_energy_mj_km',
              group: 'consumo',
              valueNumeric: pbev.energyConsumptionMjKm,
              valueText: pbev.energyConsumptionMjKm,
              unit: 'MJ/km',
            },
            {
              key: 'pbev_electric_range_km',
              group: 'consumo',
              valueNumeric: pbev.electricRangeKm,
              valueText: pbev.electricRangeKm,
              unit: 'km',
            },
            {
              key: 'pbev_electric_urban_km_le',
              group: 'consumo',
              valueNumeric: pbev.electricUrbanKmLe,
              valueText: pbev.electricUrbanKmLe,
              unit: 'km/le',
            },
            {
              key: 'pbev_electric_highway_km_le',
              group: 'consumo',
              valueNumeric: pbev.electricHighwayKmLe,
              valueText: pbev.electricHighwayKmLe,
              unit: 'km/le',
            },
            {
              key: 'pbev_co2_combined_g_km',
              group: 'consumo',
              valueNumeric: pbev.co2CombinedGkm,
              valueText: pbev.co2CombinedGkm,
              unit: 'g/km',
            },
            {
              key: 'pbev_ence_category',
              group: 'consumo',
              valueNumeric: null,
              valueText: pbev.enceCategory,
              unit: null,
            },
            {
              key: 'pbev_ence_general',
              group: 'consumo',
              valueNumeric: null,
              valueText: pbev.enceGeneral,
              unit: null,
            },
            {
              key: 'pbev_steering_assistance',
              group: 'dimensoes',
              valueNumeric: null,
              valueText: pbev.steeringType,
              unit: null,
            },
          ];

          for (const versionId of targetVersionIds) {
            for (const item of consumptionPairs) {
              if (!item.value) continue;
              await tx
                .insert(fuelConsumption)
                .values({
                  versionId,
                  fuelType: item.fuelType,
                  cycle: item.cycle,
                  consumptionValue: item.value,
                  unit: item.unit,
                  methodology,
                  status: 'verified',
                  evidenceId,
                })
                .onConflictDoUpdate({
                  target: [
                    fuelConsumption.versionId,
                    fuelConsumption.fuelType,
                    fuelConsumption.cycle,
                    fuelConsumption.methodology,
                  ],
                  set: {
                    consumptionValue: item.value,
                    unit: item.unit,
                    status: 'verified',
                    evidenceId,
                    updatedAt: new Date(),
                  },
                });
              insertedCount++;
            }

            for (const spec of pbevSpecs) {
              if (spec.valueNumeric === null && spec.valueText === null) continue;
              await tx
                .insert(vehicleSpecs)
                .values({
                  versionId,
                  attributeKey: spec.key,
                  attributeGroup: spec.group,
                  valueNumeric: spec.valueNumeric,
                  valueText: spec.valueText,
                  unit: spec.unit,
                  status: 'verified',
                  methodology,
                  fuelContext: pbev.fuelType,
                  evidenceId,
                })
                .onConflictDoUpdate({
                  target: [
                    vehicleSpecs.versionId,
                    vehicleSpecs.attributeKey,
                    vehicleSpecs.methodology,
                    vehicleSpecs.fuelContext,
                  ],
                  set: {
                    valueNumeric: spec.valueNumeric,
                    valueText: spec.valueText,
                    unit: spec.unit,
                    status: 'verified',
                    evidenceId,
                    updatedAt: new Date(),
                  },
                });
            }

            if (pbev.hasAirConditioning !== null) {
              await tx
                .insert(vehicleEquipment)
                .values({
                  versionId,
                  equipmentKey: 'air_conditioning',
                  equipmentGroup: 'conforto',
                  label: 'Ar-condicionado',
                  status: pbev.hasAirConditioning ? 'standard' : 'absent',
                  evidenceId,
                })
                .onConflictDoUpdate({
                  target: [vehicleEquipment.versionId, vehicleEquipment.equipmentKey],
                  set: {
                    status: pbev.hasAirConditioning ? 'standard' : 'absent',
                    evidenceId,
                    updatedAt: new Date(),
                  },
                });
            }
          }
        }

        // 4. Persist Layer 3 Curated OEM Specs
        for (const cur of input.curatedRecords) {
          const mfg = normalizeManufacturerName(cur.manufacturer);
          const mfgId = await ensureManufacturer(mfg.canonicalName, mfg.slug, mfg.countryCode);
          const modelId = await ensureModel(mfgId, cur.model, slugify(cur.model));
          const genId = await ensureGeneration(
            modelId,
            cur.generationCode,
            cur.generationYearStart,
            cur.generationYearEnd ?? null,
            cur.bodyStyle ?? null,
          );

          let engineId: string | null = null;
          if (cur.engine) {
            const engEvidenceId = await this.upsertEvidenceTx(
              tx,
              cur.engine.evidence,
              input.importRunId,
              evidenceCache,
              knownSourceIds,
            );
            const engRes = await tx
              .insert(engines)
              .values({
                manufacturerId: mfgId,
                code: cur.engine.code,
                aspiration: cur.engine.aspiration ?? null,
                displacementCc: cur.engine.displacementCc ?? null,
                cylinders: cur.engine.cylinders ?? null,
                fuelType: toDbFuelType(cur.fuelType),
                powerCv: cur.engine.powerCv ?? null,
                powerFuelContext: cur.engine.powerFuelContext ?? null,
                torqueNm: cur.engine.torqueNm ?? null,
                torqueFuelContext: cur.engine.torqueFuelContext ?? null,
                evidenceId: engEvidenceId,
              })
              .onConflictDoUpdate({
                target: [engines.code, engines.fuelType],
                set: {
                  aspiration: cur.engine.aspiration ?? null,
                  displacementCc: cur.engine.displacementCc ?? null,
                  cylinders: cur.engine.cylinders ?? null,
                  powerCv: cur.engine.powerCv ?? null,
                  torqueNm: cur.engine.torqueNm ?? null,
                  evidenceId: engEvidenceId,
                  updatedAt: new Date(),
                },
              })
              .returning({ id: engines.id });
            engineId = engRes[0]?.id ?? null;
          }

          let transmissionId: string | null = null;
          if (cur.transmission) {
            const transEvidenceId = await this.upsertEvidenceTx(
              tx,
              cur.transmission.evidence,
              input.importRunId,
              evidenceCache,
              knownSourceIds,
            );
            const transRes = await tx
              .insert(transmissions)
              .values({
                code: cur.transmission.code,
                type: cur.transmission.type,
                gears: cur.transmission.gears ?? null,
                drivetrain: cur.transmission.drivetrain ?? null,
                evidenceId: transEvidenceId,
              })
              .onConflictDoUpdate({
                target: transmissions.code,
                set: {
                  type: cur.transmission.type,
                  gears: cur.transmission.gears ?? null,
                  drivetrain: cur.transmission.drivetrain ?? null,
                  evidenceId: transEvidenceId,
                  updatedAt: new Date(),
                },
              })
              .returning({ id: transmissions.id });
            transmissionId = transRes[0]?.id ?? null;
          }

          const canonicalKey =
            cur.canonicalKey ??
            buildCanonicalKey({
              manufacturer: mfg.canonicalName,
              model: cur.model,
              versionName: cur.versionName,
              modelYear: cur.modelYear,
              isZeroKm: false,
              fuelType: cur.fuelType,
            });

          // Before creating a standalone curated row, check if a verified FIPE-linked version
          // already exists for (fipeCode, modelYear) or passes exact identity matching, so FIPE
          // prices and curated specs stay united on the same canonical vehicle_versions row.
          let matchedFipeVersion: { id: string; generationId: string } | null = null;

          if (cur.fipeCode) {
            const linkedRows = await tx
              .select({
                id: vehicleVersions.id,
                generationId: vehicleVersions.generationId,
              })
              .from(fipeVersionLinks)
              .innerJoin(vehicleVersions, eq(fipeVersionLinks.versionId, vehicleVersions.id))
              .where(
                and(
                  eq(fipeVersionLinks.fipeCode, cur.fipeCode),
                  eq(fipeVersionLinks.isZeroKm, false),
                  eq(fipeVersionLinks.modelYear, cur.modelYear),
                  eq(fipeVersionLinks.matchStatus, 'verified'),
                  eq(vehicleVersions.status, 'active'),
                ),
              )
              .orderBy(desc(fipeVersionLinks.confidence))
              .limit(1);

            matchedFipeVersion = linkedRows[0] ?? null;
          }

          if (!matchedFipeVersion) {
            const candidateRows = await tx
              .select({
                id: vehicleVersions.id,
                generationId: vehicleVersions.generationId,
                canonicalSlug: vehicleVersions.canonicalSlug,
                versionName: vehicleVersions.name,
                modelName: vehicleModels.name,
                manufacturerName: manufacturers.name,
                fipeCode: fipeVersionLinks.fipeCode,
                fuelCode: fipeVersionLinks.fuelCode,
                modelYear: fipeVersionLinks.modelYear,
              })
              .from(fipeVersionLinks)
              .innerJoin(vehicleVersions, eq(fipeVersionLinks.versionId, vehicleVersions.id))
              .innerJoin(vehicleGenerations, eq(vehicleVersions.generationId, vehicleGenerations.id))
              .innerJoin(vehicleModels, eq(vehicleGenerations.modelId, vehicleModels.id))
              .innerJoin(manufacturers, eq(vehicleModels.manufacturerId, manufacturers.id))
              .where(
                and(
                  eq(manufacturers.slug, mfg.slug),
                  eq(fipeVersionLinks.isZeroKm, false),
                  eq(fipeVersionLinks.modelYear, cur.modelYear),
                  eq(fipeVersionLinks.matchStatus, 'verified'),
                  eq(vehicleVersions.status, 'active'),
                ),
              );

            if (candidateRows.length > 0) {
              const candidateMap = new Map<string, { id: string; generationId: string }>();
              const matchables: MatchableVehicle[] = [];
              for (const row of candidateRows) {
                if (candidateMap.has(row.canonicalSlug)) continue;
                candidateMap.set(row.canonicalSlug, {
                  id: row.id,
                  generationId: row.generationId,
                });
                matchables.push({
                  canonicalKey: row.canonicalSlug,
                  fipeCode: row.fipeCode,
                  manufacturer: row.manufacturerName,
                  model: row.modelName,
                  versionName: row.versionName,
                  modelYear: row.modelYear,
                  isZeroKm: false,
                  fuelType: row.fuelCode as CanonicalFuelType,
                });
              }

              const decision = matchVehicleRecord(
                {
                  canonicalKey,
                  fipeCode: cur.fipeCode ?? null,
                  manufacturer: mfg.canonicalName,
                  model: cur.model,
                  versionName: cur.versionName,
                  modelYear: cur.modelYear,
                  isZeroKm: false,
                  allowZeroKmMatch: false,
                  fuelType: cur.fuelType,
                },
                matchables,
              );

              if (decision.classification === 'exact' && decision.matchedCandidateKey) {
                matchedFipeVersion = candidateMap.get(decision.matchedCandidateKey) ?? null;
              }
            }
          }

          let versionId: string;
          if (matchedFipeVersion) {
            await tx
              .update(vehicleVersions)
              .set({
                trim: cur.trim ?? sql`${vehicleVersions.trim}`,
                engineId: engineId ?? sql`${vehicleVersions.engineId}`,
                transmissionId: transmissionId ?? sql`${vehicleVersions.transmissionId}`,
                curbWeightKg: cur.curbWeightKg ?? sql`${vehicleVersions.curbWeightKg}`,
                updatedAt: new Date(),
              })
              .where(eq(vehicleVersions.id, matchedFipeVersion.id));

            if (cur.bodyStyle) {
              await tx
                .update(vehicleGenerations)
                .set({
                  bodyStyle: sql`COALESCE(${vehicleGenerations.bodyStyle}, ${cur.bodyStyle})`,
                  updatedAt: new Date(),
                })
                .where(eq(vehicleGenerations.id, matchedFipeVersion.generationId));
            }

            versionId = matchedFipeVersion.id;
            versionIdByCanonicalKey.set(canonicalKey, versionId);

            // Deprecate any legacy orphan curated-only row sharing canonicalKey with zero FIPE links
            await tx.execute(sql`
              UPDATE vehicle_versions vv
              SET status = 'deprecated', updated_at = now()
              WHERE vv.canonical_slug = ${canonicalKey}
                AND vv.id <> ${matchedFipeVersion.id}::uuid
                AND vv.status = 'active'
                AND NOT EXISTS (
                  SELECT 1 FROM fipe_version_links fvl WHERE fvl.version_id = vv.id
                )
            `);
            updatedCount++;
          } else {
            const verRes = await tx
              .insert(vehicleVersions)
              .values({
                generationId: genId,
                modelYear: cur.modelYear,
                name: cur.versionName,
                canonicalSlug: canonicalKey,
                trim: cur.trim ?? null,
                engineId,
                transmissionId,
                fuelType: toDbFuelType(cur.fuelType),
                curbWeightKg: cur.curbWeightKg ?? null,
                status: 'active',
              })
              .onConflictDoUpdate({
                target: vehicleVersions.canonicalSlug,
                set: {
                  trim: cur.trim ?? null,
                  engineId,
                  transmissionId,
                  curbWeightKg: cur.curbWeightKg ?? null,
                  updatedAt: new Date(),
                },
              })
              .returning({ id: vehicleVersions.id });

            versionId = verRes[0]!.id;
            versionIdByCanonicalKey.set(canonicalKey, versionId);
          }

          for (const spec of cur.specs) {
            const specEvidenceId = await this.upsertEvidenceTx(
              tx,
              spec.evidence,
              input.importRunId,
              evidenceCache,
              knownSourceIds,
            );
            await tx
              .insert(vehicleSpecs)
              .values({
                versionId,
                attributeKey: spec.attributeKey,
                attributeGroup: spec.attributeGroup,
                valueText: spec.valueText,
                valueNumeric: spec.valueNumeric,
                unit: spec.unit,
                status: spec.status,
                methodology: spec.methodology,
                fuelContext: spec.fuelContext,
                evidenceId: specEvidenceId,
              })
              .onConflictDoUpdate({
                target: [
                  vehicleSpecs.versionId,
                  vehicleSpecs.attributeKey,
                  vehicleSpecs.methodology,
                  vehicleSpecs.fuelContext,
                ],
                set: {
                  valueText: spec.valueText,
                  valueNumeric: spec.valueNumeric,
                  unit: spec.unit,
                  status: spec.status,
                  evidenceId: specEvidenceId,
                  updatedAt: new Date(),
                },
              });
            insertedCount++;
          }

          for (const eqItem of cur.equipment) {
            const eqEvidenceId = await this.upsertEvidenceTx(
              tx,
              eqItem.evidence,
              input.importRunId,
              evidenceCache,
              knownSourceIds,
            );
            await tx
              .insert(vehicleEquipment)
              .values({
                versionId,
                equipmentKey: eqItem.equipmentKey,
                equipmentGroup: eqItem.equipmentGroup,
                label: eqItem.label,
                status: eqItem.status,
                evidenceId: eqEvidenceId,
              })
              .onConflictDoUpdate({
                target: [vehicleEquipment.versionId, vehicleEquipment.equipmentKey],
                set: {
                  label: eqItem.label,
                  status: eqItem.status,
                  evidenceId: eqEvidenceId,
                  updatedAt: new Date(),
                },
              });
            insertedCount++;
          }
        }

        // 5. Refresh materialized fipe_current_snapshots atomically inside the same tx
        let snapshotsRefreshed = 0;
        if (maxReferenceMonth && input.fipeRecords.length > 0) {
          snapshotsRefreshed = await this.refreshSnapshotsInsideTx(tx, maxReferenceMonth);
        }

        return {
          insertedCount,
          updatedCount,
          unchangedCount,
          snapshotsRefreshed,
        };
      });
    });
  }

  private async refreshSnapshotsInsideTx(
    tx: TxClient,
    referenceMonth: string,
  ): Promise<number> {
    const res = await tx.execute(sql`
      WITH latest_prices AS (
        SELECT DISTINCT ON (fp.fipe_code, fp.is_zero_km, fp.model_year, fp.fuel_code)
          fp.fipe_code,
          fp.is_zero_km,
          fp.model_year,
          fp.fuel_code,
          fp.reference_month,
          to_date(fp.reference_month || '-01', 'YYYY-MM-DD') AS ref_date,
          fp.price_cents
        FROM fipe_prices fp
        WHERE fp.reference_month <= ${referenceMonth}
        ORDER BY fp.fipe_code, fp.is_zero_km, fp.model_year, fp.fuel_code, fp.reference_month DESC
      )
      INSERT INTO fipe_current_snapshots (
        fipe_code,
        is_zero_km,
        model_year,
        fuel_code,
        reference_month,
        price_cents,
        mom_variation_pct,
        yoy_12m_variation_pct,
        variation_36m_pct,
        version_id,
        updated_at
      )
      SELECT
        lp.fipe_code,
        lp.is_zero_km,
        lp.model_year,
        lp.fuel_code,
        lp.reference_month,
        lp.price_cents,
        CASE
          WHEN p1.price_cents IS NOT NULL AND p1.price_cents > 0
          THEN ROUND((((lp.price_cents::numeric / p1.price_cents::numeric) - 1) * 100), 4)
          ELSE NULL
        END AS mom_variation_pct,
        CASE
          WHEN p12.price_cents IS NOT NULL AND p12.price_cents > 0
          THEN ROUND((((lp.price_cents::numeric / p12.price_cents::numeric) - 1) * 100), 4)
          ELSE NULL
        END AS yoy_12m_variation_pct,
        CASE
          WHEN p36.price_cents IS NOT NULL AND p36.price_cents > 0
          THEN ROUND((((lp.price_cents::numeric / p36.price_cents::numeric) - 1) * 100), 4)
          ELSE NULL
        END AS variation_36m_pct,
        (
          SELECT fvl.version_id
          FROM fipe_version_links fvl
          WHERE fvl.fipe_code = lp.fipe_code
            AND fvl.is_zero_km = lp.is_zero_km
            AND fvl.model_year IS NOT DISTINCT FROM lp.model_year
            AND fvl.fuel_code = lp.fuel_code
            AND fvl.match_status = 'verified'
          ORDER BY fvl.confidence DESC
          LIMIT 1
        ) AS version_id,
        now()
      FROM latest_prices lp
      LEFT JOIN fipe_prices p1
        ON p1.fipe_code = lp.fipe_code
       AND p1.is_zero_km = lp.is_zero_km
       AND p1.model_year IS NOT DISTINCT FROM lp.model_year
       AND p1.fuel_code = lp.fuel_code
       AND p1.reference_month = to_char(lp.ref_date - interval '1 month', 'YYYY-MM')
      LEFT JOIN fipe_prices p12
        ON p12.fipe_code = lp.fipe_code
       AND p12.is_zero_km = lp.is_zero_km
       AND p12.model_year IS NOT DISTINCT FROM lp.model_year
       AND p12.fuel_code = lp.fuel_code
       AND p12.reference_month = to_char(lp.ref_date - interval '12 months', 'YYYY-MM')
      LEFT JOIN fipe_prices p36
        ON p36.fipe_code = lp.fipe_code
       AND p36.is_zero_km = lp.is_zero_km
       AND p36.model_year IS NOT DISTINCT FROM lp.model_year
       AND p36.fuel_code = lp.fuel_code
       AND p36.reference_month = to_char(lp.ref_date - interval '36 months', 'YYYY-MM')
      ON CONFLICT (fipe_code, is_zero_km, model_year, fuel_code)
      DO UPDATE SET
        reference_month = EXCLUDED.reference_month,
        price_cents = EXCLUDED.price_cents,
        mom_variation_pct = EXCLUDED.mom_variation_pct,
        yoy_12m_variation_pct = EXCLUDED.yoy_12m_variation_pct,
        variation_36m_pct = EXCLUDED.variation_36m_pct,
        version_id = COALESCE(EXCLUDED.version_id, fipe_current_snapshots.version_id),
        updated_at = now()
      RETURNING id
    `);

    return res.rows.length;
  }

  async refreshCurrentSnapshots(referenceMonth: string): Promise<{ updatedCount: number }> {
    return await this.withDb(async (db) => {
      const updatedCount = await db.transaction(async (tx) => {
        return await this.refreshSnapshotsInsideTx(tx, referenceMonth);
      });
      return { updatedCount };
    });
  }
}
