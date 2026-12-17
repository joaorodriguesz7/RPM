'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  ArrowLeft,
  BatteryCharging,
  Calculator,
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
import { fetchApiJson, type ApiClientError } from '@/components/providers/query-provider';
import { useAuth } from '@/components/providers/auth-provider';
import { Badge, Card, SectionEyebrow } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Skeleton, SkeletonCard } from '@/components/ui/skeleton';
import { EmptyState, ErrorState, StaleState, StatusPill } from '@/components/ui/states';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { cn } from '@/components/ui/cn';
import { MetricCard } from './metric-card';
import { ProvenancePopover } from './provenance-popover';
import { SpecTable, type SpecRow } from './spec-table';
import {
  formatVariantYearKey,
  formatVariantYearLabel,
  selectMatchingVariant,
} from './vehicle-card';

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

function DetailLoadingSkeleton() {
  return (
    <div role="status" aria-label="Carregando ficha técnica do veículo" className="space-y-6">
      <Skeleton className="h-4 w-56" />
      <div className="rounded-[16px] border border-white/[0.08] bg-[#111316] p-5 grid grid-cols-1 gap-5 lg:grid-cols-12">
        <Skeleton className="aspect-[16/10] w-full rounded-[12px] lg:col-span-5" />
        <div className="space-y-3 lg:col-span-7">
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-8 w-72" />
          <Skeleton className="h-4 w-64" />
          <div className="flex gap-2 pt-3">
            <Skeleton className="h-10 w-40 rounded-[10px]" />
            <Skeleton className="h-10 w-44 rounded-[10px]" />
          </div>
        </div>
      </div>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <SkeletonCard />
        <SkeletonCard />
        <SkeletonCard />
      </div>
      <Skeleton className="h-11 w-full rounded-[12px]" />
      <Skeleton className="h-64 w-full rounded-[14px]" />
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

  const activeVehicleId =
    selectedOverride && selectedOverride.baseId === vehicleId
      ? selectedOverride.selectedId
      : vehicleId;

  function handleSelectVariant(nextId: string) {
    if (!nextId || nextId === activeVehicleId) return;
    setSelectedOverride({ baseId: vehicleId, selectedId: nextId });
    setFailedPhotoUrl(null);
    if (typeof window !== 'undefined' && window.history?.replaceState) {
      window.history.replaceState(null, '', `/explorar/${encodeURIComponent(nextId)}`);
    }
  }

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
          <Link href="/explorar" className="inline-flex items-center gap-1.5 text-xs text-[#A5A9B1] hover:text-[#F2F1F0]">
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Voltar para Explorar</span>
          </Link>
          <EmptyState
            eyebrow="Registro não encontrado"
            title="Versão indisponível no catálogo"
            description="Não localizamos um veículo com o identificador informado no catálogo ativo. Verifique o endereço ou retorne à pesquisa de versões."
            action={
              <Link href="/explorar">
                <Button variant="primary" size="sm">
                  <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                  Voltar ao Explorar
                </Button>
              </Link>
            }
          />
        </div>
      );
    }

    return (
      <div className="space-y-4">
        <Link href="/explorar" className="inline-flex items-center gap-1.5 text-xs text-[#A5A9B1] hover:text-[#F2F1F0]">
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

  const yearLabel = vehicle.isZeroKm
    ? vehicle.modelYear
      ? `0 km · ${vehicle.modelYear}`
      : '0 km'
    : vehicle.modelYear
      ? String(vehicle.modelYear)
      : 'Ano não informado';

  const showPhoto = Boolean(vehicle.photoUrl && failedPhotoUrl !== vehicle.photoUrl);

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

  // Highlight PBEV summary (preserving exact unit: km/l, km/le, kWh/100km, or MJ/km)
  const pbevHighlightValue =
    electricUrbanRecord && electricHighwayRecord && electricUrbanRecord.unit === electricHighwayRecord.unit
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
    electricUrbanRecord && electricHighwayRecord && electricUrbanRecord.unit === electricHighwayRecord.unit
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
      ? `Urbano / Rodoviário${vehicle.pbevFuelLabel ? ` (${vehicle.pbevFuelLabel})` : ''} · Inmetro PBEV`
      : consumption[0]
        ? `${CYCLE_LABELS[consumption[0].cycle]} · ${consumption[0].fuel} · PBEV ${consumption[0].referenceYear}`
        : energyMjKm
          ? 'Consumo energético oficial · Inmetro PBEV'
          : 'Nenhum registro PBEV vinculado a esta versão';

  const pbevHighlightSubtitle =
    pbevExtraNotes.length > 0
      ? `${pbevHighlightSubtitleBase} · ${pbevExtraNotes.join(' · ')}`
      : pbevHighlightSubtitleBase;

  const specColumns = [
    {
      id: vehicle.id,
      label: `${vehicle.model} ${vehicle.versionName}`,
      subtitle: yearLabel,
    },
  ] as const;

  return (
    <div className="space-y-6">
      {/* Contextual Breadcrumb */}
      <nav
        aria-label="Caminho de navegação"
        className="flex flex-wrap items-center gap-1.5 text-xs text-[#A5A9B1]"
      >
        <Link href="/explorar" className="hover:text-[#F2F1F0] transition-colors duration-[150ms]">
          Explorar
        </Link>
        <ChevronRight className="h-3.5 w-3.5 text-[#6E737D]" aria-hidden="true" />
        <Link
          href={`/explorar?manufacturer=${encodeURIComponent(vehicle.manufacturerSlug)}`}
          className="hover:text-[#F2F1F0] transition-colors duration-[150ms]"
        >
          {vehicle.manufacturer}
        </Link>
        <ChevronRight className="h-3.5 w-3.5 text-[#6E737D]" aria-hidden="true" />
        <span aria-current="page" className="text-[#F2F1F0] font-medium">
          {vehicle.model}
        </span>
      </nav>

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

      {/* Editorial Hero Card */}
      <Card className="p-4 sm:p-6">
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-center">
          {/* Authorized Photo or Honest Unavailable Surface */}
          <div className="lg:col-span-5 space-y-2">
            <div className="relative flex aspect-[16/10] w-full items-center justify-center overflow-hidden rounded-[14px] border border-white/[0.09] bg-[radial-gradient(ellipse_at_28%_18%,rgba(140,16,37,0.18),transparent_62%),linear-gradient(145deg,#141820,#0B0D11)]">
              {showPhoto && vehicle.photoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={vehicle.photoUrl}
                  alt={`${vehicle.manufacturer} ${vehicle.model} ${vehicle.versionName} (${yearLabel})`}
                  loading="lazy"
                  referrerPolicy="no-referrer"
                  onError={() => setFailedPhotoUrl(vehicle.photoUrl)}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex flex-col items-center justify-center gap-2.5 px-6 text-center">
                  <span
                    aria-hidden="true"
                    className="font-[family-name:var(--font-display)] text-sm font-semibold uppercase tracking-[0.22em] text-[#DC7387]/80"
                  >
                    {vehicle.manufacturer}
                  </span>
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.1] bg-[#090A0C]/70 px-3 py-1 text-[11px] font-medium text-[#C2C6CE]">
                    <CameraOff className="h-3.5 w-3.5 text-[#7F848F]" aria-hidden="true" />
                    Foto licenciada indisponível
                  </span>
                  <p className="text-[11px] text-[#8E939E] max-w-xs leading-relaxed">
                    Nenhuma ilustração genérica é exibida no lugar da fotografia real homologada desta versão.
                  </p>
                </div>
              )}
            </div>
            {showPhoto && vehicle.photoAttribution ? (
              <p className="text-[11px] text-[#969AA3]">Foto: {vehicle.photoAttribution}</p>
            ) : null}
          </div>

          {/* Canonical Identity & Direct Actions */}
          <div className="lg:col-span-7 space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="neutral">{vehicle.manufacturer}</Badge>
              {vehicle.bodyType ? <Badge variant="outline">{vehicle.bodyType}</Badge> : null}
              <Badge variant={vehicle.isZeroKm ? 'ruby' : 'outline'} className="font-mono">
                {yearLabel}
              </Badge>
              <Badge variant="outline">{vehicle.fuelType}</Badge>
              <Badge variant={coverageMeta.variant}>
                <CoverageIcon className="h-3 w-3 shrink-0" aria-hidden="true" />
                <span>{coverageMeta.label}</span>
              </Badge>
            </div>

            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="font-[family-name:var(--font-display)] text-2xl sm:text-[32px] font-semibold tracking-[-0.03em] text-[#F2F1F0] leading-[1.14]">
                  {vehicle.manufacturer} {vehicle.subModel ?? vehicle.model}
                </h1>
                {vehicle.generationLabel ? (
                  <Badge variant="outline" className="text-[11px]">
                    {vehicle.generationLabel}
                  </Badge>
                ) : null}
              </div>
              <p className="text-sm sm:text-[15px] text-[#C8CCD4] leading-snug">
                {vehicle.versionName}
              </p>
            </div>

            {/* Dynamic Variant Configuration Bar (Year / Transmission / Powertrain) */}
            {hasVariantSelectors && currentSiblingVariant ? (
              <div
                aria-label="Configurar combinação de ano, câmbio e motorização"
                className="rounded-[12px] border border-white/[0.09] bg-[#0D0F13] p-3.5 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[#DC7387]">
                    Configurar versão
                  </span>
                  {detailQuery.isFetching ? (
                    <span className="text-[10.5px] text-[#969AA3]">Atualizando FIPE e ficha...</span>
                  ) : (
                    <span className="font-mono text-[10px] text-[#969AA3]">
                      {siblingVariants.length} combinações reais
                    </span>
                  )}
                </div>

                {yearOptions.length > 1 ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="w-20 text-[11px] text-[#A5A9B1]">Ano-modelo</span>
                    <div role="group" aria-label="Selecionar ano-modelo" className="flex flex-wrap gap-1.5">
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
                              'rounded-[7px] border px-2.5 py-1 font-mono text-xs tabular-nums transition-colors duration-[140ms] cursor-pointer',
                              isActive
                                ? 'border-[#D45368]/65 bg-[#8C1025]/32 text-[#F5D3DA] font-semibold'
                                : 'border-white/[0.09] bg-[#16191F] text-[#A5A9B1] hover:border-white/[0.2] hover:text-[#F2F1F0]',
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
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="w-20 text-[11px] text-[#A5A9B1]">Câmbio</span>
                    <div role="group" aria-label="Selecionar câmbio" className="flex flex-wrap gap-1.5">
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
                              'rounded-[7px] border px-2.5 py-1 text-xs transition-colors duration-[140ms] cursor-pointer',
                              isActive
                                ? 'border-[#D45368]/65 bg-[#8C1025]/32 text-[#F5D3DA] font-medium'
                                : 'border-white/[0.09] bg-[#16191F] text-[#A5A9B1] hover:border-white/[0.2] hover:text-[#F2F1F0]',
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
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="w-20 text-[11px] text-[#A5A9B1]">Motorização</span>
                    <div role="group" aria-label="Selecionar motorização" className="flex flex-wrap gap-1.5">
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
                              'rounded-[7px] border px-2.5 py-1 text-xs transition-colors duration-[140ms] cursor-pointer',
                              isActive
                                ? 'border-[#D45368]/65 bg-[#8C1025]/32 text-[#F5D3DA] font-medium'
                                : 'border-white/[0.09] bg-[#16191F] text-[#A5A9B1] hover:border-white/[0.2] hover:text-[#F2F1F0]',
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
              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                <span className="inline-flex items-center gap-1 text-[#8E939E] mr-1">
                  <Layers className="h-3 w-3" aria-hidden="true" />
                  Outras versões de {vehicle.model}:
                </span>
                {relatedTrims.slice(0, 5).map((trim) => (
                  <button
                    key={trim.id}
                    type="button"
                    onClick={() => handleSelectVariant(trim.id)}
                    className="rounded-full border border-white/[0.08] bg-white/[0.03] px-2.5 py-0.5 text-[#C8CCD4] transition-colors duration-[140ms] hover:border-[#DC7387]/45 hover:text-[#F2F1F0] cursor-pointer"
                  >
                    {trim.label}
                    {trim.yearRangeLabel ? ` (${trim.yearRangeLabel})` : ''}
                  </button>
                ))}
              </div>
            ) : null}

            {(vehicle.engineSummary || vehicle.transmissionSummary || vehicle.fipeCode || vehicle.generationCode) ? (
              <dl className="grid grid-cols-1 gap-2 sm:grid-cols-2 rounded-[12px] border border-white/[0.07] bg-[#0D0F13] p-3 text-xs">
                {vehicle.engineSummary ? (
                  <div>
                    <dt className="text-[10px] uppercase tracking-[0.08em] text-[#8E939E]">Motor</dt>
                    <dd className="mt-0.5 font-medium text-[#F2F1F0]">{vehicle.engineSummary}</dd>
                  </div>
                ) : null}
                {vehicle.transmissionSummary ? (
                  <div>
                    <dt className="text-[10px] uppercase tracking-[0.08em] text-[#8E939E]">
                      Transmissão
                    </dt>
                    <dd className="mt-0.5 font-medium text-[#F2F1F0]">
                      {vehicle.transmissionSummary}
                    </dd>
                  </div>
                ) : null}
                {vehicle.fipeCode ? (
                  <div>
                    <dt className="text-[10px] uppercase tracking-[0.08em] text-[#8E939E]">
                      Código FIPE
                    </dt>
                    <dd className="mt-0.5 font-mono text-[#F2F1F0] tabular-nums">
                      {vehicle.fipeCode}
                    </dd>
                  </div>
                ) : null}
                {vehicle.generationCode ? (
                  <div>
                    <dt className="text-[10px] uppercase tracking-[0.08em] text-[#8E939E]">
                      Geração
                    </dt>
                    <dd className="mt-0.5 font-mono text-[#F2F1F0]">{vehicle.generationCode}</dd>
                  </div>
                ) : null}
              </dl>
            ) : null}

            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <Link href={`/mercado?v=${encodeURIComponent(vehicle.id)}`}>
                <Button variant="primary" size="md" tabIndex={-1}>
                  <LineChart className="h-4 w-4" aria-hidden="true" />
                  <span>Ver histórico FIPE</span>
                </Button>
              </Link>
              <Link href={`/comparar?v=${encodeURIComponent(vehicle.id)}`}>
                <Button variant="secondary" size="md" tabIndex={-1}>
                  <Scale className="h-4 w-4" aria-hidden="true" />
                  <span>Comparar este veículo</span>
                </Button>
              </Link>
              <Link href={`/simuladores?v=${encodeURIComponent(vehicle.id)}`}>
                <Button variant="ghost" size="md" tabIndex={-1}>
                  <Calculator className="h-4 w-4 text-[#DC7387]" aria-hidden="true" />
                  <span>Simular custos</span>
                </Button>
              </Link>
              <Button
                type="button"
                variant={isFavorited ? 'secondary' : 'outline'}
                size="md"
                disabled={isTogglingFavorite}
                aria-pressed={isFavorited}
                aria-label={isFavorited ? 'Remover dos favoritos' : 'Salvar nos favoritos'}
                onClick={() => void toggleFavorite(vehicle.id)}
                className={cn(
                  isFavorited && 'border-[#DC7387]/55 bg-[#8C1025]/22 text-[#F5D3DA] hover:bg-[#8C1025]/32',
                )}
              >
                <Heart
                  className={cn(
                    'h-4 w-4 transition-transform duration-[220ms] ease-[cubic-bezier(0.34,1.36,0.64,1)]',
                    isFavorited ? 'fill-[#DC7387] text-[#DC7387] scale-[1.06]' : 'text-[#A5A9B1]',
                  )}
                  aria-hidden="true"
                />
                <span>{isFavorited ? 'Favoritado' : 'Favoritar'}</span>
              </Button>
            </div>
          </div>
        </div>
      </Card>

      {/* 3 Core Telemetry MetricCards */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <MetricCard
          label={
            vehicle.latestFipeReferenceMonth
              ? `FIPE vigente · ${vehicle.latestFipeReferenceMonth}`
              : 'FIPE vigente'
          }
          value={formattedFipe}
          subtitle="Referência média de mercado — não é preço de anúncio"
          status={vehicle.fipeStatus}
          evidence={fipeEvidence}
          showProvenance
          provenanceNote="A Tabela FIPE expressa preços médios praticados no mercado brasileiro para fins estatísticos — nunca oferta comercial ou avaliação individual."
        />

        <MetricCard
          label="Cobertura da ficha técnica"
          value={`${coverage.completenessPercent}%`}
          subtitle={`${coverage.verifiedFields} verificados · ${coverage.unknownFields} desconhecidos de ${coverage.totalTrackedFields} atributos`}
          status={coverage.tier === 'curated_complete' ? 'verified' : 'unknown'}
        />

        <MetricCard
          label="Consumo PBEV destaque"
          value={pbevHighlightValue}
          unit={pbevHighlightUnit}
          subtitle={pbevHighlightSubtitle}
          status={pbevHighlightValue ? 'verified' : 'unknown'}
          evidence={pbevEvidence}
          showProvenance
          provenanceNote="Dados oficiais do Programa Brasileiro de Etiquetagem Veicular (Inmetro PBEV) preservando combustível, ciclo e ano da tabela."
        />
      </div>

      {/* 5 Authoritative Detail Tabs */}
      <Tabs defaultValue="visao-geral" className="w-full">
        <TabsList aria-label="Seções da ficha técnica">
          <TabsTrigger value="visao-geral">Visão geral</TabsTrigger>
          <TabsTrigger value="ficha-tecnica">
            Ficha técnica
            <span className="font-mono text-[10px] text-[#969AA3]">({specs.length})</span>
          </TabsTrigger>
          <TabsTrigger value="equipamentos">
            Equipamentos
            <span className="font-mono text-[10px] text-[#969AA3]">({equipment.length})</span>
          </TabsTrigger>
          <TabsTrigger value="consumo-pbev">
            Consumo PBEV
            <span className="font-mono text-[10px] text-[#969AA3]">({consumption.length})</span>
          </TabsTrigger>
          <TabsTrigger value="procedencia">
            Procedência
            <span className="font-mono text-[10px] text-[#969AA3]">
              ({provenanceSummary.length})
            </span>
          </TabsTrigger>
        </TabsList>

        {/* Tab 1: Overview */}
        <TabsContent value="visao-geral" className="space-y-4">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            <Card className="lg:col-span-7 space-y-4">
              <div>
                <SectionEyebrow>Identidade canônica</SectionEyebrow>
                <h2 className="mt-1 font-[family-name:var(--font-display)] text-base font-semibold text-[#F2F1F0]">
                  Metadados estruturais da versão
                </h2>
              </div>

              <dl className="divide-y divide-white/[0.07] text-xs">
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
                  <div
                    key={row.label}
                    className="flex flex-wrap items-center justify-between gap-2 py-2.5"
                  >
                    <dt className="text-[#A5A9B1]">{row.label}</dt>
                    <dd
                      className={cn(
                        'text-right font-medium text-[#F2F1F0]',
                        row.mono && 'font-mono text-[11px]',
                      )}
                    >
                      {row.value ? (
                        row.value
                      ) : (
                        <StatusPill status="unknown" />
                      )}
                    </dd>
                  </div>
                ))}
              </dl>
            </Card>

            <div className="lg:col-span-5 space-y-4">
              <Card className="space-y-3">
                <SectionEyebrow>Cobertura e integridade</SectionEyebrow>
                <h2 className="font-[family-name:var(--font-display)] text-base font-semibold text-[#F2F1F0]">
                  Estado dos atributos rastreados
                </h2>
                <div className="h-2 w-full overflow-hidden rounded-full bg-[#1C1F24]">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#8C1025] to-[#DC7387]"
                    style={{ width: `${Math.min(100, Math.max(0, coverage.completenessPercent))}%` }}
                  />
                </div>
                <p className="text-xs text-[#A5A9B1] leading-relaxed">
                  <strong className="font-mono text-[#F2F1F0]">{coverage.verifiedFields}</strong>{' '}
                  campos verificados e{' '}
                  <strong className="font-mono text-[#F2F1F0]">{coverage.unknownFields}</strong>{' '}
                  desconhecidos de{' '}
                  <strong className="font-mono text-[#F2F1F0]">
                    {coverage.totalTrackedFields}
                  </strong>{' '}
                  atributos previstos. Campos sem evidência homologada permanecem explicitamente como{' '}
                  <em>Desconhecido</em>.
                </p>
              </Card>

              <Card className="space-y-2.5 border-white/[0.08] bg-[#0D0F13]">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#F2F1F0]">
                  <ShieldCheck className="h-4 w-4 text-[#DC7387]" aria-hidden="true" />
                  <span>Aviso de referência FIPE</span>
                </div>
                <p className="text-xs text-[#A5A9B1] leading-relaxed">
                  A cotação FIPE exibida representa referência estatística de preço médio no mercado
                  brasileiro. Não constitui oferta comercial, preço de anúncio nem laudo individual
                  do estado de conservação do veículo.
                </p>
              </Card>
            </div>
          </div>
        </TabsContent>

        {/* Tab 2: Technical Specifications */}
        <TabsContent value="ficha-tecnica" className="space-y-5">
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
                methodologyNote: [spec.fuel, spec.methodology].filter(Boolean).join(' · ') || undefined,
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
                <section key={group} className="space-y-2.5">
                  <h2 className="font-[family-name:var(--font-display)] text-sm font-semibold text-[#F2F1F0]">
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

        {/* Tab 3: Equipment with 6 explicit non-color-dependent states */}
        <TabsContent value="equipamentos" className="space-y-4">
          <Card className="p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <SectionEyebrow>Taxonomia de 6 estados</SectionEyebrow>
                <p className="mt-1 text-xs text-[#A5A9B1]">
                  <strong>Desconhecido</strong> nunca equivale a <strong>Ausente</strong>. Todos os
                  estados combinam ícone e rótulo textual.
                </p>
              </div>
            </div>

            <div
              className="flex flex-wrap items-center gap-1.5"
              role="group"
              aria-label="Filtrar equipamentos por estado"
            >
              <button
                type="button"
                aria-pressed={equipmentFilter === 'all'}
                onClick={() => setEquipmentFilter('all')}
                className={cn(
                  'rounded-[9px] border px-2.5 py-1 text-xs font-medium cursor-pointer transition-colors duration-[150ms]',
                  equipmentFilter === 'all'
                    ? 'border-[#D45368]/55 bg-[#8C1025]/25 text-[#F5D3DA]'
                    : 'border-white/[0.08] bg-[#16191F] text-[#A5A9B1] hover:text-[#F2F1F0]',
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
                      'inline-flex items-center gap-1.5 rounded-[9px] border px-2.5 py-1 text-xs font-medium cursor-pointer transition-colors duration-[150ms]',
                      active
                        ? 'border-[#D45368]/55 bg-[#8C1025]/25 text-[#F5D3DA]'
                        : 'border-white/[0.08] bg-[#16191F] text-[#A5A9B1] hover:text-[#F2F1F0]',
                    )}
                  >
                    <span>{EQUIPMENT_STATUS_LABELS[status]}</span>
                    <span className="font-mono text-[10px] text-[#969AA3]">
                      {equipmentCounts[status]}
                    </span>
                  </button>
                );
              })}
            </div>
          </Card>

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
            <div className="space-y-4">
              {equipmentByCategory.map(([category, items]) => (
                <Card key={category} className="p-4 space-y-3">
                  <h2 className="font-[family-name:var(--font-display)] text-sm font-semibold text-[#F2F1F0]">
                    {category}
                  </h2>
                  <ul className="divide-y divide-white/[0.07]">
                    {items.map((item) => (
                      <li
                        key={item.code}
                        className="flex flex-col gap-2 py-2.5 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-[#F2F1F0]">{item.name}</div>
                          {item.notes ? (
                            <p className="mt-0.5 text-[11px] text-[#969AA3]">{item.notes}</p>
                          ) : null}
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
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
        <TabsContent value="consumo-pbev" className="space-y-4">
          {energyMjKm || electricRangeKm ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {energyMjKm ? (
                <Card className="p-4 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <span className="flex h-9 w-9 items-center justify-center rounded-[10px] border border-white/[0.08] bg-[#16191F] text-[#DC7387]">
                      <Zap className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <div>
                      <div className="text-[11px] text-[#A5A9B1]">Consumo energético (PBEV)</div>
                      <div className="font-mono text-base font-semibold text-[#F2F1F0] tabular-nums">
                        {formatNumberDisplay(energyMjKm)}{' '}
                        <span className="text-xs font-normal text-[#A5A9B1]">MJ/km</span>
                      </div>
                    </div>
                  </div>
                  <Badge variant="verified">Inmetro</Badge>
                </Card>
              ) : null}

              {electricRangeKm ? (
                <Card className="p-4 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <span className="flex h-9 w-9 items-center justify-center rounded-[10px] border border-white/[0.08] bg-[#16191F] text-[#DC7387]">
                      <BatteryCharging className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <div>
                      <div className="text-[11px] text-[#A5A9B1]">Autonomia elétrica (PBEV)</div>
                      <div className="font-mono text-base font-semibold text-[#F2F1F0] tabular-nums">
                        {formatNumberDisplay(electricRangeKm)}{' '}
                        <span className="text-xs font-normal text-[#A5A9B1]">km</span>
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
              icon={<Fuel className="h-4 w-4 text-[#DC7387]" aria-hidden="true" />}
            />
          ) : consumption.length === 0 ? (
            <p className="text-xs text-[#A5A9B1]">
              Métricas energéticas oficiais exibidas acima; medições detalhadas por ciclo urbano/rodoviário não foram registradas para esta versão.
            </p>
          ) : (
            <>
              <div
                role="region"
                aria-label="Tabela oficial de consumo Inmetro PBEV"
                tabIndex={0}
                className="rpm-surface-solid overflow-x-auto rounded-[14px] bg-[#111316]"
              >
                <table className="w-full min-w-[620px] border-collapse text-left text-xs">
                  <caption className="sr-only">
                    Medições oficiais de consumo energético e de combustível por ciclo e ano de referência.
                  </caption>
                  <thead className="bg-[#15181D] border-b border-white/[0.1]">
                    <tr>
                      <th scope="col" className="px-4 py-3 font-medium text-[#A5A9B1]">
                        Combustível
                      </th>
                      <th scope="col" className="px-4 py-3 font-medium text-[#A5A9B1]">
                        Ciclo
                      </th>
                      <th scope="col" className="px-4 py-3 text-right font-medium text-[#A5A9B1]">
                        Consumo
                      </th>
                      <th scope="col" className="px-4 py-3 font-medium text-[#A5A9B1]">
                        Tabela / Metodologia
                      </th>
                      <th scope="col" className="px-4 py-3 text-center font-medium text-[#A5A9B1]">
                        Classificação PBE
                      </th>
                      <th scope="col" className="px-4 py-3 text-right font-medium text-[#A5A9B1]">
                        Autonomia EV
                      </th>
                      <th scope="col" className="px-4 py-3 text-right font-medium text-[#A5A9B1]">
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
                        <td className="px-4 py-3 font-medium text-[#F2F1F0]">{record.fuel}</td>
                        <td className="px-4 py-3 text-[#C8CCD4]">{CYCLE_LABELS[record.cycle]}</td>
                        <td className="px-4 py-3 text-right font-mono font-semibold text-[#F2F1F0] tabular-nums whitespace-nowrap">
                          {formatNumberDisplay(record.value)}{' '}
                          <span className="font-normal text-[#A5A9B1]">{record.unit}</span>
                        </td>
                        <td className="px-4 py-3 text-[#A5A9B1]">
                          <span className="font-mono text-[#F2F1F0]">{record.referenceYear}</span>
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
                            <span className="text-[#7F848F]">—</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-[#E5E7EB]">
                          {record.electricRangeKm ? `${formatNumberDisplay(record.electricRangeKm)} km` : '—'}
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

              <p className="text-[11px] text-[#969AA3] leading-relaxed">
                Nota metodológica: medições de consumo só devem ser comparadas diretamente quando
                compartilham o mesmo combustível, ciclo, unidade e ano da tabela Inmetro PBEV.
              </p>
            </>
          )}
        </TabsContent>

        {/* Tab 5: Provenance & Audit Trail */}
        <TabsContent value="procedencia" className="space-y-4">
          {provenanceSummary.length === 0 ? (
            <EmptyState
              eyebrow="Trilha de auditoria"
              title="Nenhuma evidência anexada a esta versão"
              description="Fontes, licenças e timestamps de coleta aparecem aqui assim que os registros oficiais são vinculados à versão."
              icon={<FileCheck2 className="h-4 w-4 text-[#DC7387]" aria-hidden="true" />}
            />
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {provenanceSummary.map((evidence, idx) => (
                <Card key={`${evidence.sourceId}-${idx}`} className="p-4 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <FileCheck2 className="h-4 w-4 shrink-0 text-[#DC7387]" aria-hidden="true" />
                      <h3 className="font-[family-name:var(--font-display)] text-sm font-semibold text-[#F2F1F0] truncate">
                        {evidence.sourceName}
                      </h3>
                    </div>
                    <Badge variant="outline" className="text-[10px]">
                      {SOURCE_TIER_LABELS[evidence.sourceTier]}
                    </Badge>
                  </div>

                  <dl className="space-y-1.5 text-xs">
                    <div className="flex items-center justify-between gap-3">
                      <dt className="text-[#A5A9B1]">Licença</dt>
                      <dd className="font-mono text-[11px] text-[#F2F1F0]">{evidence.licenseId}</dd>
                    </div>
                    {evidence.referencePeriod ? (
                      <div className="flex items-center justify-between gap-3">
                        <dt className="text-[#A5A9B1]">Período de referência</dt>
                        <dd className="font-mono text-[11px] text-[#F2F1F0]">
                          {evidence.referencePeriod}
                        </dd>
                      </div>
                    ) : null}
                    {evidence.methodology ? (
                      <div className="flex items-start justify-between gap-3">
                        <dt className="text-[#A5A9B1]">Metodologia</dt>
                        <dd className="text-right text-[#E5E7EB]">{evidence.methodology}</dd>
                      </div>
                    ) : null}
                    <div className="flex items-center justify-between gap-3">
                      <dt className="text-[#A5A9B1]">Coletado em</dt>
                      <dd className="font-mono text-[11px] text-[#A5A9B1]">
                        {formatDatePtBr(evidence.retrievedAt)}
                      </dd>
                    </div>
                  </dl>

                  {evidence.documentLocator ? (
                    <div className="rounded-[9px] bg-[#0D0F13] px-2.5 py-2 font-mono text-[11px] text-[#A5A9B1] break-all">
                      {evidence.documentLocator}
                    </div>
                  ) : null}

                  <div className="pt-1">
                    <a
                      href={evidence.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-[#DC7387] hover:underline"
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
