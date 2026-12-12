import type Decimal from 'decimal.js';
import { DomainError } from '@/shared/errors';
import {
  roundBrl,
  roundDecimal,
  toDecimal,
  type DecimalInput,
} from '@/shared/money';
import {
  type DataStatus,
  type EquipmentStatus,
  type Evidence,
  type FormulaMetadata,
} from '@/shared/provenance';
import {
  computeCostPerCvBrl,
  computePercentageVariation,
  computeSpecificPowerCvPerLiter,
  computeSpecificTorqueNmPerLiter,
  computeWeightToPowerKgPerCv,
  normalizePowerToCv,
  normalizeTorqueToNm,
  type FuelType,
  type PowerUnit,
  type TorqueUnit,
} from '@/shared/units';

export const COMPARISON_FORMULA_VERSION = 'comparison-v1.0' as const;

export const COMPARISON_LIMITS = {
  minVersions: 2,
  maxVersions: 4,
} as const;

export interface CoreMetricValue<U extends string = string> {
  value: DecimalInput | null;
  unit?: U;
  fuelContext?: FuelType | null;
  status: DataStatus;
  evidence?: Evidence;
}

export interface ComparisonSpecEntry {
  key: string;
  label: string;
  group: string;
  value: string | null;
  unit?: string | null;
  status: DataStatus;
  methodology?: string | null;
  fuelContext?: FuelType | null;
  evidence?: Evidence;
}

export interface ComparisonEquipmentEntry {
  key: string;
  label: string;
  group: string;
  status: EquipmentStatus;
  evidence?: Evidence;
}

export interface ComparableVehicleVersion {
  versionId: string;
  displayName: string;
  manufacturer: string;
  model: string;
  modelYear: number | null;
  isZeroKm?: boolean;
  fuelType: FuelType;
  fipePrice?: {
    valueBrl: DecimalInput | null;
    referenceMonth?: string;
    status: DataStatus;
    evidence?: Evidence;
  };
  coreMetrics?: {
    curbWeightKg?: CoreMetricValue<'kg'>;
    power?: CoreMetricValue<PowerUnit>;
    torque?: CoreMetricValue<TorqueUnit>;
    displacementCc?: CoreMetricValue<'cc'>;
  };
  specs: ComparisonSpecEntry[];
  equipment: ComparisonEquipmentEntry[];
}

export interface ComparisonOptions {
  onlyDifferences?: boolean;
}

export type ComparabilityStatus =
  | 'comparable'
  | 'incompatible_methodology'
  | 'insufficient_data'
  | 'categorical';

export type IncompatibilityReason =
  | 'unit_mismatch'
  | 'methodology_mismatch'
  | 'fuel_context_mismatch';

export interface ComparisonSpecCell {
  versionId: string;
  value: string | null;
  unit: string | null;
  status: DataStatus;
  methodology: string | null;
  fuelContext: FuelType | null;
  deltaFromMin: string | null;
  deltaFromMinPercent: string | null;
  evidence?: Evidence;
}

export interface ComparisonSpecRow {
  key: string;
  label: string;
  group: string;
  comparability: ComparabilityStatus;
  incompatibilityReasons: IncompatibilityReason[];
  hasDifference: boolean;
  minValue: string | null;
  maxValue: string | null;
  absoluteSpread: string | null;
  relativeSpreadPercent: string | null;
  cells: ComparisonSpecCell[];
}

export interface ComparisonDerivedCell {
  versionId: string;
  value: string | null;
  unit: string;
  status: DataStatus;
  deltaFromMin: string | null;
  deltaFromMinPercent: string | null;
  sourceNote: string;
}

export interface ComparisonDerivedRow {
  key:
    | 'weight_to_power_kg_per_cv'
    | 'specific_power_cv_per_liter'
    | 'specific_torque_nm_per_liter'
    | 'cost_per_cv_brl';
  label: string;
  unit: string;
  comparability: ComparabilityStatus;
  hasDifference: boolean;
  minValue: string | null;
  maxValue: string | null;
  absoluteSpread: string | null;
  relativeSpreadPercent: string | null;
  cells: ComparisonDerivedCell[];
}

export interface ComparisonEquipmentRow {
  key: string;
  label: string;
  group: string;
  hasDifference: boolean;
  cells: Array<{
    versionId: string;
    status: EquipmentStatus;
    evidence?: Evidence;
  }>;
}

export interface ComparisonResult {
  meta: FormulaMetadata;
  globalWinner: null;
  editorialPolicy: string;
  options: {
    onlyDifferences: boolean;
  };
  versions: Array<{
    versionId: string;
    displayName: string;
    manufacturer: string;
    model: string;
    modelYear: number | null;
    isZeroKm: boolean;
    fuelType: FuelType;
    fipePriceBrl: string | null;
    fipeStatus: DataStatus;
    fipeReferenceMonth: string | null;
  }>;
  derivedRows: ComparisonDerivedRow[];
  specRows: ComparisonSpecRow[];
  equipmentRows: ComparisonEquipmentRow[];
  stats: {
    specRowsTotal: number;
    specRowsShown: number;
    derivedRowsTotal: number;
    derivedRowsShown: number;
    equipmentRowsTotal: number;
    equipmentRowsShown: number;
    incompatibleSpecRowCount: number;
  };
  assumptions: string[];
}

const NUMERIC_VALUE_REGEX = /^-?\d+(?:\.\d+)?$/;

function tryParseNumeric(value: string | null): Decimal | null {
  if (value === null) return null;
  const trimmed = value.trim();
  if (!NUMERIC_VALUE_REGEX.test(trimmed)) return null;
  try {
    return toDecimal(trimmed);
  } catch {
    return null;
  }
}

function normalizeOptionalTag(tag: string | null | undefined): string | null {
  if (tag === null || tag === undefined) return null;
  const trimmed = tag.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function buildNumericStats(
  verifiedNumericValues: Array<{ versionId: string; value: Decimal }>,
  decimalPlaces = 2,
): {
  minValue: string;
  maxValue: string;
  absoluteSpread: string;
  relativeSpreadPercent: string | null;
  deltas: Map<string, { deltaFromMin: string; deltaFromMinPercent: string | null }>;
} {
  let min = verifiedNumericValues[0]!.value;
  let max = verifiedNumericValues[0]!.value;
  for (const item of verifiedNumericValues) {
    if (item.value.lt(min)) min = item.value;
    if (item.value.gt(max)) max = item.value;
  }

  const absoluteSpread = max.minus(min);
  const relativeSpreadPercent = computePercentageVariation(min, max);
  const deltas = new Map<string, { deltaFromMin: string; deltaFromMinPercent: string | null }>();

  for (const item of verifiedNumericValues) {
    const absDelta = item.value.minus(min);
    const relDelta = computePercentageVariation(min, item.value);
    deltas.set(item.versionId, {
      deltaFromMin: roundDecimal(absDelta, decimalPlaces),
      deltaFromMinPercent: relDelta,
    });
  }

  return {
    minValue: roundDecimal(min, decimalPlaces),
    maxValue: roundDecimal(max, decimalPlaces),
    absoluteSpread: roundDecimal(absoluteSpread, decimalPlaces),
    relativeSpreadPercent,
    deltas,
  };
}

function resolveNormalizedPowerCv(version: ComparableVehicleVersion): {
  cv: Decimal | null;
  status: DataStatus;
} {
  const power = version.coreMetrics?.power;
  if (!power) return { cv: null, status: 'unknown' };
  if (power.status !== 'verified' || power.value === null) {
    return { cv: null, status: power.status };
  }
  try {
    const cv = normalizePowerToCv(power.value, power.unit ?? 'cv');
    return { cv, status: 'verified' };
  } catch {
    return { cv: null, status: 'unknown' };
  }
}

function resolveNormalizedTorqueNm(version: ComparableVehicleVersion): {
  nm: Decimal | null;
  status: DataStatus;
} {
  const torque = version.coreMetrics?.torque;
  if (!torque) return { nm: null, status: 'unknown' };
  if (torque.status !== 'verified' || torque.value === null) {
    return { nm: null, status: torque.status };
  }
  try {
    const nm = normalizeTorqueToNm(torque.value, torque.unit ?? 'Nm');
    return { nm, status: 'verified' };
  } catch {
    return { nm: null, status: 'unknown' };
  }
}

function resolvePositiveMetric(metric: CoreMetricValue | undefined): {
  value: Decimal | null;
  status: DataStatus;
} {
  if (!metric) return { value: null, status: 'unknown' };
  if (metric.status !== 'verified' || metric.value === null) {
    return { value: null, status: metric.status };
  }
  try {
    const d = toDecimal(metric.value);
    if (d.lte(0)) return { value: null, status: 'not_applicable' };
    return { value: d, status: 'verified' };
  } catch {
    return { value: null, status: 'unknown' };
  }
}

function combineUnavailableStatus(a: DataStatus, b: DataStatus): DataStatus {
  if (a === 'conflict' || b === 'conflict') return 'conflict';
  if (a === 'not_applicable' || b === 'not_applicable') return 'not_applicable';
  if (a === 'stale' || b === 'stale') return 'stale';
  return 'unknown';
}

function buildDerivedRow(
  key: ComparisonDerivedRow['key'],
  label: string,
  unit: string,
  rawCells: Array<{
    versionId: string;
    value: string | null;
    status: DataStatus;
    sourceNote: string;
  }>,
): ComparisonDerivedRow {
  const verifiedNumeric = rawCells
    .filter((c) => c.status === 'verified' && c.value !== null)
    .map((c) => ({ versionId: c.versionId, value: toDecimal(c.value!) }));

  const hasEnough = verifiedNumeric.length >= 2;
  const stats = hasEnough ? buildNumericStats(verifiedNumeric, 2) : null;

  const cells: ComparisonDerivedCell[] = rawCells.map((c) => {
    const delta = stats?.deltas.get(c.versionId);
    return {
      versionId: c.versionId,
      value: c.value,
      unit,
      status: c.status,
      deltaFromMin: delta ? delta.deltaFromMin : null,
      deltaFromMinPercent: delta ? delta.deltaFromMinPercent : null,
      sourceNote: c.sourceNote,
    };
  });

  const signatures = new Set(cells.map((c) => `${c.status}|${c.value ?? ''}`));
  const hasDifference = signatures.size > 1;

  return {
    key,
    label,
    unit,
    comparability: hasEnough ? 'comparable' : 'insufficient_data',
    hasDifference,
    minValue: stats?.minValue ?? null,
    maxValue: stats?.maxValue ?? null,
    absoluteSpread: stats?.absoluteSpread ?? null,
    relativeSpreadPercent: stats?.relativeSpreadPercent ?? null,
    cells,
  };
}

export function compareVehicleVersions(
  versions: ComparableVehicleVersion[],
  options?: ComparisonOptions,
): ComparisonResult {
  if (
    versions.length < COMPARISON_LIMITS.minVersions ||
    versions.length > COMPARISON_LIMITS.maxVersions
  ) {
    throw new DomainError(
      'DOMAIN_RULE_VIOLATION',
      `A comparação exige entre ${COMPARISON_LIMITS.minVersions} e ${COMPARISON_LIMITS.maxVersions} versões canônicas.`,
      422,
      [
        {
          field: 'versions',
          message: `Informe entre ${COMPARISON_LIMITS.minVersions} e ${COMPARISON_LIMITS.maxVersions} versões (recebido: ${versions.length}).`,
        },
      ],
    );
  }

  const seenIds = new Set<string>();
  for (let i = 0; i < versions.length; i++) {
    const version = versions[i];
    if (!version || !version.versionId.trim()) {
      throw new DomainError(
        'VALIDATION_ERROR',
        `Versão no índice ${i} possui versionId vazio.`,
        400,
        [{ field: `versions[${i}].versionId`, message: 'Identificador canônico obrigatório.' }],
      );
    }
    if (seenIds.has(version.versionId)) {
      throw new DomainError(
        'DOMAIN_RULE_VIOLATION',
        `Versão duplicada na comparação: "${version.versionId}".`,
        422,
        [{ field: `versions[${i}].versionId`, message: 'Cada versão deve ser única.' }],
      );
    }
    seenIds.add(version.versionId);
  }

  const onlyDifferences = Boolean(options?.onlyDifferences);

  // 1. Build derived indicators strictly from same-identity verified core metrics
  const weightToPowerRow = buildDerivedRow(
    'weight_to_power_kg_per_cv',
    'Relação peso-potência',
    'kg/cv',
    versions.map((v) => {
      const weight = resolvePositiveMetric(v.coreMetrics?.curbWeightKg);
      const power = resolveNormalizedPowerCv(v);
      if (weight.status === 'verified' && power.status === 'verified' && weight.value && power.cv) {
        const ratio = computeWeightToPowerKgPerCv(weight.value, power.cv);
        return {
          versionId: v.versionId,
          value: ratio,
          status: ratio !== null ? 'verified' : 'unknown',
          sourceNote: 'Derivado de peso em ordem de marcha (kg) e potência normalizada (cv) da mesma versão.',
        };
      }
      return {
        versionId: v.versionId,
        value: null,
        status: combineUnavailableStatus(weight.status, power.status),
        sourceNote: 'Peso ou potência verificados indisponíveis para esta identidade.',
      };
    }),
  );

  const specificPowerRow = buildDerivedRow(
    'specific_power_cv_per_liter',
    'Potência específica',
    'cv/L',
    versions.map((v) => {
      if (v.fuelType === 'electric') {
        return {
          versionId: v.versionId,
          value: null,
          status: 'not_applicable',
          sourceNote: 'Não aplicável a veículos 100% elétricos (sem deslocamento volumétrico).',
        };
      }
      const power = resolveNormalizedPowerCv(v);
      const disp = resolvePositiveMetric(v.coreMetrics?.displacementCc);
      if (power.status === 'verified' && disp.status === 'verified' && power.cv && disp.value) {
        const val = computeSpecificPowerCvPerLiter(power.cv, disp.value);
        return {
          versionId: v.versionId,
          value: val,
          status: val !== null ? 'verified' : 'not_applicable',
          sourceNote: 'Derivado de potência normalizada (cv) e cilindrada (L) da mesma versão.',
        };
      }
      return {
        versionId: v.versionId,
        value: null,
        status: combineUnavailableStatus(power.status, disp.status),
        sourceNote: 'Potência ou cilindrada verificadas indisponíveis para esta identidade.',
      };
    }),
  );

  const specificTorqueRow = buildDerivedRow(
    'specific_torque_nm_per_liter',
    'Torque específico',
    'Nm/L',
    versions.map((v) => {
      if (v.fuelType === 'electric') {
        return {
          versionId: v.versionId,
          value: null,
          status: 'not_applicable',
          sourceNote: 'Não aplicável a veículos 100% elétricos (sem deslocamento volumétrico).',
        };
      }
      const torque = resolveNormalizedTorqueNm(v);
      const disp = resolvePositiveMetric(v.coreMetrics?.displacementCc);
      if (torque.status === 'verified' && disp.status === 'verified' && torque.nm && disp.value) {
        const val = computeSpecificTorqueNmPerLiter(torque.nm, disp.value);
        return {
          versionId: v.versionId,
          value: val,
          status: val !== null ? 'verified' : 'not_applicable',
          sourceNote: 'Derivado de torque normalizado (Nm) e cilindrada (L) da mesma versão.',
        };
      }
      return {
        versionId: v.versionId,
        value: null,
        status: combineUnavailableStatus(torque.status, disp.status),
        sourceNote: 'Torque ou cilindrada verificados indisponíveis para esta identidade.',
      };
    }),
  );

  const costPerCvRow = buildDerivedRow(
    'cost_per_cv_brl',
    'Custo por cv (FIPE / potência)',
    'R$/cv',
    versions.map((v) => {
      const fipe = v.fipePrice;
      const power = resolveNormalizedPowerCv(v);
      if (
        fipe &&
        fipe.status === 'verified' &&
        fipe.valueBrl !== null &&
        power.status === 'verified' &&
        power.cv
      ) {
        const val = computeCostPerCvBrl(fipe.valueBrl, power.cv);
        return {
          versionId: v.versionId,
          value: val,
          status: val !== null ? 'verified' : 'unknown',
          sourceNote: `Derivado de FIPE verificada (${fipe.referenceMonth ?? 'sem mês'}) e potência (cv) da mesma versão.`,
        };
      }
      return {
        versionId: v.versionId,
        value: null,
        status: combineUnavailableStatus(fipe?.status ?? 'unknown', power.status),
        sourceNote: 'Cotação FIPE ou potência verificadas indisponíveis para esta identidade.',
      };
    }),
  );

  const allDerivedRows: ComparisonDerivedRow[] = [
    weightToPowerRow,
    specificPowerRow,
    specificTorqueRow,
    costPerCvRow,
  ];

  // 2. Build spec comparison rows preserving methodology/unit/fuel compatibility & all DataStatus values
  const specOrder: Array<{ key: string; label: string; group: string }> = [];
  const specMetaSeen = new Set<string>();
  const specLookup = new Map<string, Map<string, ComparisonSpecEntry>>();

  for (const version of versions) {
    const versionMap = new Map<string, ComparisonSpecEntry>();
    for (const spec of version.specs) {
      versionMap.set(spec.key, spec);
      if (!specMetaSeen.has(spec.key)) {
        specMetaSeen.add(spec.key);
        specOrder.push({ key: spec.key, label: spec.label, group: spec.group });
      }
    }
    specLookup.set(version.versionId, versionMap);
  }

  const allSpecRows: ComparisonSpecRow[] = specOrder.map(({ key, label, group }) => {
    const rawEntries = versions.map((v) => {
      const entry = specLookup.get(v.versionId)?.get(key);
      if (!entry) {
        return {
          versionId: v.versionId,
          value: null,
          unit: null,
          status: 'unknown' as DataStatus,
          methodology: null,
          fuelContext: null,
          evidence: undefined,
        };
      }
      return {
        versionId: v.versionId,
        value: entry.value,
        unit: normalizeOptionalTag(entry.unit),
        status: entry.status,
        methodology: normalizeOptionalTag(entry.methodology),
        fuelContext: entry.fuelContext ?? null,
        evidence: entry.evidence,
      };
    });

    // Check incompatibility across entries that carry actual data (verified or stale)
    const activeEntries = rawEntries.filter(
      (e) => (e.status === 'verified' || e.status === 'stale') && e.value !== null,
    );

    const units = new Set(activeEntries.map((e) => e.unit).filter((u): u is string => u !== null));
    const methodologies = new Set(
      activeEntries.map((e) => e.methodology).filter((m): m is string => m !== null),
    );
    const fuelContexts = new Set(
      activeEntries.map((e) => e.fuelContext).filter((f): f is FuelType => f !== null),
    );

    const incompatibilityReasons: IncompatibilityReason[] = [];
    if (units.size > 1) incompatibilityReasons.push('unit_mismatch');
    if (methodologies.size > 1) incompatibilityReasons.push('methodology_mismatch');
    if (fuelContexts.size > 1) incompatibilityReasons.push('fuel_context_mismatch');

    let comparability: ComparabilityStatus;
    let numericStats: ReturnType<typeof buildNumericStats> | null = null;

    if (incompatibilityReasons.length > 0) {
      comparability = 'incompatible_methodology';
    } else {
      const verifiedWithVal = rawEntries.filter(
        (e) => e.status === 'verified' && e.value !== null,
      );
      const parsedNumeric = verifiedWithVal
        .map((e) => ({ versionId: e.versionId, value: tryParseNumeric(e.value) }))
        .filter((e): e is { versionId: string; value: Decimal } => e.value !== null);

      if (parsedNumeric.length >= 2 && parsedNumeric.length === verifiedWithVal.length) {
        comparability = 'comparable';
        numericStats = buildNumericStats(parsedNumeric, 2);
      } else if (verifiedWithVal.length >= 2 && parsedNumeric.length === 0) {
        comparability = 'categorical';
      } else {
        comparability = 'insufficient_data';
      }
    }

    const cells: ComparisonSpecCell[] = rawEntries.map((e) => {
      const delta = numericStats?.deltas.get(e.versionId);
      return {
        versionId: e.versionId,
        value: e.value,
        unit: e.unit,
        status: e.status,
        methodology: e.methodology,
        fuelContext: e.fuelContext,
        deltaFromMin: delta ? delta.deltaFromMin : null,
        deltaFromMinPercent: delta ? delta.deltaFromMinPercent : null,
        ...(e.evidence ? { evidence: e.evidence } : {}),
      };
    });

    const signatures = new Set(
      cells.map(
        (c) =>
          `${c.status}|${c.value ?? ''}|${c.unit ?? ''}|${c.methodology ?? ''}|${c.fuelContext ?? ''}`,
      ),
    );
    const hasDifference = signatures.size > 1;

    return {
      key,
      label,
      group,
      comparability,
      incompatibilityReasons,
      hasDifference,
      minValue: numericStats?.minValue ?? null,
      maxValue: numericStats?.maxValue ?? null,
      absoluteSpread: numericStats?.absoluteSpread ?? null,
      relativeSpreadPercent: numericStats?.relativeSpreadPercent ?? null,
      cells,
    };
  });

  // 3. Build equipment comparison rows preserving all EquipmentStatus values
  const equipOrder: Array<{ key: string; label: string; group: string }> = [];
  const equipMetaSeen = new Set<string>();
  const equipLookup = new Map<string, Map<string, ComparisonEquipmentEntry>>();

  for (const version of versions) {
    const versionMap = new Map<string, ComparisonEquipmentEntry>();
    for (const eq of version.equipment) {
      versionMap.set(eq.key, eq);
      if (!equipMetaSeen.has(eq.key)) {
        equipMetaSeen.add(eq.key);
        equipOrder.push({ key: eq.key, label: eq.label, group: eq.group });
      }
    }
    equipLookup.set(version.versionId, versionMap);
  }

  const allEquipmentRows: ComparisonEquipmentRow[] = equipOrder.map(({ key, label, group }) => {
    const cells = versions.map((v) => {
      const found = equipLookup.get(v.versionId)?.get(key);
      return {
        versionId: v.versionId,
        status: found ? found.status : ('unknown' as EquipmentStatus),
        ...(found?.evidence ? { evidence: found.evidence } : {}),
      };
    });

    const statuses = new Set(cells.map((c) => c.status));
    return {
      key,
      label,
      group,
      hasDifference: statuses.size > 1,
      cells,
    };
  });

  const derivedRows = onlyDifferences
    ? allDerivedRows.filter((r) => r.hasDifference)
    : allDerivedRows;
  const specRows = onlyDifferences ? allSpecRows.filter((r) => r.hasDifference) : allSpecRows;
  const equipmentRows = onlyDifferences
    ? allEquipmentRows.filter((r) => r.hasDifference)
    : allEquipmentRows;

  return {
    meta: {
      engine: 'ComparisonEngine',
      formulaVersion: COMPARISON_FORMULA_VERSION,
      roundingPolicy: 'ROUND_HALF_UP_2DP',
      disclaimer:
        'Comparação técnica factual baseada exclusivamente em atributos normalizados e evidências registradas. Não atribui nota subjetiva, ranking arbitrário nem vencedor global.',
    },
    globalWinner: null,
    editorialPolicy:
      'Sem vitória global arbitrária: diferenças numéricas são exibidas apenas entre grandezas compatíveis em unidade, combustível e metodologia.',
    options: {
      onlyDifferences,
    },
    versions: versions.map((v) => ({
      versionId: v.versionId,
      displayName: v.displayName,
      manufacturer: v.manufacturer,
      model: v.model,
      modelYear: v.modelYear,
      isZeroKm: Boolean(v.isZeroKm),
      fuelType: v.fuelType,
      fipePriceBrl:
        v.fipePrice?.valueBrl !== null && v.fipePrice?.valueBrl !== undefined
          ? roundBrl(v.fipePrice.valueBrl)
          : null,
      fipeStatus: v.fipePrice?.status ?? 'unknown',
      fipeReferenceMonth: v.fipePrice?.referenceMonth ?? null,
    })),
    derivedRows,
    specRows,
    equipmentRows,
    stats: {
      specRowsTotal: allSpecRows.length,
      specRowsShown: specRows.length,
      derivedRowsTotal: allDerivedRows.length,
      derivedRowsShown: derivedRows.length,
      equipmentRowsTotal: allEquipmentRows.length,
      equipmentRowsShown: equipmentRows.length,
      incompatibleSpecRowCount: allSpecRows.filter(
        (r) => r.comparability === 'incompatible_methodology',
      ).length,
    },
    assumptions: [
      'Diferenças absolutas e relativas são calculadas exclusivamente entre valores com status "verified" que compartilham unidade, combustível e metodologia compatíveis.',
      'Atributos com ciclos de consumo distintos (ex.: km/l vs. kWh/100km, gasolina vs. etanol, PBEV vs. WLTP) ou protocolos de segurança distintos (ex.: Latin NCAP 2016 vs. 2020) são marcados como "incompatible_methodology" sem cálculo de diferença.',
      'Indicadores derivados (kg/cv, cv/L, Nm/L, R$/cv) exigem campos verificados pertencentes à mesma versão canônica.',
      'Estados de evidência (verified, unknown, not_applicable, conflict, stale) e equipamentos (standard, optional, absent, unknown, not_applicable, conflict) são preservados integralmente.',
    ],
  };
}
