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
import { Button } from '@/components/ui/button';
import { Skeleton, SkeletonCard } from '@/components/ui/skeleton';
import { EmptyState, ErrorState, StaleState } from '@/components/ui/states';
import { cn } from '@/components/ui/cn';
import { MetricCard, type MetricDeltaDirection } from './metric-card';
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

  // Primary vehicle KPI values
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

  const rankingsData = rankingsQuery.data?.data;

  return (
    <div className="space-y-6">
      {/* Selector & Period Control Card */}
      <Card className="p-4 space-y-3.5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          {/* Real Catalog Vehicle Picker */}
          <div ref={pickerContainerRef} className="relative flex-1 max-w-xl">
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#DC7387]"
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
              className="h-10 w-full rounded-[10px] border border-white/[0.1] bg-[#16191F] pl-10 pr-3 text-xs sm:text-[13px] text-[#F2F1F0] placeholder:text-[#8E939E] focus:border-[#DC7387]/70 focus:outline-none disabled:opacity-55 disabled:cursor-not-allowed"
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
                    <Skeleton className="h-8 w-full" />
                    <Skeleton className="h-8 w-full" />
                  </div>
                ) : catalogPickerQuery.isError ? (
                  <div className="p-3 space-y-2">
                    <p className="text-xs text-[#F27482]">{catalogPickerQuery.error.message}</p>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        void catalogPickerQuery.refetch();
                      }}
                      className="h-8 text-[11px]"
                    >
                      <RefreshCw className="h-3 w-3" aria-hidden="true" />
                      Tentar novamente
                    </Button>
                  </div>
                ) : pickerDatabaseState === 'not_configured' ? (
                  <div className="p-3 text-xs text-[#A5A9B1]">
                    Banco PostgreSQL Neon ainda não conectado ao ambiente local.
                  </div>
                ) : pickerDatabaseState === 'empty' ? (
                  <div className="p-3 text-xs text-[#A5A9B1]">
                    Catálogo aguardando primeira carga ETL.
                  </div>
                ) : pickerItems.length === 0 ? (
                  <div className="p-3 text-xs text-[#A5A9B1]">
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
                              'flex w-full items-center justify-between gap-3 rounded-[8px] px-3 py-2 text-left text-xs transition-colors duration-[140ms] cursor-pointer',
                              alreadySelected
                                ? 'bg-white/[0.04] text-[#8E939E] cursor-default'
                                : 'text-[#F2F1F0] hover:bg-white/[0.08]',
                            )}
                          >
                            <div className="min-w-0">
                              <div className="font-medium truncate">{label}</div>
                              <div className="text-[11px] text-[#969AA3] font-mono">
                                {item.fipeCode ? `FIPE ${item.fipeCode}` : item.fuelType}
                                {item.latestFipePriceBrl
                                  ? ` · ${formatBrlDisplay(item.latestFipePriceBrl)}`
                                  : ''}
                              </div>
                            </div>
                            {alreadySelected ? (
                              <span className="inline-flex items-center gap-1 text-[11px] text-[#86EFAC] shrink-0">
                                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                                Selecionado
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-[11px] text-[#DC7387] shrink-0">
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

        {/* Selected Series Chips (Up to 4 Vehicles) */}
        {selectedIds.length > 0 ? (
          <div className="flex flex-wrap items-center gap-2 border-t border-white/[0.07] pt-3">
            <span className="text-[11px] font-medium text-[#A5A9B1]">
              Séries selecionadas ({selectedIds.length}/{MAX_COMPARE_SERIES}):
            </span>
            {selectedIds.map((id, index) => {
              const color = FIPE_SERIES_COLORS[index % FIPE_SERIES_COLORS.length] ?? '#DC7387';
              const label = resolveChipLabel(id, index);
              return (
                <span
                  key={id}
                  className="inline-flex items-center gap-2 rounded-full border border-white/[0.12] bg-[#16191F] pl-2.5 pr-1.5 py-1 text-xs text-[#F2F1F0]"
                >
                  <span
                    aria-hidden="true"
                    className="h-2.5 w-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: color }}
                  />
                  <span className="max-w-[220px] truncate font-medium">{label}</span>
                  {index === 0 ? (
                    <Badge variant="ruby" className="px-1.5 py-0 text-[9px]">
                      Principal
                    </Badge>
                  ) : null}
                  <button
                    type="button"
                    aria-label={`Remover ${label}`}
                    onClick={() => removeVehicle(id)}
                    className="inline-flex h-5 w-5 items-center justify-center rounded-full text-[#A5A9B1] hover:bg-white/[0.1] hover:text-[#F2F1F0] cursor-pointer"
                  >
                    <X className="h-3 w-3" aria-hidden="true" />
                  </button>
                </span>
              );
            })}
            <Link
              href={`/comparar?${selectedIds.map((id) => `v=${encodeURIComponent(id)}`).join('&')}`}
              className="ml-auto inline-flex items-center gap-1.5 rounded-[9px] border border-white/[0.1] bg-white/[0.04] px-2.5 py-1 text-[11px] font-medium text-[#F2F1F0] transition-colors duration-[150ms] hover:border-[#DC7387]/45 hover:bg-white/[0.08]"
            >
              <Scale className="h-3.5 w-3.5 text-[#DC7387]" aria-hidden="true" />
              <span>Comparar selecionados</span>
            </Link>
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
            <span className="text-[10.5px] font-semibold uppercase tracking-[0.08em] text-[#DC7387]">
              Série principal:
            </span>
            {primaryYearOptions.length > 1 ? (
              <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Ano da série principal">
                <span className="text-[11px] text-[#8E939E] mr-1">Ano</span>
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
                        'rounded-[6px] border px-2 py-0.5 font-mono text-[11px] tabular-nums transition-colors duration-[140ms] cursor-pointer',
                        active
                          ? 'border-[#D45368]/65 bg-[#8C1025]/32 text-[#F5D3DA] font-semibold'
                          : 'border-white/[0.09] bg-[#16191F] text-[#A5A9B1] hover:text-[#F2F1F0]',
                      )}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            ) : null}
            {primaryTxOptions.length > 1 ? (
              <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Câmbio da série principal">
                <span className="text-[11px] text-[#8E939E] mr-1">Câmbio</span>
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
                        'rounded-[6px] border px-2 py-0.5 text-[11px] transition-colors duration-[140ms] cursor-pointer',
                        active
                          ? 'border-[#D45368]/65 bg-[#8C1025]/32 text-[#F5D3DA] font-medium'
                          : 'border-white/[0.09] bg-[#16191F] text-[#A5A9B1] hover:text-[#F2F1F0]',
                      )}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            ) : null}
            {primaryPowerOptions.length > 1 ? (
              <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Motorização da série principal">
                <span className="text-[11px] text-[#8E939E] mr-1">Motor</span>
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
                        'rounded-[6px] border px-2 py-0.5 text-[11px] transition-colors duration-[140ms] cursor-pointer',
                        active
                          ? 'border-[#D45368]/65 bg-[#8C1025]/32 text-[#F5D3DA] font-medium'
                          : 'border-white/[0.09] bg-[#16191F] text-[#A5A9B1] hover:text-[#F2F1F0]',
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
      </Card>

      {/* Stale Banner */}
      {isAnyStale ? (
        <StaleState
          title="Referência mensal sujeita a atualização"
          description="As cotações exibidas pertencem à última carga válida da Tabela FIPE publicada no banco."
          lastUpdatedLabel={latestRefMonth ? `Ref. ${latestRefMonth}` : undefined}
        />
      ) : null}

      {/* 3 Primary Vehicle KPI MetricCards */}
      {selectedIds.length > 0 && historyQueries[0]?.isLoading ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <SkeletonCard />
          <SkeletonCard />
          <SkeletonCard />
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <MetricCard
            label={
              primarySeries?.latestObservedMonth
                ? `Valor FIPE · ${primarySeries.latestObservedMonth}`
                : 'Valor de referência FIPE'
            }
            value={primaryLatestPrice}
            subtitle={
              primarySeries
                ? `${primarySeries.identityLabel} · Referência média de mercado (não é anúncio)`
                : 'Selecione um veículo real para consultar a referência FIPE vigente'
            }
            showProvenance
            status={primaryLatestPrice ? 'verified' : 'unknown'}
            evidence={primarySeries?.evidence[0] ?? null}
            provenanceNote="A Tabela FIPE expressa preços médios praticados no Brasil para referência estatística — nunca oferta comercial ou avaliação individual."
          />

          <MetricCard
            label={`Variação acumulada (${PERIOD_DESCRIPTION[period]})`}
            value={primaryVariationPct}
            deltaLabel={primaryVariationAbs}
            deltaDirection={primaryVariationDir}
            subtitle={
              primarySeries?.earliestObservedMonth && primarySeries?.latestObservedMonth
                ? `${primarySeries.earliestObservedMonth} → ${primarySeries.latestObservedMonth} (${primarySeries.observedCount} meses observados)`
                : 'Requer ao menos dois meses observados na mesma identidade canônica'
            }
            showProvenance
            status={primaryVariationPct ? 'verified' : 'unknown'}
            evidence={primarySeries?.evidence[0] ?? null}
          />

          <MetricCard
            label="Máxima / Mínima observadas"
            value={primaryMaxPrice}
            subtitle={
              primaryMaxPrice && primaryMinPrice
                ? `Máx. em ${primarySeries?.maxObservedMonth ?? '—'} · Mín. ${primaryMinPrice} em ${primarySeries?.minObservedMonth ?? '—'}${primarySeries && primarySeries.gapCount > 0 ? ` · ${primarySeries.gapCount} lacuna(s)` : ''}`
                : 'Lacunas mensais preservadas sem interpolação artificial'
            }
            showProvenance
            status={primaryMaxPrice ? 'verified' : 'unknown'}
            evidence={primarySeries?.evidence[0] ?? null}
          />
        </div>
      )}

      {/* Main Apache ECharts Card */}
      <Card className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <SectionEyebrow>Série temporal · FIPE (BRL)</SectionEyebrow>
            <h2 className="mt-1 font-[family-name:var(--font-display)] text-lg font-semibold text-[#F2F1F0]">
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
            <Skeleton className="h-[320px] sm:h-[360px] w-full rounded-[14px]" />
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
            icon={<Database className="h-4 w-4 text-[#DC7387]" aria-hidden="true" />}
            action={
              <Link href="/simuladores">
                <Button variant="secondary" size="sm">
                  <Calculator className="h-3.5 w-3.5" aria-hidden="true" />
                  Simular depreciação e custos
                </Button>
              </Link>
            }
          />
        ) : effectiveDatabaseState === 'empty' ? (
          <EmptyState
            eyebrow="Histórico FIPE vazio"
            title="Catálogo e séries FIPE aguardando primeira carga ETL"
            description="Execute pnpm run etl:run para importar a janela histórica FIPE no PostgreSQL. Nenhuma curva fictícia é renderizada."
            icon={<LineChart className="h-4 w-4 text-[#DC7387]" aria-hidden="true" />}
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
          <EmptyState
            eyebrow="Comparativo histórico FIPE"
            title="Selecione até 4 veículos reais para traçar a evolução FIPE"
            description="Use o seletor acima ou clique em um dos veículos abaixo para comparar séries históricas em reais (BRL) com lacunas explícitas."
            icon={<LineChart className="h-4 w-4 text-[#DC7387]" aria-hidden="true" />}
            action={
              pickerItems.length > 0 ? (
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  {pickerItems.slice(0, 4).map((item) => {
                    const label = formatVehicleSummaryLabel(item);
                    return (
                      <Button
                        key={item.id}
                        variant="secondary"
                        size="sm"
                        onClick={() => addVehicle(item.id, label)}
                      >
                        <Plus className="h-3.5 w-3.5 text-[#DC7387]" aria-hidden="true" />
                        <span className="max-w-[220px] truncate">{label}</span>
                      </Button>
                    );
                  })}
                </div>
              ) : undefined
            }
          />
        ) : !hasChartablePoints ? (
          <EmptyState
            eyebrow="Sem pontos observados"
            title="Nenhuma cotação FIPE observada no período selecionado"
            description="O veículo selecionado não possui registros mensais FIPE dentro da janela escolhida. Tente ampliar o período para 'Máximo disponível' ou selecione outra versão."
            icon={<LineChart className="h-4 w-4 text-[#DC7387]" aria-hidden="true" />}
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

            {/* Mandatory FIPE & Non-Prediction Methodological Disclaimer */}
            <div className="flex items-start gap-2.5 rounded-[12px] border border-white/[0.07] bg-[#0D0F13] px-3.5 py-3 text-[11px] text-[#A5A9B1] leading-relaxed">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#DC7387]" aria-hidden="true" />
              <div className="space-y-1">
                <p>
                  {primarySeries?.disclaimer ||
                    'A Tabela FIPE expressa referência média mensal de mercado no Brasil — não é preço de anúncio nem avaliação individual. Comportamento histórico observado não constitui previsão garantida de valorização ou desvalorização futura.'}
                </p>
                {sourceWindowNote ? (
                  <p className="text-[#8E939E]">{sourceWindowNote}</p>
                ) : null}
              </div>
            </div>
          </>
        )}
      </Card>

      {/* Ranking de Variações Section (With Mandatory Universe Coverage) */}
      <Card className="space-y-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <SectionEyebrow>Inteligência de mercado · Universo auditado</SectionEyebrow>
            <h2 className="mt-1 font-[family-name:var(--font-display)] text-lg font-semibold text-[#F2F1F0]">
              Ranking de variações FIPE
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Metric Selector */}
            <div
              role="group"
              aria-label="Métrica do ranking FIPE"
              className="inline-flex flex-wrap items-center gap-1 rounded-[10px] border border-white/[0.08] bg-[#090A0C] p-1"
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
                      'rounded-[7px] px-2.5 py-1 text-xs font-medium cursor-pointer transition-colors duration-[150ms]',
                      active
                        ? 'bg-[#23262D] text-[#F2F1F0]'
                        : 'text-[#A5A9B1] hover:text-[#F2F1F0]',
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
              className="inline-flex items-center gap-1 rounded-[10px] border border-white/[0.08] bg-[#090A0C] p-1"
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
                      'rounded-[7px] px-2.5 py-1 font-mono text-xs font-medium cursor-pointer transition-colors duration-[150ms]',
                      active
                        ? 'bg-[#8C1025]/35 text-[#F5D3DA]'
                        : 'text-[#A5A9B1] hover:text-[#F2F1F0]',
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
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-[11px] border border-white/[0.08] bg-[#0E1014] px-3.5 py-2.5 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="ruby" className="font-mono">
                Avaliados: {formatIntegerPtBr(rankingsData.universe.evaluatedCount)} de{' '}
                {formatIntegerPtBr(rankingsData.universe.totalActiveCatalogCount)} veículos ativos —{' '}
                {rankingsData.universe.coveragePercent}% de cobertura
              </Badge>
              {rankingsData.universe.baselineMonth && rankingsData.universe.referenceMonth ? (
                <span className="font-mono text-[11px] text-[#A5A9B1]">
                  Janela: {rankingsData.universe.baselineMonth} →{' '}
                  {rankingsData.universe.referenceMonth}
                </span>
              ) : rankingsData.universe.referenceMonth ? (
                <span className="font-mono text-[11px] text-[#A5A9B1]">
                  Ref. {rankingsData.universe.referenceMonth}
                </span>
              ) : null}
            </div>
          </div>
        ) : null}

        {rankingsQuery.isLoading ? (
          <div className="space-y-2" role="status" aria-label="Carregando ranking FIPE">
            {Array.from({ length: 5 }).map((_, idx) => (
              <Skeleton key={idx} className="h-11 w-full rounded-[10px]" />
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
            icon={<TrendingUp className="h-4 w-4 text-[#DC7387]" aria-hidden="true" />}
          />
        ) : rankingsData?.databaseState === 'empty' || !rankingsData || rankingsData.items.length === 0 ? (
          <EmptyState
            compact
            eyebrow="Sem base suficiente"
            title="Nenhum veículo elegível para este ranking e período"
            description={
              rankingsData?.universe.methodologyNote ??
              'O ranking só é calculado sobre veículos com observações válidas na janela selecionada.'
            }
            icon={<TrendingUp className="h-4 w-4 text-[#DC7387]" aria-hidden="true" />}
          />
        ) : (
          <div
            role="region"
            aria-label="Tabela de ranking de variações FIPE"
            tabIndex={0}
            className="rpm-surface-solid overflow-x-auto rounded-[14px] bg-[#111316]"
          >
            <table className="w-full min-w-[640px] border-collapse text-left text-xs">
              <caption className="sr-only">
                Ranking de veículos por variação ou valor de referência FIPE no período selecionado.
              </caption>
              <thead className="bg-[#15181D] border-b border-white/[0.1]">
                <tr>
                  <th scope="col" className="w-12 px-3 py-3 text-center font-medium text-[#A5A9B1]">
                    #
                  </th>
                  <th scope="col" className="px-4 py-3 font-medium text-[#A5A9B1]">
                    Veículo
                  </th>
                  <th scope="col" className="px-4 py-3 text-right font-medium text-[#A5A9B1]">
                    FIPE atual
                  </th>
                  <th scope="col" className="px-4 py-3 text-right font-medium text-[#A5A9B1]">
                    Base anterior
                  </th>
                  <th scope="col" className="px-4 py-3 text-right font-medium text-[#A5A9B1]">
                    Variação
                  </th>
                  <th scope="col" className="px-4 py-3 text-right font-medium text-[#A5A9B1]">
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
                      ? 'text-[#4ADE80]'
                      : dir === 'down'
                        ? 'text-[#F27482]'
                        : 'text-[#A5A9B1]';
                  const isInChart = selectedIds.includes(item.vehicleId);

                  return (
                    <tr
                      key={`${item.vehicleId}-${item.rank}`}
                      className="border-b border-white/[0.06] last:border-b-0 hover:bg-white/[0.02]"
                    >
                      <td className="px-3 py-3 text-center font-mono font-semibold text-[#A5A9B1]">
                        {item.rank}
                      </td>
                      <td className="px-4 py-3">
                        <Link
                          href={`/explorar/${encodeURIComponent(item.vehicleId)}`}
                          className="font-medium text-[#F2F1F0] hover:text-[#DC7387] transition-colors duration-[150ms]"
                        >
                          {item.identityLabel}
                        </Link>
                        <div className="mt-0.5 text-[11px] text-[#969AA3] font-mono">
                          {item.fipeCode ? `FIPE ${item.fipeCode} · ` : ''}
                          {item.fuelType}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-semibold text-[#F2F1F0] tabular-nums whitespace-nowrap">
                        <div>{formatBrlDisplay(item.currentPriceBrl)}</div>
                        <div className="text-[10px] font-normal text-[#969AA3]">
                          {item.referenceMonth}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-[#C8CCD4] tabular-nums whitespace-nowrap">
                        {item.baselinePriceBrl ? (
                          <>
                            <div>{formatBrlDisplay(item.baselinePriceBrl)}</div>
                            <div className="text-[10px] text-[#969AA3]">
                              {item.baselineMonth ?? '—'}
                            </div>
                          </>
                        ) : (
                          <span className="text-[#7F848F]">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums whitespace-nowrap">
                        {item.percentChange ? (
                          <div className={cn('inline-flex flex-col items-end', dirColor)}>
                            <span className="inline-flex items-center gap-0.5 font-semibold">
                              <DirIcon className="h-3.5 w-3.5" aria-hidden="true" />
                              {formatSignedPercent(item.percentChange)}
                            </span>
                            {item.absoluteChangeBrl ? (
                              <span className="text-[10px] text-[#A5A9B1]">
                                {formatSignedBrl(item.absoluteChangeBrl)}
                              </span>
                            ) : null}
                          </div>
                        ) : (
                          <span className="text-[#7F848F]">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <Button
                          variant={isInChart ? 'ghost' : 'secondary'}
                          size="sm"
                          disabled={isInChart || limitReached}
                          onClick={() => addVehicle(item.vehicleId, item.identityLabel)}
                          className="h-8 text-[11px]"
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
          <p className="text-[11px] text-[#969AA3] leading-relaxed">
            <strong className="text-[#C8CCD4]">Nota metodológica:</strong>{' '}
            {rankingsData.universe.methodologyNote}
          </p>
        ) : null}
      </Card>
    </div>
  );
}
