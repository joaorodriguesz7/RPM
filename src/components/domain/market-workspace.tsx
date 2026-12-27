'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useQueries, useQuery } from '@tanstack/react-query';
import {
  ArrowDownRight,
  ArrowUpRight,
  Calculator,
  Check,
  Database,
  Info,
  LineChart,
  Minus,
  Plus,
  RefreshCw,
  Scale,
  Search,
  TrendingUp,
  X,
} from 'lucide-react';
import type {
  CatalogListResponse,
  CatalogVariantOption,
  CatalogVehicleSummary,
  MarketHistoryResponse,
  MarketHistorySeries,
  MarketPeriod,
  MarketRankingMetric,
  MarketRankingPeriod,
  MarketRankingsResponse,
  VehicleDetailResponse,
} from '@/shared/api-contracts';
import { formatBrlDisplay, formatPercentDisplay, toDecimal } from '@/shared/money';
import { fetchApiJson, type ApiClientError } from '@/components/providers/query-provider';
import { FIPE_SERIES_COLORS, MarketEchartsLazy } from '@/components/market/market-echarts-lazy';
import { Badge, Card, SectionEyebrow } from '@/components/ui/card';
import { Button, ButtonLink } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { EmptyState, ErrorState, StaleState } from '@/components/ui/states';
import { cn } from '@/components/ui/cn';
import type { MetricDeltaDirection } from './metric-card';
import { PeriodSelector, type MarketPeriodKey, type PeriodOption } from './period-selector';
import { ProvenancePopover } from './provenance-popover';
import {
  formatVariantYearKey,
  formatVariantYearLabel,
  selectMatchingVariant,
} from './vehicle-card';

const MAX_COMPARE_SERIES = 4;

const MARKET_PERIOD_OPTIONS: readonly PeriodOption[] = [
  { value: '6m', label: '6 meses' },
  { value: '1a', label: '1 ano' },
  { value: '3a', label: '3 anos' },
  { value: '5a', label: '5 anos' },
  { value: 'max', label: 'Máximo disponível' },
] as const;

const PERIOD_DESCRIPTION: Record<MarketPeriod, string> = {
  '6m': 'últimos 6 meses',
  '1y': 'último 1 ano',
  '3y': 'últimos 3 anos',
  '5y': 'últimos 5 anos',
  max: 'máximo disponível',
};

const RANKING_METRIC_OPTIONS: readonly { value: MarketRankingMetric; label: string }[] = [
  { value: 'top_appreciation', label: 'Maior valorização' },
  { value: 'top_depreciation', label: 'Maior desvalorização' },
  { value: 'highest_price', label: 'Maior valor FIPE' },
  { value: 'lowest_price', label: 'Menor valor FIPE' },
] as const;

const RANKING_PERIOD_OPTIONS: readonly { value: MarketRankingPeriod; label: string }[] = [
  { value: '1m', label: '1m' },
  { value: '6m', label: '6m' },
  { value: '1y', label: '1a' },
] as const;

function apiPeriodToSelectorKey(period: MarketPeriod): MarketPeriodKey {
  switch (period) {
    case '1y':
      return '1a';
    case '3y':
      return '3a';
    case '5y':
      return '5a';
    case '6m':
      return '6m';
    case 'max':
      return 'max';
  }
}

function selectorKeyToApiPeriod(key: MarketPeriodKey): MarketPeriod {
  switch (key) {
    case '1a':
      return '1y';
    case '3a':
      return '3y';
    case '5a':
      return '5y';
    case '6m':
      return '6m';
    case 'max':
      return 'max';
  }
}

function parseApiPeriod(raw: string | null): MarketPeriod {
  if (!raw) return '1y';
  if (raw === '6m' || raw === '1y' || raw === '3y' || raw === '5y' || raw === 'max') {
    return raw;
  }
  if (raw === '1a') return '1y';
  if (raw === '3a') return '3y';
  if (raw === '5a') return '5y';
  return '1y';
}

function parseSelectedIds(raw: string | null): string[] {
  if (!raw) return [];
  const unique: string[] = [];
  for (const token of raw.split(',')) {
    const trimmed = token.trim();
    if (trimmed && !unique.includes(trimmed) && unique.length < MAX_COMPARE_SERIES) {
      unique.push(trimmed);
    }
  }
  return unique;
}

function formatIntegerPtBr(value: number): string {
  return new Intl.NumberFormat('pt-BR').format(value);
}

function getDeltaDirection(value: string | null | undefined): MetricDeltaDirection {
  if (!value) return 'flat';
  try {
    const d = toDecimal(value);
    if (d.isPositive() && !d.isZero()) return 'up';
    if (d.isNegative()) return 'down';
    return 'flat';
  } catch {
    return 'flat';
  }
}

function formatSignedPercent(value: string): string {
  const direction = getDeltaDirection(value);
  const formatted = formatPercentDisplay(value, 2);
  if (direction === 'up' && !formatted.startsWith('+')) {
    return `+${formatted}`;
  }
  return formatted;
}

function formatSignedBrl(value: string): string {
  const direction = getDeltaDirection(value);
  const formatted = formatBrlDisplay(value);
  if (direction === 'up' && !formatted.startsWith('+')) {
    return `+${formatted}`;
  }
  return formatted;
}

function formatVehicleSummaryLabel(item: CatalogVehicleSummary): string {
  const yearTag = item.isZeroKm ? '0 km' : item.modelYear ? String(item.modelYear) : '';
  return `${item.manufacturer} ${item.model} ${item.versionName}${yearTag ? ` (${yearTag})` : ''}`;
}

export function MarketWorkspace() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const initialIds = useMemo(() => parseSelectedIds(searchParams.get('v')), [searchParams]);
  const initialPeriod = useMemo(() => parseApiPeriod(searchParams.get('period')), [searchParams]);

  const [selectedIds, setSelectedIds] = useState<string[]>(initialIds);
  const [period, setPeriod] = useState<MarketPeriod>(initialPeriod);
  const [rankingMetric, setRankingMetric] = useState<MarketRankingMetric>('top_appreciation');
  const [rankingPeriod, setRankingPeriod] = useState<MarketRankingPeriod>('1y');

  const [pickerInput, setPickerInput] = useState('');
  const [debouncedPickerQuery, setDebouncedPickerQuery] = useState('');
  const [pickerOpen, setPickerOpen] = useState(false);
  const [knownLabels, setKnownLabels] = useState<Record<string, string>>({});

  const pickerContainerRef = useRef<HTMLDivElement | null>(null);
  const pickerListboxId = useId();
  const isFirstUrlSync = useRef(true);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedPickerQuery(pickerInput.trim());
    }, 250);
    return () => window.clearTimeout(timer);
  }, [pickerInput]);

  useEffect(() => {
    function handleOutsideClick(event: MouseEvent) {
      if (
        pickerContainerRef.current &&
        !pickerContainerRef.current.contains(event.target as Node)
      ) {
        setPickerOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  // Sync selected vehicles + period -> shareable URL (?v=id1,id2&period=1y)
  useEffect(() => {
    if (isFirstUrlSync.current) {
      isFirstUrlSync.current = false;
      return;
    }
    const nextParams = new URLSearchParams();
    if (selectedIds.length > 0) {
      nextParams.set('v', selectedIds.join(','));
    }
    if (period !== '1y' || selectedIds.length > 0) {
      nextParams.set('period', period);
    }
    const nextQuery = nextParams.toString();
    const currentQuery = searchParams.toString();
    if (nextQuery !== currentQuery) {
      const target = nextQuery ? `${pathname}?${nextQuery}` : pathname;
      router.replace(target, { scroll: false });
    }
  }, [pathname, period, router, searchParams, selectedIds]);

  // 1. Real Catalog Picker Query (curated relevance order)
  const catalogPickerQuery = useQuery<CatalogListResponse, ApiClientError>({
    queryKey: ['market-catalog-picker', debouncedPickerQuery],
    queryFn: ({ signal }) => {
      const params = new URLSearchParams({ limit: '10', sort: 'relevance' });
      if (debouncedPickerQuery) {
        params.set('q', debouncedPickerQuery);
      }
      return fetchApiJson<CatalogListResponse>(`/api/v1/catalog?${params.toString()}`, signal);
    },
  });

  // 1b. Primary Vehicle Sibling Variants (allows switching Year/Gearbox/Engine right inside /mercado)
  const primaryVehicleId = selectedIds[0] ?? null;
  const primaryDetailQuery = useQuery<VehicleDetailResponse, ApiClientError>({
    queryKey: ['market-primary-siblings', primaryVehicleId],
    enabled: Boolean(primaryVehicleId),
    retry: false,
    queryFn: ({ signal }) =>
      fetchApiJson<VehicleDetailResponse>(
        `/api/v1/vehicles/${encodeURIComponent(primaryVehicleId!)}`,
        signal,
      ),
  });

  const primarySiblings = useMemo(
    () => primaryDetailQuery.data?.data.siblingVariants ?? [],
    [primaryDetailQuery.data?.data.siblingVariants],
  );
  const currentPrimarySibling: CatalogVariantOption | null = useMemo(() => {
    if (!primaryVehicleId || primarySiblings.length === 0) return null;
    return primarySiblings.find((v) => v.id === primaryVehicleId) ?? primarySiblings[0] ?? null;
  }, [primaryVehicleId, primarySiblings]);

  const primaryYearOptions = useMemo(() => {
    const seen = new Map<string, string>();
    for (const v of primarySiblings) {
      const key = formatVariantYearKey(v);
      if (!seen.has(key)) seen.set(key, formatVariantYearLabel(v));
    }
    return Array.from(seen.entries()).map(([key, label]) => ({ key, label }));
  }, [primarySiblings]);

  const primaryTxOptions = useMemo(() => {
    const cats = new Map<'manual' | 'automatic', string>();
    for (const v of primarySiblings) {
      if (v.transmissionCategory && !cats.has(v.transmissionCategory)) {
        cats.set(
          v.transmissionCategory,
          v.transmissionCategory === 'manual' ? 'Manual' : (v.transmissionLabel ?? 'Automático'),
        );
      }
    }
    if (!cats.has('manual') || !cats.has('automatic')) return [];
    return [
      { category: 'manual' as const, label: 'Manual' },
      { category: 'automatic' as const, label: cats.get('automatic') ?? 'Automático' },
    ];
  }, [primarySiblings]);

  const primaryPowerOptions = useMemo(() => {
    const unique = Array.from(
      new Set(
        primarySiblings
          .map((v) => v.powertrainLabel)
          .filter((label): label is string => Boolean(label)),
      ),
    );
    return unique.length > 1 ? unique : [];
  }, [primarySiblings]);

  function replacePrimaryVariant(nextVariant: CatalogVariantOption) {
    if (!nextVariant.id || nextVariant.id === primaryVehicleId) return;
    setSelectedIds((prev) => {
      if (prev.length === 0) return [nextVariant.id];
      const rest = prev.slice(1).filter((id) => id !== nextVariant.id);
      return [nextVariant.id, ...rest];
    });
  }

  // 2. Multi-Series History Queries (1 primary + up to 3 comparisons = 4 series max)
  const historyQueries = useQueries({
    queries: selectedIds.map((vehicleId) => ({
      queryKey: ['market-history', vehicleId, period] as const,
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        fetchApiJson<MarketHistoryResponse>(
          `/api/v1/market/${encodeURIComponent(vehicleId)}/history?period=${period}`,
          signal,
        ),
    })),
  });

  // 3. Rankings Query
  const rankingsQuery = useQuery<MarketRankingsResponse, ApiClientError>({
    queryKey: ['market-rankings', rankingMetric, rankingPeriod],
    queryFn: ({ signal }) =>
      fetchApiJson<MarketRankingsResponse>(
        `/api/v1/market/rankings?metric=${rankingMetric}&period=${rankingPeriod}&limit=10`,
        signal,
      ),
  });

  const pickerDatabaseState = catalogPickerQuery.data?.data.databaseState;
  const rankingsDatabaseState = rankingsQuery.data?.data.databaseState;
  const primaryHistoryData = historyQueries[0]?.data;
  const primaryHistoryState = primaryHistoryData?.data.databaseState;

  const effectiveDatabaseState: 'ready' | 'empty' | 'not_configured' =
    primaryHistoryState ?? rankingsDatabaseState ?? pickerDatabaseState ?? 'ready';

  const loadedSeries = useMemo<MarketHistorySeries[]>(() => {
    const result: MarketHistorySeries[] = [];
    for (const q of historyQueries) {
      const series = q.data?.data.series;
      if (series) {
        result.push(series);
      }
    }
    return result;
  }, [historyQueries]);

  const primarySeries = primaryHistoryData?.data.series ?? null;
  const anyHistoryLoading = historyQueries.some((q) => q.isLoading);
  const firstHistoryError = historyQueries.find((q) => q.isError)?.error as
    | ApiClientError
    | undefined;

  const isAnyStale =
    historyQueries.some((q) => q.data?.meta.stale) ||
    Boolean(rankingsQuery.data?.meta.stale) ||
    Boolean(catalogPickerQuery.data?.meta.stale);

  const latestRefMonth =
    primaryHistoryData?.meta.latestReferenceMonth ??
    rankingsQuery.data?.data.universe.referenceMonth ??
    catalogPickerQuery.data?.meta.latestReferenceMonth ??
    null;

  const sourceWindowNote = primaryHistoryData?.meta.sourceWindowNote ?? null;

  function addVehicle(vehicleId: string, label?: string) {
    if (label) {
      setKnownLabels((prev) => ({ ...prev, [vehicleId]: label }));
    }
    setSelectedIds((prev) => {
      if (prev.includes(vehicleId)) return prev;
      if (prev.length >= MAX_COMPARE_SERIES) return prev;
      return [...prev, vehicleId];
    });
    setPickerInput('');
    setPickerOpen(false);
  }

  function removeVehicle(vehicleId: string) {
    setSelectedIds((prev) => prev.filter((id) => id !== vehicleId));
  }

  function resolveChipLabel(vehicleId: string, index: number): string {
    const fromHistory = historyQueries[index]?.data?.data.series.identityLabel;
    if (fromHistory) return fromHistory;
    if (knownLabels[vehicleId]) return knownLabels[vehicleId];
    const fromPicker = catalogPickerQuery.data?.data.items.find((item) => item.id === vehicleId);
    if (fromPicker) return formatVehicleSummaryLabel(fromPicker);
    return vehicleId;
  }

  const hasChartablePoints = loadedSeries.some((series) => series.observedCount > 0);
  const pickerItems = catalogPickerQuery.data?.data.items ?? [];
  const limitReached = selectedIds.length >= MAX_COMPARE_SERIES;

  // Primary vehicle financial terminal metrics
  const primaryFipeLabel = primarySeries?.latestObservedMonth
    ? `Valor FIPE · ${primarySeries.latestObservedMonth}`
    : 'Valor FIPE de referência';
  const primaryLatestPrice = primarySeries?.latestPriceBrl
    ? formatBrlDisplay(primarySeries.latestPriceBrl)
    : null;
  const primaryVariationPct = primarySeries?.cumulativeVariationPercent
    ? formatSignedPercent(primarySeries.cumulativeVariationPercent)
    : null;
  const primaryVariationAbs = primarySeries?.absoluteVariationBrl
    ? formatSignedBrl(primarySeries.absoluteVariationBrl)
    : undefined;
  const primaryVariationDir = getDeltaDirection(primarySeries?.cumulativeVariationPercent);

  const primaryMaxPrice = primarySeries?.maxObservedPriceBrl
    ? formatBrlDisplay(primarySeries.maxObservedPriceBrl)
    : null;
  const primaryMinPrice = primarySeries?.minObservedPriceBrl
    ? formatBrlDisplay(primarySeries.minObservedPriceBrl)
    : null;

  const PrimaryDeltaIcon =
    primaryVariationDir === 'up'
      ? ArrowUpRight
      : primaryVariationDir === 'down'
        ? ArrowDownRight
        : Minus;

  const primaryDeltaTone =
    primaryVariationDir === 'up'
      ? 'text-rpm-verified'
      : primaryVariationDir === 'down'
        ? 'text-rpm-error'
        : 'text-rpm-secondary';

  const rankingsData = rankingsQuery.data?.data;

  return (
    <div className="space-y-6">
      {/* Selector & Period Terminal Control Bar */}
      <section
        aria-label="Controles do painel de mercado FIPE"
        className="rounded-[16px] border border-white/[0.07] bg-rpm-surface/80 p-4 sm:p-5 space-y-3.5"
      >
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          {/* Real Catalog Vehicle Picker */}
          <div ref={pickerContainerRef} className="relative flex-1 max-w-xl">
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-rpm-ruby-text"
              aria-hidden="true"
            />
            <input
              type="search"
              role="combobox"
              aria-autocomplete="list"
              aria-controls={pickerListboxId}
              value={pickerInput}
              disabled={limitReached}
              onFocus={() => setPickerOpen(true)}
              onChange={(event) => {
                setPickerInput(event.target.value);
                setPickerOpen(true);
              }}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  setPickerOpen(false);
                }
              }}
              placeholder={
                limitReached
                  ? 'Limite de 4 séries simultâneas atingido — remova um veículo para adicionar outro'
                  : 'Buscar veículo real (fabricante, modelo, versão, ano ou código FIPE)...'
              }
              aria-label="Selecionar veículos para o histórico FIPE"
              aria-expanded={pickerOpen && !limitReached}
              className="rpm-input pl-10 pr-3 text-xs sm:text-[13px]"
            />

            {pickerOpen && !limitReached ? (
              <div
                id={pickerListboxId}
                role="listbox"
                aria-label="Resultados de veículos reais do catálogo"
                className="rpm-glass absolute left-0 right-0 top-[calc(100%+6px)] z-40 max-h-72 overflow-y-auto rounded-[12px] border p-1.5"
              >
                {catalogPickerQuery.isLoading ? (
                  <div className="p-3 space-y-2">
                    <Skeleton className="h-9 w-full" />
                    <Skeleton className="h-9 w-full" />
                  </div>
                ) : catalogPickerQuery.isError ? (
                  <div className="p-3 space-y-2">
                    <p className="text-xs text-rpm-error">{catalogPickerQuery.error.message}</p>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        void catalogPickerQuery.refetch();
                      }}
                    >
                      <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                      Tentar novamente
                    </Button>
                  </div>
                ) : pickerDatabaseState === 'not_configured' ? (
                  <div className="p-3 text-xs text-rpm-secondary">
                    Banco PostgreSQL Neon ainda não conectado ao ambiente local.
                  </div>
                ) : pickerDatabaseState === 'empty' ? (
                  <div className="p-3 text-xs text-rpm-secondary">
                    Catálogo aguardando primeira carga ETL.
                  </div>
                ) : pickerItems.length === 0 ? (
                  <div className="p-3 text-xs text-rpm-secondary">
                    Nenhum veículo encontrado para &ldquo;{debouncedPickerQuery}&rdquo;.
                  </div>
                ) : (
                  <ul className="space-y-0.5">
                    {pickerItems.map((item) => {
                      const alreadySelected = selectedIds.includes(item.id);
                      const label = formatVehicleSummaryLabel(item);
                      return (
                        <li key={item.id}>
                          <button
                            type="button"
                            role="option"
                            aria-selected={alreadySelected}
                            disabled={alreadySelected}
                            onClick={() => addVehicle(item.id, label)}
                            className={cn(
                              'flex min-h-[44px] w-full items-center justify-between gap-3 rounded-[8px] px-3 py-2 text-left text-xs transition-colors duration-[140ms] cursor-pointer',
                              alreadySelected
                                ? 'bg-white/[0.04] text-rpm-muted cursor-default'
                                : 'text-rpm-text hover:bg-white/[0.08]',
                            )}
                          >
                            <div className="min-w-0">
                              <div className="font-medium truncate">{label}</div>
                              <div className="text-[11px] text-rpm-muted font-mono tabular-nums">
                                {item.fipeCode ? `FIPE ${item.fipeCode}` : item.fuelType}
                                {item.latestFipePriceBrl
                                  ? ` · ${formatBrlDisplay(item.latestFipePriceBrl)}`
                                  : ''}
                              </div>
                            </div>
                            {alreadySelected ? (
                              <span className="inline-flex items-center gap-1 text-[11px] text-rpm-verified-text shrink-0">
                                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                                Selecionado
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-[11px] text-rpm-ruby-text shrink-0">
                                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                                Adicionar
                              </span>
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

          <PeriodSelector
            value={apiPeriodToSelectorKey(period)}
            options={MARKET_PERIOD_OPTIONS}
            onChange={(nextKey) => setPeriod(selectorKeyToApiPeriod(nextKey))}
          />
        </div>

        {/* Quick Catalog Chips when empty — reserved single-row slot prevents CLS */}
        {selectedIds.length === 0 &&
        effectiveDatabaseState !== 'empty' &&
        !catalogPickerQuery.isError ? (
          <div className="flex min-h-[46px] items-center gap-2 overflow-x-auto border-t border-white/[0.06] pt-3 rpm-scrollbar-none">
            <span className="shrink-0 text-[11px] font-medium text-rpm-secondary">
              Traçar rapidamente:
            </span>
            {catalogPickerQuery.isLoading ? (
              <>
                <Skeleton className="h-8 w-44 shrink-0 rounded-full" />
                <Skeleton className="h-8 w-40 shrink-0 rounded-full" />
                <Skeleton className="h-8 w-44 shrink-0 rounded-full" />
              </>
            ) : (
              pickerItems.slice(0, 4).map((item) => {
                const label = formatVehicleSummaryLabel(item);
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => addVehicle(item.id, label)}
                    className="inline-flex min-h-[34px] sm:min-h-[32px] shrink-0 items-center gap-1.5 rounded-full border border-white/[0.1] bg-rpm-raised px-3 py-1 text-xs font-medium text-rpm-text transition-colors duration-[150ms] hover:border-rpm-ruby-light/50 hover:bg-rpm-elevated cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5 text-rpm-ruby-text shrink-0" aria-hidden="true" />
                    <span className="max-w-[200px] truncate">{label}</span>
                  </button>
                );
              })
            )}
          </div>
        ) : null}

        {/* Selected Series Chips (Up to 4 Vehicles) */}
        {selectedIds.length > 0 ? (
          <div className="flex flex-wrap items-center gap-2 border-t border-white/[0.07] pt-3">
            <span className="text-[11px] font-medium text-rpm-secondary">
              Séries selecionadas ({selectedIds.length}/{MAX_COMPARE_SERIES}):
            </span>
            {selectedIds.map((id, index) => {
              const color =
                FIPE_SERIES_COLORS[index % FIPE_SERIES_COLORS.length] ?? FIPE_SERIES_COLORS[0];
              const label = resolveChipLabel(id, index);
              return (
                <span
                  key={id}
                  className="inline-flex min-h-[36px] sm:min-h-[34px] items-center gap-2 rounded-full border border-white/[0.12] bg-rpm-raised pl-3 pr-1 py-0.5 text-xs text-rpm-text"
                >
                  <span
                    aria-hidden="true"
                    className="h-2.5 w-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: color }}
                  />
                  <span className="max-w-[220px] truncate font-medium">{label}</span>
                  {index === 0 ? (
                    <Badge variant="ruby" className="px-2 py-0 text-[11px]">
                      Principal
                    </Badge>
                  ) : null}
                  <button
                    type="button"
                    aria-label={`Remover ${label}`}
                    onClick={() => removeVehicle(id)}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-full text-rpm-secondary transition-colors duration-[140ms] hover:bg-white/[0.1] hover:text-rpm-text cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </span>
              );
            })}
            <ButtonLink
              href={`/comparar?${selectedIds.map((id) => `v=${encodeURIComponent(id)}`).join('&')}`}
              variant="ghost"
              size="sm"
              className="ml-auto"
            >
              <Scale className="h-3.5 w-3.5 text-rpm-ruby-text" aria-hidden="true" />
              <span>Comparar selecionados</span>
            </ButtonLink>
          </div>
        ) : null}

        {currentPrimarySibling &&
        (primaryYearOptions.length > 1 ||
          primaryTxOptions.length > 1 ||
          primaryPowerOptions.length > 1) ? (
          <div
            aria-label="Alternar ano, câmbio ou motorização da série principal"
            className="flex flex-wrap items-center gap-3 border-t border-white/[0.07] pt-3 text-xs"
          >
            <span className="text-[11px] font-semibold uppercase tracking-[0.09em] text-rpm-ruby-text">
              Série principal:
            </span>
            {primaryYearOptions.length > 1 ? (
              <div
                className="flex flex-wrap items-center gap-1.5"
                role="group"
                aria-label="Ano da série principal"
              >
                <span className="text-[11px] text-rpm-muted mr-0.5">Ano</span>
                {primaryYearOptions.map((opt) => {
                  const active = formatVariantYearKey(currentPrimarySibling) === opt.key;
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      aria-pressed={active}
                      onClick={() =>
                        replacePrimaryVariant(
                          selectMatchingVariant(primarySiblings, currentPrimarySibling, {
                            yearKey: opt.key,
                          }),
                        )
                      }
                      className={cn(
                        'inline-flex min-h-[34px] sm:min-h-[32px] items-center rounded-[7px] border px-2.5 font-mono text-[11px] tabular-nums transition-colors duration-[140ms] cursor-pointer',
                        active
                          ? 'border-rpm-ruby-light/65 bg-rpm-ruby/30 text-rpm-ruby-soft font-semibold'
                          : 'border-white/[0.09] bg-rpm-raised text-rpm-secondary hover:text-rpm-text',
                      )}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            ) : null}
            {primaryTxOptions.length > 1 ? (
              <div
                className="flex flex-wrap items-center gap-1.5"
                role="group"
                aria-label="Câmbio da série principal"
              >
                <span className="text-[11px] text-rpm-muted mr-0.5">Câmbio</span>
                {primaryTxOptions.map((opt) => {
                  const active = currentPrimarySibling.transmissionCategory === opt.category;
                  return (
                    <button
                      key={opt.category}
                      type="button"
                      aria-pressed={active}
                      onClick={() =>
                        replacePrimaryVariant(
                          selectMatchingVariant(primarySiblings, currentPrimarySibling, {
                            transmissionCategory: opt.category,
                          }),
                        )
                      }
                      className={cn(
                        'inline-flex min-h-[34px] sm:min-h-[32px] items-center rounded-[7px] border px-2.5 text-[11px] transition-colors duration-[140ms] cursor-pointer',
                        active
                          ? 'border-rpm-ruby-light/65 bg-rpm-ruby/30 text-rpm-ruby-soft font-medium'
                          : 'border-white/[0.09] bg-rpm-raised text-rpm-secondary hover:text-rpm-text',
                      )}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            ) : null}
            {primaryPowerOptions.length > 1 ? (
              <div
                className="flex flex-wrap items-center gap-1.5"
                role="group"
                aria-label="Motorização da série principal"
              >
                <span className="text-[11px] text-rpm-muted mr-0.5">Motor</span>
                {primaryPowerOptions.map((label) => {
                  const active = currentPrimarySibling.powertrainLabel === label;
                  return (
                    <button
                      key={label}
                      type="button"
                      aria-pressed={active}
                      onClick={() =>
                        replacePrimaryVariant(
                          selectMatchingVariant(primarySiblings, currentPrimarySibling, {
                            powertrainLabel: label,
                          }),
                        )
                      }
                      className={cn(
                        'inline-flex min-h-[34px] sm:min-h-[32px] items-center rounded-[7px] border px-2.5 text-[11px] transition-colors duration-[140ms] cursor-pointer',
                        active
                          ? 'border-rpm-ruby-light/65 bg-rpm-ruby/30 text-rpm-ruby-soft font-medium'
                          : 'border-white/[0.09] bg-rpm-raised text-rpm-secondary hover:text-rpm-text',
                      )}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            ) : null}
          </div>
        ) : null}
      </section>

      {/* Stale Banner */}
      {isAnyStale ? (
        <StaleState
          title="Referência mensal sujeita a atualização"
          description="As cotações exibidas pertencem à última carga válida da Tabela FIPE publicada no banco."
          lastUpdatedLabel={latestRefMonth ? `Ref. ${latestRefMonth}` : undefined}
        />
      ) : null}

      {/* Main Precision Financial Terminal & Apache ECharts Stage */}
      <section aria-label="Cotação FIPE e série histórica" className="space-y-5">
        {/* Protagonist FIPE Studio Valuation Stage (ONLY rendered when a vehicle is selected — eliminates empty-box bloat above the fold) */}
        {selectedIds.length > 0 ? (
          historyQueries[0]?.isLoading ? (
            <div
              role="status"
              aria-label="Carregando cotação principal FIPE"
              className="rpm-detail-stage relative overflow-hidden rounded-[18px] border border-white/[0.08] p-5 sm:p-6 grid grid-cols-1 gap-5 lg:grid-cols-12"
            >
              <div aria-hidden="true" className="rpm-hero-rim" />
              <div className="space-y-2.5 lg:col-span-6">
                <Skeleton className="h-3.5 w-44" />
                <Skeleton className="h-11 w-64" />
                <Skeleton className="h-3.5 w-72 max-w-full" />
              </div>
              <div className="space-y-2 lg:col-span-3">
                <Skeleton className="h-3.5 w-32" />
                <Skeleton className="h-7 w-28" />
                <Skeleton className="h-3.5 w-36" />
              </div>
              <div className="space-y-2 lg:col-span-3">
                <Skeleton className="h-3.5 w-32" />
                <Skeleton className="h-7 w-40" />
                <Skeleton className="h-3.5 w-40" />
              </div>
            </div>
          ) : primarySeries ? (
            <div className="rpm-detail-stage relative overflow-hidden rounded-[18px] border border-white/[0.08] p-5 sm:p-6">
              <div aria-hidden="true" className="rpm-hero-rim" />
              <div className="relative z-10 grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-end">
                {/* Primary Editorial FIPE Quote */}
                <div className="space-y-2.5 lg:col-span-6">
                  <div className="flex flex-wrap items-center gap-2">
                    <SectionEyebrow className="text-rpm-ruby-text">{primaryFipeLabel}</SectionEyebrow>
                    {primarySeries.fipeCode ? (
                      <Badge variant="outline" className="font-mono text-[11px]">
                        FIPE {primarySeries.fipeCode}
                      </Badge>
                    ) : null}
                    <ProvenancePopover
                      evidence={primarySeries.evidence[0] ?? null}
                      status={primaryLatestPrice ? 'verified' : 'unknown'}
                      fallbackNote="A Tabela FIPE expressa preços médios praticados no Brasil para referência estatística — nunca oferta comercial ou avaliação individual."
                      triggerLabel={`Origem do indicador ${primaryFipeLabel}`}
                    />
                  </div>

                  <div className="flex flex-wrap items-baseline gap-3">
                    <div className="font-mono text-3xl sm:text-[42px] font-medium tracking-[-0.04em] text-rpm-text tabular-nums leading-none">
                      {primaryLatestPrice ?? '—'}
                    </div>
                    {primarySeries.latestObservedMonth ? (
                      <span className="font-mono text-xs text-rpm-muted tabular-nums">
                        Ref. {primarySeries.latestObservedMonth}
                      </span>
                    ) : null}
                  </div>

                  <p className="text-xs text-rpm-secondary leading-relaxed">
                    <strong className="font-medium text-rpm-label">
                      {primarySeries.identityLabel}
                    </strong>{' '}
                    · Referência média nacional (não é preço de anúncio)
                  </p>
                </div>

                {/* Period Variation Readout */}
                <div className="space-y-1.5 border-t border-white/[0.07] pt-3.5 lg:col-span-3 lg:border-l lg:border-t-0 lg:pl-6 lg:pt-0">
                  <div className="text-[11px] font-medium text-rpm-secondary">
                    Variação ({PERIOD_DESCRIPTION[period]})
                  </div>
                  <div className="flex flex-wrap items-baseline gap-2">
                    <span
                      className={cn(
                        'inline-flex items-center gap-1 font-mono text-2xl font-medium tracking-[-0.03em] tabular-nums',
                        primaryVariationPct ? primaryDeltaTone : 'text-rpm-muted',
                      )}
                    >
                      {primaryVariationPct ? (
                        <PrimaryDeltaIcon className="h-4 w-4 shrink-0" aria-hidden="true" />
                      ) : null}
                      <span>{primaryVariationPct ?? '—'}</span>
                    </span>
                    {primaryVariationAbs ? (
                      <span className="font-mono text-xs text-rpm-label tabular-nums">
                        {primaryVariationAbs}
                      </span>
                    ) : null}
                  </div>
                  <p className="text-[11px] text-rpm-muted font-mono tabular-nums">
                    {primarySeries.earliestObservedMonth && primarySeries.latestObservedMonth
                      ? `${primarySeries.earliestObservedMonth} → ${primarySeries.latestObservedMonth} (${primarySeries.observedCount}m)`
                      : 'Requer ao menos 2 meses observados'}
                  </p>
                </div>

                {/* Observed Min / Max Range Readout */}
                <div className="space-y-1 border-t border-white/[0.07] pt-3.5 lg:col-span-3 lg:border-l lg:border-t-0 lg:pl-6 lg:pt-0">
                  <div className="text-[11px] font-medium text-rpm-secondary">
                    Faixa mín. / máx. observada
                  </div>
                  {primaryMinPrice && primaryMaxPrice ? (
                    <div className="font-mono tabular-nums">
                      <div className="rpm-spec-row py-1 text-xs">
                        <span className="text-rpm-muted">Máx.</span>
                        <span className="inline-flex items-baseline gap-2">
                          <span className="font-medium text-rpm-text">{primaryMaxPrice}</span>
                          <span className="text-[11px] text-rpm-muted">
                            {primarySeries.maxObservedMonth ?? '—'}
                          </span>
                        </span>
                      </div>
                      <div className="rpm-spec-row py-1 text-xs">
                        <span className="text-rpm-muted">Mín.</span>
                        <span className="inline-flex items-baseline gap-2">
                          <span className="font-medium text-rpm-label">{primaryMinPrice}</span>
                          <span className="text-[11px] text-rpm-muted">
                            {primarySeries.minObservedMonth ?? '—'}
                          </span>
                        </span>
                      </div>
                    </div>
                  ) : (
                    <div className="font-mono text-lg text-rpm-muted">—</div>
                  )}
                  <p className="text-[11px] text-rpm-muted">
                    {primarySeries.gapCount > 0
                      ? `${primarySeries.gapCount} lacuna(s) preservada(s) sem interpolação`
                      : 'Sem lacunas mensais no recorte'}
                  </p>
                </div>
              </div>
            </div>
          ) : null
        ) : null}

        {/* Chart Surface Container (single calm surface — zero redundant nested boxes) */}
        <div className="relative overflow-hidden rounded-[18px] border border-white/[0.08] bg-rpm-surface/90 p-4 sm:p-6 space-y-5">
          {selectedIds.length === 0 ? <div aria-hidden="true" className="rpm-hero-rim" /> : null}

          {/* Chart Header */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <SectionEyebrow>Série temporal · FIPE (BRL)</SectionEyebrow>
              <h2 className="mt-1 font-[family-name:var(--font-display)] text-lg font-medium tracking-[-0.02em] text-rpm-text">
                Histórico FIPE ({PERIOD_DESCRIPTION[period]})
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {loadedSeries.length > 1 ? (
                <Badge variant="ruby">{loadedSeries.length} séries comparadas</Badge>
              ) : null}
              <Badge variant="outline">Lacunas sem interpolação</Badge>
              <ProvenancePopover
                evidence={primarySeries?.evidence[0] ?? null}
                status={hasChartablePoints ? 'verified' : 'unknown'}
                fallbackNote="As séries exibem exclusivamente cotações FIPE registradas no banco, com mês de referência explícito e lacunas preservadas."
              />
            </div>
          </div>

          {anyHistoryLoading && loadedSeries.length === 0 ? (
            <div className="space-y-3" role="status" aria-label="Carregando histórico FIPE">
              <Skeleton className="h-[320px] sm:h-[368px] w-full rounded-[14px]" />
            </div>
          ) : firstHistoryError ? (
            <ErrorState
              title="Não foi possível carregar o histórico FIPE"
              message={firstHistoryError.message}
              requestId={firstHistoryError.requestId}
              onRetry={() => {
                for (const q of historyQueries) {
                  void q.refetch();
                }
              }}
            />
          ) : effectiveDatabaseState === 'not_configured' ? (
            <EmptyState
              eyebrow="Ambiente local sem banco conectado"
              title="Banco PostgreSQL Neon ainda não conectado ao ambiente local"
              description="Configure DATABASE_URL em .env.local e execute pnpm run db:migrate && pnpm run etl:run para visualizar séries históricas FIPE reais. Nenhuma curva ilustrativa ou cotação inventada é exibida."
              icon={<Database className="h-4 w-4 text-rpm-ruby-text" aria-hidden="true" />}
              action={
                <ButtonLink href="/simuladores" variant="secondary" size="sm">
                  <Calculator className="h-3.5 w-3.5" aria-hidden="true" />
                  Simular depreciação e custos
                </ButtonLink>
              }
            />
          ) : effectiveDatabaseState === 'empty' ? (
            <EmptyState
              eyebrow="Histórico FIPE vazio"
              title="Catálogo e séries FIPE aguardando primeira carga ETL"
              description="Execute pnpm run etl:run para importar a janela histórica FIPE no PostgreSQL. Nenhuma curva fictícia é renderizada."
              icon={<LineChart className="h-4 w-4 text-rpm-ruby-text" aria-hidden="true" />}
            />
          ) : selectedIds.length === 0 && catalogPickerQuery.isError ? (
            <ErrorState
              title="Não foi possível carregar o catálogo para seleção"
              message={catalogPickerQuery.error.message}
              requestId={catalogPickerQuery.error.requestId}
              onRetry={() => {
                void catalogPickerQuery.refetch();
              }}
            />
          ) : selectedIds.length === 0 ? (
            <div className="relative overflow-hidden rounded-[14px] border border-white/[0.06] bg-rpm-inset/55">
              {/* Precision architectural financial axes watermark (honest empty canvas — zero synthetic data lines) */}
              <svg
                aria-hidden="true"
                viewBox="0 0 800 220"
                preserveAspectRatio="none"
                className="pointer-events-none absolute inset-0 h-full w-full opacity-35"
              >
                <line x1="0" y1="44" x2="800" y2="44" stroke="rgba(255,255,255,0.08)" strokeDasharray="3 6" />
                <line x1="0" y1="92" x2="800" y2="92" stroke="rgba(255,255,255,0.08)" strokeDasharray="3 6" />
                <line x1="0" y1="140" x2="800" y2="140" stroke="rgba(255,255,255,0.08)" strokeDasharray="3 6" />
                <line x1="0" y1="188" x2="800" y2="188" stroke="rgba(255,255,255,0.12)" />
              </svg>
              <EmptyState
                compact
                eyebrow="Terminal histórico FIPE"
                title="Selecione até 4 veículos reais para traçar a evolução FIPE"
                description="Pesquise acima por modelo, versão ou código FIPE — ou clique em uma sugestão rápida ou item do ranking abaixo para abrir a série mensal sem interpolação."
                icon={<LineChart className="h-4 w-4 text-rpm-ruby-text" aria-hidden="true" />}
                className="relative z-10 border-0 bg-transparent py-9"
              />
            </div>
          ) : !hasChartablePoints ? (
            <EmptyState
              eyebrow="Sem pontos observados"
              title="Nenhuma cotação FIPE observada no período selecionado"
              description="O veículo selecionado não possui registros mensais FIPE dentro da janela escolhida. Tente ampliar o período para 'Máximo disponível' ou selecione outra versão."
              icon={<LineChart className="h-4 w-4 text-rpm-ruby-text" aria-hidden="true" />}
              action={
                period !== 'max' ? (
                  <Button variant="secondary" size="sm" onClick={() => setPeriod('max')}>
                    Ver máximo disponível
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <>
              <MarketEchartsLazy seriesList={loadedSeries} />

              {/* Mandatory FIPE & Non-Prediction Methodological Disclaimer (calm hairline) */}
              <div className="flex items-start gap-2.5 border-t border-white/[0.06] pt-3.5 text-[11px] text-rpm-secondary leading-relaxed">
                <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rpm-ruby-text" aria-hidden="true" />
                <div className="space-y-1">
                  <p>
                    {primarySeries?.disclaimer ||
                      'A Tabela FIPE expressa referência média mensal de mercado no Brasil — não é preço de anúncio nem avaliação individual. Comportamento histórico observado não constitui previsão garantida de valorização ou desvalorização futura.'}
                  </p>
                  {sourceWindowNote ? <p className="text-rpm-muted">{sourceWindowNote}</p> : null}
                </div>
              </div>
            </>
          )}
        </div>
      </section>

      {/* Open-Architecture Ranking de Variações Section (hairline rows, zero nested card-in-card) */}
      <Card variant="open" className="space-y-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <SectionEyebrow>Inteligência de mercado · Universo auditado</SectionEyebrow>
            <h2 className="mt-1 font-[family-name:var(--font-display)] text-lg font-medium tracking-[-0.02em] text-rpm-text">
              Ranking de variações FIPE
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Metric Selector */}
            <div
              role="group"
              aria-label="Métrica do ranking FIPE"
              className="inline-flex flex-wrap items-center gap-1 rounded-[11px] border border-white/[0.08] bg-rpm-inset p-1"
            >
              {RANKING_METRIC_OPTIONS.map((option) => {
                const active = rankingMetric === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setRankingMetric(option.value)}
                    className={cn(
                      'inline-flex min-h-[34px] sm:min-h-[32px] items-center rounded-[8px] px-3 text-xs font-medium cursor-pointer transition-colors duration-[150ms]',
                      active
                        ? 'bg-rpm-elevated text-rpm-text shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]'
                        : 'text-rpm-secondary hover:text-rpm-text',
                    )}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>

            {/* Ranking Period Selector */}
            <div
              role="group"
              aria-label="Período do ranking FIPE"
              className="inline-flex items-center gap-1 rounded-[11px] border border-white/[0.08] bg-rpm-inset p-1"
            >
              {RANKING_PERIOD_OPTIONS.map((option) => {
                const active = rankingPeriod === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setRankingPeriod(option.value)}
                    className={cn(
                      'inline-flex min-h-[34px] sm:min-h-[32px] items-center rounded-[8px] px-3 font-mono text-xs font-medium cursor-pointer transition-colors duration-[150ms]',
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
          </div>
        </div>

        {/* Mandatory Universe Coverage Strip */}
        {rankingsData?.universe ? (
          <div className="flex flex-wrap items-center justify-between gap-2 border-y border-white/[0.06] py-2.5 text-xs">
            <div className="flex flex-wrap items-center gap-2.5">
              <Badge variant="ruby" className="font-mono text-[11px]">
                Avaliados: {formatIntegerPtBr(rankingsData.universe.evaluatedCount)} de{' '}
                {formatIntegerPtBr(rankingsData.universe.totalActiveCatalogCount)} veículos ativos —{' '}
                {rankingsData.universe.coveragePercent}% de cobertura
              </Badge>
              {rankingsData.universe.baselineMonth && rankingsData.universe.referenceMonth ? (
                <span className="font-mono text-[11px] text-rpm-secondary tabular-nums">
                  Janela: {rankingsData.universe.baselineMonth} →{' '}
                  {rankingsData.universe.referenceMonth}
                </span>
              ) : rankingsData.universe.referenceMonth ? (
                <span className="font-mono text-[11px] text-rpm-secondary tabular-nums">
                  Ref. {rankingsData.universe.referenceMonth}
                </span>
              ) : null}
            </div>
          </div>
        ) : null}

        {rankingsQuery.isLoading ? (
          <div className="space-y-2" role="status" aria-label="Carregando ranking FIPE">
            {Array.from({ length: 5 }).map((_, idx) => (
              <Skeleton key={idx} className="h-12 w-full rounded-[10px]" />
            ))}
          </div>
        ) : rankingsQuery.isError ? (
          <ErrorState
            title="Não foi possível carregar o ranking FIPE"
            message={rankingsQuery.error.message}
            requestId={rankingsQuery.error.requestId}
            onRetry={() => {
              void rankingsQuery.refetch();
            }}
          />
        ) : rankingsData?.databaseState === 'not_configured' ? (
          <EmptyState
            compact
            eyebrow="Sem banco conectado"
            title="Ranking indisponível sem conexão PostgreSQL"
            description="Configure DATABASE_URL e execute as migrations e o ETL para computar rankings sobre o universo real do catálogo."
            icon={<TrendingUp className="h-4 w-4 text-rpm-ruby-text" aria-hidden="true" />}
          />
        ) : rankingsData?.databaseState === 'empty' ||
          !rankingsData ||
          rankingsData.items.length === 0 ? (
          <EmptyState
            compact
            eyebrow="Sem base suficiente"
            title="Nenhum veículo elegível para este ranking e período"
            description={
              rankingsData?.universe.methodologyNote ??
              'O ranking só é calculado sobre veículos com observações válidas na janela selecionada.'
            }
            icon={<TrendingUp className="h-4 w-4 text-rpm-ruby-text" aria-hidden="true" />}
          />
        ) : (
          <div
            role="region"
            aria-label="Tabela de ranking de variações FIPE"
            tabIndex={0}
            className="overflow-x-auto"
          >
            <table className="w-full min-w-[640px] border-collapse text-left text-xs">
              <caption className="sr-only">
                Ranking de veículos por variação ou valor de referência FIPE no período selecionado.
              </caption>
              <thead>
                <tr className="border-b border-white/[0.1] text-[11px] uppercase tracking-[0.08em] text-rpm-muted">
                  <th scope="col" className="w-12 px-2 py-2.5 text-center font-medium">
                    #
                  </th>
                  <th scope="col" className="px-3 py-2.5 font-medium">
                    Veículo
                  </th>
                  <th scope="col" className="px-3 py-2.5 text-right font-medium">
                    FIPE atual
                  </th>
                  <th scope="col" className="px-3 py-2.5 text-right font-medium">
                    Base anterior
                  </th>
                  <th scope="col" className="px-3 py-2.5 text-right font-medium">
                    Variação
                  </th>
                  <th scope="col" className="px-2 py-2.5 text-right font-medium">
                    Ação
                  </th>
                </tr>
              </thead>
              <tbody>
                {rankingsData.items.map((item) => {
                  const dir = getDeltaDirection(item.percentChange);
                  const DirIcon =
                    dir === 'up' ? ArrowUpRight : dir === 'down' ? ArrowDownRight : Minus;
                  const dirColor =
                    dir === 'up'
                      ? 'text-rpm-verified'
                      : dir === 'down'
                        ? 'text-rpm-error'
                        : 'text-rpm-secondary';
                  const isInChart = selectedIds.includes(item.vehicleId);

                  return (
                    <tr
                      key={`${item.vehicleId}-${item.rank}`}
                      className="border-b border-white/[0.06] last:border-b-0 transition-colors duration-[150ms] hover:bg-white/[0.02]"
                    >
                      <td className="px-2 py-3.5 text-center font-mono text-xs font-semibold text-rpm-muted tabular-nums">
                        {String(item.rank).padStart(2, '0')}
                      </td>
                      <td className="px-3 py-3.5">
                        <Link
                          href={`/explorar/${encodeURIComponent(item.vehicleId)}`}
                          className="text-[13px] font-medium text-rpm-text transition-colors duration-[150ms] hover:text-rpm-ruby-text"
                        >
                          {item.identityLabel}
                        </Link>
                        <div className="mt-0.5 text-[11px] text-rpm-muted font-mono tabular-nums">
                          {item.fipeCode ? `FIPE ${item.fipeCode} · ` : ''}
                          {item.fuelType}
                        </div>
                      </td>
                      <td className="px-3 py-3.5 text-right font-mono text-[13px] font-semibold text-rpm-text tabular-nums whitespace-nowrap">
                        <div>{formatBrlDisplay(item.currentPriceBrl)}</div>
                        <div className="text-[11px] font-normal text-rpm-muted">
                          {item.referenceMonth}
                        </div>
                      </td>
                      <td className="px-3 py-3.5 text-right font-mono text-xs text-rpm-label tabular-nums whitespace-nowrap">
                        {item.baselinePriceBrl ? (
                          <>
                            <div>{formatBrlDisplay(item.baselinePriceBrl)}</div>
                            <div className="text-[11px] text-rpm-muted">
                              {item.baselineMonth ?? '—'}
                            </div>
                          </>
                        ) : (
                          <span className="text-rpm-muted">—</span>
                        )}
                      </td>
                      <td className="px-3 py-3.5 text-right font-mono tabular-nums whitespace-nowrap">
                        {item.percentChange ? (
                          <div className={cn('inline-flex flex-col items-end', dirColor)}>
                            <span className="inline-flex items-center gap-0.5 text-[13px] font-semibold">
                              <DirIcon className="h-3.5 w-3.5" aria-hidden="true" />
                              {formatSignedPercent(item.percentChange)}
                            </span>
                            {item.absoluteChangeBrl ? (
                              <span className="text-[11px] text-rpm-secondary">
                                {formatSignedBrl(item.absoluteChangeBrl)}
                              </span>
                            ) : null}
                          </div>
                        ) : (
                          <span className="text-rpm-muted">—</span>
                        )}
                      </td>
                      <td className="px-2 py-3.5 text-right whitespace-nowrap">
                        <Button
                          variant={isInChart ? 'ghost' : 'secondary'}
                          size="sm"
                          disabled={isInChart || limitReached}
                          onClick={() => addVehicle(item.vehicleId, item.identityLabel)}
                        >
                          {isInChart ? 'No gráfico' : 'Ver curva'}
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Mandatory Methodology Note Footer */}
        {rankingsData?.universe.methodologyNote ? (
          <p className="text-[11px] text-rpm-muted leading-relaxed pt-1">
            <strong className="text-rpm-label">Nota metodológica:</strong>{' '}
            {rankingsData.universe.methodologyNote}
          </p>
        ) : null}
      </Card>
    </div>
  );
}
