'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowRight,
  Bookmark,
  Calculator,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  Database,
  Download,
  FileText,
  LineChart,
  Scale,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import type {
  CatalogListResponse,
  CatalogVehicleSummary,
  CompareVehicleColumnData,
  CompareVehiclesResponse,
  CoverageTier,
  SavedComparisonItem,
  SavedComparisonsListResponse,
  VehicleConsumptionRecord,
  VehicleEquipmentItem,
  VehicleSpecItem,
} from '@/shared/api-contracts';
import type {
  ComparisonDerivedRow,
  ComparisonResult,
  ComparisonSpecRow,
  IncompatibilityReason,
} from '@/modules/comparison/domain/comparison-engine';
import { formatBrlDisplay, formatPercentDisplay, toDecimal } from '@/shared/money';
import type { DataStatus, EquipmentStatus, Evidence } from '@/shared/provenance';
import { fetchApiJson, type ApiClientError } from '@/components/providers/query-provider';
import { mutateApiJson, useAuth } from '@/components/providers/auth-provider';
import { Badge, SectionEyebrow } from '@/components/ui/card';
import { Button, ButtonLink } from '@/components/ui/button';
import { cn } from '@/components/ui/cn';
import { Skeleton } from '@/components/ui/skeleton';
import { EmptyState, ErrorState } from '@/components/ui/states';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useToast } from '@/components/ui/toast';
import {
  buildComparisonCsv,
  buildComparisonMarkdown,
  triggerTextDownload,
} from './compare-export';
import { CompareHeader, getCompareSlotAccent, type CompareSlot } from './compare-header';
import { DifferenceFilter } from './difference-filter';
import { SpecTable, type SpecCell, type SpecColumn, type SpecRow } from './spec-table';

type CompareGroupKey = 'resumo' | 'desempenho' | 'consumo' | 'equipamentos' | 'custos';

const MIN_COMPARE_SLOTS = 2;
const MAX_COMPARE_SLOTS = 4;

const TAB_LABELS: readonly { key: CompareGroupKey; label: string }[] = [
  { key: 'resumo', label: 'Resumo' },
  { key: 'desempenho', label: 'Desempenho' },
  { key: 'consumo', label: 'Consumo' },
  { key: 'equipamentos', label: 'Equipamentos' },
  { key: 'custos', label: 'Custos' },
] as const;

const COVERAGE_LABELS: Record<CoverageTier, string> = {
  curated_complete: 'Ficha verificada',
  fipe_pbev: 'FIPE + PBEV',
  fipe_only: 'FIPE',
};

const ASPIRATION_LABELS: Record<string, string> = {
  naturally_aspirated: 'Aspirado',
  turbo: 'Turbo',
  turbocharged: 'Turbo',
  supercharged: 'Supercharger',
  electric: 'Elétrico',
};

const INCOMPATIBILITY_REASON_LABELS: Record<IncompatibilityReason, string> = {
  unit_mismatch: 'unidades distintas',
  methodology_mismatch: 'metodologias/protocolos distintos',
  fuel_context_mismatch: 'contextos de combustível distintos',
};

interface PresetDefinition {
  key: string;
  category: string;
  queryA: string;
  queryB: string;
  matchA: string;
  matchB: string;
}

interface ResolvedComparisonPreset {
  key: string;
  category: string;
  vehicleA: CatalogVehicleSummary;
  vehicleB: CatalogVehicleSummary;
}

const DYNAMIC_PRESET_DEFINITIONS: readonly PresetDefinition[] = [
  {
    key: 'sedans-medios',
    category: 'Sedans médios',
    queryA: 'Corolla',
    queryB: 'Civic',
    matchA: 'corolla',
    matchB: 'civic',
  },
  {
    key: 'hatches-compactos',
    category: 'Hatches compactos',
    queryA: 'Onix',
    queryB: 'HB20',
    matchA: 'onix',
    matchB: 'hb20',
  },
  {
    key: 'eletrificados-byd',
    category: 'Eletrificados BYD',
    queryA: 'Dolphin',
    queryB: 'Song Plus',
    matchA: 'dolphin',
    matchB: 'song',
  },
] as const;

function parseInitialSlotIds(
  searchParams: {
    getAll: (name: string) => string[];
  },
  fallbackIds?: readonly string[],
): Array<string | null> {
  const unique: string[] = [];
  const rawParams = searchParams.getAll('v');
  const sourceEntries = rawParams.length > 0 ? rawParams : (fallbackIds ?? []);

  for (const raw of sourceEntries) {
    for (const part of raw.split(',')) {
      const trimmed = part.trim();
      if (trimmed && !unique.includes(trimmed) && unique.length < MAX_COMPARE_SLOTS) {
        unique.push(trimmed);
      }
    }
  }
  const slotCount = Math.max(MIN_COMPARE_SLOTS, Math.min(MAX_COMPARE_SLOTS, unique.length));
  const result: Array<string | null> = [];
  for (let i = 0; i < slotCount; i += 1) {
    result.push(unique[i] ?? null);
  }
  return result;
}

function formatSavedDatePtBr(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(parsed);
}

async function fetchSavedComparisons(signal?: AbortSignal): Promise<SavedComparisonsListResponse> {
  const response = await fetch('/api/v1/me/comparisons', {
    method: 'GET',
    credentials: 'same-origin',
    headers: { Accept: 'application/json' },
    signal,
  });

  const payload = (await response.json().catch(() => null)) as
    | (SavedComparisonsListResponse & { error?: { message?: string } })
    | { error?: { message?: string } }
    | null;

  if (!response.ok) {
    const message =
      payload && typeof payload === 'object' && 'error' in payload && payload.error?.message
        ? payload.error.message
        : `Não foi possível carregar suas comparações salvas (HTTP ${response.status}).`;
    throw new Error(message);
  }

  return payload as SavedComparisonsListResponse;
}

function formatNumberPtBr(value: string): string {
  return value.replace('.', ',');
}

function formatSignedPercent(value: string): string {
  try {
    const d = toDecimal(value);
    const formatted = formatPercentDisplay(value, 2);
    if (d.isPositive() && !d.isZero() && !formatted.startsWith('+')) {
      return `+${formatted}`;
    }
    return formatted;
  } catch {
    return `${formatNumberPtBr(value)}%`;
  }
}

function formatDeltaNote(
  deltaFromMinPercent: string | null | undefined,
  hasDifference: boolean,
): string | null {
  if (deltaFromMinPercent === null || deltaFromMinPercent === undefined || !hasDifference) {
    return null;
  }
  const numeric = Number(deltaFromMinPercent);
  if (!Number.isFinite(numeric)) return null;
  if (numeric === 0) return 'Menor valor';
  const formatted = new Intl.NumberFormat('pt-BR', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 2,
  }).format(Math.abs(numeric));
  return `${numeric > 0 ? '+' : '-'}${formatted}% vs menor`;
}

function formatIncompatibilityNote(reasons: readonly IncompatibilityReason[]): string {
  if (reasons.length === 0) {
    return 'Sem delta numérico: critérios de medição incompatíveis entre as versões.';
  }
  const parts = reasons.map((reason) => INCOMPATIBILITY_REASON_LABELS[reason] ?? reason);
  return `Sem delta numérico: ${parts.join(' · ')}.`;
}

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function isElectricVehicle(fuelType: string): boolean {
  const norm = normalizeText(fuelType);
  return norm === 'electric' || norm === 'eletrico';
}

function normalizeFuelName(fuel: string): string {
  return normalizeText(fuel);
}

function pickBestPresetCandidate(
  items: readonly CatalogVehicleSummary[],
  matchToken: string,
  excludeId?: string,
): CatalogVehicleSummary | null {
  const matching = items.filter((item) => {
    if (excludeId && item.id === excludeId) return false;
    const haystack = normalizeText(
      `${item.manufacturer} ${item.model} ${item.subModel ?? ''} ${item.versionName}`,
    );
    return haystack.includes(matchToken);
  });

  if (matching.length === 0) return null;

  const curatedWithFipe = matching.find(
    (item) => item.coverageTier === 'curated_complete' && Boolean(item.latestFipePriceBrl),
  );
  if (curatedWithFipe) return curatedWithFipe;

  const withFipe = matching.find((item) => Boolean(item.latestFipePriceBrl));
  return withFipe ?? matching[0] ?? null;
}

function findSpecByKeys(
  specs: readonly VehicleSpecItem[],
  candidateKeys: readonly string[],
): VehicleSpecItem | null {
  for (const key of candidateKeys) {
    const verified = specs.find((s) => s.key === key && s.status === 'verified' && s.value);
    if (verified) return verified;
  }
  for (const key of candidateKeys) {
    const anyMatch = specs.find((s) => s.key === key);
    if (anyMatch) return anyMatch;
  }
  return null;
}

function findConsumptionRecord(
  records: readonly VehicleConsumptionRecord[],
  fuelMatcher: (normFuel: string) => boolean,
  cycle: VehicleConsumptionRecord['cycle'],
  allowedUnits?: readonly VehicleConsumptionRecord['unit'][],
): VehicleConsumptionRecord | null {
  return (
    records.find((r) => {
      if (r.cycle !== cycle) return false;
      if (allowedUnits && !allowedUnits.includes(r.unit)) return false;
      return fuelMatcher(normalizeFuelName(r.fuel));
    }) ?? null
  );
}

function extractPowerCell(col: CompareVehicleColumnData | null): {
  cell: SpecCell;
  evidence: Evidence | null;
} {
  if (!col) return { cell: { status: 'unknown' }, evidence: null };
  const spec = findSpecByKeys(col.detail.specs, [
    'power_cv',
    'power_cv_ethanol',
    'power_cv_gasoline',
    'ice_power_cv_gasoline',
  ]);
  if (spec) {
    return {
      cell: {
        value: spec.value ? formatNumberPtBr(spec.value) : null,
        unit: spec.unit ?? 'cv',
        status: spec.status,
        note: spec.fuel ?? undefined,
      },
      evidence: spec.evidence[0] ?? null,
    };
  }
  const summaryMatch = col.detail.vehicle.engineSummary?.match(/(\d+(?:[.,]\d+)?)\s*cv\b/i);
  if (summaryMatch?.[1]) {
    return {
      cell: {
        value: formatNumberPtBr(summaryMatch[1]),
        unit: 'cv',
        status: 'verified',
      },
      evidence: null,
    };
  }
  return { cell: { status: 'unknown' }, evidence: null };
}

function extractTorqueCell(col: CompareVehicleColumnData | null): {
  cell: SpecCell;
  evidence: Evidence | null;
} {
  if (!col) return { cell: { status: 'unknown' }, evidence: null };
  const spec = findSpecByKeys(col.detail.specs, [
    'torque_nm',
    'torque_nm_ethanol',
    'torque_nm_gasoline',
    'torque_kgfm',
  ]);
  if (spec) {
    return {
      cell: {
        value: spec.value ? formatNumberPtBr(spec.value) : null,
        unit: spec.unit ?? 'Nm',
        status: spec.status,
        note: spec.fuel ?? undefined,
      },
      evidence: spec.evidence[0] ?? null,
    };
  }
  return { cell: { status: 'unknown' }, evidence: null };
}

function extractDisplacementCell(col: CompareVehicleColumnData | null): {
  cell: SpecCell;
  evidence: Evidence | null;
} {
  if (!col) return { cell: { status: 'unknown' }, evidence: null };
  if (isElectricVehicle(col.detail.vehicle.fuelType)) {
    return { cell: { status: 'not_applicable' }, evidence: null };
  }
  const spec = findSpecByKeys(col.detail.specs, ['displacement_cc']);
  if (spec) {
    return {
      cell: {
        value: spec.value ? formatNumberPtBr(spec.value) : null,
        unit: spec.unit ?? 'cm³',
        status: spec.status,
      },
      evidence: spec.evidence[0] ?? null,
    };
  }
  const summaryMatch = col.detail.vehicle.engineSummary?.match(/(\d+(?:[.,]\d+)?)\s*cm³/i);
  if (summaryMatch?.[1]) {
    return {
      cell: {
        value: formatNumberPtBr(summaryMatch[1]),
        unit: 'cm³',
        status: 'verified',
      },
      evidence: null,
    };
  }
  return { cell: { status: 'unknown' }, evidence: null };
}

function extractDrivetrainOrAspirationCell(col: CompareVehicleColumnData | null): {
  cell: SpecCell;
  evidence: Evidence | null;
} {
  if (!col) return { cell: { status: 'unknown' }, evidence: null };
  const driveSpec = findSpecByKeys(col.detail.specs, ['drivetrain', 'traction']);
  const aspSpec = findSpecByKeys(col.detail.specs, ['aspiration']);

  const parts: string[] = [];
  if (driveSpec?.value && driveSpec.status === 'verified') {
    parts.push(driveSpec.value);
  }
  if (aspSpec?.value && aspSpec.status === 'verified') {
    parts.push(ASPIRATION_LABELS[aspSpec.value.toLowerCase()] ?? aspSpec.value);
  } else if (col.detail.vehicle.engineSummary) {
    const lowerSummary = col.detail.vehicle.engineSummary.toLowerCase();
    for (const [token, label] of Object.entries(ASPIRATION_LABELS)) {
      if (lowerSummary.includes(token)) {
        parts.push(label);
        break;
      }
    }
  }

  if (parts.length > 0) {
    return {
      cell: {
        value: parts.join(' · '),
        status: 'verified',
      },
      evidence: driveSpec?.evidence[0] ?? aspSpec?.evidence[0] ?? null,
    };
  }

  return { cell: { status: 'unknown' }, evidence: null };
}

/**
 * Computes honest row difference across populated slots ONLY:
 * - Returns `false` if fewer than 2 populated slots carry known/verified data.
 * - Ignores `unknown` cells (never falsely asserts difference when data is unknown).
 * - Returns `true` when >= 2 known/verified values or distinct equipment statuses diverge.
 */
function computeRealRowDifference(
  cells: readonly SpecCell[],
  populatedSlotIndices: readonly number[],
): boolean {
  if (populatedSlotIndices.length < 2) return false;

  const knownSignatures: string[] = [];
  for (const idx of populatedSlotIndices) {
    const cell = cells[idx];
    if (!cell) continue;
    const hasValue = Boolean(cell.value && cell.value.trim().length > 0);
    if (hasValue) {
      const normalizedVal = cell.value!.trim().toLowerCase().replace(/\s+/g, ' ');
      const normalizedUnit = (cell.unit ?? '').trim().toLowerCase();
      knownSignatures.push(`val:${normalizedVal}|${normalizedUnit}`);
    } else if (cell.status && cell.status !== 'unknown') {
      knownSignatures.push(`status:${cell.status}`);
    }
  }

  if (knownSignatures.length < 2) return false;
  return new Set(knownSignatures).size > 1;
}

function buildRow(
  id: string,
  label: string,
  cells: SpecCell[],
  populatedSlotIndices: readonly number[],
  options?: {
    methodologyNote?: string;
    evidence?: Evidence | null;
    comparabilityStatus?: 'comparable' | 'incompatible_methodology';
    incompatibilityNote?: string | null;
    hasDifferenceOverride?: boolean;
  },
): SpecRow {
  return {
    id,
    label,
    methodologyNote: options?.methodologyNote,
    comparabilityStatus: options?.comparabilityStatus,
    incompatibilityNote: options?.incompatibilityNote,
    evidence: options?.evidence ?? null,
    cells,
    hasDifference:
      typeof options?.hasDifferenceOverride === 'boolean'
        ? options.hasDifferenceOverride
        : computeRealRowDifference(cells, populatedSlotIndices),
  };
}

function firstEvidence(list: Array<Evidence | null | undefined>): Evidence | null {
  return list.find((e): e is Evidence => Boolean(e)) ?? null;
}

function matchEquipmentItem(
  equipment: readonly VehicleEquipmentItem[],
  matcher: (item: VehicleEquipmentItem) => boolean,
): VehicleEquipmentItem | null {
  return equipment.find(matcher) ?? null;
}

interface EngineSpecLookup {
  byKey: Map<string, ComparisonSpecRow>;
  byLabel: Map<string, ComparisonSpecRow>;
  matchedKeys: Set<string>;
}

function createEngineSpecLookup(engineAnalysis?: ComparisonResult | null): EngineSpecLookup {
  const byKey = new Map<string, ComparisonSpecRow>();
  const byLabel = new Map<string, ComparisonSpecRow>();
  for (const row of engineAnalysis?.specRows ?? []) {
    byKey.set(row.key, row);
    byLabel.set(normalizeText(row.label), row);
  }
  return { byKey, byLabel, matchedKeys: new Set<string>() };
}

function findMatchingEngineSpec(
  lookup: EngineSpecLookup,
  candidateKeys: readonly string[],
  rowLabel: string,
): ComparisonSpecRow | null {
  for (const key of candidateKeys) {
    const match = lookup.byKey.get(key);
    if (match) return match;
  }
  return lookup.byLabel.get(normalizeText(rowLabel)) ?? null;
}

function enrichRowWithEngineSpec(
  row: SpecRow,
  candidateKeys: readonly string[],
  slotColumns: readonly (CompareVehicleColumnData | null)[],
  lookup: EngineSpecLookup,
): SpecRow {
  const engineRow = findMatchingEngineSpec(lookup, candidateKeys, row.label);
  if (!engineRow) return row;

  lookup.matchedKeys.add(engineRow.key);

  if (engineRow.comparability === 'incompatible_methodology') {
    return {
      ...row,
      comparabilityStatus: 'incompatible_methodology',
      incompatibilityNote: formatIncompatibilityNote(engineRow.incompatibilityReasons),
      hasDifference: engineRow.hasDifference,
    };
  }

  if (engineRow.comparability === 'comparable') {
    const cellMap = new Map(engineRow.cells.map((cell) => [cell.versionId, cell]));
    const enrichedCells = row.cells.map((cell, idx) => {
      const col = slotColumns[idx];
      if (!col) return cell;
      const engineCell =
        cellMap.get(col.detail.vehicle.id) ?? cellMap.get(col.detail.vehicle.canonicalKey);
      const deltaNote = formatDeltaNote(engineCell?.deltaFromMinPercent, engineRow.hasDifference);
      return deltaNote ? { ...cell, deltaNote } : cell;
    });
    return {
      ...row,
      comparabilityStatus: 'comparable',
      cells: enrichedCells,
    };
  }

  return row;
}

function buildDerivedIndicatorRow(
  id: string,
  derivedKey: ComparisonDerivedRow['key'],
  label: string,
  unit: string,
  methodologyNote: string,
  slotColumns: readonly (CompareVehicleColumnData | null)[],
  populatedIndices: readonly number[],
  engineDerivedByKey: Map<ComparisonDerivedRow['key'], ComparisonDerivedRow>,
  fallbackExtractor: (col: CompareVehicleColumnData | null) => SpecCell,
): SpecRow {
  const engineRow = engineDerivedByKey.get(derivedKey);

  if (engineRow) {
    const cellMap = new Map(engineRow.cells.map((cell) => [cell.versionId, cell]));
    const cells: SpecCell[] = slotColumns.map((col) => {
      if (!col) return { status: 'unknown' };
      const engineCell =
        cellMap.get(col.detail.vehicle.id) ?? cellMap.get(col.detail.vehicle.canonicalKey);
      if (!engineCell) return fallbackExtractor(col);

      if (engineCell.status === 'verified' && engineCell.value !== null) {
        const deltaNote =
          engineRow.comparability === 'comparable'
            ? formatDeltaNote(engineCell.deltaFromMinPercent, engineRow.hasDifference)
            : null;
        if (derivedKey === 'cost_per_cv_brl') {
          return {
            value: formatBrlDisplay(engineCell.value),
            unit: '/cv',
            status: 'verified',
            deltaNote,
          };
        }
        return {
          value: formatNumberPtBr(engineCell.value),
          unit,
          status: 'verified',
          deltaNote,
        };
      }

      return { status: engineCell.status };
    });

    return buildRow(id, label, cells, populatedIndices, {
      methodologyNote,
      comparabilityStatus: engineRow.comparability === 'comparable' ? 'comparable' : undefined,
      hasDifferenceOverride:
        populatedIndices.length >= 2
          ? computeRealRowDifference(cells, populatedIndices)
          : false,
    });
  }

  const fallbackCells = slotColumns.map(fallbackExtractor);
  return buildRow(id, label, fallbackCells, populatedIndices, { methodologyNote });
}

function resolveGroupForEngineSpec(group: string): CompareGroupKey {
  const norm = normalizeText(group);
  if (norm.includes('consum')) return 'consumo';
  if (norm.includes('segur') || norm.includes('equip')) return 'equipamentos';
  if (norm.includes('cust') || norm.includes('fipe')) return 'custos';
  return 'desempenho';
}

function buildComparisonTables(
  slotColumns: readonly (CompareVehicleColumnData | null)[],
  populatedIndices: readonly number[],
  engineAnalysis?: ComparisonResult | null,
): {
  groups: Record<CompareGroupKey, SpecRow[]>;
  derivedRows: SpecRow[];
} {
  const specLookup = createEngineSpecLookup(engineAnalysis);
  const engineDerivedByKey = new Map<ComparisonDerivedRow['key'], ComparisonDerivedRow>(
    (engineAnalysis?.derivedRows ?? []).map((row) => [row.key, row]),
  );

  // ── DERIVED INDICATORS (ComparisonEngine) ──────────────────────────────────
  const weightToPowerRow = buildDerivedIndicatorRow(
    'derived-weight-power',
    'weight_to_power_kg_per_cv',
    'Relação peso-potência (kg/cv)',
    'kg/cv',
    'Derivado de peso em ordem de marcha e potência verificados da mesma versão',
    slotColumns,
    populatedIndices,
    engineDerivedByKey,
    (col) => {
      if (!col) return { status: 'unknown' };
      return col.weightToPowerKgPerCv
        ? {
            value: formatNumberPtBr(col.weightToPowerKgPerCv),
            unit: 'kg/cv',
            status: 'verified',
          }
        : { status: 'unknown' };
    },
  );

  const specificPowerRow = buildDerivedIndicatorRow(
    'derived-specific-power',
    'specific_power_cv_per_liter',
    'Potência específica (cv/L)',
    'cv/L',
    'Potência normalizada por litro de deslocamento — não aplicável a elétricos',
    slotColumns,
    populatedIndices,
    engineDerivedByKey,
    (col) => {
      if (!col) return { status: 'unknown' };
      if (isElectricVehicle(col.detail.vehicle.fuelType)) {
        return { status: 'not_applicable' };
      }
      return col.specificPowerCvPerLiter
        ? {
            value: formatNumberPtBr(col.specificPowerCvPerLiter),
            unit: 'cv/L',
            status: 'verified',
          }
        : { status: 'unknown' };
    },
  );

  const specificTorqueRow = buildDerivedIndicatorRow(
    'derived-specific-torque',
    'specific_torque_nm_per_liter',
    'Torque específico (Nm/L)',
    'Nm/L',
    'Torque normalizado por litro de deslocamento — não aplicável a elétricos',
    slotColumns,
    populatedIndices,
    engineDerivedByKey,
    (col) => {
      if (!col) return { status: 'unknown' };
      if (isElectricVehicle(col.detail.vehicle.fuelType)) {
        return { status: 'not_applicable' };
      }
      return col.specificTorqueNmPerLiter
        ? {
            value: formatNumberPtBr(col.specificTorqueNmPerLiter),
            unit: 'Nm/L',
            status: 'verified',
          }
        : { status: 'unknown' };
    },
  );

  const costPerCvRow = buildDerivedIndicatorRow(
    'derived-cost-cv',
    'cost_per_cv_brl',
    'Custo por cv (R$/cv)',
    'R$/cv',
    'Derivado de FIPE vigente e potência verificada da mesma versão',
    slotColumns,
    populatedIndices,
    engineDerivedByKey,
    (col) => {
      if (!col) return { status: 'unknown' };
      return col.costPerCvBrl
        ? {
            value: formatBrlDisplay(col.costPerCvBrl),
            unit: '/cv',
            status: 'verified',
          }
        : { status: 'unknown' };
    },
  );

  const derivedRows: SpecRow[] = [
    weightToPowerRow,
    specificPowerRow,
    specificTorqueRow,
    costPerCvRow,
  ];

  // ── 1. RESUMO ───────────────────────────────────────────────────────────────
  const fipeCells: SpecCell[] = slotColumns.map((col) => {
    if (!col) return { status: 'unknown' };
    const price = col.detail.vehicle.latestFipePriceBrl;
    if (price) {
      return {
        value: formatBrlDisplay(price),
        status: col.detail.vehicle.fipeStatus,
        note: col.detail.vehicle.latestFipeReferenceMonth
          ? `Ref. ${col.detail.vehicle.latestFipeReferenceMonth}`
          : undefined,
      };
    }
    return { status: col.detail.vehicle.fipeStatus ?? 'unknown' };
  });

  const powerExtracted = slotColumns.map(extractPowerCell);
  const torqueExtracted = slotColumns.map(extractTorqueCell);

  const coverageCells: SpecCell[] = slotColumns.map((col) => {
    if (!col) return { status: 'unknown' };
    const { coverage } = col.detail;
    return {
      value: `${coverage.verifiedFields}/${coverage.totalTrackedFields}`,
      status: 'verified',
      note: `${coverage.completenessPercent}% · ${COVERAGE_LABELS[coverage.tier]}`,
    };
  });

  const resumoRows: SpecRow[] = [
    buildRow('fipe', 'Valor FIPE de referência', fipeCells, populatedIndices, {
      methodologyNote: 'Referência média mensal de mercado (BRL)',
      evidence: firstEvidence(slotColumns.map((c) => c?.detail.provenanceSummary[0])),
    }),
    enrichRowWithEngineSpec(
      buildRow(
        'power',
        'Potência máxima',
        powerExtracted.map((p) => p.cell),
        populatedIndices,
        {
          methodologyNote: 'Unidade normalizada em cv (cv ≠ hp)',
          evidence: firstEvidence(powerExtracted.map((p) => p.evidence)),
        },
      ),
      ['power_cv', 'power_cv_ethanol', 'power_cv_gasoline', 'ice_power_cv_gasoline'],
      slotColumns,
      specLookup,
    ),
    enrichRowWithEngineSpec(
      buildRow(
        'torque',
        'Torque máximo',
        torqueExtracted.map((t) => t.cell),
        populatedIndices,
        {
          methodologyNote: 'Torque documentado pela montadora (Nm)',
          evidence: firstEvidence(torqueExtracted.map((t) => t.evidence)),
        },
      ),
      ['torque_nm', 'torque_nm_ethanol', 'torque_nm_gasoline', 'torque_kgfm'],
      slotColumns,
      specLookup,
    ),
    buildRow('coverage', 'Cobertura da ficha técnica', coverageCells, populatedIndices, {
      methodologyNote: 'Atributos verificados sobre total rastreado',
    }),
  ];

  // ── 2. DESEMPENHO ───────────────────────────────────────────────────────────
  const engineCells: SpecCell[] = slotColumns.map((col) =>
    col?.detail.vehicle.engineSummary
      ? { value: col.detail.vehicle.engineSummary, status: 'verified' }
      : { status: 'unknown' },
  );

  const transmissionCells: SpecCell[] = slotColumns.map((col) =>
    col?.detail.vehicle.transmissionSummary
      ? { value: col.detail.vehicle.transmissionSummary, status: 'verified' }
      : { status: 'unknown' },
  );

  const driveAspExtracted = slotColumns.map(extractDrivetrainOrAspirationCell);
  const displacementExtracted = slotColumns.map(extractDisplacementCell);

  const accelExtracted = slotColumns.map((col) => {
    if (!col) return { cell: { status: 'unknown' as DataStatus }, evidence: null };
    const spec = findSpecByKeys(col.detail.specs, ['acceleration_0_100_s', 'accel_0_100']);
    if (!spec) return { cell: { status: 'unknown' as DataStatus }, evidence: null };
    return {
      cell: {
        value: spec.value ? formatNumberPtBr(spec.value) : null,
        unit: spec.unit ?? 's',
        status: spec.status,
        note: spec.fuel ?? undefined,
      },
      evidence: spec.evidence[0] ?? null,
    };
  });

  const topSpeedExtracted = slotColumns.map((col) => {
    if (!col) return { cell: { status: 'unknown' as DataStatus }, evidence: null };
    const spec = findSpecByKeys(col.detail.specs, ['top_speed_kmh']);
    if (!spec) return { cell: { status: 'unknown' as DataStatus }, evidence: null };
    return {
      cell: {
        value: spec.value ? formatNumberPtBr(spec.value) : null,
        unit: spec.unit ?? 'km/h',
        status: spec.status,
      },
      evidence: spec.evidence[0] ?? null,
    };
  });

  const desempenhoRows: SpecRow[] = [
    buildRow('engine', 'Motorização', engineCells, populatedIndices),
    buildRow('transmission', 'Câmbio e transmissão', transmissionCells, populatedIndices),
    buildRow(
      'drivetrain-aspiration',
      'Tração / Aspiração',
      driveAspExtracted.map((d) => d.cell),
      populatedIndices,
      { evidence: firstEvidence(driveAspExtracted.map((d) => d.evidence)) },
    ),
    enrichRowWithEngineSpec(
      buildRow(
        'displacement',
        'Cilindrada',
        displacementExtracted.map((d) => d.cell),
        populatedIndices,
        { evidence: firstEvidence(displacementExtracted.map((d) => d.evidence)) },
      ),
      ['displacement_cc'],
      slotColumns,
      specLookup,
    ),
    enrichRowWithEngineSpec(
      buildRow(
        '0-100',
        'Aceleração 0–100 km/h',
        accelExtracted.map((a) => a.cell),
        populatedIndices,
        {
          methodologyNote: 'Comparável apenas sob mesma metodologia',
          evidence: firstEvidence(accelExtracted.map((a) => a.evidence)),
        },
      ),
      ['acceleration_0_100_s', 'accel_0_100'],
      slotColumns,
      specLookup,
    ),
    enrichRowWithEngineSpec(
      buildRow(
        'top-speed',
        'Velocidade máxima',
        topSpeedExtracted.map((s) => s.cell),
        populatedIndices,
        { evidence: firstEvidence(topSpeedExtracted.map((s) => s.evidence)) },
      ),
      ['top_speed_kmh'],
      slotColumns,
      specLookup,
    ),
  ];

  // Append extra verified motor/desempenho specs (e.g. battery_capacity_kwh) if present
  const coveredPerfKeys = new Set([
    'power_cv',
    'power_cv_ethanol',
    'power_cv_gasoline',
    'ice_power_cv_gasoline',
    'torque_nm',
    'torque_nm_ethanol',
    'torque_nm_gasoline',
    'torque_kgfm',
    'displacement_cc',
    'drivetrain',
    'traction',
    'aspiration',
    'acceleration_0_100_s',
    'accel_0_100',
    'top_speed_kmh',
  ]);
  const extraPerfSpecs = new Map<string, string>();
  for (const col of slotColumns) {
    if (!col) continue;
    for (const spec of col.detail.specs) {
      if (
        (spec.group === 'motor' || spec.group === 'desempenho') &&
        !coveredPerfKeys.has(spec.key) &&
        !extraPerfSpecs.has(spec.key)
      ) {
        extraPerfSpecs.set(spec.key, spec.label);
      }
    }
  }
  for (const [key, label] of extraPerfSpecs.entries()) {
    const extracted = slotColumns.map((col) => {
      if (!col) return { cell: { status: 'unknown' as DataStatus }, evidence: null };
      const spec = findSpecByKeys(col.detail.specs, [key]);
      if (!spec) return { cell: { status: 'unknown' as DataStatus }, evidence: null };
      return {
        cell: {
          value: spec.value ? formatNumberPtBr(spec.value) : null,
          unit: spec.unit ?? undefined,
          status: spec.status,
          note: spec.fuel ?? undefined,
        },
        evidence: spec.evidence[0] ?? null,
      };
    });
    desempenhoRows.push(
      enrichRowWithEngineSpec(
        buildRow(`spec-${key}`, label, extracted.map((e) => e.cell), populatedIndices, {
          evidence: firstEvidence(extracted.map((e) => e.evidence)),
        }),
        [key],
        slotColumns,
        specLookup,
      ),
    );
  }

  // ── 3. CONSUMO ──────────────────────────────────────────────────────────────
  const buildFuelCycleRow = (
    id: string,
    label: string,
    cycle: 'urban' | 'highway',
    fuelMatcher: (normFuel: string) => boolean,
    allowedUnits: readonly VehicleConsumptionRecord['unit'][],
    candidateEngineKeys: readonly string[],
    methodologyNote?: string,
  ): SpecRow => {
    const extracted = slotColumns.map((col) => {
      if (!col) return { cell: { status: 'unknown' as DataStatus }, evidence: null };
      const rec = findConsumptionRecord(col.detail.consumption, fuelMatcher, cycle, allowedUnits);
      if (!rec) {
        return { cell: { status: 'unknown' as DataStatus }, evidence: null };
      }
      return {
        cell: {
          value: formatNumberPtBr(rec.value),
          unit: rec.unit,
          status: 'verified' as DataStatus,
          note: `PBEV ${rec.referenceYear}`,
        },
        evidence: rec.evidence[0] ?? null,
      };
    });

    return enrichRowWithEngineSpec(
      buildRow(id, label, extracted.map((e) => e.cell), populatedIndices, {
        methodologyNote,
        evidence: firstEvidence(extracted.map((e) => e.evidence)),
      }),
      candidateEngineKeys,
      slotColumns,
      specLookup,
    );
  };

  const isGasoline = (f: string) => f.includes('gasolin');
  const isEthanol = (f: string) => f.includes('etanol') || f.includes('ethanol');
  const isDiesel = (f: string) => f.includes('diesel');
  const isElectricFuel = (f: string) => f.includes('eletric') || f.includes('electric');

  const hasAnyDiesel = slotColumns.some((col) =>
    col?.detail.consumption.some((r) => isDiesel(normalizeFuelName(r.fuel))),
  );

  const energyMjCells = slotColumns.map((col) => {
    if (!col) return { cell: { status: 'unknown' as DataStatus }, evidence: null };
    const spec = findSpecByKeys(col.detail.specs, ['pbev_energy_mj_km']);
    const rec = col.detail.consumption.find((c) => c.unit === 'MJ/km');
    const val = col.detail.vehicle.pbevEnergyMjKm ?? spec?.value ?? rec?.value ?? null;
    if (val) {
      return {
        cell: {
          value: formatNumberPtBr(val),
          unit: 'MJ/km',
          status: 'verified' as DataStatus,
        },
        evidence: spec?.evidence[0] ?? rec?.evidence[0] ?? null,
      };
    }
    return { cell: { status: 'unknown' as DataStatus }, evidence: null };
  });

  const electricRangeCells = slotColumns.map((col) => {
    if (!col) return { cell: { status: 'unknown' as DataStatus }, evidence: null };
    const spec = findSpecByKeys(col.detail.specs, [
      'pbev_electric_range_km',
      'electric_range_inmetro_km',
    ]);
    const recWithRange = col.detail.consumption.find((c) => c.electricRangeKm);
    const val = spec?.value ?? recWithRange?.electricRangeKm ?? null;
    if (val) {
      return {
        cell: {
          value: formatNumberPtBr(val),
          unit: 'km',
          status: 'verified' as DataStatus,
          note: 'Inmetro PBEV',
        },
        evidence: spec?.evidence[0] ?? recWithRange?.evidence[0] ?? null,
      };
    }
    return { cell: { status: 'unknown' as DataStatus }, evidence: null };
  });

  const enceCells = slotColumns.map((col) => {
    if (!col) return { cell: { status: 'unknown' as DataStatus }, evidence: null };
    const catSpec = findSpecByKeys(col.detail.specs, ['pbev_ence_category']);
    const genSpec = findSpecByKeys(col.detail.specs, ['pbev_ence_general']);
    const firstRec = col.detail.consumption[0];
    const cat = catSpec?.value ?? firstRec?.pbeGradeCategory ?? null;
    const gen = genSpec?.value ?? firstRec?.pbeGradeGeneral ?? null;
    if (cat || gen) {
      const parts = [cat ? `Cat. ${cat}` : null, gen ? `Geral ${gen}` : null].filter(Boolean);
      return {
        cell: {
          value: parts.join(' · '),
          status: 'verified' as DataStatus,
        },
        evidence: catSpec?.evidence[0] ?? genSpec?.evidence[0] ?? firstRec?.evidence[0] ?? null,
      };
    }
    return { cell: { status: 'unknown' as DataStatus }, evidence: null };
  });

  const findComparableFuelCycleKey = (
    cycle: 'urban' | 'highway',
    expectedFuel: 'gasoline' | 'ethanol' | 'diesel' | 'electric',
  ): string[] => {
    const baseKey = `pbev_consumption_${cycle}`;
    const specificKeys = [
      `${baseKey}_${expectedFuel}`,
      `pbev_${expectedFuel}_${cycle}`,
      `consumption_${cycle}_${expectedFuel}`,
    ];
    const baseRow = specLookup.byKey.get(baseKey);
    if (
      baseRow &&
      baseRow.comparability === 'comparable' &&
      baseRow.cells.some((c) => c.fuelContext === expectedFuel)
    ) {
      return [...specificKeys, baseKey];
    }
    return specificKeys;
  };

  const consumoRows: SpecRow[] = [
    buildFuelCycleRow(
      'gas-urban',
      'Gasolina · urbano',
      'urban',
      isGasoline,
      ['km/l'],
      findComparableFuelCycleKey('urban', 'gasoline'),
      'Ciclo Inmetro PBEV em km/l',
    ),
    buildFuelCycleRow(
      'gas-hwy',
      'Gasolina · rodoviário',
      'highway',
      isGasoline,
      ['km/l'],
      findComparableFuelCycleKey('highway', 'gasoline'),
    ),
    buildFuelCycleRow(
      'eth-urban',
      'Etanol · urbano',
      'urban',
      isEthanol,
      ['km/l'],
      findComparableFuelCycleKey('urban', 'ethanol'),
    ),
    buildFuelCycleRow(
      'eth-hwy',
      'Etanol · rodoviário',
      'highway',
      isEthanol,
      ['km/l'],
      findComparableFuelCycleKey('highway', 'ethanol'),
    ),
    ...(hasAnyDiesel
      ? [
          buildFuelCycleRow(
            'diesel-urban',
            'Diesel · urbano',
            'urban',
            isDiesel,
            ['km/l'],
            findComparableFuelCycleKey('urban', 'diesel'),
          ),
          buildFuelCycleRow(
            'diesel-hwy',
            'Diesel · rodoviário',
            'highway',
            isDiesel,
            ['km/l'],
            findComparableFuelCycleKey('highway', 'diesel'),
          ),
        ]
      : []),
    buildFuelCycleRow(
      'ev-urban',
      'Elétrico · urbano',
      'urban',
      isElectricFuel,
      ['km/le', 'kWh/100km'],
      findComparableFuelCycleKey('urban', 'electric'),
      'Unidade elétrica preservada (km/le ou kWh/100km — nunca misturada com km/l)',
    ),
    buildFuelCycleRow(
      'ev-hwy',
      'Elétrico · rodoviário',
      'highway',
      isElectricFuel,
      ['km/le', 'kWh/100km'],
      findComparableFuelCycleKey('highway', 'electric'),
    ),
    enrichRowWithEngineSpec(
      buildRow(
        'energy-mj-km',
        'Consumo energético',
        energyMjCells.map((e) => e.cell),
        populatedIndices,
        {
          methodologyNote: 'Consumo energético absoluto Inmetro PBEV (MJ/km)',
          evidence: firstEvidence(energyMjCells.map((e) => e.evidence)),
        },
      ),
      ['pbev_energy_mj_km'],
      slotColumns,
      specLookup,
    ),
    enrichRowWithEngineSpec(
      buildRow(
        'ev-range',
        'Autonomia elétrica',
        electricRangeCells.map((e) => e.cell),
        populatedIndices,
        {
          methodologyNote: 'Padrão Inmetro PBEV (km)',
          evidence: firstEvidence(electricRangeCells.map((e) => e.evidence)),
        },
      ),
      ['pbev_electric_range_km', 'electric_range_inmetro_km'],
      slotColumns,
      specLookup,
    ),
    buildRow(
      'pbev-ence',
      'Selo ENCE (categoria / geral)',
      enceCells.map((e) => e.cell),
      populatedIndices,
      {
        methodologyNote: 'Etiqueta Nacional de Conservação de Energia',
        evidence: firstEvidence(enceCells.map((e) => e.evidence)),
      },
    ),
  ];

  // ── 4. EQUIPAMENTOS ─────────────────────────────────────────────────────────
  const consumedEquipmentCodes = new Set<string>();

  const buildKeyEquipmentRow = (
    id: string,
    label: string,
    matcher: (item: VehicleEquipmentItem) => boolean,
    methodologyNote?: string,
  ): SpecRow => {
    const extracted = slotColumns.map((col) => {
      if (!col) return { cell: { status: 'unknown' as EquipmentStatus }, evidence: null };
      const found = matchEquipmentItem(col.detail.equipment, matcher);
      if (!found) {
        return { cell: { status: 'unknown' as EquipmentStatus }, evidence: null };
      }
      consumedEquipmentCodes.add(found.code);
      const showDetailNote =
        id === 'airbags' && found.name && found.name.toLowerCase() !== 'airbags';
      return {
        cell:
          showDetailNote && found.status === 'standard'
            ? { value: found.name, status: found.status }
            : { status: found.status, note: found.notes ?? undefined },
        evidence: found.evidence[0] ?? null,
      };
    });

    return buildRow(id, label, extracted.map((e) => e.cell), populatedIndices, {
      methodologyNote,
      evidence: firstEvidence(extracted.map((e) => e.evidence)),
    });
  };

  const latinNcapExtracted = slotColumns.map((col) => {
    if (!col) return { cell: { status: 'unknown' as DataStatus }, evidence: null };
    const spec = findSpecByKeys(col.detail.specs, ['latin_ncap_rating', 'latin_ncap_adult_stars']);
    if (!spec) return { cell: { status: 'unknown' as DataStatus }, evidence: null };
    return {
      cell: {
        value: spec.value,
        unit:
          spec.value && !spec.value.toLowerCase().includes('estrela')
            ? (spec.unit ?? undefined)
            : undefined,
        status: spec.status,
        note: spec.methodology ?? undefined,
      },
      evidence: spec.evidence[0] ?? null,
    };
  });

  const equipamentosRows: SpecRow[] = [
    buildKeyEquipmentRow(
      'esc',
      'Controle de estabilidade (ESC)',
      (item) => item.code === 'esc' || item.code.includes('stability'),
    ),
    buildKeyEquipmentRow(
      'airbags',
      'Airbags',
      (item) => item.code === 'airbags' || item.code.startsWith('airbags_'),
    ),
    buildKeyEquipmentRow(
      'air_conditioning',
      'Ar-condicionado',
      (item) => item.code === 'air_conditioning' || item.code.includes('ac_'),
    ),
    buildKeyEquipmentRow(
      'multimedia',
      'Central multimídia',
      (item) => item.code === 'multimedia' || item.code.includes('infotainment'),
    ),
    buildKeyEquipmentRow(
      'rear_camera',
      'Câmera de ré / sensores',
      (item) =>
        item.code === 'rear_camera' ||
        item.code === 'rear_cam' ||
        item.code.includes('parking_sensor'),
    ),
    enrichRowWithEngineSpec(
      buildRow(
        'latin-ncap',
        'Avaliação Latin NCAP',
        latinNcapExtracted.map((l) => l.cell),
        populatedIndices,
        {
          methodologyNote: 'Ano e protocolo preservados — nunca misturar protocolos distintos',
          evidence: firstEvidence(latinNcapExtracted.map((l) => l.evidence)),
        },
      ),
      ['latin_ncap_rating', 'latin_ncap_adult_stars'],
      slotColumns,
      specLookup,
    ),
  ];

  // Union of ALL remaining equipment items across selected vehicles
  const additionalEquipment = new Map<string, { name: string; category: string }>();
  for (const col of slotColumns) {
    if (!col) continue;
    for (const eq of col.detail.equipment) {
      if (!consumedEquipmentCodes.has(eq.code) && !additionalEquipment.has(eq.code)) {
        additionalEquipment.set(eq.code, { name: eq.name, category: eq.category });
      }
    }
  }
  for (const [code, meta] of additionalEquipment.entries()) {
    const extracted = slotColumns.map((col) => {
      if (!col) return { cell: { status: 'unknown' as EquipmentStatus }, evidence: null };
      const found = col.detail.equipment.find((eq) => eq.code === code);
      if (!found) {
        return { cell: { status: 'unknown' as EquipmentStatus }, evidence: null };
      }
      return {
        cell: { status: found.status, note: found.notes ?? undefined },
        evidence: found.evidence[0] ?? null,
      };
    });
    equipamentosRows.push(
      buildRow(`eq-${code}`, meta.name, extracted.map((e) => e.cell), populatedIndices, {
        methodologyNote: meta.category,
        evidence: firstEvidence(extracted.map((e) => e.evidence)),
      }),
    );
  }

  // ── 5. CUSTOS ───────────────────────────────────────────────────────────────
  const yoyCells: SpecCell[] = slotColumns.map((col) => {
    if (!col) return { status: 'unknown' };
    if (col.yoy12mVariationPercent) {
      return {
        value: formatSignedPercent(col.yoy12mVariationPercent),
        status: 'verified',
        note: 'Últimos 12 meses observados',
      };
    }
    return { status: 'unknown' };
  });

  const custosRows: SpecRow[] = [
    buildRow('fipe-cost', 'Referência FIPE atual (BRL)', fipeCells, populatedIndices, {
      methodologyNote: 'Preço médio mensal de referência — não é oferta comercial',
      evidence: firstEvidence(slotColumns.map((c) => c?.detail.provenanceSummary[0])),
    }),
    buildRow('fipe-12m', 'Variação FIPE em 12 meses (%)', yoyCells, populatedIndices, {
      methodologyNote: 'Calculada apenas com observações válidas na mesma identidade canônica',
    }),
    {
      ...costPerCvRow,
      id: 'cost-per-cv',
      methodologyNote: 'Exige FIPE vigente e potência verificada da mesma versão',
    },
  ];

  const groups: Record<CompareGroupKey, SpecRow[]> = {
    resumo: resumoRows,
    desempenho: desempenhoRows,
    consumo: consumoRows,
    equipamentos: equipamentosRows,
    custos: custosRows,
  };

  // Surface any unmatched incompatible specRows from ComparisonEngine so no warning is hidden
  for (const engineRow of engineAnalysis?.specRows ?? []) {
    if (
      engineRow.comparability !== 'incompatible_methodology' ||
      specLookup.matchedKeys.has(engineRow.key)
    ) {
      continue;
    }
    const cellMap = new Map(engineRow.cells.map((cell) => [cell.versionId, cell]));
    const cells: SpecCell[] = slotColumns.map((col) => {
      if (!col) return { status: 'unknown' };
      const c = cellMap.get(col.detail.vehicle.id) ?? cellMap.get(col.detail.vehicle.canonicalKey);
      if (!c) return { status: 'unknown' };
      const noteParts = [c.methodology, c.fuelContext].filter(Boolean);
      return {
        value: c.value ? formatNumberPtBr(c.value) : null,
        unit: c.unit ?? undefined,
        status: c.status,
        note: noteParts.length > 0 ? noteParts.join(' · ') : undefined,
      };
    });
    const targetGroup = resolveGroupForEngineSpec(engineRow.group);
    groups[targetGroup].push(
      buildRow(`engine-${engineRow.key}`, engineRow.label, cells, populatedIndices, {
        comparabilityStatus: 'incompatible_methodology',
        incompatibilityNote: formatIncompatibilityNote(engineRow.incompatibilityReasons),
        evidence: firstEvidence(engineRow.cells.map((c) => c.evidence)),
        hasDifferenceOverride: engineRow.hasDifference,
      }),
    );
  }

  return { groups, derivedRows };
}

export interface CompareWorkspaceProps {
  initialComparison?: CompareVehiclesResponse;
  initialVehicleIds?: string[];
  initialOnlyDifferences?: boolean;
}

export function CompareWorkspace({
  initialComparison,
  initialVehicleIds,
  initialOnlyDifferences = false,
}: CompareWorkspaceProps = {}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  const { authenticated, openAuthDialog } = useAuth();
  const { notify } = useToast();

  const initialSlots = useMemo(
    () => parseInitialSlotIds(searchParams, initialVehicleIds),
    [searchParams, initialVehicleIds],
  );

  const [slotIds, setSlotIds] = useState<Array<string | null>>(initialSlots);
  const [cachedSummaries, setCachedSummaries] = useState<Record<string, CatalogVehicleSummary>>({});
  const [activeGroup, setActiveGroup] = useState<CompareGroupKey>('resumo');
  const [onlyDifferences, setOnlyDifferences] = useState<boolean>(() => {
    const rawDiff = searchParams.get('diff')?.trim().toLowerCase();
    if (rawDiff === 'true' || rawDiff === '1') return true;
    return Boolean(initialOnlyDifferences);
  });
  const [linkCopied, setLinkCopied] = useState(false);
  const [liveStatusMessage, setLiveStatusMessage] = useState('');
  const [savingComparison, setSavingComparison] = useState(false);
  const [savedPanelOpen, setSavedPanelOpen] = useState(false);
  const [savedComparisonsRequested, setSavedComparisonsRequested] = useState(false);
  const [deletingSavedId, setDeletingSavedId] = useState<string | null>(null);
  const isFirstUrlSync = useRef(true);
  const copyResetTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyResetTimerRef.current !== null) {
        window.clearTimeout(copyResetTimerRef.current);
      }
    };
  }, []);

  const selectedVehicleIds = useMemo(
    () => slotIds.filter((id): id is string => Boolean(id)),
    [slotIds],
  );

  const initialIdsSignature = useMemo(
    () => (initialVehicleIds && initialVehicleIds.length > 0 ? initialVehicleIds.join(',') : ''),
    [initialVehicleIds],
  );
  const matchesInitialComparison = Boolean(
    initialComparison &&
      initialIdsSignature.length > 0 &&
      selectedVehicleIds.join(',') === initialIdsSignature,
  );

  // Sync selected vehicle IDs -> shareable URL (?v=id1&v=id2...)
  useEffect(() => {
    if (isFirstUrlSync.current) {
      isFirstUrlSync.current = false;
      return;
    }
    const nextParams = new URLSearchParams();
    for (const id of selectedVehicleIds) {
      nextParams.append('v', id);
    }
    const nextQuery = nextParams.toString();
    const currentQuery = searchParams.toString();
    if (nextQuery !== currentQuery) {
      const target = nextQuery ? `${pathname}?${nextQuery}` : pathname;
      router.replace(target, { scroll: false });
    }
  }, [pathname, router, searchParams, selectedVehicleIds]);

  const compareQuery = useQuery<CompareVehiclesResponse, ApiClientError>({
    queryKey: ['compare-vehicles', selectedVehicleIds],
    enabled: selectedVehicleIds.length >= 1,
    initialData: matchesInitialComparison ? initialComparison : undefined,
    staleTime: matchesInitialComparison ? 60_000 : undefined,
    placeholderData: (previousData) => previousData,
    queryFn: ({ signal }) => {
      const idsParam = selectedVehicleIds.map((id) => encodeURIComponent(id)).join(',');
      return fetchApiJson<CompareVehiclesResponse>(`/api/v1/compare?ids=${idsParam}`, signal);
    },
  });

  // Lazy authenticated query: NEVER fires on mount — only when panel is opened or after saving
  const savedComparisonsQuery = useQuery<SavedComparisonsListResponse>({
    queryKey: ['saved-comparisons'],
    enabled: authenticated && (savedPanelOpen || savedComparisonsRequested),
    staleTime: 60_000,
    retry: false,
    queryFn: ({ signal }) => fetchSavedComparisons(signal),
  });

  const savedComparisons = savedComparisonsQuery.data?.data.items ?? [];

  // Resolve up to 3 real comparison presets dynamically from /api/v1/catalog ONLY in empty state
  const dynamicPresetsQuery = useQuery<ResolvedComparisonPreset[]>({
    queryKey: ['compare-dynamic-presets'],
    enabled: selectedVehicleIds.length === 0,
    staleTime: 5 * 60_000,
    retry: false,
    queryFn: async ({ signal }) => {
      const uniqueQueries = Array.from(
        new Set(DYNAMIC_PRESET_DEFINITIONS.flatMap((def) => [def.queryA, def.queryB])),
      );

      const settled = await Promise.allSettled(
        uniqueQueries.map(async (q) => {
          const params = new URLSearchParams({ q, limit: '5', sort: 'relevance' });
          const res = await fetchApiJson<CatalogListResponse>(
            `/api/v1/catalog?${params.toString()}`,
            signal,
          );
          return [q, res.data.databaseState === 'ready' ? res.data.items : []] as const;
        }),
      );

      const resultsByQuery = new Map<string, CatalogVehicleSummary[]>();
      for (const outcome of settled) {
        if (outcome.status === 'fulfilled') {
          const [q, items] = outcome.value;
          resultsByQuery.set(q, items);
        }
      }

      const resolved: ResolvedComparisonPreset[] = [];
      for (const def of DYNAMIC_PRESET_DEFINITIONS) {
        const listA = resultsByQuery.get(def.queryA) ?? [];
        const listB = resultsByQuery.get(def.queryB) ?? [];
        const vehicleA = pickBestPresetCandidate(listA, def.matchA);
        const vehicleB = vehicleA
          ? pickBestPresetCandidate(listB, def.matchB, vehicleA.id)
          : null;
        if (vehicleA && vehicleB && vehicleA.id !== vehicleB.id) {
          resolved.push({
            key: def.key,
            category: def.category,
            vehicleA,
            vehicleB,
          });
        }
      }

      return resolved.slice(0, 3);
    },
  });

  const engineAnalysis = compareQuery.data?.data.engineAnalysis ?? null;

  const comparedById = useMemo(() => {
    const map = new Map<string, CompareVehicleColumnData>();
    for (const col of compareQuery.data?.data.vehicles ?? []) {
      map.set(col.detail.vehicle.id, col);
      map.set(col.detail.vehicle.canonicalKey, col);
    }
    return map;
  }, [compareQuery.data?.data.vehicles]);

  const slotColumns = useMemo<Array<CompareVehicleColumnData | null>>(
    () => slotIds.map((id) => (id ? (comparedById.get(id) ?? null) : null)),
    [slotIds, comparedById],
  );

  const populatedSlotIndices = useMemo(() => {
    const indices: number[] = [];
    slotColumns.forEach((col, idx) => {
      if (col) indices.push(idx);
    });
    return indices;
  }, [slotColumns]);

  const populatedColumns = useMemo<CompareVehicleColumnData[]>(
    () => slotColumns.filter((col): col is CompareVehicleColumnData => col !== null),
    [slotColumns],
  );

  const headerSlots: CompareSlot[] = useMemo(
    () =>
      slotIds.map((id, slotIndex) => {
        const col = slotColumns[slotIndex];
        if (col) {
          const v = col.detail.vehicle;
          return {
            slotIndex,
            vehicleId: v.id,
            manufacturer: v.manufacturer,
            model: v.subModel ?? v.model,
            versionLabel: v.versionName,
            modelYear: v.modelYear,
            isZeroKm: v.isZeroKm,
            fipePriceBrl: v.latestFipePriceBrl,
            fipeReferenceMonth: v.latestFipeReferenceMonth,
            coverageTier: col.detail.coverage.tier,
            photoUrl: v.photoUrl,
            photoAttribution: v.photoAttribution,
            siblingVariants: col.detail.siblingVariants,
          };
        }
        const cached = id ? cachedSummaries[id] : undefined;
        if (cached) {
          return {
            slotIndex,
            vehicleId: cached.id,
            manufacturer: cached.manufacturer,
            model: cached.model,
            versionLabel: cached.versionName,
            modelYear: cached.modelYear,
            isZeroKm: cached.isZeroKm,
            fipePriceBrl: cached.latestFipePriceBrl,
            fipeReferenceMonth: cached.latestFipeReferenceMonth,
            coverageTier: cached.coverageTier,
            photoUrl: cached.photoUrl,
            photoAttribution: cached.photoAttribution,
          };
        }
        return {
          slotIndex,
          vehicleId: id ?? undefined,
          isLoading: Boolean(id && compareQuery.isLoading),
        };
      }),
    [slotIds, slotColumns, cachedSummaries, compareQuery.isLoading],
  );

  const tableColumns: SpecColumn[] = useMemo(
    () =>
      headerSlots.map((slot) => {
        const yearLabel = slot.isZeroKm
          ? slot.modelYear
            ? `0 km · ${slot.modelYear}`
            : '0 km'
          : slot.modelYear
            ? String(slot.modelYear)
            : '';
        return {
          id: `slot-${slot.slotIndex}`,
          slotIndex: slot.slotIndex,
          label: slot.model
            ? `${slot.manufacturer} ${slot.model}`
            : `Veículo ${slot.slotIndex + 1}`,
          subtitle: slot.versionLabel
            ? `${slot.versionLabel}${yearLabel ? ` (${yearLabel})` : ''}`
            : 'Selecione um veículo acima',
        };
      }),
    [headerSlots],
  );

  const { groups: rowsByGroup, derivedRows } = useMemo(
    () => buildComparisonTables(slotColumns, populatedSlotIndices, engineAnalysis),
    [slotColumns, populatedSlotIndices, engineAnalysis],
  );

  const differenceCountsByGroup = useMemo(() => {
    const counts: Record<CompareGroupKey, number> = {
      resumo: 0,
      desempenho: 0,
      consumo: 0,
      equipamentos: 0,
      custos: 0,
    };
    for (const tab of TAB_LABELS) {
      counts[tab.key] = rowsByGroup[tab.key].filter((r) => r.hasDifference).length;
    }
    counts.resumo += derivedRows.filter((r) => r.hasDifference).length;
    return counts;
  }, [rowsByGroup, derivedRows]);

  const comparabilitySummary = useMemo(() => {
    if (!engineAnalysis) return null;
    const comparableSpecRowCount = engineAnalysis.specRows.filter(
      (r) => r.comparability === 'comparable',
    ).length;
    const incompatibleSpecRowCount = engineAnalysis.stats.incompatibleSpecRowCount;
    return {
      comparableSpecRowCount,
      incompatibleSpecRowCount,
      editorialPolicy: engineAnalysis.editorialPolicy,
      formulaVersion: engineAnalysis.meta.formulaVersion,
    };
  }, [engineAnalysis]);

  const executiveSummary = useMemo(() => {
    if (populatedSlotIndices.length < 2) return null;

    // Deduplicated factual count of differing rows across matrix + derived indicators
    const allMatrixRows: SpecRow[] = [
      ...rowsByGroup.resumo,
      ...rowsByGroup.desempenho,
      ...rowsByGroup.consumo,
      ...rowsByGroup.equipamentos,
      ...rowsByGroup.custos.filter((r) => r.id !== 'cost-per-cv'),
      ...derivedRows,
    ];
    const totalTrackedCount = allMatrixRows.length;
    const totalDiffCount = allMatrixRows.filter((r) => r.hasDifference).length;

    // Verified FIPE price span (lowest -> highest, strictly factual without declaring any winner)
    const fipeEntries = populatedSlotIndices
      .map((slotIndex) => {
        const col = slotColumns[slotIndex];
        const rawPrice = col?.detail.vehicle.latestFipePriceBrl;
        if (!col || !rawPrice) return null;
        const numeric = Number(rawPrice);
        if (!Number.isFinite(numeric) || numeric <= 0) return null;
        return {
          slotIndex,
          name: `${col.detail.vehicle.manufacturer} ${col.detail.vehicle.subModel ?? col.detail.vehicle.model}`,
          rawPrice,
          numeric,
        };
      })
      .filter((entry): entry is NonNullable<typeof entry> => entry !== null)
      .sort((a, b) => a.numeric - b.numeric);

    const fipeRange =
      fipeEntries.length >= 2
        ? {
            lowest: fipeEntries[0]!,
            highest: fipeEntries[fipeEntries.length - 1]!,
            spreadBrl: (fipeEntries[fipeEntries.length - 1]!.numeric - fipeEntries[0]!.numeric).toFixed(2),
          }
        : null;

    // Proportional visual bars for strictly compatible-unit verified attributes
    interface ProportionalMetricGroup {
      id: string;
      title: string;
      unitNote: string;
      entries: Array<{
        slotIndex: number;
        shortName: string;
        numeric: number;
        displayText: string;
        percentOfMax: number;
      }>;
    }

    const barGroups: ProportionalMetricGroup[] = [];

    const parsePositiveNumeric = (raw: string | null | undefined): number | null => {
      if (!raw) return null;
      const n = Number(raw.replace(',', '.'));
      return Number.isFinite(n) && n > 0 ? n : null;
    };

    const buildGroup = (
      id: string,
      title: string,
      unitNote: string,
      items: Array<{ slotIndex: number; shortName: string; numeric: number; displayText: string }>,
    ) => {
      if (items.length < 2) return;
      const maxVal = Math.max(...items.map((item) => item.numeric));
      if (!Number.isFinite(maxVal) || maxVal <= 0) return;
      barGroups.push({
        id,
        title,
        unitNote,
        entries: items.map((item) => ({
          ...item,
          percentOfMax: Math.max(8, Math.round((item.numeric / maxVal) * 100)),
        })),
      });
    };

    const powerEntries = populatedSlotIndices
      .map((slotIndex) => {
        const col = slotColumns[slotIndex];
        if (!col) return null;
        const extracted = extractPowerCell(col);
        if (extracted.cell.status !== 'verified' || (extracted.cell.unit ?? 'cv') !== 'cv') {
          return null;
        }
        const numeric = parsePositiveNumeric(extracted.cell.value);
        if (numeric === null || !extracted.cell.value) return null;
        return {
          slotIndex,
          shortName: `${col.detail.vehicle.manufacturer} ${col.detail.vehicle.subModel ?? col.detail.vehicle.model}`,
          numeric,
          displayText: `${extracted.cell.value} cv`,
        };
      })
      .filter((e): e is NonNullable<typeof e> => e !== null);
    buildGroup('bar-power', 'Potência máxima', 'cv verificados', powerEntries);

    const wtpEntries = populatedSlotIndices
      .map((slotIndex) => {
        const col = slotColumns[slotIndex];
        if (!col || !col.weightToPowerKgPerCv) return null;
        const numeric = parsePositiveNumeric(col.weightToPowerKgPerCv);
        if (numeric === null) return null;
        return {
          slotIndex,
          shortName: `${col.detail.vehicle.manufacturer} ${col.detail.vehicle.subModel ?? col.detail.vehicle.model}`,
          numeric,
          displayText: `${formatNumberPtBr(col.weightToPowerKgPerCv)} kg/cv`,
        };
      })
      .filter((e): e is NonNullable<typeof e> => e !== null);
    buildGroup('bar-wtp', 'Peso-potência', 'kg/cv · menor razão = maior agilidade', wtpEntries);

    const isGas = (f: string) => f.includes('gasolin');
    const urbanGasEntries = populatedSlotIndices
      .map((slotIndex) => {
        const col = slotColumns[slotIndex];
        if (!col) return null;
        const rec = findConsumptionRecord(col.detail.consumption, isGas, 'urban', ['km/l']);
        if (!rec) return null;
        const numeric = parsePositiveNumeric(rec.value);
        if (numeric === null) return null;
        return {
          slotIndex,
          shortName: `${col.detail.vehicle.manufacturer} ${col.detail.vehicle.subModel ?? col.detail.vehicle.model}`,
          numeric,
          displayText: `${formatNumberPtBr(rec.value)} km/l`,
        };
      })
      .filter((e): e is NonNullable<typeof e> => e !== null);
    buildGroup('bar-urban-gas', 'Consumo urbano (Gasolina)', 'PBEV em km/l', urbanGasEntries);

    return {
      totalTrackedCount,
      totalDiffCount,
      fipeRange,
      barGroups: barGroups.slice(0, 3),
    };
  }, [populatedSlotIndices, rowsByGroup, derivedRows, slotColumns]);

  const activeDifferenceCount = differenceCountsByGroup[activeGroup];
  const databaseState = compareQuery.data?.data.databaseState ?? 'ready';
  const marketShortcutHref =
    selectedVehicleIds.length > 0
      ? `/mercado?v=${encodeURIComponent(selectedVehicleIds.join(','))}`
      : '/mercado';
  const simulatorShortcutHref =
    selectedVehicleIds.length > 0
      ? `/simuladores?v=${encodeURIComponent(selectedVehicleIds[0]!)}`
      : '/simuladores';
  const canShareOrExport = populatedColumns.length >= 2;
  const resolvedPresets = dynamicPresetsQuery.data ?? [];

  function handlePickVehicle(slotIndex: number, vehicle: CatalogVehicleSummary) {
    setCachedSummaries((prev) => ({ ...prev, [vehicle.id]: vehicle }));
    setSlotIds((prev) => {
      const next = [...prev];
      next[slotIndex] = vehicle.id;
      return next;
    });
  }

  function handleApplyPreset(preset: ResolvedComparisonPreset) {
    setCachedSummaries((prev) => ({
      ...prev,
      [preset.vehicleA.id]: preset.vehicleA,
      [preset.vehicleB.id]: preset.vehicleB,
    }));
    setSlotIds([preset.vehicleA.id, preset.vehicleB.id]);
  }

  function handleRemoveSlot(slotIndex: number) {
    setSlotIds((prev) => {
      if (prev.length > MIN_COMPARE_SLOTS) {
        return prev.filter((_, idx) => idx !== slotIndex);
      }
      const next = [...prev];
      next[slotIndex] = null;
      return next;
    });
  }

  function handleAddSlot() {
    setSlotIds((prev) => {
      if (prev.length >= MAX_COMPARE_SLOTS) return prev;
      return [...prev, null];
    });
  }

  async function handleCopyLink() {
    if (!canShareOrExport) return;
    const params = new URLSearchParams();
    for (const id of selectedVehicleIds) {
      params.append('v', id);
    }
    const sharePath = `${pathname}?${params.toString()}`;
    const shareUrl =
      typeof window !== 'undefined' && window.location?.origin
        ? `${window.location.origin}${sharePath}`
        : sharePath;

    try {
      if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) {
        setLiveStatusMessage('Cópia automática indisponível neste navegador.');
        return;
      }
      await navigator.clipboard.writeText(shareUrl);
      setLinkCopied(true);
      setLiveStatusMessage('Link da comparação copiado para a área de transferência.');
      if (copyResetTimerRef.current !== null) {
        window.clearTimeout(copyResetTimerRef.current);
      }
      copyResetTimerRef.current = window.setTimeout(() => {
        setLinkCopied(false);
        copyResetTimerRef.current = null;
      }, 2500);
    } catch {
      setLiveStatusMessage('Não foi possível copiar o link automaticamente.');
    }
  }

  function handleExportCsv() {
    if (!canShareOrExport) return;
    const dateStamp = new Date().toISOString().slice(0, 10);
    const csv = buildComparisonCsv(populatedColumns, engineAnalysis);
    triggerTextDownload(`rpm-comparacao-${dateStamp}.csv`, csv, 'text/csv;charset=utf-8');
    setLiveStatusMessage('Arquivo CSV da comparação exportado.');
  }

  function handleExportMarkdown() {
    if (!canShareOrExport) return;
    const dateStamp = new Date().toISOString().slice(0, 10);
    const md = buildComparisonMarkdown(populatedColumns, engineAnalysis);
    triggerTextDownload(`rpm-comparacao-${dateStamp}.md`, md, 'text/markdown;charset=utf-8');
    setLiveStatusMessage('Relatório Markdown da comparação exportado.');
  }

  async function handleSaveComparison() {
    if (!canShareOrExport || savingComparison) return;
    if (!authenticated) {
      openAuthDialog('login');
      return;
    }

    const versionIds =
      populatedColumns.length >= 2
        ? populatedColumns.map((col) => col.detail.vehicle.id)
        : selectedVehicleIds;
    const title = populatedColumns
      .map((col) => `${col.detail.vehicle.manufacturer} ${col.detail.vehicle.model}`)
      .join(' vs ')
      .slice(0, 120);

    setSavingComparison(true);
    try {
      await mutateApiJson<{ data: { item: SavedComparisonItem } }>('/api/v1/me/comparisons', {
        method: 'POST',
        body: {
          versionIds,
          onlyDifferences,
          title,
        },
      });
      setSavedComparisonsRequested(true);
      await queryClient.invalidateQueries({ queryKey: ['saved-comparisons'] });
      setLiveStatusMessage('Comparação salva na sua conta.');
      notify({
        title: 'Comparação salva',
        description: title,
        tone: 'success',
      });
    } catch (error: unknown) {
      notify({
        title: 'Não foi possível salvar a comparação',
        description: error instanceof Error ? error.message : undefined,
        tone: 'error',
      });
    } finally {
      setSavingComparison(false);
    }
  }

  function handleLoadSavedComparison(item: SavedComparisonItem) {
    if (item.vehicles.length > 0) {
      setCachedSummaries((prev) => {
        const next = { ...prev };
        for (const vehicle of item.vehicles) {
          next[vehicle.id] = vehicle;
        }
        return next;
      });
    }
    const nextIds: Array<string | null> = item.versionIds.slice(0, MAX_COMPARE_SLOTS);
    while (nextIds.length < MIN_COMPARE_SLOTS) {
      nextIds.push(null);
    }
    setSlotIds(nextIds);
    setOnlyDifferences(Boolean(item.onlyDifferences));
    setSavedPanelOpen(false);
    setLiveStatusMessage(`Comparação carregada: ${item.title ?? 'salva'}.`);
  }

  async function handleDeleteSavedComparison(id: string) {
    if (deletingSavedId === id) return;
    setDeletingSavedId(id);
    try {
      await mutateApiJson<{ data: { deleted: boolean } }>(
        `/api/v1/me/comparisons/${encodeURIComponent(id)}`,
        { method: 'DELETE' },
      );
      await queryClient.invalidateQueries({ queryKey: ['saved-comparisons'] });
      notify({
        title: 'Comparação removida',
        tone: 'neutral',
      });
    } catch (error: unknown) {
      notify({
        title: 'Não foi possível excluir comparação',
        description: error instanceof Error ? error.message : undefined,
        tone: 'error',
      });
    } finally {
      setDeletingSavedId((current) => (current === id ? null : current));
    }
  }

  return (
    <div className="space-y-6">
      <div className={selectedVehicleIds.length > 0 ? 'min-h-[300px]' : 'min-h-[192px]'}>
        <CompareHeader
          slots={headerSlots}
          maxSlots={MAX_COMPARE_SLOTS}
          selectedVehicleIds={selectedVehicleIds}
          onPickVehicle={handlePickVehicle}
          onRemoveSlot={handleRemoveSlot}
          onAddSlot={handleAddSlot}
        />
      </div>

      {/* Calm Editorial Toolbar */}
      <div className="flex flex-col gap-3.5 border-t border-white/[0.06] pt-5 lg:flex-row lg:items-center lg:justify-between">
        <div className="space-y-1">
          <SectionEyebrow>Matriz técnica comparativa</SectionEyebrow>
          <p className="text-xs text-rpm-secondary">
            Compare de 2 a 4 versões reais lado a lado. Campos sem evidência verificada permanecem
            explicitamente como <strong className="text-rpm-label">Desconhecido</strong>.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <DifferenceFilter
            checked={onlyDifferences}
            onChange={setOnlyDifferences}
            differenceCount={activeDifferenceCount}
            disabled={populatedSlotIndices.length < 2}
          />

          {canShareOrExport ? (
            <div
              role="group"
              aria-label="Compartilhar e exportar comparação"
              className="flex flex-wrap items-center gap-1.5 border-white/[0.07] sm:border-l sm:pl-2.5"
            >
              <Button
                variant="secondary"
                size="sm"
                loading={savingComparison}
                onClick={() => void handleSaveComparison()}
              >
                <Bookmark className="h-3.5 w-3.5 text-rpm-ruby-text" aria-hidden="true" />
                <span>Salvar comparação</span>
              </Button>
              <Button variant="ghost" size="sm" onClick={() => void handleCopyLink()}>
                {linkCopied ? (
                  <Check className="h-3.5 w-3.5 text-rpm-verified" aria-hidden="true" />
                ) : (
                  <Copy className="h-3.5 w-3.5 text-rpm-ruby-text" aria-hidden="true" />
                )}
                <span>{linkCopied ? 'Link copiado' : 'Copiar link'}</span>
              </Button>
              <Button variant="ghost" size="sm" onClick={handleExportCsv}>
                <Download className="h-3.5 w-3.5 text-rpm-ruby-text" aria-hidden="true" />
                <span>Exportar CSV</span>
              </Button>
              <Button variant="ghost" size="sm" onClick={handleExportMarkdown}>
                <FileText className="h-3.5 w-3.5 text-rpm-ruby-text" aria-hidden="true" />
                <span>Exportar Markdown</span>
              </Button>
            </div>
          ) : null}
        </div>
      </div>

      {/* Collapsible Saved Comparisons Panel (Authenticated only, lazy-fetched on expand/save) */}
      {authenticated ? (
        <div className="rounded-[14px] border border-white/[0.07] bg-rpm-surface/75">
          <button
            type="button"
            aria-expanded={savedPanelOpen}
            onClick={() => {
              setSavedPanelOpen((prev) => {
                const next = !prev;
                if (next) setSavedComparisonsRequested(true);
                return next;
              });
            }}
            className="flex min-h-[44px] w-full items-center justify-between gap-3 rounded-[14px] px-4 py-3 text-left transition-colors duration-[150ms] hover:bg-white/[0.03] cursor-pointer"
          >
            <span className="inline-flex items-center gap-2 text-xs font-medium text-rpm-text">
              <Bookmark className="h-3.5 w-3.5 text-rpm-ruby-text" aria-hidden="true" />
              <span>Minhas comparações salvas</span>
              {savedComparisonsQuery.data ? (
                <Badge variant="outline" className="font-mono text-[11px]">
                  {savedComparisonsQuery.data.data.total}
                </Badge>
              ) : null}
            </span>
            <ChevronDown
              className={cn(
                'h-4 w-4 text-rpm-secondary transition-transform duration-[220ms] ease-[cubic-bezier(0.22,1,0.36,1)]',
                savedPanelOpen && 'scale-y-[-1]',
              )}
              aria-hidden="true"
            />
          </button>

          {savedPanelOpen ? (
            <div className="border-t border-white/[0.06] px-4 py-3 space-y-2">
              {savedComparisonsQuery.isLoading ? (
                <div className="space-y-2" role="status" aria-label="Carregando comparações salvas">
                  <Skeleton className="h-12 w-full rounded-[9px]" />
                  <Skeleton className="h-12 w-full rounded-[9px]" />
                </div>
              ) : savedComparisonsQuery.isError ? (
                <ErrorState
                  title="Não foi possível carregar comparações salvas"
                  message={
                    savedComparisonsQuery.error instanceof Error
                      ? savedComparisonsQuery.error.message
                      : 'Falha temporária ao consultar sua conta.'
                  }
                  onRetry={() => {
                    void savedComparisonsQuery.refetch();
                  }}
                />
              ) : savedComparisons.length === 0 ? (
                <p className="text-xs text-rpm-secondary">
                  Nenhuma comparação salva ainda. Selecione ao menos 2 veículos e clique em{' '}
                  <strong className="text-rpm-text">Salvar comparação</strong>.
                </p>
              ) : (
                <ul className="divide-y divide-white/[0.06]" role="list">
                  {savedComparisons.map((item) => {
                    const fallbackLabel =
                      item.vehicles.length > 0
                        ? item.vehicles.map((v) => `${v.manufacturer} ${v.model}`).join(' vs ')
                        : `${item.versionIds.length} versões`;
                    const displayTitle = item.title?.trim() || fallbackLabel;
                    const shareHref = `/comparar?${item.versionIds
                      .map((id) => `v=${encodeURIComponent(id)}`)
                      .join('&')}${item.onlyDifferences ? '&diff=true' : ''}`;

                    return (
                      <li
                        key={item.id}
                        className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-1 last:pb-1"
                      >
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="truncate text-xs font-medium text-rpm-text">
                            {displayTitle}
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-rpm-muted">
                            <span className="font-mono">{item.versionIds.length} versões</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono">{formatSavedDatePtBr(item.createdAt)}</span>
                            {item.onlyDifferences ? (
                              <Badge variant="ruby" className="px-2 py-0 text-[11px]">
                                Somente diferenças
                              </Badge>
                            ) : null}
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <Link
                            href={shareHref}
                            onClick={(event) => {
                              event.preventDefault();
                              handleLoadSavedComparison(item);
                            }}
                            className="inline-flex min-h-[36px] sm:min-h-[32px] items-center gap-1.5 rounded-[8px] border border-white/[0.1] bg-rpm-raised px-3 text-xs font-medium text-rpm-text transition-colors duration-[150ms] hover:border-rpm-ruby-text/55 hover:text-rpm-ruby-soft"
                          >
                            <span>Abrir</span>
                            <ArrowRight className="h-3.5 w-3.5 text-rpm-ruby-text" aria-hidden="true" />
                          </Link>
                          <button
                            type="button"
                            disabled={deletingSavedId === item.id}
                            aria-label={`Excluir comparação salva ${displayTitle}`}
                            onClick={() => void handleDeleteSavedComparison(item.id)}
                            className="inline-flex h-9 w-9 sm:h-8 sm:w-8 items-center justify-center rounded-[8px] border border-white/[0.08] text-rpm-secondary transition-colors duration-[150ms] hover:border-rpm-error/45 hover:bg-rpm-danger-surface hover:text-rpm-error-text disabled:opacity-45 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Accessible live feedback for clipboard & export actions */}
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {liveStatusMessage}
      </div>

      {/* Initial Differences & Highlights Editorial Summary Strip (strictly factual, no global winner) */}
      {executiveSummary && !compareQuery.isError && !compareQuery.isLoading ? (
        <section
          aria-label="Resumo inicial de diferenças relevantes"
          className="relative overflow-hidden rounded-[16px] border border-white/[0.08] bg-rpm-surface/90 p-5 sm:p-6 space-y-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.03)]"
        >
          <div aria-hidden="true" className="rpm-hero-rim" />

          <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2.5">
                <SectionEyebrow className="text-rpm-ruby-text">
                  Panorama inicial de diferenças
                </SectionEyebrow>
                <Badge variant="ruby" className="font-mono tabular-nums text-[11px]">
                  {executiveSummary.totalDiffCount} de {executiveSummary.totalTrackedCount} atributos diferem
                </Badge>
              </div>
              {executiveSummary.fipeRange ? (
                <p className="text-[13px] text-rpm-secondary leading-relaxed">
                  Faixa FIPE comparada:{' '}
                  <span className="font-medium text-rpm-text">
                    {executiveSummary.fipeRange.lowest.name}
                  </span>{' '}
                  <span className="font-mono text-rpm-label tabular-nums">
                    ({formatBrlDisplay(executiveSummary.fipeRange.lowest.rawPrice)})
                  </span>{' '}
                  <span aria-hidden="true" className="text-rpm-muted">
                    →
                  </span>{' '}
                  <span className="font-medium text-rpm-text">
                    {executiveSummary.fipeRange.highest.name}
                  </span>{' '}
                  <span className="font-mono text-rpm-label tabular-nums">
                    ({formatBrlDisplay(executiveSummary.fipeRange.highest.rawPrice)})
                  </span>
                  {Number(executiveSummary.fipeRange.spreadBrl) > 0 ? (
                    <span className="text-rpm-muted font-mono tabular-nums">
                      {' '}
                      · amplitude de {formatBrlDisplay(executiveSummary.fipeRange.spreadBrl)}
                    </span>
                  ) : null}
                </p>
              ) : (
                <p className="text-[13px] text-rpm-secondary">
                  Leitura objetiva por atributo verificado — sem atribuição de vencedor global.
                </p>
              )}
            </div>
          </div>

          {executiveSummary.barGroups.length > 0 ? (
            <div
              className={cn(
                'grid grid-cols-1 gap-y-5 border-t border-white/[0.06] pt-5 md:divide-x md:divide-white/[0.06]',
                executiveSummary.barGroups.length === 2
                  ? 'md:grid-cols-2'
                  : executiveSummary.barGroups.length >= 3
                    ? 'md:grid-cols-3'
                    : 'md:grid-cols-1',
              )}
            >
              {executiveSummary.barGroups.map((group) => (
                <div
                  key={group.id}
                  className="space-y-3 md:px-5 md:first:pl-0 md:last:pr-0"
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="font-[family-name:var(--font-display)] text-[13px] font-medium tracking-[-0.01em] text-rpm-text">
                      {group.title}
                    </span>
                    <span className="font-mono text-[11px] text-rpm-muted">{group.unitNote}</span>
                  </div>
                  <div className="space-y-2.5">
                    {group.entries.map((entry) => {
                      const accent = getCompareSlotAccent(entry.slotIndex);
                      return (
                        <div key={`${group.id}-${entry.slotIndex}`} className="space-y-1.5">
                          <div className="flex items-center justify-between gap-2 text-[11px]">
                            <span className="inline-flex min-w-0 items-center gap-1.5 text-rpm-secondary">
                              <span
                                aria-hidden="true"
                                className={cn('h-1.5 w-1.5 rounded-full shrink-0', accent.dotClass)}
                              />
                              <span className="truncate">{entry.shortName}</span>
                            </span>
                            <span className="shrink-0 font-mono font-medium text-rpm-text tabular-nums">
                              {entry.displayText}
                            </span>
                          </div>
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.06]">
                            <div
                              className={cn(
                                'h-full rounded-full opacity-90 transition-[width] duration-[220ms] ease-[cubic-bezier(0.22,1,0.36,1)]',
                                accent.barClass,
                              )}
                              style={{ width: `${entry.percentOfMax}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          ) : null}
        </section>
      ) : null}

      {/* Factual Comparability Summary Strip (ComparisonEngine — open hairline architecture) */}
      {comparabilitySummary && populatedColumns.length >= 2 && !compareQuery.isError ? (
        <div
          aria-label="Resumo de comparabilidade"
          className="border-y border-white/[0.06] py-3.5 space-y-2"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-rpm-label">
                <ShieldCheck className="h-3.5 w-3.5 text-rpm-ruby-text" aria-hidden="true" />
                Resumo de comparabilidade
              </span>
              <Badge variant="outline" className="font-mono text-[11px]">
                {comparabilitySummary.formulaVersion}
              </Badge>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <Badge variant="verified" className="font-mono tabular-nums text-[11px]">
                <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />
                <span>{comparabilitySummary.comparableSpecRowCount} comparáveis</span>
              </Badge>
              {comparabilitySummary.incompatibleSpecRowCount > 0 ? (
                <Badge variant="warning" className="font-mono tabular-nums text-[11px]">
                  <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
                  <span>
                    {comparabilitySummary.incompatibleSpecRowCount}{' '}
                    {comparabilitySummary.incompatibleSpecRowCount === 1
                      ? 'metodologia incompatível'
                      : 'metodologias incompatíveis'}
                  </span>
                </Badge>
              ) : (
                <Badge variant="neutral" className="font-mono tabular-nums text-[11px]">
                  <span>0 incompatíveis</span>
                </Badge>
              )}
            </div>
          </div>

          <p className="text-xs text-rpm-secondary leading-relaxed">
            {comparabilitySummary.editorialPolicy}
          </p>
        </div>
      ) : null}

      {/* API Error, Database State, Loading, or Real Comparison Matrix */}
      {compareQuery.isError ? (
        <ErrorState
          title="Não foi possível carregar os dados comparativos"
          message={compareQuery.error.message}
          requestId={compareQuery.error.requestId}
          onRetry={() => {
            void compareQuery.refetch();
          }}
        />
      ) : compareQuery.isLoading && selectedVehicleIds.length > 0 ? (
        <div
          role="status"
          aria-label="Carregando especificações comparativas"
          className="space-y-3"
        >
          <Skeleton className="h-10 w-full rounded-[11px]" />
          <Skeleton className="h-64 w-full rounded-[14px]" />
        </div>
      ) : databaseState === 'not_configured' ? (
        <EmptyState
          eyebrow="Ambiente local sem banco conectado"
          title="Banco PostgreSQL Neon não conectado"
          description="Configure DATABASE_URL e execute as migrations e o ETL para carregar versões reais no comparador."
          icon={<Database className="h-4 w-4 text-rpm-ruby-text" aria-hidden="true" />}
        />
      ) : selectedVehicleIds.length > 0 &&
        databaseState === 'empty' &&
        populatedSlotIndices.length === 0 &&
        !compareQuery.isFetching ? (
        <EmptyState
          eyebrow="Versões não encontradas"
          title="Nenhum dos veículos informados está ativo no catálogo"
          description="Use os seletores acima para escolher versões reais do catálogo por fabricante, modelo, versão, ano ou código FIPE."
          icon={<Scale className="h-4 w-4 text-rpm-ruby-text" aria-hidden="true" />}
        />
      ) : selectedVehicleIds.length === 0 ? (
        <div className="space-y-4">
          <EmptyState
            eyebrow="Pronto para comparar"
            title="Selecione de 2 a 4 veículos acima para iniciar a comparação"
            description="Use o botão 'Selecionar veículo' em cada coluna para buscar por fabricante, modelo, versão, ano ou código FIPE. Nenhuma ficha fictícia é exibida."
            icon={<Scale className="h-4 w-4 text-rpm-ruby-text" aria-hidden="true" />}
            action={
              <ButtonLink href="/explorar" variant="secondary" size="sm">
                Explorar catálogo completo
              </ButtonLink>
            }
          />

          {resolvedPresets.length > 0 ? (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <SectionEyebrow>Comparações rápidas da base real</SectionEyebrow>
                <span className="text-[11px] text-rpm-muted">
                  Versões resolvidas diretamente do catálogo ativo
                </span>
              </div>
              <div className="grid grid-cols-1 gap-2.5 md:grid-cols-3">
                {resolvedPresets.map((preset) => (
                  <button
                    key={preset.key}
                    type="button"
                    onClick={() => handleApplyPreset(preset)}
                    className="rpm-card-automotive group flex flex-col justify-between gap-2.5 rounded-[14px] border border-white/[0.08] bg-rpm-surface/85 p-4 text-left hover:border-rpm-ruby-light/45 hover:bg-rpm-raised/90 cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold uppercase tracking-[0.11em] text-rpm-ruby-text">
                        {preset.category}
                      </span>
                      <ArrowRight
                        className="h-3.5 w-3.5 text-rpm-muted transition-transform duration-[170ms] group-hover:translate-x-0.5 group-hover:text-rpm-text"
                        aria-hidden="true"
                      />
                    </div>
                    <div className="font-[family-name:var(--font-display)] text-sm font-semibold text-rpm-text leading-snug">
                      {preset.vehicleA.model} vs {preset.vehicleB.model}
                    </div>
                    <div className="space-y-0.5 font-mono text-[11px] text-rpm-secondary tabular-nums">
                      <div className="truncate">
                        {preset.vehicleA.manufacturer} {preset.vehicleA.model}
                        {preset.vehicleA.modelYear ? ` ${preset.vehicleA.modelYear}` : ''}
                        {preset.vehicleA.latestFipePriceBrl
                          ? ` · ${formatBrlDisplay(preset.vehicleA.latestFipePriceBrl)}`
                          : ''}
                      </div>
                      <div className="truncate">
                        {preset.vehicleB.manufacturer} {preset.vehicleB.model}
                        {preset.vehicleB.modelYear ? ` ${preset.vehicleB.modelYear}` : ''}
                        {preset.vehicleB.latestFipePriceBrl
                          ? ` · ${formatBrlDisplay(preset.vehicleB.latestFipePriceBrl)}`
                          : ''}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      ) : (
        <Tabs
          value={activeGroup}
          onValueChange={(value) => setActiveGroup(value as CompareGroupKey)}
        >
          <TabsList aria-label="Grupos de especificações do comparador">
            {TAB_LABELS.map((tab) => {
              const diffs = differenceCountsByGroup[tab.key];
              return (
                <TabsTrigger key={tab.key} value={tab.key}>
                  <span>{tab.label}</span>
                  {populatedSlotIndices.length >= 2 && diffs > 0 ? (
                    <Badge variant="ruby" className="px-2 py-0 font-mono text-[11px]">
                      {diffs}
                    </Badge>
                  ) : null}
                </TabsTrigger>
              );
            })}
          </TabsList>

          {TAB_LABELS.map((tab) => (
            <TabsContent key={tab.key} value={tab.key} className="space-y-5">
              <SpecTable
                columns={tableColumns}
                rows={rowsByGroup[tab.key]}
                onlyDifferences={onlyDifferences}
                caption={`Comparação técnica — ${tab.label}`}
                emptyTitle={
                  onlyDifferences
                    ? `Nenhuma diferença verificada em ${tab.label}`
                    : `Nenhum campo disponível em ${tab.label}`
                }
                emptyDescription={
                  onlyDifferences
                    ? 'Os veículos selecionados coincidem nos campos verificados deste grupo ou ainda não possuem dados verificados em comum. Desative "Somente diferenças" para ver todas as linhas.'
                    : 'Selecione versões acima para visualizar as especificações.'
                }
              />

              {tab.key === 'resumo' ? (
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <SectionEyebrow>Indicadores derivados (ComparisonEngine)</SectionEyebrow>
                    <span className="text-[11px] text-rpm-muted">
                      Razões calculadas exclusivamente com métricas verificadas da mesma versão
                    </span>
                  </div>
                  <SpecTable
                    columns={tableColumns}
                    rows={derivedRows}
                    onlyDifferences={onlyDifferences}
                    caption="Indicadores derivados (ComparisonEngine)"
                    emptyTitle="Nenhuma diferença verificada nos indicadores derivados"
                    emptyDescription="Os indicadores derivados coincidem ou ainda aguardam atributos verificados em comum."
                  />
                </div>
              ) : null}

              {tab.key === 'custos' ? (
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.06] pt-4">
                  <div className="text-xs text-rpm-secondary">
                    Quer projetar financiamento, consórcio, combustível ou custo anual de posse?
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <ButtonLink href={marketShortcutHref} variant="ghost" size="sm">
                      <LineChart className="h-3.5 w-3.5 text-rpm-ruby-text" aria-hidden="true" />
                      <span>Histórico FIPE</span>
                    </ButtonLink>
                    <ButtonLink href={simulatorShortcutHref} variant="secondary" size="sm">
                      <Calculator className="h-3.5 w-3.5 text-rpm-ruby-text" aria-hidden="true" />
                      <span>Simular financiamento e posse</span>
                    </ButtonLink>
                  </div>
                </div>
              ) : null}
            </TabsContent>
          ))}
        </Tabs>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-4 text-[11px] text-rpm-muted">
        <span>
          Legenda: <strong className="text-rpm-label">Desconhecido</strong> indica ausência de fonte
          verificada — nunca equivale a <strong className="text-rpm-label">Ausente</strong> nem a
          zero.
        </span>
        <span>
          Sem vencedor global arbitrário · unidades e protocolos preservados separadamente.
        </span>
      </div>
    </div>
  );
}
