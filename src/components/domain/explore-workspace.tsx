'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useInfiniteQuery } from '@tanstack/react-query';
import {
  Calculator,
  Database,
  FilterX,
  Layers,
  Search,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react';
import type { CatalogListResponse, CatalogSort, CatalogViewMode } from '@/shared/api-contracts';
import { fetchApiJson, type ApiClientError } from '@/components/providers/query-provider';
import { Badge, Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { EmptyState, ErrorState, StaleState } from '@/components/ui/states';
import { cn } from '@/components/ui/cn';
import { mapCatalogSummaryToCardData, VehicleCard } from './vehicle-card';

const DEFAULT_BODY_OPTIONS = ['Hatch', 'Sedan', 'SUV', 'Picape', 'Coupé'] as const;

const SORT_OPTIONS: readonly { value: CatalogSort; label: string }[] = [
  { value: 'relevance', label: 'Curadoria inteligente' },
  { value: 'name_asc', label: 'Nome (A–Z)' },
  { value: 'name_desc', label: 'Nome (Z–A)' },
  { value: 'year_desc', label: 'Ano mais recente' },
  { value: 'year_asc', label: 'Ano mais antigo' },
  { value: 'fipe_desc', label: 'Maior valor FIPE' },
  { value: 'fipe_asc', label: 'Menor valor FIPE' },
] as const;

const VALID_SORTS = new Set<CatalogSort>(SORT_OPTIONS.map((opt) => opt.value));
const VALID_VIEWS = new Set<CatalogViewMode>(['curated', 'all_groups', 'raw']);

interface ExploreFiltersState {
  q: string;
  bodyType: string;
  manufacturer: string;
  model: string;
  fuel: string;
  yearFrom: string;
  yearTo: string;
  minFipeBrl: string;
  maxFipeBrl: string;
  sort: CatalogSort;
  view: CatalogViewMode;
  onlyComplete: boolean;
}

function parseFiltersFromSearchParams(params: { get: (key: string) => string | null }): ExploreFiltersState {
  const rawSort = params.get('sort');
  const sort: CatalogSort =
    rawSort && VALID_SORTS.has(rawSort as CatalogSort) ? (rawSort as CatalogSort) : 'relevance';
  const rawView = params.get('view');
  const view: CatalogViewMode =
    rawView && VALID_VIEWS.has(rawView as CatalogViewMode) ? (rawView as CatalogViewMode) : 'curated';

  return {
    q: params.get('q') ?? '',
    bodyType: params.get('bodyType') ?? '',
    manufacturer: params.get('manufacturer') ?? '',
    model: params.get('model') ?? '',
    fuel: params.get('fuel') ?? '',
    yearFrom: params.get('yearFrom') ?? '',
    yearTo: params.get('yearTo') ?? '',
    minFipeBrl: params.get('minFipeBrl') ?? '',
    maxFipeBrl: params.get('maxFipeBrl') ?? '',
    sort,
    view,
    onlyComplete: params.get('onlyComplete') === 'true',
  };
}

function buildUrlSearchParams(filters: ExploreFiltersState): URLSearchParams {
  const params = new URLSearchParams();
  if (filters.q.trim()) params.set('q', filters.q.trim());
  if (filters.bodyType) params.set('bodyType', filters.bodyType);
  if (filters.manufacturer) params.set('manufacturer', filters.manufacturer);
  if (filters.model) params.set('model', filters.model);
  if (filters.fuel) params.set('fuel', filters.fuel);
  if (filters.yearFrom.trim()) params.set('yearFrom', filters.yearFrom.trim());
  if (filters.yearTo.trim()) params.set('yearTo', filters.yearTo.trim());
  if (filters.minFipeBrl.trim()) params.set('minFipeBrl', filters.minFipeBrl.trim());
  if (filters.maxFipeBrl.trim()) params.set('maxFipeBrl', filters.maxFipeBrl.trim());
  if (filters.sort !== 'relevance') params.set('sort', filters.sort);
  if (filters.view !== 'curated') params.set('view', filters.view);
  if (filters.onlyComplete) params.set('onlyComplete', 'true');
  return params;
}

function buildCatalogApiUrl(filters: ExploreFiltersState, cursor?: string): string {
  const params = buildUrlSearchParams(filters);
  params.set('sort', filters.sort);
  params.set('view', filters.view);
  params.set('limit', '24');
  if (cursor) params.set('cursor', cursor);
  return `/api/v1/catalog?${params.toString()}`;
}

function formatIntegerPtBr(value: number): string {
  return new Intl.NumberFormat('pt-BR').format(value);
}

function CatalogGridSkeleton() {
  return (
    <div
      role="status"
      aria-label="Carregando veículos do catálogo"
      className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3"
    >
      {Array.from({ length: 6 }).map((_, index) => (
        <div
          key={index}
          aria-hidden="true"
          className="rounded-[16px] border border-white/[0.08] bg-[#111316] p-4 space-y-3.5"
        >
          <Skeleton className="aspect-[16/9] w-full rounded-[12px]" />
          <div className="space-y-1.5">
            <Skeleton className="h-3 w-24" />
            <Skeleton className="h-5 w-44" />
            <Skeleton className="h-3 w-3/4" />
          </div>
          <Skeleton className="h-14 w-full rounded-[11px]" />
          <div className="flex gap-2">
            <Skeleton className="h-9 flex-1 rounded-[10px]" />
            <Skeleton className="h-9 w-9 rounded-[10px]" />
            <Skeleton className="h-9 w-9 rounded-[10px]" />
          </div>
        </div>
      ))}
      <span className="sr-only">Carregando catálogo real de veículos...</span>
    </div>
  );
}

export function ExploreWorkspace() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const initialFilters = useMemo(() => parseFiltersFromSearchParams(searchParams), [searchParams]);

  const [filters, setFilters] = useState<ExploreFiltersState>(initialFilters);
  const [searchInput, setSearchInput] = useState<string>(initialFilters.q);
  const [showAdvancedOnMobile, setShowAdvancedOnMobile] = useState<boolean>(false);
  const isFirstUrlSync = useRef(true);

  // Debounce search input (250ms) into active query filter
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setFilters((prev) => (prev.q === searchInput ? prev : { ...prev, q: searchInput }));
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  // Synchronize filters -> shareable URL without scroll jump
  useEffect(() => {
    if (isFirstUrlSync.current) {
      isFirstUrlSync.current = false;
      return;
    }
    const nextParams = buildUrlSearchParams(filters);
    const nextQuery = nextParams.toString();
    const currentQuery = searchParams.toString();
    if (nextQuery !== currentQuery) {
      const target = nextQuery ? `${pathname}?${nextQuery}` : pathname;
      router.replace(target, { scroll: false });
    }
  }, [filters, pathname, router, searchParams]);

  const catalogQuery = useInfiniteQuery<CatalogListResponse, ApiClientError>({
    queryKey: ['catalog', filters],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam, signal }) =>
      fetchApiJson<CatalogListResponse>(
        buildCatalogApiUrl(filters, typeof pageParam === 'string' ? pageParam : undefined),
        signal,
      ),
    getNextPageParam: (lastPage) => lastPage.data.pagination.nextCursor ?? undefined,
  });

  const firstPage = catalogQuery.data?.pages[0];
  const databaseState = firstPage?.data.databaseState ?? 'ready';
  const facets = firstPage?.data.facets;
  const totalMatched = firstPage?.data.pagination.totalMatched ?? 0;
  const totalRawVersions = firstPage?.data.pagination.totalRawVersions;
  const latestReferenceMonth = firstPage?.meta.latestReferenceMonth ?? null;
  const isStale = firstPage?.meta.stale ?? false;

  const items = useMemo(() => {
    const pages = catalogQuery.data?.pages ?? [];
    const seen = new Set<string>();
    const merged = [];
    for (const page of pages) {
      for (const item of page.data.items) {
        if (!seen.has(item.id)) {
          seen.add(item.id);
          merged.push(item);
        }
      }
    }
    return merged;
  }, [catalogQuery.data?.pages]);

  const activeFilterCount = useMemo(() => {
    let count = 0;
    if (filters.q.trim()) count += 1;
    if (filters.bodyType) count += 1;
    if (filters.manufacturer) count += 1;
    if (filters.model) count += 1;
    if (filters.fuel) count += 1;
    if (filters.yearFrom.trim()) count += 1;
    if (filters.yearTo.trim()) count += 1;
    if (filters.minFipeBrl.trim()) count += 1;
    if (filters.maxFipeBrl.trim()) count += 1;
    if (filters.onlyComplete) count += 1;
    return count;
  }, [filters]);

  function resetAllFilters() {
    setSearchInput('');
    setFilters({
      q: '',
      bodyType: '',
      manufacturer: '',
      model: '',
      fuel: '',
      yearFrom: '',
      yearTo: '',
      minFipeBrl: '',
      maxFipeBrl: '',
      sort: 'relevance',
      view: 'curated',
      onlyComplete: false,
    });
  }

  function handleExpandModelVersions(_manufacturer: string, model: string) {
    setFilters((prev) => ({
      ...prev,
      model,
      view: 'all_groups',
    }));
  }

  const coverageSummary = useMemo(() => {
    let curated = 0;
    let pbev = 0;
    for (const item of items) {
      if (item.coverageTier === 'curated_complete') curated += 1;
      else if (item.coverageTier === 'fipe_pbev') pbev += 1;
    }
    return { curated, pbev };
  }, [items]);

  const bodyPills = useMemo(() => {
    if (facets && facets.bodyTypes.length > 0) {
      return facets.bodyTypes;
    }
    return DEFAULT_BODY_OPTIONS.map((name) => ({ name, count: 0 }));
  }, [facets]);

  return (
    <div className="space-y-5">
      {/* Unified Search & Filter Control Panel */}
      <Card className="p-4 space-y-4">
        {/* Row 1: Search + Sort + Complete Specs Switch */}
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#A5A9B1]"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              placeholder="Buscar por fabricante, modelo, versão, ano ou código FIPE (ex.: Corolla 2026, Onix, 004519-5)..."
              aria-label="Pesquisar no catálogo de veículos"
              className="h-10 w-full rounded-[10px] border border-white/[0.1] bg-[#16191F] pl-10 pr-9 text-xs sm:text-[13px] text-[#F2F1F0] placeholder:text-[#8E939E] transition-colors duration-[150ms] focus:border-[#DC7387]/70 focus:outline-none"
            />
            {searchInput ? (
              <button
                type="button"
                aria-label="Limpar busca"
                onClick={() => {
                  setSearchInput('');
                  setFilters((prev) => ({ ...prev, q: '' }));
                }}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 inline-flex h-6 w-6 items-center justify-center rounded-md text-[#A5A9B1] hover:bg-white/[0.08] hover:text-[#F2F1F0] cursor-pointer"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <label className="inline-flex items-center gap-2 text-xs text-[#A5A9B1]">
              <span className="sr-only">Ordenar resultados</span>
              <select
                aria-label="Ordenar catálogo"
                value={filters.sort}
                onChange={(event) =>
                  setFilters((prev) => ({
                    ...prev,
                    sort: event.target.value as CatalogSort,
                  }))
                }
                className="h-10 rounded-[10px] border border-white/[0.1] bg-[#16191F] px-3 text-xs font-medium text-[#F2F1F0] focus:border-[#DC7387]/70 focus:outline-none cursor-pointer"
              >
                {SORT_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value} className="bg-[#111316]">
                    {option.label}
                  </option>
                ))}
              </select>
            </label>

            {/* Accessible Switch: Only Complete Curated Specs */}
            <button
              type="button"
              role="switch"
              aria-checked={filters.onlyComplete}
              onClick={() =>
                setFilters((prev) => ({ ...prev, onlyComplete: !prev.onlyComplete }))
              }
              className={cn(
                'inline-flex h-10 items-center gap-2.5 rounded-[10px] border px-3 text-xs font-medium cursor-pointer select-none',
                'transition-[background-color,border-color,color] duration-[180ms] ease-[cubic-bezier(0.22,1,0.36,1)]',
                filters.onlyComplete
                  ? 'border-[#D45368]/50 bg-[#8C1025]/22 text-[#F5D3DA]'
                  : 'border-white/[0.1] bg-[#16191F] text-[#A5A9B1] hover:border-white/[0.18] hover:text-[#F2F1F0]',
              )}
            >
              <span
                aria-hidden="true"
                className={cn(
                  'relative inline-flex h-4 w-7 items-center rounded-full transition-colors duration-[180ms]',
                  filters.onlyComplete ? 'bg-[#D45368]' : 'bg-[#353941]',
                )}
              >
                <span
                  className={cn(
                    'inline-block h-3 w-3 rounded-full bg-[#F2F1F0] transition-transform duration-[180ms] ease-[cubic-bezier(0.22,1,0.36,1)]',
                    filters.onlyComplete ? 'translate-x-3.5' : 'translate-x-0.5',
                  )}
                />
              </span>
              <span>Apenas com ficha completa</span>
            </button>

            <Button
              variant="ghost"
              size="sm"
              className="lg:hidden h-10"
              aria-expanded={showAdvancedOnMobile}
              onClick={() => setShowAdvancedOnMobile((prev) => !prev)}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Filtros</span>
              {activeFilterCount > 0 ? (
                <Badge variant="ruby" className="px-1.5 py-0 text-[10px]">
                  {activeFilterCount}
                </Badge>
              ) : null}
            </Button>
          </div>
        </div>

        {/* Row 2: Body-Type Quick Chips */}
        <div
          className="flex flex-wrap items-center gap-1.5"
          role="group"
          aria-label="Filtrar por carroceria"
        >
          <button
            type="button"
            aria-pressed={filters.bodyType === ''}
            onClick={() => setFilters((prev) => ({ ...prev, bodyType: '' }))}
            className={cn(
              'rounded-[9px] border px-3 py-1.5 text-xs font-medium transition-colors duration-[170ms] cursor-pointer',
              filters.bodyType === ''
                ? 'border-[#D45368]/55 bg-[#8C1025]/25 text-[#F5D3DA]'
                : 'border-white/[0.08] bg-[#16191F] text-[#A5A9B1] hover:border-white/[0.18] hover:text-[#F2F1F0]',
            )}
          >
            Todas as carrocerias
          </button>

          {bodyPills.map((body) => {
            const active = filters.bodyType === body.name;
            return (
              <button
                key={body.name}
                type="button"
                aria-pressed={active}
                onClick={() =>
                  setFilters((prev) => ({
                    ...prev,
                    bodyType: prev.bodyType === body.name ? '' : body.name,
                  }))
                }
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-[9px] border px-3 py-1.5 text-xs font-medium transition-colors duration-[170ms] cursor-pointer',
                  active
                    ? 'border-[#D45368]/55 bg-[#8C1025]/25 text-[#F5D3DA]'
                    : 'border-white/[0.08] bg-[#16191F] text-[#A5A9B1] hover:border-white/[0.18] hover:text-[#F2F1F0]',
                )}
              >
                <span>{body.name}</span>
                {body.count > 0 ? (
                  <span className="font-mono text-[10px] text-[#969AA3]">
                    {formatIntegerPtBr(body.count)}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>

        {/* Row 3: Combinable Facets & Ranges (Always visible on desktop, toggled on mobile) */}
        <div
          className={cn(
            'grid-cols-1 gap-2.5 border-t border-white/[0.07] pt-3.5 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-6',
            showAdvancedOnMobile ? 'grid' : 'hidden lg:grid',
          )}
        >
          {/* Manufacturer */}
          <div className="space-y-1">
            <label htmlFor="explore-manufacturer" className="block text-[11px] font-medium text-[#A5A9B1]">
              Fabricante
            </label>
            <select
              id="explore-manufacturer"
              value={filters.manufacturer}
              onChange={(event) =>
                setFilters((prev) => ({ ...prev, manufacturer: event.target.value }))
              }
              className="h-9 w-full rounded-[9px] border border-white/[0.1] bg-[#16191F] px-2.5 text-xs text-[#F2F1F0] focus:border-[#DC7387]/70 focus:outline-none cursor-pointer"
            >
              <option value="" className="bg-[#111316]">
                Todos os fabricantes
              </option>
              {(facets?.manufacturers ?? []).map((m) => (
                <option key={m.slug} value={m.slug} className="bg-[#111316]">
                  {m.name} ({formatIntegerPtBr(m.count)})
                </option>
              ))}
            </select>
          </div>

          {/* Fuel */}
          <div className="space-y-1">
            <label htmlFor="explore-fuel" className="block text-[11px] font-medium text-[#A5A9B1]">
              Combustível
            </label>
            <select
              id="explore-fuel"
              value={filters.fuel}
              onChange={(event) => setFilters((prev) => ({ ...prev, fuel: event.target.value }))}
              className="h-9 w-full rounded-[9px] border border-white/[0.1] bg-[#16191F] px-2.5 text-xs text-[#F2F1F0] focus:border-[#DC7387]/70 focus:outline-none cursor-pointer"
            >
              <option value="" className="bg-[#111316]">
                Todos
              </option>
              {(facets?.fuels ?? []).map((f) => (
                <option key={f.name} value={f.name} className="bg-[#111316]">
                  {f.name} ({formatIntegerPtBr(f.count)})
                </option>
              ))}
            </select>
          </div>

          {/* Year From */}
          <div className="space-y-1">
            <label htmlFor="explore-year-from" className="block text-[11px] font-medium text-[#A5A9B1]">
              Ano mínimo
            </label>
            <input
              id="explore-year-from"
              type="number"
              inputMode="numeric"
              min={facets?.yearRange.min ?? 1980}
              max={facets?.yearRange.max ?? 2030}
              placeholder={facets?.yearRange.min ? String(facets.yearRange.min) : 'Ex.: 2015'}
              value={filters.yearFrom}
              onChange={(event) =>
                setFilters((prev) => ({ ...prev, yearFrom: event.target.value }))
              }
              className="h-9 w-full rounded-[9px] border border-white/[0.1] bg-[#16191F] px-2.5 font-mono text-xs text-[#F2F1F0] placeholder:text-[#7F848F] focus:border-[#DC7387]/70 focus:outline-none"
            />
          </div>

          {/* Year To */}
          <div className="space-y-1">
            <label htmlFor="explore-year-to" className="block text-[11px] font-medium text-[#A5A9B1]">
              Ano máximo
            </label>
            <input
              id="explore-year-to"
              type="number"
              inputMode="numeric"
              min={facets?.yearRange.min ?? 1980}
              max={facets?.yearRange.max ?? 2030}
              placeholder={facets?.yearRange.max ? String(facets.yearRange.max) : 'Ex.: 2026'}
              value={filters.yearTo}
              onChange={(event) =>
                setFilters((prev) => ({ ...prev, yearTo: event.target.value }))
              }
              className="h-9 w-full rounded-[9px] border border-white/[0.1] bg-[#16191F] px-2.5 font-mono text-xs text-[#F2F1F0] placeholder:text-[#7F848F] focus:border-[#DC7387]/70 focus:outline-none"
            />
          </div>

          {/* Min FIPE */}
          <div className="space-y-1">
            <label htmlFor="explore-fipe-min" className="block text-[11px] font-medium text-[#A5A9B1]">
              FIPE mín. (R$)
            </label>
            <input
              id="explore-fipe-min"
              type="number"
              inputMode="numeric"
              min={0}
              step={5000}
              placeholder="Ex.: 40000"
              value={filters.minFipeBrl}
              onChange={(event) =>
                setFilters((prev) => ({ ...prev, minFipeBrl: event.target.value }))
              }
              className="h-9 w-full rounded-[9px] border border-white/[0.1] bg-[#16191F] px-2.5 font-mono text-xs text-[#F2F1F0] placeholder:text-[#7F848F] focus:border-[#DC7387]/70 focus:outline-none"
            />
          </div>

          {/* Max FIPE */}
          <div className="space-y-1">
            <label htmlFor="explore-fipe-max" className="block text-[11px] font-medium text-[#A5A9B1]">
              FIPE máx. (R$)
            </label>
            <input
              id="explore-fipe-max"
              type="number"
              inputMode="numeric"
              min={0}
              step={5000}
              placeholder="Ex.: 150000"
              value={filters.maxFipeBrl}
              onChange={(event) =>
                setFilters((prev) => ({ ...prev, maxFipeBrl: event.target.value }))
              }
              className="h-9 w-full rounded-[9px] border border-white/[0.1] bg-[#16191F] px-2.5 font-mono text-xs text-[#F2F1F0] placeholder:text-[#7F848F] focus:border-[#DC7387]/70 focus:outline-none"
            />
          </div>
        </div>

        {/* Summary & Active Filter Clear Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-3 text-xs">
          <div className="flex flex-wrap items-center gap-2 text-[#A5A9B1]">
            {catalogQuery.isLoading ? (
              <span>Consultando catálogo...</span>
            ) : catalogQuery.isError ? (
              <span className="text-[#F27482]">Falha ao consultar o catálogo</span>
            ) : databaseState === 'ready' ? (
              <>
                <span className="font-mono font-semibold text-[#F2F1F0] tabular-nums">
                  {formatIntegerPtBr(totalMatched)}
                </span>
                <span>
                  {filters.onlyComplete
                    ? totalMatched === 1
                      ? 'versão com ficha técnica enriquecida'
                      : 'versões com ficha técnica enriquecida'
                    : totalMatched === 1
                      ? 'versão no catálogo'
                      : 'versões no catálogo'}
                </span>
                {typeof totalRawVersions === 'number' && totalRawVersions > totalMatched ? (
                  <Badge variant="outline" className="font-mono text-[10px]">
                    {formatIntegerPtBr(totalRawVersions)} registros FIPE agrupados
                  </Badge>
                ) : null}
                {filters.model ? (
                  <button
                    type="button"
                    onClick={() =>
                      setFilters((prev) => ({ ...prev, model: '', view: 'curated' }))
                    }
                    className="inline-flex items-center gap-1 rounded-full border border-[#D45368]/45 bg-[#8C1025]/20 px-2.5 py-0.5 text-[10.5px] font-medium text-[#F5D3DA] hover:bg-[#8C1025]/35 cursor-pointer"
                  >
                    <span>Modelo: {filters.model}</span>
                    <X className="h-3 w-3" aria-hidden="true" />
                  </button>
                ) : null}
                {!filters.onlyComplete && items.length > 0 ? (
                  <Badge variant="outline" className="text-[10px]">
                    Nesta página: {formatIntegerPtBr(coverageSummary.curated)} ficha verificada ·{' '}
                    {formatIntegerPtBr(coverageSummary.pbev)} FIPE + PBEV
                  </Badge>
                ) : null}
                {latestReferenceMonth ? (
                  <Badge variant="outline" className="font-mono text-[10px]">
                    FIPE ref. {latestReferenceMonth}
                  </Badge>
                ) : null}
              </>
            ) : (
              <span>Nenhum registro indexado no ambiente atual</span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {databaseState === 'ready' ? (
              <button
                type="button"
                aria-pressed={filters.view === 'raw'}
                onClick={() =>
                  setFilters((prev) => ({
                    ...prev,
                    view: prev.view === 'raw' ? 'curated' : 'raw',
                  }))
                }
                className={cn(
                  'inline-flex h-8 items-center gap-1.5 rounded-[8px] border px-2.5 text-[11px] font-medium transition-colors duration-[150ms] cursor-pointer',
                  filters.view === 'raw'
                    ? 'border-[#D45368]/50 bg-[#8C1025]/22 text-[#F5D3DA]'
                    : 'border-white/[0.08] bg-white/[0.02] text-[#A5A9B1] hover:border-white/[0.16] hover:text-[#F2F1F0]',
                )}
              >
                <Layers className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  {filters.view === 'raw' ? 'Voltar ao catálogo agrupado' : 'Ver todas as versões'}
                </span>
              </button>
            ) : null}

            {activeFilterCount > 0 ? (
              <Button variant="ghost" size="sm" onClick={resetAllFilters} className="h-8 text-xs">
                <FilterX className="h-3.5 w-3.5 text-[#DC7387]" aria-hidden="true" />
                <span>Limpar filtros ({activeFilterCount})</span>
              </Button>
            ) : null}
          </div>
        </div>
      </Card>

      {/* Stale Reference Banner */}
      {isStale ? (
        <StaleState
          title="Referência FIPE sujeita a atualização"
          description="Os valores exibidos correspondem à última carga válida publicada no catálogo e podem estar em mês anterior ao vigente."
          lastUpdatedLabel={latestReferenceMonth ? `Ref. ${latestReferenceMonth}` : undefined}
        />
      ) : null}

      {/* Main Content Area: Loading / Error / Empty / Real Results Grid */}
      {catalogQuery.isLoading ? (
        <CatalogGridSkeleton />
      ) : catalogQuery.isError ? (
        <ErrorState
          title="Não foi possível carregar o catálogo"
          message={catalogQuery.error.message}
          requestId={catalogQuery.error.requestId}
          onRetry={() => {
            void catalogQuery.refetch();
          }}
        />
      ) : databaseState === 'not_configured' ? (
        <EmptyState
          eyebrow="Ambiente local sem banco conectado"
          title="Banco PostgreSQL Neon ainda não conectado ao ambiente local"
          description="Configure DATABASE_URL em .env.local e execute pnpm run db:migrate && pnpm run etl:run para popular o catálogo real FIPE + Inmetro PBEV. Nenhum veículo ou preço fictício é exibido."
          icon={<Database className="h-4 w-4 text-[#DC7387]" aria-hidden="true" />}
          action={
            <Link href="/simuladores">
              <Button variant="primary" size="sm">
                <Calculator className="h-3.5 w-3.5" aria-hidden="true" />
                Abrir simuladores ativos
              </Button>
            </Link>
          }
        />
      ) : databaseState === 'empty' ? (
        <EmptyState
          eyebrow="Catálogo vazio"
          title="Catálogo aguardando primeira carga ETL"
          description="O banco PostgreSQL está acessível, mas ainda não recebeu a carga inicial FIPE e Inmetro PBEV. Execute pnpm run etl:run para publicar as versões canônicas."
          icon={<Database className="h-4 w-4 text-[#DC7387]" aria-hidden="true" />}
          action={
            <Link href="/simuladores">
              <Button variant="secondary" size="sm">
                <Calculator className="h-3.5 w-3.5" aria-hidden="true" />
                Explorar simuladores
              </Button>
            </Link>
          }
        />
      ) : items.length === 0 ? (
        <EmptyState
          eyebrow="Sem correspondências"
          title="Nenhum veículo corresponde aos filtros aplicados"
          description={
            filters.q.trim()
              ? `Não encontramos versões para "${filters.q.trim()}" com a combinação atual de filtros.`
              : 'Ajuste a carroceria, faixa de ano, faixa FIPE ou desative o filtro de ficha completa.'
          }
          icon={<Sparkles className="h-4 w-4 text-[#DC7387]" aria-hidden="true" />}
          action={
            <Button variant="primary" size="sm" onClick={resetAllFilters}>
              <FilterX className="h-3.5 w-3.5" aria-hidden="true" />
              Limpar filtros
            </Button>
          }
        />
      ) : (
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {items.map((item) => (
              <VehicleCard
                key={item.id}
                vehicle={mapCatalogSummaryToCardData(item)}
                onShowAllModelVersions={
                  filters.view === 'curated' && !filters.model
                    ? handleExpandModelVersions
                    : undefined
                }
              />
            ))}
          </div>

          {/* Cursor Pagination Footer */}
          <div className="flex flex-col items-center justify-between gap-3 rounded-[14px] border border-white/[0.08] bg-[#111316] px-4 py-3.5 sm:flex-row">
            <p className="text-xs text-[#A5A9B1]">
              Exibindo{' '}
              <span className="font-mono font-semibold text-[#F2F1F0] tabular-nums">
                {formatIntegerPtBr(items.length)}
              </span>{' '}
              de{' '}
              <span className="font-mono font-semibold text-[#F2F1F0] tabular-nums">
                {formatIntegerPtBr(totalMatched)}
              </span>{' '}
              versões compatíveis
            </p>

            {catalogQuery.hasNextPage ? (
              <Button
                variant="secondary"
                size="sm"
                loading={catalogQuery.isFetchingNextPage}
                onClick={() => {
                  void catalogQuery.fetchNextPage();
                }}
              >
                Carregar mais
              </Button>
            ) : (
              <span className="text-[11px] text-[#969AA3]">Fim dos resultados para este filtro</span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
