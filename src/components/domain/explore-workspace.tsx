'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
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
import { Badge } from '@/components/ui/card';
import { Button, ButtonLink } from '@/components/ui/button';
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

function parseFiltersFromSearchParams(params: {
  get: (key: string) => string | null;
}): ExploreFiltersState {
  const rawSort = params.get('sort');
  const sort: CatalogSort =
    rawSort && VALID_SORTS.has(rawSort as CatalogSort) ? (rawSort as CatalogSort) : 'relevance';
  const rawView = params.get('view');
  const view: CatalogViewMode =
    rawView && VALID_VIEWS.has(rawView as CatalogViewMode)
      ? (rawView as CatalogViewMode)
      : 'curated';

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
      className="grid grid-cols-1 gap-x-6 gap-y-10 pt-2 md:grid-cols-2 xl:grid-cols-3"
    >
      {Array.from({ length: 6 }).map((_, index) => (
        <div key={index} aria-hidden="true" className="pt-8">
          <div className="space-y-4 rounded-[18px] border border-white/[0.08] bg-rpm-surface px-5 pb-5">
            <Skeleton className="-mt-8 aspect-[16/10] w-full rounded-[14px]" />
            <div className="space-y-2 pt-1">
              <Skeleton className="h-3 w-24" />
              <Skeleton className="h-5 w-44" />
              <Skeleton className="h-3.5 w-3/4" />
            </div>
            <div className="space-y-2 border-t border-white/[0.06] pt-3">
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-4/5" />
            </div>
            <div className="flex gap-2 border-t border-white/[0.06] pt-3">
              <Skeleton className="h-9 flex-1 rounded-[10px]" />
              <Skeleton className="h-9 w-24 rounded-[10px]" />
              <Skeleton className="h-9 w-9 rounded-[10px]" />
            </div>
          </div>
        </div>
      ))}
      <span className="sr-only">Carregando catálogo real de veículos...</span>
    </div>
  );
}

interface ActiveFilterChip {
  key: string;
  label: string;
  onRemove: () => void;
}

export function ExploreWorkspace() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const initialFilters = useMemo(() => parseFiltersFromSearchParams(searchParams), [searchParams]);

  const [filters, setFilters] = useState<ExploreFiltersState>(initialFilters);
  const [searchInput, setSearchInput] = useState<string>(initialFilters.q);
  const [showAdvancedFilters, setShowAdvancedFilters] = useState<boolean>(false);
  const isFirstUrlSync = useRef(true);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setFilters((prev) => (prev.q === searchInput ? prev : { ...prev, q: searchInput }));
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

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

  const advancedFilterCount = useMemo(() => {
    let count = 0;
    if (filters.manufacturer) count += 1;
    if (filters.fuel) count += 1;
    if (filters.yearFrom.trim()) count += 1;
    if (filters.yearTo.trim()) count += 1;
    if (filters.minFipeBrl.trim()) count += 1;
    if (filters.maxFipeBrl.trim()) count += 1;
    return count;
  }, [filters]);

  const activeFilterCount = useMemo(() => {
    let count = advancedFilterCount;
    if (filters.q.trim()) count += 1;
    if (filters.bodyType) count += 1;
    if (filters.model) count += 1;
    if (filters.onlyComplete) count += 1;
    return count;
  }, [advancedFilterCount, filters.bodyType, filters.model, filters.onlyComplete, filters.q]);

  const activeFilterChips = useMemo<ActiveFilterChip[]>(() => {
    const chips: ActiveFilterChip[] = [];

    if (filters.q.trim()) {
      chips.push({
        key: 'q',
        label: `Busca: "${filters.q.trim()}"`,
        onRemove: () => {
          setSearchInput('');
          setFilters((prev) => ({ ...prev, q: '' }));
        },
      });
    }
    if (filters.bodyType) {
      chips.push({
        key: 'bodyType',
        label: `Carroceria: ${filters.bodyType}`,
        onRemove: () => setFilters((prev) => ({ ...prev, bodyType: '' })),
      });
    }
    if (filters.manufacturer) {
      const mfrName =
        facets?.manufacturers.find((m) => m.slug === filters.manufacturer)?.name ??
        filters.manufacturer;
      chips.push({
        key: 'manufacturer',
        label: `Fabricante: ${mfrName}`,
        onRemove: () => setFilters((prev) => ({ ...prev, manufacturer: '' })),
      });
    }
    if (filters.model) {
      chips.push({
        key: 'model',
        label: `Modelo: ${filters.model}`,
        onRemove: () => setFilters((prev) => ({ ...prev, model: '', view: 'curated' })),
      });
    }
    if (filters.fuel) {
      chips.push({
        key: 'fuel',
        label: `Combustível: ${filters.fuel}`,
        onRemove: () => setFilters((prev) => ({ ...prev, fuel: '' })),
      });
    }
    if (filters.yearFrom.trim()) {
      chips.push({
        key: 'yearFrom',
        label: `Ano mín.: ${filters.yearFrom.trim()}`,
        onRemove: () => setFilters((prev) => ({ ...prev, yearFrom: '' })),
      });
    }
    if (filters.yearTo.trim()) {
      chips.push({
        key: 'yearTo',
        label: `Ano máx.: ${filters.yearTo.trim()}`,
        onRemove: () => setFilters((prev) => ({ ...prev, yearTo: '' })),
      });
    }
    if (filters.minFipeBrl.trim()) {
      chips.push({
        key: 'minFipeBrl',
        label: `FIPE mín.: R$ ${filters.minFipeBrl.trim()}`,
        onRemove: () => setFilters((prev) => ({ ...prev, minFipeBrl: '' })),
      });
    }
    if (filters.maxFipeBrl.trim()) {
      chips.push({
        key: 'maxFipeBrl',
        label: `FIPE máx.: R$ ${filters.maxFipeBrl.trim()}`,
        onRemove: () => setFilters((prev) => ({ ...prev, maxFipeBrl: '' })),
      });
    }
    if (filters.onlyComplete) {
      chips.push({
        key: 'onlyComplete',
        label: 'Apenas ficha completa',
        onRemove: () => setFilters((prev) => ({ ...prev, onlyComplete: false })),
      });
    }

    return chips;
  }, [facets?.manufacturers, filters]);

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
    <div className="space-y-8">
      {/* Open Quiet Architectural Discovery Bar (No heavy container box) */}
      <section aria-label="Busca e filtros do catálogo" className="space-y-4 border-b border-white/[0.08] pb-6">
        {/* Row 1: Protagonist Search Spotlight + Sort + Collapsible Filters Button */}
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
          <div className="rpm-search-spotlight flex min-h-[48px] flex-1 items-center px-4">
            <Search
              className="h-4 w-4 shrink-0 text-rpm-secondary"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              placeholder="Buscar por fabricante, modelo, versão, ano ou código FIPE (ex.: Corolla 2026, Onix, 004519-5)..."
              aria-label="Pesquisar no catálogo de veículos"
              className="min-h-[46px] w-full bg-transparent px-3 text-xs sm:text-sm text-rpm-text placeholder:text-rpm-muted focus:outline-none"
            />
            {searchInput ? (
              <button
                type="button"
                aria-label="Limpar busca"
                onClick={() => {
                  setSearchInput('');
                  setFilters((prev) => ({ ...prev, q: '' }));
                }}
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-rpm-secondary transition-colors duration-[150ms] hover:bg-white/[0.08] hover:text-rpm-text cursor-pointer"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <label className="inline-flex flex-1 items-center gap-2 text-xs text-rpm-secondary sm:flex-initial">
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
                className="rpm-input min-h-[44px] w-full rounded-full px-4 text-xs font-medium sm:w-auto sm:min-w-[204px] cursor-pointer"
              >
                {SORT_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value} className="bg-rpm-surface">
                    {option.label}
                  </option>
                ))}
              </select>
            </label>

            <Button
              variant={showAdvancedFilters || advancedFilterCount > 0 ? 'secondary' : 'ghost'}
              size="md"
              aria-expanded={showAdvancedFilters}
              aria-controls="explore-advanced-filters"
              onClick={() => setShowAdvancedFilters((prev) => !prev)}
              className={cn(
                'rounded-full px-4',
                advancedFilterCount > 0 && 'border-rpm-ruby-light/45 text-rpm-ruby-soft',
              )}
            >
              <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
              <span>
                Filtros{advancedFilterCount > 0 ? ` (${advancedFilterCount})` : ''}
              </span>
            </Button>
          </div>
        </div>

        {/* Row 2: Open Body-Type Chips Rail + Complete-Specs Switch */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div
            className="flex items-center gap-2 overflow-x-auto pb-0.5 rpm-scrollbar-none sm:flex-wrap sm:overflow-visible sm:pb-0"
            role="group"
            aria-label="Filtrar por carroceria"
          >
            <button
              type="button"
              aria-pressed={filters.bodyType === ''}
              onClick={() => setFilters((prev) => ({ ...prev, bodyType: '' }))}
              className={cn(
                'min-h-[38px] sm:min-h-[34px] shrink-0 rounded-full border px-3.5 text-xs font-medium transition-colors duration-[170ms] cursor-pointer',
                filters.bodyType === ''
                  ? 'border-rpm-ruby-light/55 bg-rpm-ruby/28 text-rpm-ruby-soft'
                  : 'border-white/[0.09] bg-transparent text-rpm-secondary hover:border-white/[0.2] hover:bg-white/[0.04] hover:text-rpm-text',
              )}
            >
              Todas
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
                    'inline-flex min-h-[38px] sm:min-h-[34px] shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-xs font-medium transition-colors duration-[170ms] cursor-pointer',
                    active
                      ? 'border-rpm-ruby-light/55 bg-rpm-ruby/28 text-rpm-ruby-soft'
                      : 'border-white/[0.09] bg-transparent text-rpm-secondary hover:border-white/[0.2] hover:bg-white/[0.04] hover:text-rpm-text',
                  )}
                >
                  <span>{body.name}</span>
                  {body.count > 0 ? (
                    <span className="font-mono text-[11px] text-rpm-muted tabular-nums">
                      {formatIntegerPtBr(body.count)}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={filters.onlyComplete}
            onClick={() =>
              setFilters((prev) => ({ ...prev, onlyComplete: !prev.onlyComplete }))
            }
            className={cn(
              'inline-flex min-h-[38px] sm:min-h-[34px] shrink-0 items-center gap-2.5 self-start rounded-full border px-3.5 text-xs font-medium cursor-pointer select-none sm:self-auto',
              'transition-[background-color,border-color,color] duration-[180ms] ease-[cubic-bezier(0.22,1,0.36,1)]',
              filters.onlyComplete
                ? 'border-rpm-ruby-light/55 bg-rpm-ruby/25 text-rpm-ruby-soft'
                : 'border-white/[0.09] bg-transparent text-rpm-secondary hover:border-white/[0.2] hover:bg-white/[0.04] hover:text-rpm-text',
            )}
          >
            <span
              aria-hidden="true"
              className={cn(
                'relative inline-flex h-4 w-7 items-center rounded-full transition-colors duration-[180ms]',
                filters.onlyComplete ? 'bg-rpm-ruby-light' : 'bg-rpm-border',
              )}
            >
              <span
                className={cn(
                  'inline-block h-3 w-3 rounded-full bg-rpm-text transition-transform duration-[180ms] ease-[cubic-bezier(0.22,1,0.36,1)]',
                  filters.onlyComplete ? 'translate-x-3.5' : 'translate-x-0.5',
                )}
              />
            </span>
            <span>Apenas com ficha completa</span>
          </button>
        </div>

        {/* Collapsible Advanced Filters Tray (Progressive Disclosure) */}
        {showAdvancedFilters ? (
          <div
            id="explore-advanced-filters"
            className="rpm-reveal space-y-3.5 rounded-[16px] border border-white/[0.08] bg-rpm-surface/85 p-4 sm:p-5"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[11px] font-medium uppercase tracking-[0.14em] text-rpm-secondary">
                Filtros avançados
              </span>
              <button
                type="button"
                onClick={() => setShowAdvancedFilters(false)}
                className="inline-flex min-h-[32px] items-center gap-1 rounded-[8px] px-2.5 text-xs text-rpm-secondary transition-colors duration-[150ms] hover:bg-white/[0.06] hover:text-rpm-text cursor-pointer"
              >
                <span>Recolher</span>
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-6">
              <div className="space-y-1.5">
                <label
                  htmlFor="explore-manufacturer"
                  className="block text-[11px] font-medium text-rpm-secondary"
                >
                  Fabricante
                </label>
                <select
                  id="explore-manufacturer"
                  value={filters.manufacturer}
                  onChange={(event) =>
                    setFilters((prev) => ({ ...prev, manufacturer: event.target.value }))
                  }
                  className="rpm-input px-3 text-xs cursor-pointer"
                >
                  <option value="" className="bg-rpm-surface">
                    Todos os fabricantes
                  </option>
                  {(facets?.manufacturers ?? []).map((m) => (
                    <option key={m.slug} value={m.slug} className="bg-rpm-surface">
                      {m.name} ({formatIntegerPtBr(m.count)})
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="explore-fuel"
                  className="block text-[11px] font-medium text-rpm-secondary"
                >
                  Combustível
                </label>
                <select
                  id="explore-fuel"
                  value={filters.fuel}
                  onChange={(event) =>
                    setFilters((prev) => ({ ...prev, fuel: event.target.value }))
                  }
                  className="rpm-input px-3 text-xs cursor-pointer"
                >
                  <option value="" className="bg-rpm-surface">
                    Todos
                  </option>
                  {(facets?.fuels ?? []).map((f) => (
                    <option key={f.name} value={f.name} className="bg-rpm-surface">
                      {f.name} ({formatIntegerPtBr(f.count)})
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="explore-year-from"
                  className="block text-[11px] font-medium text-rpm-secondary"
                >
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
                  className="rpm-input px-3 font-mono text-xs tabular-nums"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="explore-year-to"
                  className="block text-[11px] font-medium text-rpm-secondary"
                >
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
                  className="rpm-input px-3 font-mono text-xs tabular-nums"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="explore-fipe-min"
                  className="block text-[11px] font-medium text-rpm-secondary"
                >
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
                  className="rpm-input px-3 font-mono text-xs tabular-nums"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="explore-fipe-max"
                  className="block text-[11px] font-medium text-rpm-secondary"
                >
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
                  className="rpm-input px-3 font-mono text-xs tabular-nums"
                />
              </div>
            </div>
          </div>
        ) : null}

        {/* Removable Active Filter Chips */}
        {activeFilterChips.length > 0 ? (
          <div className="flex flex-wrap items-center gap-2 pt-1" aria-label="Filtros ativos">
            {activeFilterChips.map((chip) => (
              <button
                key={chip.key}
                type="button"
                onClick={chip.onRemove}
                className="inline-flex min-h-[32px] items-center gap-1.5 rounded-full border border-rpm-ruby-light/45 bg-rpm-ruby/20 px-3 text-xs font-medium text-rpm-ruby-soft transition-colors duration-[150ms] hover:bg-rpm-ruby/32 cursor-pointer"
              >
                <span>{chip.label}</span>
                <X className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              </button>
            ))}

            <Button variant="ghost" size="sm" onClick={resetAllFilters} className="rounded-full">
              <FilterX className="h-3.5 w-3.5 text-rpm-ruby-text" aria-hidden="true" />
              <span>Limpar filtros ({activeFilterCount})</span>
            </Button>
          </div>
        ) : null}

        {/* Quiet Results Summary & View Mode Toggle */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1 text-xs">
          <div className="flex flex-wrap items-center gap-2 text-rpm-secondary">
            {catalogQuery.isLoading ? (
              <span>Consultando catálogo...</span>
            ) : catalogQuery.isError ? (
              <span className="text-rpm-error">Falha ao consultar o catálogo</span>
            ) : databaseState === 'ready' ? (
              <>
                <span className="font-mono font-semibold text-rpm-text tabular-nums">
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
                  <Badge variant="outline" className="font-mono">
                    {formatIntegerPtBr(totalRawVersions)} registros FIPE agrupados
                  </Badge>
                ) : null}
                {!filters.onlyComplete && items.length > 0 ? (
                  <span className="hidden sm:inline-flex items-center gap-1.5 text-[11px] text-rpm-muted">
                    <span aria-hidden="true">·</span>
                    <span>
                      Nesta página: {formatIntegerPtBr(coverageSummary.curated)} ficha verificada ·{' '}
                      {formatIntegerPtBr(coverageSummary.pbev)} FIPE + PBEV
                    </span>
                  </span>
                ) : null}
                {latestReferenceMonth ? (
                  <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-rpm-muted">
                    <span aria-hidden="true">·</span>
                    <span>FIPE ref. {latestReferenceMonth}</span>
                  </span>
                ) : null}
              </>
            ) : (
              <span>Nenhum registro indexado no ambiente atual</span>
            )}
          </div>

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
                'inline-flex min-h-[36px] sm:min-h-[34px] items-center gap-1.5 rounded-full border px-3.5 text-xs font-medium transition-colors duration-[150ms] cursor-pointer',
                filters.view === 'raw'
                  ? 'border-rpm-ruby-light/55 bg-rpm-ruby/25 text-rpm-ruby-soft'
                  : 'border-white/[0.09] bg-transparent text-rpm-secondary hover:border-white/[0.18] hover:bg-white/[0.04] hover:text-rpm-text',
              )}
            >
              <Layers className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                {filters.view === 'raw' ? 'Voltar ao catálogo agrupado' : 'Ver todas as versões'}
              </span>
            </button>
          ) : null}
        </div>
      </section>

      {/* Stale Reference Banner */}
      {isStale ? (
        <StaleState
          title="Referência FIPE sujeita a atualização"
          description="Os valores exibidos correspondem à última carga válida publicada no catálogo e podem estar em mês anterior ao vigente."
          lastUpdatedLabel={latestReferenceMonth ? `Ref. ${latestReferenceMonth}` : undefined}
        />
      ) : null}

      {/* Main Content Area: Loading / Error / Empty / Showroom Gallery Grid */}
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
          icon={<Database className="h-4 w-4 text-rpm-ruby-text" aria-hidden="true" />}
          action={
            <ButtonLink href="/simuladores" variant="primary" size="sm">
              <Calculator className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Abrir simuladores ativos</span>
            </ButtonLink>
          }
        />
      ) : databaseState === 'empty' ? (
        <EmptyState
          eyebrow="Catálogo vazio"
          title="Catálogo aguardando primeira carga ETL"
          description="O banco PostgreSQL está acessível, mas ainda não recebeu a carga inicial FIPE e Inmetro PBEV. Execute pnpm run etl:run para publicar as versões canônicas."
          icon={<Database className="h-4 w-4 text-rpm-ruby-text" aria-hidden="true" />}
          action={
            <ButtonLink href="/simuladores" variant="secondary" size="sm">
              <Calculator className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Explorar simuladores</span>
            </ButtonLink>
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
          icon={<Sparkles className="h-4 w-4 text-rpm-ruby-text" aria-hidden="true" />}
          action={
            <Button variant="primary" size="sm" onClick={resetAllFilters}>
              <FilterX className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Limpar filtros</span>
            </Button>
          }
        />
      ) : (
        <div className="space-y-8">
          <div
            className={cn(
              'grid grid-cols-1 gap-x-6 gap-y-10 pt-2 md:grid-cols-2 xl:grid-cols-3 transition-opacity duration-[220ms]',
              catalogQuery.isFetching && !catalogQuery.isFetchingNextPage && 'opacity-75',
            )}
          >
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

          {/* Open Hairline Cursor Pagination Footer */}
          <div className="flex flex-col items-center justify-between gap-3 border-t border-white/[0.08] pt-5 sm:flex-row">
            <p className="text-xs text-rpm-secondary">
              Exibindo{' '}
              <span className="font-mono font-semibold text-rpm-text tabular-nums">
                {formatIntegerPtBr(items.length)}
              </span>{' '}
              de{' '}
              <span className="font-mono font-semibold text-rpm-text tabular-nums">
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
                className="rounded-full px-5"
              >
                Carregar mais
              </Button>
            ) : (
              <span className="text-xs text-rpm-muted">Fim dos resultados para este filtro</span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
