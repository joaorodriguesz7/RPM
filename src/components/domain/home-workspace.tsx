'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  Box,
  Calculator,
  CarFront,
  Check,
  CheckCircle2,
  Compass,
  Gauge,
  Heart,
  LineChart,
  Minus,
  RefreshCw,
  Scale,
  Search,
  ShieldCheck,
  Tag,
  TrendingDown,
  UserRound,
  X,
} from 'lucide-react';
import type {
  CatalogListResponse,
  CatalogVehicleSummary,
  CoverageTier,
  HealthCheckResponse,
  MarketRankingMetric,
  MarketRankingsResponse,
} from '@/shared/api-contracts';
import { formatBrlDisplay, formatPercentDisplay, toDecimal } from '@/shared/money';
import { resolveHomologated3dAsset } from '@/engine3d/asset-manifest';
import { fetchApiJson, type ApiClientError } from '@/components/providers/query-provider';
import { useAuth } from '@/components/providers/auth-provider';
import { Badge, SectionEyebrow } from '@/components/ui/card';
import { Button, ButtonLink } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { EmptyState, ErrorState } from '@/components/ui/states';
import { cn } from '@/components/ui/cn';
import { AutomotivePhotoFrame, HorizontalDiscoveryRail } from './automotive-stage';

type HomeRadarMetric = Extract<
  MarketRankingMetric,
  'top_depreciation' | 'top_appreciation' | 'highest_price'
>;

const HOME_RADAR_OPTIONS: readonly { value: HomeRadarMetric; label: string }[] = [
  { value: 'top_depreciation', label: 'Maior queda' },
  { value: 'top_appreciation', label: 'Maior alta' },
  { value: 'highest_price', label: 'Maior preço' },
] as const;

const COVERAGE_META: Record<
  CoverageTier,
  { label: string; variant: 'verified' | 'ruby' | 'outline'; icon: typeof CheckCircle2 }
> = {
  curated_complete: { label: 'Ficha verificada', variant: 'verified', icon: CheckCircle2 },
  fipe_pbev: { label: 'FIPE + PBEV', variant: 'ruby', icon: Gauge },
  fipe_only: { label: 'FIPE', variant: 'outline', icon: Tag },
};

function formatIntegerPtBr(value: number): string {
  return new Intl.NumberFormat('pt-BR').format(value);
}

function formatYearTag(item: Pick<CatalogVehicleSummary, 'isZeroKm' | 'modelYear'>): string {
  if (item.isZeroKm) {
    return item.modelYear ? `0 km · ${item.modelYear}` : '0 km';
  }
  return item.modelYear ? String(item.modelYear) : '';
}

function formatKmL(value: string): string {
  return value.replace('.', ',');
}

function formatPbevShort(item: CatalogVehicleSummary): string | null {
  const normalized = `${item.pbevFuelLabel ?? ''} ${item.fuelType}`
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '');
  const unit = normalized.includes('eletric') || normalized.includes('electric') ? 'km/le' : 'km/l';

  if (item.pbevUrbanKmL && item.pbevHighwayKmL) {
    return `${formatKmL(item.pbevUrbanKmL)} / ${formatKmL(item.pbevHighwayKmL)} ${unit}`;
  }
  if (item.pbevUrbanKmL) {
    return `${formatKmL(item.pbevUrbanKmL)} ${unit}`;
  }
  if (item.pbevEnergyMjKm) {
    return `${formatKmL(item.pbevEnergyMjKm)} MJ/km`;
  }
  return null;
}

function getDeltaDirection(value: string | null | undefined): 'up' | 'down' | 'flat' {
  if (!value) return 'flat';
  try {
    const decimal = toDecimal(value);
    if (decimal.isPositive() && !decimal.isZero()) return 'up';
    if (decimal.isNegative()) return 'down';
    return 'flat';
  } catch {
    return 'flat';
  }
}

function formatSignedPercent(value: string): string {
  const dir = getDeltaDirection(value);
  const formatted = formatPercentDisplay(value, 2);
  if (dir === 'up' && !formatted.startsWith('+')) {
    return `+${formatted}`;
  }
  return formatted;
}

function extractFirstName(name?: string | null, email?: string | null): string {
  const trimmed = name?.trim();
  if (trimmed) {
    return trimmed.split(/\s+/)[0] ?? trimmed;
  }
  if (email) {
    return email.split('@')[0] ?? 'Motorista';
  }
  return 'Motorista';
}

/**
 * Centered Protagonist Automotive Search Pill with live Liquid Glass preview
 * and native Enter submission to /explorar?q=... (zero fetch on mount).
 */
function HeroSearchSpotlight() {
  const [queryText, setQueryText] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [focused, setFocused] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const suppressNextFocusOpenRef = useRef(false);
  const resultsRegionId = useId();

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(queryText.trim());
    }, 220);
    return () => window.clearTimeout(timer);
  }, [queryText]);

  useEffect(() => {
    function handleOutside(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setFocused(false);
      }
    }
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const canSearch = focused && debouncedQuery.length >= 2;

  const liveSearchQuery = useQuery<CatalogListResponse, ApiClientError>({
    queryKey: ['home-spotlight-search', debouncedQuery],
    enabled: canSearch,
    queryFn: ({ signal }) => {
      const params = new URLSearchParams({
        q: debouncedQuery,
        limit: '6',
        sort: 'relevance',
      });
      return fetchApiJson<CatalogListResponse>(`/api/v1/catalog?${params.toString()}`, signal);
    },
  });

  const liveItems = liveSearchQuery.data?.data.items ?? [];
  const databaseState = liveSearchQuery.data?.data.databaseState ?? 'ready';
  const trimmedQuery = queryText.trim();

  return (
    <div
      ref={containerRef}
      onBlur={(event) => {
        if (!containerRef.current?.contains(event.relatedTarget as Node | null)) {
          setFocused(false);
        }
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && focused) {
          setFocused(false);
          if (document.activeElement !== inputRef.current) {
            suppressNextFocusOpenRef.current = true;
            inputRef.current?.focus();
          }
        }
      }}
      className="rpm-reveal-2 relative mx-auto w-full max-w-2xl"
    >
      <form
        action="/explorar"
        method="get"
        role="search"
        aria-label="Pesquisar veículos no catálogo RPM"
        className="rpm-search-spotlight flex min-h-[56px] items-center gap-2 pl-5 pr-2"
      >
        <Search className="h-4 w-4 shrink-0 text-rpm-secondary" aria-hidden="true" />
        <input
          ref={inputRef}
          type="search"
          name="q"
          role="combobox"
          aria-autocomplete="list"
          value={queryText}
          onFocus={() => {
            if (suppressNextFocusOpenRef.current) {
              suppressNextFocusOpenRef.current = false;
              return;
            }
            setFocused(true);
          }}
          onChange={(event) => {
            setQueryText(event.target.value);
            setFocused(true);
          }}
          placeholder="Buscar modelo, fabricante, versão ou código FIPE (ex.: Corolla, Civic, 208)..."
          aria-label="Buscar veículo real no catálogo RPM"
          aria-expanded={canSearch}
          aria-controls={canSearch ? resultsRegionId : undefined}
          autoComplete="off"
          className="min-h-[52px] w-full bg-transparent text-sm text-rpm-text placeholder:text-rpm-muted focus:outline-none"
        />

        {queryText ? (
          <button
            type="button"
            onClick={() => {
              setQueryText('');
              setDebouncedQuery('');
            }}
            aria-label="Limpar busca"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-rpm-secondary transition-colors duration-[150ms] hover:bg-white/[0.08] hover:text-rpm-text cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        ) : null}

        <button
          type="submit"
          aria-label="Buscar no catálogo"
          className="rpm-btn-ruby inline-flex min-h-[42px] shrink-0 items-center gap-1.5 rounded-full px-4 text-xs font-medium transition-[transform,box-shadow,border-color] duration-[170ms] ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.975] cursor-pointer"
        >
          <span className="hidden sm:inline">Buscar</span>
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </form>

      {/* Selective Liquid Glass Live Results Popover */}
      {canSearch ? (
        <div
          id={resultsRegionId}
          role="region"
          aria-live="polite"
          aria-label="Resultados rápidos do catálogo"
          className="rpm-glass absolute left-0 right-0 top-[calc(100%+10px)] z-40 overflow-hidden rounded-[18px] border p-2 text-left"
        >
          {liveSearchQuery.isLoading ? (
            <div className="space-y-2 p-2" role="status" aria-label="Consultando catálogo">
              <Skeleton className="h-14 w-full rounded-[12px]" />
              <Skeleton className="h-14 w-full rounded-[12px]" />
              <Skeleton className="h-14 w-full rounded-[12px]" />
            </div>
          ) : liveSearchQuery.isError ? (
            <div className="flex items-center justify-between gap-3 p-3" role="alert">
              <p className="text-xs text-rpm-error">{liveSearchQuery.error.message}</p>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  void liveSearchQuery.refetch();
                }}
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                Tentar novamente
              </Button>
            </div>
          ) : databaseState !== 'ready' ? (
            <p className="p-3 text-xs text-rpm-secondary">
              Catálogo aguardando conexão ativa para resultados ao vivo.
            </p>
          ) : liveItems.length === 0 ? (
            <p className="p-3 text-xs text-rpm-secondary">
              Nenhuma versão encontrada para &ldquo;{debouncedQuery}&rdquo;.
            </p>
          ) : (
            <div className="space-y-1">
              <ul className="divide-y divide-white/[0.06]">
                {liveItems.map((item) => {
                  const yearTag = formatYearTag(item);
                  return (
                    <li key={item.id}>
                      <Link
                        href={`/explorar/${encodeURIComponent(item.id)}`}
                        onClick={() => setFocused(false)}
                        className="group flex min-h-[56px] items-center gap-3 rounded-[12px] px-2.5 py-2 transition-colors duration-[140ms] hover:bg-white/[0.07]"
                      >
                        <div className="h-11 w-16 shrink-0 overflow-hidden rounded-[8px] border border-white/[0.08] bg-rpm-inset">
                          {item.photoUrl ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={item.photoUrl}
                              alt={`${item.manufacturer} ${item.model}`}
                              loading="lazy"
                              referrerPolicy="no-referrer"
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center font-mono text-[11px] uppercase text-rpm-muted">
                              {item.manufacturer.slice(0, 3)}
                            </div>
                          )}
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate font-[family-name:var(--font-display)] text-sm font-medium text-rpm-text group-hover:text-rpm-ruby-soft">
                              {item.manufacturer} {item.model}
                            </span>
                            {yearTag ? (
                              <span className="shrink-0 font-mono text-[11px] text-rpm-secondary tabular-nums">
                                {yearTag}
                              </span>
                            ) : null}
                          </div>
                          <p className="truncate text-xs text-rpm-muted">{item.versionName}</p>
                        </div>

                        <div className="shrink-0 text-right font-mono text-xs font-semibold text-rpm-text tabular-nums">
                          {item.latestFipePriceBrl
                            ? formatBrlDisplay(item.latestFipePriceBrl)
                            : '—'}
                        </div>
                      </Link>
                    </li>
                  );
                })}
              </ul>

              {trimmedQuery ? (
                <div className="border-t border-white/[0.08] pt-1.5">
                  <Link
                    href={`/explorar?q=${encodeURIComponent(trimmedQuery)}`}
                    onClick={() => setFocused(false)}
                    className="flex min-h-[40px] items-center justify-between rounded-[10px] px-3 text-xs font-medium text-rpm-ruby-text transition-colors duration-[140ms] hover:bg-white/[0.05] hover:text-rpm-ruby-soft"
                  >
                    <span>Ver todos os resultados para &ldquo;{trimmedQuery}&rdquo;</span>
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                </div>
              ) : null}
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}

interface QuickCompareSlotPickerProps {
  slotLabel: string;
  placeholder: string;
  selected: CatalogVehicleSummary | null;
  excludedVehicleId: string | null;
  onSelect: (vehicle: CatalogVehicleSummary) => void;
  onClear: () => void;
}

function QuickCompareSlotPicker({
  slotLabel,
  placeholder,
  selected,
  excludedVehicleId,
  onSelect,
  onClear,
}: QuickCompareSlotPickerProps) {
  const [queryText, setQueryText] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const listboxId = useId();
  const inputId = useId();

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(queryText.trim());
    }, 200);
    return () => window.clearTimeout(timer);
  }, [queryText]);

  useEffect(() => {
    function handleOutside(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const searchQuery = useQuery<CatalogListResponse, ApiClientError>({
    queryKey: ['home-quick-compare-search', debouncedQuery],
    enabled: open,
    queryFn: ({ signal }) => {
      const params = new URLSearchParams({ limit: '6', sort: 'relevance' });
      if (debouncedQuery) {
        params.set('q', debouncedQuery);
      }
      return fetchApiJson<CatalogListResponse>(`/api/v1/catalog?${params.toString()}`, signal);
    },
  });

  const items = searchQuery.data?.data.items ?? [];
  const databaseState = searchQuery.data?.data.databaseState ?? 'ready';

  if (selected) {
    const yearTag = formatYearTag(selected);
    const coverage = COVERAGE_META[selected.coverageTier];
    return (
      <div className="rounded-[12px] border border-rpm-ruby-light/40 bg-rpm-input px-3.5 py-2.5">
        <div className="flex items-start justify-between gap-2.5">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] uppercase tracking-[0.1em] text-rpm-secondary">
              <span>{slotLabel}</span>
              <span aria-hidden="true">·</span>
              <span>{selected.manufacturer}</span>
              {yearTag ? <span className="font-mono">{yearTag}</span> : null}
            </div>
            <div className="mt-0.5 truncate text-[13px] font-semibold text-rpm-text">
              {selected.model} — {selected.versionName}
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
              <span className="font-mono font-medium text-rpm-text tabular-nums">
                {selected.latestFipePriceBrl
                  ? formatBrlDisplay(selected.latestFipePriceBrl)
                  : 'FIPE indisponível'}
              </span>
              <Badge variant={coverage.variant}>{coverage.label}</Badge>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              onClear();
              setQueryText('');
              setOpen(true);
            }}
            aria-label={`Remover ${slotLabel} (${selected.manufacturer} ${selected.model})`}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[9px] text-rpm-secondary transition-colors duration-[150ms] hover:bg-white/[0.08] hover:text-rpm-text cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div ref={containerRef} className="relative">
      <label htmlFor={inputId} className="sr-only">
        {slotLabel}
      </label>
      <div className="relative">
        <Search
          className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-rpm-secondary"
          aria-hidden="true"
        />
        <input
          id={inputId}
          type="search"
          role="combobox"
          aria-autocomplete="list"
          aria-controls={listboxId}
          aria-expanded={open}
          value={queryText}
          onFocus={() => setOpen(true)}
          onChange={(event) => {
            setQueryText(event.target.value);
            setOpen(true);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              setOpen(false);
            }
          }}
          placeholder={placeholder}
          className="rpm-input pl-10 pr-3.5 text-xs sm:text-[13px]"
        />
      </div>

      {open ? (
        <div
          id={listboxId}
          role="listbox"
          aria-label={`Opções para ${slotLabel}`}
          className="rpm-glass absolute left-0 right-0 top-[calc(100%+6px)] z-30 max-h-68 overflow-y-auto rounded-[12px] border p-1.5"
        >
          {searchQuery.isLoading ? (
            <div className="space-y-1.5 p-2" role="status" aria-label="Buscando veículos">
              <Skeleton className="h-10 w-full rounded-[8px]" />
              <Skeleton className="h-10 w-full rounded-[8px]" />
            </div>
          ) : searchQuery.isError ? (
            <div className="space-y-2 p-2.5" role="alert">
              <p className="text-xs text-rpm-error">{searchQuery.error.message}</p>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  void searchQuery.refetch();
                }}
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                Tentar novamente
              </Button>
            </div>
          ) : databaseState !== 'ready' ? (
            <p className="p-2.5 text-xs text-rpm-secondary">
              {databaseState === 'not_configured'
                ? 'Catálogo indisponível sem conexão com banco PostgreSQL.'
                : 'Catálogo ainda sem versões publicadas.'}
            </p>
          ) : items.length === 0 ? (
            <p className="p-2.5 text-xs text-rpm-secondary">
              Nenhum veículo encontrado para &ldquo;{debouncedQuery}&rdquo;.
            </p>
          ) : (
            <ul className="space-y-0.5">
              {items.map((item) => {
                const isExcluded = excludedVehicleId === item.id;
                const yearTag = formatYearTag(item);
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      role="option"
                      aria-selected={false}
                      disabled={isExcluded}
                      onClick={() => {
                        onSelect(item);
                        setQueryText('');
                        setOpen(false);
                      }}
                      className={cn(
                        'flex min-h-[44px] w-full items-center justify-between gap-2.5 rounded-[8px] px-3 py-2 text-left text-xs transition-colors duration-[140ms]',
                        isExcluded
                          ? 'cursor-not-allowed bg-white/[0.03] text-rpm-muted'
                          : 'cursor-pointer text-rpm-text hover:bg-white/[0.08]',
                      )}
                    >
                      <div className="min-w-0">
                        <div className="truncate font-medium">
                          {item.manufacturer} {item.model}{' '}
                          {yearTag ? (
                            <span className="font-mono text-[11px] text-rpm-secondary">
                              ({yearTag})
                            </span>
                          ) : null}
                        </div>
                        <div className="truncate text-[11px] text-rpm-muted">
                          {item.versionName}
                          {item.latestFipePriceBrl
                            ? ` · ${formatBrlDisplay(item.latestFipePriceBrl)}`
                            : ''}
                        </div>
                      </div>
                      {isExcluded ? (
                        <span className="inline-flex shrink-0 items-center gap-1 text-[11px] text-rpm-verified-text">
                          <Check className="h-3.5 w-3.5" aria-hidden="true" />
                          No outro slot
                        </span>
                      ) : (
                        <Scale className="h-3.5 w-3.5 shrink-0 text-rpm-ruby-text" aria-hidden="true" />
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      ) : null}
    </div>
  );
}

interface DiscoveryRailCardProps {
  item: CatalogVehicleSummary;
  showAttribution: boolean;
}

function DiscoveryRailCard({ item, showAttribution }: DiscoveryRailCardProps) {
  const { favoriteVersionIds, togglingFavoriteId, toggleFavorite } = useAuth();
  const [photoFailed, setPhotoFailed] = useState(false);

  const coverage = COVERAGE_META[item.coverageTier];
  const CoverageIcon = coverage.icon;
  const yearTag = formatYearTag(item);
  const pbevSummary = formatPbevShort(item);
  const detailHref = `/explorar/${encodeURIComponent(item.id)}`;
  const isFavorited = favoriteVersionIds.has(item.id);
  const isToggling = togglingFavoriteId === item.id;

  const eligible3d = useMemo(
    () =>
      resolveHomologated3dAsset({
        manufacturer: item.manufacturer,
        model: item.model,
        versionName: item.versionName,
        modelYear: item.modelYear,
      }),
    [item.manufacturer, item.model, item.versionName, item.modelYear],
  );

  const subtitleMeta = [item.manufacturer, item.generationLabel ?? yearTag]
    .filter(Boolean)
    .join(' · ');

  return (
    <article className="rpm-card-automotive group flex min-w-[290px] sm:min-w-[330px] max-w-[344px] flex-shrink-0 snap-start flex-col rounded-[18px] border border-white/[0.09] bg-rpm-surface shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
      {/* Breakout Studio Photography — zero badges cluttering the car */}
      <div className="px-3.5">
        <Link
          href={detailHref}
          aria-label={`Ver ficha técnica de ${item.manufacturer} ${item.model}`}
          className="block w-full"
        >
          <AutomotivePhotoFrame
            src={item.photoUrl}
            alt={`${item.manufacturer} ${item.model} ${item.versionName}`}
            manufacturer={item.manufacturer}
            aspect="16/10"
            breakout
            onImageError={() => setPhotoFailed(true)}
          />
        </Link>
        <p
          className="mt-2 min-h-[16px] truncate px-1 text-[11px] text-rpm-muted"
          title={
            showAttribution && item.photoUrl && !photoFailed && item.photoAttribution
              ? item.photoAttribution
              : undefined
          }
          aria-hidden={
            !(showAttribution && item.photoUrl && !photoFailed && item.photoAttribution)
              ? true
              : undefined
          }
        >
          {showAttribution && item.photoUrl && !photoFailed && item.photoAttribution
            ? `Foto: ${item.photoAttribution}`
            : '\u00A0'}
        </p>
      </div>

      {/* Card Body */}
      <div className="flex flex-1 flex-col gap-3.5 px-5 pt-4 pb-5">
        {/* Title + Favorite Heart */}
        <div className="flex items-start justify-between gap-2.5">
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-1.5 text-xs text-rpm-secondary">
              <span className="truncate">{subtitleMeta}</span>
              {eligible3d ? (
                <span
                  title="Modelo 3D homologado disponível na ficha"
                  className="inline-flex items-center gap-1 rounded-full border border-rpm-ruby-light/35 bg-rpm-ruby/20 px-2 py-0.5 font-mono text-[11px] font-semibold text-rpm-ruby-soft"
                >
                  <Box className="h-3 w-3 shrink-0" aria-hidden="true" />
                  <span>3D</span>
                </span>
              ) : null}
            </div>
            <h3 className="truncate font-[family-name:var(--font-display)] text-[19px] font-medium tracking-[-0.025em] text-rpm-text leading-snug">
              <Link
                href={detailHref}
                className="transition-colors duration-[150ms] hover:text-rpm-ruby-text"
              >
                {item.model}
              </Link>
            </h3>
            <p className="truncate text-xs text-rpm-muted" title={item.versionName}>
              {item.versionName}
            </p>
          </div>

          <button
            type="button"
            disabled={isToggling}
            aria-pressed={isFavorited}
            aria-label={
              isFavorited
                ? `Remover ${item.manufacturer} ${item.model} dos favoritos`
                : `Salvar ${item.manufacturer} ${item.model} nos favoritos`
            }
            onClick={() => void toggleFavorite(item.id)}
            className={cn(
              'inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border cursor-pointer',
              'transition-[background-color,border-color,color,transform,opacity] duration-[170ms] ease-[cubic-bezier(0.22,1,0.36,1)]',
              'active:scale-[0.9] disabled:opacity-55',
              isFavorited
                ? 'border-rpm-ruby-text/60 bg-rpm-ruby/22 text-rpm-ruby-text'
                : 'border-white/[0.1] bg-rpm-inset/75 text-rpm-secondary hover:border-rpm-ruby-text/50 hover:text-rpm-text',
            )}
          >
            <Heart
              className={cn(
                'h-[17px] w-[17px] transition-transform duration-[220ms] ease-[cubic-bezier(0.34,1.36,0.64,1)]',
                isFavorited && 'fill-rpm-ruby-text text-rpm-ruby-text scale-[1.08]',
              )}
              aria-hidden="true"
            />
          </button>
        </div>

        {/* 3 Calm Specification Rows (.rpm-spec-row) */}
        <div className="border-t border-white/[0.07] pt-1">
          <div className="rpm-spec-row text-xs">
            <span className="text-rpm-secondary">Ano</span>
            <span className="font-mono font-medium text-rpm-text tabular-nums">
              {yearTag || 'N/D'}
            </span>
          </div>
          <div className="rpm-spec-row text-xs">
            <span className="text-rpm-secondary">
              {pbevSummary ? 'Consumo PBEV' : 'Combustível'}
            </span>
            <span className="truncate text-right font-mono font-medium text-rpm-text tabular-nums">
              {pbevSummary ?? item.fuelType}
            </span>
          </div>
          <div className="rpm-spec-row items-center text-xs">
            <span className="text-rpm-secondary">Cobertura</span>
            <span className="inline-flex items-center gap-1.5 font-medium text-rpm-label">
              <CoverageIcon className="h-3.5 w-3.5 text-rpm-ruby-text shrink-0" aria-hidden="true" />
              <span>{coverage.label}</span>
            </span>
          </div>
        </div>

        {/* Clean Showroom Footer */}
        <div className="mt-auto flex items-baseline justify-between gap-3 border-t border-white/[0.08] pt-3.5">
          <div>
            <div className="text-[11px] text-rpm-muted">Referência FIPE</div>
            <div className="font-mono text-lg font-semibold tracking-[-0.025em] text-rpm-text tabular-nums">
              {item.latestFipePriceBrl ? formatBrlDisplay(item.latestFipePriceBrl) : '—'}
            </div>
          </div>
          <Link
            href={detailHref}
            className="inline-flex min-h-[36px] items-center gap-1 rounded-[8px] px-2 text-xs font-medium text-rpm-ruby-text transition-colors duration-[150ms] hover:bg-white/[0.04] hover:text-rpm-ruby-soft"
          >
            <span>Ver ficha</span>
            <ArrowRight
              className="h-3.5 w-3.5 transition-transform duration-[170ms] group-hover:translate-x-0.5"
              aria-hidden="true"
            />
          </Link>
        </div>
      </div>
    </article>
  );
}

export interface HomeWorkspaceProps {
  initialCatalog?: CatalogListResponse;
  initialRankings?: MarketRankingsResponse;
  initialHealth?: HealthCheckResponse;
}

export function HomeWorkspace({
  initialCatalog,
  initialRankings,
  initialHealth,
}: HomeWorkspaceProps = {}) {
  const { user, authenticated, favoriteVersionIds, openAuthDialog } = useAuth();
  const [radarMetric, setRadarMetric] = useState<HomeRadarMetric>('top_depreciation');
  const [quickVehicle1, setQuickVehicle1] = useState<CatalogVehicleSummary | null>(null);
  const [quickVehicle2, setQuickVehicle2] = useState<CatalogVehicleSummary | null>(null);
  const [failedHeroPhotoUrl, setFailedHeroPhotoUrl] = useState<string | null>(null);

  const featuredCatalogQuery = useQuery<CatalogListResponse, ApiClientError>({
    queryKey: ['home-featured-catalog'],
    initialData: initialCatalog,
    staleTime: initialCatalog ? 60_000 : undefined,
    queryFn: ({ signal }) =>
      fetchApiJson<CatalogListResponse>('/api/v1/catalog?limit=4&sort=relevance&view=curated', signal),
  });

  const radarMatchesInitial = radarMetric === 'top_depreciation' && Boolean(initialRankings);
  const radarRankingsQuery = useQuery<MarketRankingsResponse, ApiClientError>({
    queryKey: ['home-market-radar', radarMetric],
    initialData: radarMatchesInitial ? initialRankings : undefined,
    staleTime: radarMatchesInitial ? 60_000 : undefined,
    queryFn: ({ signal }) =>
      fetchApiJson<MarketRankingsResponse>(
        `/api/v1/market/rankings?metric=${radarMetric}&period=1y&limit=5`,
        signal,
      ),
  });

  const healthQuery = useQuery<HealthCheckResponse, ApiClientError>({
    queryKey: ['home-health'],
    initialData: initialHealth,
    staleTime: initialHealth ? 60_000 : undefined,
    queryFn: ({ signal }) => fetchApiJson<HealthCheckResponse>('/api/v1/health', signal),
  });

  const healthDb = healthQuery.data?.database;
  const healthDegraded =
    healthQuery.data?.status === 'degraded' ||
    Boolean(healthQuery.data?.databaseConfigured && healthDb && !healthDb.reachable);
  const featuredData = featuredCatalogQuery.data?.data;
  const featuredItems = featuredData?.items ?? [];
  const rankingsData = radarRankingsQuery.data?.data;
  const rankingItems = rankingsData?.items ?? [];

  const latestRefMonth =
    healthDb?.latestReferenceMonth ??
    featuredCatalogQuery.data?.meta.latestReferenceMonth ??
    rankingsData?.universe.referenceMonth ??
    null;

  const activeVersionsCount =
    typeof healthDb?.activeVersionsCount === 'number'
      ? healthDb.activeVersionsCount
      : featuredData?.databaseState === 'ready'
        ? featuredData.pagination.totalMatched
        : null;

  const withFipeCount =
    typeof healthDb?.withFipeCount === 'number' ? healthDb.withFipeCount : null;

  const withCuratedSpecsCount =
    typeof healthDb?.withCuratedSpecsCount === 'number' ? healthDb.withCuratedSpecsCount : null;

  const withPbevCount =
    typeof healthDb?.withPbevCount === 'number' ? healthDb.withPbevCount : null;

  // Select flagship spotlight vehicle with verified photo (preferring curated complete specs)
  const heroVehicle =
    featuredItems.find(
      (item) =>
        item.coverageTier === 'curated_complete' &&
        Boolean(item.photoUrl) &&
        item.photoUrl !== failedHeroPhotoUrl,
    ) ??
    featuredItems.find(
      (item) => Boolean(item.photoUrl) && item.photoUrl !== failedHeroPhotoUrl,
    ) ??
    null;

  const heroYearTag = heroVehicle ? formatYearTag(heroVehicle) : '';
  const heroCoverage = heroVehicle ? COVERAGE_META[heroVehicle.coverageTier] : null;
  const heroPbev = heroVehicle ? formatPbevShort(heroVehicle) : null;
  const heroEligible3d = heroVehicle
    ? resolveHomologated3dAsset({
        manufacturer: heroVehicle.manufacturer,
        model: heroVehicle.model,
        versionName: heroVehicle.versionName,
        modelYear: heroVehicle.modelYear,
      })
    : null;

  const bothCompareSelected = Boolean(quickVehicle1 && quickVehicle2);
  const compareTargetHref =
    quickVehicle1 && quickVehicle2
      ? `/comparar?v=${encodeURIComponent(quickVehicle1.id)}&v=${encodeURIComponent(quickVehicle2.id)}`
      : quickVehicle1
        ? `/comparar?v=${encodeURIComponent(quickVehicle1.id)}`
        : quickVehicle2
          ? `/comparar?v=${encodeURIComponent(quickVehicle2.id)}`
          : '/comparar';

  return (
    <div className="space-y-12 sm:space-y-16">
      {/* 1. Centered Monumental Editorial Opening (Above the Fold) */}
      <section
        aria-label="Destaque editorial RPM"
        className="mx-auto max-w-4xl space-y-6 pt-3 sm:pt-7 text-center"
      >
        <div className="inline-flex flex-wrap items-center justify-center gap-2.5 text-[11px]">
          <span className="font-mono font-medium uppercase tracking-[0.2em] text-rpm-ruby-soft">
            RPM · Inteligência Automotiva Brasil
          </span>
          {latestRefMonth ? (
            <>
              <span aria-hidden="true" className="hidden sm:inline text-white/25">
                ·
              </span>
              <span className="font-mono text-rpm-secondary">FIPE {latestRefMonth}</span>
            </>
          ) : null}
        </div>

        <div className="space-y-3.5">
          <h1 className="rpm-reveal font-[family-name:var(--font-display)] text-4xl sm:text-6xl lg:text-[72px] font-medium leading-[1.02] tracking-[-0.045em] text-rpm-text">
            Inteligência sobre rodas.
          </h1>
          <p className="rpm-reveal-1 mx-auto max-w-2xl text-sm sm:text-base leading-relaxed text-rpm-secondary">
            Versões reais do mercado brasileiro com histórico FIPE, eficiência oficial Inmetro PBEV
            e especificações verificadas — sem anúncios.
          </p>
        </div>

        {/* Centered Protagonist Search Spotlight */}
        <HeroSearchSpotlight />

        {/* Quiet Direct-Access Shortcuts & Honest Personalization Line */}
        <div className="space-y-4 pt-1">
          <nav
            aria-label="Atalhos rápidos RPM"
            className="flex flex-wrap items-center justify-center gap-2"
          >
            <ButtonLink href="/explorar" variant="secondary" size="sm" className="rounded-full px-4">
              <Compass className="h-3.5 w-3.5 text-rpm-ruby-text" aria-hidden="true" />
              <span>Explorar catálogo</span>
            </ButtonLink>
            <ButtonLink href="/comparar" variant="ghost" size="sm" className="rounded-full px-4">
              <Scale className="h-3.5 w-3.5 text-rpm-ruby-text" aria-hidden="true" />
              <span>Comparar</span>
            </ButtonLink>
            <ButtonLink href="/mercado" variant="ghost" size="sm" className="rounded-full px-4">
              <LineChart className="h-3.5 w-3.5 text-rpm-ruby-text" aria-hidden="true" />
              <span>Mercado FIPE</span>
            </ButtonLink>
            <ButtonLink href="/simuladores" variant="ghost" size="sm" className="rounded-full px-4">
              <Calculator className="h-3.5 w-3.5 text-rpm-ruby-text" aria-hidden="true" />
              <span>Simuladores</span>
            </ButtonLink>
            <ButtonLink href="/garagem" variant="ghost" size="sm" className="rounded-full px-4">
              <CarFront className="h-3.5 w-3.5 text-rpm-secondary" aria-hidden="true" />
              <span>Minha garagem</span>
            </ButtonLink>
          </nav>

          <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-xs text-rpm-secondary">
            {authenticated && user ? (
              <>
                <span className="inline-flex items-center gap-1.5 text-rpm-label">
                  <UserRound className="h-3.5 w-3.5 text-rpm-ruby-text" aria-hidden="true" />
                  <span>
                    Olá,{' '}
                    <strong className="font-semibold text-rpm-text">
                      {extractFirstName(user.name, user.email)}
                    </strong>
                  </span>
                </span>
                <span aria-hidden="true" className="text-white/20">
                  ·
                </span>
                <Link
                  href="/garagem"
                  className="inline-flex min-h-[32px] items-center gap-1.5 text-rpm-label transition-colors duration-[150ms] hover:text-rpm-ruby-soft"
                >
                  <Heart className="h-3.5 w-3.5 text-rpm-ruby-text" aria-hidden="true" />
                  <span>
                    Favoritos
                    {favoriteVersionIds.size > 0
                      ? ` (${formatIntegerPtBr(favoriteVersionIds.size)})`
                      : ''}
                  </span>
                </Link>
              </>
            ) : (
              <>
                <span className="inline-flex items-center gap-1.5">
                  <ShieldCheck className="h-3.5 w-3.5 text-rpm-verified shrink-0" aria-hidden="true" />
                  <span>Consulta pública aberta · procedência auditável</span>
                </span>
                <button
                  type="button"
                  onClick={() => openAuthDialog('login')}
                  className="inline-flex min-h-[32px] items-center gap-1 rounded-[8px] px-2 font-medium text-rpm-ruby-text transition-colors duration-[150ms] hover:bg-white/[0.04] hover:text-rpm-ruby-soft cursor-pointer"
                >
                  <span>Sincronizar favoritos</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </>
            )}
          </div>
        </div>
      </section>

      {/* 2. Horizontal Discovery Rail #1 — "Destaques do catálogo" (Visible on Initial Fold) */}
      {featuredCatalogQuery.isLoading ? (
        <section aria-label="Destaques do catálogo" className="space-y-4">
          <div className="space-y-1.5">
            <Skeleton className="h-3 w-32" />
            <Skeleton className="h-7 w-64" />
          </div>
          <div
            className="flex gap-5 overflow-hidden pt-8"
            role="status"
            aria-label="Carregando catálogo em destaque"
          >
            {Array.from({ length: 4 }).map((_, idx) => (
              <div
                key={idx}
                className="min-w-[290px] sm:min-w-[330px] space-y-4 rounded-[18px] border border-white/[0.08] bg-rpm-surface px-5 pb-5"
              >
                <Skeleton className="-mt-8 aspect-[16/10] w-full rounded-[14px]" />
                <Skeleton className="h-5 w-40" />
                <Skeleton className="h-14 w-full" />
                <Skeleton className="h-6 w-28" />
              </div>
            ))}
          </div>
        </section>
      ) : featuredCatalogQuery.isError ? (
        <ErrorState
          title="Não foi possível carregar os destaques do catálogo"
          message={featuredCatalogQuery.error.message}
          requestId={featuredCatalogQuery.error.requestId}
          onRetry={() => {
            void featuredCatalogQuery.refetch();
          }}
        />
      ) : !featuredData || featuredData.databaseState !== 'ready' || featuredItems.length === 0 ? (
        <EmptyState
          compact
          eyebrow="Showroom curado"
          title="Nenhum veículo publicado no catálogo"
          description="Assim que a base FIPE estiver disponível, as versões aparecerão aqui com acesso direto à ficha técnica."
          icon={<Search className="h-4 w-4 text-rpm-ruby-text" aria-hidden="true" />}
          action={
            <ButtonLink href="/explorar" variant="secondary" size="sm">
              Abrir Explorar
            </ButtonLink>
          }
        />
      ) : (
        <HorizontalDiscoveryRail
          eyebrow="Showroom curado"
          title="Destaques do catálogo"
          ariaLabel="Destaques do catálogo"
          action={
            <ButtonLink href="/explorar" variant="ghost" size="sm" className="rounded-full">
              <span>Ver todos</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </ButtonLink>
          }
        >
          {featuredItems.map((item) => (
            <DiscoveryRailCard
              key={item.id}
              item={item}
              showAttribution={!heroVehicle || item.id !== heroVehicle.id}
            />
          ))}
        </HorizontalDiscoveryRail>
      )}

      {/* 3. Monumental "Em destaque" Asymmetric Studio Band (80K Ferr Studio Featured Band) */}
      {heroVehicle && heroVehicle.photoUrl ? (
        <section
          aria-label="Veículo em destaque no estúdio RPM"
          className="rpm-detail-stage relative overflow-hidden rounded-[22px] border border-white/[0.1] p-6 sm:p-8 lg:p-10"
        >
          <div aria-hidden="true" className="rpm-hero-rim" />

          <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:items-center lg:gap-10">
            {/* Editorial Left Column */}
            <div className="space-y-5 lg:col-span-5">
              <div className="flex flex-wrap items-center gap-2">
                <SectionEyebrow className="text-rpm-ruby-soft">Em destaque</SectionEyebrow>
                {heroCoverage ? (
                  <Badge variant={heroCoverage.variant}>{heroCoverage.label}</Badge>
                ) : null}
                {heroEligible3d ? (
                  <Badge variant="ruby">
                    <Box className="h-3 w-3" aria-hidden="true" />
                    <span>3D disponível</span>
                  </Badge>
                ) : null}
              </div>

              <div className="space-y-1.5">
                <h2 className="font-[family-name:var(--font-display)] text-3xl sm:text-[40px] font-medium leading-[1.06] tracking-[-0.035em] text-rpm-text">
                  {`${heroVehicle.manufacturer} ${heroVehicle.model}`}
                </h2>
                <p className="text-sm leading-relaxed text-rpm-secondary">
                  {heroVehicle.versionName}
                </p>
              </div>

              {/* 4 Calm Spec Rows (.rpm-spec-row) */}
              <div className="border-t border-white/[0.08] pt-1">
                <div className="rpm-spec-row text-xs">
                  <span className="text-rpm-secondary">Ano-modelo</span>
                  <span className="font-mono font-medium text-rpm-text tabular-nums">
                    {heroYearTag || 'N/D'}
                  </span>
                </div>
                <div className="rpm-spec-row text-xs">
                  <span className="text-rpm-secondary">Carroceria</span>
                  <span className="font-medium text-rpm-text">
                    {heroVehicle.bodyType ?? 'Não informada'}
                  </span>
                </div>
                <div className="rpm-spec-row text-xs">
                  <span className="text-rpm-secondary">Combustível</span>
                  <span className="font-medium text-rpm-text">{heroVehicle.fuelType}</span>
                </div>
                <div className="rpm-spec-row text-xs">
                  <span className="text-rpm-secondary">
                    {heroPbev ? 'Consumo PBEV' : 'Código FIPE'}
                  </span>
                  <span className="font-mono font-medium text-rpm-text tabular-nums">
                    {heroPbev ?? heroVehicle.fipeCode ?? '—'}
                  </span>
                </div>
              </div>

              {/* Protagonist FIPE Quotation */}
              <div className="space-y-1 pt-1">
                <div className="text-[11px] uppercase tracking-[0.12em] text-rpm-muted">
                  Referência FIPE
                  {heroVehicle.latestFipeReferenceMonth
                    ? ` · ${heroVehicle.latestFipeReferenceMonth}`
                    : ''}
                </div>
                <div className="font-mono text-2xl sm:text-[28px] font-semibold tracking-[-0.03em] text-rpm-text tabular-nums leading-none">
                  {heroVehicle.latestFipePriceBrl
                    ? formatBrlDisplay(heroVehicle.latestFipePriceBrl)
                    : '—'}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                <ButtonLink
                  href={`/explorar/${encodeURIComponent(heroVehicle.id)}`}
                  variant="primary"
                  size="md"
                  className="rounded-full px-5"
                >
                  <span>Explorar ficha</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </ButtonLink>
                <ButtonLink
                  href={`/comparar?v=${encodeURIComponent(heroVehicle.id)}`}
                  variant="secondary"
                  size="md"
                  className="rounded-full px-5"
                >
                  <Scale className="h-4 w-4" aria-hidden="true" />
                  <span>Comparar</span>
                </ButtonLink>
              </div>
            </div>

            {/* Studio Turntable Photography Right Column */}
            <div className="space-y-2 lg:col-span-7">
              <Link
                href={`/explorar/${encodeURIComponent(heroVehicle.id)}`}
                aria-label={`Inspecionar ficha técnica de ${heroVehicle.manufacturer} ${heroVehicle.model}`}
                className="group block"
              >
                <AutomotivePhotoFrame
                  src={heroVehicle.photoUrl}
                  alt={`Destaque de estúdio: ${heroVehicle.manufacturer} ${heroVehicle.model}`}
                  manufacturer={heroVehicle.manufacturer}
                  aspect="16/9"
                  showTurntable
                  onImageError={() => setFailedHeroPhotoUrl(heroVehicle.photoUrl)}
                />
              </Link>
              {heroVehicle.photoAttribution ? (
                <p
                  className="truncate text-right text-[11px] text-rpm-muted"
                  title={heroVehicle.photoAttribution}
                >
                  Foto: {heroVehicle.photoAttribution}
                </p>
              ) : null}
            </div>
          </div>
        </section>
      ) : null}

      {/* 4. Market Radar FIPE (12 Months) — Open Minimalist Financial List */}
      <section aria-label="Radar de mercado FIPE" className="border-t border-white/[0.09] pt-8 space-y-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="space-y-1">
            <SectionEyebrow>Mercado FIPE · 12 meses</SectionEyebrow>
            <h2 className="font-[family-name:var(--font-display)] text-2xl sm:text-[28px] font-medium tracking-[-0.03em] text-rpm-text leading-[1.15]">
              Radar de mercado
            </h2>
            <p className="text-xs text-rpm-secondary">
              {rankingsData?.universe.baselineMonth && rankingsData.universe.referenceMonth
                ? `Variações FIPE reais (${rankingsData.universe.baselineMonth} → ${rankingsData.universe.referenceMonth})`
                : rankingsData?.universe.referenceMonth
                  ? `Cotações FIPE vigentes · Ref. ${rankingsData.universe.referenceMonth}`
                  : 'Variações reais da Tabela FIPE com mês de referência explícito.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div
              role="group"
              aria-label="Critério do radar de mercado"
              className="inline-flex items-center gap-1 rounded-full border border-white/[0.09] bg-rpm-inset p-1"
            >
              {HOME_RADAR_OPTIONS.map((option) => {
                const active = radarMetric === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setRadarMetric(option.value)}
                    className={cn(
                      'min-h-[38px] sm:min-h-[34px] rounded-full px-3.5 text-xs font-medium cursor-pointer transition-colors duration-[150ms]',
                      active
                        ? 'bg-rpm-ruby/35 text-rpm-ruby-soft'
                        : 'text-rpm-secondary hover:text-rpm-text',
                    )}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>

            <ButtonLink href="/mercado" variant="ghost" size="sm" className="rounded-full">
              <span>Ver mercado</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </ButtonLink>
          </div>
        </div>

        {radarRankingsQuery.isLoading ? (
          <div
            className="min-h-[290px] space-y-2.5"
            role="status"
            aria-label="Carregando radar de mercado"
          >
            {Array.from({ length: 5 }).map((_, idx) => (
              <Skeleton key={idx} className="h-[58px] w-full rounded-[10px]" />
            ))}
          </div>
        ) : radarRankingsQuery.isError ? (
          <ErrorState
            title="Não foi possível carregar o radar de mercado"
            message={radarRankingsQuery.error.message}
            requestId={radarRankingsQuery.error.requestId}
            onRetry={() => {
              void radarRankingsQuery.refetch();
            }}
          />
        ) : !rankingsData || rankingsData.databaseState !== 'ready' || rankingItems.length === 0 ? (
          <EmptyState
            compact
            eyebrow="Radar FIPE"
            title="Sem veículos elegíveis para este critério"
            description={
              rankingsData?.universe.methodologyNote ??
              'O radar exibe exclusivamente variações observadas na Tabela FIPE no período selecionado.'
            }
            icon={<TrendingDown className="h-4 w-4 text-rpm-ruby-text" aria-hidden="true" />}
            action={
              <ButtonLink href="/mercado" variant="secondary" size="sm">
                Abrir painel Mercado FIPE
              </ButtonLink>
            }
          />
        ) : (
          <div className="space-y-3.5">
            <ul className="divide-y divide-white/[0.07]" role="list">
              {rankingItems.slice(0, 5).map((item) => {
                const dir = getDeltaDirection(item.percentChange);
                const DirIcon =
                  dir === 'up' ? ArrowUpRight : dir === 'down' ? ArrowDownRight : Minus;
                const dirColor =
                  dir === 'up'
                    ? 'text-rpm-verified'
                    : dir === 'down'
                      ? 'text-rpm-error'
                      : 'text-rpm-secondary';

                return (
                  <li key={`${item.vehicleId}-${item.rank}`}>
                    <Link
                      href={`/mercado?v=${encodeURIComponent(item.vehicleId)}`}
                      className="group flex min-h-[60px] items-center justify-between gap-4 rounded-[12px] px-3 py-3.5 -mx-3 transition-colors duration-[150ms] hover:bg-white/[0.035]"
                    >
                      <div className="flex min-w-0 items-center gap-3.5">
                        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-white/[0.09] bg-rpm-surface font-mono text-xs font-medium text-rpm-secondary tabular-nums">
                          {item.rank}
                        </span>
                        <div className="min-w-0">
                          <div className="truncate text-sm font-medium text-rpm-text transition-colors duration-[150ms] group-hover:text-rpm-ruby-soft">
                            {item.identityLabel}
                          </div>
                          <div className="font-mono text-[11px] text-rpm-muted">
                            {item.fipeCode ? `FIPE ${item.fipeCode} · ` : ''}
                            Ref. {item.referenceMonth}
                          </div>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-4 text-right font-mono tabular-nums">
                        <div>
                          <div className="text-sm font-semibold text-rpm-text">
                            {formatBrlDisplay(item.currentPriceBrl)}
                          </div>
                          {item.percentChange ? (
                            <div
                              className={cn(
                                'inline-flex items-center justify-end gap-0.5 text-xs font-semibold',
                                dirColor,
                              )}
                            >
                              <DirIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                              <span>{formatSignedPercent(item.percentChange)}</span>
                            </div>
                          ) : null}
                        </div>
                        <ArrowRight
                          className="h-4 w-4 text-rpm-muted transition-transform duration-[150ms] group-hover:translate-x-0.5 group-hover:text-rpm-text"
                          aria-hidden="true"
                        />
                      </div>
                    </Link>
                  </li>
                );
              })}
            </ul>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.07] pt-3 text-[11px] text-rpm-muted">
              <span>
                Avaliados:{' '}
                <strong className="font-mono text-rpm-label">
                  {formatIntegerPtBr(rankingsData.universe.evaluatedCount)}
                </strong>{' '}
                de{' '}
                <strong className="font-mono text-rpm-label">
                  {formatIntegerPtBr(rankingsData.universe.totalActiveCatalogCount)}
                </strong>{' '}
                versões ativas ({rankingsData.universe.coveragePercent}% cobertura)
              </span>
              <span>Referência média FIPE · BRL</span>
            </div>
          </div>
        )}
      </section>

      {/* 5. Quick Comparator — Open Editorial Strip (No heavy nested boxes) */}
      <section aria-label="Comparador rápido" className="border-t border-white/[0.09] pt-8">
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-end">
          <div className="space-y-1.5 lg:col-span-3">
            <SectionEyebrow>Comparador rápido</SectionEyebrow>
            <h2 className="font-[family-name:var(--font-display)] text-2xl font-medium tracking-[-0.03em] text-rpm-text leading-[1.15]">
              Lado a lado, sem ruído.
            </h2>
            <p className="text-xs leading-relaxed text-rpm-secondary">
              Cruze FIPE, consumo PBEV, ficha técnica e custos de 2 versões reais.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:col-span-6">
            <QuickCompareSlotPicker
              slotLabel="Veículo 1"
              placeholder="Veículo 1 (ex.: Corolla)"
              selected={quickVehicle1}
              excludedVehicleId={quickVehicle2?.id ?? null}
              onSelect={setQuickVehicle1}
              onClear={() => setQuickVehicle1(null)}
            />
            <QuickCompareSlotPicker
              slotLabel="Veículo 2"
              placeholder="Veículo 2 (ex.: Civic)"
              selected={quickVehicle2}
              excludedVehicleId={quickVehicle1?.id ?? null}
              onSelect={setQuickVehicle2}
              onClear={() => setQuickVehicle2(null)}
            />
          </div>

          <div className="flex flex-col gap-2 sm:flex-row lg:col-span-3 lg:flex-col">
            {bothCompareSelected ? (
              <ButtonLink
                href={compareTargetHref}
                variant="primary"
                size="md"
                className="w-full rounded-full"
              >
                <span>Comparar agora</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </ButtonLink>
            ) : (
              <Button variant="primary" size="md" className="w-full rounded-full" disabled>
                <span>Comparar agora</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Button>
            )}
            <ButtonLink
              href={compareTargetHref}
              variant="ghost"
              size="sm"
              className="w-full rounded-full"
            >
              <span>Abrir comparador completo</span>
              <ArrowRight className="h-3.5 w-3.5 text-rpm-ruby-text" aria-hidden="true" />
            </ButtonLink>
          </div>
        </div>
      </section>

      {/* 6. Secondary Editorial Data Transparency Band (Strict HTML5 <dl> with DT/DD only) */}
      <section aria-label="Panorama da plataforma" className="border-t border-white/[0.09] pt-8 space-y-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <SectionEyebrow>Transparência e cobertura da base</SectionEyebrow>
            <p className="mt-1 text-xs text-rpm-secondary">
              Cada camada informa sua cobertura real separadamente — catálogo FIPE, medições Inmetro
              PBEV e fichas técnicas enriquecidas com fonte primária.
            </p>
          </div>
          {latestRefMonth ? (
            <span className="font-mono text-xs text-rpm-muted">FIPE ref. {latestRefMonth}</span>
          ) : null}
        </div>

        {healthQuery.isLoading && !featuredData ? (
          <div
            className="grid grid-cols-1 gap-4 sm:grid-cols-3"
            role="status"
            aria-label="Carregando telemetria da plataforma"
          >
            <Skeleton className="h-[68px] w-full rounded-[12px]" />
            <Skeleton className="h-[68px] w-full rounded-[12px]" />
            <Skeleton className="h-[68px] w-full rounded-[12px]" />
          </div>
        ) : healthQuery.isError && featuredCatalogQuery.isError ? (
          <ErrorState
            title="Não foi possível consultar a telemetria da base"
            message={healthQuery.error.message}
            requestId={healthQuery.error.requestId}
            onRetry={() => {
              void healthQuery.refetch();
              void featuredCatalogQuery.refetch();
            }}
          />
        ) : healthDegraded ? (
          <ErrorState
            title="Base de dados temporariamente indisponível"
            message="Não foi possível confirmar os contadores reais do catálogo no PostgreSQL neste instante. Nenhum número zerado ou fictício está sendo exibido."
            onRetry={() => {
              void healthQuery.refetch();
              void featuredCatalogQuery.refetch();
              void radarRankingsQuery.refetch();
            }}
          />
        ) : (
          <dl className="grid grid-cols-1 gap-6 sm:grid-cols-3 sm:divide-x sm:divide-white/[0.08]">
            <div className="space-y-1 sm:pr-6">
              <dt className="text-[11px] font-medium uppercase tracking-[0.12em] text-rpm-muted">
                Versões no catálogo
              </dt>
              <dd className="font-mono text-2xl font-semibold tracking-[-0.03em] text-rpm-text tabular-nums">
                {activeVersionsCount !== null ? formatIntegerPtBr(activeVersionsCount) : '—'}
              </dd>
              <dd className="text-xs text-rpm-secondary">Total de versões ativas indexadas</dd>
            </div>

            <div className="space-y-1 sm:px-6">
              <dt className="text-[11px] font-medium uppercase tracking-[0.12em] text-rpm-muted">
                Com cotação FIPE
              </dt>
              <dd className="font-mono text-2xl font-semibold tracking-[-0.03em] text-rpm-text tabular-nums">
                {withFipeCount !== null ? formatIntegerPtBr(withFipeCount) : '—'}
              </dd>
              <dd className="text-xs text-rpm-secondary">
                {latestRefMonth ? `Referência vigente ${latestRefMonth}` : 'Série mensal em BRL'}
              </dd>
            </div>

            <div className="space-y-1 sm:pl-6">
              <dt className="text-[11px] font-medium uppercase tracking-[0.12em] text-rpm-ruby-text">
                Ficha técnica enriquecida
              </dt>
              <dd className="font-mono text-2xl font-semibold tracking-[-0.03em] text-rpm-text tabular-nums">
                {withCuratedSpecsCount !== null ? formatIntegerPtBr(withCuratedSpecsCount) : '—'}
              </dd>
              <dd className="text-xs text-rpm-secondary">
                {withPbevCount !== null && withPbevCount > 0
                  ? `${formatIntegerPtBr(withPbevCount)} com consumo PBEV`
                  : 'Atributos técnicos verificados'}
              </dd>
            </div>
          </dl>
        )}
      </section>

      {/* Discreet Platform Transparency Footer */}
      <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.08] pt-5 text-xs text-rpm-muted">
        <span>
          <strong className="font-medium text-rpm-ruby-text">
            RPM · Inteligência sobre rodas.
          </strong>{' '}
          Plataforma pessoal, não comercial, sem anúncios ou ofertas de venda.
        </span>
        <span>Referência FIPE, Inmetro PBEV e simuladores determinísticos em BRL.</span>
      </footer>
    </div>
  );
}
