'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  CameraOff,
  CheckCircle2,
  Fuel,
  Gauge,
  Heart,
  Layers,
  LineChart,
  Scale,
  Tag,
} from 'lucide-react';
import type {
  CatalogVariantOption,
  CatalogVehicleSummary,
  CoverageTier,
} from '@/shared/api-contracts';
import { formatBrlDisplay } from '@/shared/money';
import type { DataStatus, Evidence } from '@/shared/provenance';
import { Badge, Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { StatusPill } from '@/components/ui/states';
import { cn } from '@/components/ui/cn';
import { useAuth } from '@/components/providers/auth-provider';
import { ProvenancePopover } from './provenance-popover';

export interface VehicleCardData {
  id: string;
  manufacturer: string;
  model: string;
  versionLabel: string;
  modelYear: number | null;
  isZeroKm?: boolean;
  bodyType?: string | null;
  fuelType?: string;
  fipeCode?: string | null;
  fipePriceBrl?: string | null;
  fipeReferenceMonth?: string | null;
  fipeStatus?: DataStatus;
  pbevUrbanKmL?: string | null;
  pbevHighwayKmL?: string | null;
  pbevEnergyMjKm?: string | null;
  pbevFuelLabel?: string | null;
  coverageTier?: CoverageTier;
  verifiedSpecsCount?: number;
  imageUrl?: string | null;
  imageAlt?: string;
  imageAttribution?: string | null;
  specCoverageStatus?: DataStatus;
  evidence?: Evidence | null;
  subModel?: string | null;
  commercialTrim?: string | null;
  generationLabel?: string | null;
  transmissionLabel?: string | null;
  transmissionCategory?: 'manual' | 'automatic' | null;
  powertrainLabel?: string | null;
  variants?: CatalogVariantOption[];
  familyTotalGroups?: number;
  familyTotalVersions?: number;
  familyHiddenGroups?: number;
}

export function mapCatalogSummaryToCardData(item: CatalogVehicleSummary): VehicleCardData {
  return {
    id: item.id,
    manufacturer: item.manufacturer,
    model: item.model,
    versionLabel: item.versionName,
    modelYear: item.modelYear,
    isZeroKm: item.isZeroKm,
    bodyType: item.bodyType,
    fuelType: item.fuelType,
    fipeCode: item.fipeCode,
    fipePriceBrl: item.latestFipePriceBrl,
    fipeReferenceMonth: item.latestFipeReferenceMonth,
    fipeStatus: item.fipeStatus,
    pbevUrbanKmL: item.pbevUrbanKmL,
    pbevHighwayKmL: item.pbevHighwayKmL,
    pbevEnergyMjKm: item.pbevEnergyMjKm,
    pbevFuelLabel: item.pbevFuelLabel,
    coverageTier: item.coverageTier,
    verifiedSpecsCount: item.verifiedSpecsCount,
    imageUrl: item.photoUrl,
    imageAlt: `${item.manufacturer} ${item.model} ${item.versionName}`,
    imageAttribution: item.photoAttribution,
    subModel: item.subModel ?? null,
    commercialTrim: item.commercialTrim ?? null,
    generationLabel: item.generationLabel ?? null,
    transmissionLabel: item.transmissionLabel ?? null,
    transmissionCategory: item.transmissionCategory ?? null,
    powertrainLabel: item.powertrainLabel ?? null,
    variants: item.variants,
    familyTotalGroups: item.familyTotalGroups,
    familyTotalVersions: item.familyTotalVersions,
    familyHiddenGroups: item.familyHiddenGroups,
  };
}

export function formatVariantYearKey(variant: Pick<CatalogVariantOption, 'isZeroKm' | 'modelYear'>): string {
  if (variant.isZeroKm) return '0km';
  return variant.modelYear !== null ? String(variant.modelYear) : 'nd';
}

export function formatVariantYearLabel(variant: Pick<CatalogVariantOption, 'isZeroKm' | 'modelYear'>): string {
  if (variant.isZeroKm) return '0 km';
  return variant.modelYear !== null ? String(variant.modelYear) : 'N/D';
}

/**
 * Picks the exact real variant matching a user's Year / Transmission / Powertrain click
 * without ever synthesizing nonexistent combinations or borrowing another year's price.
 */
export function selectMatchingVariant(
  variants: readonly CatalogVariantOption[],
  current: CatalogVariantOption,
  change: {
    yearKey?: string;
    transmissionCategory?: 'manual' | 'automatic';
    powertrainLabel?: string;
  },
): CatalogVariantOption {
  const targetYear = change.yearKey ?? formatVariantYearKey(current);
  const targetTx = change.transmissionCategory ?? current.transmissionCategory;
  const targetPower = change.powertrainLabel ?? current.powertrainLabel;

  // Must strictly satisfy the dimension the user actually clicked!
  const constrained = variants.filter((v) => {
    if (change.yearKey !== undefined && formatVariantYearKey(v) !== change.yearKey) return false;
    if (
      change.transmissionCategory !== undefined &&
      v.transmissionCategory !== change.transmissionCategory
    ) {
      return false;
    }
    if (change.powertrainLabel !== undefined && v.powertrainLabel !== change.powertrainLabel) {
      return false;
    }
    return true;
  });

  if (constrained.length === 0) return current;
  if (constrained.length === 1) return constrained[0]!;

  // Among valid matches for the clicked dimension, prefer preserving the other active selections,
  // then prefer verified FIPE + richer coverage.
  return [...constrained].sort((a, b) => {
    let scoreA = 0;
    let scoreB = 0;
    if (formatVariantYearKey(a) === targetYear) scoreA += 40;
    if (formatVariantYearKey(b) === targetYear) scoreB += 40;
    if (targetTx && a.transmissionCategory === targetTx) scoreA += 30;
    if (targetTx && b.transmissionCategory === targetTx) scoreB += 30;
    if (targetPower && a.powertrainLabel === targetPower) scoreA += 25;
    if (targetPower && b.powertrainLabel === targetPower) scoreB += 25;
    if (a.latestFipePriceBrl !== null) scoreA += 10;
    if (b.latestFipePriceBrl !== null) scoreB += 10;
    if (a.coverageTier === 'curated_complete') scoreA += 5;
    if (b.coverageTier === 'curated_complete') scoreB += 5;
    return scoreB - scoreA;
  })[0]!;
}

const COVERAGE_BADGE_META: Record<
  CoverageTier,
  { label: string; variant: 'verified' | 'ruby' | 'outline'; icon: typeof CheckCircle2 }
> = {
  curated_complete: { label: 'Ficha verificada', variant: 'verified', icon: CheckCircle2 },
  fipe_pbev: { label: 'FIPE + PBEV', variant: 'ruby', icon: Gauge },
  fipe_only: { label: 'FIPE', variant: 'outline', icon: Tag },
};

function formatKmL(value: string): string {
  return value.replace('.', ',');
}

function isElectricFuelLabel(label: string | null | undefined, fuelType?: string): boolean {
  const normalized = `${label ?? ''} ${fuelType ?? ''}`
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '');
  return normalized.includes('eletric') || normalized.includes('electric');
}

export interface VehicleCardProps {
  vehicle: VehicleCardData;
  detailHref?: string;
  marketHref?: string;
  compareHref?: string;
  isFavorite?: boolean;
  onToggleFavorite?: (vehicleId: string) => void;
  onSelectDetail?: (vehicleId: string) => void;
  onAddCompare?: (vehicleId: string) => void;
  onShowAllModelVersions?: (manufacturerSlugOrName: string, model: string) => void;
  className?: string;
}

export function VehicleCard({
  vehicle,
  detailHref,
  marketHref,
  compareHref,
  isFavorite,
  onToggleFavorite,
  onSelectDetail,
  onAddCompare,
  onShowAllModelVersions,
  className,
}: VehicleCardProps) {
  const { favoriteVersionIds, togglingFavoriteId, toggleFavorite } = useAuth();
  const [failedImageUrl, setFailedImageUrl] = useState<string | null>(null);
  const [selectedVariantId, setSelectedVariantId] = useState<string>(vehicle.id);

  const variants = useMemo(() => vehicle.variants ?? [], [vehicle.variants]);

  const activeVariant: CatalogVariantOption | null = useMemo(() => {
    if (variants.length === 0) return null;
    return (
      variants.find((v) => v.id === selectedVariantId) ??
      variants.find((v) => v.id === vehicle.id) ??
      variants[0] ??
      null
    );
  }, [variants, selectedVariantId, vehicle.id]);

  // Extract genuinely distinct selectable options (never inventing missing dimensions)
  const yearOptions = useMemo(() => {
    const seen = new Map<string, string>();
    for (const v of variants) {
      const key = formatVariantYearKey(v);
      if (!seen.has(key)) {
        seen.set(key, formatVariantYearLabel(v));
      }
    }
    return Array.from(seen.entries()).map(([key, label]) => ({ key, label }));
  }, [variants]);

  const transmissionOptions = useMemo(() => {
    const categories = new Map<'manual' | 'automatic', string>();
    for (const v of variants) {
      if (v.transmissionCategory && !categories.has(v.transmissionCategory)) {
        categories.set(
          v.transmissionCategory,
          v.transmissionCategory === 'manual' ? 'Manual' : (v.transmissionLabel ?? 'Automático'),
        );
      }
    }
    // Only render transmission toggle when both Manual and Automático/CVT genuinely exist
    if (!categories.has('manual') || !categories.has('automatic')) return [];
    return [
      { category: 'manual' as const, label: 'Manual' },
      { category: 'automatic' as const, label: categories.get('automatic') ?? 'Automático' },
    ];
  }, [variants]);

  const powertrainOptions = useMemo(() => {
    const unique = Array.from(
      new Set(
        variants
          .map((v) => v.powertrainLabel)
          .filter((label): label is string => Boolean(label)),
      ),
    );
    return unique.length > 1 ? unique : [];
  }, [variants]);

  const hasSelectors =
    yearOptions.length > 1 || transmissionOptions.length > 1 || powertrainOptions.length > 1;

  // Resolved active fields (strictly from activeVariant when grouped, or direct vehicle props)
  const activeId = activeVariant?.id ?? vehicle.id;
  const activeVersionLabel = activeVariant?.versionName ?? vehicle.versionLabel;
  const activeModelYear = activeVariant ? activeVariant.modelYear : vehicle.modelYear;
  const activeIsZeroKm = activeVariant ? activeVariant.isZeroKm : Boolean(vehicle.isZeroKm);
  const activeFuelType = activeVariant?.fuelType ?? vehicle.fuelType;
  const activeFipePriceBrl = activeVariant ? activeVariant.latestFipePriceBrl : vehicle.fipePriceBrl;
  const activeFipeRefMonth = activeVariant
    ? activeVariant.latestFipeReferenceMonth
    : vehicle.fipeReferenceMonth;
  const activeFipeStatus = activeVariant ? activeVariant.fipeStatus : vehicle.fipeStatus;
  const activePbevUrban = activeVariant ? activeVariant.pbevUrbanKmL : vehicle.pbevUrbanKmL;
  const activePbevHighway = activeVariant ? activeVariant.pbevHighwayKmL : vehicle.pbevHighwayKmL;
  const activePbevEnergy = activeVariant ? activeVariant.pbevEnergyMjKm : vehicle.pbevEnergyMjKm;
  const activePbevFuelLabel = activeVariant ? activeVariant.pbevFuelLabel : vehicle.pbevFuelLabel;
  const activeCoverageTier = activeVariant?.coverageTier ?? vehicle.coverageTier;
  const activeImageUrl = activeVariant ? activeVariant.photoUrl : vehicle.imageUrl;
  const activeImageAttribution = activeVariant
    ? activeVariant.photoAttribution
    : vehicle.imageAttribution;
  const activeTransmissionLabel =
    activeVariant?.transmissionLabel ?? vehicle.transmissionLabel ?? null;
  const activePowertrainLabel = activeVariant?.powertrainLabel ?? vehicle.powertrainLabel ?? null;

  const showPhoto = Boolean(activeImageUrl && failedImageUrl !== activeImageUrl);
  const formattedPrice = activeFipePriceBrl ? formatBrlDisplay(activeFipePriceBrl) : null;
  const resolvedDetailHref = detailHref ?? `/explorar/${encodeURIComponent(activeId)}`;
  const resolvedMarketHref = marketHref ?? `/mercado?v=${encodeURIComponent(activeId)}`;
  const resolvedCompareHref = compareHref ?? `/comparar?v=${encodeURIComponent(activeId)}`;

  const yearBadgeText = activeIsZeroKm
    ? activeModelYear
      ? `0 km · ${activeModelYear}`
      : '0 km'
    : activeModelYear
      ? String(activeModelYear)
      : null;

  const coverageMeta = activeCoverageTier ? COVERAGE_BADGE_META[activeCoverageTier] : null;
  const CoverageIcon = coverageMeta?.icon;
  const hasPbevKm = Boolean(activePbevUrban || activePbevHighway);
  const hasPbev = hasPbevKm || Boolean(activePbevEnergy);
  const pbevUnit = isElectricFuelLabel(activePbevFuelLabel, activeFuelType) ? 'km/le' : 'km/l';

  const displayModelTitle = vehicle.subModel && vehicle.subModel !== vehicle.model
    ? vehicle.subModel
    : vehicle.model;
  const displayTrimBadge =
    vehicle.commercialTrim && vehicle.commercialTrim !== 'Versão padrão'
      ? vehicle.commercialTrim
      : null;

  const activeYearKey = activeVariant ? formatVariantYearKey(activeVariant) : null;
  const hiddenModelGroups = vehicle.familyHiddenGroups ?? 0;
  const resolvedIsFavorite =
    isFavorite !== undefined ? isFavorite : favoriteVersionIds.has(activeId);
  const isTogglingFavorite = togglingFavoriteId === activeId;

  return (
    <Card
      interactive
      className={cn(
        'group flex flex-col gap-3.5 p-4 transition-[border-color,background-color,transform] duration-[170ms] ease-[cubic-bezier(0.22,1,0.36,1)]',
        className,
      )}
    >
      {/* Media frame: authorized photo or refined Ruby Studio editorial plaque */}
      <div className="relative flex aspect-[16/9] w-full items-center justify-center overflow-hidden rounded-[12px] border border-white/[0.08] bg-[radial-gradient(ellipse_at_28%_18%,rgba(140,16,37,0.16),transparent_62%),linear-gradient(145deg,#141820,#0B0D11)]">
        {showPhoto && activeImageUrl ? (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={activeImageUrl}
              alt={
                vehicle.imageAlt ?? `${vehicle.manufacturer} ${vehicle.model} ${activeVersionLabel}`
              }
              loading="lazy"
              referrerPolicy="no-referrer"
              onError={() => setFailedImageUrl(activeImageUrl ?? null)}
              className="h-full w-full object-cover transition-transform duration-[260ms] ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-[1.02]"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-[#090A0C]/80 via-[#090A0C]/25 to-transparent"
            />
          </>
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-2 px-5 text-center">
            <div
              aria-hidden="true"
              className="font-[family-name:var(--font-display)] text-sm font-semibold uppercase tracking-[0.22em] text-[#DC7387]/75"
            >
              {vehicle.manufacturer}
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.09] bg-[#090A0C]/65 px-2.5 py-0.5 text-[10px] font-medium text-[#A5A9B1]">
              <CameraOff className="h-3 w-3 text-[#7F848F]" aria-hidden="true" />
              Foto licenciada indisponível
            </span>
          </div>
        )}

        <div className="absolute left-2.5 top-2.5 flex flex-wrap items-center gap-1.5">
          {vehicle.bodyType ? (
            <Badge variant="neutral" className="bg-[#090A0C]/85 backdrop-blur-sm">
              {vehicle.bodyType}
            </Badge>
          ) : null}
          {yearBadgeText ? (
            <Badge
              variant={activeIsZeroKm ? 'ruby' : 'outline'}
              className="bg-[#090A0C]/85 font-mono text-[10px]"
            >
              {yearBadgeText}
            </Badge>
          ) : null}
        </div>

        {coverageMeta && CoverageIcon ? (
          <div className="absolute bottom-2.5 left-2.5">
            <Badge variant={coverageMeta.variant} className="bg-[#090A0C]/88 backdrop-blur-sm text-[10px]">
              <CoverageIcon className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span>{coverageMeta.label}</span>
            </Badge>
          </div>
        ) : null}

        <button
          type="button"
          disabled={isTogglingFavorite}
          onClick={(event) => {
            event.stopPropagation();
            if (onToggleFavorite) {
              onToggleFavorite(activeId);
            } else {
              void toggleFavorite(activeId);
            }
          }}
          aria-label={resolvedIsFavorite ? 'Remover dos favoritos' : 'Salvar nos favoritos'}
          title={resolvedIsFavorite ? 'Remover dos favoritos' : 'Salvar nos favoritos'}
          aria-pressed={resolvedIsFavorite}
          className={cn(
            'absolute right-2.5 top-2.5 inline-flex h-8 w-8 items-center justify-center rounded-full border backdrop-blur-sm cursor-pointer',
            'transition-[background-color,border-color,color,transform,opacity] duration-[170ms] ease-[cubic-bezier(0.22,1,0.36,1)]',
            'active:scale-[0.92] active:duration-[120ms] disabled:opacity-55 disabled:cursor-wait',
            resolvedIsFavorite
              ? 'border-[#DC7387]/65 bg-[#0D0F14]/90 text-[#DC7387] shadow-[0_4px_14px_rgba(140,16,37,0.38)]'
              : 'border-white/[0.14] bg-[#090A0C]/78 text-[#C8CCD4] hover:border-[#DC7387]/50 hover:bg-[#14171E]/90 hover:text-[#F2F1F0]',
          )}
        >
          <Heart
            className={cn(
              'h-4 w-4 transition-transform duration-[220ms] ease-[cubic-bezier(0.34,1.36,0.64,1)]',
              resolvedIsFavorite && 'fill-[#DC7387] text-[#DC7387] scale-[1.06]',
            )}
            aria-hidden="true"
          />
        </button>
      </div>

      {/* Canonical Identity */}
      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-medium uppercase tracking-[0.08em] text-[#A5A9B1]">
          <span>{vehicle.manufacturer}</span>
          {vehicle.generationLabel ? (
            <>
              <span aria-hidden="true" className="text-[#4B505A]">
                ·
              </span>
              <span className="normal-case tracking-normal text-[#969AA3]">
                {vehicle.generationLabel}
              </span>
            </>
          ) : activeFuelType ? (
            <>
              <span aria-hidden="true" className="text-[#4B505A]">
                ·
              </span>
              <span className="normal-case tracking-normal text-[#969AA3]">{activeFuelType}</span>
            </>
          ) : null}
        </div>

        <div className="flex items-baseline justify-between gap-2">
          <h3 className="font-[family-name:var(--font-display)] text-base font-semibold tracking-[-0.02em] text-[#F2F1F0] min-w-0 truncate">
            {onSelectDetail ? (
              <button
                type="button"
                onClick={() => onSelectDetail(activeId)}
                className="text-left hover:text-[#DC7387] transition-colors duration-[150ms] cursor-pointer"
              >
                {displayModelTitle}
              </button>
            ) : (
              <Link
                href={resolvedDetailHref}
                className="hover:text-[#DC7387] transition-colors duration-[150ms]"
              >
                {displayModelTitle}
              </Link>
            )}
          </h3>
          {displayTrimBadge ? (
            <span className="shrink-0 rounded-[6px] border border-white/[0.08] bg-white/[0.03] px-1.5 py-0.5 text-[10px] font-medium text-[#D6D8DD]">
              {displayTrimBadge}
            </span>
          ) : null}
        </div>

        <p className="truncate text-xs text-[#A5A9B1]" title={activeVersionLabel}>
          {activeVersionLabel}
        </p>

        {!hasSelectors && (activePowertrainLabel || activeTransmissionLabel) ? (
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5 text-[10.5px] text-[#969AA3]">
            {activePowertrainLabel ? <span>{activePowertrainLabel}</span> : null}
            {activePowertrainLabel && activeTransmissionLabel ? (
              <span aria-hidden="true" className="text-[#4B505A]">
                ·
              </span>
            ) : null}
            {activeTransmissionLabel ? <span>{activeTransmissionLabel}</span> : null}
          </div>
        ) : null}
      </div>

      {/* Inline Dynamic Variant Selectors (Year / Transmission / Powertrain) */}
      {hasSelectors && activeVariant ? (
        <div
          className="rounded-[11px] border border-white/[0.07] bg-[#0C0E12] px-2.5 py-2 space-y-2"
          aria-label={`Configurar ${vehicle.manufacturer} ${displayModelTitle}`}
        >
          {yearOptions.length > 1 ? (
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-medium uppercase tracking-[0.08em] text-[#8E939E] shrink-0">
                Ano
              </span>
              {yearOptions.length <= 5 ? (
                <div
                  role="group"
                  aria-label={`Selecionar ano de ${displayModelTitle}`}
                  className="flex flex-wrap justify-end gap-1"
                >
                  {yearOptions.map((opt) => {
                    const isActive = activeYearKey === opt.key;
                    return (
                      <button
                        key={opt.key}
                        type="button"
                        aria-pressed={isActive}
                        onClick={() => {
                          const next = selectMatchingVariant(variants, activeVariant, {
                            yearKey: opt.key,
                          });
                          setSelectedVariantId(next.id);
                        }}
                        className={cn(
                          'rounded-[6px] border px-1.5 py-0.5 font-mono text-[10.5px] tabular-nums transition-colors duration-[140ms] cursor-pointer',
                          isActive
                            ? 'border-[#D45368]/60 bg-[#8C1025]/30 text-[#F5D3DA] font-semibold'
                            : 'border-white/[0.08] bg-[#14171D] text-[#A5A9B1] hover:border-white/[0.18] hover:text-[#F2F1F0]',
                        )}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <select
                  aria-label={`Selecionar ano de ${displayModelTitle}`}
                  value={activeYearKey ?? ''}
                  onChange={(event) => {
                    const next = selectMatchingVariant(variants, activeVariant, {
                      yearKey: event.target.value,
                    });
                    setSelectedVariantId(next.id);
                  }}
                  className="h-6 rounded-[6px] border border-white/[0.1] bg-[#14171D] px-2 font-mono text-[10.5px] text-[#F2F1F0] focus:border-[#DC7387]/70 focus:outline-none cursor-pointer"
                >
                  {yearOptions.map((opt) => (
                    <option key={opt.key} value={opt.key} className="bg-[#111316]">
                      {opt.label}
                    </option>
                  ))}
                </select>
              )}
            </div>
          ) : null}

          {transmissionOptions.length > 1 ? (
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-medium uppercase tracking-[0.08em] text-[#8E939E] shrink-0">
                Câmbio
              </span>
              <div
                role="group"
                aria-label={`Selecionar câmbio de ${displayModelTitle}`}
                className="flex flex-wrap justify-end gap-1"
              >
                {transmissionOptions.map((opt) => {
                  const isActive = activeVariant.transmissionCategory === opt.category;
                  return (
                    <button
                      key={opt.category}
                      type="button"
                      aria-pressed={isActive}
                      onClick={() => {
                        const next = selectMatchingVariant(variants, activeVariant, {
                          transmissionCategory: opt.category,
                        });
                        setSelectedVariantId(next.id);
                      }}
                      className={cn(
                        'rounded-[6px] border px-2 py-0.5 text-[10.5px] transition-colors duration-[140ms] cursor-pointer',
                        isActive
                          ? 'border-[#D45368]/60 bg-[#8C1025]/30 text-[#F5D3DA] font-medium'
                          : 'border-white/[0.08] bg-[#14171D] text-[#A5A9B1] hover:border-white/[0.18] hover:text-[#F2F1F0]',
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
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-medium uppercase tracking-[0.08em] text-[#8E939E] shrink-0">
                Motor
              </span>
              <div
                role="group"
                aria-label={`Selecionar motorização de ${displayModelTitle}`}
                className="flex flex-wrap justify-end gap-1"
              >
                {powertrainOptions.map((label) => {
                  const isActive = activeVariant.powertrainLabel === label;
                  return (
                    <button
                      key={label}
                      type="button"
                      aria-pressed={isActive}
                      onClick={() => {
                        const next = selectMatchingVariant(variants, activeVariant, {
                          powertrainLabel: label,
                        });
                        setSelectedVariantId(next.id);
                      }}
                      className={cn(
                        'rounded-[6px] border px-2 py-0.5 text-[10.5px] transition-colors duration-[140ms] cursor-pointer',
                        isActive
                          ? 'border-[#D45368]/60 bg-[#8C1025]/30 text-[#F5D3DA] font-medium'
                          : 'border-white/[0.08] bg-[#14171D] text-[#A5A9B1] hover:border-white/[0.18] hover:text-[#F2F1F0]',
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

      {/* Solid Telemetry & FIPE Reference Strip */}
      <div className="rounded-[11px] border border-white/[0.07] bg-[#0E1014] px-3 py-2.5 space-y-2">
        <div className="flex items-end justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[11px] text-[#969AA3]">
              Referência FIPE
              {activeFipeRefMonth ? ` · ${activeFipeRefMonth}` : ''}
            </div>
            <div
              className={cn(
                'mt-0.5 font-mono tabular-nums',
                formattedPrice
                  ? 'text-[15px] font-semibold text-[#F2F1F0]'
                  : 'text-xs font-medium text-[#969AA3]',
              )}
              aria-label={formattedPrice ? `FIPE ${formattedPrice}` : 'Sem cotação FIPE registrada'}
            >
              {formattedPrice ?? 'Sem cotação FIPE'}
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {vehicle.specCoverageStatus ? (
              <StatusPill status={vehicle.specCoverageStatus} />
            ) : null}
            {vehicle.evidence ? (
              <ProvenancePopover
                evidence={vehicle.evidence}
                status={vehicle.specCoverageStatus ?? activeFipeStatus}
                triggerLabel={`Origem dos dados de ${vehicle.manufacturer} ${vehicle.model}`}
              />
            ) : null}
          </div>
        </div>

        {hasPbev ? (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-2 text-[11px]">
            <span className="inline-flex items-center gap-1 text-[#A5A9B1]">
              <Fuel className="h-3 w-3 text-[#DC7387]" aria-hidden="true" />
              <span>PBEV{activePbevFuelLabel ? ` · ${activePbevFuelLabel}` : ''}</span>
            </span>
            <span className="font-mono text-[#E5E7EB] tabular-nums">
              {hasPbevKm ? (
                <>
                  {activePbevUrban ? `Urb. ${formatKmL(activePbevUrban)}` : ''}
                  {activePbevUrban && activePbevHighway ? ' · ' : ''}
                  {activePbevHighway ? `Rod. ${formatKmL(activePbevHighway)}` : ''}
                  {` ${pbevUnit}`}
                </>
              ) : activePbevEnergy ? (
                `${formatKmL(activePbevEnergy)} MJ/km`
              ) : null}
            </span>
          </div>
        ) : null}
      </div>

      {showPhoto && activeImageAttribution ? (
        <p className="text-[10px] text-[#969AA3] truncate" title={activeImageAttribution}>
          Foto: {activeImageAttribution}
        </p>
      ) : null}

      {/* Actions */}
      <div className="mt-auto space-y-2 pt-1">
        <div className="flex items-center gap-2">
          {onSelectDetail ? (
            <Button
              variant="secondary"
              size="sm"
              className="flex-1"
              onClick={() => onSelectDetail(activeId)}
            >
              Ver ficha técnica
            </Button>
          ) : (
            <Link href={resolvedDetailHref} className="flex-1">
              <Button variant="secondary" size="sm" className="w-full" tabIndex={-1}>
                Ver ficha técnica
              </Button>
            </Link>
          )}

          <Link
            href={resolvedMarketHref}
            aria-label={`Ver histórico FIPE de ${vehicle.manufacturer} ${displayModelTitle}`}
            title="Histórico FIPE"
            className="inline-flex h-9 w-9 items-center justify-center rounded-[10px] border border-white/[0.08] bg-white/[0.04] text-[#A5A9B1] transition-colors duration-[170ms] hover:border-white/[0.18] hover:bg-white/[0.09] hover:text-[#F2F1F0]"
          >
            <LineChart className="h-4 w-4" aria-hidden="true" />
          </Link>

          {onAddCompare ? (
            <Button
              variant="ghost"
              size="icon"
              className="h-9 w-9"
              aria-label={`Comparar ${vehicle.manufacturer} ${displayModelTitle}`}
              onClick={() => onAddCompare(activeId)}
            >
              <Scale className="h-4 w-4" aria-hidden="true" />
            </Button>
          ) : (
            <Link
              href={resolvedCompareHref}
              aria-label={`Comparar ${vehicle.manufacturer} ${displayModelTitle}`}
              title="Abrir no Comparador"
              className="inline-flex h-9 w-9 items-center justify-center rounded-[10px] border border-white/[0.08] bg-white/[0.04] text-[#A5A9B1] transition-colors duration-[170ms] hover:border-white/[0.18] hover:bg-white/[0.09] hover:text-[#F2F1F0]"
            >
              <Scale className="h-4 w-4" aria-hidden="true" />
            </Link>
          )}
        </div>

        {hiddenModelGroups > 0 && onShowAllModelVersions ? (
          <button
            type="button"
            onClick={() => onShowAllModelVersions(vehicle.manufacturer, vehicle.model)}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-[8px] py-1 text-[11px] font-medium text-[#969AA3] transition-colors duration-[150ms] hover:bg-white/[0.03] hover:text-[#DC7387] cursor-pointer"
          >
            <Layers className="h-3 w-3" aria-hidden="true" />
            <span>
              Ver todas as versões de {vehicle.model} (+{hiddenModelGroups})
            </span>
          </button>
        ) : null}
      </div>
    </Card>
  );
}
