import { and, desc, eq, inArray, or, sql } from 'drizzle-orm';
import { getDb, type DatabaseClient } from '@/infrastructure/db/client';
import {
  comparisons,
  engines,
  favorites,
  fipeCodes,
  fipeCurrentSnapshots,
  fuelConsumption,
  garageExpenses,
  garageOdometer,
  garageRefuels,
  garageServices,
  garageVehicles,
  manufacturers,
  savedSimulations,
  transmissions,
  vehicleAssets,
  vehicleGenerations,
  vehicleModels,
  vehicleSpecs,
  vehicleVersions,
} from '@/infrastructure/db/schema';
import {
  extractPowertrainLabel,
  extractTransmissionInfo,
} from '@/modules/catalog/domain/catalog-grouper';
import type {
  CatalogVehicleSummary,
  CoverageTier,
  GarageExpenseCategory,
  GarageOdometerSource,
  GarageQuantityUnit,
  SavedSimulationType,
} from '@/shared/api-contracts';
import { DomainError } from '@/shared/errors';
import { centsToBrl } from '@/shared/money';
import {
  ALLOWED_EXPENSE_CATEGORIES,
  ALLOWED_ODOMETER_SOURCES,
  ALLOWED_QUANTITY_UNITS,
  ALLOWED_SAVED_SIMULATION_TYPES,
  type FavoriteRecord,
  type FipeSnapshotPrice,
  type GarageExpenseRecord,
  type GarageOdometerRecord,
  type GarageRefuelRecord,
  type GarageRepository,
  type GarageServiceRecord,
  type GarageVehicleRecord,
  type SavedComparisonRecord,
  type SavedSimulationRecord,
} from '../domain/garage-contracts';

function formatEngineSummary(row: {
  code: string | null;
  displacementCc: number | null;
  aspiration: string | null;
  powerCv: string | null;
}): string | null {
  if (!row.code && !row.displacementCc && !row.powerCv) return null;
  const parts: string[] = [];
  if (row.code) parts.push(row.code);
  if (row.displacementCc) parts.push(`${row.displacementCc} cm³`);
  if (row.aspiration) parts.push(row.aspiration);
  if (row.powerCv) parts.push(`${row.powerCv} cv`);
  return parts.join(' · ');
}

function normalizeExpenseCategory(raw: string): GarageExpenseCategory {
  return (ALLOWED_EXPENSE_CATEGORIES as readonly string[]).includes(raw)
    ? (raw as GarageExpenseCategory)
    : 'other';
}

function normalizeQuantityUnit(raw: string): GarageQuantityUnit {
  return (ALLOWED_QUANTITY_UNITS as readonly string[]).includes(raw)
    ? (raw as GarageQuantityUnit)
    : 'L';
}

function normalizeOdometerSource(raw: string): GarageOdometerSource {
  return (ALLOWED_ODOMETER_SOURCES as readonly string[]).includes(raw)
    ? (raw as GarageOdometerSource)
    : 'manual';
}

function normalizeSavedSimulationType(raw: string): SavedSimulationType {
  return (ALLOWED_SAVED_SIMULATION_TYPES as readonly string[]).includes(raw)
    ? (raw as SavedSimulationType)
    : 'finance';
}

function normalizeJsonRecord(raw: unknown): Record<string, unknown> {
  if (raw !== null && typeof raw === 'object' && !Array.isArray(raw)) {
    return raw as Record<string, unknown>;
  }
  return {};
}

function mapVehicleRow(row: typeof garageVehicles.$inferSelect): GarageVehicleRecord {
  return {
    id: row.id,
    ownerId: row.ownerId,
    versionId: row.versionId,
    fipeCode: row.fipeCode,
    nickname: row.nickname,
    modelYear: row.modelYear,
    purchaseDate: row.purchaseDate,
    purchasePriceCents: row.purchasePriceCents,
    currentOdometerKm: row.currentOdometerKm,
    notes: row.notes,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function mapServiceRow(row: typeof garageServices.$inferSelect): GarageServiceRecord {
  return {
    id: row.id,
    ownerId: row.ownerId,
    garageVehicleId: row.garageVehicleId,
    serviceDate: row.serviceDate,
    odometerKm: row.odometerKm,
    category: row.category,
    description: row.description,
    costCents: row.costCents,
    nextServiceDate: row.nextServiceDate,
    nextServiceKm: row.nextServiceKm,
    createdAt: row.createdAt,
  };
}

function mapRefuelRow(row: typeof garageRefuels.$inferSelect): GarageRefuelRecord {
  return {
    id: row.id,
    ownerId: row.ownerId,
    garageVehicleId: row.garageVehicleId,
    refuelDate: row.refuelDate,
    odometerKm: row.odometerKm,
    fuelType: row.fuelType,
    quantity: row.quantity,
    quantityUnit: normalizeQuantityUnit(row.quantityUnit),
    unitPriceCents: row.unitPriceCents,
    totalCostCents: row.totalCostCents,
    fullTank: row.fullTank,
    createdAt: row.createdAt,
  };
}

function mapExpenseRow(row: typeof garageExpenses.$inferSelect): GarageExpenseRecord {
  return {
    id: row.id,
    ownerId: row.ownerId,
    garageVehicleId: row.garageVehicleId,
    expenseDate: row.expenseDate,
    category: normalizeExpenseCategory(row.category),
    description: row.description,
    amountCents: row.amountCents,
    createdAt: row.createdAt,
  };
}

function mapOdometerRow(row: typeof garageOdometer.$inferSelect): GarageOdometerRecord {
  return {
    id: row.id,
    ownerId: row.ownerId,
    garageVehicleId: row.garageVehicleId,
    recordedDate: row.recordedDate,
    odometerKm: row.odometerKm,
    source: normalizeOdometerSource(row.source),
    createdAt: row.createdAt,
  };
}

function mapSavedComparisonRow(row: typeof comparisons.$inferSelect): SavedComparisonRecord {
  return {
    id: row.id,
    ownerId: row.ownerId,
    title: row.title,
    versionIds: [...row.versionIds],
    onlyDifferences: row.onlyDifferences,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function mapSavedSimulationRow(
  row: typeof savedSimulations.$inferSelect,
): SavedSimulationRecord {
  return {
    id: row.id,
    ownerId: row.ownerId,
    simulationType: normalizeSavedSimulationType(row.simulationType),
    formulaVersion: row.formulaVersion,
    title: row.title,
    versionId: row.versionId,
    assumptionsSnapshot: normalizeJsonRecord(row.assumptionsSnapshot),
    resultSummarySnapshot: normalizeJsonRecord(row.resultSummarySnapshot),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export class DrizzleGarageRepository implements GarageRepository {
  private readonly getDbClient: () => DatabaseClient;

  constructor(getDbClient: () => DatabaseClient = getDb) {
    this.getDbClient = getDbClient;
  }

  async versionExists(versionId: string): Promise<boolean> {
    const db = this.getDbClient();
    const rows = await db
      .select({ id: vehicleVersions.id })
      .from(vehicleVersions)
      .where(and(eq(vehicleVersions.id, versionId), eq(vehicleVersions.status, 'active')))
      .limit(1);
    return rows.length > 0;
  }

  async fipeCodeExists(fipeCode: string): Promise<boolean> {
    const db = this.getDbClient();
    const rows = await db
      .select({ fipeCode: fipeCodes.fipeCode })
      .from(fipeCodes)
      .where(eq(fipeCodes.fipeCode, fipeCode))
      .limit(1);
    return rows.length > 0;
  }

  async getLatestFipeSnapshotByCode(
    fipeCode: string,
    modelYear: number | null,
  ): Promise<FipeSnapshotPrice | null> {
    const db = this.getDbClient();
    const whereCond =
      modelYear !== null
        ? and(eq(fipeCurrentSnapshots.fipeCode, fipeCode), eq(fipeCurrentSnapshots.modelYear, modelYear))
        : eq(fipeCurrentSnapshots.fipeCode, fipeCode);

    const rows = await db
      .select({
        priceCents: fipeCurrentSnapshots.priceCents,
        referenceMonth: fipeCurrentSnapshots.referenceMonth,
      })
      .from(fipeCurrentSnapshots)
      .where(whereCond)
      .orderBy(desc(fipeCurrentSnapshots.referenceMonth), desc(fipeCurrentSnapshots.updatedAt))
      .limit(1);

    const row = rows[0];
    if (!row) return null;
    return {
      priceBrl: centsToBrl(row.priceCents),
      referenceMonth: row.referenceMonth,
    };
  }

  async getCatalogSummariesByVersionIds(
    versionIds: readonly string[],
  ): Promise<Map<string, CatalogVehicleSummary>> {
    const uniqueIds = [...new Set(versionIds)];
    const result = new Map<string, CatalogVehicleSummary>();
    if (uniqueIds.length === 0) return result;

    const db = this.getDbClient();
    const baseRows = await db
      .select({
        id: vehicleVersions.id,
        generationId: vehicleVersions.generationId,
        canonicalKey: vehicleVersions.canonicalSlug,
        manufacturer: manufacturers.name,
        manufacturerSlug: manufacturers.slug,
        model: vehicleModels.name,
        versionName: vehicleVersions.name,
        modelYear: vehicleVersions.modelYear,
        bodyType: vehicleGenerations.bodyStyle,
        fuelType: vehicleVersions.fuelType,
        engineCode: engines.code,
        displacementCc: engines.displacementCc,
        aspiration: engines.aspiration,
        powerCv: engines.powerCv,
        transmissionType: transmissions.type,
        fipeCode: fipeCurrentSnapshots.fipeCode,
        isZeroKm: fipeCurrentSnapshots.isZeroKm,
        snapshotModelYear: fipeCurrentSnapshots.modelYear,
        priceCents: fipeCurrentSnapshots.priceCents,
        referenceMonth: fipeCurrentSnapshots.referenceMonth,
      })
      .from(vehicleVersions)
      .innerJoin(vehicleGenerations, eq(vehicleVersions.generationId, vehicleGenerations.id))
      .innerJoin(vehicleModels, eq(vehicleGenerations.modelId, vehicleModels.id))
      .innerJoin(manufacturers, eq(vehicleModels.manufacturerId, manufacturers.id))
      .leftJoin(engines, eq(vehicleVersions.engineId, engines.id))
      .leftJoin(transmissions, eq(vehicleVersions.transmissionId, transmissions.id))
      .leftJoin(fipeCurrentSnapshots, eq(fipeCurrentSnapshots.versionId, vehicleVersions.id))
      .where(and(inArray(vehicleVersions.id, uniqueIds), eq(vehicleVersions.status, 'active')));

    if (baseRows.length === 0) return result;

    // Deduplicate if multiple FIPE snapshots link to the same versionId (keep latest ref month)
    const dedupedRows = new Map<string, (typeof baseRows)[number]>();
    for (const row of baseRows) {
      const existing = dedupedRows.get(row.id);
      if (
        !existing ||
        (row.referenceMonth && (!existing.referenceMonth || row.referenceMonth > existing.referenceMonth))
      ) {
        dedupedRows.set(row.id, row);
      }
    }

    const activeRows = [...dedupedRows.values()];
    const activeVersionIds = activeRows.map((r) => r.id);
    const generationIds = [...new Set(activeRows.map((r) => r.generationId))];

    const photoMatchCond =
      generationIds.length > 0
        ? or(
            inArray(vehicleAssets.versionId, activeVersionIds),
            inArray(vehicleAssets.generationId, generationIds),
          )
        : inArray(vehicleAssets.versionId, activeVersionIds);

    const [consRows, specRows, photoRows] = await Promise.all([
      db
        .select({
          versionId: fuelConsumption.versionId,
          fuelType: fuelConsumption.fuelType,
          cycle: fuelConsumption.cycle,
          value: fuelConsumption.consumptionValue,
        })
        .from(fuelConsumption)
        .where(
          and(
            inArray(fuelConsumption.versionId, activeVersionIds),
            eq(fuelConsumption.status, 'verified'),
          ),
        ),
      db
        .select({
          versionId: vehicleSpecs.versionId,
          attributeKey: vehicleSpecs.attributeKey,
          valueNumeric: vehicleSpecs.valueNumeric,
          valueText: vehicleSpecs.valueText,
          status: vehicleSpecs.status,
        })
        .from(vehicleSpecs)
        .where(inArray(vehicleSpecs.versionId, activeVersionIds)),
      db
        .select({
          versionId: vehicleAssets.versionId,
          generationId: vehicleAssets.generationId,
          url: vehicleAssets.url,
          authorAttribution: vehicleAssets.authorAttribution,
        })
        .from(vehicleAssets)
        .where(
          and(
            photoMatchCond,
            eq(vehicleAssets.assetType, 'photo'),
            eq(vehicleAssets.status, 'active'),
          ),
        )
        .orderBy(
          sql`CASE WHEN ${vehicleAssets.versionId} IS NOT NULL THEN 1 ELSE 0 END DESC`,
          sql`COALESCE((${vehicleAssets.variants}->>'priority')::int, 50) DESC`,
          desc(vehicleAssets.createdAt),
        ),
    ]);

    const consumptionByVersion = new Map<
      string,
      { urban: string | null; highway: string | null; fuelLabel: string | null }
    >();
    for (const c of consRows) {
      const current = consumptionByVersion.get(c.versionId) ?? {
        urban: null,
        highway: null,
        fuelLabel: null,
      };
      const prefer = c.fuelType === 'gasoline' || c.fuelType === 'diesel' || !current.fuelLabel;
      if (prefer && c.value) {
        if (c.cycle === 'urban') current.urban = c.value;
        if (c.cycle === 'highway') current.highway = c.value;
        current.fuelLabel = c.fuelType;
      }
      consumptionByVersion.set(c.versionId, current);
    }

    const specMetricsByVersion = new Map<
      string,
      { verifiedCount: number; energyMjKm: string | null; hasCuratedNonPbev: boolean }
    >();
    for (const s of specRows) {
      const current = specMetricsByVersion.get(s.versionId) ?? {
        verifiedCount: 0,
        energyMjKm: null,
        hasCuratedNonPbev: false,
      };
      if (s.status === 'verified') {
        current.verifiedCount += 1;
        if (!s.attributeKey.startsWith('pbev_')) {
          current.hasCuratedNonPbev = true;
        }
      }
      if (s.attributeKey === 'pbev_energy_mj_km') {
        current.energyMjKm = s.valueNumeric ?? s.valueText ?? null;
      }
      specMetricsByVersion.set(s.versionId, current);
    }

    const photoByVersion = new Map<string, { url: string; attribution: string | null }>();
    const photoByGeneration = new Map<string, { url: string; attribution: string | null }>();
    for (const p of photoRows) {
      if (p.versionId && !photoByVersion.has(p.versionId)) {
        photoByVersion.set(p.versionId, { url: p.url, attribution: p.authorAttribution });
      }
      if (p.generationId && !photoByGeneration.has(p.generationId)) {
        photoByGeneration.set(p.generationId, { url: p.url, attribution: p.authorAttribution });
      }
    }

    for (const row of activeRows) {
      const cons = consumptionByVersion.get(row.id);
      const specMeta = specMetricsByVersion.get(row.id);
      const photo = photoByVersion.get(row.id) ?? photoByGeneration.get(row.generationId);
      const verifiedSpecsCount = specMeta?.verifiedCount ?? 0;
      const hasPbev = Boolean(cons?.urban || cons?.highway || specMeta?.energyMjKm);
      const coverageTier: CoverageTier =
        specMeta?.hasCuratedNonPbev && verifiedSpecsCount >= 6
          ? 'curated_complete'
          : hasPbev
            ? 'fipe_pbev'
            : 'fipe_only';

      const isZeroKm = Boolean(row.isZeroKm);
      const dbEngineSummary = formatEngineSummary({
        code: row.engineCode,
        displacementCc: row.displacementCc,
        aspiration: row.aspiration,
        powerCv: row.powerCv,
      });
      const tx = extractTransmissionInfo(row.versionName, row.transmissionType, row.fuelType);
      const powertrainLabel = extractPowertrainLabel(row.versionName, row.fuelType, dbEngineSummary);

      result.set(row.id, {
        id: row.id,
        canonicalKey: row.canonicalKey,
        manufacturer: row.manufacturer,
        manufacturerSlug: row.manufacturerSlug,
        model: row.model,
        versionName: row.versionName,
        modelYear: isZeroKm ? null : (row.snapshotModelYear ?? row.modelYear),
        isZeroKm,
        bodyType: row.bodyType,
        fuelType: row.fuelType,
        fipeCode: row.fipeCode,
        latestFipePriceBrl: row.priceCents !== null ? centsToBrl(row.priceCents) : null,
        latestFipeReferenceMonth: row.referenceMonth,
        fipeStatus: row.priceCents !== null ? 'verified' : 'unknown',
        pbevUrbanKmL: cons?.urban ?? null,
        pbevHighwayKmL: cons?.highway ?? null,
        pbevEnergyMjKm: specMeta?.energyMjKm ?? null,
        pbevFuelLabel: cons?.fuelLabel ?? null,
        coverageTier,
        verifiedSpecsCount,
        photoUrl: photo?.url ?? null,
        photoAttribution: photo?.attribution ?? null,
        transmissionLabel: tx.label,
        transmissionCategory: tx.category,
        powertrainLabel,
      });
    }

    return result;
  }

  // ==========================================================================
  // Favorites (Owner-Scoped)
  // ==========================================================================

  async listFavorites(ownerId: string): Promise<FavoriteRecord[]> {
    const db = this.getDbClient();
    const rows = await db
      .select()
      .from(favorites)
      .where(eq(favorites.ownerId, ownerId))
      .orderBy(desc(favorites.createdAt));

    return rows.map((row) => ({
      id: row.id,
      ownerId: row.ownerId,
      versionId: row.versionId,
      createdAt: row.createdAt,
    }));
  }

  async addFavorite(ownerId: string, versionId: string): Promise<FavoriteRecord> {
    const db = this.getDbClient();
    const inserted = await db
      .insert(favorites)
      .values({ ownerId, versionId })
      .onConflictDoNothing({ target: [favorites.ownerId, favorites.versionId] })
      .returning();

    if (inserted[0]) {
      return {
        id: inserted[0].id,
        ownerId: inserted[0].ownerId,
        versionId: inserted[0].versionId,
        createdAt: inserted[0].createdAt,
      };
    }

    const existing = await db
      .select()
      .from(favorites)
      .where(and(eq(favorites.ownerId, ownerId), eq(favorites.versionId, versionId)))
      .limit(1);

    const row = existing[0];
    if (!row) {
      throw new DomainError('INTERNAL_ERROR', 'Falha ao salvar veículo nos favoritos.', 500);
    }

    return {
      id: row.id,
      ownerId: row.ownerId,
      versionId: row.versionId,
      createdAt: row.createdAt,
    };
  }

  async removeFavorite(ownerId: string, versionId: string): Promise<boolean> {
    const db = this.getDbClient();
    const deleted = await db
      .delete(favorites)
      .where(and(eq(favorites.ownerId, ownerId), eq(favorites.versionId, versionId)))
      .returning({ id: favorites.id });
    return deleted.length > 0;
  }

  // ==========================================================================
  // Garage Vehicles (Owner-Scoped)
  // ==========================================================================

  async listVehicles(ownerId: string): Promise<GarageVehicleRecord[]> {
    const db = this.getDbClient();
    const rows = await db
      .select()
      .from(garageVehicles)
      .where(eq(garageVehicles.ownerId, ownerId))
      .orderBy(desc(garageVehicles.createdAt));
    return rows.map(mapVehicleRow);
  }

  async findVehicleById(ownerId: string, vehicleId: string): Promise<GarageVehicleRecord | null> {
    const db = this.getDbClient();
    const rows = await db
      .select()
      .from(garageVehicles)
      .where(and(eq(garageVehicles.id, vehicleId), eq(garageVehicles.ownerId, ownerId)))
      .limit(1);
    const row = rows[0];
    return row ? mapVehicleRow(row) : null;
  }

  async createVehicle(
    ownerId: string,
    input: {
      nickname: string;
      versionId: string | null;
      fipeCode: string | null;
      modelYear: number | null;
      purchaseDate: string | null;
      purchasePriceCents: bigint | null;
      currentOdometerKm: number | null;
      notes: string | null;
    },
  ): Promise<GarageVehicleRecord> {
    const db = this.getDbClient();
    const inserted = await db
      .insert(garageVehicles)
      .values({
        ownerId,
        nickname: input.nickname,
        versionId: input.versionId,
        fipeCode: input.fipeCode,
        modelYear: input.modelYear,
        purchaseDate: input.purchaseDate,
        purchasePriceCents: input.purchasePriceCents,
        currentOdometerKm: input.currentOdometerKm,
        notes: input.notes,
      })
      .returning();

    const row = inserted[0];
    if (!row) {
      throw new DomainError('INTERNAL_ERROR', 'Falha ao cadastrar veículo na garagem.', 500);
    }
    return mapVehicleRow(row);
  }

  async updateVehicle(
    ownerId: string,
    vehicleId: string,
    patch: {
      nickname?: string;
      versionId?: string | null;
      fipeCode?: string | null;
      modelYear?: number | null;
      purchaseDate?: string | null;
      purchasePriceCents?: bigint | null;
      currentOdometerKm?: number | null;
      notes?: string | null;
    },
  ): Promise<GarageVehicleRecord | null> {
    const db = this.getDbClient();
    const updated = await db
      .update(garageVehicles)
      .set({
        ...(patch.nickname !== undefined ? { nickname: patch.nickname } : {}),
        ...(patch.versionId !== undefined ? { versionId: patch.versionId } : {}),
        ...(patch.fipeCode !== undefined ? { fipeCode: patch.fipeCode } : {}),
        ...(patch.modelYear !== undefined ? { modelYear: patch.modelYear } : {}),
        ...(patch.purchaseDate !== undefined ? { purchaseDate: patch.purchaseDate } : {}),
        ...(patch.purchasePriceCents !== undefined
          ? { purchasePriceCents: patch.purchasePriceCents }
          : {}),
        ...(patch.currentOdometerKm !== undefined
          ? { currentOdometerKm: patch.currentOdometerKm }
          : {}),
        ...(patch.notes !== undefined ? { notes: patch.notes } : {}),
        updatedAt: new Date(),
      })
      .where(and(eq(garageVehicles.id, vehicleId), eq(garageVehicles.ownerId, ownerId)))
      .returning();

    const row = updated[0];
    return row ? mapVehicleRow(row) : null;
  }

  async deleteVehicle(ownerId: string, vehicleId: string): Promise<boolean> {
    const db = this.getDbClient();
    const deleted = await db
      .delete(garageVehicles)
      .where(and(eq(garageVehicles.id, vehicleId), eq(garageVehicles.ownerId, ownerId)))
      .returning({ id: garageVehicles.id });
    return deleted.length > 0;
  }

  // ==========================================================================
  // Services (Owner + Vehicle Scoped)
  // ==========================================================================

  async listServices(ownerId: string, vehicleId?: string): Promise<GarageServiceRecord[]> {
    const db = this.getDbClient();
    const whereCond = vehicleId
      ? and(eq(garageServices.ownerId, ownerId), eq(garageServices.garageVehicleId, vehicleId))
      : eq(garageServices.ownerId, ownerId);

    const rows = await db
      .select()
      .from(garageServices)
      .where(whereCond)
      .orderBy(desc(garageServices.serviceDate), desc(garageServices.createdAt));

    return rows.map(mapServiceRow);
  }

  async createService(
    ownerId: string,
    vehicleId: string,
    input: {
      serviceDate: string;
      odometerKm: number | null;
      category: string;
      description: string;
      costCents: bigint;
      nextServiceDate: string | null;
      nextServiceKm: number | null;
    },
  ): Promise<GarageServiceRecord> {
    const db = this.getDbClient();
    const inserted = await db
      .insert(garageServices)
      .values({
        ownerId,
        garageVehicleId: vehicleId,
        serviceDate: input.serviceDate,
        odometerKm: input.odometerKm,
        category: input.category,
        description: input.description,
        costCents: input.costCents,
        nextServiceDate: input.nextServiceDate,
        nextServiceKm: input.nextServiceKm,
      })
      .returning();

    const row = inserted[0];
    if (!row) {
      throw new DomainError('INTERNAL_ERROR', 'Falha ao registrar manutenção.', 500);
    }
    return mapServiceRow(row);
  }

  async deleteService(ownerId: string, vehicleId: string, entryId: string): Promise<boolean> {
    const db = this.getDbClient();
    const deleted = await db
      .delete(garageServices)
      .where(
        and(
          eq(garageServices.id, entryId),
          eq(garageServices.garageVehicleId, vehicleId),
          eq(garageServices.ownerId, ownerId),
        ),
      )
      .returning({ id: garageServices.id });
    return deleted.length > 0;
  }

  // ==========================================================================
  // Refuels (Owner + Vehicle Scoped)
  // ==========================================================================

  async listRefuels(ownerId: string, vehicleId?: string): Promise<GarageRefuelRecord[]> {
    const db = this.getDbClient();
    const whereCond = vehicleId
      ? and(eq(garageRefuels.ownerId, ownerId), eq(garageRefuels.garageVehicleId, vehicleId))
      : eq(garageRefuels.ownerId, ownerId);

    const rows = await db
      .select()
      .from(garageRefuels)
      .where(whereCond)
      .orderBy(desc(garageRefuels.refuelDate), desc(garageRefuels.createdAt));

    return rows.map(mapRefuelRow);
  }

  async createRefuel(
    ownerId: string,
    vehicleId: string,
    input: {
      refuelDate: string;
      odometerKm: number;
      fuelType: string;
      quantity: string;
      quantityUnit: GarageQuantityUnit;
      unitPriceCents: bigint;
      totalCostCents: bigint;
      fullTank: boolean;
    },
  ): Promise<GarageRefuelRecord> {
    const db = this.getDbClient();
    const inserted = await db
      .insert(garageRefuels)
      .values({
        ownerId,
        garageVehicleId: vehicleId,
        refuelDate: input.refuelDate,
        odometerKm: input.odometerKm,
        fuelType: input.fuelType,
        quantity: input.quantity,
        quantityUnit: input.quantityUnit,
        unitPriceCents: input.unitPriceCents,
        totalCostCents: input.totalCostCents,
        fullTank: input.fullTank,
      })
      .returning();

    const row = inserted[0];
    if (!row) {
      throw new DomainError('INTERNAL_ERROR', 'Falha ao registrar abastecimento.', 500);
    }
    return mapRefuelRow(row);
  }

  async deleteRefuel(ownerId: string, vehicleId: string, entryId: string): Promise<boolean> {
    const db = this.getDbClient();
    const deleted = await db
      .delete(garageRefuels)
      .where(
        and(
          eq(garageRefuels.id, entryId),
          eq(garageRefuels.garageVehicleId, vehicleId),
          eq(garageRefuels.ownerId, ownerId),
        ),
      )
      .returning({ id: garageRefuels.id });
    return deleted.length > 0;
  }

  // ==========================================================================
  // Expenses (Owner + Vehicle Scoped)
  // ==========================================================================

  async listExpenses(ownerId: string, vehicleId?: string): Promise<GarageExpenseRecord[]> {
    const db = this.getDbClient();
    const whereCond = vehicleId
      ? and(eq(garageExpenses.ownerId, ownerId), eq(garageExpenses.garageVehicleId, vehicleId))
      : eq(garageExpenses.ownerId, ownerId);

    const rows = await db
      .select()
      .from(garageExpenses)
      .where(whereCond)
      .orderBy(desc(garageExpenses.expenseDate), desc(garageExpenses.createdAt));

    return rows.map(mapExpenseRow);
  }

  async createExpense(
    ownerId: string,
    vehicleId: string,
    input: {
      expenseDate: string;
      category: GarageExpenseCategory;
      description: string | null;
      amountCents: bigint;
    },
  ): Promise<GarageExpenseRecord> {
    const db = this.getDbClient();
    const inserted = await db
      .insert(garageExpenses)
      .values({
        ownerId,
        garageVehicleId: vehicleId,
        expenseDate: input.expenseDate,
        category: input.category,
        description: input.description,
        amountCents: input.amountCents,
      })
      .returning();

    const row = inserted[0];
    if (!row) {
      throw new DomainError('INTERNAL_ERROR', 'Falha ao registrar despesa.', 500);
    }
    return mapExpenseRow(row);
  }

  async deleteExpense(ownerId: string, vehicleId: string, entryId: string): Promise<boolean> {
    const db = this.getDbClient();
    const deleted = await db
      .delete(garageExpenses)
      .where(
        and(
          eq(garageExpenses.id, entryId),
          eq(garageExpenses.garageVehicleId, vehicleId),
          eq(garageExpenses.ownerId, ownerId),
        ),
      )
      .returning({ id: garageExpenses.id });
    return deleted.length > 0;
  }

  // ==========================================================================
  // Odometer (Owner + Vehicle Scoped)
  // ==========================================================================

  async listOdometer(ownerId: string, vehicleId?: string): Promise<GarageOdometerRecord[]> {
    const db = this.getDbClient();
    const whereCond = vehicleId
      ? and(eq(garageOdometer.ownerId, ownerId), eq(garageOdometer.garageVehicleId, vehicleId))
      : eq(garageOdometer.ownerId, ownerId);

    const rows = await db
      .select()
      .from(garageOdometer)
      .where(whereCond)
      .orderBy(desc(garageOdometer.recordedDate), desc(garageOdometer.createdAt));

    return rows.map(mapOdometerRow);
  }

  async createOdometer(
    ownerId: string,
    vehicleId: string,
    input: {
      recordedDate: string;
      odometerKm: number;
      source: GarageOdometerSource;
    },
  ): Promise<GarageOdometerRecord> {
    const db = this.getDbClient();
    const inserted = await db
      .insert(garageOdometer)
      .values({
        ownerId,
        garageVehicleId: vehicleId,
        recordedDate: input.recordedDate,
        odometerKm: input.odometerKm,
        source: input.source,
      })
      .returning();

    const row = inserted[0];
    if (!row) {
      throw new DomainError('INTERNAL_ERROR', 'Falha ao registrar leitura de hodômetro.', 500);
    }
    return mapOdometerRow(row);
  }

  // ==========================================================================
  // Saved Comparisons (Owner-Scoped)
  // ==========================================================================

  async listSavedComparisons(ownerId: string): Promise<SavedComparisonRecord[]> {
    const db = this.getDbClient();
    const rows = await db
      .select()
      .from(comparisons)
      .where(eq(comparisons.ownerId, ownerId))
      .orderBy(desc(comparisons.createdAt));

    return rows.map(mapSavedComparisonRow);
  }

  async createSavedComparison(
    ownerId: string,
    input: {
      title: string | null;
      versionIds: string[];
      onlyDifferences: boolean;
    },
  ): Promise<SavedComparisonRecord> {
    const db = this.getDbClient();
    const inserted = await db
      .insert(comparisons)
      .values({
        ownerId,
        title: input.title,
        versionIds: input.versionIds,
        onlyDifferences: input.onlyDifferences,
      })
      .returning();

    const row = inserted[0];
    if (!row) {
      throw new DomainError('INTERNAL_ERROR', 'Falha ao salvar comparação.', 500);
    }
    return mapSavedComparisonRow(row);
  }

  async deleteSavedComparison(ownerId: string, comparisonId: string): Promise<boolean> {
    const db = this.getDbClient();
    const deleted = await db
      .delete(comparisons)
      .where(and(eq(comparisons.id, comparisonId), eq(comparisons.ownerId, ownerId)))
      .returning({ id: comparisons.id });
    return deleted.length > 0;
  }

  // ==========================================================================
  // Saved Simulations (Owner-Scoped)
  // ==========================================================================

  async listSavedSimulations(
    ownerId: string,
    simulationType?: SavedSimulationType,
  ): Promise<SavedSimulationRecord[]> {
    const db = this.getDbClient();
    const whereCond = simulationType
      ? and(
          eq(savedSimulations.ownerId, ownerId),
          eq(savedSimulations.simulationType, simulationType),
        )
      : eq(savedSimulations.ownerId, ownerId);

    const rows = await db
      .select()
      .from(savedSimulations)
      .where(whereCond)
      .orderBy(desc(savedSimulations.createdAt));

    return rows.map(mapSavedSimulationRow);
  }

  async createSavedSimulation(
    ownerId: string,
    input: {
      simulationType: SavedSimulationType;
      formulaVersion: string;
      title: string | null;
      versionId: string | null;
      assumptionsSnapshot: Record<string, unknown>;
      resultSummarySnapshot: Record<string, unknown>;
    },
  ): Promise<SavedSimulationRecord> {
    const db = this.getDbClient();
    const inserted = await db
      .insert(savedSimulations)
      .values({
        ownerId,
        simulationType: input.simulationType,
        formulaVersion: input.formulaVersion,
        title: input.title,
        versionId: input.versionId,
        assumptionsSnapshot: input.assumptionsSnapshot,
        resultSummarySnapshot: input.resultSummarySnapshot,
      })
      .returning();

    const row = inserted[0];
    if (!row) {
      throw new DomainError('INTERNAL_ERROR', 'Falha ao salvar simulação.', 500);
    }
    return mapSavedSimulationRow(row);
  }

  async deleteSavedSimulation(ownerId: string, simulationId: string): Promise<boolean> {
    const db = this.getDbClient();
    const deleted = await db
      .delete(savedSimulations)
      .where(and(eq(savedSimulations.id, simulationId), eq(savedSimulations.ownerId, ownerId)))
      .returning({ id: savedSimulations.id });
    return deleted.length > 0;
  }
}
