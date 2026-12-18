'use client';

import { useEffect, useId, useRef, useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import {
  CameraOff,
  Check,
  CheckCircle2,
  Gauge,
  Plus,
  RefreshCw,
  Scale,
  Search,
  Tag,
  X,
} from 'lucide-react';
import type {
  CatalogListResponse,
  CatalogVariantOption,
  CatalogVehicleSummary,
  CoverageTier,
} from '@/shared/api-contracts';
import { formatBrlDisplay } from '@/shared/money';
import { fetchApiJson, type ApiClientError } from '@/components/providers/query-provider';
import { Badge } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/components/ui/cn';

/**
 * Distinct per-slot visual identity for up to 4 compared vehicles
 * (Ruby, Platinum, Amber, Emerald) — aids column scanning without assigning any global winner.
 */
export interface CompareSlotAccent {
  readonly name: string;
  readonly barClass: string;
  readonly dotClass: string;
  readonly badgeClass: string;
  readonly borderActiveClass: string;
}

export const COMPARE_SLOT_ACCENTS: readonly CompareSlotAccent[] = [
  {
    name: 'Ruby',
    barClass: 'bg-rpm-ruby-light',
    dotClass: 'bg-rpm-ruby-light',
    badgeClass: 'border-rpm-ruby-light/40 bg-rpm-ruby/25 text-rpm-ruby-soft',
    borderActiveClass: 'border-rpm-ruby-light/55',
  },
  {
    name: 'Platinum',
    barClass: 'bg-rpm-label',
    dotClass: 'bg-rpm-label',
    badgeClass: 'border-white/25 bg-white/[0.08] text-rpm-text',
    borderActiveClass: 'border-white/35',
  },
  {
    name: 'Amber',
    barClass: 'bg-rpm-warning',
    dotClass: 'bg-rpm-warning',
    badgeClass: 'border-rpm-warning/35 bg-rpm-warning/15 text-rpm-warning-text',
    borderActiveClass: 'border-rpm-warning/50',
  },
  {
    name: 'Emerald',
    barClass: 'bg-rpm-verified',
    dotClass: 'bg-rpm-verified',
    badgeClass: 'border-rpm-verified/35 bg-rpm-verified/15 text-rpm-verified-text',
    borderActiveClass: 'border-rpm-verified/50',
  },
] as const;

export function getCompareSlotAccent(slotIndex: number): CompareSlotAccent {
  return COMPARE_SLOT_ACCENTS[slotIndex % COMPARE_SLOT_ACCENTS.length] ?? COMPARE_SLOT_ACCENTS[0]!;
}

const COVERAGE_META: Record<
  CoverageTier,
  { label: string; variant: 'verified' | 'ruby' | 'outline'; icon: typeof CheckCircle2 }
> = {
  curated_complete: { label: 'Ficha verificada', variant: 'verified', icon: CheckCircle2 },
  fipe_pbev: { label: 'FIPE + PBEV', variant: 'ruby', icon: Gauge },
  fipe_only: { label: 'FIPE', variant: 'outline', icon: Tag },
};

function formatYearTag(modelYear?: number | null, isZeroKm?: boolean): string {
  if (isZeroKm) {
    return modelYear ? `0 km · ${modelYear}` : '0 km';
  }
  return modelYear ? String(modelYear) : '';
}

export interface CompareSlot {
  slotIndex: number;
  vehicleId?: string;
  manufacturer?: string;
  model?: string;
  versionLabel?: string;
  modelYear?: number | null;
  isZeroKm?: boolean;
  fipePriceBrl?: string | null;
  fipeReferenceMonth?: string | null;
  coverageTier?: CoverageTier;
  photoUrl?: string | null;
  photoAttribution?: string | null;
  siblingVariants?: CatalogVariantOption[];
  isLoading?: boolean;
}

export interface CompareHeaderProps {
  slots: readonly CompareSlot[];
  maxSlots?: number;
  selectedVehicleIds?: readonly string[];
  onPickVehicle?: (slotIndex: number, vehicle: CatalogVehicleSummary) => void;
  onRemoveSlot?: (slotIndex: number) => void;
  onAddSlot?: () => void;
  className?: string;
}

interface CompareSlotCardProps {
  slot: CompareSlot;
  totalSlots: number;
  selectedVehicleIds: readonly string[];
  onPickVehicle?: (slotIndex: number, vehicle: CatalogVehicleSummary) => void;
  onRemoveSlot?: (slotIndex: number) => void;
}

function CompareSlotCard({
  slot,
  totalSlots,
  selectedVehicleIds,
  onPickVehicle,
  onRemoveSlot,
}: CompareSlotCardProps) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const [queryText, setQueryText] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [failedPhotoUrl, setFailedPhotoUrl] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listboxId = useId();
  const inputId = useId();

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(queryText.trim());
    }, 200);
    return () => window.clearTimeout(timer);
  }, [queryText]);

  useEffect(() => {
    if (!pickerOpen) return;
    function handleOutsideClick(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setPickerOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [pickerOpen]);

  const catalogSearchQuery = useQuery<CatalogListResponse, ApiClientError>({
    queryKey: ['compare-slot-catalog-search', debouncedQuery],
    enabled: pickerOpen,
    queryFn: ({ signal }) => {
      const params = new URLSearchParams({ limit: '8', sort: 'relevance' });
      if (debouncedQuery) {
        params.set('q', debouncedQuery);
      }
      return fetchApiJson<CatalogListResponse>(`/api/v1/catalog?${params.toString()}`, signal);
    },
  });

  const populated = Boolean(slot.vehicleId && slot.model);
  const hasIdLoading = Boolean(slot.vehicleId && !slot.model && slot.isLoading);
  const showPhoto = Boolean(slot.photoUrl && failedPhotoUrl !== slot.photoUrl);
  const yearTag = formatYearTag(slot.modelYear, slot.isZeroKm);
  const coverageMeta = slot.coverageTier ? COVERAGE_META[slot.coverageTier] : null;
  const CoverageIcon = coverageMeta?.icon;
  const canRemove = Boolean(onRemoveSlot && (populated || slot.vehicleId || totalSlots > 2));
  const accent = getCompareSlotAccent(slot.slotIndex);

  const searchItems = catalogSearchQuery.data?.data.items ?? [];
  const searchDbState = catalogSearchQuery.data?.data.databaseState ?? 'ready';

  return (
    <div
      ref={containerRef}
      className={cn(
        'relative flex flex-col gap-3.5 rounded-[16px] border bg-rpm-raised/90 p-4 pt-4.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] transition-[border-color,background-color] duration-[170ms] ease-[cubic-bezier(0.22,1,0.36,1)]',
        pickerOpen ? accent.borderActiveClass : 'border-white/[0.09] hover:border-white/[0.15]',
      )}
    >
      {/* Discrete per-slot top identity accent bar */}
      <span
        aria-hidden="true"
        className={cn(
          'pointer-events-none absolute inset-x-4 top-0 h-[2.5px] rounded-b-full transition-opacity duration-[170ms]',
          accent.barClass,
          populated ? 'opacity-95' : 'opacity-45',
        )}
      />

      {/* Slot top header */}
      <div className="flex items-start justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span
            className={cn(
              'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-medium whitespace-nowrap',
              populated
                ? accent.badgeClass
                : 'border-white/[0.14] bg-transparent text-rpm-secondary',
            )}
          >
            <span
              aria-hidden="true"
              className={cn('h-1.5 w-1.5 rounded-full shrink-0', accent.dotClass)}
            />
            <span>Veículo {slot.slotIndex + 1}</span>
          </span>
          {coverageMeta && CoverageIcon ? (
            <Badge variant={coverageMeta.variant} className="text-[11px]">
              <CoverageIcon className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span>{coverageMeta.label}</span>
            </Badge>
          ) : null}
        </div>

        {canRemove ? (
          <button
            type="button"
            onClick={() => onRemoveSlot?.(slot.slotIndex)}
            aria-label={
              populated
                ? `Remover ${slot.manufacturer} ${slot.model} do slot ${slot.slotIndex + 1}`
                : `Remover slot ${slot.slotIndex + 1}`
            }
            className="inline-flex h-9 w-9 sm:h-8 sm:w-8 shrink-0 items-center justify-center rounded-[8px] border border-transparent text-rpm-secondary transition-colors duration-[150ms] hover:border-white/[0.1] hover:bg-white/[0.07] hover:text-rpm-text cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        ) : null}
      </div>

      {/* Slot body */}
      {hasIdLoading ? (
        <div
          className="space-y-2.5 py-1"
          role="status"
          aria-label={`Carregando veículo ${slot.slotIndex + 1}`}
        >
          <Skeleton className="aspect-[16/10] w-full rounded-[11px]" />
          <Skeleton className="h-3.5 w-24" />
          <Skeleton className="h-5 w-40" />
          <Skeleton className="h-5 w-32" />
        </div>
      ) : populated ? (
        <div className="space-y-3">
          {/* Refined 16:10 studio photography frame with bottom vignette & discrete credit */}
          <div className="relative flex aspect-[16/10] w-full items-center justify-center overflow-hidden rounded-[11px] border border-white/[0.08] bg-rpm-inset">
            {showPhoto && slot.photoUrl ? (
              <>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={slot.photoUrl}
                  alt={`${slot.manufacturer} ${slot.model} ${slot.versionLabel ?? ''}`}
                  loading="lazy"
                  referrerPolicy="no-referrer"
                  onError={() => setFailedPhotoUrl(slot.photoUrl ?? null)}
                  className="h-full w-full object-cover"
                />
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-rpm-bg/90 via-rpm-bg/35 to-transparent"
                />
                {slot.photoAttribution ? (
                  <p
                    className="pointer-events-none absolute inset-x-2.5 bottom-1.5 truncate text-[11px] text-rpm-label/90"
                    title={slot.photoAttribution}
                  >
                    Foto: {slot.photoAttribution}
                  </p>
                ) : null}
              </>
            ) : (
              <div className="flex flex-col items-center justify-center gap-1.5 px-3 text-center">
                <CameraOff className="h-4 w-4 text-rpm-muted" aria-hidden="true" />
                <span className="text-[11px] text-rpm-muted">Foto licenciada indisponível</span>
              </div>
            )}
          </div>

          <div className="space-y-1.5">
            <div className="text-[11px] font-medium uppercase tracking-[0.09em] text-rpm-secondary">
              {slot.manufacturer}
              {yearTag ? ` · ${yearTag}` : ''}
            </div>
            <h2 className="font-[family-name:var(--font-display)] text-[17px] font-semibold tracking-[-0.02em] text-rpm-text leading-snug">
              {slot.vehicleId ? (
                <Link
                  href={`/explorar/${encodeURIComponent(slot.vehicleId)}`}
                  className="hover:text-rpm-ruby-text transition-colors duration-[150ms]"
                >
                  {slot.model}
                </Link>
              ) : (
                slot.model
              )}
            </h2>
            <p className="truncate text-xs text-rpm-secondary" title={slot.versionLabel}>
              {slot.versionLabel}
            </p>

            {/* Tabular FIPE Price Highlight */}
            <div className="pt-1.5 flex items-baseline justify-between gap-2 border-t border-white/[0.07]">
              <span className="font-mono text-base font-semibold tracking-[-0.02em] text-rpm-text tabular-nums">
                {slot.fipePriceBrl ? formatBrlDisplay(slot.fipePriceBrl) : 'FIPE indisponível'}
              </span>
              {slot.fipeReferenceMonth ? (
                <span className="font-mono text-[11px] text-rpm-muted tabular-nums">
                  Ref. {slot.fipeReferenceMonth}
                </span>
              ) : null}
            </div>

            {slot.siblingVariants && slot.siblingVariants.length > 1 && onPickVehicle ? (
              <div className="pt-1">
                <label className="sr-only" htmlFor={`compare-slot-variant-${slot.slotIndex}`}>
                  Trocar ano ou configuração de {slot.manufacturer} {slot.model}
                </label>
                <select
                  id={`compare-slot-variant-${slot.slotIndex}`}
                  aria-label={`Trocar ano ou configuração de ${slot.manufacturer} ${slot.model}`}
                  value={slot.vehicleId ?? ''}
                  onChange={(event) => {
                    const chosen = slot.siblingVariants?.find((v) => v.id === event.target.value);
                    if (!chosen) return;
                    onPickVehicle(slot.slotIndex, {
                      id: chosen.id,
                      canonicalKey: chosen.canonicalKey,
                      manufacturer: slot.manufacturer ?? '',
                      manufacturerSlug: (slot.manufacturer ?? '').toLowerCase(),
                      model: slot.model ?? '',
                      versionName: chosen.versionName,
                      modelYear: chosen.modelYear,
                      isZeroKm: chosen.isZeroKm,
                      bodyType: null,
                      fuelType: chosen.fuelType,
                      fipeCode: chosen.fipeCode,
                      latestFipePriceBrl: chosen.latestFipePriceBrl,
                      latestFipeReferenceMonth: chosen.latestFipeReferenceMonth,
                      fipeStatus: chosen.fipeStatus,
                      pbevUrbanKmL: chosen.pbevUrbanKmL,
                      pbevHighwayKmL: chosen.pbevHighwayKmL,
                      pbevEnergyMjKm: chosen.pbevEnergyMjKm,
                      pbevFuelLabel: chosen.pbevFuelLabel,
                      coverageTier: chosen.coverageTier,
                      verifiedSpecsCount: chosen.verifiedSpecsCount,
                      photoUrl: chosen.photoUrl,
                      photoAttribution: chosen.photoAttribution,
                    });
                  }}
                  className="min-h-[40px] sm:min-h-[36px] w-full rounded-[9px] border border-white/[0.11] bg-rpm-input px-2.5 font-mono text-[11px] text-rpm-text transition-colors duration-[150ms] hover:border-white/[0.2] focus:border-rpm-ruby-text/70 focus:outline-none cursor-pointer"
                >
                  {slot.siblingVariants.map((v) => {
                    const yLabel = v.isZeroKm ? '0 km' : v.modelYear ? String(v.modelYear) : 'N/D';
                    const extras = [v.transmissionLabel, v.powertrainLabel]
                      .filter(Boolean)
                      .join(' · ');
                    const takenElsewhere =
                      v.id !== slot.vehicleId && selectedVehicleIds.includes(v.id);
                    return (
                      <option
                        key={v.id}
                        value={v.id}
                        disabled={takenElsewhere}
                        className="bg-rpm-surface text-rpm-text"
                      >
                        {yLabel}
                        {extras ? ` · ${extras}` : ''}
                        {v.latestFipePriceBrl ? ` (${formatBrlDisplay(v.latestFipePriceBrl)})` : ''}
                      </option>
                    );
                  })}
                </select>
              </div>
            ) : null}
          </div>
        </div>
      ) : (
        <div className="space-y-2 py-2.5">
          <div className="flex items-center gap-2 text-rpm-secondary">
            <Scale className="h-4 w-4 text-rpm-ruby-text" aria-hidden="true" />
            <span className="text-xs font-medium text-rpm-text">Escolha um veículo real</span>
          </div>
          <p className="text-xs text-rpm-muted leading-relaxed">
            Pesquise por fabricante, modelo, versão, ano ou código FIPE para incluir nesta coluna.
          </p>
        </div>
      )}

      {/* Searchable Slot Trigger / Combobox */}
      <div className="mt-auto">
      {pickerOpen ? (
        <div className="relative space-y-1.5">
          <label htmlFor={inputId} className="sr-only">
            Buscar veículo para o slot {slot.slotIndex + 1}
          </label>
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-rpm-ruby-text"
              aria-hidden="true"
            />
            <input
              ref={inputRef}
              id={inputId}
              type="search"
              role="combobox"
              aria-autocomplete="list"
              aria-controls={listboxId}
              aria-expanded={pickerOpen}
              aria-label={`Buscar veículo para Veículo ${slot.slotIndex + 1}`}
              value={queryText}
              autoFocus
              onChange={(event) => setQueryText(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  setPickerOpen(false);
                }
              }}
              placeholder="Fabricante, modelo, versão, ano ou FIPE..."
              className="min-h-[40px] sm:min-h-[38px] w-full rounded-[9px] border border-rpm-ruby-text/65 bg-rpm-input pl-9 pr-9 text-xs text-rpm-text placeholder:text-rpm-muted focus:outline-none"
            />
            <button
              type="button"
              aria-label={`Fechar busca do slot ${slot.slotIndex + 1}`}
              onClick={() => setPickerOpen(false)}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex h-8 w-8 items-center justify-center rounded-[7px] text-rpm-secondary hover:bg-white/[0.06] hover:text-rpm-text cursor-pointer"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          <div
            id={listboxId}
            role="listbox"
            aria-label={`Resultados do catálogo para Veículo ${slot.slotIndex + 1}`}
            className="rpm-glass absolute left-0 right-0 top-[calc(100%+6px)] z-40 max-h-72 overflow-y-auto rounded-[12px] border p-1.5"
          >
            {catalogSearchQuery.isLoading ? (
              <div className="p-2 space-y-1.5" role="status" aria-label="Carregando veículos">
                <Skeleton className="h-11 w-full rounded-[8px]" />
                <Skeleton className="h-11 w-full rounded-[8px]" />
                <Skeleton className="h-11 w-full rounded-[8px]" />
              </div>
            ) : catalogSearchQuery.isError ? (
              <div className="p-2.5 space-y-2" role="alert">
                <p className="text-xs text-rpm-error">{catalogSearchQuery.error.message}</p>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    void catalogSearchQuery.refetch();
                  }}
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  Tentar novamente
                </Button>
              </div>
            ) : searchDbState !== 'ready' ? (
              <p className="p-2.5 text-xs text-rpm-secondary">
                {searchDbState === 'not_configured'
                  ? 'Banco PostgreSQL não conectado neste ambiente.'
                  : 'Catálogo sem versões publicadas.'}
              </p>
            ) : searchItems.length === 0 ? (
              <p className="p-2.5 text-xs text-rpm-secondary">
                Nenhum veículo encontrado para &ldquo;{debouncedQuery}&rdquo;.
              </p>
            ) : (
              <ul className="space-y-0.5">
                {searchItems.map((item) => {
                  const isCurrentSlot = slot.vehicleId === item.id;
                  const alreadyInOtherSlot =
                    !isCurrentSlot && selectedVehicleIds.includes(item.id);
                  const optionYearTag = formatYearTag(item.modelYear, item.isZeroKm);
                  const optionCoverage = COVERAGE_META[item.coverageTier];

                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        role="option"
                        aria-selected={isCurrentSlot}
                        disabled={alreadyInOtherSlot}
                        onClick={() => {
                          onPickVehicle?.(slot.slotIndex, item);
                          setQueryText('');
                          setPickerOpen(false);
                        }}
                        className={cn(
                          'flex min-h-[44px] w-full items-start justify-between gap-2 rounded-[8px] px-2.5 py-2 text-left text-xs transition-colors duration-[140ms]',
                          alreadyInOtherSlot
                            ? 'cursor-not-allowed bg-white/[0.03] text-rpm-muted'
                            : 'cursor-pointer text-rpm-text hover:bg-white/[0.08]',
                        )}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="truncate font-medium">
                            {item.manufacturer} {item.model}{' '}
                            {optionYearTag ? (
                              <span className="font-mono text-[11px] text-rpm-secondary">
                                ({optionYearTag})
                              </span>
                            ) : null}
                          </div>
                          <div className="truncate text-[11px] text-rpm-muted">
                            {item.versionName}
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-1.5">
                            <span className="font-mono text-[11px] text-rpm-label tabular-nums">
                              {item.latestFipePriceBrl
                                ? formatBrlDisplay(item.latestFipePriceBrl)
                                : 'Sem FIPE'}
                            </span>
                            <Badge variant={optionCoverage.variant} className="px-2 py-0 text-[11px]">
                              {optionCoverage.label}
                            </Badge>
                          </div>
                        </div>

                        {alreadyInOtherSlot ? (
                          <span className="inline-flex items-center gap-1 text-[11px] text-rpm-verified-text shrink-0 pt-0.5">
                            <Check className="h-3.5 w-3.5" aria-hidden="true" />
                            Selecionado
                          </span>
                        ) : null}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      ) : (
        <Button
          variant={populated ? 'ghost' : 'secondary'}
          size="sm"
          onClick={() => {
            setPickerOpen(true);
            setQueryText('');
          }}
          className="w-full"
        >
          <Search className="h-3.5 w-3.5 text-rpm-ruby-text" aria-hidden="true" />
          <span>{populated ? 'Alterar versão' : 'Selecionar veículo'}</span>
        </Button>
      )}
      </div>
    </div>
  );
}

export function CompareHeader({
  slots,
  maxSlots = 4,
  selectedVehicleIds = [],
  onPickVehicle,
  onRemoveSlot,
  onAddSlot,
  className,
}: CompareHeaderProps) {
  const canAddMore = slots.length < maxSlots;

  const gridColsClass =
    slots.length === 2
      ? canAddMore
        ? 'grid-cols-1 md:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_216px]'
        : 'grid-cols-1 md:grid-cols-2'
      : slots.length === 3
        ? canAddMore
          ? 'grid-cols-1 md:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_196px]'
          : 'grid-cols-1 md:grid-cols-3'
        : 'grid-cols-1 md:grid-cols-2 xl:grid-cols-4';

  return (
    <div className={cn('space-y-3', className)}>
      <div className={cn('grid gap-3.5', gridColsClass)}>
        {slots.map((slot) => (
          <CompareSlotCard
            key={slot.slotIndex}
            slot={slot}
            totalSlots={slots.length}
            selectedVehicleIds={selectedVehicleIds}
            onPickVehicle={onPickVehicle}
            onRemoveSlot={onRemoveSlot}
          />
        ))}

        {canAddMore ? (
          <button
            type="button"
            disabled={!onAddSlot}
            onClick={() => onAddSlot?.()}
            className="group flex min-h-[180px] flex-col items-center justify-center gap-2.5 rounded-[16px] border border-dashed border-white/[0.14] bg-rpm-inset/60 p-4 text-center text-xs text-rpm-secondary transition-[border-color,background-color,color] duration-[170ms] ease-[cubic-bezier(0.22,1,0.36,1)] hover:border-rpm-ruby-light/45 hover:bg-rpm-surface/90 hover:text-rpm-text disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          >
            <span className="flex h-10 w-10 items-center justify-center rounded-full border border-white/[0.1] bg-rpm-raised transition-colors duration-[170ms] group-hover:border-rpm-ruby-light/45 group-hover:bg-rpm-ruby/20">
              <Plus className="h-4 w-4 text-rpm-ruby-text" aria-hidden="true" />
            </span>
            <span className="font-medium text-rpm-text">+ Adicionar veículo</span>
            <span className="text-[11px] text-rpm-muted">Até {maxSlots} versões</span>
          </button>
        ) : null}
      </div>
    </div>
  );
}
