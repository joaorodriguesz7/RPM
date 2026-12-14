import { sanitizeErrorMessage } from '@/infrastructure/db/env';
import {
  getCatalogService,
  type CatalogService,
} from '@/modules/catalog/application/catalog-service';
import { VehicleIdParamSchema } from '@/modules/catalog/domain/catalog-contracts';
import {
  getMarketService,
  type MarketService,
} from '@/modules/market/application/market-service';
import type {
  CompareVehicleColumnData,
  CompareVehiclesResponse,
  VehicleConsumptionRecord,
  VehicleDetailResponse,
  VehicleSpecItem,
} from '@/shared/api-contracts';
import { DomainError } from '@/shared/errors';
import { toDecimal } from '@/shared/money';
import {
  EquipmentStatusSchema,
  type DataStatus,
  type EquipmentStatus,
} from '@/shared/provenance';
import {
  computeCostPerCvBrl,
  computeSpecificPowerCvPerLiter,
  computeSpecificTorqueNmPerLiter,
  computeWeightToPowerKgPerCv,
  normalizePowerToCv,
  normalizeTorqueToNm,
  type FuelType,
  type PowerUnit,
  type TorqueUnit,
} from '@/shared/units';
import {
  COMPARISON_LIMITS,
  compareVehicleVersions,
  type ComparableVehicleVersion,
  type ComparisonEquipmentEntry,
  type ComparisonResult,
  type ComparisonSpecEntry,
  type CoreMetricValue,
} from '../domain/comparison-engine';

const POSITIVE_DECIMAL_REGEX = /^\d+(?:\.\d+)?$/;
const ENGINE_SUMMARY_POWER_CV_REGEX = /\b(\d+(?:\.\d+)?)\s*cv\b/i;
const ENGINE_SUMMARY_DISPLACEMENT_CC_REGEX = /\b(\d+(?:\.\d+)?)\s*(?:cm³|(?:cm3|cc)\b)/i;

const POWER_SPEC_KEYS = [
  'power_cv',
  'power_cv_ethanol',
  'power_cv_gasoline',
  'ice_power_cv_gasoline',
] as const;

const TORQUE_SPEC_KEYS = [
  'torque_nm',
  'torque_nm_ethanol',
  'torque_nm_gasoline',
  'torque_kgfm',
] as const;

const CONSUMPTION_FUEL_PRIORITY: readonly FuelType[] = [
  'gasoline',
  'diesel',
  'electric',
  'hybrid',
  'flex',
  'ethanol',
];

const CONSUMPTION_CYCLE_LABELS: Record<VehicleConsumptionRecord['cycle'], string> = {
  urban: 'Consumo urbano (Inmetro PBEV)',
  highway: 'Consumo rodoviário (Inmetro PBEV)',
  combined: 'Consumo combinado (Inmetro PBEV)',
};

const FUEL_PT_LABELS: Record<FuelType, string> = {
  gasoline: 'gasolina',
  ethanol: 'etanol',
  flex: 'flex',
  diesel: 'diesel',
  electric: 'elétrico',
  hybrid: 'híbrido',
};

export interface ComparisonServiceDependencies {
  getCatalogService?: () => Pick<CatalogService, 'getVehicleDetail'>;
  getMarketService?: () => Pick<MarketService, 'getVehicleHistory'>;
  now?: () => Date;
}

export interface CompareVehiclesInput {
  ids: readonly string[];
  onlyDifferences?: boolean;
  minIds?: number;
}

export function isDbNotConfiguredError(error: unknown): boolean {
  return (
    error instanceof DomainError &&
    error.code === 'SERVICE_UNAVAILABLE' &&
    error.message.includes('DATABASE_URL ausente')
  );
}

function parsePositiveDecimalString(raw: string | null | undefined): string | null {
  if (raw === null || raw === undefined) return null;
  const trimmed = raw.trim();
  if (!POSITIVE_DECIMAL_REGEX.test(trimmed)) return null;
  try {
    const decimal = toDecimal(trimmed);
    return decimal.gt(0) ? trimmed : null;
  } catch {
    return null;
  }
}

export function normalizeFuelType(raw: string | null | undefined): FuelType | null {
  if (!raw) return null;
  const normalized = raw
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  switch (normalized) {
    case 'gasoline':
    case 'gasolina':
      return 'gasoline';
    case 'ethanol':
    case 'etanol':
    case 'alcool':
      return 'ethanol';
    case 'flex':
    case 'bi-fuel':
    case 'bifuel':
      return 'flex';
    case 'diesel':
      return 'diesel';
    case 'electric':
    case 'eletrico':
    case 'bev':
    case 'ev':
      return 'electric';
    case 'hybrid':
    case 'hibrido':
    case 'plug_in_hybrid':
    case 'plug-in hybrid':
    case 'hibrido plug-in':
    case 'phev':
    case 'hev':
    case 'mhev':
    case 'hybrid_flex':
      return 'hybrid';
    default:
      return null;
  }
}

function normalizePowerUnit(rawUnit: string | null | undefined): PowerUnit {
  const normalized = rawUnit?.trim().toLowerCase();
  if (normalized === 'hp' || normalized === 'bhp') return 'hp';
  if (normalized === 'kw') return 'kW';
  return 'cv';
}

function normalizeTorqueUnit(specKey: string, rawUnit: string | null | undefined): TorqueUnit {
  const compactUnit = rawUnit?.trim().toLowerCase().replace(/[\s.·]/g, '');
  if (specKey === 'torque_kgfm' || compactUnit === 'kgfm') return 'kgfm';
  return 'Nm';
}

function normalizeEquipmentStatus(rawStatus: string): EquipmentStatus {
  if (rawStatus === 'present') return 'standard';
  const parsed = EquipmentStatusSchema.safeParse(rawStatus);
  return parsed.success ? parsed.data : 'unknown';
}

function findVerifiedSpecByKeys(
  specs: readonly VehicleSpecItem[],
  keys: readonly string[],
): { spec: VehicleSpecItem; value: string } | null {
  for (const key of keys) {
    const found = specs.find((spec) => spec.key === key && spec.status === 'verified');
    if (found) {
      const value = parsePositiveDecimalString(found.value);
      if (value !== null) {
        return { spec: found, value };
      }
    }
  }
  return null;
}

function findFirstStatusByKeys(
  specs: readonly VehicleSpecItem[],
  keys: readonly string[],
): DataStatus | null {
  for (const key of keys) {
    const found = specs.find((spec) => spec.key === key);
    if (found) {
      return found.status;
    }
  }
  return null;
}

function extractCoreCurbWeightKg(
  detail: VehicleDetailResponse['data'],
): CoreMetricValue<'kg'> {
  const verified = findVerifiedSpecByKeys(detail.specs, ['curb_weight_kg']);
  if (verified) {
    const evidence = verified.spec.evidence[0];
    return {
      value: verified.value,
      unit: 'kg',
      status: 'verified',
      ...(evidence ? { evidence } : {}),
    };
  }

  const fallbackStatus = findFirstStatusByKeys(detail.specs, ['curb_weight_kg']);
  return {
    value: null,
    unit: 'kg',
    status: fallbackStatus && fallbackStatus !== 'verified' ? fallbackStatus : 'unknown',
  };
}

function extractCorePower(
  detail: VehicleDetailResponse['data'],
): CoreMetricValue<PowerUnit> {
  const verified = findVerifiedSpecByKeys(detail.specs, POWER_SPEC_KEYS);
  if (verified) {
    const evidence = verified.spec.evidence[0];
    return {
      value: verified.value,
      unit: normalizePowerUnit(verified.spec.unit),
      fuelContext: normalizeFuelType(verified.spec.fuel),
      status: 'verified',
      ...(evidence ? { evidence } : {}),
    };
  }

  const summary = detail.vehicle.engineSummary;
  if (summary) {
    const match = ENGINE_SUMMARY_POWER_CV_REGEX.exec(summary);
    const verifiedFromSummary = parsePositiveDecimalString(match?.[1]);
    if (verifiedFromSummary !== null) {
      return {
        value: verifiedFromSummary,
        unit: 'cv',
        status: 'verified',
      };
    }
  }

  const fallbackStatus = findFirstStatusByKeys(detail.specs, POWER_SPEC_KEYS);
  return {
    value: null,
    unit: 'cv',
    status: fallbackStatus && fallbackStatus !== 'verified' ? fallbackStatus : 'unknown',
  };
}

function extractCoreTorque(
  detail: VehicleDetailResponse['data'],
): CoreMetricValue<TorqueUnit> {
  const verified = findVerifiedSpecByKeys(detail.specs, TORQUE_SPEC_KEYS);
  if (verified) {
    const evidence = verified.spec.evidence[0];
    return {
      value: verified.value,
      unit: normalizeTorqueUnit(verified.spec.key, verified.spec.unit),
      fuelContext: normalizeFuelType(verified.spec.fuel),
      status: 'verified',
      ...(evidence ? { evidence } : {}),
    };
  }

  const fallbackStatus = findFirstStatusByKeys(detail.specs, TORQUE_SPEC_KEYS);
  return {
    value: null,
    unit: 'Nm',
    status: fallbackStatus && fallbackStatus !== 'verified' ? fallbackStatus : 'unknown',
  };
}

function extractCoreDisplacementCc(
  detail: VehicleDetailResponse['data'],
  fuelType: FuelType,
): CoreMetricValue<'cc'> {
  if (fuelType === 'electric') {
    return {
      value: null,
      unit: 'cc',
      status: 'not_applicable',
    };
  }

  const verified = findVerifiedSpecByKeys(detail.specs, ['displacement_cc']);
  if (verified) {
    const evidence = verified.spec.evidence[0];
    return {
      value: verified.value,
      unit: 'cc',
      status: 'verified',
      ...(evidence ? { evidence } : {}),
    };
  }

  const summary = detail.vehicle.engineSummary;
  if (summary) {
    const match = ENGINE_SUMMARY_DISPLACEMENT_CC_REGEX.exec(summary);
    const verifiedFromSummary = parsePositiveDecimalString(match?.[1]);
    if (verifiedFromSummary !== null) {
      return {
        value: verifiedFromSummary,
        unit: 'cc',
        status: 'verified',
      };
    }
  }

  const fallbackStatus = findFirstStatusByKeys(detail.specs, ['displacement_cc']);
  return {
    value: null,
    unit: 'cc',
    status: fallbackStatus && fallbackStatus !== 'verified' ? fallbackStatus : 'unknown',
  };
}

function buildVehicleDisplayName(vehicle: VehicleDetailResponse['data']['vehicle']): string {
  const modelIncluded = vehicle.versionName
    .toLowerCase()
    .includes(vehicle.model.toLowerCase());
  const identity = modelIncluded
    ? `${vehicle.manufacturer} ${vehicle.versionName}`
    : `${vehicle.manufacturer} ${vehicle.model} ${vehicle.versionName}`;

  const yearTag = vehicle.isZeroKm
    ? '0 km'
    : vehicle.modelYear !== null
      ? String(vehicle.modelYear)
      : null;

  return yearTag ? `${identity.trim()} (${yearTag})` : identity.trim();
}

function consumptionFuelPriorityIndex(fuel: FuelType | null): number {
  if (!fuel) return CONSUMPTION_FUEL_PRIORITY.length;
  const idx = CONSUMPTION_FUEL_PRIORITY.indexOf(fuel);
  return idx === -1 ? CONSUMPTION_FUEL_PRIORITY.length : idx;
}

function mapSpecsAndConsumption(
  detail: VehicleDetailResponse['data'],
): ComparisonSpecEntry[] {
  const entries: ComparisonSpecEntry[] = [];
  const usedKeys = new Set<string>();

  for (const spec of detail.specs) {
    const fuelContext = normalizeFuelType(spec.fuel);
    let key = spec.key;

    if (usedKeys.has(key)) {
      const fuelSuffix =
        fuelContext ??
        spec.fuel
          ?.trim()
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '_');
      if (!fuelSuffix) continue;
      key = `${spec.key}_${fuelSuffix}`;
      if (usedKeys.has(key)) continue;
    }

    usedKeys.add(key);
    const evidence = spec.evidence[0];
    entries.push({
      key,
      label: spec.label,
      group: spec.group,
      value: spec.value,
      unit: spec.unit,
      status: spec.status,
      methodology: spec.methodology,
      fuelContext,
      ...(evidence ? { evidence } : {}),
    });
  }

  const cycles: readonly VehicleConsumptionRecord['cycle'][] = [
    'urban',
    'highway',
    'combined',
  ];

  for (const cycle of cycles) {
    const cycleRecords = detail.consumption
      .filter((record) => record.cycle === cycle && record.value.trim().length > 0)
      .sort((a, b) => {
        const aPriority = consumptionFuelPriorityIndex(normalizeFuelType(a.fuel));
        const bPriority = consumptionFuelPriorityIndex(normalizeFuelType(b.fuel));
        return aPriority - bPriority;
      });

    cycleRecords.forEach((record, index) => {
      const fuelContext = normalizeFuelType(record.fuel);
      const methodology = record.methodology.trim() || 'inmetro-pbev';
      const evidence = record.evidence[0];

      const baseKey = `pbev_consumption_${cycle}`;
      let key = baseKey;
      let label = CONSUMPTION_CYCLE_LABELS[cycle];

      if (index > 0 || usedKeys.has(baseKey)) {
        const fuelSuffix =
          fuelContext ??
          record.fuel
            .trim()
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '_');
        if (!fuelSuffix) return;
        key = `${baseKey}_${fuelSuffix}`;
        if (usedKeys.has(key)) return;
        const fuelLabel = fuelContext ? FUEL_PT_LABELS[fuelContext] : record.fuel.trim();
        label = `${CONSUMPTION_CYCLE_LABELS[cycle]} — ${fuelLabel}`;
      }

      usedKeys.add(key);
      entries.push({
        key,
        label,
        group: 'consumo',
        value: record.value.trim(),
        unit: record.unit,
        status: 'verified',
        methodology,
        fuelContext,
        ...(evidence ? { evidence } : {}),
      });
    });
  }

  return entries;
}

function mapEquipment(
  detail: VehicleDetailResponse['data'],
): ComparisonEquipmentEntry[] {
  const entries: ComparisonEquipmentEntry[] = [];
  const seen = new Set<string>();

  for (const item of detail.equipment) {
    if (seen.has(item.code)) continue;
    seen.add(item.code);
    const evidence = item.evidence[0];
    entries.push({
      key: item.code,
      label: item.name,
      group: item.category,
      status: normalizeEquipmentStatus(item.status),
      ...(evidence ? { evidence } : {}),
    });
  }

  return entries;
}

/**
 * Pure adapter from canonical HTTP vehicle detail into `ComparableVehicleVersion`
 * for the audited `ComparisonEngine`. Strictly preserves provenance, units,
 * methodologies, fuel contexts, and `Desconhecido ≠ Ausente` semantics.
 */
export function toComparableVehicleVersion(
  detail: VehicleDetailResponse['data'],
): ComparableVehicleVersion {
  const fuelType = normalizeFuelType(detail.vehicle.fuelType) ?? 'gasoline';
  const fipePriceValid = parsePositiveDecimalString(detail.vehicle.latestFipePriceBrl);
  const fipePriceValue =
    (detail.vehicle.fipeStatus === 'verified' || detail.vehicle.fipeStatus === 'stale') &&
    fipePriceValid !== null
      ? fipePriceValid
      : null;

  return {
    versionId: detail.vehicle.id,
    displayName: buildVehicleDisplayName(detail.vehicle),
    manufacturer: detail.vehicle.manufacturer,
    model: detail.vehicle.model,
    modelYear: detail.vehicle.modelYear,
    isZeroKm: detail.vehicle.isZeroKm,
    fuelType,
    fipePrice: {
      valueBrl: fipePriceValue,
      referenceMonth: detail.vehicle.latestFipeReferenceMonth ?? undefined,
      status: detail.vehicle.fipeStatus,
    },
    coreMetrics: {
      curbWeightKg: extractCoreCurbWeightKg(detail),
      power: extractCorePower(detail),
      torque: extractCoreTorque(detail),
      displacementCc: extractCoreDisplacementCc(detail, fuelType),
    },
    specs: mapSpecsAndConsumption(detail),
    equipment: mapEquipment(detail),
  };
}

function computeColumnDerivedMetrics(comparable: ComparableVehicleVersion): {
  weightToPowerKgPerCv: string | null;
  costPerCvBrl: string | null;
  specificPowerCvPerLiter: string | null;
  specificTorqueNmPerLiter: string | null;
} {
  const curbWeight =
    comparable.coreMetrics?.curbWeightKg?.status === 'verified'
      ? comparable.coreMetrics.curbWeightKg.value
      : null;

  let powerCv: ReturnType<typeof normalizePowerToCv> | null = null;
  if (
    comparable.coreMetrics?.power?.status === 'verified' &&
    comparable.coreMetrics.power.value !== null
  ) {
    try {
      powerCv = normalizePowerToCv(
        comparable.coreMetrics.power.value,
        comparable.coreMetrics.power.unit ?? 'cv',
      );
    } catch {
      powerCv = null;
    }
  }

  let torqueNm: ReturnType<typeof normalizeTorqueToNm> | null = null;
  if (
    comparable.coreMetrics?.torque?.status === 'verified' &&
    comparable.coreMetrics.torque.value !== null
  ) {
    try {
      torqueNm = normalizeTorqueToNm(
        comparable.coreMetrics.torque.value,
        comparable.coreMetrics.torque.unit ?? 'Nm',
      );
    } catch {
      torqueNm = null;
    }
  }

  const displacementCc =
    comparable.fuelType !== 'electric' &&
    comparable.coreMetrics?.displacementCc?.status === 'verified'
      ? comparable.coreMetrics.displacementCc.value
      : null;

  const verifiedFipeBrl =
    comparable.fipePrice?.status === 'verified' ? comparable.fipePrice.valueBrl : null;

  return {
    weightToPowerKgPerCv: computeWeightToPowerKgPerCv(curbWeight, powerCv),
    costPerCvBrl: computeCostPerCvBrl(verifiedFipeBrl, powerCv),
    specificPowerCvPerLiter: computeSpecificPowerCvPerLiter(powerCv, displacementCc),
    specificTorqueNmPerLiter: computeSpecificTorqueNmPerLiter(torqueNm, displacementCc),
  };
}

export class ComparisonService {
  private readonly resolveCatalogService: () => Pick<CatalogService, 'getVehicleDetail'>;
  private readonly resolveMarketService: () => Pick<MarketService, 'getVehicleHistory'>;
  private readonly now: () => Date;

  constructor(deps: ComparisonServiceDependencies = {}) {
    this.resolveCatalogService = deps.getCatalogService ?? (() => getCatalogService());
    this.resolveMarketService = deps.getMarketService ?? (() => getMarketService());
    this.now = deps.now ?? (() => new Date());
  }

  /**
   * Read-only comparison orchestration. Never persists comparisons or mutates Neon DB.
   */
  async compareVehicles(
    input: CompareVehiclesInput,
    requestId: string,
  ): Promise<CompareVehiclesResponse> {
    const generatedAt = this.now().toISOString();
    const minIds = input.minIds ?? 1;

    const uniqueIds: string[] = [];
    const seenRequested = new Set<string>();

    for (let idx = 0; idx < input.ids.length; idx++) {
      const rawId = input.ids[idx];
      const validated = VehicleIdParamSchema.safeParse(rawId);
      if (!validated.success) {
        const message = validated.error.issues[0]?.message ?? 'Identificador de veículo inválido.';
        throw new DomainError('VALIDATION_ERROR', message, 400, [
          { field: `ids[${idx}]`, message },
        ]);
      }
      if (!seenRequested.has(validated.data)) {
        seenRequested.add(validated.data);
        uniqueIds.push(validated.data);
      }
    }

    if (uniqueIds.length < minIds || uniqueIds.length > COMPARISON_LIMITS.maxVersions) {
      throw new DomainError(
        'VALIDATION_ERROR',
        `Informe entre ${minIds} e ${COMPARISON_LIMITS.maxVersions} identificadores únicos de veículos para comparação.`,
        400,
        [
          {
            field: 'ids',
            message: `Recebido ${uniqueIds.length} identificador(es) único(s); permitido de ${minIds} a ${COMPARISON_LIMITS.maxVersions}.`,
          },
        ],
      );
    }

    const catalogService = this.resolveCatalogService();
    const marketService = this.resolveMarketService();

    let detailResults: Array<VehicleDetailResponse | null>;
    try {
      detailResults = await Promise.all(
        uniqueIds.map(async (id) => {
          try {
            return await catalogService.getVehicleDetail(id, requestId);
          } catch (error: unknown) {
            if (error instanceof DomainError && error.code === 'NOT_FOUND') {
              return null;
            }
            throw error;
          }
        }),
      );
    } catch (error: unknown) {
      if (isDbNotConfiguredError(error)) {
        return {
          data: {
            vehicles: [],
            engineAnalysis: null,
            databaseState: 'not_configured',
          },
          meta: {
            requestId,
            latestReferenceMonth: null,
            generatedAt,
          },
        };
      }
      throw error;
    }

    // Deduplicate resolved canonical identities preserving requested order
    // (e.g., if caller passed both UUID and canonicalKey of the same version).
    const foundDetails: VehicleDetailResponse[] = [];
    const seenCanonicalIds = new Set<string>();
    for (const res of detailResults) {
      if (!res) continue;
      if (seenCanonicalIds.has(res.data.vehicle.id)) continue;
      seenCanonicalIds.add(res.data.vehicle.id);
      foundDetails.push(res);
    }

    const columnsWithComparable = await Promise.all(
      foundDetails.map(async (detailRes) => {
        const detail = detailRes.data;

        let yoy12mVariationPercent: string | null = null;
        try {
          const histRes = await marketService.getVehicleHistory(
            detail.vehicle.id,
            { period: '1y' },
            requestId,
          );
          if (
            histRes.data.series.observedCount >= 2 &&
            histRes.data.series.cumulativeVariationPercent !== null
          ) {
            yoy12mVariationPercent = histRes.data.series.cumulativeVariationPercent;
          }
        } catch (error: unknown) {
          if (!(error instanceof DomainError && error.code === 'NOT_FOUND')) {
            console.error('[api/v1/compare:history]', {
              requestId,
              vehicleId: detail.vehicle.id,
              error: sanitizeErrorMessage(error),
            });
          }
        }

        const comparable = toComparableVehicleVersion(detail);
        const derived = computeColumnDerivedMetrics(comparable);

        const column: CompareVehicleColumnData = {
          detail,
          yoy12mVariationPercent,
          weightToPowerKgPerCv: derived.weightToPowerKgPerCv,
          costPerCvBrl: derived.costPerCvBrl,
          specificPowerCvPerLiter: derived.specificPowerCvPerLiter,
          specificTorqueNmPerLiter: derived.specificTorqueNmPerLiter,
        };

        return { column, comparable };
      }),
    );

    const vehicles = columnsWithComparable.map((item) => item.column);
    const comparableVersions = columnsWithComparable.map((item) => item.comparable);

    const engineAnalysis: ComparisonResult | null =
      comparableVersions.length >= COMPARISON_LIMITS.minVersions &&
      comparableVersions.length <= COMPARISON_LIMITS.maxVersions
        ? compareVehicleVersions(comparableVersions, {
            onlyDifferences: Boolean(input.onlyDifferences),
          })
        : null;

    let latestReferenceMonth: string | null = null;
    for (const col of vehicles) {
      const refMonth = col.detail.vehicle.latestFipeReferenceMonth;
      if (refMonth && (!latestReferenceMonth || refMonth > latestReferenceMonth)) {
        latestReferenceMonth = refMonth;
      }
    }

    const databaseState: CompareVehiclesResponse['data']['databaseState'] =
      vehicles.length > 0 ? 'ready' : 'empty';

    return {
      data: {
        vehicles,
        engineAnalysis,
        databaseState,
      },
      meta: {
        requestId,
        latestReferenceMonth,
        generatedAt,
      },
    };
  }
}

export function createComparisonService(
  overrides?: Partial<ComparisonServiceDependencies>,
): ComparisonService {
  return new ComparisonService(overrides);
}

let activeComparisonService: ComparisonService = createComparisonService();

export function getComparisonService(): ComparisonService {
  return activeComparisonService;
}

/**
 * Allows route/application tests to inject a deterministic service without altering production defaults.
 */
export function setComparisonServiceForTesting(service: ComparisonService | null): void {
  activeComparisonService = service ?? createComparisonService();
}
