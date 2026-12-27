'use client';

import { useCallback, useMemo, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowLeft,
  BatteryCharging,
  Box,
  Calculator,
  Camera,
  CameraOff,
  CheckCircle2,
  ChevronRight,
  ExternalLink,
  FileCheck2,
  Fuel,
  Gauge,
  Heart,
  Layers,
  LineChart,
  RotateCcw,
  Scale,
  ShieldCheck,
  Tag,
  Zap,
} from 'lucide-react';
import type {
  CatalogVariantOption,
  CoverageTier,
  VehicleConsumptionRecord,
  VehicleDetailResponse,
  VehicleEquipmentItem,
  VehicleSpecItem,
} from '@/shared/api-contracts';
import { formatBrlDisplay } from '@/shared/money';
import type { EquipmentStatus, Evidence, SourceTier } from '@/shared/provenance';
import { resolveHomologated3dAsset } from '@/engine3d/asset-manifest';
import {
  CAMERA_LIMITS,
  CAMERA_PRESET_CONFIGS,
  GARAGE_CAMERA_PRESETS,
  resolvePresetFromKey,
  type GarageCameraPreset,
} from '@/engine3d/camera-presets';
import type { KeyboardAzimuthNudge } from '@/engine3d/ruby-studio-canvas';
import { RubyStudioErrorBoundary } from '@/engine3d/ruby-studio-error-boundary';
import { detectWebGLSupport } from '@/engine3d/webgl-support';
import { fetchApiJson, type ApiClientError } from '@/components/providers/query-provider';
import { useAuth } from '@/components/providers/auth-provider';
import { Badge, Card, SectionEyebrow } from '@/components/ui/card';
import { Button, ButtonLink } from '@/components/ui/button';
import { Skeleton, SkeletonCard } from '@/components/ui/skeleton';
import { EmptyState, ErrorState, StaleState, StatusPill } from '@/components/ui/states';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { cn } from '@/components/ui/cn';
import { AutomotivePhotoFrame } from './automotive-stage';
import { ProvenancePopover } from './provenance-popover';
import { SpecTable, type SpecRow } from './spec-table';
import {
  formatVariantYearKey,
  formatVariantYearLabel,
  selectMatchingVariant,
} from './vehicle-card';

const LazyRubyStudioCanvas = dynamic(() => import('@/engine3d/ruby-studio-canvas'), {
  ssr: false,
  loading: () => (
    <div
      role="status"
      aria-live="polite"
      className="flex h-full w-full items-center justify-center bg-rpm-bg px-6 text-center"
    >
      <div className="w-full max-w-xs space-y-3 rounded-[14px] border border-white/[0.1] bg-rpm-surface/95 p-4">
        <div className="flex items-center justify-between text-[11px] font-medium text-rpm-text">
          <span>Inicializando estúdio Ruby 3D…</span>
          <span className="font-mono text-rpm-ruby-text">WebGL</span>
        </div>
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
          <div className="rpm-skeleton h-full w-2/3 rounded-full bg-gradient-to-r from-rpm-ruby to-rpm-ruby-light" />
        </div>
      </div>
    </div>
  ),
});

const SPEC_GROUP_LABELS: Record<VehicleSpecItem['group'], string> = {
  motor: 'Motorização e transmissão',
  desempenho: 'Desempenho',
  consumo: 'Consumo e eficiência',
  dimensoes: 'Dimensões e capacidades',
  seguranca: 'Segurança',
  custos: 'Custos e manutenção',
};

const SPEC_GROUP_ORDER: readonly VehicleSpecItem['group'][] = [
  'motor',
  'desempenho',
  'consumo',
  'dimensoes',
  'seguranca',
  'custos',
] as const;

const EQUIPMENT_STATUS_ORDER: readonly EquipmentStatus[] = [
  'standard',
  'optional',
  'absent',
  'unknown',
  'not_applicable',
  'conflict',
] as const;

const EQUIPMENT_STATUS_LABELS: Record<EquipmentStatus, string> = {
  standard: 'De série',
  optional: 'Opcional',
  absent: 'Ausente',
  unknown: 'Desconhecido',
  not_applicable: 'Não aplicável',
  conflict: 'Conflitante',
};

const CYCLE_LABELS: Record<VehicleConsumptionRecord['cycle'], string> = {
  urban: 'Urbano',
  highway: 'Rodoviário',
  combined: 'Combinado',
};

const COVERAGE_META: Record<
  CoverageTier,
  { label: string; variant: 'verified' | 'ruby' | 'outline'; icon: typeof CheckCircle2 }
> = {
  curated_complete: { label: 'Ficha verificada', variant: 'verified', icon: CheckCircle2 },
  fipe_pbev: { label: 'FIPE + PBEV', variant: 'ruby', icon: Gauge },
  fipe_only: { label: 'FIPE', variant: 'outline', icon: Tag },
};

const SOURCE_TIER_LABELS: Record<SourceTier, string> = {
  primary: 'Fonte primária',
  intermediary: 'Fonte intermediária homologada',
  derived: 'Indicador derivado',
  user_assumption: 'Premissa informada pelo usuário',
};

function formatDatePtBr(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('pt-BR', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}

function formatNumberDisplay(val: string): string {
  return val.replace('.', ',');
}

function findFipeEvidence(list: readonly Evidence[]): Evidence | null {
  return (
    list.find(
      (ev) =>
        ev.sourceId.toLowerCase().includes('fipe') ||
        ev.sourceName.toLowerCase().includes('fipe'),
    ) ??
    list[0] ??
    null
  );
}

function findPbevEvidence(
  consumption: readonly VehicleConsumptionRecord[],
  summary: readonly Evidence[],
): Evidence | null {
  for (const rec of consumption) {
    if (rec.evidence[0]) return rec.evidence[0];
  }
  return (
    summary.find(
      (ev) =>
        ev.sourceId.toLowerCase().includes('pbev') ||
        ev.sourceName.toLowerCase().includes('inmetro'),
    ) ?? null
  );
}

function findVerifiedSpecByKeywords(
  specs: readonly VehicleSpecItem[],
  keywords: readonly string[],
): VehicleSpecItem | null {
  for (const spec of specs) {
    if (spec.status !== 'verified' || !spec.value) continue;
    const keyLower = spec.key.toLowerCase();
    const labelLower = spec.label.toLowerCase();
    if (keywords.some((kw) => keyLower.includes(kw) || labelLower.includes(kw))) {
      return spec;
    }
  }
  return null;
}

function DetailLoadingSkeleton() {
  return (
    <div role="status" aria-label="Carregando ficha técnica do veículo" className="space-y-7">
      <div className="rpm-detail-stage overflow-hidden rounded-[22px] border border-white/[0.1]">
        <div className="space-y-6 p-6 sm:p-8">
          <div className="flex items-center justify-between gap-4">
            <Skeleton className="h-4 w-52" />
            <Skeleton className="h-9 w-28 rounded-full" />
          </div>
          <div className="mx-auto max-w-md space-y-2.5 text-center">
            <Skeleton className="mx-auto h-3.5 w-36" />
            <Skeleton className="mx-auto h-10 w-72" />
            <Skeleton className="mx-auto h-4 w-56" />
          </div>
          <Skeleton className="mx-auto aspect-[16/10] w-full max-w-3xl rounded-[16px]" />
        </div>
        <div className="grid grid-cols-2 gap-4 border-t border-white/[0.08] bg-rpm-bg/60 p-5 sm:grid-cols-3 lg:grid-cols-5">
          <Skeleton className="h-14 w-full rounded-[10px]" />
          <Skeleton className="h-14 w-full rounded-[10px]" />
          <Skeleton className="h-14 w-full rounded-[10px]" />
          <Skeleton className="h-14 w-full rounded-[10px]" />
          <Skeleton className="h-14 w-full rounded-[10px]" />
        </div>
      </div>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <SkeletonCard />
        <SkeletonCard />
      </div>
      <span className="sr-only">Carregando dados oficiais e ficha técnica do veículo...</span>
    </div>
  );
}

export interface VehicleDetailWorkspaceProps {
  vehicleId: string;
}

export function VehicleDetailWorkspace({ vehicleId }: VehicleDetailWorkspaceProps) {
  const { favoriteVersionIds, togglingFavoriteId, toggleFavorite } = useAuth();
  const [selectedOverride, setSelectedOverride] = useState<{
    baseId: string;
    selectedId: string;
  } | null>(null);
  const [equipmentFilter, setEquipmentFilter] = useState<'all' | EquipmentStatus>('all');
  const [failedPhotoUrl, setFailedPhotoUrl] = useState<string | null>(null);

  // Strict opt-in 3D inspection state (zero 3D download until user explicitly clicks on eligible vehicle)
  const [active3dVehicleId, setActive3dVehicleId] = useState<string | null>(null);
  const [selectedPreset, setSelectedPreset] = useState<GarageCameraPreset>('Perspectiva');
  const [presetRevision, setPresetRevision] = useState(0);
  const [keyboardNudge, setKeyboardNudge] = useState<KeyboardAzimuthNudge | null>(null);
  const [webglMaxDpr, setWebglMaxDpr] = useState(2);
  const [studio3dNotice, setStudio3dNotice] = useState<string | null>(null);

  const activeVehicleId =
    selectedOverride && selectedOverride.baseId === vehicleId
      ? selectedOverride.selectedId
      : vehicleId;

  function handleSelectVariant(nextId: string) {
    if (!nextId || nextId === activeVehicleId) return;
    setSelectedOverride({ baseId: vehicleId, selectedId: nextId });
    setFailedPhotoUrl(null);
    setActive3dVehicleId(null);
    setStudio3dNotice(null);
    if (typeof window !== 'undefined' && window.history?.replaceState) {
      window.history.replaceState(null, '', `/explorar/${encodeURIComponent(nextId)}`);
    }
  }

  const selectPreset = useCallback((preset: GarageCameraPreset) => {
    setSelectedPreset(preset);
    setPresetRevision((rev) => rev + 1);
  }, []);

  const handle3dStageKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLDivElement>) => {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT')
      ) {
        return;
      }

      const matchedPreset = resolvePresetFromKey(event.key);
      if (matchedPreset) {
        event.preventDefault();
        selectPreset(matchedPreset);
        return;
      }

      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        setKeyboardNudge((prev) => ({
          deltaRad: CAMERA_LIMITS.keyboardAzimuthStepRad,
          seq: (prev?.seq ?? 0) + 1,
        }));
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        setKeyboardNudge((prev) => ({
          deltaRad: -CAMERA_LIMITS.keyboardAzimuthStepRad,
          seq: (prev?.seq ?? 0) + 1,
        }));
      }
    },
    [selectPreset],
  );

  const detailQuery = useQuery<VehicleDetailResponse, ApiClientError>({
    queryKey: ['vehicle-detail', activeVehicleId],
    placeholderData: keepPreviousData,
    queryFn: ({ signal }) =>
      fetchApiJson<VehicleDetailResponse>(
        `/api/v1/vehicles/${encodeURIComponent(activeVehicleId)}`,
        signal,
      ),
  });

  const detailData = detailQuery.data?.data;
  const meta = detailQuery.data?.meta;

  const siblingVariants = useMemo(
    () => detailData?.siblingVariants ?? [],
    [detailData?.siblingVariants],
  );
  const relatedTrims = useMemo(
    () => detailData?.relatedTrims ?? [],
    [detailData?.relatedTrims],
  );

  const currentSiblingVariant: CatalogVariantOption | null = useMemo(() => {
    if (siblingVariants.length === 0) return null;
    const resolvedId = detailData?.vehicle.id ?? activeVehicleId;
    return (
      siblingVariants.find((v) => v.id === resolvedId) ??
      siblingVariants[0] ??
      null
    );
  }, [siblingVariants, detailData?.vehicle.id, activeVehicleId]);

  const yearOptions = useMemo(() => {
    const seen = new Map<string, string>();
    for (const v of siblingVariants) {
      const key = formatVariantYearKey(v);
      if (!seen.has(key)) seen.set(key, formatVariantYearLabel(v));
    }
    return Array.from(seen.entries()).map(([key, label]) => ({ key, label }));
  }, [siblingVariants]);

  const transmissionOptions = useMemo(() => {
    const categories = new Map<'manual' | 'automatic', string>();
    for (const v of siblingVariants) {
      if (v.transmissionCategory && !categories.has(v.transmissionCategory)) {
        categories.set(
          v.transmissionCategory,
          v.transmissionCategory === 'manual' ? 'Manual' : (v.transmissionLabel ?? 'Automático'),
        );
      }
    }
    if (!categories.has('manual') || !categories.has('automatic')) return [];
    return [
      { category: 'manual' as const, label: 'Manual' },
      { category: 'automatic' as const, label: categories.get('automatic') ?? 'Automático' },
    ];
  }, [siblingVariants]);

  const powertrainOptions = useMemo(() => {
    const unique = Array.from(
      new Set(
        siblingVariants
          .map((v) => v.powertrainLabel)
          .filter((label): label is string => Boolean(label)),
      ),
    );
    return unique.length > 1 ? unique : [];
  }, [siblingVariants]);

  const hasVariantSelectors =
    yearOptions.length > 1 || transmissionOptions.length > 1 || powertrainOptions.length > 1;

  const specsByGroup = useMemo(() => {
    const groups = new Map<VehicleSpecItem['group'], VehicleSpecItem[]>();
    for (const group of SPEC_GROUP_ORDER) {
      groups.set(group, []);
    }
    for (const spec of detailData?.specs ?? []) {
      const bucket = groups.get(spec.group);
      if (bucket) {
        bucket.push(spec);
      }
    }
    return groups;
  }, [detailData?.specs]);

  const equipmentCounts = useMemo(() => {
    const counts: Record<EquipmentStatus, number> = {
      standard: 0,
      optional: 0,
      absent: 0,
      unknown: 0,
      not_applicable: 0,
      conflict: 0,
    };
    for (const item of detailData?.equipment ?? []) {
      counts[item.status] += 1;
    }
    return counts;
  }, [detailData?.equipment]);

  const equipmentByCategory = useMemo(() => {
    const filtered =
      equipmentFilter === 'all'
        ? (detailData?.equipment ?? [])
        : (detailData?.equipment ?? []).filter((item) => item.status === equipmentFilter);

    const grouped = new Map<string, VehicleEquipmentItem[]>();
    for (const item of filtered) {
      const current = grouped.get(item.category);
      if (current) {
        current.push(item);
      } else {
        grouped.set(item.category, [item]);
      }
    }
    return Array.from(grouped.entries());
  }, [detailData?.equipment, equipmentFilter]);

  if (detailQuery.isLoading) {
    return <DetailLoadingSkeleton />;
  }

  if (detailQuery.isError) {
    if (detailQuery.error.status === 404 || detailQuery.error.code === 'NOT_FOUND') {
      return (
        <div className="space-y-4">
          <Link
            href="/explorar"
            className="inline-flex min-h-[36px] items-center gap-1.5 text-xs text-rpm-secondary transition-colors duration-[150ms] hover:text-rpm-text"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Voltar para Explorar</span>
          </Link>
          <EmptyState
            eyebrow="Registro não encontrado"
            title="Versão indisponível no catálogo"
            description="Não localizamos um veículo com o identificador informado no catálogo ativo. Verifique o endereço ou retorne à pesquisa de versões."
            action={
              <ButtonLink href="/explorar" variant="primary" size="sm">
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Voltar ao Explorar</span>
              </ButtonLink>
            }
          />
        </div>
      );
    }

    return (
      <div className="space-y-4">
        <Link
          href="/explorar"
          className="inline-flex min-h-[36px] items-center gap-1.5 text-xs text-rpm-secondary transition-colors duration-[150ms] hover:text-rpm-text"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Voltar para Explorar</span>
        </Link>
        <ErrorState
          title="Não foi possível carregar a ficha técnica"
          message={detailQuery.error.message}
          requestId={detailQuery.error.requestId}
          onRetry={() => {
            void detailQuery.refetch();
          }}
        />
      </div>
    );
  }

  if (!detailData) {
    return null;
  }

  const { vehicle, specs, equipment, consumption, coverage, provenanceSummary } = detailData;
  const isFavorited = favoriteVersionIds.has(vehicle.id);
  const isTogglingFavorite = togglingFavoriteId === vehicle.id;
  const coverageMeta = COVERAGE_META[coverage.tier];
  const CoverageIcon = coverageMeta.icon;
  const formattedFipe = vehicle.latestFipePriceBrl
    ? formatBrlDisplay(vehicle.latestFipePriceBrl)
    : null;
  const fipeEvidence = findFipeEvidence(provenanceSummary);
  const pbevEvidence = findPbevEvidence(consumption, provenanceSummary);

  const fipeMetricLabel = vehicle.latestFipeReferenceMonth
    ? `FIPE vigente · ${vehicle.latestFipeReferenceMonth}`
    : 'FIPE vigente';

  const yearLabel = vehicle.isZeroKm
    ? vehicle.modelYear
      ? `0 km · ${vehicle.modelYear}`
      : '0 km'
    : vehicle.modelYear
      ? String(vehicle.modelYear)
      : 'Ano não informado';

  const showPhoto = Boolean(vehicle.photoUrl && failedPhotoUrl !== vehicle.photoUrl);

  // Real 3D eligibility check — strictly honest, never simulates 3D for ineligible vehicles
  const eligible3dAsset = resolveHomologated3dAsset({
    manufacturer: vehicle.manufacturer,
    model: vehicle.model,
    versionName: vehicle.versionName,
    modelYear: vehicle.modelYear,
    generationCode: vehicle.generationCode,
  });

  const is3dOpen = Boolean(eligible3dAsset && active3dVehicleId === vehicle.id);

  function handleInspect3d() {
    if (!eligible3dAsset) return;
    const capability = detectWebGLSupport();
    if (!capability.supported) {
      setStudio3dNotice(
        capability.reason ??
          'WebGL indisponível neste dispositivo. Exibindo apresentação fotográfica de estúdio.',
      );
      return;
    }
    setWebglMaxDpr(capability.maxDpr);
    setStudio3dNotice(null);
    setSelectedPreset('Perspectiva');
    setPresetRevision((rev) => rev + 1);
    setActive3dVehicleId(vehicle.id);
  }

  // Extract electric / energetic PBEV metrics without mixing units
  const electricRangeKm =
    consumption.find((record) => record.electricRangeKm)?.electricRangeKm ??
    specs.find(
      (spec) =>
        (spec.key === 'pbev_electric_range_km' || spec.key === 'electric_range_inmetro_km') &&
        spec.status === 'verified' &&
        spec.value,
    )?.value ??
    null;

  const energyMjKm =
    vehicle.pbevEnergyMjKm ??
    specs.find(
      (spec) => spec.key === 'pbev_energy_mj_km' && spec.status === 'verified' && spec.value,
    )?.value ??
    consumption.find((record) => record.unit === 'MJ/km')?.value ??
    null;

  const electricUrbanRecord = consumption.find(
    (record) =>
      (record.unit === 'km/le' || record.unit === 'kWh/100km') && record.cycle === 'urban',
  );
  const electricHighwayRecord = consumption.find(
    (record) =>
      (record.unit === 'km/le' || record.unit === 'kWh/100km') && record.cycle === 'highway',
  );
  const matchingPrimaryRecord =
    consumption.find(
      (record) =>
        record.cycle === 'urban' &&
        (!vehicle.pbevFuelLabel || record.fuel === vehicle.pbevFuelLabel),
    ) ?? consumption[0];

  const isElectricPrimary =
    matchingPrimaryRecord?.unit === 'km/le' ||
    matchingPrimaryRecord?.unit === 'kWh/100km' ||
    (vehicle.pbevFuelLabel ?? '').toLowerCase().includes('electric') ||
    (vehicle.pbevFuelLabel ?? '').toLowerCase().includes('elétric') ||
    (vehicle.pbevFuelLabel ?? '').toLowerCase().includes('eletric');

  const pbevHighlightValue =
    electricUrbanRecord &&
    electricHighwayRecord &&
    electricUrbanRecord.unit === electricHighwayRecord.unit
      ? `${formatNumberDisplay(electricUrbanRecord.value)} / ${formatNumberDisplay(electricHighwayRecord.value)}`
      : vehicle.pbevUrbanKmL && vehicle.pbevHighwayKmL
        ? `${formatNumberDisplay(vehicle.pbevUrbanKmL)} / ${formatNumberDisplay(vehicle.pbevHighwayKmL)}`
        : vehicle.pbevUrbanKmL
          ? formatNumberDisplay(vehicle.pbevUrbanKmL)
          : consumption[0]
            ? formatNumberDisplay(consumption[0].value)
            : energyMjKm
              ? formatNumberDisplay(energyMjKm)
              : null;

  const pbevHighlightUnit =
    electricUrbanRecord &&
    electricHighwayRecord &&
    electricUrbanRecord.unit === electricHighwayRecord.unit
      ? electricUrbanRecord.unit
      : vehicle.pbevUrbanKmL || vehicle.pbevHighwayKmL
        ? isElectricPrimary
          ? (matchingPrimaryRecord?.unit ?? 'km/le')
          : 'km/l'
        : consumption[0]?.unit ?? (energyMjKm ? 'MJ/km' : undefined);

  const pbevExtraNotes = [
    energyMjKm && pbevHighlightUnit !== 'MJ/km' ? `${formatNumberDisplay(energyMjKm)} MJ/km` : null,
    electricRangeKm ? `Autonomia ${formatNumberDisplay(electricRangeKm)} km` : null,
  ].filter(Boolean);

  const pbevHighlightSubtitleBase =
    vehicle.pbevUrbanKmL && vehicle.pbevHighwayKmL
      ? `Urbano / Rodoviário${vehicle.pbevFuelLabel ? ` (${vehicle.pbevFuelLabel})` : ''} · PBEV`
      : consumption[0]
        ? `${CYCLE_LABELS[consumption[0].cycle]} · ${consumption[0].fuel} · PBEV ${consumption[0].referenceYear}`
        : energyMjKm
          ? 'Consumo energético · Inmetro PBEV'
          : 'Sem medição PBEV vinculada';

  const pbevHighlightSubtitle =
    pbevExtraNotes.length > 0
      ? `${pbevHighlightSubtitleBase} · ${pbevExtraNotes.join(' · ')}`
      : pbevHighlightSubtitleBase;

  // Headline Automotive Specs (honest "Desconhecido" whenever unverified — never fabricated or 0)
  const powerSpec = findVerifiedSpecByKeywords(specs, ['power', 'potencia', 'potência']);
  const torqueSpec = findVerifiedSpecByKeywords(specs, ['torque']);
  const accelSpec = findVerifiedSpecByKeywords(specs, ['accel_0_100', '0_100', '0–100', '0-100']);

  const powerHeadlineText = powerSpec?.value
    ? `${formatNumberDisplay(powerSpec.value)}${powerSpec.unit ? ` ${powerSpec.unit}` : ''}`
    : null;
  const torqueHeadlineText = torqueSpec?.value
    ? `${formatNumberDisplay(torqueSpec.value)}${torqueSpec.unit ? ` ${torqueSpec.unit}` : ''}`
    : null;
  const perfOrTxLabel = accelSpec?.value ? '0–100 km/h' : 'Transmissão';
  const perfOrTxValue = accelSpec?.value
    ? `${formatNumberDisplay(accelSpec.value)}${accelSpec.unit ? ` ${accelSpec.unit}` : ''}`
    : vehicle.transmissionSummary || null;

  const eyebrowSubtitle = [
    vehicle.bodyType,
    vehicle.generationLabel ?? vehicle.generationCode,
    yearLabel,
  ]
    .filter(Boolean)
    .join(' · ');

  const specColumns = [
    {
      id: vehicle.id,
      label: `${vehicle.model} ${vehicle.versionName}`,
      subtitle: yearLabel,
    },
  ] as const;

  return (
    <div className="space-y-8">
      {/* Stale Banner */}
      {meta?.stale ? (
        <StaleState
          title="Referência sujeita a atualização"
          description="Os dados desta ficha refletem a última carga publicada com sucesso no catálogo."
          lastUpdatedLabel={
            meta.latestReferenceMonth ? `Ref. ${meta.latestReferenceMonth}` : undefined
          }
        />
      ) : null}

      {/* 1. Monumental Immersive Studio Stage (.rpm-detail-stage + .rpm-hero-rim) */}
      <section
        aria-label="Palco e telemetria principal do veículo"
        className="rpm-detail-stage relative overflow-hidden rounded-[22px] border border-white/[0.1]"
      >
        <div aria-hidden="true" className="rpm-hero-rim z-20" />

        {/* Stage Top Bar: Breadcrumb + Discrete Photo Credit / Coverage + Favorite */}
        <div className="relative z-20 flex flex-wrap items-center justify-between gap-3 px-5 pt-4 sm:px-7 sm:pt-5">
          <nav
            aria-label="Caminho de navegação"
            className="flex flex-wrap items-center gap-1.5 text-xs text-rpm-secondary"
          >
            <Link href="/explorar" className="transition-colors duration-[150ms] hover:text-rpm-text">
              Explorar
            </Link>
            <ChevronRight className="h-3.5 w-3.5 text-rpm-muted" aria-hidden="true" />
            <Link
              href={`/explorar?manufacturer=${encodeURIComponent(vehicle.manufacturerSlug)}`}
              className="transition-colors duration-[150ms] hover:text-rpm-text"
            >
              {vehicle.manufacturer}
            </Link>
            <ChevronRight className="h-3.5 w-3.5 text-rpm-muted" aria-hidden="true" />
            <span aria-current="page" className="font-medium text-rpm-text">
              {vehicle.model}
            </span>
          </nav>

          <div className="flex flex-wrap items-center gap-2">
            {eligible3dAsset && !is3dOpen ? (
              <button
                type="button"
                onClick={handleInspect3d}
                className="rpm-glass inline-flex min-h-[38px] sm:min-h-[36px] items-center gap-1.5 rounded-full border border-rpm-ruby-light/50 px-3.5 text-xs font-medium text-rpm-text transition-[border-color,background-color,transform] duration-[170ms] ease-[cubic-bezier(0.22,1,0.36,1)] hover:border-rpm-ruby-text/80 hover:bg-rpm-ruby/28 active:scale-[0.975] cursor-pointer"
              >
                <Box className="h-3.5 w-3.5 text-rpm-ruby-text shrink-0" aria-hidden="true" />
                <span>Inspecionar em 3D (Ruby Studio · CC BY 4.0)</span>
              </button>
            ) : null}

            <Badge variant={coverageMeta.variant}>
              <CoverageIcon className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span>{coverageMeta.label}</span>
            </Badge>

            <Button
              type="button"
              variant={isFavorited ? 'secondary' : 'outline'}
              size="sm"
              disabled={isTogglingFavorite}
              aria-pressed={isFavorited}
              aria-label={
                isFavorited
                  ? 'Favoritado — remover dos favoritos'
                  : 'Favoritar — salvar nos favoritos'
              }
              onClick={() => void toggleFavorite(vehicle.id)}
              className={cn(
                'rounded-full',
                isFavorited &&
                  'border-rpm-ruby-text/60 bg-rpm-ruby/25 text-rpm-ruby-soft hover:bg-rpm-ruby/35',
              )}
            >
              <Heart
                className={cn(
                  'h-4 w-4 transition-transform duration-[220ms] ease-[cubic-bezier(0.34,1.36,0.64,1)]',
                  isFavorited
                    ? 'fill-rpm-ruby-text text-rpm-ruby-text scale-[1.08]'
                    : 'text-rpm-secondary',
                )}
                aria-hidden="true"
              />
              <span>{isFavorited ? 'Favoritado' : 'Favoritar'}</span>
            </Button>
          </div>
        </div>

        {/* Center Stage: Monumental Manufacturer Watermark + Editorial Title + Large-Scale Vehicle */}
        <div className="relative px-5 pt-3 pb-4 sm:px-8 sm:pt-4 sm:pb-6">
          {/* Monumental Background Typography Layer (strictly decorative) */}
          <div
            aria-hidden="true"
            className="pointer-events-none select-none absolute inset-x-0 top-1 sm:top-0 z-0 flex justify-center overflow-hidden px-4"
          >
            <span className="truncate font-[family-name:var(--font-display)] font-semibold uppercase tracking-[-0.04em] text-[clamp(3.25rem,10vw,8.5rem)] leading-[0.88] text-white/[0.055]">
              {vehicle.manufacturer}
            </span>
          </div>

          {/* Foreground Title Stack */}
          <div className="relative z-10 mx-auto mb-4 sm:mb-5 max-w-3xl space-y-1.5 text-center">
            {eyebrowSubtitle ? (
              <p className="text-xs font-medium uppercase tracking-[0.22em] text-rpm-ruby-soft">
                {eyebrowSubtitle}
              </p>
            ) : null}
            <h1 className="rpm-reveal font-[family-name:var(--font-display)] text-3xl sm:text-[42px] font-medium tracking-[-0.035em] text-rpm-text leading-[1.04]">
              {vehicle.manufacturer} {vehicle.subModel ?? vehicle.model}
            </h1>
            <p className="rpm-reveal-1 text-sm leading-snug text-rpm-secondary">
              {vehicle.versionName}
            </p>
          </div>

          {/* Vehicle Presentation Stage: Pure Photography by Default OR On-Demand Eligible 3D */}
          <div className="relative z-10 mx-auto max-w-[650px] space-y-2.5">
            {is3dOpen && eligible3dAsset ? (
              <div
                tabIndex={0}
                onKeyDown={handle3dStageKeyDown}
                aria-label="Inspeção 3D Ruby Studio"
                className="relative h-[380px] sm:h-[460px] w-full overflow-hidden rounded-[16px] border border-white/[0.12] bg-rpm-bg shadow-[0_24px_56px_rgba(0,0,0,0.62)] focus-visible:outline-2 focus-visible:outline-rpm-ruby-text"
              >
                <RubyStudioErrorBoundary
                  resetKey={eligible3dAsset.assetId}
                  onError={(err) => {
                    setActive3dVehicleId(null);
                    setStudio3dNotice(
                      err.message ||
                        'O renderizador WebGL encontrou um erro neste dispositivo. Retornando à fotografia.',
                    );
                  }}
                  fallback={
                    <div className="flex h-full w-full items-center justify-center bg-rpm-bg p-6 text-center">
                      <div className="max-w-sm space-y-3 rounded-[14px] border border-rpm-warning/35 bg-rpm-surface p-5">
                        <AlertTriangle
                          className="mx-auto h-5 w-5 text-rpm-warning"
                          aria-hidden="true"
                        />
                        <p className="text-sm font-semibold text-rpm-text">
                          Fallback fotográfico ativado
                        </p>
                        <p className="text-xs text-rpm-secondary">
                          Não foi possível manter o contexto WebGL neste navegador.
                        </p>
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => setActive3dVehicleId(null)}
                        >
                          Voltar à fotografia
                        </Button>
                      </div>
                    </div>
                  }
                >
                  <LazyRubyStudioCanvas
                    asset={eligible3dAsset}
                    preset={selectedPreset}
                    presetRevision={presetRevision}
                    keyboardNudge={keyboardNudge}
                    maxDpr={webglMaxDpr}
                    onLoadError={(message) => {
                      setActive3dVehicleId(null);
                      setStudio3dNotice(message);
                    }}
                  />
                </RubyStudioErrorBoundary>

                {/* Top Honest Correspondence Stamp + Return to Photo */}
                <div className="pointer-events-none absolute inset-x-0 top-0 z-20 flex flex-wrap items-center justify-between gap-2 bg-gradient-to-b from-rpm-bg/85 via-rpm-bg/35 to-transparent p-3.5 sm:p-4">
                  <a
                    href={eligible3dAsset.sourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    title={eligible3dAsset.correspondenceNote}
                    className="pointer-events-auto inline-flex min-h-[34px] items-center gap-1.5 rounded-full border border-rpm-verified/35 bg-rpm-bg/85 px-3 text-[11px] font-medium text-rpm-verified-text backdrop-blur-md transition-colors hover:border-rpm-verified/65"
                  >
                    <Box className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>
                      Representativo de geração · {eligible3dAsset.author} · CC BY 4.0
                    </span>
                    <ExternalLink className="h-3 w-3 shrink-0 opacity-80" aria-hidden="true" />
                  </a>

                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setActive3dVehicleId(null)}
                    className="pointer-events-auto rounded-full"
                  >
                    <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Voltar à fotografia</span>
                  </Button>
                </div>

                {/* Bottom Liquid Glass Camera Preset Toolbar */}
                <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex justify-center bg-gradient-to-t from-rpm-bg/85 via-rpm-bg/30 to-transparent p-3.5 sm:p-4">
                  <div
                    role="group"
                    aria-label="Enquadramentos de câmera 3D"
                    className="rpm-glass pointer-events-auto inline-flex flex-wrap items-center justify-center gap-1 rounded-full border p-1.5"
                  >
                    {GARAGE_CAMERA_PRESETS.map((preset) => {
                      const active = selectedPreset === preset;
                      const cfg = CAMERA_PRESET_CONFIGS[preset];
                      return (
                        <button
                          key={preset}
                          type="button"
                          aria-pressed={active}
                          title={`${cfg.label} (${cfg.shortcut}) — ${cfg.description}`}
                          onClick={() => selectPreset(preset)}
                          className={cn(
                            'inline-flex min-h-[40px] sm:min-h-[36px] items-center gap-1.5 rounded-full px-3 text-xs font-medium transition-colors duration-[160ms] cursor-pointer',
                            active
                              ? 'bg-rpm-ruby text-rpm-text shadow-[inset_0_1px_0_rgba(255,255,255,0.16)]'
                              : 'text-rpm-secondary hover:bg-white/[0.08] hover:text-rpm-text',
                          )}
                        >
                          <span>{preset}</span>
                          <kbd className="hidden sm:inline font-mono text-[11px] opacity-70">
                            {cfg.shortcut}
                          </kbd>
                        </button>
                      );
                    })}

                    <span aria-hidden="true" className="mx-0.5 h-5 w-px bg-white/[0.12]" />

                    <button
                      type="button"
                      onClick={() => selectPreset('Perspectiva')}
                      aria-label="Redefinir câmera 3D (tecla R)"
                      title="Redefinir câmera (R)"
                      className="inline-flex h-10 w-10 sm:h-9 sm:w-9 items-center justify-center rounded-full text-rpm-secondary transition-colors hover:bg-white/[0.08] hover:text-rpm-text cursor-pointer"
                    >
                      <RotateCcw className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="rpm-reveal-scale space-y-2">
                <AutomotivePhotoFrame
                  src={vehicle.photoUrl}
                  alt={`${vehicle.manufacturer} ${vehicle.model} ${vehicle.versionName} (${yearLabel})`}
                  manufacturer={vehicle.manufacturer}
                  aspect="16/9"
                  showTurntable
                  onImageError={() => setFailedPhotoUrl(vehicle.photoUrl)}
                  bottomOverlaySlot={
                    !showPhoto ? (
                      <div className="flex justify-center">
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.12] bg-rpm-bg/85 px-3 py-1 text-[11px] font-medium text-rpm-label backdrop-blur-md">
                          <CameraOff className="h-3.5 w-3.5 text-rpm-muted" aria-hidden="true" />
                          <span>Foto licenciada indisponível</span>
                        </span>
                      </div>
                    ) : undefined
                  }
                />

                {showPhoto && vehicle.photoAttribution ? (
                  <p className="truncate px-1 text-center text-[11px] text-rpm-muted">
                    Foto: {vehicle.photoAttribution}
                  </p>
                ) : !showPhoto ? (
                  <p className="px-1 text-center text-[11px] text-rpm-muted">
                    Nenhuma ilustração genérica é exibida no lugar da fotografia homologada desta
                    versão.
                  </p>
                ) : null}

                {studio3dNotice ? (
                  <p
                    role="status"
                    className="rounded-[10px] border border-rpm-warning/35 bg-rpm-warning-surface px-3.5 py-2 text-xs text-rpm-warning-text"
                  >
                    {studio3dNotice}
                  </p>
                ) : null}
              </div>
            )}
          </div>
        </div>

        {/* Horizontal Telemetry Strip (80K Ferr Studio Base Telemetry Band) */}
        <div
          aria-label="Telemetria principal do veículo"
          className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-12 divide-y sm:divide-y-0 sm:divide-x divide-white/[0.08] border-t border-white/[0.08] bg-rpm-bg/60 backdrop-blur-md"
        >
          {/* Cell 1: Protagonist FIPE Quotation */}
          <div className="col-span-2 sm:col-span-3 lg:col-span-3 space-y-1.5 p-4 sm:p-5">
            <div className="flex items-center justify-between gap-2 text-[11px] font-medium uppercase tracking-[0.11em] text-rpm-muted">
              <span className="truncate">{fipeMetricLabel}</span>
              <ProvenancePopover
                evidence={fipeEvidence}
                status={vehicle.fipeStatus}
                fallbackNote="A Tabela FIPE expressa preços médios praticados no mercado brasileiro para fins estatísticos — nunca oferta comercial ou avaliação individual."
                triggerLabel={`Origem do indicador ${fipeMetricLabel}`}
              />
            </div>
            <div className="font-mono text-2xl font-semibold tracking-[-0.03em] text-rpm-text tabular-nums leading-none">
              {formattedFipe ?? '—'}
            </div>
            <p className="text-[11px] leading-snug text-rpm-muted">
              Referência média de mercado — não é preço de anúncio
            </p>
          </div>

          {/* Cell 2: Year / Configuration */}
          <div className="lg:col-span-2 space-y-1.5 p-4 sm:p-5">
            <div className="text-[11px] font-medium uppercase tracking-[0.11em] text-rpm-muted">
              Ano / Versão
            </div>
            <div className="font-mono text-lg font-semibold tracking-[-0.02em] text-rpm-text tabular-nums">
              {yearLabel}
            </div>
            <p className="truncate text-[11px] text-rpm-secondary">
              {vehicle.fuelType}
              {vehicle.fipeCode ? ` · FIPE ${vehicle.fipeCode}` : ''}
            </p>
          </div>

          {/* Cell 3: Power */}
          <div className="lg:col-span-2 space-y-1.5 p-4 sm:p-5">
            <div className="text-[11px] font-medium uppercase tracking-[0.11em] text-rpm-muted">
              Potência
            </div>
            <div className="font-mono text-lg font-semibold tracking-[-0.02em] text-rpm-text tabular-nums">
              {powerHeadlineText ?? (
                <span className="font-sans text-sm font-medium text-rpm-muted">Desconhecido</span>
              )}
            </div>
            <p className="truncate text-[11px] text-rpm-secondary">
              {powerSpec?.fuel
                ? `${powerSpec.fuel}${powerSpec.methodology ? ` · ${powerSpec.methodology}` : ''}`
                : vehicle.engineSummary ?? 'Sem registro primário'}
            </p>
          </div>

          {/* Cell 4: Torque */}
          <div className="lg:col-span-2 space-y-1.5 p-4 sm:p-5">
            <div className="text-[11px] font-medium uppercase tracking-[0.11em] text-rpm-muted">
              Torque
            </div>
            <div className="font-mono text-lg font-semibold tracking-[-0.02em] text-rpm-text tabular-nums">
              {torqueHeadlineText ?? (
                <span className="font-sans text-sm font-medium text-rpm-muted">Desconhecido</span>
              )}
            </div>
            <p className="truncate text-[11px] text-rpm-secondary">
              {torqueSpec?.fuel
                ? `${torqueSpec.fuel}${torqueSpec.methodology ? ` · ${torqueSpec.methodology}` : ''}`
                : 'Somente fonte verificada'}
            </p>
          </div>

          {/* Cell 5: Consumption PBEV */}
          <div className="col-span-2 sm:col-span-3 lg:col-span-3 space-y-1.5 p-4 sm:p-5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium uppercase tracking-[0.11em] text-rpm-muted">
                Consumo PBEV
              </span>
              <ProvenancePopover
                evidence={pbevEvidence}
                status={pbevHighlightValue ? 'verified' : 'unknown'}
                fallbackNote="Dados oficiais do Programa Brasileiro de Etiquetagem Veicular (Inmetro PBEV) preservando combustível, ciclo e ano da tabela."
                triggerLabel="Origem do indicador Consumo PBEV"
              />
            </div>
            <div className="flex flex-wrap items-baseline gap-1.5">
              {pbevHighlightValue ? (
                <>
                  <span className="font-mono text-lg font-semibold tracking-[-0.02em] text-rpm-text tabular-nums">
                    {pbevHighlightValue}
                  </span>
                  {pbevHighlightUnit ? (
                    <span className="text-xs font-medium text-rpm-secondary">
                      {pbevHighlightUnit}
                    </span>
                  ) : null}
                </>
              ) : (
                <span className="text-sm font-medium text-rpm-muted">Desconhecido</span>
              )}
            </div>
            <p className="text-[11px] leading-snug text-rpm-secondary">{pbevHighlightSubtitle}</p>
          </div>
        </div>

        {/* Direct Action Strip (Base of Stage) */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.08] bg-rpm-bg/75 px-5 py-4 sm:px-8">
          <div className="flex flex-wrap items-center gap-2.5">
            <ButtonLink
              href={`/comparar?v=${encodeURIComponent(vehicle.id)}`}
              variant="primary"
              size="md"
              className="rounded-full px-5"
            >
              <Scale className="h-4 w-4" aria-hidden="true" />
              <span>Comparar este veículo</span>
            </ButtonLink>
            <ButtonLink
              href={`/mercado?v=${encodeURIComponent(vehicle.id)}`}
              variant="secondary"
              size="md"
              className="rounded-full px-4"
            >
              <LineChart className="h-4 w-4 text-rpm-ruby-text" aria-hidden="true" />
              <span>Ver histórico FIPE</span>
            </ButtonLink>
            <ButtonLink
              href={`/simuladores?v=${encodeURIComponent(vehicle.id)}`}
              variant="ghost"
              size="md"
              className="rounded-full px-4"
            >
              <Calculator className="h-4 w-4 text-rpm-ruby-text" aria-hidden="true" />
              <span>Simular custos</span>
            </ButtonLink>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs text-rpm-secondary">
            <span className="text-[11px] uppercase tracking-[0.1em] text-rpm-muted">
              {perfOrTxLabel}:
            </span>
            <span className={cn('font-medium text-rpm-label', accelSpec?.value && 'font-mono')}>
              {perfOrTxValue ?? 'Desconhecido'}
            </span>
          </div>
        </div>
      </section>

      {/* 2. Ergonomic Variant Selector Strip (Year / Transmission / Powertrain + Related Trims) */}
      {(hasVariantSelectors && currentSiblingVariant) || relatedTrims.length > 0 ? (
        <section
          aria-label="Configurar combinação de ano, câmbio e motorização"
          className="space-y-4 rounded-[18px] border border-white/[0.08] bg-rpm-surface/85 px-5 py-4 sm:px-6 sm:py-5"
        >
          {hasVariantSelectors && currentSiblingVariant ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono text-[11px] font-medium uppercase tracking-[0.14em] text-rpm-ruby-text">
                  Configurar versão
                </span>
                {detailQuery.isFetching ? (
                  <span className="text-[11px] text-rpm-muted">Atualizando FIPE e ficha...</span>
                ) : (
                  <span className="font-mono text-[11px] text-rpm-muted tabular-nums">
                    {siblingVariants.length} combinações reais
                  </span>
                )}
              </div>

              {yearOptions.length > 1 ? (
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="w-24 text-xs text-rpm-secondary">Ano-modelo</span>
                  <div
                    role="group"
                    aria-label="Selecionar ano-modelo"
                    className="flex flex-wrap gap-1.5"
                  >
                    {yearOptions.map((opt) => {
                      const isActive = formatVariantYearKey(currentSiblingVariant) === opt.key;
                      return (
                        <button
                          key={opt.key}
                          type="button"
                          aria-pressed={isActive}
                          onClick={() => {
                            const next = selectMatchingVariant(
                              siblingVariants,
                              currentSiblingVariant,
                              { yearKey: opt.key },
                            );
                            handleSelectVariant(next.id);
                          }}
                          className={cn(
                            'min-h-[40px] sm:min-h-[36px] rounded-[9px] border px-3 font-mono text-xs tabular-nums transition-colors duration-[140ms] cursor-pointer',
                            isActive
                              ? 'border-rpm-ruby-light/65 bg-rpm-ruby/32 text-rpm-ruby-soft font-semibold'
                              : 'border-white/[0.1] bg-rpm-input text-rpm-secondary hover:border-white/[0.22] hover:text-rpm-text',
                          )}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : null}

              {transmissionOptions.length > 1 ? (
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="w-24 text-xs text-rpm-secondary">Câmbio</span>
                  <div
                    role="group"
                    aria-label="Selecionar câmbio"
                    className="flex flex-wrap gap-1.5"
                  >
                    {transmissionOptions.map((opt) => {
                      const isActive = currentSiblingVariant.transmissionCategory === opt.category;
                      return (
                        <button
                          key={opt.category}
                          type="button"
                          aria-pressed={isActive}
                          onClick={() => {
                            const next = selectMatchingVariant(
                              siblingVariants,
                              currentSiblingVariant,
                              { transmissionCategory: opt.category },
                            );
                            handleSelectVariant(next.id);
                          }}
                          className={cn(
                            'min-h-[40px] sm:min-h-[36px] rounded-[9px] border px-3 text-xs transition-colors duration-[140ms] cursor-pointer',
                            isActive
                              ? 'border-rpm-ruby-light/65 bg-rpm-ruby/32 text-rpm-ruby-soft font-medium'
                              : 'border-white/[0.1] bg-rpm-input text-rpm-secondary hover:border-white/[0.22] hover:text-rpm-text',
                          )}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : null}

              {powertrainOptions.length > 1 ? (
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="w-24 text-xs text-rpm-secondary">Motorização</span>
                  <div
                    role="group"
                    aria-label="Selecionar motorização"
                    className="flex flex-wrap gap-1.5"
                  >
                    {powertrainOptions.map((label) => {
                      const isActive = currentSiblingVariant.powertrainLabel === label;
                      return (
                        <button
                          key={label}
                          type="button"
                          aria-pressed={isActive}
                          onClick={() => {
                            const next = selectMatchingVariant(
                              siblingVariants,
                              currentSiblingVariant,
                              { powertrainLabel: label },
                            );
                            handleSelectVariant(next.id);
                          }}
                          className={cn(
                            'min-h-[40px] sm:min-h-[36px] rounded-[9px] border px-3 text-xs transition-colors duration-[140ms] cursor-pointer',
                            isActive
                              ? 'border-rpm-ruby-light/65 bg-rpm-ruby/32 text-rpm-ruby-soft font-medium'
                              : 'border-white/[0.1] bg-rpm-input text-rpm-secondary hover:border-white/[0.22] hover:text-rpm-text',
                          )}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}

          {relatedTrims.length > 0 ? (
            <div
              className={cn(
                'flex flex-wrap items-center gap-2 text-xs',
                hasVariantSelectors && 'border-t border-white/[0.07] pt-3.5',
              )}
            >
              <span className="inline-flex items-center gap-1.5 text-rpm-muted">
                <Layers className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Outras versões de {vehicle.model}:</span>
              </span>
              {relatedTrims.slice(0, 5).map((trim) => (
                <button
                  key={trim.id}
                  type="button"
                  onClick={() => handleSelectVariant(trim.id)}
                  className="min-h-[34px] rounded-full border border-white/[0.1] bg-white/[0.04] px-3 text-xs text-rpm-label transition-colors duration-[140ms] hover:border-rpm-ruby-text/50 hover:text-rpm-text cursor-pointer"
                >
                  {trim.label}
                  {trim.yearRangeLabel ? ` (${trim.yearRangeLabel})` : ''}
                </button>
              ))}
            </div>
          ) : null}
        </section>
      ) : null}

      {/* 3. Progressive Disclosure Editorial Tabs */}
      <Tabs defaultValue="visao-geral" className="w-full">
        <TabsList aria-label="Seções da ficha técnica">
          <TabsTrigger value="visao-geral">Visão geral</TabsTrigger>
          <TabsTrigger value="ficha-tecnica">
            Ficha técnica
            <span className="font-mono text-[11px] text-rpm-muted">({specs.length})</span>
          </TabsTrigger>
          <TabsTrigger value="equipamentos">
            Equipamentos
            <span className="font-mono text-[11px] text-rpm-muted">({equipment.length})</span>
          </TabsTrigger>
          <TabsTrigger value="consumo-pbev">
            Consumo PBEV
            <span className="font-mono text-[11px] text-rpm-muted">({consumption.length})</span>
          </TabsTrigger>
          <TabsTrigger value="procedencia">
            Procedência
            <span className="font-mono text-[11px] text-rpm-muted">
              ({provenanceSummary.length})
            </span>
          </TabsTrigger>
        </TabsList>

        {/* Tab 1: Overview — Calm .rpm-spec-row Identity & Coverage */}
        <TabsContent value="visao-geral" className="space-y-6">
          <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
            <Card variant="open" className="space-y-4 lg:col-span-7">
              <div>
                <SectionEyebrow>Identidade canônica</SectionEyebrow>
                <h2 className="mt-1 font-[family-name:var(--font-display)] text-lg font-medium tracking-[-0.02em] text-rpm-text">
                  Metadados estruturais da versão
                </h2>
              </div>

              <dl className="text-xs">
                {[
                  { label: 'Fabricante', value: vehicle.manufacturer },
                  { label: 'Modelo', value: vehicle.model },
                  { label: 'Versão', value: vehicle.versionName },
                  { label: 'Ano-modelo', value: yearLabel },
                  { label: 'Carroceria', value: vehicle.bodyType },
                  { label: 'Combustível', value: vehicle.fuelType },
                  { label: 'Mercado', value: vehicle.market },
                  { label: 'Geração', value: vehicle.generationCode },
                  { label: 'Motorização', value: vehicle.engineSummary },
                  { label: 'Transmissão', value: vehicle.transmissionSummary },
                  { label: 'Código FIPE', value: vehicle.fipeCode, mono: true },
                  { label: 'Chave canônica', value: vehicle.canonicalKey, mono: true },
                ].map((row) => (
                  <div key={row.label} className="rpm-spec-row py-3">
                    <dt className="text-rpm-secondary">{row.label}</dt>
                    <dd
                      className={cn(
                        'text-right font-medium text-rpm-text',
                        row.mono && 'font-mono text-xs tabular-nums',
                      )}
                    >
                      {row.value ? row.value : <StatusPill status="unknown" />}
                    </dd>
                  </div>
                ))}
              </dl>
            </Card>

            <div className="space-y-6 lg:col-span-5">
              <Card variant="open" className="space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <SectionEyebrow>Cobertura e integridade</SectionEyebrow>
                    <h2 className="mt-1 font-[family-name:var(--font-display)] text-lg font-medium tracking-[-0.02em] text-rpm-text">
                      Estado dos atributos rastreados
                    </h2>
                  </div>
                  <span className="font-mono text-2xl font-semibold tracking-[-0.03em] text-rpm-text tabular-nums">
                    {coverage.completenessPercent}%
                  </span>
                </div>

                <div className="h-2 w-full overflow-hidden rounded-full bg-rpm-elevated">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-rpm-ruby to-rpm-ruby-text"
                    style={{
                      width: `${Math.min(100, Math.max(0, coverage.completenessPercent))}%`,
                    }}
                  />
                </div>

                <p className="text-xs leading-relaxed text-rpm-secondary">
                  <strong className="font-mono text-rpm-text">{coverage.verifiedFields}</strong>{' '}
                  campos verificados e{' '}
                  <strong className="font-mono text-rpm-text">{coverage.unknownFields}</strong>{' '}
                  desconhecidos de{' '}
                  <strong className="font-mono text-rpm-text">
                    {coverage.totalTrackedFields}
                  </strong>{' '}
                  atributos previstos. Campos sem evidência homologada permanecem explicitamente
                  como <em>Desconhecido</em>.
                </p>
              </Card>

              <div className="space-y-2.5 border-t border-white/[0.08] pt-5">
                <div className="flex items-center gap-2 text-xs font-semibold text-rpm-text">
                  <ShieldCheck className="h-4 w-4 text-rpm-ruby-text shrink-0" aria-hidden="true" />
                  <span>Aviso de referência FIPE</span>
                </div>
                <p className="text-xs leading-relaxed text-rpm-secondary">
                  A cotação FIPE exibida representa referência estatística de preço médio no mercado
                  brasileiro. Não constitui oferta comercial, preço de anúncio nem laudo individual
                  do estado de conservação do veículo.
                </p>
              </div>
            </div>
          </div>
        </TabsContent>

        {/* Tab 2: Technical Specifications */}
        <TabsContent value="ficha-tecnica" className="space-y-6">
          {specs.length === 0 ? (
            <EmptyState
              eyebrow="Ficha técnica em enriquecimento"
              title="Nenhum atributo técnico verificado vinculado a esta versão"
              description="Esta versão possui cobertura apenas da camada FIPE/PBEV até o momento. Especificações mecânicas e dimensionais só são publicadas com evidência primária homologada."
            />
          ) : (
            SPEC_GROUP_ORDER.map((group) => {
              const groupSpecs = specsByGroup.get(group) ?? [];
              if (groupSpecs.length === 0) return null;

              const rows: SpecRow[] = groupSpecs.map((spec) => ({
                id: `${spec.group}-${spec.key}`,
                label: spec.label,
                methodologyNote:
                  [spec.fuel, spec.methodology].filter(Boolean).join(' · ') || undefined,
                evidence: spec.evidence[0] ?? null,
                cells: [
                  {
                    value: spec.value,
                    unit: spec.unit ?? undefined,
                    status: spec.status,
                  },
                ],
              }));

              return (
                <section
                  key={group}
                  className="space-y-3 border-t border-white/[0.08] pt-5 first:border-t-0 first:pt-0"
                >
                  <h2 className="font-[family-name:var(--font-display)] text-base font-medium tracking-[-0.02em] text-rpm-text">
                    {SPEC_GROUP_LABELS[group]}
                  </h2>
                  <SpecTable
                    columns={specColumns}
                    rows={rows}
                    caption={`Especificações técnicas: ${SPEC_GROUP_LABELS[group]}`}
                  />
                </section>
              );
            })
          )}
        </TabsContent>

        {/* Tab 3: Equipment with 6 Explicit Non-Color-Dependent States */}
        <TabsContent value="equipamentos" className="space-y-5">
          <div className="space-y-3.5 border-t border-white/[0.08] pt-4">
            <div>
              <SectionEyebrow>Taxonomia de 6 estados</SectionEyebrow>
              <p className="mt-1 text-xs text-rpm-secondary">
                <strong className="text-rpm-text">Desconhecido</strong> nunca equivale a{' '}
                <strong className="text-rpm-text">Ausente</strong>. Todos os estados combinam ícone
                e rótulo textual.
              </p>
            </div>

            <div
              className="flex flex-wrap items-center gap-2"
              role="group"
              aria-label="Filtrar equipamentos por estado"
            >
              <button
                type="button"
                aria-pressed={equipmentFilter === 'all'}
                onClick={() => setEquipmentFilter('all')}
                className={cn(
                  'min-h-[38px] sm:min-h-[34px] rounded-full border px-3.5 text-xs font-medium cursor-pointer transition-colors duration-[150ms]',
                  equipmentFilter === 'all'
                    ? 'border-rpm-ruby-light/55 bg-rpm-ruby/28 text-rpm-ruby-soft'
                    : 'border-white/[0.09] bg-rpm-input text-rpm-secondary hover:border-white/[0.2] hover:text-rpm-text',
                )}
              >
                Todos ({equipment.length})
              </button>
              {EQUIPMENT_STATUS_ORDER.map((status) => {
                const active = equipmentFilter === status;
                return (
                  <button
                    key={status}
                    type="button"
                    aria-pressed={active}
                    onClick={() =>
                      setEquipmentFilter((prev) => (prev === status ? 'all' : status))
                    }
                    className={cn(
                      'inline-flex min-h-[38px] sm:min-h-[34px] items-center gap-1.5 rounded-full border px-3.5 text-xs font-medium cursor-pointer transition-colors duration-[150ms]',
                      active
                        ? 'border-rpm-ruby-light/55 bg-rpm-ruby/28 text-rpm-ruby-soft'
                        : 'border-white/[0.09] bg-rpm-input text-rpm-secondary hover:border-white/[0.2] hover:text-rpm-text',
                    )}
                  >
                    <span>{EQUIPMENT_STATUS_LABELS[status]}</span>
                    <span className="font-mono text-[11px] text-rpm-muted tabular-nums">
                      {equipmentCounts[status]}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {equipment.length === 0 ? (
            <EmptyState
              eyebrow="Lista de equipamentos indisponível"
              title="Nenhum item de equipamento publicado para esta versão"
              description="Itens de série, opcionais e ausências são registrados somente quando documentados por ficha oficial da montadora ou protocolo homologado."
            />
          ) : equipmentByCategory.length === 0 ? (
            <EmptyState
              compact
              title="Nenhum equipamento neste filtro"
              description={`Não há itens marcados como "${EQUIPMENT_STATUS_LABELS[equipmentFilter as EquipmentStatus]}" nesta versão.`}
              action={
                <Button variant="secondary" size="sm" onClick={() => setEquipmentFilter('all')}>
                  Exibir todos os estados
                </Button>
              }
            />
          ) : (
            <div className="space-y-2">
              {equipmentByCategory.map(([category, items]) => (
                <Card key={category} variant="open" className="space-y-3">
                  <h2 className="font-[family-name:var(--font-display)] text-base font-medium text-rpm-text">
                    {category}
                  </h2>
                  <ul className="divide-y divide-white/[0.07]">
                    {items.map((item) => (
                      <li
                        key={item.code}
                        className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="min-w-0">
                          <div className="text-[13px] font-medium text-rpm-text">{item.name}</div>
                          {item.notes ? (
                            <p className="mt-0.5 text-xs text-rpm-muted">{item.notes}</p>
                          ) : null}
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          <StatusPill status={item.status} />
                          <ProvenancePopover
                            evidence={item.evidence[0] ?? null}
                            triggerLabel={`Fonte do equipamento ${item.name}`}
                          />
                        </div>
                      </li>
                    ))}
                  </ul>
                </Card>
              ))}
            </div>
          )}
        </TabsContent>

        {/* Tab 4: PBEV Fuel Consumption */}
        <TabsContent value="consumo-pbev" className="space-y-5">
          {energyMjKm || electricRangeKm ? (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {energyMjKm ? (
                <Card className="flex items-center justify-between gap-3 p-4">
                  <div className="flex items-center gap-3">
                    <span className="flex h-10 w-10 items-center justify-center rounded-[10px] border border-white/[0.09] bg-rpm-input text-rpm-ruby-text">
                      <Zap className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <div>
                      <div className="text-[11px] text-rpm-secondary">
                        Consumo energético (PBEV)
                      </div>
                      <div className="font-mono text-lg font-semibold text-rpm-text tabular-nums">
                        {formatNumberDisplay(energyMjKm)}{' '}
                        <span className="text-xs font-normal text-rpm-secondary">MJ/km</span>
                      </div>
                    </div>
                  </div>
                  <Badge variant="verified">Inmetro</Badge>
                </Card>
              ) : null}

              {electricRangeKm ? (
                <Card className="flex items-center justify-between gap-3 p-4">
                  <div className="flex items-center gap-3">
                    <span className="flex h-10 w-10 items-center justify-center rounded-[10px] border border-white/[0.09] bg-rpm-input text-rpm-ruby-text">
                      <BatteryCharging className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <div>
                      <div className="text-[11px] text-rpm-secondary">
                        Autonomia elétrica (PBEV)
                      </div>
                      <div className="font-mono text-lg font-semibold text-rpm-text tabular-nums">
                        {formatNumberDisplay(electricRangeKm)}{' '}
                        <span className="text-xs font-normal text-rpm-secondary">km</span>
                      </div>
                    </div>
                  </div>
                  <Badge variant="ruby">Elétrico</Badge>
                </Card>
              ) : null}
            </div>
          ) : null}

          {consumption.length === 0 && !energyMjKm && !electricRangeKm ? (
            <EmptyState
              eyebrow="Inmetro PBEV"
              title="Sem registros de consumo PBEV vinculados"
              description="Esta versão ainda não possui correspondência inequívoca na tabela Inmetro PBEV. Nenhuma estimativa de consumo é inventada."
              icon={<Fuel className="h-4 w-4 text-rpm-ruby-text" aria-hidden="true" />}
            />
          ) : consumption.length === 0 ? (
            <p className="text-xs text-rpm-secondary">
              Métricas energéticas oficiais exibidas acima; medições detalhadas por ciclo
              urbano/rodoviário não foram registradas para esta versão.
            </p>
          ) : (
            <>
              <div
                role="region"
                aria-label="Tabela oficial de consumo Inmetro PBEV"
                tabIndex={0}
                className="rpm-surface-solid overflow-x-auto rounded-[14px] bg-rpm-surface"
              >
                <table className="w-full min-w-[620px] border-collapse text-left text-xs">
                  <caption className="sr-only">
                    Medições oficiais de consumo energético e de combustível por ciclo e ano de
                    referência.
                  </caption>
                  <thead className="border-b border-white/[0.1] bg-rpm-raised">
                    <tr>
                      <th scope="col" className="px-4 py-3 font-medium text-rpm-secondary">
                        Combustível
                      </th>
                      <th scope="col" className="px-4 py-3 font-medium text-rpm-secondary">
                        Ciclo
                      </th>
                      <th
                        scope="col"
                        className="px-4 py-3 text-right font-medium text-rpm-secondary"
                      >
                        Consumo
                      </th>
                      <th scope="col" className="px-4 py-3 font-medium text-rpm-secondary">
                        Tabela / Metodologia
                      </th>
                      <th
                        scope="col"
                        className="px-4 py-3 text-center font-medium text-rpm-secondary"
                      >
                        Classificação PBE
                      </th>
                      <th
                        scope="col"
                        className="px-4 py-3 text-right font-medium text-rpm-secondary"
                      >
                        Autonomia EV
                      </th>
                      <th
                        scope="col"
                        className="px-4 py-3 text-right font-medium text-rpm-secondary"
                      >
                        Fonte
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {consumption.map((record, index) => (
                      <tr
                        key={`${record.fuel}-${record.cycle}-${record.referenceYear}-${index}`}
                        className="border-b border-white/[0.06] last:border-b-0 hover:bg-white/[0.02]"
                      >
                        <td className="px-4 py-3 font-medium text-rpm-text">{record.fuel}</td>
                        <td className="px-4 py-3 text-rpm-label">{CYCLE_LABELS[record.cycle]}</td>
                        <td className="whitespace-nowrap px-4 py-3 text-right font-mono font-semibold text-rpm-text tabular-nums">
                          {formatNumberDisplay(record.value)}{' '}
                          <span className="font-normal text-rpm-secondary">{record.unit}</span>
                        </td>
                        <td className="px-4 py-3 text-rpm-secondary">
                          <span className="font-mono text-rpm-text">{record.referenceYear}</span>
                          {' · '}
                          <span>{record.methodology}</span>
                        </td>
                        <td className="px-4 py-3 text-center">
                          {record.pbeGradeCategory || record.pbeGradeGeneral ? (
                            <span className="inline-flex items-center gap-1.5 font-mono text-[11px]">
                              {record.pbeGradeCategory ? (
                                <Badge variant="verified">Cat. {record.pbeGradeCategory}</Badge>
                              ) : null}
                              {record.pbeGradeGeneral ? (
                                <Badge variant="outline">Geral {record.pbeGradeGeneral}</Badge>
                              ) : null}
                            </span>
                          ) : (
                            <span className="text-rpm-muted">—</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-rpm-label tabular-nums">
                          {record.electricRangeKm
                            ? `${formatNumberDisplay(record.electricRangeKm)} km`
                            : '—'}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <ProvenancePopover
                            evidence={record.evidence[0] ?? null}
                            triggerLabel={`Fonte de consumo ${record.fuel} ${CYCLE_LABELS[record.cycle]}`}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <p className="text-[11px] leading-relaxed text-rpm-muted">
                Nota metodológica: medições de consumo só devem ser comparadas diretamente quando
                compartilham o mesmo combustível, ciclo, unidade e ano da tabela Inmetro PBEV.
              </p>
            </>
          )}
        </TabsContent>

        {/* Tab 5: Provenance & Audit Trail */}
        <TabsContent value="procedencia" className="space-y-5">
          {provenanceSummary.length === 0 ? (
            <EmptyState
              eyebrow="Trilha de auditoria"
              title="Nenhuma evidência anexada a esta versão"
              description="Fontes, licenças e timestamps de coleta aparecem aqui assim que os registros oficiais são vinculados à versão."
              icon={<FileCheck2 className="h-4 w-4 text-rpm-ruby-text" aria-hidden="true" />}
            />
          ) : (
            <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
              {provenanceSummary.map((evidence, idx) => (
                <Card key={`${evidence.sourceId}-${idx}`} variant="open" className="space-y-3.5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <FileCheck2
                        className="h-4 w-4 shrink-0 text-rpm-ruby-text"
                        aria-hidden="true"
                      />
                      <h3 className="truncate font-[family-name:var(--font-display)] text-sm font-semibold text-rpm-text">
                        {evidence.sourceName}
                      </h3>
                    </div>
                    <Badge variant="outline">{SOURCE_TIER_LABELS[evidence.sourceTier]}</Badge>
                  </div>

                  <dl className="text-xs">
                    <div className="rpm-spec-row">
                      <dt className="text-rpm-secondary">Licença</dt>
                      <dd className="font-mono text-xs text-rpm-text">{evidence.licenseId}</dd>
                    </div>
                    {evidence.referencePeriod ? (
                      <div className="rpm-spec-row">
                        <dt className="text-rpm-secondary">Período de referência</dt>
                        <dd className="font-mono text-xs text-rpm-text">
                          {evidence.referencePeriod}
                        </dd>
                      </div>
                    ) : null}
                    {evidence.methodology ? (
                      <div className="rpm-spec-row">
                        <dt className="text-rpm-secondary">Metodologia</dt>
                        <dd className="text-right text-rpm-label">{evidence.methodology}</dd>
                      </div>
                    ) : null}
                    <div className="rpm-spec-row">
                      <dt className="text-rpm-secondary">Coletado em</dt>
                      <dd className="font-mono text-xs text-rpm-secondary">
                        {formatDatePtBr(evidence.retrievedAt)}
                      </dd>
                    </div>
                  </dl>

                  {evidence.documentLocator ? (
                    <div className="break-all rounded-[9px] border border-white/[0.07] bg-rpm-inset px-3 py-2 font-mono text-[11px] text-rpm-secondary">
                      {evidence.documentLocator}
                    </div>
                  ) : null}

                  <div className="pt-1">
                    <a
                      href={evidence.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-[36px] items-center gap-1.5 text-xs font-medium text-rpm-ruby-text transition-colors duration-[150ms] hover:text-rpm-ruby-soft hover:underline"
                    >
                      <span>Consultar documento de origem</span>
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    </a>
                  </div>
                </Card>
              ))}
            </div>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}
