'use client';

import { useEffect, useId, useRef, useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  Calculator,
  CameraOff,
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
import { fetchApiJson, type ApiClientError } from '@/components/providers/query-provider';
import { useAuth } from '@/components/providers/auth-provider';
import { Badge, Card, SectionEyebrow } from '@/components/ui/card';
import { Button, ButtonLink } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { EmptyState, ErrorState } from '@/components/ui/states';
import { cn } from '@/components/ui/cn';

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

function FeaturedVehicleRow({ item }: { item: CatalogVehicleSummary }) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const showPhoto = Boolean(item.photoUrl && failedUrl !== item.photoUrl);
  const coverage = COVERAGE_META[item.coverageTier];
  const CoverageIcon = coverage.icon;
  const yearTag = formatYearTag(item);

  return (
    <Link
      href={`/explorar/${encodeURIComponent(item.id)}`}
      className="group flex items-center gap-3.5 py-3.5 first:pt-0 last:pb-0 transition-colors duration-[170ms] ease-[cubic-bezier(0.22,1,0.36,1)]"
    >
      <div className="relative flex aspect-[16/10] w-24 sm:w-28 shrink-0 items-center justify-center overflow-hidden rounded-[10px] border border-white/[0.09] bg-rpm-raised">
        {showPhoto && item.photoUrl ? (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={item.photoUrl}
              alt={`${item.manufacturer} ${item.model} ${item.versionName}`}
              loading="lazy"
              referrerPolicy="no-referrer"
              onError={() => setFailedUrl(item.photoUrl)}
              className="h-full w-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.03]"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 ring-1 ring-inset ring-white/[0.08]"
            />
          </>
        ) : (
          <div className="flex flex-col items-center justify-center gap-1 px-2 text-center">
            <CameraOff className="h-4 w-4 text-rpm-muted" aria-hidden="true" />
            <span className="font-[family-name:var(--font-display)] text-[11px] font-medium uppercase tracking-[0.14em] text-rpm-secondary truncate max-w-full">
              {item.manufacturer}
            </span>
          </div>
        )}
      </div>

      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-1.5 text-[11px] uppercase tracking-[0.09em] text-rpm-secondary">
          <span className="truncate">{item.manufacturer}</span>
          {item.generationLabel ? (
            <>
              <span aria-hidden="true">·</span>
              <span className="normal-case tracking-normal text-rpm-muted truncate">
                {item.generationLabel}
              </span>
            </>
          ) : yearTag ? (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-mono">{yearTag}</span>
            </>
          ) : null}
        </div>
        <div className="truncate font-[family-name:var(--font-display)] text-[16px] font-semibold tracking-[-0.02em] text-rpm-text transition-colors duration-[150ms] group-hover:text-rpm-ruby-text">
          {item.model}
        </div>
        <div className="truncate text-xs text-rpm-muted" title={item.versionName}>
          {item.versionName}
        </div>
        {showPhoto && item.photoAttribution ? (
          <div className="truncate text-[11px] text-rpm-muted" title={item.photoAttribution}>
            Foto: {item.photoAttribution}
          </div>
        ) : null}
      </div>

      <div className="flex shrink-0 flex-col items-end gap-1.5 text-right">
        <span className="font-mono text-sm font-semibold tracking-[-0.02em] text-rpm-text tabular-nums">
          {item.latestFipePriceBrl ? formatBrlDisplay(item.latestFipePriceBrl) : '—'}
        </span>
        <Badge variant={coverage.variant}>
          <CoverageIcon className="h-3 w-3 shrink-0" aria-hidden="true" />
          <span>{coverage.label}</span>
        </Badge>
      </div>
    </Link>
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

  const featuredCatalogQuery = useQuery<CatalogListResponse, ApiClientError>({
    queryKey: ['home-featured-catalog'],
    initialData: initialCatalog,
    staleTime: initialCatalog ? 60_000 : undefined,
    queryFn: ({ signal }) =>
      fetchApiJson<CatalogListResponse>('/api/v1/catalog?limit=4&sort=relevance&view=curated', signal),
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

  // Select a flagship featured vehicle with a valid licensed photograph (preferring curated complete specs)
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

  // Keep featured catalog list free of duplicating the hero showcase when other vehicles exist
  const secondaryFeaturedItems = heroVehicle
    ? featuredItems.filter((item) => item.id !== heroVehicle.id)
    : featuredItems;
  const displayFeaturedItems =
    secondaryFeaturedItems.length > 0 ? secondaryFeaturedItems : featuredItems;

  const bothCompareSelected = Boolean(quickVehicle1 && quickVehicle2);
  const compareTargetHref =
    quickVehicle1 && quickVehicle2
      ? `/comparar?v=${encodeURIComponent(quickVehicle1.id)}&v=${encodeURIComponent(quickVehicle2.id)}`
      : quickVehicle1
        ? `/comparar?v=${encodeURIComponent(quickVehicle1.id)}`
        : quickVehicle2
          ? `/comparar?v=${encodeURIComponent(quickVehicle2.id)}`
          : '/comparar';

  const heroYearTag = heroVehicle ? formatYearTag(heroVehicle) : '';
  const heroCoverage = heroVehicle ? COVERAGE_META[heroVehicle.coverageTier] : null;

  return (
    <div className="space-y-8">
      {/* 1. Asymmetric Automotive Editorial Hero (.rpm-studio-hero) */}
      <section
        aria-label="Destaque editorial RPM"
        className="rpm-studio-hero relative overflow-hidden rounded-[18px] border border-white/[0.11] p-5 sm:p-7 lg:p-9"
      >
        <div aria-hidden="true" className="rpm-hero-rim" />
        <div className="grid grid-cols-1 gap-7 lg:grid-cols-12 lg:items-center lg:gap-9">
          {/* Editorial Copy & Primary Hierarchy */}
          <div className="space-y-5 lg:col-span-6">
            <div className="flex flex-wrap items-center gap-2.5">
              <SectionEyebrow className="text-rpm-ruby-soft">
                RPM · Inteligência sobre rodas
              </SectionEyebrow>
              {latestRefMonth ? (
                <Badge variant="ruby" className="font-mono">
                  FIPE {latestRefMonth}
                </Badge>
              ) : (
                <Badge variant="outline">Brasil · PT-BR</Badge>
              )}
            </div>

            <div className="space-y-3">
              <h1 className="font-[family-name:var(--font-display)] text-3xl font-semibold leading-[1.06] tracking-[-0.04em] text-rpm-text sm:text-[40px] lg:text-[44px]">
                Precisão para descobrir, comparar e decidir.
              </h1>
              <p className="max-w-xl text-sm leading-relaxed text-rpm-secondary sm:text-[15px]">
                Explore versões reais do mercado brasileiro com séries mensais FIPE, eficiência
                oficial Inmetro PBEV e especificações técnicas verificadas — sem anúncios ou ruído
                comercial.
              </p>
            </div>

            {/* Hierarchical CTAs — primary hero action + balanced secondary utility rail */}
            <div className="space-y-3 pt-1">
              <div>
                <ButtonLink href="/explorar" variant="primary" size="lg">
                  <Compass className="h-4 w-4" aria-hidden="true" />
                  <span>Explorar catálogo</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </ButtonLink>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <ButtonLink href="/mercado" variant="secondary" size="sm">
                  <LineChart className="h-3.5 w-3.5 text-rpm-ruby-text" aria-hidden="true" />
                  <span>Mercado FIPE</span>
                </ButtonLink>
                <ButtonLink href="/simuladores" variant="ghost" size="sm">
                  <Calculator className="h-3.5 w-3.5 text-rpm-ruby-text" aria-hidden="true" />
                  <span>Simuladores</span>
                </ButtonLink>
                <ButtonLink href="/garagem" variant="ghost" size="sm">
                  <CarFront className="h-3.5 w-3.5 text-rpm-secondary" aria-hidden="true" />
                  <span>Minha garagem</span>
                </ButtonLink>
              </div>
            </div>

            {/* Honest Personalization Strip */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t rpm-hairline pt-4">
              {authenticated && user ? (
                <>
                  <div className="flex items-center gap-2 text-xs text-rpm-label">
                    <UserRound className="h-4 w-4 text-rpm-ruby-text shrink-0" aria-hidden="true" />
                    <span>
                      Olá, <strong className="font-semibold text-rpm-text">{extractFirstName(user.name, user.email)}</strong>
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <ButtonLink href="/garagem" variant="ghost" size="sm">
                      <Heart className="h-3.5 w-3.5 text-rpm-ruby-text" aria-hidden="true" />
                      <span>
                        Favoritos
                        {favoriteVersionIds.size > 0
                          ? ` (${formatIntegerPtBr(favoriteVersionIds.size)})`
                          : ''}
                      </span>
                    </ButtonLink>
                    <ButtonLink href="/garagem" variant="outline" size="sm">
                      <CarFront className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Minha Garagem</span>
                    </ButtonLink>
                  </div>
                </>
              ) : (
                <>
                  <span className="inline-flex items-center gap-2 text-xs text-rpm-secondary">
                    <ShieldCheck className="h-4 w-4 text-rpm-verified shrink-0" aria-hidden="true" />
                    <span>Consulta pública aberta · dados com procedência auditável</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => openAuthDialog('login')}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-[9px] px-2.5 text-xs font-medium text-rpm-ruby-text transition-colors duration-[150ms] hover:bg-white/[0.05] hover:text-rpm-ruby-soft cursor-pointer"
                  >
                    <span>Sincronizar favoritos</span>
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Studio Automotive Photography Showcase (Licensed Real Catalog Photo) */}
          <div className="lg:col-span-6">
            {featuredCatalogQuery.isLoading && !featuredData ? (
              <div
                className="space-y-2.5"
                role="status"
                aria-label="Carregando destaque fotográfico do catálogo"
              >
                <Skeleton className="aspect-[16/10] w-full rounded-[16px]" />
                <Skeleton className="h-4 w-48" />
              </div>
            ) : heroVehicle && heroVehicle.photoUrl ? (
              <div className="space-y-2">
                <Link
                  href={`/explorar/${encodeURIComponent(heroVehicle.id)}`}
                  className="rpm-card-automotive group relative block aspect-[16/10] w-full overflow-hidden rounded-[16px] border border-white/[0.12] bg-rpm-inset shadow-[0_22px_52px_rgba(0,0,0,0.52)]"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={heroVehicle.photoUrl}
                    alt={`${heroVehicle.manufacturer} ${heroVehicle.model} ${heroVehicle.versionName}`}
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    onError={() => setFailedHeroPhotoUrl(heroVehicle.photoUrl)}
                    className="h-full w-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.03]"
                  />
                  {/* Studio vignette & subtle rim light */}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 bg-gradient-to-t from-rpm-bg/90 via-rpm-bg/25 to-transparent"
                  />
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 ring-1 ring-inset ring-white/[0.12]"
                  />

                  {/* Top subtle pill */}
                  <div className="absolute left-3.5 top-3.5 flex items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.14] bg-rpm-bg/80 px-3 py-1 text-[11px] font-medium text-rpm-label backdrop-blur-md">
                      <span>{heroVehicle.manufacturer}</span>
                      {heroYearTag ? (
                        <>
                          <span aria-hidden="true" className="text-rpm-muted">
                            ·
                          </span>
                          <span className="font-mono text-rpm-text">{heroYearTag}</span>
                        </>
                      ) : null}
                    </span>
                  </div>

                  {/* Bottom studio caption */}
                  <div className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-4 p-4 sm:p-5">
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-2">
                        <span className="truncate font-[family-name:var(--font-display)] text-xl sm:text-2xl font-semibold tracking-[-0.03em] text-rpm-text transition-colors duration-[150ms] group-hover:text-rpm-ruby-soft">
                          {heroVehicle.model}
                        </span>
                        {heroCoverage ? (
                          <Badge variant={heroCoverage.variant} className="hidden sm:inline-flex">
                            {heroCoverage.label}
                          </Badge>
                        ) : null}
                      </div>
                      <p className="truncate text-xs text-rpm-label">{heroVehicle.versionName}</p>
                    </div>

                    <div className="shrink-0 text-right">
                      <div className="text-[11px] text-rpm-secondary">Referência FIPE</div>
                      <div className="inline-flex items-center gap-1.5 font-mono text-base sm:text-lg font-semibold tracking-[-0.02em] text-rpm-text tabular-nums">
                        <span>
                          {heroVehicle.latestFipePriceBrl
                            ? formatBrlDisplay(heroVehicle.latestFipePriceBrl)
                            : '—'}
                        </span>
                        <ArrowRight
                          className="h-4 w-4 text-rpm-ruby-text transition-transform duration-[170ms] group-hover:translate-x-0.5"
                          aria-hidden="true"
                        />
                      </div>
                    </div>
                  </div>
                </Link>

                {heroVehicle.photoAttribution ? (
                  <p
                    className="truncate text-[11px] text-rpm-muted"
                    title={heroVehicle.photoAttribution}
                  >
                    Foto: {heroVehicle.photoAttribution}
                  </p>
                ) : null}
              </div>
            ) : (
              /* Clean Editorial Composition when no licensed photo is available */
              <div className="relative flex aspect-[16/10] w-full flex-col justify-between overflow-hidden rounded-[16px] border border-white/[0.1] bg-rpm-inset/80 p-6">
                <div className="flex items-center justify-between gap-3">
                  <span className="font-[family-name:var(--font-display)] text-xs font-semibold uppercase tracking-[0.22em] text-rpm-ruby-text">
                    RPM · Catálogo Brasil
                  </span>
                  <Badge variant="outline">Sem imagem em destaque</Badge>
                </div>

                <div className="space-y-2">
                  <p className="font-[family-name:var(--font-display)] text-lg font-semibold tracking-[-0.02em] text-rpm-text">
                    Dados automotivos sem especulação.
                  </p>
                  <p className="text-xs leading-relaxed text-rpm-secondary">
                    Cada ficha separa o que é verificado em fonte primária do que permanece
                    desconhecido — com histórico mensal FIPE e medições Inmetro PBEV.
                  </p>
                </div>

                <div className="grid grid-cols-3 gap-3 border-t rpm-hairline pt-4 text-xs">
                  <div>
                    <div className="text-[11px] text-rpm-muted">Cotação</div>
                    <div className="mt-0.5 font-medium text-rpm-text">Tabela FIPE</div>
                  </div>
                  <div>
                    <div className="text-[11px] text-rpm-muted">Eficiência</div>
                    <div className="mt-0.5 font-medium text-rpm-text">Inmetro PBEV</div>
                  </div>
                  <div>
                    <div className="text-[11px] text-rpm-muted">Simulação</div>
                    <div className="mt-0.5 font-medium text-rpm-text">Cálculo BRL</div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* 2. Quick Comparator — Protagonist Interactive Utility */}
      <section
        aria-label="Comparador rápido"
        className="rounded-[16px] border border-white/[0.09] bg-rpm-surface p-5 sm:p-6"
      >
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-end">
          <div className="space-y-1.5 lg:col-span-3">
            <SectionEyebrow>Comparador rápido</SectionEyebrow>
            <h2 className="font-[family-name:var(--font-display)] text-xl font-semibold tracking-[-0.02em] text-rpm-text">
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
              <ButtonLink href={compareTargetHref} variant="primary" size="md" className="w-full">
                <span>Comparar agora</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </ButtonLink>
            ) : (
              <Button variant="primary" size="md" className="w-full" disabled>
                <span>Comparar agora</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Button>
            )}
            <ButtonLink href={compareTargetHref} variant="ghost" size="sm" className="w-full">
              <span>Abrir comparador completo</span>
              <ArrowRight className="h-3.5 w-3.5 text-rpm-ruby-text" aria-hidden="true" />
            </ButtonLink>
          </div>
        </div>
      </section>

      {/* 3. Open Hairline Editorial Split: Market Radar FIPE + Featured Catalog */}
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[1.5fr_1fr]">
        {/* Market Radar — Refined Financial Hairline List */}
        <Card variant="open" className="min-h-[400px] space-y-5">
          <div className="flex flex-col gap-3.5 sm:flex-row sm:items-end sm:justify-between">
            <div className="space-y-1">
              <SectionEyebrow>Mercado FIPE · 12 meses</SectionEyebrow>
              <h2 className="font-[family-name:var(--font-display)] text-xl font-semibold tracking-[-0.02em] text-rpm-text">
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

            <div className="flex flex-wrap items-center gap-2">
              <div
                role="group"
                aria-label="Critério do radar de mercado"
                className="inline-flex items-center gap-1 rounded-[11px] border border-white/[0.09] bg-rpm-inset p-1"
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
                        'min-h-[38px] sm:min-h-[34px] rounded-[8px] px-3 text-xs font-medium cursor-pointer transition-colors duration-[150ms]',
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

              <ButtonLink href="/mercado" variant="ghost" size="sm">
                <span>Ver mercado</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </ButtonLink>
            </div>
          </div>

          {radarRankingsQuery.isLoading ? (
            <div
              className="min-h-[312px] space-y-2.5"
              role="status"
              aria-label="Carregando radar de mercado"
            >
              {Array.from({ length: 5 }).map((_, idx) => (
                <Skeleton key={idx} className="h-[56px] w-full rounded-[10px]" />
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
          ) : !rankingsData ||
            rankingsData.databaseState !== 'ready' ||
            rankingItems.length === 0 ? (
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
              <ul className="divide-y divide-white/[0.08]" role="list">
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
                        className="group flex min-h-[56px] items-center justify-between gap-3 rounded-[10px] px-2.5 py-3 -mx-2.5 transition-colors duration-[150ms] hover:bg-white/[0.04]"
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] border border-white/[0.08] bg-rpm-surface font-mono text-xs font-semibold text-rpm-secondary tabular-nums">
                            {item.rank}
                          </span>
                          <div className="min-w-0">
                            <div className="truncate text-[13px] font-medium text-rpm-text transition-colors duration-[150ms] group-hover:text-rpm-ruby-text">
                              {item.identityLabel}
                            </div>
                            <div className="font-mono text-[11px] text-rpm-muted">
                              {item.fipeCode ? `FIPE ${item.fipeCode} · ` : ''}
                              Ref. {item.referenceMonth}
                            </div>
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-3 text-right font-mono tabular-nums">
                          <div>
                            <div className="text-[13px] font-semibold text-rpm-text">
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

              <div className="flex flex-wrap items-center justify-between gap-2 border-t rpm-hairline pt-3 text-[11px] text-rpm-muted">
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
        </Card>

        {/* Featured Catalog — Open Editorial List */}
        <Card variant="open" className="min-h-[400px] space-y-5">
          <div className="flex items-end justify-between gap-3">
            <div className="space-y-1">
              <SectionEyebrow>Versões em destaque</SectionEyebrow>
              <h2 className="font-[family-name:var(--font-display)] text-xl font-semibold tracking-[-0.02em] text-rpm-text">
                Destaques do catálogo
              </h2>
              <p className="text-xs text-rpm-secondary">
                Acesso direto às fichas técnicas e referências FIPE vigentes
              </p>
            </div>
            <ButtonLink href="/explorar" variant="ghost" size="sm">
              <span>Ver todos</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </ButtonLink>
          </div>

          {featuredCatalogQuery.isLoading ? (
            <div
              className="min-h-[300px] space-y-3"
              role="status"
              aria-label="Carregando catálogo em destaque"
            >
              {Array.from({ length: 3 }).map((_, idx) => (
                <Skeleton key={idx} className="h-[84px] w-full rounded-[12px]" />
              ))}
            </div>
          ) : featuredCatalogQuery.isError ? (
            <ErrorState
              title="Não foi possível carregar os destaques do catálogo"
              message={featuredCatalogQuery.error.message}
              requestId={featuredCatalogQuery.error.requestId}
              onRetry={() => {
                void featuredCatalogQuery.refetch();
              }}
            />
          ) : !featuredData ||
            featuredData.databaseState !== 'ready' ||
            displayFeaturedItems.length === 0 ? (
            <EmptyState
              compact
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
            <div className="divide-y divide-white/[0.08]">
              {displayFeaturedItems.slice(0, 4).map((item) => (
                <FeaturedVehicleRow key={item.id} item={item} />
              ))}
            </div>
          )}
        </Card>
      </div>

      {/* 4. Secondary Editorial Data Transparency Band (Audit Coverage) */}
      <section
        aria-label="Panorama da plataforma"
        className="border-t rpm-hairline pt-6 space-y-4"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <SectionEyebrow>Transparência e cobertura da base</SectionEyebrow>
            <p className="mt-1 text-xs text-rpm-secondary">
              Cada camada informa sua cobertura real separadamente — catálogo FIPE, medições Inmetro
              PBEV e fichas técnicas enriquecidas com fonte primária.
            </p>
          </div>
          {latestRefMonth ? (
            <span className="font-mono text-xs text-rpm-muted">
              FIPE ref. {latestRefMonth}
            </span>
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
          <dl className="grid grid-cols-1 gap-5 sm:grid-cols-3 sm:divide-x sm:divide-white/[0.08]">
            <div className="space-y-1 sm:pr-5">
              <dt className="text-[11px] font-medium uppercase tracking-[0.11em] text-rpm-muted">
                Versões no catálogo
              </dt>
              <dd className="font-mono text-2xl font-semibold tracking-[-0.03em] text-rpm-text tabular-nums">
                {activeVersionsCount !== null ? formatIntegerPtBr(activeVersionsCount) : '—'}
              </dd>
              <dd className="text-xs text-rpm-secondary">Total de versões ativas indexadas</dd>
            </div>

            <div className="space-y-1 sm:px-5">
              <dt className="text-[11px] font-medium uppercase tracking-[0.11em] text-rpm-muted">
                Com cotação FIPE
              </dt>
              <dd className="font-mono text-2xl font-semibold tracking-[-0.03em] text-rpm-text tabular-nums">
                {withFipeCount !== null ? formatIntegerPtBr(withFipeCount) : '—'}
              </dd>
              <dd className="text-xs text-rpm-secondary">
                {latestRefMonth ? `Referência vigente ${latestRefMonth}` : 'Série mensal em BRL'}
              </dd>
            </div>

            <div className="space-y-1 sm:pl-5">
              <dt className="text-[11px] font-medium uppercase tracking-[0.11em] text-rpm-ruby-text">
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
      <footer className="flex flex-wrap items-center justify-between gap-2 border-t rpm-hairline pt-4 text-xs text-rpm-muted">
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
