'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { Calculator, Database, LineChart, Scale } from 'lucide-react';
import type {
  CatalogVehicleSummary,
  CompareVehicleColumnData,
  CompareVehiclesResponse,
  CoverageTier,
  VehicleConsumptionRecord,
  VehicleEquipmentItem,
  VehicleSpecItem,
} from '@/shared/api-contracts';
import { formatBrlDisplay, formatPercentDisplay, toDecimal } from '@/shared/money';
import type { DataStatus, EquipmentStatus, Evidence } from '@/shared/provenance';
import { fetchApiJson, type ApiClientError } from '@/components/providers/query-provider';
import { Badge, Card, SectionEyebrow } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { EmptyState, ErrorState } from '@/components/ui/states';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { CompareHeader, type CompareSlot } from './compare-header';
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

function parseInitialSlotIds(searchParams: {
  getAll: (name: string) => string[];
}): Array<string | null> {
  const unique: string[] = [];
  for (const raw of searchParams.getAll('v')) {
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

function isElectricVehicle(fuelType: string): boolean {
  const norm = fuelType
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '');
  return norm === 'electric' || norm === 'eletrico';
}

function normalizeFuelName(fuel: string): string {
  return fuel
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .trim();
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
  options?: { methodologyNote?: string; evidence?: Evidence | null },
): SpecRow {
  return {
    id,
    label,
    methodologyNote: options?.methodologyNote,
    evidence: options?.evidence ?? null,
    cells,
    hasDifference: computeRealRowDifference(cells, populatedSlotIndices),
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

function buildGroupRows(
  slotColumns: readonly (CompareVehicleColumnData | null)[],
  populatedIndices: readonly number[],
): Record<CompareGroupKey, SpecRow[]> {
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

  const weightToPowerCells: SpecCell[] = slotColumns.map((col) => {
    if (!col) return { status: 'unknown' };
    if (col.weightToPowerKgPerCv) {
      return {
        value: formatNumberPtBr(col.weightToPowerKgPerCv),
        unit: 'kg/cv',
        status: 'verified',
      };
    }
    return { status: 'unknown' };
  });

  const costPerCvCells: SpecCell[] = slotColumns.map((col) => {
    if (!col) return { status: 'unknown' };
    if (col.costPerCvBrl) {
      return {
        value: formatBrlDisplay(col.costPerCvBrl),
        unit: '/cv',
        status: 'verified',
      };
    }
    return { status: 'unknown' };
  });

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
    buildRow('weight-power', 'Relação peso-potência', weightToPowerCells, populatedIndices, {
      methodologyNote: 'Derivado de peso em ordem de marcha e potência da mesma versão',
    }),
    buildRow('cost-cv', 'Custo por cv', costPerCvCells, populatedIndices, {
      methodologyNote: 'Derivado de FIPE vigente e potência verificada da mesma versão',
    }),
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
    buildRow(
      'displacement',
      'Cilindrada',
      displacementExtracted.map((d) => d.cell),
      populatedIndices,
      { evidence: firstEvidence(displacementExtracted.map((d) => d.evidence)) },
    ),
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
    buildRow(
      'top-speed',
      'Velocidade máxima',
      topSpeedExtracted.map((s) => s.cell),
      populatedIndices,
      { evidence: firstEvidence(topSpeedExtracted.map((s) => s.evidence)) },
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
      buildRow(`spec-${key}`, label, extracted.map((e) => e.cell), populatedIndices, {
        evidence: firstEvidence(extracted.map((e) => e.evidence)),
      }),
    );
  }

  // ── 3. CONSUMO ──────────────────────────────────────────────────────────────
  const buildFuelCycleRow = (
    id: string,
    label: string,
    cycle: 'urban' | 'highway',
    fuelMatcher: (normFuel: string) => boolean,
    allowedUnits: readonly VehicleConsumptionRecord['unit'][],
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

    return buildRow(id, label, extracted.map((e) => e.cell), populatedIndices, {
      methodologyNote,
      evidence: firstEvidence(extracted.map((e) => e.evidence)),
    });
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

  const consumoRows: SpecRow[] = [
    buildFuelCycleRow(
      'gas-urban',
      'Gasolina · urbano',
      'urban',
      isGasoline,
      ['km/l'],
      'Ciclo Inmetro PBEV em km/l',
    ),
    buildFuelCycleRow('gas-hwy', 'Gasolina · rodoviário', 'highway', isGasoline, ['km/l']),
    buildFuelCycleRow('eth-urban', 'Etanol · urbano', 'urban', isEthanol, ['km/l']),
    buildFuelCycleRow('eth-hwy', 'Etanol · rodoviário', 'highway', isEthanol, ['km/l']),
    ...(hasAnyDiesel
      ? [
          buildFuelCycleRow('diesel-urban', 'Diesel · urbano', 'urban', isDiesel, ['km/l']),
          buildFuelCycleRow('diesel-hwy', 'Diesel · rodoviário', 'highway', isDiesel, ['km/l']),
        ]
      : []),
    buildFuelCycleRow(
      'ev-urban',
      'Elétrico · urbano',
      'urban',
      isElectricFuel,
      ['km/le', 'kWh/100km'],
      'Unidade elétrica preservada (km/le ou kWh/100km — nunca misturada com km/l)',
    ),
    buildFuelCycleRow(
      'ev-hwy',
      'Elétrico · rodoviário',
      'highway',
      isElectricFuel,
      ['km/le', 'kWh/100km'],
    ),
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
      // If it's a specific variant like "6 airbags" or "7 airbags" and status is standard, preserve label detail as note!
      const showDetailNote =
        id === 'airbags' && found.name && found.name.toLowerCase() !== 'airbags';
      return {
        cell: showDetailNote && found.status === 'standard'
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
        unit: spec.value && !spec.value.toLowerCase().includes('estrela') ? (spec.unit ?? undefined) : undefined,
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
      (item) => item.code === 'rear_camera' || item.code === 'rear_cam' || item.code.includes('parking_sensor'),
    ),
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
    buildRow('cost-per-cv', 'Custo por cv (R$/cv)', costPerCvCells, populatedIndices, {
      methodologyNote: 'Exige FIPE vigente e potência verificada da mesma versão',
    }),
  ];

  return {
    resumo: resumoRows,
    desempenho: desempenhoRows,
    consumo: consumoRows,
    equipamentos: equipamentosRows,
    custos: custosRows,
  };
}

export function CompareWorkspace() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const initialSlots = useMemo(() => parseInitialSlotIds(searchParams), [searchParams]);

  const [slotIds, setSlotIds] = useState<Array<string | null>>(initialSlots);
  const [cachedSummaries, setCachedSummaries] = useState<Record<string, CatalogVehicleSummary>>({});
  const [activeGroup, setActiveGroup] = useState<CompareGroupKey>('resumo');
  const [onlyDifferences, setOnlyDifferences] = useState(false);
  const isFirstUrlSync = useRef(true);

  const selectedVehicleIds = useMemo(
    () => slotIds.filter((id): id is string => Boolean(id)),
    [slotIds],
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
    placeholderData: (previousData) => previousData,
    queryFn: ({ signal }) => {
      const idsParam = selectedVehicleIds.map((id) => encodeURIComponent(id)).join(',');
      return fetchApiJson<CompareVehiclesResponse>(`/api/v1/compare?ids=${idsParam}`, signal);
    },
  });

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

  const rowsByGroup = useMemo(
    () => buildGroupRows(slotColumns, populatedSlotIndices),
    [slotColumns, populatedSlotIndices],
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
    return counts;
  }, [rowsByGroup]);

  const activeDifferenceCount = differenceCountsByGroup[activeGroup];
  const databaseState = compareQuery.data?.data.databaseState ?? 'ready';
  const marketShortcutHref =
    selectedVehicleIds.length > 0
      ? `/mercado?v=${encodeURIComponent(selectedVehicleIds.join(','))}`
      : '/mercado';

  function handlePickVehicle(slotIndex: number, vehicle: CatalogVehicleSummary) {
    setCachedSummaries((prev) => ({ ...prev, [vehicle.id]: vehicle }));
    setSlotIds((prev) => {
      const next = [...prev];
      next[slotIndex] = vehicle.id;
      return next;
    });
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

  return (
    <Card className="space-y-5 p-4 sm:p-6">
      <CompareHeader
        slots={headerSlots}
        maxSlots={MAX_COMPARE_SLOTS}
        selectedVehicleIds={selectedVehicleIds}
        onPickVehicle={handlePickVehicle}
        onRemoveSlot={handleRemoveSlot}
        onAddSlot={handleAddSlot}
      />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-t border-white/[0.08] pt-4">
        <div>
          <SectionEyebrow>Matriz técnica comparativa</SectionEyebrow>
          <p className="mt-1 text-xs text-[#A5A9B1]">
            Compare de 2 a 4 versões reais lado a lado. Campos sem evidência verificada permanecem
            explicitamente como <strong className="text-[#D0D3DA]">Desconhecido</strong>.
          </p>
        </div>

        <DifferenceFilter
          checked={onlyDifferences}
          onChange={setOnlyDifferences}
          differenceCount={activeDifferenceCount}
          disabled={populatedSlotIndices.length < 2}
        />
      </div>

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
          icon={<Database className="h-4 w-4 text-[#DC7387]" aria-hidden="true" />}
        />
      ) : selectedVehicleIds.length > 0 &&
        databaseState === 'empty' &&
        populatedSlotIndices.length === 0 &&
        !compareQuery.isFetching ? (
        <EmptyState
          eyebrow="Versões não encontradas"
          title="Nenhum dos veículos informados está ativo no catálogo"
          description="Use os seletores acima para escolher versões reais do catálogo por fabricante, modelo, versão, ano ou código FIPE."
          icon={<Scale className="h-4 w-4 text-[#DC7387]" aria-hidden="true" />}
        />
      ) : selectedVehicleIds.length === 0 ? (
        <EmptyState
          eyebrow="Pronto para comparar"
          title="Selecione de 2 a 4 veículos acima para iniciar a comparação"
          description="Use o botão 'Selecionar veículo' em cada coluna para buscar por fabricante, modelo, versão, ano ou código FIPE. Nenhuma ficha fictícia é exibida."
          icon={<Scale className="h-4 w-4 text-[#DC7387]" aria-hidden="true" />}
          action={
            <Link href="/explorar">
              <Button variant="secondary" size="sm" tabIndex={-1}>
                Explorar catálogo completo
              </Button>
            </Link>
          }
        />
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
                    <Badge variant="ruby" className="px-1.5 py-0 font-mono text-[10px]">
                      {diffs}
                    </Badge>
                  ) : null}
                </TabsTrigger>
              );
            })}
          </TabsList>

          {TAB_LABELS.map((tab) => (
            <TabsContent key={tab.key} value={tab.key} className="space-y-4">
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

              {tab.key === 'custos' ? (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-white/[0.08] bg-[#0E1014] px-4 py-3">
                  <div className="text-xs text-[#A5A9B1]">
                    Quer projetar financiamento, consórcio, combustível ou custo anual de posse?
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Link href={marketShortcutHref}>
                      <Button variant="ghost" size="sm" tabIndex={-1}>
                        <LineChart className="h-3.5 w-3.5 text-[#DC7387]" aria-hidden="true" />
                        <span>Histórico FIPE</span>
                      </Button>
                    </Link>
                    <Link href="/simuladores">
                      <Button variant="secondary" size="sm" tabIndex={-1}>
                        <Calculator className="h-3.5 w-3.5 text-[#DC7387]" aria-hidden="true" />
                        <span>Simular financiamento e posse</span>
                      </Button>
                    </Link>
                  </div>
                </div>
              ) : null}
            </TabsContent>
          ))}
        </Tabs>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.08] pt-3.5 text-[11px] text-[#969AA3]">
        <span>
          Legenda: <strong className="text-[#D0D3DA]">Desconhecido</strong> indica ausência de fonte
          verificada — nunca equivale a <strong className="text-[#D0D3DA]">Ausente</strong> nem a
          zero.
        </span>
        <span>
          Sem vencedor global arbitrário · unidades e protocolos preservados separadamente.
        </span>
      </div>
    </Card>
  );
}
