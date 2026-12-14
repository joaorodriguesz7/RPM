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

  const searchItems = catalogSearchQuery.data?.data.items ?? [];
  const searchDbState = catalogSearchQuery.data?.data.databaseState ?? 'ready';

  return (
    <div
      ref={containerRef}
      className={cn(
        'relative flex flex-col justify-between gap-3 rounded-[14px] border bg-[#16191F] p-4 transition-colors duration-[170ms]',
        pickerOpen ? 'border-[#DC7387]/55' : 'border-white/[0.09]',
      )}
    >
      {/* Slot top header */}
      <div className="flex items-start justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge variant={populated ? 'ruby' : 'outline'} className="font-mono text-[10px]">
            Veículo {slot.slotIndex + 1}
          </Badge>
          {coverageMeta && CoverageIcon ? (
            <Badge variant={coverageMeta.variant} className="text-[10px]">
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
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[7px] text-[#A5A9B1] hover:bg-white/[0.08] hover:text-[#F2F1F0] cursor-pointer"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        ) : null}
      </div>

      {/* Slot body */}
      {hasIdLoading ? (
        <div className="space-y-2 py-2" role="status" aria-label={`Carregando veículo ${slot.slotIndex + 1}`}>
          <Skeleton className="h-24 w-full rounded-[10px]" />
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-5 w-40" />
          <Skeleton className="h-4 w-28" />
        </div>
      ) : populated ? (
        <div className="space-y-2.5">
          {/* Compact media preview (real licensed photo or honest unavailable frame) */}
          <div className="relative flex aspect-[16/9] w-full items-center justify-center overflow-hidden rounded-[10px] border border-white/[0.08] bg-[#101217]">
            {showPhoto && slot.photoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={slot.photoUrl}
                alt={`${slot.manufacturer} ${slot.model} ${slot.versionLabel ?? ''}`}
                loading="lazy"
                referrerPolicy="no-referrer"
                onError={() => setFailedPhotoUrl(slot.photoUrl ?? null)}
                className="h-full w-full object-cover"
              />
            ) : (
              <div className="flex flex-col items-center justify-center gap-1 px-3 text-center">
                <CameraOff className="h-4 w-4 text-[#7F848F]" aria-hidden="true" />
                <span className="text-[10px] text-[#969AA3]">Foto licenciada indisponível</span>
              </div>
            )}
          </div>
          {showPhoto && slot.photoAttribution ? (
            <p className="truncate text-[10px] text-[#969AA3]" title={slot.photoAttribution}>
              Foto: {slot.photoAttribution}
            </p>
          ) : null}

          <div className="space-y-1">
            <div className="text-[11px] uppercase tracking-[0.08em] text-[#A5A9B1]">
              {slot.manufacturer}
              {yearTag ? ` · ${yearTag}` : ''}
            </div>
            <h2 className="font-[family-name:var(--font-display)] text-base font-semibold text-[#F2F1F0] leading-snug">
              {slot.vehicleId ? (
                <Link
                  href={`/explorar/${encodeURIComponent(slot.vehicleId)}`}
                  className="hover:text-[#DC7387] transition-colors duration-[150ms]"
                >
                  {slot.model}
                </Link>
              ) : (
                slot.model
              )}
            </h2>
            <p className="truncate text-xs text-[#A5A9B1]" title={slot.versionLabel}>
              {slot.versionLabel}
            </p>
            <div className="pt-1 flex items-baseline justify-between gap-2">
              <span className="font-mono text-sm font-semibold text-[#F2F1F0] tabular-nums">
                {slot.fipePriceBrl ? formatBrlDisplay(slot.fipePriceBrl) : 'FIPE indisponível'}
              </span>
              {slot.fipeReferenceMonth ? (
                <span className="font-mono text-[10px] text-[#969AA3]">
                  Ref. {slot.fipeReferenceMonth}
                </span>
              ) : null}
            </div>
            {slot.siblingVariants && slot.siblingVariants.length > 1 && onPickVehicle ? (
              <div className="pt-1.5">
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
                  className="h-7 w-full rounded-[7px] border border-white/[0.1] bg-[#0E1014] px-2 font-mono text-[10.5px] text-[#E5E7EB] focus:border-[#DC7387]/65 focus:outline-none cursor-pointer"
                >
                  {slot.siblingVariants.map((v) => {
                    const yLabel = v.isZeroKm ? '0 km' : (v.modelYear ? String(v.modelYear) : 'N/D');
                    const extras = [v.transmissionLabel, v.powertrainLabel].filter(Boolean).join(' · ');
                    const takenElsewhere =
                      v.id !== slot.vehicleId && selectedVehicleIds.includes(v.id);
                    return (
                      <option
                        key={v.id}
                        value={v.id}
                        disabled={takenElsewhere}
                        className="bg-[#111316]"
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
        <div className="space-y-2 py-2">
          <div className="flex items-center gap-2 text-[#A5A9B1]">
            <Scale className="h-4 w-4 text-[#DC7387]" aria-hidden="true" />
            <span className="text-xs font-medium text-[#F2F1F0]">
              Escolha um veículo real
            </span>
          </div>
          <p className="text-[11px] text-[#969AA3] leading-relaxed">
            Pesquise por fabricante, modelo, versão, ano ou código FIPE para incluir nesta coluna.
          </p>
        </div>
      )}

      {/* Searchable Slot Trigger / Combobox */}
      {pickerOpen ? (
        <div className="relative space-y-1.5">
          <label htmlFor={inputId} className="sr-only">
            Buscar veículo para o slot {slot.slotIndex + 1}
          </label>
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#DC7387]"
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
              className="h-9 w-full rounded-[9px] border border-[#DC7387]/60 bg-[#0E1014] pl-8 pr-8 text-xs text-[#F2F1F0] placeholder:text-[#8E939E] focus:outline-none"
            />
            <button
              type="button"
              aria-label={`Fechar busca do slot ${slot.slotIndex + 1}`}
              onClick={() => setPickerOpen(false)}
              className="absolute right-2 top-1/2 -translate-y-1/2 inline-flex h-5 w-5 items-center justify-center rounded text-[#A5A9B1] hover:text-[#F2F1F0] cursor-pointer"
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
                <Skeleton className="h-10 w-full rounded-[8px]" />
                <Skeleton className="h-10 w-full rounded-[8px]" />
                <Skeleton className="h-10 w-full rounded-[8px]" />
              </div>
            ) : catalogSearchQuery.isError ? (
              <div className="p-2.5 space-y-2" role="alert">
                <p className="text-[11px] text-[#F27482]">{catalogSearchQuery.error.message}</p>
                <Button
                  variant="secondary"
                  size="sm"
                  className="h-7 text-[11px]"
                  onClick={() => {
                    void catalogSearchQuery.refetch();
                  }}
                >
                  <RefreshCw className="h-3 w-3" aria-hidden="true" />
                  Tentar novamente
                </Button>
              </div>
            ) : searchDbState !== 'ready' ? (
              <p className="p-2.5 text-[11px] text-[#A5A9B1]">
                {searchDbState === 'not_configured'
                  ? 'Banco PostgreSQL não conectado neste ambiente.'
                  : 'Catálogo sem versões publicadas.'}
              </p>
            ) : searchItems.length === 0 ? (
              <p className="p-2.5 text-[11px] text-[#A5A9B1]">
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
                          'flex w-full items-start justify-between gap-2 rounded-[8px] px-2.5 py-2 text-left text-xs transition-colors duration-[140ms]',
                          alreadyInOtherSlot
                            ? 'cursor-not-allowed bg-white/[0.03] text-[#7F848F]'
                            : 'cursor-pointer text-[#F2F1F0] hover:bg-white/[0.08]',
                        )}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="truncate font-medium">
                            {item.manufacturer} {item.model}{' '}
                            {optionYearTag ? (
                              <span className="font-mono text-[10px] text-[#A5A9B1]">
                                ({optionYearTag})
                              </span>
                            ) : null}
                          </div>
                          <div className="truncate text-[11px] text-[#969AA3]">
                            {item.versionName}
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                            <span className="font-mono text-[11px] text-[#E5E7EB] tabular-nums">
                              {item.latestFipePriceBrl
                                ? formatBrlDisplay(item.latestFipePriceBrl)
                                : 'Sem FIPE'}
                            </span>
                            <Badge variant={optionCoverage.variant} className="px-1.5 py-0 text-[9.5px]">
                              {optionCoverage.label}
                            </Badge>
                          </div>
                        </div>

                        {alreadyInOtherSlot ? (
                          <span className="inline-flex items-center gap-1 text-[10px] text-[#86EFAC] shrink-0 pt-0.5">
                            <Check className="h-3 w-3" aria-hidden="true" />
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
          <Search className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{populated ? 'Alterar versão' : 'Selecionar veículo'}</span>
        </Button>
      )}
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
        ? 'grid-cols-1 md:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_210px]'
        : 'grid-cols-1 md:grid-cols-2'
      : slots.length === 3
        ? canAddMore
          ? 'grid-cols-1 md:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_190px]'
          : 'grid-cols-1 md:grid-cols-3'
        : 'grid-cols-1 md:grid-cols-2 xl:grid-cols-4';

  return (
    <div className={cn('space-y-3', className)}>
      <div className={cn('grid gap-3', gridColsClass)}>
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
            className="flex min-h-[168px] flex-col items-center justify-center gap-2 rounded-[14px] border border-dashed border-white/[0.14] bg-[#111316]/70 p-4 text-center text-xs text-[#A5A9B1] transition-colors duration-[170ms] hover:border-white/[0.25] hover:text-[#F2F1F0] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          >
            <span className="flex h-9 w-9 items-center justify-center rounded-full border border-white/[0.1] bg-[#171A20]">
              <Plus className="h-4 w-4 text-[#DC7387]" aria-hidden="true" />
            </span>
            <span className="font-medium text-[#F2F1F0]">+ Adicionar veículo</span>
            <span className="text-[11px] text-[#969AA3]">Até {maxSlots} versões</span>
          </button>
        ) : null}
      </div>
    </div>
  );
}
