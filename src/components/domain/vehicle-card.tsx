'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Box,
  CheckCircle2,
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
import { resolveHomologated3dAsset } from '@/engine3d/asset-manifest';
import { Badge, Card } from '@/components/ui/card';
import { Button, ButtonLink } from '@/components/ui/button';
import { StatusPill } from '@/components/ui/states';
import { cn } from '@/components/ui/cn';
import { useAuth } from '@/components/providers/auth-provider';
import { AutomotivePhotoFrame } from './automotive-stage';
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

export function formatVariantYearKey(
  variant: Pick<CatalogVariantOption, 'isZeroKm' | 'modelYear'>,
): string {
  if (variant.isZeroKm) return '0km';
  return variant.modelYear !== null ? String(variant.modelYear) : 'nd';
}

export function formatVariantYearLabel(
  variant: Pick<CatalogVariantOption, 'isZeroKm' | 'modelYear'>,
): string {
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

  const displayModelTitle =
    vehicle.subModel && vehicle.subModel !== vehicle.model ? vehicle.subModel : vehicle.model;
  const displayTrimBadge =
    vehicle.commercialTrim && vehicle.commercialTrim !== 'Versão padrão'
      ? vehicle.commercialTrim
      : null;

  const eligible3dAsset = useMemo(
    () =>
      resolveHomologated3dAsset({
        manufacturer: vehicle.manufacturer,
        model: vehicle.model,
        versionName: activeVersionLabel,
        modelYear: activeModelYear,
      }),
    [vehicle.manufacturer, vehicle.model, activeVersionLabel, activeModelYear],
  );

  const activeYearKey = activeVariant ? formatVariantYearKey(activeVariant) : null;
  const hiddenModelGroups = vehicle.familyHiddenGroups ?? 0;
  const resolvedIsFavorite =
    isFavorite !== undefined ? isFavorite : favoriteVersionIds.has(activeId);
  const isTogglingFavorite = togglingFavoriteId === activeId;

  const essentialPowertrain = [
    activeFuelType,
    !hasSelectors ? activeTransmissionLabel : null,
    !hasSelectors ? activePowertrainLabel : null,
  ]
    .filter((value): value is string => Boolean(value))
    .slice(0, 2)
    .join(' · ');

  const photoAlt =
    vehicle.imageAlt ?? `${vehicle.manufacturer} ${vehicle.model} ${activeVersionLabel}`;

  return (
    <div className={cn('pt-8 flex flex-col', className)}>
      <Card
        interactive
        className="rpm-card-automotive group flex flex-1 flex-col rounded-[18px] border-white/[0.09] bg-rpm-surface p-0 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]"
      >
        {/* Level 1: Uncluttered Breakout Studio Photograph (-mt-8 with floor contact shadow) */}
        <div className="px-3.5">
          {onSelectDetail ? (
            <button
              type="button"
              onClick={() => onSelectDetail(activeId)}
              aria-label={`Abrir ficha de ${vehicle.manufacturer} ${displayModelTitle}`}
              className="block w-full text-left cursor-pointer"
            >
              <AutomotivePhotoFrame
                src={activeImageUrl}
                alt={photoAlt}
                manufacturer={vehicle.manufacturer}
                aspect="16/10"
                breakout
                onImageError={() => setFailedImageUrl(activeImageUrl ?? null)}
              />
            </button>
          ) : (
            <Link
              href={resolvedDetailHref}
              aria-label={`Abrir ficha de ${vehicle.manufacturer} ${displayModelTitle}`}
              className="block w-full"
            >
              <AutomotivePhotoFrame
                src={activeImageUrl}
                alt={photoAlt}
                manufacturer={vehicle.manufacturer}
                aspect="16/10"
                breakout
                onImageError={() => setFailedImageUrl(activeImageUrl ?? null)}
              />
            </Link>
          )}

          {showPhoto && activeImageAttribution ? (
            <p
              className="mt-2 truncate px-1 text-[11px] text-rpm-muted"
              title={activeImageAttribution}
            >
              Foto: {activeImageAttribution}
            </p>
          ) : null}
        </div>

        {/* Showroom Content Body */}
        <div className="flex flex-1 flex-col gap-4 px-5 pt-4 pb-5">
          {/* Level 2: Quiet Identity Header + Ergonomic Favorite Toggle */}
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-medium uppercase tracking-[0.12em] text-rpm-secondary">
                <span>{vehicle.manufacturer}</span>
                {vehicle.generationLabel ? (
                  <>
                    <span aria-hidden="true" className="text-rpm-muted">
                      ·
                    </span>
                    <span className="normal-case tracking-normal text-rpm-muted">
                      {vehicle.generationLabel}
                    </span>
                  </>
                ) : vehicle.bodyType ? (
                  <>
                    <span aria-hidden="true" className="text-rpm-muted">
                      ·
                    </span>
                    <span className="normal-case tracking-normal text-rpm-muted">
                      {vehicle.bodyType}
                    </span>
                  </>
                ) : null}
                {eligible3dAsset ? (
                  <span
                    title="Modelo 3D homologado disponível na ficha"
                    className="inline-flex items-center gap-1 rounded-full border border-rpm-ruby-light/35 bg-rpm-ruby/20 px-2 py-0.5 font-mono text-[11px] font-semibold tracking-normal text-rpm-ruby-soft"
                  >
                    <Box className="h-3 w-3 shrink-0" aria-hidden="true" />
                    <span>3D</span>
                  </span>
                ) : null}
              </div>

              <div className="flex items-baseline gap-2">
                <h3 className="min-w-0 truncate font-[family-name:var(--font-display)] text-[19px] font-medium tracking-[-0.025em] text-rpm-text leading-snug">
                  {onSelectDetail ? (
                    <button
                      type="button"
                      onClick={() => onSelectDetail(activeId)}
                      className="text-left transition-colors duration-[150ms] hover:text-rpm-ruby-text cursor-pointer"
                    >
                      {displayModelTitle}
                    </button>
                  ) : (
                    <Link
                      href={resolvedDetailHref}
                      className="transition-colors duration-[150ms] hover:text-rpm-ruby-text"
                    >
                      {displayModelTitle}
                    </Link>
                  )}
                </h3>
                {displayTrimBadge ? (
                  <span className="shrink-0 rounded-[7px] border border-white/[0.09] bg-white/[0.04] px-2 py-0.5 text-[11px] font-medium text-rpm-label">
                    {displayTrimBadge}
                  </span>
                ) : null}
              </div>

              <p
                className="line-clamp-2 text-xs leading-relaxed text-rpm-secondary"
                title={activeVersionLabel}
              >
                {activeVersionLabel}
              </p>
            </div>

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
                'inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border cursor-pointer',
                'transition-[background-color,border-color,color,transform,opacity] duration-[170ms] ease-[cubic-bezier(0.22,1,0.36,1)]',
                'active:scale-[0.9] active:duration-[120ms] disabled:opacity-55 disabled:cursor-wait',
                resolvedIsFavorite
                  ? 'border-rpm-ruby-text/60 bg-rpm-ruby/22 text-rpm-ruby-text'
                  : 'border-white/[0.1] bg-rpm-inset/75 text-rpm-secondary hover:border-rpm-ruby-text/50 hover:bg-rpm-elevated hover:text-rpm-text',
              )}
            >
              <Heart
                className={cn(
                  'h-[18px] w-[18px] transition-transform duration-[220ms] ease-[cubic-bezier(0.34,1.36,0.64,1)]',
                  resolvedIsFavorite && 'fill-rpm-ruby-text text-rpm-ruby-text scale-[1.08]',
                )}
                aria-hidden="true"
              />
            </button>
          </div>

          {/* Level 3: Calm Editorial Specification Rows (.rpm-spec-row) */}
          <div className="border-t border-white/[0.07] pt-1">
            {yearBadgeText ? (
              <div className="rpm-spec-row text-xs">
                <span className="text-rpm-secondary">
                  Ano{vehicle.bodyType && vehicle.generationLabel ? ` · ${vehicle.bodyType}` : ''}
                </span>
                <span
                  className={cn(
                    'font-mono font-medium tabular-nums',
                    activeIsZeroKm ? 'text-rpm-ruby-soft font-semibold' : 'text-rpm-text',
                  )}
                >
                  {yearBadgeText}
                </span>
              </div>
            ) : null}

            {hasPbev ? (
              <div className="rpm-spec-row text-xs">
                <span className="text-rpm-secondary">
                  Consumo PBEV{activePbevFuelLabel ? ` · ${activePbevFuelLabel}` : ''}
                </span>
                <span className="text-right font-mono font-medium text-rpm-text tabular-nums">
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
            ) : essentialPowertrain ? (
              <div className="rpm-spec-row text-xs">
                <span className="text-rpm-secondary">Combustível</span>
                <span className="truncate text-right font-medium text-rpm-label">
                  {essentialPowertrain}
                </span>
              </div>
            ) : null}

            {coverageMeta || vehicle.specCoverageStatus || vehicle.evidence ? (
              <div className="rpm-spec-row items-center text-xs">
                <span className="text-rpm-secondary">Cobertura</span>
                <div className="flex flex-wrap items-center justify-end gap-1.5">
                  {coverageMeta && CoverageIcon ? (
                    <Badge variant={coverageMeta.variant}>
                      <CoverageIcon className="h-3 w-3 shrink-0" aria-hidden="true" />
                      <span>{coverageMeta.label}</span>
                    </Badge>
                  ) : null}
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
            ) : null}
          </div>

          {/* Level 4: Dynamic Variant Selectors (Year / Transmission / Powertrain) */}
          {hasSelectors && activeVariant ? (
            <div
              className="space-y-2.5 border-t border-white/[0.07] pt-3"
              aria-label={`Configurar ${vehicle.manufacturer} ${displayModelTitle}`}
            >
              {yearOptions.length > 1 ? (
                <div className="flex items-center justify-between gap-2.5">
                  <span className="shrink-0 text-[11px] font-medium uppercase tracking-[0.1em] text-rpm-muted">
                    Ano
                  </span>
                  {yearOptions.length <= 5 ? (
                    <div
                      role="group"
                      aria-label={`Selecionar ano de ${displayModelTitle}`}
                      className="flex flex-wrap justify-end gap-1.5"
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
                              'min-h-[36px] sm:min-h-[32px] rounded-[8px] border px-2.5 font-mono text-xs tabular-nums transition-colors duration-[150ms] cursor-pointer',
                              isActive
                                ? 'border-rpm-ruby-light/65 bg-rpm-ruby/28 text-rpm-ruby-soft font-semibold'
                                : 'border-white/[0.1] bg-rpm-input text-rpm-secondary hover:border-white/[0.22] hover:text-rpm-text',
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
                      className="min-h-[36px] sm:min-h-[32px] rounded-[8px] border border-white/[0.12] bg-rpm-input px-2.5 font-mono text-xs text-rpm-text focus:border-rpm-ruby-text/70 focus:outline-none cursor-pointer"
                    >
                      {yearOptions.map((opt) => (
                        <option key={opt.key} value={opt.key} className="bg-rpm-surface">
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              ) : null}

              {transmissionOptions.length > 1 ? (
                <div className="flex items-center justify-between gap-2.5">
                  <span className="shrink-0 text-[11px] font-medium uppercase tracking-[0.1em] text-rpm-muted">
                    Câmbio
                  </span>
                  <div
                    role="group"
                    aria-label={`Selecionar câmbio de ${displayModelTitle}`}
                    className="flex flex-wrap justify-end gap-1.5"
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
                            'min-h-[36px] sm:min-h-[32px] rounded-[8px] border px-2.5 text-xs transition-colors duration-[150ms] cursor-pointer',
                            isActive
                              ? 'border-rpm-ruby-light/65 bg-rpm-ruby/28 text-rpm-ruby-soft font-medium'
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
                <div className="flex items-center justify-between gap-2.5">
                  <span className="shrink-0 text-[11px] font-medium uppercase tracking-[0.1em] text-rpm-muted">
                    Motor
                  </span>
                  <div
                    role="group"
                    aria-label={`Selecionar motorização de ${displayModelTitle}`}
                    className="flex flex-wrap justify-end gap-1.5"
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
                            'min-h-[36px] sm:min-h-[32px] rounded-[8px] border px-2.5 text-xs transition-colors duration-[150ms] cursor-pointer',
                            isActive
                              ? 'border-rpm-ruby-light/65 bg-rpm-ruby/28 text-rpm-ruby-soft font-medium'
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

          {/* Level 5: Clean Footer — Protagonist FIPE Quotation + Semantic Actions */}
          <div className="mt-auto space-y-3 border-t border-white/[0.08] pt-3.5">
            <div className="flex items-baseline justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[11px] text-rpm-muted">
                  Referência FIPE
                  {activeFipeRefMonth ? ` · ${activeFipeRefMonth}` : ''}
                </div>
                <div
                  className={cn(
                    'mt-0.5 font-mono tracking-[-0.03em] tabular-nums leading-tight',
                    formattedPrice
                      ? 'text-[20px] font-semibold text-rpm-text'
                      : 'text-sm font-medium text-rpm-muted',
                  )}
                  aria-label={
                    formattedPrice ? `FIPE ${formattedPrice}` : 'Sem cotação FIPE registrada'
                  }
                >
                  {formattedPrice ?? 'Sem cotação FIPE'}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {onSelectDetail ? (
                <Button
                  variant="primary"
                  size="sm"
                  className="flex-1"
                  onClick={() => onSelectDetail(activeId)}
                >
                  Ver ficha
                </Button>
              ) : (
                <ButtonLink href={resolvedDetailHref} variant="primary" size="sm" className="flex-1">
                  Ver ficha
                </ButtonLink>
              )}

              {onAddCompare ? (
                <Button
                  variant="secondary"
                  size="sm"
                  aria-label={`Comparar ${vehicle.manufacturer} ${displayModelTitle}`}
                  onClick={() => onAddCompare(activeId)}
                >
                  <Scale className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Comparar</span>
                </Button>
              ) : (
                <ButtonLink
                  href={resolvedCompareHref}
                  variant="secondary"
                  size="sm"
                  aria-label={`Comparar ${vehicle.manufacturer} ${displayModelTitle}`}
                  title="Abrir no Comparador"
                >
                  <Scale className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Comparar</span>
                </ButtonLink>
              )}

              <ButtonLink
                href={resolvedMarketHref}
                variant="ghost"
                size="icon"
                className="h-10 w-10 sm:h-9 sm:w-9 shrink-0 text-rpm-secondary hover:text-rpm-text"
                aria-label={`Ver histórico FIPE de ${vehicle.manufacturer} ${displayModelTitle}`}
                title="Histórico FIPE"
              >
                <LineChart className="h-4 w-4" aria-hidden="true" />
              </ButtonLink>
            </div>

            {hiddenModelGroups > 0 && onShowAllModelVersions ? (
              <button
                type="button"
                onClick={() => onShowAllModelVersions(vehicle.manufacturer, vehicle.model)}
                className="inline-flex min-h-[36px] sm:min-h-[32px] w-full items-center justify-center gap-1.5 rounded-[9px] text-xs font-medium text-rpm-secondary transition-colors duration-[150ms] hover:bg-white/[0.04] hover:text-rpm-ruby-text cursor-pointer"
              >
                <Layers className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  Ver todas as versões de {vehicle.model} (+{hiddenModelGroups})
                </span>
              </button>
            ) : null}
          </div>
        </div>
      </Card>
    </div>
  );
}
