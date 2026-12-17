import Decimal from 'decimal.js';
import { z } from 'zod';
import type {
  CatalogVehicleSummary,
  GarageExpenseCategory,
  GarageExpenseItem,
  GarageFuelAverage,
  GarageOdometerItem,
  GarageOdometerSource,
  GarageQuantityUnit,
  GarageRefuelItem,
  GarageServiceItem,
  GarageVehicleSummary,
  SavedSimulationType,
} from '@/shared/api-contracts';
import { DomainError } from '@/shared/errors';
import { MoneyDecimal, ZERO, brlToCents, centsToBrl, toDecimal } from '@/shared/money';

export const ALLOWED_EXPENSE_CATEGORIES = [
  'insurance',
  'ipva',
  'licensing',
  'parking',
  'toll',
  'fine',
  'wash',
  'other',
] as const satisfies readonly GarageExpenseCategory[];

export const ALLOWED_QUANTITY_UNITS = ['L', 'kWh'] as const satisfies readonly GarageQuantityUnit[];

export const ALLOWED_ODOMETER_SOURCES = [
  'manual',
  'service',
  'refuel',
  'inspection',
] as const satisfies readonly GarageOdometerSource[];

export const ALLOWED_SAVED_SIMULATION_TYPES = [
  'finance',
  'amortization',
  'consortium',
  'fuel',
  'ownership',
  'depreciation',
] as const satisfies readonly SavedSimulationType[];

export const MAX_SIMULATION_SNAPSHOT_JSON_CHARS = 8_192;

const FORBIDDEN_SNAPSHOT_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export function deduplicateVersionIds(versionIds: readonly string[]): string[] {
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const rawId of versionIds) {
    const normalized = rawId.trim().toLowerCase();
    if (!seen.has(normalized)) {
      seen.add(normalized);
      unique.push(normalized);
    }
  }
  return unique;
}

export function hasForbiddenSnapshotKeys(value: unknown, depth = 0): boolean {
  if (value === null || typeof value !== 'object') {
    return false;
  }
  if (depth > 12) {
    return true;
  }
  if (Array.isArray(value)) {
    return value.some((item) => hasForbiddenSnapshotKeys(item, depth + 1));
  }
  const proto = Object.getPrototypeOf(value) as unknown;
  if (proto !== Object.prototype && proto !== null) {
    return true;
  }
  for (const key of Object.keys(value as Record<string, unknown>)) {
    if (FORBIDDEN_SNAPSHOT_KEYS.has(key)) {
      return true;
    }
    if (hasForbiddenSnapshotKeys((value as Record<string, unknown>)[key], depth + 1)) {
      return true;
    }
  }
  return false;
}

export function getSerializedSnapshotLength(value: Record<string, unknown>): number | null {
  try {
    const serialized = JSON.stringify(value);
    return typeof serialized === 'string' ? serialized.length : null;
  } catch {
    return null;
  }
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO_DATE_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;
const BRL_2DP_REGEX = /^\d+(?:\.\d{1,2})?$/;
const BRL_3DP_REGEX = /^\d+(?:\.\d{1,3})?$/;
const QUANTITY_3DP_REGEX = /^\d+(?:\.\d{1,3})?$/;
const FIPE_CODE_REGEX = /^\d{6}-\d$/;

const MAX_MONETARY_BRL = new MoneyDecimal('999999999.99');
const MAX_UNIT_PRICE_BRL = new MoneyDecimal('999999.999');
const MAX_QUANTITY = new MoneyDecimal('10000');

export function isValidIsoCalendarDate(value: string): boolean {
  const match = ISO_DATE_REGEX.exec(value);
  if (!match) return false;
  const year = Number.parseInt(match[1] ?? '', 10);
  const month = Number.parseInt(match[2] ?? '', 10);
  const day = Number.parseInt(match[3] ?? '', 10);
  if (year < 1950 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() + 1 === month &&
    date.getUTCDate() === day
  );
}

export const UuidParamSchema = z
  .string({ error: 'Identificador UUID obrigatório.' })
  .trim()
  .regex(UUID_REGEX, 'Identificador UUID inválido.');

export const IsoDateSchema = z
  .string({ error: 'Informe uma data no formato YYYY-MM-DD.' })
  .trim()
  .refine(isValidIsoCalendarDate, 'Data inválida. Use o formato YYYY-MM-DD entre 1950 e 2100.');

export const NonNegativeBrlSchema = z
  .string({ error: 'Informe um valor monetário em reais (ex.: "1250.50").' })
  .trim()
  .regex(BRL_2DP_REGEX, 'Valor monetário inválido. Use formato decimal com até 2 casas (ex.: "450.00").')
  .refine((val) => {
    try {
      const dec = toDecimal(val);
      return dec.gte(ZERO) && dec.lte(MAX_MONETARY_BRL);
    } catch {
      return false;
    }
  }, 'Valor monetário fora dos limites permitidos.');

export const PositiveBrlSchema = z
  .string({ error: 'Informe um valor monetário positivo em reais.' })
  .trim()
  .regex(BRL_2DP_REGEX, 'Valor monetário inválido. Use formato decimal com até 2 casas (ex.: "250.00").')
  .refine((val) => {
    try {
      const dec = toDecimal(val);
      return dec.gt(ZERO) && dec.lte(MAX_MONETARY_BRL) && brlToCents(val) > 0n;
    } catch {
      return false;
    }
  }, 'Valor monetário deve ser estritamente positivo.');

export const PositiveUnitPriceBrlSchema = z
  .string({ error: 'Informe o preço unitário positivo em reais.' })
  .trim()
  .regex(BRL_3DP_REGEX, 'Preço unitário inválido. Use formato decimal (ex.: "5.89").')
  .refine((val) => {
    try {
      const dec = toDecimal(val);
      return dec.gt(ZERO) && dec.lte(MAX_UNIT_PRICE_BRL) && brlToCents(val) > 0n;
    } catch {
      return false;
    }
  }, 'Preço unitário deve ser maior que zero.');

export const PositiveQuantitySchema = z
  .string({ error: 'Informe a quantidade abastecida/recarregada.' })
  .trim()
  .regex(QUANTITY_3DP_REGEX, 'Quantidade inválida. Use formato decimal com até 3 casas (ex.: "42.500").')
  .refine((val) => {
    try {
      const dec = toDecimal(val);
      return dec.gt(ZERO) && dec.lte(MAX_QUANTITY);
    } catch {
      return false;
    }
  }, 'Quantidade deve ser maior que zero e até 10000.');

export const FipeCodeSchema = z
  .string({ error: 'Código FIPE inválido.' })
  .trim()
  .regex(FIPE_CODE_REGEX, 'Código FIPE deve estar no formato 000000-0.');

export const OdometerKmSchema = z
  .number({ error: 'Quilometragem deve ser um número inteiro.' })
  .int('Quilometragem deve ser um número inteiro.')
  .min(0, 'Quilometragem não pode ser negativa.')
  .max(9_999_999, 'Quilometragem excede o limite permitido.');

export const ModelYearSchema = z
  .number({ error: 'Ano-modelo deve ser um número inteiro.' })
  .int('Ano-modelo deve ser um número inteiro.')
  .min(1950, 'Ano-modelo mínimo é 1950.')
  .max(2100, 'Ano-modelo máximo é 2100.');

// Strictly reject unrecognized fields (e.g. placa, plate, renavam, cpf, ownerId, role)
export const AddFavoriteBodySchema = z.strictObject({
  versionId: UuidParamSchema,
});

export const CreateGarageVehicleSchema = z.strictObject({
  nickname: z
    .string({ error: 'Informe um apelido para o veículo.' })
    .trim()
    .min(1, 'Informe um apelido para o veículo.')
    .max(80, 'Apelido deve ter no máximo 80 caracteres.'),
  versionId: UuidParamSchema.nullable().optional(),
  fipeCode: FipeCodeSchema.nullable().optional(),
  modelYear: ModelYearSchema.nullable().optional(),
  purchaseDate: IsoDateSchema.nullable().optional(),
  purchasePriceBrl: NonNegativeBrlSchema.nullable().optional(),
  currentOdometerKm: OdometerKmSchema.nullable().optional(),
  notes: z.string().trim().max(1000, 'Observações excedem 1000 caracteres.').nullable().optional(),
});

export const UpdateGarageVehicleSchema = z
  .strictObject({
    nickname: z
      .string({ error: 'Apelido deve ser uma string.' })
      .trim()
      .min(1, 'Apelido não pode ser vazio.')
      .max(80, 'Apelido deve ter no máximo 80 caracteres.')
      .optional(),
    versionId: UuidParamSchema.nullable().optional(),
    fipeCode: FipeCodeSchema.nullable().optional(),
    modelYear: ModelYearSchema.nullable().optional(),
    purchaseDate: IsoDateSchema.nullable().optional(),
    purchasePriceBrl: NonNegativeBrlSchema.nullable().optional(),
    currentOdometerKm: OdometerKmSchema.nullable().optional(),
    notes: z.string().trim().max(1000, 'Observações excedem 1000 caracteres.').nullable().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: 'Informe ao menos um campo válido para atualizar.',
  });

export const CreateGarageServiceSchema = z.strictObject({
  serviceDate: IsoDateSchema,
  odometerKm: OdometerKmSchema.nullable().optional(),
  category: z
    .string({ error: 'Informe a categoria do serviço.' })
    .trim()
    .min(1, 'Informe a categoria do serviço.')
    .max(60, 'Categoria excede 60 caracteres.'),
  description: z
    .string({ error: 'Informe a descrição do serviço.' })
    .trim()
    .min(1, 'Informe a descrição do serviço.')
    .max(400, 'Descrição excede 400 caracteres.'),
  costBrl: NonNegativeBrlSchema,
  nextServiceDate: IsoDateSchema.nullable().optional(),
  nextServiceKm: OdometerKmSchema.nullable().optional(),
});

export const CreateGarageRefuelSchema = z.strictObject({
  refuelDate: IsoDateSchema,
  odometerKm: OdometerKmSchema,
  fuelType: z
    .string({ error: 'Informe o tipo de combustível ou recarga.' })
    .trim()
    .min(1, 'Informe o tipo de combustível ou recarga.')
    .max(40, 'Tipo de combustível excede 40 caracteres.'),
  quantity: PositiveQuantitySchema,
  quantityUnit: z.enum(ALLOWED_QUANTITY_UNITS).default('L'),
  unitPriceBrl: PositiveUnitPriceBrlSchema,
  totalCostBrl: PositiveBrlSchema.optional(),
  fullTank: z.boolean().default(true),
});

export const CreateGarageExpenseSchema = z.strictObject({
  expenseDate: IsoDateSchema,
  category: z.enum(ALLOWED_EXPENSE_CATEGORIES, {
    error: 'Categoria de despesa inválida.',
  }),
  description: z
    .string()
    .trim()
    .max(400, 'Descrição excede 400 caracteres.')
    .nullable()
    .optional(),
  amountBrl: NonNegativeBrlSchema,
});

export const CreateGarageOdometerSchema = z.strictObject({
  recordedDate: IsoDateSchema,
  odometerKm: OdometerKmSchema,
  source: z.enum(ALLOWED_ODOMETER_SOURCES).default('manual'),
});

export const CreateSavedComparisonSchema = z
  .strictObject({
    title: z
      .string({ error: 'Título deve ser uma string.' })
      .trim()
      .min(1, 'Título não pode ser vazio.')
      .max(120, 'Título deve ter no máximo 120 caracteres.')
      .optional()
      .nullable(),
    versionIds: z
      .array(UuidParamSchema, { error: 'Informe uma lista de 2 a 4 versões UUID.' })
      .min(2, 'Selecione ao menos 2 versões para comparar.')
      .max(4, 'Selecione no máximo 4 versões para comparar.'),
    onlyDifferences: z.boolean({ error: 'onlyDifferences deve ser booleano.' }).optional(),
  })
  .refine((value) => deduplicateVersionIds(value.versionIds).length >= 2, {
    path: ['versionIds'],
    message: 'Informe ao menos 2 versões distintas para salvar a comparação.',
  });

const BoundedSnapshotSchema = z
  .unknown()
  .refine(
    (val): val is Record<string, unknown> =>
      val !== null && typeof val === 'object' && !Array.isArray(val),
    { message: 'Snapshot deve ser um objeto JSON válido.' },
  )
  .refine((val) => !hasForbiddenSnapshotKeys(val), {
    message: 'Snapshot contém chaves não permitidas ou profundidade excessiva.',
  })
  .pipe(z.record(z.string(), z.unknown()))
  .refine(
    (val) => {
      const length = getSerializedSnapshotLength(val);
      return length !== null && length <= MAX_SIMULATION_SNAPSHOT_JSON_CHARS;
    },
    {
      message: `Snapshot excede o limite máximo de ${MAX_SIMULATION_SNAPSHOT_JSON_CHARS} caracteres.`,
    },
  );

export const CreateSavedSimulationSchema = z.strictObject({
  simulationType: z.enum(ALLOWED_SAVED_SIMULATION_TYPES, {
    error: 'Tipo de simulação inválido.',
  }),
  formulaVersion: z
    .string({ error: 'Informe a versão da fórmula utilizada.' })
    .trim()
    .min(1, 'Versão da fórmula não pode ser vazia.')
    .max(48, 'Versão da fórmula excede 48 caracteres.'),
  title: z
    .string({ error: 'Título deve ser uma string.' })
    .trim()
    .min(1, 'Título não pode ser vazio.')
    .max(120, 'Título deve ter no máximo 120 caracteres.')
    .optional()
    .nullable(),
  versionId: UuidParamSchema.optional().nullable(),
  assumptionsSnapshot: BoundedSnapshotSchema,
  resultSummarySnapshot: BoundedSnapshotSchema,
});

export type CreateGarageVehicleInput = z.infer<typeof CreateGarageVehicleSchema>;
export type UpdateGarageVehicleInput = z.infer<typeof UpdateGarageVehicleSchema>;
export type CreateGarageServiceInput = z.infer<typeof CreateGarageServiceSchema>;
export type CreateGarageRefuelInput = z.infer<typeof CreateGarageRefuelSchema>;
export type CreateGarageExpenseInput = z.infer<typeof CreateGarageExpenseSchema>;
export type CreateGarageOdometerInput = z.infer<typeof CreateGarageOdometerSchema>;
export type CreateSavedComparisonInput = z.infer<typeof CreateSavedComparisonSchema>;
export type CreateSavedSimulationInput = z.infer<typeof CreateSavedSimulationSchema>;

// ============================================================================
// Exact Decimal / Monetary Helpers
// ============================================================================

export function parseBrlDecimalToCents(rawBrl: string): bigint {
  const trimmed = rawBrl.trim();
  if (!BRL_3DP_REGEX.test(trimmed)) {
    throw new DomainError(
      'VALIDATION_ERROR',
      `Valor monetário BRL inválido: "${rawBrl}".`,
      400,
    );
  }
  return brlToCents(trimmed);
}

export function formatCentsToBrlDecimal(cents: bigint): string {
  return centsToBrl(cents);
}

export function normalizeQuantityDecimal(rawQuantity: string): string {
  const dec = toDecimal(rawQuantity).toDecimalPlaces(3, Decimal.ROUND_HALF_UP);
  return dec.toFixed(3);
}

export function computeRefuelTotalCostCents(
  quantity: string,
  unitPriceBrl: string,
  explicitTotalCostBrl?: string,
): bigint {
  const cents = explicitTotalCostBrl
    ? parseBrlDecimalToCents(explicitTotalCostBrl)
    : brlToCents(toDecimal(quantity).mul(toDecimal(unitPriceBrl)));

  if (cents <= 0n) {
    throw new DomainError(
      'VALIDATION_ERROR',
      'O valor total do abastecimento deve ser estritamente positivo.',
      400,
      [{ field: 'totalCostBrl', message: 'Total calculado deve ser maior que R$ 0,00.' }],
    );
  }

  return cents;
}

// ============================================================================
// Stored Persistence Records & Repository Port
// ============================================================================

export interface FavoriteRecord {
  id: string;
  ownerId: string;
  versionId: string;
  createdAt: Date;
}

export interface GarageVehicleRecord {
  id: string;
  ownerId: string;
  versionId: string | null;
  fipeCode: string | null;
  nickname: string;
  modelYear: number | null;
  purchaseDate: string | null;
  purchasePriceCents: bigint | null;
  currentOdometerKm: number | null;
  notes: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface GarageServiceRecord {
  id: string;
  ownerId: string;
  garageVehicleId: string;
  serviceDate: string;
  odometerKm: number | null;
  category: string;
  description: string;
  costCents: bigint;
  nextServiceDate: string | null;
  nextServiceKm: number | null;
  createdAt: Date;
}

export interface GarageRefuelRecord {
  id: string;
  ownerId: string;
  garageVehicleId: string;
  refuelDate: string;
  odometerKm: number;
  fuelType: string;
  quantity: string;
  quantityUnit: GarageQuantityUnit;
  unitPriceCents: bigint;
  totalCostCents: bigint;
  fullTank: boolean;
  createdAt: Date;
}

export interface GarageExpenseRecord {
  id: string;
  ownerId: string;
  garageVehicleId: string;
  expenseDate: string;
  category: GarageExpenseCategory;
  description: string | null;
  amountCents: bigint;
  createdAt: Date;
}

export interface GarageOdometerRecord {
  id: string;
  ownerId: string;
  garageVehicleId: string;
  recordedDate: string;
  odometerKm: number;
  source: GarageOdometerSource;
  createdAt: Date;
}

export interface SavedComparisonRecord {
  id: string;
  ownerId: string;
  title: string | null;
  versionIds: string[];
  onlyDifferences: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface SavedSimulationRecord {
  id: string;
  ownerId: string;
  simulationType: SavedSimulationType;
  formulaVersion: string;
  title: string | null;
  versionId: string | null;
  assumptionsSnapshot: Record<string, unknown>;
  resultSummarySnapshot: Record<string, unknown>;
  createdAt: Date;
  updatedAt: Date;
}

export interface FipeSnapshotPrice {
  priceBrl: string;
  referenceMonth: string;
}

export interface GarageRepository {
  // Catalog lookup helpers
  versionExists(versionId: string): Promise<boolean>;
  fipeCodeExists(fipeCode: string): Promise<boolean>;
  getCatalogSummariesByVersionIds(
    versionIds: readonly string[],
  ): Promise<Map<string, CatalogVehicleSummary>>;
  getLatestFipeSnapshotByCode(
    fipeCode: string,
    modelYear: number | null,
  ): Promise<FipeSnapshotPrice | null>;

  // Favorites (strictly owner-scoped)
  listFavorites(ownerId: string): Promise<FavoriteRecord[]>;
  addFavorite(ownerId: string, versionId: string): Promise<FavoriteRecord>;
  removeFavorite(ownerId: string, versionId: string): Promise<boolean>;

  // Garage vehicles (strictly owner-scoped)
  listVehicles(ownerId: string): Promise<GarageVehicleRecord[]>;
  findVehicleById(ownerId: string, vehicleId: string): Promise<GarageVehicleRecord | null>;
  createVehicle(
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
  ): Promise<GarageVehicleRecord>;
  updateVehicle(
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
  ): Promise<GarageVehicleRecord | null>;
  deleteVehicle(ownerId: string, vehicleId: string): Promise<boolean>;

  // Services (strictly owner + vehicle scoped)
  listServices(ownerId: string, vehicleId?: string): Promise<GarageServiceRecord[]>;
  createService(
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
  ): Promise<GarageServiceRecord>;
  deleteService(ownerId: string, vehicleId: string, entryId: string): Promise<boolean>;

  // Refuels (strictly owner + vehicle scoped)
  listRefuels(ownerId: string, vehicleId?: string): Promise<GarageRefuelRecord[]>;
  createRefuel(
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
  ): Promise<GarageRefuelRecord>;
  deleteRefuel(ownerId: string, vehicleId: string, entryId: string): Promise<boolean>;

  // Expenses (strictly owner + vehicle scoped)
  listExpenses(ownerId: string, vehicleId?: string): Promise<GarageExpenseRecord[]>;
  createExpense(
    ownerId: string,
    vehicleId: string,
    input: {
      expenseDate: string;
      category: GarageExpenseCategory;
      description: string | null;
      amountCents: bigint;
    },
  ): Promise<GarageExpenseRecord>;
  deleteExpense(ownerId: string, vehicleId: string, entryId: string): Promise<boolean>;

  // Odometer (strictly owner + vehicle scoped)
  listOdometer(ownerId: string, vehicleId?: string): Promise<GarageOdometerRecord[]>;
  createOdometer(
    ownerId: string,
    vehicleId: string,
    input: {
      recordedDate: string;
      odometerKm: number;
      source: GarageOdometerSource;
    },
  ): Promise<GarageOdometerRecord>;

  // Saved comparisons (strictly owner-scoped)
  listSavedComparisons(ownerId: string): Promise<SavedComparisonRecord[]>;
  createSavedComparison(
    ownerId: string,
    input: {
      title: string | null;
      versionIds: string[];
      onlyDifferences: boolean;
    },
  ): Promise<SavedComparisonRecord>;
  deleteSavedComparison(ownerId: string, comparisonId: string): Promise<boolean>;

  // Saved simulations (strictly owner-scoped)
  listSavedSimulations(
    ownerId: string,
    simulationType?: SavedSimulationType,
  ): Promise<SavedSimulationRecord[]>;
  createSavedSimulation(
    ownerId: string,
    input: {
      simulationType: SavedSimulationType;
      formulaVersion: string;
      title: string | null;
      versionId: string | null;
      assumptionsSnapshot: Record<string, unknown>;
      resultSummarySnapshot: Record<string, unknown>;
    },
  ): Promise<SavedSimulationRecord>;
  deleteSavedSimulation(ownerId: string, simulationId: string): Promise<boolean>;
}

// ============================================================================
// Pure Domain Computations (Real Fuel Averages, Spend Sums & Next Service Alert)
// ============================================================================

function normalizeFuelGroupKey(fuelType: string): string {
  return fuelType
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

/**
 * Computes real fuel consumption averages strictly separated by `(fuelType, quantityUnit)`.
 * - Only valid intervals anchored and closed by `fullTank === true` are counted (including
 *   cumulative partial fills between two full-tank readings).
 * - Non-increasing odometer intervals (`odometerKm <= previousFullOdometer`) are ignored.
 * - `quantityUnit === 'L'` produces `km/l` (`deltaKm / totalLiters`, 2 dp).
 * - `quantityUnit === 'kWh'` produces `kWh/100km` (`(totalKwh / deltaKm) * 100`, 2 dp).
 * - Never mixes `L` with `kWh` and never mixes distinct fuel types (e.g. Gasolina vs Etanol).
 */
export function computeGarageFuelAverages(
  refuels: readonly Pick<
    GarageRefuelRecord,
    'id' | 'refuelDate' | 'odometerKm' | 'fuelType' | 'quantity' | 'quantityUnit' | 'fullTank' | 'createdAt'
  >[],
): GarageFuelAverage[] {
  // Sort ALL refuels of the vehicle chronologically first so alternating fuels in a flex vehicle
  // (e.g., Gasolina -> Etanol -> Gasolina) reset the active interval anchor instead of overstating distance.
  const sortedAll = [...refuels].sort((a, b) => {
    const dateCmp = a.refuelDate.localeCompare(b.refuelDate);
    if (dateCmp !== 0) return dateCmp;
    if (a.odometerKm !== b.odometerKm) return a.odometerKm - b.odometerKm;
    return a.createdAt.getTime() - b.createdAt.getTime();
  });

  const totalsByFuelKey = new Map<
    string,
    {
      displayFuelType: string;
      quantityUnit: GarageQuantityUnit;
      totalDistanceKm: number;
      totalQuantity: Decimal;
      sampleIntervals: number;
    }
  >();

  let activeFuelKey: string | null = null;
  let lastFullOdometer: number | null = null;
  let pendingQuantity = ZERO;

  for (const entry of sortedAll) {
    const normalizedFuel = normalizeFuelGroupKey(entry.fuelType);
    if (!normalizedFuel) {
      activeFuelKey = null;
      lastFullOdometer = null;
      pendingQuantity = ZERO;
      continue;
    }

    let qty: Decimal;
    try {
      qty = toDecimal(entry.quantity);
    } catch {
      continue;
    }
    if (qty.lte(ZERO)) continue;

    const fuelKey = `${normalizedFuel}::${entry.quantityUnit}`;

    // Fuel or unit switched chronologically -> reset interval anchor cleanly (never bridge across another fuel)
    if (activeFuelKey !== fuelKey) {
      activeFuelKey = fuelKey;
      if (entry.fullTank) {
        lastFullOdometer = entry.odometerKm;
        pendingQuantity = ZERO;
      } else {
        lastFullOdometer = null;
        pendingQuantity = ZERO;
      }
      continue;
    }

    if (lastFullOdometer === null) {
      if (entry.fullTank) {
        lastFullOdometer = entry.odometerKm;
        pendingQuantity = ZERO;
      }
      continue;
    }

    if (entry.odometerKm <= lastFullOdometer) {
      // Ignore non-increasing odometer intervals strictly.
      continue;
    }

    pendingQuantity = pendingQuantity.plus(qty);

    if (entry.fullTank) {
      const deltaKm = entry.odometerKm - lastFullOdometer;
      if (deltaKm > 0 && pendingQuantity.gt(ZERO)) {
        const bucket = totalsByFuelKey.get(fuelKey) ?? {
          displayFuelType: entry.fuelType.trim(),
          quantityUnit: entry.quantityUnit,
          totalDistanceKm: 0,
          totalQuantity: ZERO,
          sampleIntervals: 0,
        };
        bucket.totalDistanceKm += deltaKm;
        bucket.totalQuantity = bucket.totalQuantity.plus(pendingQuantity);
        bucket.sampleIntervals += 1;
        totalsByFuelKey.set(fuelKey, bucket);
      }
      lastFullOdometer = entry.odometerKm;
      pendingQuantity = ZERO;
    }
  }

  const averages: GarageFuelAverage[] = [];

  for (const group of totalsByFuelKey.values()) {
    const { sampleIntervals, totalDistanceKm, totalQuantity } = group;
    if (sampleIntervals === 0 || totalDistanceKm <= 0 || totalQuantity.lte(ZERO)) {
      continue;
    }

    const distanceDec = new MoneyDecimal(totalDistanceKm);
    if (group.quantityUnit === 'L') {
      const kmPerLiter = distanceDec
        .div(totalQuantity)
        .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
        .toFixed(2);
      averages.push({
        fuelType: group.displayFuelType,
        unit: 'km/l',
        averageValue: kmPerLiter,
        sampleIntervals,
        totalDistanceKm,
      });
    } else {
      const kwhPer100Km = totalQuantity
        .div(distanceDec)
        .mul(100)
        .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
        .toFixed(2);
      averages.push({
        fuelType: group.displayFuelType,
        unit: 'kWh/100km',
        averageValue: kwhPer100Km,
        sampleIntervals,
        totalDistanceKm,
      });
    }
  }

  return averages.sort((a, b) => {
    const unitCmp = a.unit.localeCompare(b.unit);
    if (unitCmp !== 0) return unitCmp;
    return a.fuelType.localeCompare(b.fuelType);
  });
}

export function computeNextServiceAlert(
  services: readonly Pick<
    GarageServiceRecord,
    'serviceDate' | 'description' | 'nextServiceDate' | 'nextServiceKm' | 'createdAt'
  >[],
  currentOdometerKm: number | null,
): GarageVehicleSummary['metrics']['nextServiceAlert'] {
  const scheduled = services.filter(
    (service) => service.nextServiceDate !== null || service.nextServiceKm !== null,
  );
  if (scheduled.length === 0) {
    return null;
  }

  const ordered = [...scheduled].sort((a, b) => {
    const dateCmp = b.serviceDate.localeCompare(a.serviceDate);
    if (dateCmp !== 0) return dateCmp;
    return b.createdAt.getTime() - a.createdAt.getTime();
  });

  const selected = ordered[0];
  if (!selected) return null;

  const remainingKm =
    selected.nextServiceKm !== null && currentOdometerKm !== null
      ? selected.nextServiceKm - currentOdometerKm
      : null;

  return {
    serviceDescription: selected.description,
    nextServiceDate: selected.nextServiceDate,
    nextServiceKm: selected.nextServiceKm,
    remainingKm,
  };
}

export function computeGarageVehicleMetrics(input: {
  services: readonly GarageServiceRecord[];
  refuels: readonly GarageRefuelRecord[];
  expenses: readonly GarageExpenseRecord[];
  currentOdometerKm: number | null;
}): GarageVehicleSummary['metrics'] {
  let totalServicesCents = 0n;
  for (const s of input.services) {
    totalServicesCents += s.costCents;
  }

  let totalRefuelsCents = 0n;
  for (const r of input.refuels) {
    totalRefuelsCents += r.totalCostCents;
  }

  let totalExpensesCents = 0n;
  for (const e of input.expenses) {
    totalExpensesCents += e.amountCents;
  }

  const totalTrackedCents = totalServicesCents + totalRefuelsCents + totalExpensesCents;

  return {
    totalServicesCostBrl: centsToBrl(totalServicesCents),
    totalRefuelsCostBrl: centsToBrl(totalRefuelsCents),
    totalExpensesCostBrl: centsToBrl(totalExpensesCents),
    totalTrackedSpendBrl: centsToBrl(totalTrackedCents),
    servicesCount: input.services.length,
    refuelsCount: input.refuels.length,
    expensesCount: input.expenses.length,
    fuelAverages: computeGarageFuelAverages(input.refuels),
    nextServiceAlert: computeNextServiceAlert(input.services, input.currentOdometerKm),
  };
}

export function toGarageServiceItem(record: GarageServiceRecord): GarageServiceItem {
  return {
    id: record.id,
    garageVehicleId: record.garageVehicleId,
    serviceDate: record.serviceDate,
    odometerKm: record.odometerKm,
    category: record.category,
    description: record.description,
    costBrl: centsToBrl(record.costCents),
    nextServiceDate: record.nextServiceDate,
    nextServiceKm: record.nextServiceKm,
    createdAt: record.createdAt.toISOString(),
  };
}

export function toGarageRefuelItem(record: GarageRefuelRecord): GarageRefuelItem {
  return {
    id: record.id,
    garageVehicleId: record.garageVehicleId,
    refuelDate: record.refuelDate,
    odometerKm: record.odometerKm,
    fuelType: record.fuelType,
    quantity: record.quantity,
    quantityUnit: record.quantityUnit,
    unitPriceBrl: centsToBrl(record.unitPriceCents),
    totalCostBrl: centsToBrl(record.totalCostCents),
    fullTank: record.fullTank,
    createdAt: record.createdAt.toISOString(),
  };
}

export function toGarageExpenseItem(record: GarageExpenseRecord): GarageExpenseItem {
  return {
    id: record.id,
    garageVehicleId: record.garageVehicleId,
    expenseDate: record.expenseDate,
    category: record.category,
    description: record.description,
    amountBrl: centsToBrl(record.amountCents),
    createdAt: record.createdAt.toISOString(),
  };
}

export function toGarageOdometerItem(record: GarageOdometerRecord): GarageOdometerItem {
  return {
    id: record.id,
    garageVehicleId: record.garageVehicleId,
    recordedDate: record.recordedDate,
    odometerKm: record.odometerKm,
    source: record.source,
    createdAt: record.createdAt.toISOString(),
  };
}
