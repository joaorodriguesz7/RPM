import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET as getGoogleOAuth } from '@/app/api/v1/auth/google/route';
import { GET as getGoogleCallback } from '@/app/api/v1/auth/google/callback/route';
import { POST as postLogin } from '@/app/api/v1/auth/login/route';
import { POST as postLogout } from '@/app/api/v1/auth/logout/route';
import { GET as getAuthMe } from '@/app/api/v1/auth/me/route';
import { POST as postRegister } from '@/app/api/v1/auth/register/route';
import { DELETE as deleteSavedComparison } from '@/app/api/v1/me/comparisons/[id]/route';
import {
  GET as getSavedComparisons,
  POST as postSavedComparison,
} from '@/app/api/v1/me/comparisons/route';
import { DELETE as deleteFavorite } from '@/app/api/v1/me/favorites/[versionId]/route';
import { GET as getFavorites, POST as postFavorite } from '@/app/api/v1/me/favorites/route';
import { DELETE as deleteSavedSimulation } from '@/app/api/v1/me/simulations/[id]/route';
import {
  GET as getSavedSimulations,
  POST as postSavedSimulation,
} from '@/app/api/v1/me/simulations/route';
import { DELETE as deleteExpense } from '@/app/api/v1/me/garage/[id]/expenses/[entryId]/route';
import { GET as getExpenses, POST as postExpense } from '@/app/api/v1/me/garage/[id]/expenses/route';
import { GET as getOdometer, POST as postOdometer } from '@/app/api/v1/me/garage/[id]/odometer/route';
import { DELETE as deleteRefuel } from '@/app/api/v1/me/garage/[id]/refuels/[entryId]/route';
import { GET as getRefuels, POST as postRefuel } from '@/app/api/v1/me/garage/[id]/refuels/route';
import { DELETE as deleteService } from '@/app/api/v1/me/garage/[id]/services/[entryId]/route';
import { GET as getServices, POST as postService } from '@/app/api/v1/me/garage/[id]/services/route';
import {
  DELETE as deleteGarageVehicle,
  GET as getGarageVehicle,
  PATCH as patchGarageVehicle,
} from '@/app/api/v1/me/garage/[id]/route';
import { GET as getGarageList, POST as postGarageVehicle } from '@/app/api/v1/me/garage/route';
import { GET as getExportAccount } from '@/app/api/v1/me/export/route';
import { DELETE as deleteAccount } from '@/app/api/v1/me/route';
import {
  GARAGE_ACCOUNT_QUOTAS,
  MAX_SIMULATION_SNAPSHOT_JSON_CHARS,
  createGarageService,
  setGarageServiceForTesting,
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
} from '@/modules/garage';
import {
  OAUTH_STATE_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  SlidingWindowRateLimiter,
  createAuthService,
  hashOpaqueToken,
  resetAuthRateLimiterForTesting,
  setAuthServiceForTesting,
  type CredentialsAccountRecord,
  type IdentityRepository,
  type IdentityUserRecord,
  type SessionWithUserRecord,
  type VerificationTokenRecord,
} from '@/modules/identity';
import type {
  AccountDataExportResponse,
  AuthSessionResponse,
  CatalogVehicleSummary,
  FavoriteMutationResponse,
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
import { DomainError, type ApiErrorEnvelope } from '@/shared/errors';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VERSION_UNO_ID = '11111111-1111-4111-8111-111111111111';
const VERSION_COROLLA_ID = '22222222-2222-4222-8222-222222222222';
const VERSION_PEUGEOT_208_ID = '33333333-3333-4333-8333-333333333333';
const MISSING_VERSION_ID = '99999999-9999-4999-8999-999999999999';

const CATALOG_FIXTURES: Record<string, CatalogVehicleSummary> = {
  [VERSION_UNO_ID]: {
    id: VERSION_UNO_ID,
    canonicalKey: 'fiat::uno::mille-smart-1-0::2001::gasoline',
    manufacturer: 'Fiat',
    manufacturerSlug: 'fiat',
    model: 'Uno',
    versionName: 'Mille Smart 1.0',
    modelYear: 2001,
    isZeroKm: false,
    bodyType: 'Hatch',
    fuelType: 'gasoline',
    fipeCode: '001161-4',
    latestFipePriceBrl: '12450.00',
    latestFipeReferenceMonth: '2026-12',
    fipeStatus: 'verified',
    pbevUrbanKmL: null,
    pbevHighwayKmL: null,
    pbevEnergyMjKm: null,
    pbevFuelLabel: null,
    coverageTier: 'fipe_only',
    verifiedSpecsCount: 0,
    photoUrl: null,
    photoAttribution: null,
  },
  [VERSION_COROLLA_ID]: {
    id: VERSION_COROLLA_ID,
    canonicalKey: 'toyota::corolla::xei-2-0-flex::2025::flex',
    manufacturer: 'Toyota',
    manufacturerSlug: 'toyota',
    model: 'Corolla',
    versionName: 'XEi 2.0 Flex Aut.',
    modelYear: 2025,
    isZeroKm: false,
    bodyType: 'Sedan',
    fuelType: 'flex',
    fipeCode: '002111-3',
    latestFipePriceBrl: '152000.00',
    latestFipeReferenceMonth: '2026-12',
    fipeStatus: 'verified',
    pbevUrbanKmL: '12.3',
    pbevHighwayKmL: '14.9',
    pbevEnergyMjKm: '1.60',
    pbevFuelLabel: 'gasoline',
    coverageTier: 'curated_complete',
    verifiedSpecsCount: 8,
    photoUrl: null,
    photoAttribution: null,
  },
  [VERSION_PEUGEOT_208_ID]: {
    id: VERSION_PEUGEOT_208_ID,
    canonicalKey: 'peugeot::208::gt-turbo-200::2025::flex',
    manufacturer: 'Peugeot',
    manufacturerSlug: 'peugeot',
    model: '208',
    versionName: 'GT Turbo 200 CVT',
    modelYear: 2025,
    isZeroKm: false,
    bodyType: 'Hatch',
    fuelType: 'flex',
    fipeCode: '024276-4',
    latestFipePriceBrl: '119990.00',
    latestFipeReferenceMonth: '2026-12',
    fipeStatus: 'verified',
    pbevUrbanKmL: '12.5',
    pbevHighwayKmL: '14.1',
    pbevEnergyMjKm: '1.68',
    pbevFuelLabel: 'gasoline',
    coverageTier: 'fipe_pbev',
    verifiedSpecsCount: 3,
    photoUrl: null,
    photoAttribution: null,
  },
};

class InMemoryIdentityAndGarageStore implements IdentityRepository, GarageRepository {
  readonly users = new Map<string, IdentityUserRecord>();
  readonly credentialsByEmail = new Map<string, CredentialsAccountRecord>();
  readonly googleSubToUserId = new Map<string, string>();
  readonly sessions = new Map<string, { sessionTokenHash: string; userId: string; expires: Date }>();
  readonly verificationTokens = new Map<string, VerificationTokenRecord>();

  readonly favorites = new Map<string, FavoriteRecord>();
  readonly vehicles = new Map<string, GarageVehicleRecord>();
  readonly services = new Map<string, GarageServiceRecord>();
  readonly refuels = new Map<string, GarageRefuelRecord>();
  readonly expenses = new Map<string, GarageExpenseRecord>();
  readonly odometer = new Map<string, GarageOdometerRecord>();
  readonly comparisons = new Map<string, SavedComparisonRecord>();
  readonly savedSimulations = new Map<string, SavedSimulationRecord>();

  private clock: () => Date;

  constructor(clock: () => Date = () => new Date()) {
    this.clock = clock;
  }

  // IdentityRepository
  async findUserById(userId: string): Promise<IdentityUserRecord | null> {
    return this.users.get(userId) ?? null;
  }

  async findUserByEmail(normalizedEmail: string): Promise<IdentityUserRecord | null> {
    for (const user of this.users.values()) {
      if (user.email === normalizedEmail) return user;
    }
    return null;
  }

  async findCredentialsAccount(normalizedEmail: string): Promise<CredentialsAccountRecord | null> {
    return this.credentialsByEmail.get(normalizedEmail) ?? null;
  }

  async createUserWithCredentials(input: {
    email: string;
    name: string | null;
    passwordHash: string;
  }): Promise<IdentityUserRecord> {
    const now = this.clock();
    const record: IdentityUserRecord = {
      id: randomUUID(),
      name: input.name,
      email: input.email,
      emailVerified: null,
      image: null,
      role: 'user',
      createdAt: now,
      updatedAt: now,
    };
    this.users.set(record.id, record);
    this.credentialsByEmail.set(input.email, {
      userId: record.id,
      normalizedEmail: input.email,
      passwordHash: input.passwordHash,
    });
    return record;
  }

  async upsertGoogleUser(input: {
    googleSub: string;
    email: string;
    name: string | null;
    image: string | null;
    emailVerifiedAt: Date;
  }): Promise<IdentityUserRecord> {
    const existingSubUserId = this.googleSubToUserId.get(input.googleSub);
    if (existingSubUserId) {
      const user = this.users.get(existingSubUserId);
      if (user) return user;
    }

    const byEmail = await this.findUserByEmail(input.email);
    if (byEmail) {
      throw new DomainError(
        'CONFLICT',
        'Já existe uma conta cadastrada com este e-mail. Entre com e-mail e senha.',
        409,
      );
    }

    const now = this.clock();
    const created: IdentityUserRecord = {
      id: randomUUID(),
      name: input.name,
      email: input.email,
      emailVerified: input.emailVerifiedAt,
      image: input.image,
      role: 'user',
      createdAt: now,
      updatedAt: now,
    };
    this.users.set(created.id, created);
    this.googleSubToUserId.set(input.googleSub, created.id);
    return created;
  }

  async createSession(input: {
    sessionTokenHash: string;
    userId: string;
    expires: Date;
  }): Promise<void> {
    this.sessions.set(input.sessionTokenHash, { ...input });
  }

  async findSessionWithUser(sessionTokenHash: string): Promise<SessionWithUserRecord | null> {
    const session = this.sessions.get(sessionTokenHash);
    if (!session) return null;
    const user = this.users.get(session.userId);
    if (!user) return null;
    return { ...session, user };
  }

  async deleteSession(sessionTokenHash: string): Promise<void> {
    this.sessions.delete(sessionTokenHash);
  }

  async saveVerificationToken(input: VerificationTokenRecord): Promise<void> {
    this.verificationTokens.set(input.identifier, { ...input });
  }

  async consumeVerificationTokenByIdentifier(
    identifier: string,
  ): Promise<VerificationTokenRecord | null> {
    const found = this.verificationTokens.get(identifier) ?? null;
    if (found) {
      this.verificationTokens.delete(identifier);
    }
    return found;
  }

  async deleteUserById(userId: string): Promise<boolean> {
    const user = this.users.get(userId);
    if (!user) return false;
    this.users.delete(userId);
    this.credentialsByEmail.delete(user.email);
    for (const [sub, uid] of this.googleSubToUserId.entries()) {
      if (uid === userId) this.googleSubToUserId.delete(sub);
    }
    for (const [hash, s] of this.sessions.entries()) {
      if (s.userId === userId) this.sessions.delete(hash);
    }
    // Simulate Postgres ON DELETE CASCADE across all user-owned tables
    for (const [id, fav] of this.favorites.entries()) {
      if (fav.ownerId === userId) this.favorites.delete(id);
    }
    for (const [id, veh] of this.vehicles.entries()) {
      if (veh.ownerId === userId) this.vehicles.delete(id);
    }
    for (const [id, s] of this.services.entries()) {
      if (s.ownerId === userId) this.services.delete(id);
    }
    for (const [id, r] of this.refuels.entries()) {
      if (r.ownerId === userId) this.refuels.delete(id);
    }
    for (const [id, e] of this.expenses.entries()) {
      if (e.ownerId === userId) this.expenses.delete(id);
    }
    for (const [id, o] of this.odometer.entries()) {
      if (o.ownerId === userId) this.odometer.delete(id);
    }
    for (const [id, c] of this.comparisons.entries()) {
      if (c.ownerId === userId) this.comparisons.delete(id);
    }
    for (const [id, sim] of this.savedSimulations.entries()) {
      if (sim.ownerId === userId) this.savedSimulations.delete(id);
    }
    return true;
  }

  // GarageRepository
  async versionExists(versionId: string): Promise<boolean> {
    return Boolean(CATALOG_FIXTURES[versionId]);
  }

  async fipeCodeExists(fipeCode: string): Promise<boolean> {
    return fipeCode === '001161-4' || fipeCode === '002111-3';
  }

  async getCatalogSummariesByVersionIds(
    versionIds: readonly string[],
  ): Promise<Map<string, CatalogVehicleSummary>> {
    const map = new Map<string, CatalogVehicleSummary>();
    for (const id of versionIds) {
      const found = CATALOG_FIXTURES[id];
      if (found) map.set(id, found);
    }
    return map;
  }

  async getLatestFipeSnapshotByCode(fipeCode: string): Promise<FipeSnapshotPrice | null> {
    if (fipeCode === '001161-4') {
      return { priceBrl: '12450.00', referenceMonth: '2026-12' };
    }
    return null;
  }

  async listFavorites(ownerId: string): Promise<FavoriteRecord[]> {
    return [...this.favorites.values()]
      .filter((f) => f.ownerId === ownerId)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  }

  async addFavorite(ownerId: string, versionId: string): Promise<FavoriteRecord> {
    for (const existing of this.favorites.values()) {
      if (existing.ownerId === ownerId && existing.versionId === versionId) {
        return existing;
      }
    }
    const record: FavoriteRecord = {
      id: randomUUID(),
      ownerId,
      versionId,
      createdAt: this.clock(),
    };
    this.favorites.set(record.id, record);
    return record;
  }

  async removeFavorite(ownerId: string, versionId: string): Promise<boolean> {
    for (const [id, fav] of this.favorites.entries()) {
      if (fav.ownerId === ownerId && fav.versionId === versionId) {
        this.favorites.delete(id);
        return true;
      }
    }
    return false;
  }

  async listVehicles(ownerId: string): Promise<GarageVehicleRecord[]> {
    return [...this.vehicles.values()]
      .filter((v) => v.ownerId === ownerId)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  }

  async findVehicleById(ownerId: string, vehicleId: string): Promise<GarageVehicleRecord | null> {
    const found = this.vehicles.get(vehicleId);
    if (!found || found.ownerId !== ownerId) return null;
    return found;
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
    const now = this.clock();
    const record: GarageVehicleRecord = {
      id: randomUUID(),
      ownerId,
      ...input,
      createdAt: now,
      updatedAt: now,
    };
    this.vehicles.set(record.id, record);
    return record;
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
    const existing = this.vehicles.get(vehicleId);
    if (!existing || existing.ownerId !== ownerId) return null;
    const updated: GarageVehicleRecord = {
      ...existing,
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
      updatedAt: this.clock(),
    };
    this.vehicles.set(vehicleId, updated);
    return updated;
  }

  async deleteVehicle(ownerId: string, vehicleId: string): Promise<boolean> {
    const existing = this.vehicles.get(vehicleId);
    if (!existing || existing.ownerId !== ownerId) return false;
    this.vehicles.delete(vehicleId);
    for (const [id, s] of this.services.entries()) {
      if (s.garageVehicleId === vehicleId) this.services.delete(id);
    }
    for (const [id, r] of this.refuels.entries()) {
      if (r.garageVehicleId === vehicleId) this.refuels.delete(id);
    }
    for (const [id, e] of this.expenses.entries()) {
      if (e.garageVehicleId === vehicleId) this.expenses.delete(id);
    }
    for (const [id, o] of this.odometer.entries()) {
      if (o.garageVehicleId === vehicleId) this.odometer.delete(id);
    }
    return true;
  }

  async listServices(ownerId: string, vehicleId?: string): Promise<GarageServiceRecord[]> {
    return [...this.services.values()]
      .filter((s) => s.ownerId === ownerId && (!vehicleId || s.garageVehicleId === vehicleId))
      .sort((a, b) => b.serviceDate.localeCompare(a.serviceDate));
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
    const record: GarageServiceRecord = {
      id: randomUUID(),
      ownerId,
      garageVehicleId: vehicleId,
      ...input,
      createdAt: this.clock(),
    };
    this.services.set(record.id, record);
    return record;
  }

  async deleteService(ownerId: string, vehicleId: string, entryId: string): Promise<boolean> {
    const existing = this.services.get(entryId);
    if (!existing || existing.ownerId !== ownerId || existing.garageVehicleId !== vehicleId) {
      return false;
    }
    this.services.delete(entryId);
    return true;
  }

  async listRefuels(ownerId: string, vehicleId?: string): Promise<GarageRefuelRecord[]> {
    return [...this.refuels.values()]
      .filter((r) => r.ownerId === ownerId && (!vehicleId || r.garageVehicleId === vehicleId))
      .sort((a, b) => b.refuelDate.localeCompare(a.refuelDate));
  }

  async createRefuel(
    ownerId: string,
    vehicleId: string,
    input: {
      refuelDate: string;
      odometerKm: number;
      fuelType: string;
      quantity: string;
      quantityUnit: 'L' | 'kWh';
      unitPriceCents: bigint;
      totalCostCents: bigint;
      fullTank: boolean;
    },
  ): Promise<GarageRefuelRecord> {
    const record: GarageRefuelRecord = {
      id: randomUUID(),
      ownerId,
      garageVehicleId: vehicleId,
      ...input,
      createdAt: this.clock(),
    };
    this.refuels.set(record.id, record);
    return record;
  }

  async deleteRefuel(ownerId: string, vehicleId: string, entryId: string): Promise<boolean> {
    const existing = this.refuels.get(entryId);
    if (!existing || existing.ownerId !== ownerId || existing.garageVehicleId !== vehicleId) {
      return false;
    }
    this.refuels.delete(entryId);
    return true;
  }

  async listExpenses(ownerId: string, vehicleId?: string): Promise<GarageExpenseRecord[]> {
    return [...this.expenses.values()]
      .filter((e) => e.ownerId === ownerId && (!vehicleId || e.garageVehicleId === vehicleId))
      .sort((a, b) => b.expenseDate.localeCompare(a.expenseDate));
  }

  async createExpense(
    ownerId: string,
    vehicleId: string,
    input: {
      expenseDate: string;
      category: GarageExpenseRecord['category'];
      description: string | null;
      amountCents: bigint;
    },
  ): Promise<GarageExpenseRecord> {
    const record: GarageExpenseRecord = {
      id: randomUUID(),
      ownerId,
      garageVehicleId: vehicleId,
      ...input,
      createdAt: this.clock(),
    };
    this.expenses.set(record.id, record);
    return record;
  }

  async deleteExpense(ownerId: string, vehicleId: string, entryId: string): Promise<boolean> {
    const existing = this.expenses.get(entryId);
    if (!existing || existing.ownerId !== ownerId || existing.garageVehicleId !== vehicleId) {
      return false;
    }
    this.expenses.delete(entryId);
    return true;
  }

  async listOdometer(ownerId: string, vehicleId?: string): Promise<GarageOdometerRecord[]> {
    return [...this.odometer.values()]
      .filter((o) => o.ownerId === ownerId && (!vehicleId || o.garageVehicleId === vehicleId))
      .sort((a, b) => b.recordedDate.localeCompare(a.recordedDate));
  }

  async createOdometer(
    ownerId: string,
    vehicleId: string,
    input: {
      recordedDate: string;
      odometerKm: number;
      source: GarageOdometerRecord['source'];
    },
  ): Promise<GarageOdometerRecord> {
    const record: GarageOdometerRecord = {
      id: randomUUID(),
      ownerId,
      garageVehicleId: vehicleId,
      ...input,
      createdAt: this.clock(),
    };
    this.odometer.set(record.id, record);
    return record;
  }

  async listSavedComparisons(ownerId: string): Promise<SavedComparisonRecord[]> {
    return [...this.comparisons.values()]
      .filter((c) => c.ownerId === ownerId)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  }

  async createSavedComparison(
    ownerId: string,
    input: {
      title: string | null;
      versionIds: string[];
      onlyDifferences: boolean;
    },
  ): Promise<SavedComparisonRecord> {
    const now = this.clock();
    const record: SavedComparisonRecord = {
      id: randomUUID(),
      ownerId,
      title: input.title,
      versionIds: [...input.versionIds],
      onlyDifferences: input.onlyDifferences,
      createdAt: now,
      updatedAt: now,
    };
    this.comparisons.set(record.id, record);
    return record;
  }

  async deleteSavedComparison(ownerId: string, comparisonId: string): Promise<boolean> {
    const existing = this.comparisons.get(comparisonId);
    if (!existing || existing.ownerId !== ownerId) return false;
    this.comparisons.delete(comparisonId);
    return true;
  }

  async listSavedSimulations(
    ownerId: string,
    simulationType?: SavedSimulationType,
  ): Promise<SavedSimulationRecord[]> {
    return [...this.savedSimulations.values()]
      .filter(
        (s) => s.ownerId === ownerId && (!simulationType || s.simulationType === simulationType),
      )
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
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
    const now = this.clock();
    const record: SavedSimulationRecord = {
      id: randomUUID(),
      ownerId,
      simulationType: input.simulationType,
      formulaVersion: input.formulaVersion,
      title: input.title,
      versionId: input.versionId,
      assumptionsSnapshot: input.assumptionsSnapshot,
      resultSummarySnapshot: input.resultSummarySnapshot,
      createdAt: now,
      updatedAt: now,
    };
    this.savedSimulations.set(record.id, record);
    return record;
  }

  async deleteSavedSimulation(ownerId: string, simulationId: string): Promise<boolean> {
    const existing = this.savedSimulations.get(simulationId);
    if (!existing || existing.ownerId !== ownerId) return false;
    this.savedSimulations.delete(simulationId);
    return true;
  }
}

function extractCookiePair(response: Response, cookieName = SESSION_COOKIE_NAME): string {
  const allCookies = response.headers.getSetCookie();
  const match = allCookies.find((c) => c.startsWith(`${cookieName}=`));
  if (!match) {
    throw new Error(`Expected Set-Cookie for ${cookieName}, got: ${JSON.stringify(allCookies)}`);
  }
  return match.split(';')[0]!;
}

function makeJsonRequest(
  path: string,
  method: 'POST' | 'PATCH' | 'DELETE',
  body: unknown,
  options?: { cookie?: string; headers?: Record<string, string> },
): Request {
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    origin: 'http://localhost:3000',
    ...(options?.cookie ? { cookie: options.cookie } : {}),
    ...(options?.headers ?? {}),
  };
  return new Request(`http://localhost:3000${path}`, {
    method,
    headers,
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

function makeGetRequest(path: string, cookie?: string, extraHeaders?: Record<string, string>): Request {
  return new Request(`http://localhost:3000${path}`, {
    method: 'GET',
    headers: {
      ...(cookie ? { cookie } : {}),
      ...(extraHeaders ?? {}),
    },
  });
}

describe('Phase 5 Identity, Favorites, Personal Garage & LGPD API routes', () => {
  let store: InMemoryIdentityAndGarageStore;
  let currentNow: Date;

  beforeEach(() => {
    currentNow = new Date('2026-12-16T20:00:00.000Z');
    store = new InMemoryIdentityAndGarageStore(() => currentNow);
    resetAuthRateLimiterForTesting();

    setAuthServiceForTesting(
      createAuthService({
        repository: store,
        isDbConfigured: () => true,
        now: () => currentNow,
        getGoogleOAuthConfig: () => null,
      }),
    );

    setGarageServiceForTesting(
      createGarageService({
        repository: store,
        isDbConfigured: () => true,
        now: () => currentNow,
      }),
    );
  });

  afterEach(() => {
    setAuthServiceForTesting(null);
    setGarageServiceForTesting(null);
    resetAuthRateLimiterForTesting();
    vi.restoreAllMocks();
  });

  async function registerAndGetCookie(email: string, name: string, password = 'SenhaForte123!') {
    const res = await postRegister(
      makeJsonRequest('/api/v1/auth/register', 'POST', { name, email, password }),
    );
    expect(res.status).toBe(201);
    const cookie = extractCookiePair(res, SESSION_COOKIE_NAME);
    const body = (await res.json()) as AuthSessionResponse;
    return { res, cookie, body };
  }

  it('returns clean databaseState=not_configured on GET /api/v1/auth/me when DATABASE_URL is absent', async () => {
    setAuthServiceForTesting(
      createAuthService({
        repository: store,
        isDbConfigured: () => false,
        now: () => currentNow,
        getGoogleOAuthConfig: () => null,
      }),
    );

    const res = await getAuthMe(makeGetRequest('/api/v1/auth/me'));
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    expect(res.headers.get('x-request-id')).toMatch(UUID_REGEX);

    const body = (await res.json()) as AuthSessionResponse;
    expect(body.data).toEqual({
      authenticated: false,
      user: null,
      providers: { credentials: false, google: false },
      databaseState: 'not_configured',
    });
  });

  it('registers with hashed password + hashed DB session token, rotates on login, and revokes on logout', async () => {
    const reg = await registerAndGetCookie('Alice@RPM.dev', 'Alice Souza', 'SegredoForte#2026');

    expect(reg.res.headers.get('cache-control')).toBe('private, no-store');
    expect(reg.res.headers.get('x-request-id')).toMatch(UUID_REGEX);
    const setCookieHeader = reg.res.headers.getSetCookie()[0]!;
    expect(setCookieHeader).toContain('HttpOnly');
    expect(setCookieHeader).toContain('SameSite=Lax');
    expect(setCookieHeader).toContain('Path=/');
    expect(setCookieHeader).toContain('Max-Age=1209600');

    // Email normalized, password stored as scrypt hash (never plaintext), session stored as SHA-256 hash
    expect(reg.body.data.authenticated).toBe(true);
    expect(reg.body.data.user?.email).toBe('alice@rpm.dev');
    const cred = store.credentialsByEmail.get('alice@rpm.dev');
    expect(cred?.passwordHash).toMatch(/^scrypt\$16384\$8\$1\$/);
    expect(cred?.passwordHash).not.toContain('SegredoForte#2026');

    const rawRegToken = reg.cookie.slice(`${SESSION_COOKIE_NAME}=`.length);
    const hashedRegToken = hashOpaqueToken(rawRegToken);
    expect(store.sessions.has(rawRegToken)).toBe(false);
    expect(store.sessions.has(hashedRegToken)).toBe(true);

    // Duplicate registration rejected with 409 CONFLICT
    const dupRes = await postRegister(
      makeJsonRequest('/api/v1/auth/register', 'POST', {
        name: 'Alice Clone',
        email: 'alice@rpm.dev',
        password: 'OutraSenhaForte#2026',
      }),
    );
    expect(dupRes.status).toBe(409);

    // Login with wrong password or unknown email returns identical generic 401 message
    const wrongPassRes = await postLogin(
      makeJsonRequest('/api/v1/auth/login', 'POST', {
        email: 'alice@rpm.dev',
        password: 'WrongPassword123!',
      }),
    );
    expect(wrongPassRes.status).toBe(401);
    const wrongPassBody = (await wrongPassRes.json()) as ApiErrorEnvelope;

    const missingUserRes = await postLogin(
      makeJsonRequest('/api/v1/auth/login', 'POST', {
        email: 'inexistente@rpm.dev',
        password: 'WrongPassword123!',
      }),
    );
    expect(missingUserRes.status).toBe(401);
    const missingUserBody = (await missingUserRes.json()) as ApiErrorEnvelope;
    expect(wrongPassBody.error.message).toBe('E-mail ou senha inválidos.');
    expect(missingUserBody.error.message).toBe('E-mail ou senha inválidos.');

    // Login with existing session rotates session token (old hash removed, new hash created)
    const loginRes = await postLogin(
      makeJsonRequest(
        '/api/v1/auth/login',
        'POST',
        { email: 'alice@rpm.dev', password: 'SegredoForte#2026' },
        { cookie: reg.cookie },
      ),
    );
    expect(loginRes.status).toBe(200);
    expect(loginRes.headers.get('cache-control')).toBe('private, no-store');
    const rotatedCookie = extractCookiePair(loginRes, SESSION_COOKIE_NAME);
    expect(rotatedCookie).not.toBe(reg.cookie);
    expect(store.sessions.has(hashedRegToken)).toBe(false);

    // GET /api/v1/auth/me returns authenticated user with rotated cookie
    const meRes = await getAuthMe(makeGetRequest('/api/v1/auth/me', rotatedCookie));
    expect(meRes.status).toBe(200);
    const meBody = (await meRes.json()) as AuthSessionResponse;
    expect(meBody.data.authenticated).toBe(true);
    expect(meBody.data.user?.email).toBe('alice@rpm.dev');

    // Logout revokes session and clears cookie with Max-Age=0
    const logoutRes = await postLogout(
      new Request('http://localhost:3000/api/v1/auth/logout', {
        method: 'POST',
        headers: {
          origin: 'http://localhost:3000',
          cookie: rotatedCookie,
        },
      }),
    );
    expect(logoutRes.status).toBe(200);
    expect(logoutRes.headers.get('cache-control')).toBe('private, no-store');
    expect(logoutRes.headers.getSetCookie()[0]).toContain('Max-Age=0');

    // Revoked session is rejected on protected endpoint
    const afterLogoutGarage = await getGarageList(makeGetRequest('/api/v1/me/garage', rotatedCookie));
    expect(afterLogoutGarage.status).toBe(401);
    expect(afterLogoutGarage.headers.get('cache-control')).toBe('private, no-store');

    // Expired session is rejected and transparently pruned on lookup
    const freshLogin = await postLogin(
      makeJsonRequest('/api/v1/auth/login', 'POST', {
        email: 'alice@rpm.dev',
        password: 'SegredoForte#2026',
      }),
    );
    expect(freshLogin.status).toBe(200);
    const freshCookie = extractCookiePair(freshLogin, SESSION_COOKIE_NAME);
    const freshHash = hashOpaqueToken(freshCookie.slice(`${SESSION_COOKIE_NAME}=`.length));
    expect(store.sessions.has(freshHash)).toBe(true);

    // Advance clock past 14-day TTL
    currentNow = new Date(currentNow.getTime() + 15 * 24 * 60 * 60 * 1000);
    const expiredMeRes = await getAuthMe(makeGetRequest('/api/v1/auth/me', freshCookie));
    expect(expiredMeRes.status).toBe(200);
    expect(((await expiredMeRes.json()) as AuthSessionResponse).data.authenticated).toBe(false);
    expect(store.sessions.has(freshHash)).toBe(false);
  });

  it('rejects unauthenticated requests with 401 and cross-origin CSRF attempts with 403', async () => {
    // Unauthenticated /api/v1/me/* -> 401
    for (const res of [
      await getGarageList(makeGetRequest('/api/v1/me/garage')),
      await getFavorites(makeGetRequest('/api/v1/me/favorites')),
      await getExportAccount(makeGetRequest('/api/v1/me/export')),
      await deleteAccount(makeJsonRequest('/api/v1/me', 'DELETE', { confirm: 'EXCLUIR' })),
    ]) {
      expect(res.status).toBe(401);
      expect(res.headers.get('cache-control')).toBe('private, no-store');
      expect(res.headers.get('x-request-id')).toMatch(UUID_REGEX);
    }

    const { cookie } = await registerAndGetCookie('csrf@rpm.dev', 'CSRF User');

    // Cross-origin Origin header -> 403 FORBIDDEN (CSRF_REJECTED)
    const evilOriginRes = await postGarageVehicle(
      makeJsonRequest(
        '/api/v1/me/garage',
        'POST',
        { nickname: 'Uno Ataque' },
        { cookie, headers: { origin: 'https://evil.example' } },
      ),
    );
    expect(evilOriginRes.status).toBe(403);
    expect(evilOriginRes.headers.get('cache-control')).toBe('private, no-store');
    const evilOriginBody = (await evilOriginRes.json()) as ApiErrorEnvelope;
    expect(evilOriginBody.error.code).toBe('FORBIDDEN');
    expect(evilOriginBody.error.message).toContain('CSRF_REJECTED');

    // Sec-Fetch-Site: cross-site -> 403 FORBIDDEN
    const crossSiteRes = await postLogin(
      makeJsonRequest(
        '/api/v1/auth/login',
        'POST',
        { email: 'csrf@rpm.dev', password: 'SenhaForte123!' },
        { headers: { 'sec-fetch-site': 'cross-site' } },
      ),
    );
    expect(crossSiteRes.status).toBe(403);

    // Mismatched Referer without Origin -> 403 FORBIDDEN
    const evilRefererRes = await postGarageVehicle(
      new Request('http://localhost:3000/api/v1/me/garage', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          referer: 'https://attacker.example/phish',
          cookie,
        },
        body: JSON.stringify({ nickname: 'Uno Referer' }),
      }),
    );
    expect(evilRefererRes.status).toBe(403);

    // Non-JSON content-type -> 415
    const wrongContentType = await postGarageVehicle(
      new Request('http://localhost:3000/api/v1/me/garage', {
        method: 'POST',
        headers: {
          'content-type': 'text/plain',
          origin: 'http://localhost:3000',
          cookie,
        },
        body: '{"nickname":"Teste"}',
      }),
    );
    expect(wrongContentType.status).toBe(415);

    // Oversized JSON payload > 16 KB -> 413 PAYLOAD_TOO_LARGE
    const hugeBody = JSON.stringify({ nickname: 'A', notes: 'x'.repeat(20_000) });
    const tooLargeRes = await postGarageVehicle(
      makeJsonRequest('/api/v1/me/garage', 'POST', hugeBody, { cookie }),
    );
    expect(tooLargeRes.status).toBe(413);
    const tooLargeJson = (await tooLargeRes.json()) as { error: { code: string } };
    expect(tooLargeJson.error.code).toBe('PAYLOAD_TOO_LARGE');
  });

  it('enforces sliding-window rate limiting on /api/v1/auth/login returning 429 + Retry-After', async () => {
    for (let i = 0; i < 10; i++) {
      const res = await postLogin(
        makeJsonRequest(
          '/api/v1/auth/login',
          'POST',
          { email: 'nobody@rpm.dev', password: 'WrongPassword!' },
          { headers: { 'x-forwarded-for': '203.0.113.55' } },
        ),
      );
      expect(res.status).toBe(401);
    }

    const rateLimitedRes = await postLogin(
      makeJsonRequest(
        '/api/v1/auth/login',
        'POST',
        { email: 'nobody@rpm.dev', password: 'WrongPassword!' },
        { headers: { 'x-forwarded-for': '203.0.113.55' } },
      ),
    );
    expect(rateLimitedRes.status).toBe(429);
    expect(rateLimitedRes.headers.get('cache-control')).toBe('private, no-store');
    expect(Number(rateLimitedRes.headers.get('retry-after'))).toBeGreaterThan(0);
    const body = (await rateLimitedRes.json()) as ApiErrorEnvelope;
    expect(body.error.code).toBe('RATE_LIMITED');
  });

  it('supports Google OAuth 503 fallback when unconfigured and full PKCE S256 callback when configured', async () => {
    const unconfiguredRes = await getGoogleOAuth(makeGetRequest('/api/v1/auth/google'));
    expect(unconfiguredRes.status).toBe(503);
    expect(unconfiguredRes.headers.get('cache-control')).toBe('private, no-store');

    const mockFetch = vi.fn<typeof fetch>().mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('oauth2.googleapis.com/token')) {
        return new Response(JSON.stringify({ access_token: 'mock-google-access-token' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('openidconnect.googleapis.com/v1/userinfo')) {
        return new Response(
          JSON.stringify({
            sub: 'google-sub-12345',
            email: 'piloto.google@rpm.dev',
            email_verified: true,
            name: 'Piloto Google',
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      return new Response('not found', { status: 404 });
    });

    setAuthServiceForTesting(
      createAuthService({
        repository: store,
        isDbConfigured: () => true,
        now: () => currentNow,
        getGoogleOAuthConfig: () => ({
          clientId: 'test-google-client-id',
          clientSecret: 'test-google-client-secret',
        }),
        fetchFn: mockFetch,
      }),
    );

    const initRes = await getGoogleOAuth(makeGetRequest('/api/v1/auth/google'));
    expect(initRes.status).toBe(302);
    expect(initRes.headers.get('cache-control')).toBe('private, no-store');
    const location = initRes.headers.get('location')!;
    const authUrl = new URL(location);
    expect(authUrl.origin).toBe('https://accounts.google.com');
    expect(authUrl.searchParams.get('code_challenge_method')).toBe('S256');
    const state = authUrl.searchParams.get('state')!;
    expect(state.length).toBeGreaterThan(16);

    const stateCookie = extractCookiePair(initRes, OAUTH_STATE_COOKIE_NAME);

    // Complete OAuth callback
    const cbRes = await getGoogleCallback(
      makeGetRequest(
        `/api/v1/auth/google/callback?code=auth-code-xyz&state=${encodeURIComponent(state)}`,
        stateCookie,
      ),
    );
    expect(cbRes.status).toBe(302);
    expect(cbRes.headers.get('location')).toBe('http://localhost:3000/garagem');
    expect(cbRes.headers.get('cache-control')).toBe('private, no-store');

    const sessionCookie = extractCookiePair(cbRes, SESSION_COOKIE_NAME);
    const meRes = await getAuthMe(makeGetRequest('/api/v1/auth/me', sessionCookie));
    const meBody = (await meRes.json()) as AuthSessionResponse;
    expect(meBody.data.authenticated).toBe(true);
    expect(meBody.data.user?.email).toBe('piloto.google@rpm.dev');

    // Replaying the same OAuth state MUST fail (verification token was atomically consumed)
    const replayRes = await getGoogleCallback(
      makeGetRequest(
        `/api/v1/auth/google/callback?code=auth-code-xyz&state=${encodeURIComponent(state)}`,
        stateCookie,
      ),
    );
    expect(replayRes.status).toBe(401);

    // Unverified Google email must be rejected with 403
    mockFetch.mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('oauth2.googleapis.com/token')) {
        return new Response(JSON.stringify({ access_token: 'mock-unverified-token' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(
        JSON.stringify({
          sub: 'google-sub-unverified',
          email: 'unverified@rpm.dev',
          email_verified: false,
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    });

    const initUnverified = await getGoogleOAuth(makeGetRequest('/api/v1/auth/google'));
    const unverifiedState = new URL(initUnverified.headers.get('location')!).searchParams.get('state')!;
    const unverifiedCookie = extractCookiePair(initUnverified, OAUTH_STATE_COOKIE_NAME);
    const unverifiedCbRes = await getGoogleCallback(
      makeGetRequest(
        `/api/v1/auth/google/callback?code=code-unverified&state=${encodeURIComponent(unverifiedState)}`,
        unverifiedCookie,
      ),
    );
    expect(unverifiedCbRes.status).toBe(403);
  });

  it('enforces strict IDOR isolation across vehicles, services, refuels, expenses, odometer, and favorites', async () => {
    const userA = await registerAndGetCookie('usera@rpm.dev', 'Usuário A');
    const userB = await registerAndGetCookie('userb@rpm.dev', 'Usuário B');

    // User A creates vehicle linked to Fiat Uno Mille 2001 (Gate G8 homologated 3D asset)
    const createVehRes = await postGarageVehicle(
      makeJsonRequest(
        '/api/v1/me/garage',
        'POST',
        {
          nickname: 'Meu Uno Mille',
          versionId: VERSION_UNO_ID,
          modelYear: 2001,
          purchaseDate: '2025-05-01',
          purchasePriceBrl: '14500.00',
          currentOdometerKm: 118000,
        },
        { cookie: userA.cookie },
      ),
    );
    expect(createVehRes.status).toBe(201);
    expect(createVehRes.headers.get('cache-control')).toBe('private, no-store');
    const createVehBody = (await createVehRes.json()) as {
      data: { vehicle: GarageVehicleSummary };
    };
    const vehicleA = createVehBody.data.vehicle;
    expect(vehicleA.asset3d?.assetId).toBe('fiat-uno-2001-bma-cc-by-4');
    expect(vehicleA.latestFipePriceBrl).toBe('12450.00');

    // User A adds service, refuels, expense, odometer, and favorite
    const serviceRes = await postService(
      makeJsonRequest(
        `/api/v1/me/garage/${vehicleA.id}/services`,
        'POST',
        {
          serviceDate: '2026-10-01',
          odometerKm: 120000,
          category: 'revisao',
          description: 'Troca de correia e óleo',
          costBrl: '680.50',
          nextServiceDate: '2027-04-01',
          nextServiceKm: 130000,
        },
        { cookie: userA.cookie },
      ),
      { params: Promise.resolve({ id: vehicleA.id }) },
    );
    expect(serviceRes.status).toBe(201);
    const serviceA = ((await serviceRes.json()) as { data: { item: GarageServiceItem } }).data.item;

    const refuel1Res = await postRefuel(
      makeJsonRequest(
        `/api/v1/me/garage/${vehicleA.id}/refuels`,
        'POST',
        {
          refuelDate: '2026-10-10',
          odometerKm: 120500,
          fuelType: 'Gasolina',
          quantity: '40.000',
          quantityUnit: 'L',
          unitPriceBrl: '5.89',
          fullTank: true,
        },
        { cookie: userA.cookie },
      ),
      { params: Promise.resolve({ id: vehicleA.id }) },
    );
    expect(refuel1Res.status).toBe(201);
    const refuelA = ((await refuel1Res.json()) as { data: { item: GarageRefuelItem } }).data.item;

    const refuel2Res = await postRefuel(
      makeJsonRequest(
        `/api/v1/me/garage/${vehicleA.id}/refuels`,
        'POST',
        {
          refuelDate: '2026-10-25',
          odometerKm: 121000,
          fuelType: 'Gasolina',
          quantity: '35.000',
          quantityUnit: 'L',
          unitPriceBrl: '6.00',
          fullTank: true,
        },
        { cookie: userA.cookie },
      ),
      { params: Promise.resolve({ id: vehicleA.id }) },
    );
    expect(refuel2Res.status).toBe(201);

    const expenseRes = await postExpense(
      makeJsonRequest(
        `/api/v1/me/garage/${vehicleA.id}/expenses`,
        'POST',
        {
          expenseDate: '2026-11-01',
          category: 'insurance',
          description: 'Seguro anual',
          amountBrl: '1250.00',
        },
        { cookie: userA.cookie },
      ),
      { params: Promise.resolve({ id: vehicleA.id }) },
    );
    expect(expenseRes.status).toBe(201);
    const expenseA = ((await expenseRes.json()) as { data: { item: GarageExpenseItem } }).data.item;

    const odoRes = await postOdometer(
      makeJsonRequest(
        `/api/v1/me/garage/${vehicleA.id}/odometer`,
        'POST',
        {
          recordedDate: '2026-11-15',
          odometerKm: 121500,
          source: 'manual',
        },
        { cookie: userA.cookie },
      ),
      { params: Promise.resolve({ id: vehicleA.id }) },
    );
    expect(odoRes.status).toBe(201);
    const odoA = ((await odoRes.json()) as { data: { item: GarageOdometerItem } }).data.item;
    expect(odoA.odometerKm).toBe(121500);

    const favRes = await postFavorite(
      makeJsonRequest(
        '/api/v1/me/favorites',
        'POST',
        { versionId: VERSION_COROLLA_ID },
        { cookie: userA.cookie },
      ),
    );
    expect(favRes.status).toBe(201);
    const favBody = (await favRes.json()) as FavoriteMutationResponse;
    expect(favBody.data).toEqual({ versionId: VERSION_COROLLA_ID, favorited: true });

    // Verify User A's computed metrics & updated currentOdometerKm
    const detailARes = await getGarageVehicle(
      makeGetRequest(`/api/v1/me/garage/${vehicleA.id}`, userA.cookie),
      { params: Promise.resolve({ id: vehicleA.id }) },
    );
    expect(detailARes.status).toBe(200);
    const detailA = (await detailARes.json()) as GarageVehicleDetailResponse;
    expect(detailA.data.vehicle.currentOdometerKm).toBe(121500);
    expect(detailA.data.vehicle.metrics.totalServicesCostBrl).toBe('680.50');
    expect(detailA.data.vehicle.metrics.totalRefuelsCostBrl).toBe('445.60'); // 235.60 + 210.00
    expect(detailA.data.vehicle.metrics.totalExpensesCostBrl).toBe('1250.00');
    expect(detailA.data.vehicle.metrics.totalTrackedSpendBrl).toBe('2376.10');
    expect(detailA.data.vehicle.metrics.fuelAverages).toEqual([
      {
        fuelType: 'Gasolina',
        unit: 'km/l',
        averageValue: '14.29', // 500 / 35 = 14.2857 -> 14.29
        sampleIntervals: 1,
        totalDistanceKm: 500,
      },
    ]);
    expect(detailA.data.vehicle.metrics.nextServiceAlert).toEqual({
      serviceDescription: 'Troca de correia e óleo',
      nextServiceDate: '2027-04-01',
      nextServiceKm: 130000,
      remainingKm: 8500, // 130000 - 121500
    });

    // === IDOR ISOLATION ATTACKS BY USER B ===
    // User B MUST receive 404 on every single read/update/delete targeting User A's IDs!
    const idorResponses = await Promise.all([
      getGarageVehicle(makeGetRequest(`/api/v1/me/garage/${vehicleA.id}`, userB.cookie), {
        params: Promise.resolve({ id: vehicleA.id }),
      }),
      patchGarageVehicle(
        makeJsonRequest(
          `/api/v1/me/garage/${vehicleA.id}`,
          'PATCH',
          { nickname: 'Sequestrado' },
          { cookie: userB.cookie },
        ),
        { params: Promise.resolve({ id: vehicleA.id }) },
      ),
      deleteGarageVehicle(
        makeJsonRequest(`/api/v1/me/garage/${vehicleA.id}`, 'DELETE', {}, { cookie: userB.cookie }),
        { params: Promise.resolve({ id: vehicleA.id }) },
      ),
      getServices(makeGetRequest(`/api/v1/me/garage/${vehicleA.id}/services`, userB.cookie), {
        params: Promise.resolve({ id: vehicleA.id }),
      }),
      deleteService(
        makeJsonRequest(
          `/api/v1/me/garage/${vehicleA.id}/services/${serviceA.id}`,
          'DELETE',
          {},
          { cookie: userB.cookie },
        ),
        { params: Promise.resolve({ id: vehicleA.id, entryId: serviceA.id }) },
      ),
      getRefuels(makeGetRequest(`/api/v1/me/garage/${vehicleA.id}/refuels`, userB.cookie), {
        params: Promise.resolve({ id: vehicleA.id }),
      }),
      deleteRefuel(
        makeJsonRequest(
          `/api/v1/me/garage/${vehicleA.id}/refuels/${refuelA.id}`,
          'DELETE',
          {},
          { cookie: userB.cookie },
        ),
        { params: Promise.resolve({ id: vehicleA.id, entryId: refuelA.id }) },
      ),
      getExpenses(makeGetRequest(`/api/v1/me/garage/${vehicleA.id}/expenses`, userB.cookie), {
        params: Promise.resolve({ id: vehicleA.id }),
      }),
      deleteExpense(
        makeJsonRequest(
          `/api/v1/me/garage/${vehicleA.id}/expenses/${expenseA.id}`,
          'DELETE',
          {},
          { cookie: userB.cookie },
        ),
        { params: Promise.resolve({ id: vehicleA.id, entryId: expenseA.id }) },
      ),
      getOdometer(makeGetRequest(`/api/v1/me/garage/${vehicleA.id}/odometer`, userB.cookie), {
        params: Promise.resolve({ id: vehicleA.id }),
      }),
      deleteFavorite(
        new Request(`http://localhost:3000/api/v1/me/favorites/${VERSION_COROLLA_ID}`, {
          method: 'DELETE',
          headers: { origin: 'http://localhost:3000', cookie: userB.cookie },
        }),
        { params: Promise.resolve({ versionId: VERSION_COROLLA_ID }) },
      ),
    ]);

    for (const res of idorResponses) {
      expect(res.status).toBe(404);
      expect(res.headers.get('cache-control')).toBe('private, no-store');
    }

    // Verify User B's own garage & favorites remain empty
    const listBRes = await getGarageList(makeGetRequest('/api/v1/me/garage', userB.cookie));
    expect(((await listBRes.json()) as GarageListResponse).data.total).toBe(0);

    const favBRes = await getFavorites(makeGetRequest('/api/v1/me/favorites', userB.cookie));
    expect(((await favBRes.json()) as FavoritesListResponse).data.total).toBe(0);

    // Verify User A's data is 100% untouched!
    const verifyARes = await getGarageVehicle(
      makeGetRequest(`/api/v1/me/garage/${vehicleA.id}`, userA.cookie),
      { params: Promise.resolve({ id: vehicleA.id }) },
    );
    expect(verifyARes.status).toBe(200);
    const verifyABody = (await verifyARes.json()) as GarageVehicleDetailResponse;
    expect(verifyABody.data.vehicle.nickname).toBe('Meu Uno Mille');
    expect(verifyABody.data.services).toHaveLength(1);
    expect(verifyABody.data.refuels).toHaveLength(2);
    expect(verifyABody.data.expenses).toHaveLength(1);
    expect(verifyABody.data.odometerHistory.length).toBeGreaterThanOrEqual(4);

    const verifyFavARes = await getFavorites(makeGetRequest('/api/v1/me/favorites', userA.cookie));
    expect(((await verifyFavARes.json()) as FavoritesListResponse).data.total).toBe(1);

    // Owner A can update and delete their own entries & favorite cleanly
    const patchARes = await patchGarageVehicle(
      makeJsonRequest(
        `/api/v1/me/garage/${vehicleA.id}`,
        'PATCH',
        { nickname: 'Uno Mille Revisado', notes: 'Tudo em dia' },
        { cookie: userA.cookie },
      ),
      { params: Promise.resolve({ id: vehicleA.id }) },
    );
    expect(patchARes.status).toBe(200);
    expect(
      ((await patchARes.json()) as { data: { vehicle: GarageVehicleSummary } }).data.vehicle.nickname,
    ).toBe('Uno Mille Revisado');

    expect(
      (
        await deleteService(
          new Request(
            `http://localhost:3000/api/v1/me/garage/${vehicleA.id}/services/${serviceA.id}`,
            { method: 'DELETE', headers: { origin: 'http://localhost:3000', cookie: userA.cookie } },
          ),
          { params: Promise.resolve({ id: vehicleA.id, entryId: serviceA.id }) },
        )
      ).status,
    ).toBe(200);

    expect(
      (
        await deleteRefuel(
          new Request(
            `http://localhost:3000/api/v1/me/garage/${vehicleA.id}/refuels/${refuelA.id}`,
            { method: 'DELETE', headers: { origin: 'http://localhost:3000', cookie: userA.cookie } },
          ),
          { params: Promise.resolve({ id: vehicleA.id, entryId: refuelA.id }) },
        )
      ).status,
    ).toBe(200);

    expect(
      (
        await deleteExpense(
          new Request(
            `http://localhost:3000/api/v1/me/garage/${vehicleA.id}/expenses/${expenseA.id}`,
            { method: 'DELETE', headers: { origin: 'http://localhost:3000', cookie: userA.cookie } },
          ),
          { params: Promise.resolve({ id: vehicleA.id, entryId: expenseA.id }) },
        )
      ).status,
    ).toBe(200);

    expect(
      (
        await deleteFavorite(
          new Request(`http://localhost:3000/api/v1/me/favorites/${VERSION_COROLLA_ID}`, {
            method: 'DELETE',
            headers: { origin: 'http://localhost:3000', cookie: userA.cookie },
          }),
          { params: Promise.resolve({ versionId: VERSION_COROLLA_ID }) },
        )
      ).status,
    ).toBe(200);

    expect(
      (
        await deleteGarageVehicle(
          new Request(`http://localhost:3000/api/v1/me/garage/${vehicleA.id}`, {
            method: 'DELETE',
            headers: { origin: 'http://localhost:3000', cookie: userA.cookie },
          }),
          { params: Promise.resolve({ id: vehicleA.id }) },
        )
      ).status,
    ).toBe(200);
  });

  it('exports full LGPD data JSON with attachment header and cascades permanent account deletion', async () => {
    const userA = await registerAndGetCookie('lgpd@rpm.dev', 'Titular LGPD');

    await postFavorite(
      makeJsonRequest(
        '/api/v1/me/favorites',
        'POST',
        { versionId: VERSION_UNO_ID },
        { cookie: userA.cookie },
      ),
    );
    await postGarageVehicle(
      makeJsonRequest(
        '/api/v1/me/garage',
        'POST',
        { nickname: 'Carro LGPD', versionId: VERSION_UNO_ID },
        { cookie: userA.cookie },
      ),
    );
    await postSavedComparison(
      makeJsonRequest(
        '/api/v1/me/comparisons',
        'POST',
        {
          title: 'Comparativo LGPD',
          versionIds: [VERSION_UNO_ID, VERSION_COROLLA_ID],
          onlyDifferences: true,
        },
        { cookie: userA.cookie },
      ),
    );
    await postSavedSimulation(
      makeJsonRequest(
        '/api/v1/me/simulations',
        'POST',
        {
          simulationType: 'finance',
          formulaVersion: 'finance-v1.0',
          title: 'Simulação LGPD',
          versionId: VERSION_COROLLA_ID,
          assumptionsSnapshot: { vehiclePriceBrl: '152000.00', downPaymentBrl: '30000.00', months: 48 },
          resultSummarySnapshot: { monthlyInstallmentBrl: '3620.40' },
        },
        { cookie: userA.cookie },
      ),
    );

    const exportRes = await getExportAccount(makeGetRequest('/api/v1/me/export', userA.cookie));
    expect(exportRes.status).toBe(200);
    expect(exportRes.headers.get('cache-control')).toBe('private, no-store');
    expect(exportRes.headers.get('content-disposition')).toBe(
      'attachment; filename="rpm-meus-dados.json"',
    );
    expect(exportRes.headers.get('x-request-id')).toMatch(UUID_REGEX);

    const exportedText = await exportRes.text();
    expect(exportedText).not.toContain('scrypt$');
    const exported = JSON.parse(exportedText) as AccountDataExportResponse;
    expect(exported.data.user.email).toBe('lgpd@rpm.dev');
    expect(exported.data.favorites).toHaveLength(1);
    expect(exported.data.comparisons).toHaveLength(1);
    expect(exported.data.comparisons?.[0]?.title).toBe('Comparativo LGPD');
    expect(exported.data.comparisons?.[0]?.vehicles.map((v) => v.id)).toEqual([
      VERSION_UNO_ID,
      VERSION_COROLLA_ID,
    ]);
    expect(exported.data.savedSimulations).toHaveLength(1);
    expect(exported.data.savedSimulations?.[0]?.title).toBe('Simulação LGPD');
    expect(exported.data.savedSimulations?.[0]?.vehicleLabel).toBe(
      'Toyota Corolla XEi 2.0 Flex Aut. (2025)',
    );
    expect(exported.data.garage).toHaveLength(1);
    expect(exported.data.privacyNotice).toContain('DELETE /api/v1/me');

    // Deletion without exact confirm: "EXCLUIR" fails with 400
    const badDeleteRes = await deleteAccount(
      makeJsonRequest('/api/v1/me', 'DELETE', { confirm: 'APAGAR' }, { cookie: userA.cookie }),
    );
    expect(badDeleteRes.status).toBe(400);

    // Deletion with { confirm: "EXCLUIR" } cascades and clears cookie
    const deleteRes = await deleteAccount(
      makeJsonRequest('/api/v1/me', 'DELETE', { confirm: 'EXCLUIR' }, { cookie: userA.cookie }),
    );
    expect(deleteRes.status).toBe(200);
    expect(deleteRes.headers.get('cache-control')).toBe('private, no-store');
    expect(deleteRes.headers.getSetCookie()[0]).toContain('Max-Age=0');

    expect(store.users.size).toBe(0);
    expect(store.sessions.size).toBe(0);
    expect(store.favorites.size).toBe(0);
    expect(store.vehicles.size).toBe(0);
    expect(store.comparisons.size).toBe(0);
    expect(store.savedSimulations.size).toBe(0);

    const postDeleteRes = await getGarageList(makeGetRequest('/api/v1/me/garage', userA.cookie));
    expect(postDeleteRes.status).toBe(401);
  });

  it('sanitizes unexpected 5xx database errors so credentials never leak in responses or logs', async () => {
    const userA = await registerAndGetCookie('errtest@rpm.dev', 'Error Test');
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    const failingRepo = Object.create(store) as GarageRepository;
    failingRepo.listVehicles = async () => {
      throw new Error(
        'connect failed for postgresql://neondb_owner:TopSecretPass123@ep-demo.neon.tech/rpm?sslmode=require',
      );
    };

    setGarageServiceForTesting(
      createGarageService({
        repository: failingRepo,
        isDbConfigured: () => true,
        now: () => currentNow,
      }),
    );

    const res = await getGarageList(makeGetRequest('/api/v1/me/garage', userA.cookie));
    expect(res.status).toBe(500);
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    expect(res.headers.get('x-request-id')).toMatch(UUID_REGEX);

    const bodyText = await res.text();
    expect(bodyText).not.toContain('TopSecretPass123');
    expect(bodyText).not.toContain('neondb_owner');
    expect(bodyText).not.toContain('ep-demo.neon.tech');

    expect(consoleErrorSpy).toHaveBeenCalled();
    const serializedLog = JSON.stringify(consoleErrorSpy.mock.calls);
    expect(serializedLog).not.toContain('TopSecretPass123');
    expect(serializedLog).not.toContain('neondb_owner');
  });

  it('prevents Pre-Account Takeover (F-01) by refusing silent Google OAuth linking to an existing credentials email', async () => {
    // Attacker pre-registers victim@rpm.dev via credentials
    const attacker = await registerAndGetCookie('victim@rpm.dev', 'Attacker Pre-Reg');

    const mockFetch = vi.fn<typeof fetch>().mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('oauth2.googleapis.com/token')) {
        return new Response(JSON.stringify({ access_token: 'victim-google-token' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('openidconnect.googleapis.com/v1/userinfo')) {
        return new Response(
          JSON.stringify({
            sub: 'google-sub-victim-999',
            email: 'victim@rpm.dev',
            email_verified: true,
            name: 'Victim Real',
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      return new Response('not found', { status: 404 });
    });

    setAuthServiceForTesting(
      createAuthService({
        repository: store,
        isDbConfigured: () => true,
        now: () => currentNow,
        getGoogleOAuthConfig: () => ({
          clientId: 'test-google-client-id',
          clientSecret: 'test-google-client-secret',
        }),
        fetchFn: mockFetch,
      }),
    );

    const initRes = await getGoogleOAuth(makeGetRequest('/api/v1/auth/google'));
    expect(initRes.status).toBe(302);
    const state = new URL(initRes.headers.get('location')!).searchParams.get('state')!;
    const stateCookie = extractCookiePair(initRes, OAUTH_STATE_COOKIE_NAME);

    // Victim completing Google OAuth MUST be blocked with 409 CONFLICT rather than linking to attacker's user
    const cbRes = await getGoogleCallback(
      makeGetRequest(
        `/api/v1/auth/google/callback?code=victim-code&state=${encodeURIComponent(state)}`,
        stateCookie,
      ),
    );
    expect(cbRes.status).toBe(409);
    expect(cbRes.headers.get('cache-control')).toBe('private, no-store');
    const cbBody = (await cbRes.json()) as ApiErrorEnvelope;
    expect(cbBody.error.code).toBe('CONFLICT');
    expect(store.googleSubToUserId.has('google-sub-victim-999')).toBe(false);
    expect(attacker.body.data.user?.id).toBeTruthy();
  });

  it('blocks leftmost X-Forwarded-For spoofing, enforces per-email login throttling, bounds rate-limiter memory, and throttles Google OAuth (F-02 & F-04)', async () => {
    await registerAndGetCookie('throttle-target@rpm.dev', 'Throttle Target');
    resetAuthRateLimiterForTesting();

    // 1. Rotating spoofed leftmost X-Forwarded-For hop while rightmost real proxy IP stays 203.0.113.55
    for (let i = 0; i < 10; i++) {
      const res = await postLogin(
        makeJsonRequest(
          '/api/v1/auth/login',
          'POST',
          { email: `other${i}@rpm.dev`, password: 'WrongPassword99!' },
          { headers: { 'x-forwarded-for': `198.51.100.${i + 1}, 203.0.113.55` } },
        ),
      );
      expect(res.status).toBe(401);
    }
    const blockedByRightmostIp = await postLogin(
      makeJsonRequest(
        '/api/v1/auth/login',
        'POST',
        { email: 'other99@rpm.dev', password: 'WrongPassword99!' },
        { headers: { 'x-forwarded-for': '198.51.100.250, 203.0.113.55' } },
      ),
    );
    expect(blockedByRightmostIp.status).toBe(429);

    // 2. Per-email throttle: brute-forcing one email across 11 distinct rightmost IPs triggers 429
    resetAuthRateLimiterForTesting();
    for (let i = 0; i < 10; i++) {
      const res = await postLogin(
        makeJsonRequest(
          '/api/v1/auth/login',
          'POST',
          { email: 'throttle-target@rpm.dev', password: 'WrongPassword99!' },
          { headers: { 'x-forwarded-for': `203.0.113.${i + 10}` } },
        ),
      );
      expect(res.status).toBe(401);
    }
    const blockedByEmail = await postLogin(
      makeJsonRequest(
        '/api/v1/auth/login',
        'POST',
        { email: 'throttle-target@rpm.dev', password: 'WrongPassword99!' },
        { headers: { 'x-forwarded-for': '203.0.113.99' } },
      ),
    );
    expect(blockedByEmail.status).toBe(429);

    // 3. SlidingWindowRateLimiter stays strictly bounded under key flooding
    const boundedLimiter = new SlidingWindowRateLimiter(10, 60_000, 50);
    for (let i = 0; i < 120; i++) {
      boundedLimiter.consume(`flood-key-${i}`, 1_000 + i);
    }
    expect(boundedLimiter.size).toBeLessThanOrEqual(50);

    // 4. GET /api/v1/auth/google enforces rate limiting (F-04)
    resetAuthRateLimiterForTesting();
    setAuthServiceForTesting(
      createAuthService({
        repository: store,
        isDbConfigured: () => true,
        now: () => currentNow,
        getGoogleOAuthConfig: () => ({
          clientId: 'test-google-client-id',
          clientSecret: 'test-google-client-secret',
        }),
      }),
    );
    for (let i = 0; i < 10; i++) {
      const res = await getGoogleOAuth(
        new Request('http://localhost:3000/api/v1/auth/google', {
          method: 'GET',
          headers: { 'x-forwarded-for': '198.51.100.77' },
        }),
      );
      expect(res.status).toBe(302);
    }
    const oauthRateLimited = await getGoogleOAuth(
      new Request('http://localhost:3000/api/v1/auth/google', {
        method: 'GET',
        headers: { 'x-forwarded-for': '198.51.100.77' },
      }),
    );
    expect(oauthRateLimited.status).toBe(429);
  });

  it('fails closed on missing Origin/Referer/X-Requested-With, same-site Sec-Fetch-Site, and spoofed X-Forwarded-Host (F-03)', async () => {
    const userA = await registerAndGetCookie('csrfstrict@rpm.dev', 'CSRF Strict');

    // Missing Origin, Referer, and X-Requested-With on logout -> 403 FORBIDDEN
    const bareLogout = await postLogout(
      new Request('http://localhost:3000/api/v1/auth/logout', {
        method: 'POST',
        headers: { cookie: userA.cookie },
      }),
    );
    expect(bareLogout.status).toBe(403);

    // Missing Origin, Referer, and X-Requested-With on JSON garage create -> 403 FORBIDDEN
    const bareGaragePost = await postGarageVehicle(
      new Request('http://localhost:3000/api/v1/me/garage', {
        method: 'POST',
        headers: {
          cookie: userA.cookie,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ nickname: 'Sem Origem' }),
      }),
    );
    expect(bareGaragePost.status).toBe(403);

    // Sec-Fetch-Site: same-site (sibling subdomain) rejected with 403
    const sameSiteReq = await postLogout(
      new Request('http://localhost:3000/api/v1/auth/logout', {
        method: 'POST',
        headers: {
          cookie: userA.cookie,
          'sec-fetch-site': 'same-site',
          'x-requested-with': 'RPM',
        },
      }),
    );
    expect(sameSiteReq.status).toBe(403);

    // Spoofed X-Forwarded-Host ignored when NEXT_PUBLIC_APP_URL is configured
    const prevAppUrl = process.env.NEXT_PUBLIC_APP_URL;
    process.env.NEXT_PUBLIC_APP_URL = 'http://localhost:3000';
    try {
      const spoofedFwdHost = await postLogout(
        new Request('http://localhost:3000/api/v1/auth/logout', {
          method: 'POST',
          headers: {
            cookie: userA.cookie,
            origin: 'http://evil.attacker.example',
            'x-forwarded-host': 'evil.attacker.example',
          },
        }),
      );
      expect(spoofedFwdHost.status).toBe(403);
    } finally {
      if (prevAppUrl === undefined) delete process.env.NEXT_PUBLIC_APP_URL;
      else process.env.NEXT_PUBLIC_APP_URL = prevAppUrl;
    }

    // Valid custom header X-Requested-With: RPM without Origin/Referer succeeds for same-origin fetch clients
    const validCustomHeaderLogout = await postLogout(
      new Request('http://localhost:3000/api/v1/auth/logout', {
        method: 'POST',
        headers: {
          cookie: userA.cookie,
          'x-requested-with': 'RPM',
        },
      }),
    );
    expect(validCustomHeaderLogout.status).toBe(200);
  });

  it('enforces per-account soft vehicle quota (F-07) while still allowing updates to existing vehicles', async () => {
    const userA = await registerAndGetCookie('quotas@rpm.dev', 'Quotas User');
    const ownerId = userA.body.data.user!.id;

    // Seed up to maxVehiclesPerUser directly in the in-memory store
    let firstVehicleId = '';
    for (let i = 0; i < GARAGE_ACCOUNT_QUOTAS.maxVehiclesPerUser; i++) {
      const created = await store.createVehicle(ownerId, {
        nickname: `Carro ${i + 1}`,
        versionId: null,
        fipeCode: null,
        modelYear: 2024,
        purchaseDate: null,
        purchasePriceCents: null,
        currentOdometerKm: null,
        notes: null,
      });
      if (i === 0) firstVehicleId = created.id;
    }

    // Attempting to add the 51st vehicle MUST be rejected with 409 CONFLICT
    const overQuotaRes = await postGarageVehicle(
      makeJsonRequest(
        '/api/v1/me/garage',
        'POST',
        { nickname: 'Carro 51' },
        { cookie: userA.cookie },
      ),
    );
    expect(overQuotaRes.status).toBe(409);
    const overQuotaBody = (await overQuotaRes.json()) as ApiErrorEnvelope;
    expect(overQuotaBody.error.code).toBe('CONFLICT');

    // Updating an existing vehicle when at quota MUST still succeed
    const patchRes = await patchGarageVehicle(
      makeJsonRequest(
        `/api/v1/me/garage/${firstVehicleId}`,
        'PATCH',
        { nickname: 'Carro 1 Atualizado' },
        { cookie: userA.cookie },
      ),
      { params: Promise.resolve({ id: firstVehicleId }) },
    );
    expect(patchRes.status).toBe(200);
  });

  it('supports Saved Comparisons CRUD, deduplication, enrichment, auth/CSRF, IDOR isolation, and 100-item quota', async () => {
    // 1. Unauthenticated requests -> 401 + Cache-Control: private, no-store + X-Request-Id
    for (const res of [
      await getSavedComparisons(makeGetRequest('/api/v1/me/comparisons')),
      await postSavedComparison(
        makeJsonRequest('/api/v1/me/comparisons', 'POST', {
          versionIds: [VERSION_UNO_ID, VERSION_COROLLA_ID],
        }),
      ),
      await deleteSavedComparison(
        new Request(`http://localhost:3000/api/v1/me/comparisons/${VERSION_UNO_ID}`, {
          method: 'DELETE',
          headers: { origin: 'http://localhost:3000' },
        }),
        { params: Promise.resolve({ id: VERSION_UNO_ID }) },
      ),
    ]) {
      expect(res.status).toBe(401);
      expect(res.headers.get('cache-control')).toBe('private, no-store');
      expect(res.headers.get('x-request-id')).toMatch(UUID_REGEX);
    }

    const userA = await registerAndGetCookie('compa@rpm.dev', 'Comparador A');
    const userB = await registerAndGetCookie('compb@rpm.dev', 'Comparador B');

    // 2. CSRF protection on POST and DELETE -> 403 FORBIDDEN
    const csrfPost = await postSavedComparison(
      makeJsonRequest(
        '/api/v1/me/comparisons',
        'POST',
        { versionIds: [VERSION_UNO_ID, VERSION_COROLLA_ID] },
        { cookie: userA.cookie, headers: { origin: 'https://evil.example' } },
      ),
    );
    expect(csrfPost.status).toBe(403);
    expect(csrfPost.headers.get('cache-control')).toBe('private, no-store');

    const csrfDelete = await deleteSavedComparison(
      new Request(`http://localhost:3000/api/v1/me/comparisons/${VERSION_UNO_ID}`, {
        method: 'DELETE',
        headers: { cookie: userA.cookie, origin: 'https://evil.example' },
      }),
      { params: Promise.resolve({ id: VERSION_UNO_ID }) },
    );
    expect(csrfDelete.status).toBe(403);

    // 3. Rejects duplicate-only UUIDs (< 2 unique) -> 400 VALIDATION_ERROR
    const dupOnlyRes = await postSavedComparison(
      makeJsonRequest(
        '/api/v1/me/comparisons',
        'POST',
        { versionIds: [VERSION_UNO_ID, VERSION_UNO_ID] },
        { cookie: userA.cookie },
      ),
    );
    expect(dupOnlyRes.status).toBe(400);
    expect(((await dupOnlyRes.json()) as ApiErrorEnvelope).error.code).toBe('VALIDATION_ERROR');

    // 4. Rejects unknown versionId -> 404 NOT_FOUND
    const missingVerRes = await postSavedComparison(
      makeJsonRequest(
        '/api/v1/me/comparisons',
        'POST',
        { versionIds: [VERSION_UNO_ID, MISSING_VERSION_ID] },
        { cookie: userA.cookie },
      ),
    );
    expect(missingVerRes.status).toBe(404);
    expect(((await missingVerRes.json()) as ApiErrorEnvelope).error.code).toBe('NOT_FOUND');

    // 5. Creates comparison with order-preserving deduplication & batched vehicle enrichment
    const createRes = await postSavedComparison(
      makeJsonRequest(
        '/api/v1/me/comparisons',
        'POST',
        {
          title: '  Compactos vs Sedan  ',
          versionIds: [VERSION_PEUGEOT_208_ID, VERSION_UNO_ID, VERSION_PEUGEOT_208_ID],
          onlyDifferences: true,
        },
        { cookie: userA.cookie },
      ),
    );
    expect(createRes.status).toBe(201);
    expect(createRes.headers.get('cache-control')).toBe('private, no-store');
    expect(createRes.headers.get('x-request-id')).toMatch(UUID_REGEX);
    const createdItem = ((await createRes.json()) as { data: { item: SavedComparisonItem } }).data
      .item;
    expect(createdItem.title).toBe('Compactos vs Sedan');
    expect(createdItem.onlyDifferences).toBe(true);
    expect(createdItem.versionIds).toEqual([VERSION_PEUGEOT_208_ID, VERSION_UNO_ID]);
    expect(createdItem.vehicles.map((v) => v.id)).toEqual([
      VERSION_PEUGEOT_208_ID,
      VERSION_UNO_ID,
    ]);
    expect(createdItem.vehicles[0]?.model).toBe('208');
    expect(createdItem.vehicles[1]?.model).toBe('Uno');

    // 6. GET lists User A's saved comparisons; User B sees empty list
    const listARes = await getSavedComparisons(
      makeGetRequest('/api/v1/me/comparisons', userA.cookie),
    );
    expect(listARes.status).toBe(200);
    expect(listARes.headers.get('cache-control')).toBe('private, no-store');
    const listABody = (await listARes.json()) as SavedComparisonsListResponse;
    expect(listABody.data.total).toBe(1);
    expect(listABody.data.items[0]?.id).toBe(createdItem.id);
    expect(listABody.data.items[0]?.vehicles.map((v) => v.id)).toEqual([
      VERSION_PEUGEOT_208_ID,
      VERSION_UNO_ID,
    ]);

    const listBRes = await getSavedComparisons(
      makeGetRequest('/api/v1/me/comparisons', userB.cookie),
    );
    expect(((await listBRes.json()) as SavedComparisonsListResponse).data.total).toBe(0);

    // 7. IDOR: User B attempting to delete User A's comparison gets 404 and data remains untouched
    const idorDeleteRes = await deleteSavedComparison(
      new Request(`http://localhost:3000/api/v1/me/comparisons/${createdItem.id}`, {
        method: 'DELETE',
        headers: { origin: 'http://localhost:3000', cookie: userB.cookie },
      }),
      { params: Promise.resolve({ id: createdItem.id }) },
    );
    expect(idorDeleteRes.status).toBe(404);
    expect(idorDeleteRes.headers.get('cache-control')).toBe('private, no-store');
    expect(store.comparisons.has(createdItem.id)).toBe(true);

    // 8. Invalid UUID on DELETE returns 400 VALIDATION_ERROR
    const invalidIdDeleteRes = await deleteSavedComparison(
      new Request('http://localhost:3000/api/v1/me/comparisons/not-a-uuid', {
        method: 'DELETE',
        headers: { origin: 'http://localhost:3000', cookie: userA.cookie },
      }),
      { params: Promise.resolve({ id: 'not-a-uuid' }) },
    );
    expect(invalidIdDeleteRes.status).toBe(400);

    // 9. Owner A deletes their comparison cleanly
    const ownerDeleteRes = await deleteSavedComparison(
      new Request(`http://localhost:3000/api/v1/me/comparisons/${createdItem.id}`, {
        method: 'DELETE',
        headers: { origin: 'http://localhost:3000', cookie: userA.cookie },
      }),
      { params: Promise.resolve({ id: createdItem.id }) },
    );
    expect(ownerDeleteRes.status).toBe(200);
    expect(ownerDeleteRes.headers.get('cache-control')).toBe('private, no-store');
    expect(store.comparisons.has(createdItem.id)).toBe(false);

    // 10. Quota enforcement: seed up to maxSavedComparisonsPerUser (100) -> 101st rejected with 409 CONFLICT
    const ownerAId = userA.body.data.user!.id;
    for (let i = 0; i < GARAGE_ACCOUNT_QUOTAS.maxSavedComparisonsPerUser; i++) {
      await store.createSavedComparison(ownerAId, {
        title: `Comparação ${i + 1}`,
        versionIds: [VERSION_UNO_ID, VERSION_COROLLA_ID],
        onlyDifferences: false,
      });
    }
    const overQuotaRes = await postSavedComparison(
      makeJsonRequest(
        '/api/v1/me/comparisons',
        'POST',
        {
          title: 'Comparação 101',
          versionIds: [VERSION_UNO_ID, VERSION_COROLLA_ID],
        },
        { cookie: userA.cookie },
      ),
    );
    expect(overQuotaRes.status).toBe(409);
    expect(((await overQuotaRes.json()) as ApiErrorEnvelope).error.code).toBe('CONFLICT');
  });

  it('supports Saved Simulations CRUD, vehicleLabel enrichment, snapshot bounds/prototype guards, IDOR isolation, and 200-item quota', async () => {
    // 1. Unauthenticated requests -> 401 + Cache-Control: private, no-store + X-Request-Id
    for (const res of [
      await getSavedSimulations(makeGetRequest('/api/v1/me/simulations')),
      await postSavedSimulation(
        makeJsonRequest('/api/v1/me/simulations', 'POST', {
          simulationType: 'finance',
          formulaVersion: 'finance-v1.0',
          assumptionsSnapshot: { principalBrl: '50000.00' },
          resultSummarySnapshot: { monthlyBrl: '1500.00' },
        }),
      ),
      await deleteSavedSimulation(
        new Request(`http://localhost:3000/api/v1/me/simulations/${VERSION_UNO_ID}`, {
          method: 'DELETE',
          headers: { origin: 'http://localhost:3000' },
        }),
        { params: Promise.resolve({ id: VERSION_UNO_ID }) },
      ),
    ]) {
      expect(res.status).toBe(401);
      expect(res.headers.get('cache-control')).toBe('private, no-store');
      expect(res.headers.get('x-request-id')).toMatch(UUID_REGEX);
    }

    const userA = await registerAndGetCookie('sima@rpm.dev', 'Simulador A');
    const userB = await registerAndGetCookie('simb@rpm.dev', 'Simulador B');

    // 2. CSRF protection on POST and DELETE -> 403 FORBIDDEN
    const csrfPost = await postSavedSimulation(
      makeJsonRequest(
        '/api/v1/me/simulations',
        'POST',
        {
          simulationType: 'fuel',
          formulaVersion: 'fuel-v1.0',
          assumptionsSnapshot: { kmMonth: 1200 },
          resultSummarySnapshot: { monthlyCostBrl: '620.00' },
        },
        { cookie: userA.cookie, headers: { origin: 'https://evil.example' } },
      ),
    );
    expect(csrfPost.status).toBe(403);

    const csrfDelete = await deleteSavedSimulation(
      new Request(`http://localhost:3000/api/v1/me/simulations/${VERSION_UNO_ID}`, {
        method: 'DELETE',
        headers: { cookie: userA.cookie, 'sec-fetch-site': 'cross-site' },
      }),
      { params: Promise.resolve({ id: VERSION_UNO_ID }) },
    );
    expect(csrfDelete.status).toBe(403);

    // 3. Prototype-polluting keys rejected with 400 VALIDATION_ERROR
    const protoPolluteBody =
      '{"simulationType":"finance","formulaVersion":"v1","assumptionsSnapshot":{"__proto__":{"admin":true}},"resultSummarySnapshot":{"ok":true}}';
    const protoRes = await postSavedSimulation(
      makeJsonRequest('/api/v1/me/simulations', 'POST', protoPolluteBody, { cookie: userA.cookie }),
    );
    expect(protoRes.status).toBe(400);
    expect(((await protoRes.json()) as ApiErrorEnvelope).error.code).toBe('VALIDATION_ERROR');

    // 4. Snapshot > 8192 chars (total body still < 16 KB) rejected with 400 VALIDATION_ERROR
    const oversizedSnapshotRes = await postSavedSimulation(
      makeJsonRequest(
        '/api/v1/me/simulations',
        'POST',
        {
          simulationType: 'ownership',
          formulaVersion: 'tco-v1',
          assumptionsSnapshot: { blob: 'a'.repeat(MAX_SIMULATION_SNAPSHOT_JSON_CHARS) },
          resultSummarySnapshot: { totalBrl: '50000.00' },
        },
        { cookie: userA.cookie },
      ),
    );
    expect(oversizedSnapshotRes.status).toBe(400);
    expect(((await oversizedSnapshotRes.json()) as ApiErrorEnvelope).error.code).toBe(
      'VALIDATION_ERROR',
    );

    // 5. Total HTTP body > 16 KB rejected with 413 PAYLOAD_TOO_LARGE
    const hugeSimBody = JSON.stringify({
      simulationType: 'ownership',
      formulaVersion: 'tco-v1',
      assumptionsSnapshot: { a: 'x'.repeat(9_000) },
      resultSummarySnapshot: { b: 'y'.repeat(9_000) },
    });
    const tooLargeSimRes = await postSavedSimulation(
      makeJsonRequest('/api/v1/me/simulations', 'POST', hugeSimBody, { cookie: userA.cookie }),
    );
    expect(tooLargeSimRes.status).toBe(413);

    // 6. Unknown versionId -> 404 NOT_FOUND
    const missingVersionSimRes = await postSavedSimulation(
      makeJsonRequest(
        '/api/v1/me/simulations',
        'POST',
        {
          simulationType: 'depreciation',
          formulaVersion: 'dep-v1',
          versionId: MISSING_VERSION_ID,
          assumptionsSnapshot: { years: 3 },
          resultSummarySnapshot: { projectedBrl: '90000.00' },
        },
        { cookie: userA.cookie },
      ),
    );
    expect(missingVersionSimRes.status).toBe(404);

    // 7. Create saved simulation WITH versionId (enriched vehicleLabel) & WITHOUT versionId (vehicleLabel: null)
    const createWithVehicleRes = await postSavedSimulation(
      makeJsonRequest(
        '/api/v1/me/simulations',
        'POST',
        {
          simulationType: 'finance',
          formulaVersion: 'finance-price-v1',
          title: 'Corolla 48x PRICE',
          versionId: VERSION_COROLLA_ID,
          assumptionsSnapshot: { principalBrl: '122000.00', monthlyRatePct: '1.49', months: 48 },
          resultSummarySnapshot: { monthlyInstallmentBrl: '3578.90', totalInterestBrl: '49787.20' },
        },
        { cookie: userA.cookie },
      ),
    );
    expect(createWithVehicleRes.status).toBe(201);
    expect(createWithVehicleRes.headers.get('cache-control')).toBe('private, no-store');
    expect(createWithVehicleRes.headers.get('x-request-id')).toMatch(UUID_REGEX);
    const simWithVehicle = (
      (await createWithVehicleRes.json()) as { data: { item: SavedSimulationItem } }
    ).data.item;
    expect(simWithVehicle.simulationType).toBe('finance');
    expect(simWithVehicle.vehicleLabel).toBe('Toyota Corolla XEi 2.0 Flex Aut. (2025)');

    currentNow = new Date(currentNow.getTime() + 1_000);
    const createStandaloneRes = await postSavedSimulation(
      makeJsonRequest(
        '/api/v1/me/simulations',
        'POST',
        {
          simulationType: 'fuel',
          formulaVersion: 'fuel-flex-v1',
          title: 'Etanol vs Gasolina SP',
          assumptionsSnapshot: { gasolineBrl: '6.09', ethanolBrl: '4.19' },
          resultSummarySnapshot: { recommendedFuel: 'ethanol', ratioPct: '68.80' },
        },
        { cookie: userA.cookie },
      ),
    );
    expect(createStandaloneRes.status).toBe(201);
    const simStandalone = (
      (await createStandaloneRes.json()) as { data: { item: SavedSimulationItem } }
    ).data.item;
    expect(simStandalone.versionId).toBeNull();
    expect(simStandalone.vehicleLabel).toBeNull();

    // 8. List all and filtered by ?type=finance; invalid ?type returns 400
    const listAllRes = await getSavedSimulations(
      makeGetRequest('/api/v1/me/simulations', userA.cookie),
    );
    expect(listAllRes.status).toBe(200);
    const listAllBody = (await listAllRes.json()) as SavedSimulationsListResponse;
    expect(listAllBody.data.total).toBe(2);

    const listFilteredRes = await getSavedSimulations(
      makeGetRequest('/api/v1/me/simulations?type=finance', userA.cookie),
    );
    expect(listFilteredRes.status).toBe(200);
    const listFilteredBody = (await listFilteredRes.json()) as SavedSimulationsListResponse;
    expect(listFilteredBody.data.total).toBe(1);
    expect(listFilteredBody.data.items[0]?.id).toBe(simWithVehicle.id);
    expect(listFilteredBody.data.items[0]?.vehicleLabel).toBe(
      'Toyota Corolla XEi 2.0 Flex Aut. (2025)',
    );

    const badFilterRes = await getSavedSimulations(
      makeGetRequest('/api/v1/me/simulations?type=invalid_type', userA.cookie),
    );
    expect(badFilterRes.status).toBe(400);

    // 9. IDOR: User B sees 0 simulations and gets 404 deleting User A's simulation
    const listBRes = await getSavedSimulations(
      makeGetRequest('/api/v1/me/simulations', userB.cookie),
    );
    expect(((await listBRes.json()) as SavedSimulationsListResponse).data.total).toBe(0);

    const idorDeleteRes = await deleteSavedSimulation(
      new Request(`http://localhost:3000/api/v1/me/simulations/${simWithVehicle.id}`, {
        method: 'DELETE',
        headers: { origin: 'http://localhost:3000', cookie: userB.cookie },
      }),
      { params: Promise.resolve({ id: simWithVehicle.id }) },
    );
    expect(idorDeleteRes.status).toBe(404);
    expect(store.savedSimulations.has(simWithVehicle.id)).toBe(true);

    // 10. Owner A deletes their simulation cleanly
    const ownerDeleteRes = await deleteSavedSimulation(
      new Request(`http://localhost:3000/api/v1/me/simulations/${simWithVehicle.id}`, {
        method: 'DELETE',
        headers: { origin: 'http://localhost:3000', cookie: userA.cookie },
      }),
      { params: Promise.resolve({ id: simWithVehicle.id }) },
    );
    expect(ownerDeleteRes.status).toBe(200);
    expect(store.savedSimulations.has(simWithVehicle.id)).toBe(false);

    // 11. Quota enforcement: seed up to maxSavedSimulationsPerUser (200) -> 201st rejected with 409 CONFLICT
    const ownerAId = userA.body.data.user!.id;
    // Currently User A has 1 simulation (simStandalone), add 199 more to hit 200
    for (let i = 1; i < GARAGE_ACCOUNT_QUOTAS.maxSavedSimulationsPerUser; i++) {
      await store.createSavedSimulation(ownerAId, {
        simulationType: 'amortization',
        formulaVersion: 'amort-v1',
        title: `Simulação ${i + 1}`,
        versionId: null,
        assumptionsSnapshot: { idx: i },
        resultSummarySnapshot: { ok: true },
      });
    }
    const overQuotaSimRes = await postSavedSimulation(
      makeJsonRequest(
        '/api/v1/me/simulations',
        'POST',
        {
          simulationType: 'consortium',
          formulaVersion: 'cons-v1',
          title: 'Simulação 201',
          assumptionsSnapshot: { creditBrl: '100000.00' },
          resultSummarySnapshot: { monthlyBrl: '1850.00' },
        },
        { cookie: userA.cookie },
      ),
    );
    expect(overQuotaSimRes.status).toBe(409);
    expect(((await overQuotaSimRes.json()) as ApiErrorEnvelope).error.code).toBe('CONFLICT');
  });
});
