import { resolveHomologated3dAsset } from '@/engine3d/asset-manifest';
import { isDatabaseConfigured } from '@/infrastructure/db/client';
import type {
  AccountDataExportResponse,
  AuthUser,
  CatalogVehicleSummary,
  FavoriteMutationResponse,
  FavoriteVehicleItem,
  FavoritesListResponse,
  GarageExpenseItem,
  GarageListResponse,
  GarageOdometerItem,
  GarageRefuelItem,
  GarageServiceItem,
  GarageVehicleDetailResponse,
  GarageVehicleSummary,
  SavedComparisonItem,
  SavedComparisonsListResponse,
  SavedSimulationItem,
  SavedSimulationType,
  SavedSimulationsListResponse,
} from '@/shared/api-contracts';
import { DomainError, type FieldError } from '@/shared/errors';
import { centsToBrl } from '@/shared/money';
import {
  ALLOWED_SAVED_SIMULATION_TYPES,
  AddFavoriteBodySchema,
  CreateGarageExpenseSchema,
  CreateGarageOdometerSchema,
  CreateGarageRefuelSchema,
  CreateGarageServiceSchema,
  CreateGarageVehicleSchema,
  CreateSavedComparisonSchema,
  CreateSavedSimulationSchema,
  MAX_SIMULATION_SNAPSHOT_JSON_CHARS,
  UpdateGarageVehicleSchema,
  UuidParamSchema,
  computeGarageVehicleMetrics,
  computeRefuelTotalCostCents,
  deduplicateVersionIds,
  getSerializedSnapshotLength,
  normalizeQuantityDecimal,
  parseBrlDecimalToCents,
  toGarageExpenseItem,
  toGarageOdometerItem,
  toGarageRefuelItem,
  toGarageServiceItem,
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
import { DrizzleGarageRepository } from '../infrastructure/drizzle-garage-repository';

export const LGPD_EXPORT_PRIVACY_NOTICE =
  'Exportação integral dos dados pessoais armazenados na sua conta RPM (perfil, favoritos, comparações salvas, simulações salvas e registros da garagem pessoal). O RPM não solicita nem armazena placa, Renavam ou CPF. Você pode solicitar a exclusão permanente de todos estes dados a qualquer momento via DELETE /api/v1/me.';

export const GARAGE_ACCOUNT_QUOTAS = {
  maxVehiclesPerUser: 50,
  maxFavoritesPerUser: 500,
  maxEntriesPerVehicleCollection: 5_000,
  maxSavedComparisonsPerUser: 100,
  maxSavedSimulationsPerUser: 200,
} as const;

export interface GarageServiceDependencies {
  repository: GarageRepository;
  isDbConfigured: () => boolean;
  now?: () => Date;
}

function zodIssuesToFieldErrors(
  issues: ReadonlyArray<{ path: ReadonlyArray<PropertyKey>; message: string }>,
  defaultField: string,
): FieldError[] {
  return issues.map((issue) => ({
    field: issue.path.length > 0 ? issue.path.map(String).join('.') : defaultField,
    message: issue.message,
  }));
}

function parseUuidOrThrow(raw: string, fieldName: string): string {
  const parsed = UuidParamSchema.safeParse(raw);
  if (!parsed.success) {
    const message = parsed.error.issues[0]?.message ?? 'Identificador UUID inválido.';
    throw new DomainError('VALIDATION_ERROR', message, 400, [{ field: fieldName, message }]);
  }
  return parsed.data;
}

function toIsoDateString(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function formatSimulationVehicleLabel(vehicle: CatalogVehicleSummary | undefined | null): string | null {
  if (!vehicle) return null;
  const base = `${vehicle.manufacturer} ${vehicle.model} ${vehicle.versionName}`.trim();
  if (vehicle.modelYear !== null) {
    return `${base} (${vehicle.modelYear})`;
  }
  if (vehicle.isZeroKm) {
    return `${base} (0 km)`;
  }
  return base;
}

function buildSavedComparisonItem(
  record: SavedComparisonRecord,
  catalogMap: ReadonlyMap<string, CatalogVehicleSummary>,
): SavedComparisonItem {
  const vehicles: CatalogVehicleSummary[] = [];
  for (const versionId of record.versionIds) {
    const vehicle = catalogMap.get(versionId);
    if (vehicle) {
      vehicles.push(vehicle);
    }
  }

  return {
    id: record.id,
    title: record.title,
    versionIds: [...record.versionIds],
    onlyDifferences: record.onlyDifferences,
    vehicles,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

function buildSavedSimulationItem(
  record: SavedSimulationRecord,
  catalogMap: ReadonlyMap<string, CatalogVehicleSummary>,
): SavedSimulationItem {
  const vehicle = record.versionId ? catalogMap.get(record.versionId) : undefined;
  return {
    id: record.id,
    simulationType: record.simulationType,
    formulaVersion: record.formulaVersion,
    title: record.title,
    versionId: record.versionId,
    vehicleLabel: formatSimulationVehicleLabel(vehicle),
    assumptionsSnapshot: record.assumptionsSnapshot,
    resultSummarySnapshot: record.resultSummarySnapshot,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

export class GarageService {
  private readonly repository: GarageRepository;
  private readonly isDbConfigured: () => boolean;
  private readonly now: () => Date;

  constructor(deps: GarageServiceDependencies) {
    this.repository = deps.repository;
    this.isDbConfigured = deps.isDbConfigured;
    this.now = deps.now ?? (() => new Date());
  }

  private assertDatabaseConfigured(): void {
    if (!this.isDbConfigured()) {
      throw new DomainError(
        'SERVICE_UNAVAILABLE',
        'Banco de dados não configurado neste ambiente (DATABASE_URL ausente).',
        503,
      );
    }
  }

  private async requireOwnedVehicle(
    ownerId: string,
    rawVehicleId: string,
  ): Promise<GarageVehicleRecord> {
    const vehicleId = parseUuidOrThrow(rawVehicleId, 'id');
    const vehicle = await this.repository.findVehicleById(ownerId, vehicleId);
    if (!vehicle) {
      // Strictly return 404 whether vehicle does not exist or belongs to another user (zero IDOR leak).
      throw new DomainError('NOT_FOUND', 'Veículo não encontrado na sua garagem.', 404);
    }
    return vehicle;
  }

  private buildVehicleSummary(
    vehicle: GarageVehicleRecord,
    catalogVehicle: CatalogVehicleSummary | null,
    fallbackFipe: FipeSnapshotPrice | null,
    services: readonly GarageServiceRecord[],
    refuels: readonly GarageRefuelRecord[],
    expenses: readonly GarageExpenseRecord[],
  ): GarageVehicleSummary {
    const latestFipePriceBrl =
      catalogVehicle?.latestFipePriceBrl ?? fallbackFipe?.priceBrl ?? null;
    const latestFipeReferenceMonth =
      catalogVehicle?.latestFipeReferenceMonth ?? fallbackFipe?.referenceMonth ?? null;

    const asset3d = resolveHomologated3dAsset(
      catalogVehicle
        ? {
            manufacturer: catalogVehicle.manufacturer,
            model: catalogVehicle.model,
            versionName: catalogVehicle.versionName,
            modelYear: catalogVehicle.modelYear,
          }
        : null,
    );

    const metrics = computeGarageVehicleMetrics({
      services,
      refuels,
      expenses,
      currentOdometerKm: vehicle.currentOdometerKm,
    });

    return {
      id: vehicle.id,
      nickname: vehicle.nickname,
      versionId: vehicle.versionId,
      fipeCode: vehicle.fipeCode ?? catalogVehicle?.fipeCode ?? null,
      modelYear: vehicle.modelYear ?? catalogVehicle?.modelYear ?? null,
      purchaseDate: vehicle.purchaseDate,
      purchasePriceBrl:
        vehicle.purchasePriceCents !== null ? centsToBrl(vehicle.purchasePriceCents) : null,
      currentOdometerKm: vehicle.currentOdometerKm,
      notes: vehicle.notes,
      createdAt: vehicle.createdAt.toISOString(),
      updatedAt: vehicle.updatedAt.toISOString(),
      catalogVehicle,
      latestFipePriceBrl,
      latestFipeReferenceMonth,
      asset3d,
      metrics,
    };
  }

  private async syncVehicleOdometerIfHigher(
    ownerId: string,
    vehicle: GarageVehicleRecord,
    recordedDate: string,
    odometerKm: number,
    source: 'manual' | 'service' | 'refuel' | 'inspection',
    shouldRecordHistory: boolean,
  ): Promise<void> {
    if (shouldRecordHistory) {
      await this.repository.createOdometer(ownerId, vehicle.id, {
        recordedDate,
        odometerKm,
        source,
      });
    }
    if (vehicle.currentOdometerKm === null || odometerKm > vehicle.currentOdometerKm) {
      await this.repository.updateVehicle(ownerId, vehicle.id, {
        currentOdometerKm: odometerKm,
      });
    }
  }

  // ==========================================================================
  // Favorites
  // ==========================================================================

  private async loadFavoriteItems(ownerId: string): Promise<FavoriteVehicleItem[]> {
    const records = await this.repository.listFavorites(ownerId);
    if (records.length === 0) return [];

    const versionIds = records.map((r) => r.versionId);
    const catalogMap = await this.repository.getCatalogSummariesByVersionIds(versionIds);

    const items: FavoriteVehicleItem[] = [];
    for (const record of records) {
      const vehicle = catalogMap.get(record.versionId);
      if (!vehicle) continue;
      items.push({
        id: record.id,
        versionId: record.versionId,
        createdAt: record.createdAt.toISOString(),
        vehicle,
      });
    }
    return items;
  }

  async listFavorites(ownerId: string, requestId: string): Promise<FavoritesListResponse> {
    this.assertDatabaseConfigured();
    const items = await this.loadFavoriteItems(ownerId);

    return {
      data: {
        items,
        total: items.length,
      },
      meta: {
        requestId,
        generatedAt: this.now().toISOString(),
      },
    };
  }

  async addFavorite(
    ownerId: string,
    rawBody: unknown,
    requestId: string,
  ): Promise<FavoriteMutationResponse> {
    this.assertDatabaseConfigured();

    const parsed = AddFavoriteBodySchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new DomainError(
        'VALIDATION_ERROR',
        'Corpo de favorito inválido.',
        400,
        zodIssuesToFieldErrors(parsed.error.issues, 'versionId'),
      );
    }

    const exists = await this.repository.versionExists(parsed.data.versionId);
    if (!exists) {
      throw new DomainError(
        'NOT_FOUND',
        'Versão de veículo não encontrada no catálogo.',
        404,
      );
    }

    const existingFavorites = await this.repository.listFavorites(ownerId);
    const alreadyFavorited = existingFavorites.some((f) => f.versionId === parsed.data.versionId);
    if (!alreadyFavorited && existingFavorites.length >= GARAGE_ACCOUNT_QUOTAS.maxFavoritesPerUser) {
      throw new DomainError(
        'CONFLICT',
        `Limite de ${GARAGE_ACCOUNT_QUOTAS.maxFavoritesPerUser} favoritos por conta atingido.`,
        409,
      );
    }

    await this.repository.addFavorite(ownerId, parsed.data.versionId);

    return {
      data: {
        versionId: parsed.data.versionId,
        favorited: true,
      },
      meta: {
        requestId,
        generatedAt: this.now().toISOString(),
      },
    };
  }

  async removeFavorite(
    ownerId: string,
    rawVersionId: string,
    requestId: string,
  ): Promise<FavoriteMutationResponse> {
    this.assertDatabaseConfigured();
    const versionId = parseUuidOrThrow(rawVersionId, 'versionId');

    const removed = await this.repository.removeFavorite(ownerId, versionId);
    if (!removed) {
      throw new DomainError('NOT_FOUND', 'Favorito não encontrado na sua conta.', 404);
    }

    return {
      data: {
        versionId,
        favorited: false,
      },
      meta: {
        requestId,
        generatedAt: this.now().toISOString(),
      },
    };
  }

  // ==========================================================================
  // Personal Garage Vehicles
  // ==========================================================================

  private async loadEnrichedGarageBundle(ownerId: string): Promise<
    Array<{
      vehicle: GarageVehicleSummary;
      services: GarageServiceItem[];
      refuels: GarageRefuelItem[];
      expenses: GarageExpenseItem[];
      odometerHistory: GarageOdometerItem[];
    }>
  > {
    const [vehicles, allServices, allRefuels, allExpenses, allOdometer] = await Promise.all([
      this.repository.listVehicles(ownerId),
      this.repository.listServices(ownerId),
      this.repository.listRefuels(ownerId),
      this.repository.listExpenses(ownerId),
      this.repository.listOdometer(ownerId),
    ]);

    if (vehicles.length === 0) return [];

    const versionIds = vehicles
      .map((v) => v.versionId)
      .filter((id): id is string => typeof id === 'string');
    const catalogMap = await this.repository.getCatalogSummariesByVersionIds(versionIds);

    const servicesByVehicle = new Map<string, GarageServiceRecord[]>();
    for (const s of allServices) {
      const list = servicesByVehicle.get(s.garageVehicleId) ?? [];
      list.push(s);
      servicesByVehicle.set(s.garageVehicleId, list);
    }

    const refuelsByVehicle = new Map<string, GarageRefuelRecord[]>();
    for (const r of allRefuels) {
      const list = refuelsByVehicle.get(r.garageVehicleId) ?? [];
      list.push(r);
      refuelsByVehicle.set(r.garageVehicleId, list);
    }

    const expensesByVehicle = new Map<string, GarageExpenseRecord[]>();
    for (const e of allExpenses) {
      const list = expensesByVehicle.get(e.garageVehicleId) ?? [];
      list.push(e);
      expensesByVehicle.set(e.garageVehicleId, list);
    }

    const odometerByVehicle = new Map<string, GarageOdometerRecord[]>();
    for (const o of allOdometer) {
      const list = odometerByVehicle.get(o.garageVehicleId) ?? [];
      list.push(o);
      odometerByVehicle.set(o.garageVehicleId, list);
    }

    const bundle = await Promise.all(
      vehicles.map(async (v) => {
        const catalogVehicle = v.versionId ? (catalogMap.get(v.versionId) ?? null) : null;
        const fallbackFipe =
          !catalogVehicle?.latestFipePriceBrl && v.fipeCode
            ? await this.repository.getLatestFipeSnapshotByCode(v.fipeCode, v.modelYear)
            : null;

        const vServices = servicesByVehicle.get(v.id) ?? [];
        const vRefuels = refuelsByVehicle.get(v.id) ?? [];
        const vExpenses = expensesByVehicle.get(v.id) ?? [];
        const vOdometer = odometerByVehicle.get(v.id) ?? [];

        return {
          vehicle: this.buildVehicleSummary(
            v,
            catalogVehicle,
            fallbackFipe,
            vServices,
            vRefuels,
            vExpenses,
          ),
          services: vServices.map(toGarageServiceItem),
          refuels: vRefuels.map(toGarageRefuelItem),
          expenses: vExpenses.map(toGarageExpenseItem),
          odometerHistory: vOdometer.map(toGarageOdometerItem),
        };
      }),
    );

    return bundle;
  }

  async listGarageVehicles(ownerId: string, requestId: string): Promise<GarageListResponse> {
    this.assertDatabaseConfigured();
    const bundle = await this.loadEnrichedGarageBundle(ownerId);
    const vehicles = bundle.map((entry) => entry.vehicle);

    return {
      data: {
        vehicles,
        total: vehicles.length,
      },
      meta: {
        requestId,
        generatedAt: this.now().toISOString(),
      },
    };
  }

  async createGarageVehicle(
    ownerId: string,
    rawBody: unknown,
    requestId: string,
  ): Promise<{
    data: { vehicle: GarageVehicleSummary };
    meta: { requestId: string; generatedAt: string };
  }> {
    this.assertDatabaseConfigured();

    const parsed = CreateGarageVehicleSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new DomainError(
        'VALIDATION_ERROR',
        'Dados do veículo da garagem inválidos.',
        400,
        zodIssuesToFieldErrors(parsed.error.issues, 'body'),
      );
    }

    const existingVehicles = await this.repository.listVehicles(ownerId);
    if (existingVehicles.length >= GARAGE_ACCOUNT_QUOTAS.maxVehiclesPerUser) {
      throw new DomainError(
        'CONFLICT',
        `Limite de ${GARAGE_ACCOUNT_QUOTAS.maxVehiclesPerUser} veículos por conta atingido na garagem pessoal.`,
        409,
      );
    }

    const input = parsed.data;
    if (input.versionId) {
      const exists = await this.repository.versionExists(input.versionId);
      if (!exists) {
        throw new DomainError(
          'NOT_FOUND',
          'Versão de veículo informada não encontrada no catálogo.',
          404,
        );
      }
    }

    if (input.fipeCode) {
      const exists = await this.repository.fipeCodeExists(input.fipeCode);
      if (!exists) {
        throw new DomainError(
          'NOT_FOUND',
          'Código FIPE informado não encontrado na base de referência.',
          404,
        );
      }
    }

    const purchasePriceCents =
      input.purchasePriceBrl !== undefined && input.purchasePriceBrl !== null
        ? parseBrlDecimalToCents(input.purchasePriceBrl)
        : null;

    const created = await this.repository.createVehicle(ownerId, {
      nickname: input.nickname,
      versionId: input.versionId ?? null,
      fipeCode: input.fipeCode ?? null,
      modelYear: input.modelYear ?? null,
      purchaseDate: input.purchaseDate ?? null,
      purchasePriceCents,
      currentOdometerKm: input.currentOdometerKm ?? null,
      notes: input.notes ?? null,
    });

    if (created.currentOdometerKm !== null) {
      await this.repository.createOdometer(ownerId, created.id, {
        recordedDate: created.purchaseDate ?? toIsoDateString(this.now()),
        odometerKm: created.currentOdometerKm,
        source: 'manual',
      });
    }

    const catalogMap = created.versionId
      ? await this.repository.getCatalogSummariesByVersionIds([created.versionId])
      : new Map<string, CatalogVehicleSummary>();
    const catalogVehicle = created.versionId ? (catalogMap.get(created.versionId) ?? null) : null;
    const fallbackFipe =
      !catalogVehicle?.latestFipePriceBrl && created.fipeCode
        ? await this.repository.getLatestFipeSnapshotByCode(created.fipeCode, created.modelYear)
        : null;

    const vehicle = this.buildVehicleSummary(
      created,
      catalogVehicle,
      fallbackFipe,
      [],
      [],
      [],
    );

    return {
      data: { vehicle },
      meta: {
        requestId,
        generatedAt: this.now().toISOString(),
      },
    };
  }

  async getGarageVehicleDetail(
    ownerId: string,
    rawVehicleId: string,
    requestId: string,
  ): Promise<GarageVehicleDetailResponse> {
    this.assertDatabaseConfigured();
    const record = await this.requireOwnedVehicle(ownerId, rawVehicleId);

    const [services, refuels, expenses, odometerHistory, catalogMap] = await Promise.all([
      this.repository.listServices(ownerId, record.id),
      this.repository.listRefuels(ownerId, record.id),
      this.repository.listExpenses(ownerId, record.id),
      this.repository.listOdometer(ownerId, record.id),
      record.versionId
        ? this.repository.getCatalogSummariesByVersionIds([record.versionId])
        : Promise.resolve(new Map<string, CatalogVehicleSummary>()),
    ]);

    const catalogVehicle = record.versionId ? (catalogMap.get(record.versionId) ?? null) : null;
    const fallbackFipe =
      !catalogVehicle?.latestFipePriceBrl && record.fipeCode
        ? await this.repository.getLatestFipeSnapshotByCode(record.fipeCode, record.modelYear)
        : null;

    const vehicle = this.buildVehicleSummary(
      record,
      catalogVehicle,
      fallbackFipe,
      services,
      refuels,
      expenses,
    );

    return {
      data: {
        vehicle,
        services: services.map(toGarageServiceItem),
        refuels: refuels.map(toGarageRefuelItem),
        expenses: expenses.map(toGarageExpenseItem),
        odometerHistory: odometerHistory.map(toGarageOdometerItem),
      },
      meta: {
        requestId,
        generatedAt: this.now().toISOString(),
      },
    };
  }

  async updateGarageVehicle(
    ownerId: string,
    rawVehicleId: string,
    rawBody: unknown,
    requestId: string,
  ): Promise<{
    data: { vehicle: GarageVehicleSummary };
    meta: { requestId: string; generatedAt: string };
  }> {
    this.assertDatabaseConfigured();
    const existing = await this.requireOwnedVehicle(ownerId, rawVehicleId);

    const parsed = UpdateGarageVehicleSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new DomainError(
        'VALIDATION_ERROR',
        'Dados de atualização do veículo inválidos.',
        400,
        zodIssuesToFieldErrors(parsed.error.issues, 'body'),
      );
    }

    const input = parsed.data;
    if (input.versionId) {
      const exists = await this.repository.versionExists(input.versionId);
      if (!exists) {
        throw new DomainError(
          'NOT_FOUND',
          'Versão de veículo informada não encontrada no catálogo.',
          404,
        );
      }
    }
    if (input.fipeCode) {
      const exists = await this.repository.fipeCodeExists(input.fipeCode);
      if (!exists) {
        throw new DomainError(
          'NOT_FOUND',
          'Código FIPE informado não encontrado na base de referência.',
          404,
        );
      }
    }

    const purchasePriceCents =
      input.purchasePriceBrl === undefined
        ? undefined
        : input.purchasePriceBrl === null
          ? null
          : parseBrlDecimalToCents(input.purchasePriceBrl);

    const updated = await this.repository.updateVehicle(ownerId, existing.id, {
      ...(input.nickname !== undefined ? { nickname: input.nickname } : {}),
      ...(input.versionId !== undefined ? { versionId: input.versionId } : {}),
      ...(input.fipeCode !== undefined ? { fipeCode: input.fipeCode } : {}),
      ...(input.modelYear !== undefined ? { modelYear: input.modelYear } : {}),
      ...(input.purchaseDate !== undefined ? { purchaseDate: input.purchaseDate } : {}),
      ...(purchasePriceCents !== undefined ? { purchasePriceCents } : {}),
      ...(input.currentOdometerKm !== undefined
        ? { currentOdometerKm: input.currentOdometerKm }
        : {}),
      ...(input.notes !== undefined ? { notes: input.notes } : {}),
    });

    if (!updated) {
      throw new DomainError('NOT_FOUND', 'Veículo não encontrado na sua garagem.', 404);
    }

    const [services, refuels, expenses, catalogMap] = await Promise.all([
      this.repository.listServices(ownerId, updated.id),
      this.repository.listRefuels(ownerId, updated.id),
      this.repository.listExpenses(ownerId, updated.id),
      updated.versionId
        ? this.repository.getCatalogSummariesByVersionIds([updated.versionId])
        : Promise.resolve(new Map<string, CatalogVehicleSummary>()),
    ]);

    const catalogVehicle = updated.versionId ? (catalogMap.get(updated.versionId) ?? null) : null;
    const fallbackFipe =
      !catalogVehicle?.latestFipePriceBrl && updated.fipeCode
        ? await this.repository.getLatestFipeSnapshotByCode(updated.fipeCode, updated.modelYear)
        : null;

    const vehicle = this.buildVehicleSummary(
      updated,
      catalogVehicle,
      fallbackFipe,
      services,
      refuels,
      expenses,
    );

    return {
      data: { vehicle },
      meta: {
        requestId,
        generatedAt: this.now().toISOString(),
      },
    };
  }

  async deleteGarageVehicle(
    ownerId: string,
    rawVehicleId: string,
    requestId: string,
  ): Promise<{
    data: { id: string; deleted: true };
    meta: { requestId: string; generatedAt: string };
  }> {
    this.assertDatabaseConfigured();
    const vehicleId = parseUuidOrThrow(rawVehicleId, 'id');

    const deleted = await this.repository.deleteVehicle(ownerId, vehicleId);
    if (!deleted) {
      throw new DomainError('NOT_FOUND', 'Veículo não encontrado na sua garagem.', 404);
    }

    return {
      data: { id: vehicleId, deleted: true },
      meta: {
        requestId,
        generatedAt: this.now().toISOString(),
      },
    };
  }

  // ==========================================================================
  // Services
  // ==========================================================================

  async listServices(
    ownerId: string,
    rawVehicleId: string,
    requestId: string,
  ): Promise<{
    data: { items: GarageServiceItem[]; total: number };
    meta: { requestId: string; generatedAt: string };
  }> {
    this.assertDatabaseConfigured();
    const vehicle = await this.requireOwnedVehicle(ownerId, rawVehicleId);
    const rows = await this.repository.listServices(ownerId, vehicle.id);
    const items = rows.map(toGarageServiceItem);

    return {
      data: { items, total: items.length },
      meta: {
        requestId,
        generatedAt: this.now().toISOString(),
      },
    };
  }

  async addService(
    ownerId: string,
    rawVehicleId: string,
    rawBody: unknown,
    requestId: string,
  ): Promise<{
    data: { item: GarageServiceItem };
    meta: { requestId: string; generatedAt: string };
  }> {
    this.assertDatabaseConfigured();
    const vehicle = await this.requireOwnedVehicle(ownerId, rawVehicleId);

    const parsed = CreateGarageServiceSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new DomainError(
        'VALIDATION_ERROR',
        'Dados de manutenção inválidos.',
        400,
        zodIssuesToFieldErrors(parsed.error.issues, 'body'),
      );
    }

    const existingServices = await this.repository.listServices(ownerId, vehicle.id);
    if (existingServices.length >= GARAGE_ACCOUNT_QUOTAS.maxEntriesPerVehicleCollection) {
      throw new DomainError(
        'CONFLICT',
        `Limite de ${GARAGE_ACCOUNT_QUOTAS.maxEntriesPerVehicleCollection} registros de manutenção por veículo atingido.`,
        409,
      );
    }

    const input = parsed.data;
    const costCents = parseBrlDecimalToCents(input.costBrl);
    const created = await this.repository.createService(ownerId, vehicle.id, {
      serviceDate: input.serviceDate,
      odometerKm: input.odometerKm ?? null,
      category: input.category,
      description: input.description,
      costCents,
      nextServiceDate: input.nextServiceDate ?? null,
      nextServiceKm: input.nextServiceKm ?? null,
    });

    if (created.odometerKm !== null) {
      await this.syncVehicleOdometerIfHigher(
        ownerId,
        vehicle,
        created.serviceDate,
        created.odometerKm,
        'service',
        true,
      );
    }

    return {
      data: { item: toGarageServiceItem(created) },
      meta: {
        requestId,
        generatedAt: this.now().toISOString(),
      },
    };
  }

  async deleteService(
    ownerId: string,
    rawVehicleId: string,
    rawEntryId: string,
    requestId: string,
  ): Promise<{
    data: { id: string; deleted: true };
    meta: { requestId: string; generatedAt: string };
  }> {
    this.assertDatabaseConfigured();
    const vehicle = await this.requireOwnedVehicle(ownerId, rawVehicleId);
    const entryId = parseUuidOrThrow(rawEntryId, 'entryId');

    const deleted = await this.repository.deleteService(ownerId, vehicle.id, entryId);
    if (!deleted) {
      throw new DomainError('NOT_FOUND', 'Registro de manutenção não encontrado.', 404);
    }

    return {
      data: { id: entryId, deleted: true },
      meta: {
        requestId,
        generatedAt: this.now().toISOString(),
      },
    };
  }

  // ==========================================================================
  // Refuels
  // ==========================================================================

  async listRefuels(
    ownerId: string,
    rawVehicleId: string,
    requestId: string,
  ): Promise<{
    data: { items: GarageRefuelItem[]; total: number };
    meta: { requestId: string; generatedAt: string };
  }> {
    this.assertDatabaseConfigured();
    const vehicle = await this.requireOwnedVehicle(ownerId, rawVehicleId);
    const rows = await this.repository.listRefuels(ownerId, vehicle.id);
    const items = rows.map(toGarageRefuelItem);

    return {
      data: { items, total: items.length },
      meta: {
        requestId,
        generatedAt: this.now().toISOString(),
      },
    };
  }

  async addRefuel(
    ownerId: string,
    rawVehicleId: string,
    rawBody: unknown,
    requestId: string,
  ): Promise<{
    data: { item: GarageRefuelItem };
    meta: { requestId: string; generatedAt: string };
  }> {
    this.assertDatabaseConfigured();
    const vehicle = await this.requireOwnedVehicle(ownerId, rawVehicleId);

    const parsed = CreateGarageRefuelSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new DomainError(
        'VALIDATION_ERROR',
        'Dados de abastecimento inválidos.',
        400,
        zodIssuesToFieldErrors(parsed.error.issues, 'body'),
      );
    }

    const existingRefuels = await this.repository.listRefuels(ownerId, vehicle.id);
    if (existingRefuels.length >= GARAGE_ACCOUNT_QUOTAS.maxEntriesPerVehicleCollection) {
      throw new DomainError(
        'CONFLICT',
        `Limite de ${GARAGE_ACCOUNT_QUOTAS.maxEntriesPerVehicleCollection} registros de abastecimento por veículo atingido.`,
        409,
      );
    }

    const input = parsed.data;
    const normalizedQuantity = normalizeQuantityDecimal(input.quantity);
    const unitPriceCents = parseBrlDecimalToCents(input.unitPriceBrl);
    const totalCostCents = computeRefuelTotalCostCents(
      input.quantity,
      input.unitPriceBrl,
      input.totalCostBrl,
    );

    const created = await this.repository.createRefuel(ownerId, vehicle.id, {
      refuelDate: input.refuelDate,
      odometerKm: input.odometerKm,
      fuelType: input.fuelType,
      quantity: normalizedQuantity,
      quantityUnit: input.quantityUnit,
      unitPriceCents,
      totalCostCents,
      fullTank: input.fullTank,
    });

    await this.syncVehicleOdometerIfHigher(
      ownerId,
      vehicle,
      created.refuelDate,
      created.odometerKm,
      'refuel',
      true,
    );

    return {
      data: { item: toGarageRefuelItem(created) },
      meta: {
        requestId,
        generatedAt: this.now().toISOString(),
      },
    };
  }

  async deleteRefuel(
    ownerId: string,
    rawVehicleId: string,
    rawEntryId: string,
    requestId: string,
  ): Promise<{
    data: { id: string; deleted: true };
    meta: { requestId: string; generatedAt: string };
  }> {
    this.assertDatabaseConfigured();
    const vehicle = await this.requireOwnedVehicle(ownerId, rawVehicleId);
    const entryId = parseUuidOrThrow(rawEntryId, 'entryId');

    const deleted = await this.repository.deleteRefuel(ownerId, vehicle.id, entryId);
    if (!deleted) {
      throw new DomainError('NOT_FOUND', 'Registro de abastecimento não encontrado.', 404);
    }

    return {
      data: { id: entryId, deleted: true },
      meta: {
        requestId,
        generatedAt: this.now().toISOString(),
      },
    };
  }

  // ==========================================================================
  // Expenses
  // ==========================================================================

  async listExpenses(
    ownerId: string,
    rawVehicleId: string,
    requestId: string,
  ): Promise<{
    data: { items: GarageExpenseItem[]; total: number };
    meta: { requestId: string; generatedAt: string };
  }> {
    this.assertDatabaseConfigured();
    const vehicle = await this.requireOwnedVehicle(ownerId, rawVehicleId);
    const rows = await this.repository.listExpenses(ownerId, vehicle.id);
    const items = rows.map(toGarageExpenseItem);

    return {
      data: { items, total: items.length },
      meta: {
        requestId,
        generatedAt: this.now().toISOString(),
      },
    };
  }

  async addExpense(
    ownerId: string,
    rawVehicleId: string,
    rawBody: unknown,
    requestId: string,
  ): Promise<{
    data: { item: GarageExpenseItem };
    meta: { requestId: string; generatedAt: string };
  }> {
    this.assertDatabaseConfigured();
    const vehicle = await this.requireOwnedVehicle(ownerId, rawVehicleId);

    const parsed = CreateGarageExpenseSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new DomainError(
        'VALIDATION_ERROR',
        'Dados de despesa inválidos.',
        400,
        zodIssuesToFieldErrors(parsed.error.issues, 'body'),
      );
    }

    const existingExpenses = await this.repository.listExpenses(ownerId, vehicle.id);
    if (existingExpenses.length >= GARAGE_ACCOUNT_QUOTAS.maxEntriesPerVehicleCollection) {
      throw new DomainError(
        'CONFLICT',
        `Limite de ${GARAGE_ACCOUNT_QUOTAS.maxEntriesPerVehicleCollection} registros de despesa por veículo atingido.`,
        409,
      );
    }

    const input = parsed.data;
    const amountCents = parseBrlDecimalToCents(input.amountBrl);
    const created = await this.repository.createExpense(ownerId, vehicle.id, {
      expenseDate: input.expenseDate,
      category: input.category,
      description: input.description ?? null,
      amountCents,
    });

    return {
      data: { item: toGarageExpenseItem(created) },
      meta: {
        requestId,
        generatedAt: this.now().toISOString(),
      },
    };
  }

  async deleteExpense(
    ownerId: string,
    rawVehicleId: string,
    rawEntryId: string,
    requestId: string,
  ): Promise<{
    data: { id: string; deleted: true };
    meta: { requestId: string; generatedAt: string };
  }> {
    this.assertDatabaseConfigured();
    const vehicle = await this.requireOwnedVehicle(ownerId, rawVehicleId);
    const entryId = parseUuidOrThrow(rawEntryId, 'entryId');

    const deleted = await this.repository.deleteExpense(ownerId, vehicle.id, entryId);
    if (!deleted) {
      throw new DomainError('NOT_FOUND', 'Registro de despesa não encontrado.', 404);
    }

    return {
      data: { id: entryId, deleted: true },
      meta: {
        requestId,
        generatedAt: this.now().toISOString(),
      },
    };
  }

  // ==========================================================================
  // Odometer
  // ==========================================================================

  async listOdometer(
    ownerId: string,
    rawVehicleId: string,
    requestId: string,
  ): Promise<{
    data: { items: GarageOdometerItem[]; total: number };
    meta: { requestId: string; generatedAt: string };
  }> {
    this.assertDatabaseConfigured();
    const vehicle = await this.requireOwnedVehicle(ownerId, rawVehicleId);
    const rows = await this.repository.listOdometer(ownerId, vehicle.id);
    const items = rows.map(toGarageOdometerItem);

    return {
      data: { items, total: items.length },
      meta: {
        requestId,
        generatedAt: this.now().toISOString(),
      },
    };
  }

  async addOdometer(
    ownerId: string,
    rawVehicleId: string,
    rawBody: unknown,
    requestId: string,
  ): Promise<{
    data: { item: GarageOdometerItem };
    meta: { requestId: string; generatedAt: string };
  }> {
    this.assertDatabaseConfigured();
    const vehicle = await this.requireOwnedVehicle(ownerId, rawVehicleId);

    const parsed = CreateGarageOdometerSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new DomainError(
        'VALIDATION_ERROR',
        'Dados de leitura de hodômetro inválidos.',
        400,
        zodIssuesToFieldErrors(parsed.error.issues, 'body'),
      );
    }

    const existingOdometer = await this.repository.listOdometer(ownerId, vehicle.id);
    if (existingOdometer.length >= GARAGE_ACCOUNT_QUOTAS.maxEntriesPerVehicleCollection) {
      throw new DomainError(
        'CONFLICT',
        `Limite de ${GARAGE_ACCOUNT_QUOTAS.maxEntriesPerVehicleCollection} leituras de odômetro por veículo atingido.`,
        409,
      );
    }

    const input = parsed.data;
    const created = await this.repository.createOdometer(ownerId, vehicle.id, {
      recordedDate: input.recordedDate,
      odometerKm: input.odometerKm,
      source: input.source,
    });

    await this.syncVehicleOdometerIfHigher(
      ownerId,
      vehicle,
      created.recordedDate,
      created.odometerKm,
      created.source,
      false,
    );

    return {
      data: { item: toGarageOdometerItem(created) },
      meta: {
        requestId,
        generatedAt: this.now().toISOString(),
      },
    };
  }

  // ==========================================================================
  // Saved Comparisons
  // ==========================================================================

  private async loadSavedComparisonItems(ownerId: string): Promise<SavedComparisonItem[]> {
    const records = await this.repository.listSavedComparisons(ownerId);
    if (records.length === 0) return [];

    const allVersionIds = records.flatMap((record) => record.versionIds);
    const catalogMap = await this.repository.getCatalogSummariesByVersionIds(allVersionIds);

    return records.map((record) => buildSavedComparisonItem(record, catalogMap));
  }

  async listSavedComparisons(
    ownerId: string,
    requestId: string,
  ): Promise<SavedComparisonsListResponse> {
    this.assertDatabaseConfigured();
    const items = await this.loadSavedComparisonItems(ownerId);

    return {
      data: {
        items,
        total: items.length,
      },
      meta: {
        requestId,
        generatedAt: this.now().toISOString(),
      },
    };
  }

  async createSavedComparison(
    ownerId: string,
    rawBody: unknown,
    requestId: string,
  ): Promise<{
    data: { item: SavedComparisonItem };
    meta: { requestId: string; generatedAt: string };
  }> {
    this.assertDatabaseConfigured();

    const parsed = CreateSavedComparisonSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new DomainError(
        'VALIDATION_ERROR',
        'Dados da comparação salva inválidos.',
        400,
        zodIssuesToFieldErrors(parsed.error.issues, 'body'),
      );
    }

    const uniqueVersionIds = deduplicateVersionIds(parsed.data.versionIds);
    if (uniqueVersionIds.length < 2) {
      throw new DomainError(
        'VALIDATION_ERROR',
        'Informe ao menos 2 versões distintas para salvar a comparação.',
        400,
        [{ field: 'versionIds', message: 'Informe ao menos 2 versões distintas para salvar a comparação.' }],
      );
    }

    const existenceChecks = await Promise.all(
      uniqueVersionIds.map(async (versionId) => ({
        versionId,
        exists: await this.repository.versionExists(versionId),
      })),
    );
    const missing = existenceChecks.find((check) => !check.exists);
    if (missing) {
      throw new DomainError(
        'NOT_FOUND',
        'Uma ou mais versões de veículos informadas não foram encontradas no catálogo.',
        404,
      );
    }

    const existingComparisons = await this.repository.listSavedComparisons(ownerId);
    if (existingComparisons.length >= GARAGE_ACCOUNT_QUOTAS.maxSavedComparisonsPerUser) {
      throw new DomainError(
        'CONFLICT',
        `Limite de ${GARAGE_ACCOUNT_QUOTAS.maxSavedComparisonsPerUser} comparações salvas por conta atingido.`,
        409,
      );
    }

    const created = await this.repository.createSavedComparison(ownerId, {
      title: parsed.data.title ?? null,
      versionIds: uniqueVersionIds,
      onlyDifferences: parsed.data.onlyDifferences ?? false,
    });

    const catalogMap = await this.repository.getCatalogSummariesByVersionIds(created.versionIds);
    const item = buildSavedComparisonItem(created, catalogMap);

    return {
      data: { item },
      meta: {
        requestId,
        generatedAt: this.now().toISOString(),
      },
    };
  }

  async deleteSavedComparison(
    ownerId: string,
    rawComparisonId: string,
    requestId: string,
  ): Promise<{
    data: { id: string; deleted: true };
    meta: { requestId: string; generatedAt: string };
  }> {
    this.assertDatabaseConfigured();
    const comparisonId = parseUuidOrThrow(rawComparisonId, 'id');

    const deleted = await this.repository.deleteSavedComparison(ownerId, comparisonId);
    if (!deleted) {
      throw new DomainError('NOT_FOUND', 'Comparação salva não encontrada.', 404);
    }

    return {
      data: { id: comparisonId, deleted: true },
      meta: {
        requestId,
        generatedAt: this.now().toISOString(),
      },
    };
  }

  // ==========================================================================
  // Saved Simulations
  // ==========================================================================

  private async loadSavedSimulationItems(
    ownerId: string,
    simulationType?: SavedSimulationType,
  ): Promise<SavedSimulationItem[]> {
    const records = await this.repository.listSavedSimulations(ownerId, simulationType);
    if (records.length === 0) return [];

    const versionIds = records
      .map((record) => record.versionId)
      .filter((id): id is string => typeof id === 'string');
    const catalogMap = await this.repository.getCatalogSummariesByVersionIds(versionIds);

    return records.map((record) => buildSavedSimulationItem(record, catalogMap));
  }

  async listSavedSimulations(
    ownerId: string,
    requestId: string,
    rawSimulationType?: string,
  ): Promise<SavedSimulationsListResponse> {
    this.assertDatabaseConfigured();

    let simulationType: SavedSimulationType | undefined;
    if (rawSimulationType !== undefined && rawSimulationType.trim().length > 0) {
      const trimmed = rawSimulationType.trim();
      if (!(ALLOWED_SAVED_SIMULATION_TYPES as readonly string[]).includes(trimmed)) {
        throw new DomainError(
          'VALIDATION_ERROR',
          'Tipo de simulação inválido para filtro.',
          400,
          [{ field: 'type', message: 'Informe um tipo de simulação válido.' }],
        );
      }
      simulationType = trimmed as SavedSimulationType;
    }

    const items = await this.loadSavedSimulationItems(ownerId, simulationType);

    return {
      data: {
        items,
        total: items.length,
      },
      meta: {
        requestId,
        generatedAt: this.now().toISOString(),
      },
    };
  }

  async createSavedSimulation(
    ownerId: string,
    rawBody: unknown,
    requestId: string,
  ): Promise<{
    data: { item: SavedSimulationItem };
    meta: { requestId: string; generatedAt: string };
  }> {
    this.assertDatabaseConfigured();

    const parsed = CreateSavedSimulationSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new DomainError(
        'VALIDATION_ERROR',
        'Dados da simulação salva inválidos.',
        400,
        zodIssuesToFieldErrors(parsed.error.issues, 'body'),
      );
    }

    const input = parsed.data;
    const assumptionsLen = getSerializedSnapshotLength(input.assumptionsSnapshot);
    if (assumptionsLen === null || assumptionsLen > MAX_SIMULATION_SNAPSHOT_JSON_CHARS) {
      throw new DomainError(
        'VALIDATION_ERROR',
        `Snapshot de premissas excede o limite máximo de ${MAX_SIMULATION_SNAPSHOT_JSON_CHARS} caracteres.`,
        400,
        [
          {
            field: 'assumptionsSnapshot',
            message: `Tamanho máximo permitido é ${MAX_SIMULATION_SNAPSHOT_JSON_CHARS} caracteres.`,
          },
        ],
      );
    }

    const summaryLen = getSerializedSnapshotLength(input.resultSummarySnapshot);
    if (summaryLen === null || summaryLen > MAX_SIMULATION_SNAPSHOT_JSON_CHARS) {
      throw new DomainError(
        'VALIDATION_ERROR',
        `Snapshot de resumo excede o limite máximo de ${MAX_SIMULATION_SNAPSHOT_JSON_CHARS} caracteres.`,
        400,
        [
          {
            field: 'resultSummarySnapshot',
            message: `Tamanho máximo permitido é ${MAX_SIMULATION_SNAPSHOT_JSON_CHARS} caracteres.`,
          },
        ],
      );
    }

    const normalizedVersionId = input.versionId ? input.versionId.trim().toLowerCase() : null;
    if (normalizedVersionId) {
      const exists = await this.repository.versionExists(normalizedVersionId);
      if (!exists) {
        throw new DomainError(
          'NOT_FOUND',
          'Versão de veículo informada não encontrada no catálogo.',
          404,
        );
      }
    }

    const existingSimulations = await this.repository.listSavedSimulations(ownerId);
    if (existingSimulations.length >= GARAGE_ACCOUNT_QUOTAS.maxSavedSimulationsPerUser) {
      throw new DomainError(
        'CONFLICT',
        `Limite de ${GARAGE_ACCOUNT_QUOTAS.maxSavedSimulationsPerUser} simulações salvas por conta atingido.`,
        409,
      );
    }

    const created = await this.repository.createSavedSimulation(ownerId, {
      simulationType: input.simulationType,
      formulaVersion: input.formulaVersion,
      title: input.title ?? null,
      versionId: normalizedVersionId,
      assumptionsSnapshot: input.assumptionsSnapshot,
      resultSummarySnapshot: input.resultSummarySnapshot,
    });

    const catalogMap = created.versionId
      ? await this.repository.getCatalogSummariesByVersionIds([created.versionId])
      : new Map<string, CatalogVehicleSummary>();
    const item = buildSavedSimulationItem(created, catalogMap);

    return {
      data: { item },
      meta: {
        requestId,
        generatedAt: this.now().toISOString(),
      },
    };
  }

  async deleteSavedSimulation(
    ownerId: string,
    rawSimulationId: string,
    requestId: string,
  ): Promise<{
    data: { id: string; deleted: true };
    meta: { requestId: string; generatedAt: string };
  }> {
    this.assertDatabaseConfigured();
    const simulationId = parseUuidOrThrow(rawSimulationId, 'id');

    const deleted = await this.repository.deleteSavedSimulation(ownerId, simulationId);
    if (!deleted) {
      throw new DomainError('NOT_FOUND', 'Simulação salva não encontrada.', 404);
    }

    return {
      data: { id: simulationId, deleted: true },
      meta: {
        requestId,
        generatedAt: this.now().toISOString(),
      },
    };
  }

  // ==========================================================================
  // LGPD Full Account Data Export
  // ==========================================================================

  async exportAccountData(user: AuthUser, requestId: string): Promise<AccountDataExportResponse> {
    this.assertDatabaseConfigured();
    const exportedAt = this.now().toISOString();

    const [favorites, comparisons, savedSimulations, garage] = await Promise.all([
      this.loadFavoriteItems(user.id),
      this.loadSavedComparisonItems(user.id),
      this.loadSavedSimulationItems(user.id),
      this.loadEnrichedGarageBundle(user.id),
    ]);

    return {
      data: {
        exportedAt,
        privacyNotice: LGPD_EXPORT_PRIVACY_NOTICE,
        user,
        favorites,
        comparisons,
        savedSimulations,
        garage,
      },
      meta: {
        requestId,
        generatedAt: exportedAt,
      },
    };
  }
}

export function createGarageService(overrides?: Partial<GarageServiceDependencies>): GarageService {
  return new GarageService({
    repository: overrides?.repository ?? new DrizzleGarageRepository(),
    isDbConfigured: overrides?.isDbConfigured ?? isDatabaseConfigured,
    now: overrides?.now,
  });
}

let activeGarageService: GarageService = createGarageService();

export function getGarageService(): GarageService {
  return activeGarageService;
}

/**
 * Allows tests to inject an isolated in-memory GarageService without altering production defaults.
 */
export function setGarageServiceForTesting(service: GarageService | null): void {
  activeGarageService = service ?? createGarageService();
}
