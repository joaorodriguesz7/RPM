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
  LineChart,
  Minus,
  RefreshCw,
  Scale,
  Search,
  ShieldCheck,
  Tag,
  TrendingDown,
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
import { PageHeader } from '@/components/layout/page-header';
import { Badge, Card, SectionEyebrow } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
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
      <div className="rounded-[11px] border border-[#D45368]/35 bg-[#16191F] px-3 py-2.5">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5 text-[10px] uppercase tracking-[0.1em] text-[#A5A9B1]">
              <span>{slotLabel}</span>
              <span aria-hidden="true">·</span>
              <span>{selected.manufacturer}</span>
              {yearTag ? <span className="font-mono">{yearTag}</span> : null}
            </div>
            <div className="mt-0.5 text-xs font-semibold text-[#F2F1F0] truncate">
              {selected.model} — {selected.versionName}
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px]">
              <span className="font-mono font-medium text-[#F2F1F0] tabular-nums">
                {selected.latestFipePriceBrl
                  ? formatBrlDisplay(selected.latestFipePriceBrl)
                  : 'FIPE indisponível'}
              </span>
              <Badge variant={coverage.variant} className="px-2 py-0 text-[10px]">
                {coverage.label}
              </Badge>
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
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[7px] text-[#A5A9B1] hover:bg-white/[0.08] hover:text-[#F2F1F0] cursor-pointer"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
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
          className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#A5A9B1]"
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
          className="h-10 w-full rounded-[10px] border border-white/[0.1] bg-[#16191F] pl-9 pr-3 text-xs text-[#F2F1F0] placeholder:text-[#8E939E] transition-colors duration-[150ms] focus:border-[#DC7387]/70 focus:outline-none"
        />
      </div>

      {open ? (
        <div
          id={listboxId}
          role="listbox"
          aria-label={`Opções para ${slotLabel}`}
          className="rpm-glass absolute left-0 right-0 top-[calc(100%+6px)] z-30 max-h-64 overflow-y-auto rounded-[12px] border p-1.5"
        >
          {searchQuery.isLoading ? (
            <div className="p-2 space-y-1.5" role="status" aria-label="Buscando veículos">
              <Skeleton className="h-9 w-full rounded-[8px]" />
              <Skeleton className="h-9 w-full rounded-[8px]" />
            </div>
          ) : searchQuery.isError ? (
            <div className="p-2.5 space-y-2" role="alert">
              <p className="text-[11px] text-[#F27482]">{searchQuery.error.message}</p>
              <Button
                variant="secondary"
                size="sm"
                className="h-7 text-[11px]"
                onClick={() => {
                  void searchQuery.refetch();
                }}
              >
                <RefreshCw className="h-3 w-3" aria-hidden="true" />
                Tentar novamente
              </Button>
            </div>
          ) : databaseState !== 'ready' ? (
            <p className="p-2.5 text-[11px] text-[#A5A9B1]">
              {databaseState === 'not_configured'
                ? 'Catálogo indisponível sem conexão com banco PostgreSQL.'
                : 'Catálogo ainda sem versões publicadas.'}
            </p>
          ) : items.length === 0 ? (
            <p className="p-2.5 text-[11px] text-[#A5A9B1]">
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
                        'flex w-full items-center justify-between gap-2 rounded-[8px] px-2.5 py-2 text-left text-xs transition-colors duration-[140ms]',
                        isExcluded
                          ? 'cursor-not-allowed bg-white/[0.03] text-[#7F848F]'
                          : 'cursor-pointer text-[#F2F1F0] hover:bg-white/[0.08]',
                      )}
                    >
                      <div className="min-w-0">
                        <div className="truncate font-medium">
                          {item.manufacturer} {item.model}{' '}
                          {yearTag ? (
                            <span className="font-mono text-[10px] text-[#A5A9B1]">
                              ({yearTag})
                            </span>
                          ) : null}
                        </div>
                        <div className="truncate text-[11px] text-[#969AA3]">
                          {item.versionName}
                          {item.latestFipePriceBrl
                            ? ` · ${formatBrlDisplay(item.latestFipePriceBrl)}`
                            : ''}
                        </div>
                      </div>
                      {isExcluded ? (
                        <span className="inline-flex items-center gap-1 text-[10px] text-[#86EFAC] shrink-0">
                          <Check className="h-3 w-3" aria-hidden="true" />
                          No outro slot
                        </span>
                      ) : (
                        <Scale className="h-3.5 w-3.5 shrink-0 text-[#DC7387]" aria-hidden="true" />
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
      className="group flex items-center gap-3 rounded-[12px] border border-white/[0.07] bg-[#0E1014] p-2.5 transition-[border-color,background-color] duration-[170ms] ease-[cubic-bezier(0.22,1,0.36,1)] hover:border-white/[0.18] hover:bg-[#14171E]"
    >
      <div className="relative flex h-14 w-20 shrink-0 items-center justify-center overflow-hidden rounded-[9px] border border-white/[0.08] bg-[#161920]">
        {showPhoto && item.photoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={item.photoUrl}
            alt={`${item.manufacturer} ${item.model} ${item.versionName}`}
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={() => setFailedUrl(item.photoUrl)}
            className="h-full w-full object-cover transition-transform duration-[220ms] ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-[1.03]"
          />
        ) : (
          <CameraOff className="h-4 w-4 text-[#7F848F]" aria-hidden="true" />
        )}
      </div>

      <div className="min-w-0 flex-1 space-y-0.5">
        <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-[0.08em] text-[#A5A9B1]">
          <span className="truncate">{item.manufacturer}</span>
          {yearTag ? (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-mono">{yearTag}</span>
            </>
          ) : null}
        </div>
        <div className="truncate font-[family-name:var(--font-display)] text-sm font-semibold text-[#F2F1F0] group-hover:text-[#DC7387] transition-colors duration-[150ms]">
          {item.model}
        </div>
        <div className="truncate text-[11px] text-[#969AA3]" title={item.versionName}>
          {item.versionName}
        </div>
        {showPhoto && item.photoAttribution ? (
          <div className="truncate text-[9.5px] text-[#7F848F]" title={item.photoAttribution}>
            Foto: {item.photoAttribution}
          </div>
        ) : null}
      </div>

      <div className="flex flex-col items-end gap-1 shrink-0 text-right">
        <span className="font-mono text-xs font-semibold text-[#F2F1F0] tabular-nums">
          {item.latestFipePriceBrl ? formatBrlDisplay(item.latestFipePriceBrl) : '—'}
        </span>
        <Badge variant={coverage.variant} className="px-2 py-0 text-[10px]">
          <CoverageIcon className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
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
  const [radarMetric, setRadarMetric] = useState<HomeRadarMetric>('top_depreciation');
  const [quickVehicle1, setQuickVehicle1] = useState<CatalogVehicleSummary | null>(null);
  const [quickVehicle2, setQuickVehicle2] = useState<CatalogVehicleSummary | null>(null);

  const healthQuery = useQuery<HealthCheckResponse, ApiClientError>({
    queryKey: ['home-health'],
    initialData: initialHealth,
    staleTime: initialHealth ? 60_000 : undefined,
    queryFn: ({ signal }) => fetchApiJson<HealthCheckResponse>('/api/v1/health', signal),
  });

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

  const bothCompareSelected = Boolean(quickVehicle1 && quickVehicle2);
  const compareTargetHref =
    quickVehicle1 && quickVehicle2
      ? `/comparar?v=${encodeURIComponent(quickVehicle1.id)}&v=${encodeURIComponent(quickVehicle2.id)}`
      : quickVehicle1
        ? `/comparar?v=${encodeURIComponent(quickVehicle1.id)}`
        : quickVehicle2
          ? `/comparar?v=${encodeURIComponent(quickVehicle2.id)}`
          : '/comparar';

  const headerStatusLabel = latestRefMonth
    ? `FIPE ref. ${latestRefMonth}`
    : healthQuery.isLoading
      ? 'Verificando base'
      : 'Catálogo Brasil · PT-BR';

  return (
    <div className="space-y-5">
      <PageHeader
        title="Seu universo automotivo"
        description="Explore versões reais do mercado brasileiro, compare especificações sem ruído e acompanhe séries históricas FIPE com procedência auditável."
        statusLabel={headerStatusLabel}
        statusVariant={latestRefMonth ? 'ruby' : 'outline'}
      />

      {/* Blueprint Top Row: 1.65fr Platform Panorama + 1fr Quick Comparator */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1.65fr_1fr]">
        {/* Platform Panorama & Telemetry Spotlight */}
        <section
          aria-label="Panorama da plataforma"
          className="rpm-studio-hero relative flex min-h-[290px] flex-col justify-between overflow-hidden rounded-[17px] border border-white/[0.09] p-5 sm:p-6"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1.5">
              <SectionEyebrow>Inteligência automotiva · Base real Brasil</SectionEyebrow>
              <h2 className="font-[family-name:var(--font-display)] text-2xl sm:text-[26px] font-semibold tracking-[-0.03em] text-[#F2F1F0] leading-tight">
                Dados rastreáveis de catálogo, FIPE e consumo oficial.
              </h2>
              <p className="max-w-xl text-xs sm:text-[13px] text-[#A5A9B1] leading-relaxed">
                Cada camada informa sua cobertura real separadamente: versões indexadas no catálogo
                FIPE, medições Inmetro PBEV e fichas técnicas enriquecidas com fonte primária.
              </p>
            </div>
            {latestRefMonth ? (
              <Badge variant="ruby" className="font-mono text-[10px]">
                FIPE {latestRefMonth}
              </Badge>
            ) : (
              <Badge variant="outline">BASE BR</Badge>
            )}
          </div>

          {/* Real Telemetry Strip (never conflates total catalog with enriched specs) */}
          <div className="my-5 min-h-[86px]">
            {healthQuery.isLoading && !featuredData ? (
              <div
                className="grid grid-cols-1 gap-2.5 sm:grid-cols-3"
                role="status"
                aria-label="Carregando telemetria da plataforma"
              >
                <Skeleton className="h-[84px] w-full rounded-[12px]" />
                <Skeleton className="h-[84px] w-full rounded-[12px]" />
                <Skeleton className="h-[84px] w-full rounded-[12px]" />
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
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                <div className="min-h-[84px] rounded-[12px] border border-white/[0.08] bg-[#0B0C10]/80 px-3.5 py-3">
                  <div className="text-[10px] uppercase tracking-[0.12em] text-[#969AA3]">
                    Versões no catálogo
                  </div>
                  <div className="mt-1 font-mono text-xl font-semibold text-[#F2F1F0] tabular-nums">
                    {activeVersionsCount !== null ? formatIntegerPtBr(activeVersionsCount) : '—'}
                  </div>
                  <div className="mt-0.5 text-[11px] text-[#A5A9B1]">
                    Total de versões ativas indexadas
                  </div>
                </div>

                <div className="min-h-[84px] rounded-[12px] border border-white/[0.08] bg-[#0B0C10]/80 px-3.5 py-3">
                  <div className="text-[10px] uppercase tracking-[0.12em] text-[#969AA3]">
                    Com cotação FIPE
                  </div>
                  <div className="mt-1 font-mono text-xl font-semibold text-[#F2F1F0] tabular-nums">
                    {withFipeCount !== null ? formatIntegerPtBr(withFipeCount) : '—'}
                  </div>
                  <div className="mt-0.5 text-[11px] text-[#A5A9B1]">
                    {latestRefMonth
                      ? `Referência vigente ${latestRefMonth}`
                      : 'Série mensal em BRL'}
                  </div>
                </div>

                <div className="min-h-[84px] rounded-[12px] border border-[#D45368]/25 bg-[#0B0C10]/80 px-3.5 py-3">
                  <div className="text-[10px] uppercase tracking-[0.12em] text-[#DC7387]">
                    Ficha técnica enriquecida
                  </div>
                  <div className="mt-1 font-mono text-xl font-semibold text-[#F2F1F0] tabular-nums">
                    {withCuratedSpecsCount !== null
                      ? formatIntegerPtBr(withCuratedSpecsCount)
                      : '—'}
                  </div>
                  <div className="mt-0.5 text-[11px] text-[#A5A9B1]">
                    {withPbevCount !== null && withPbevCount > 0
                      ? `${formatIntegerPtBr(withPbevCount)} com consumo PBEV`
                      : 'Atributos técnicos verificados'}
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex flex-wrap items-center gap-2">
              <Link href="/explorar">
                <Button variant="primary" size="md" tabIndex={-1}>
                  <Compass className="h-4 w-4" aria-hidden="true" />
                  Explorar catálogo
                </Button>
              </Link>
              <Link href="/mercado">
                <Button variant="secondary" size="md" tabIndex={-1}>
                  <LineChart className="h-4 w-4 text-[#DC7387]" aria-hidden="true" />
                  Mercado FIPE
                </Button>
              </Link>
              <Link href="/simuladores">
                <Button variant="ghost" size="md" tabIndex={-1}>
                  <Calculator className="h-4 w-4 text-[#DC7387]" aria-hidden="true" />
                  Simuladores
                </Button>
              </Link>
              <Link href="/garagem">
                <Button variant="ghost" size="md" tabIndex={-1}>
                  <CarFront className="h-4 w-4 text-[#A5A9B1]" aria-hidden="true" />
                  Minha garagem
                </Button>
              </Link>
            </div>
            <span className="inline-flex items-center gap-1.5 text-[11px] text-[#A5A9B1]">
              <ShieldCheck className="h-3.5 w-3.5 text-[#4ADE80]" aria-hidden="true" />
              Consulta pública sem login
            </span>
          </div>
        </section>

        {/* Quick Comparator Card (Connected to /api/v1/catalog) */}
        <Card className="flex flex-col justify-between gap-4">
          <div className="space-y-1.5">
            <SectionEyebrow>Comparador rápido</SectionEyebrow>
            <h2 className="font-[family-name:var(--font-display)] text-xl font-semibold tracking-[-0.02em] text-[#F2F1F0]">
              Lado a lado, sem ruído.
            </h2>
            <p className="text-xs text-[#A5A9B1] leading-relaxed">
              Busque duas versões reais do catálogo para comparar FIPE, desempenho, consumo PBEV,
              equipamentos e custos.
            </p>
          </div>

          <div className="space-y-2.5">
            <QuickCompareSlotPicker
              slotLabel="Veículo 1"
              placeholder="Veículo 1 · buscar fabricante, modelo, versão ou ano..."
              selected={quickVehicle1}
              excludedVehicleId={quickVehicle2?.id ?? null}
              onSelect={setQuickVehicle1}
              onClear={() => setQuickVehicle1(null)}
            />
            <QuickCompareSlotPicker
              slotLabel="Veículo 2"
              placeholder="Veículo 2 · buscar fabricante, modelo, versão ou ano..."
              selected={quickVehicle2}
              excludedVehicleId={quickVehicle1?.id ?? null}
              onSelect={setQuickVehicle2}
              onClear={() => setQuickVehicle2(null)}
            />
          </div>

          <div className="space-y-2">
            {bothCompareSelected ? (
              <Link href={compareTargetHref} className="block">
                <Button variant="primary" size="md" className="w-full" tabIndex={-1}>
                  Comparar agora
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Button>
              </Link>
            ) : (
              <div className="space-y-2">
                <Button variant="primary" size="md" className="w-full" disabled>
                  Comparar agora
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Button>
                <Link
                  href={compareTargetHref}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-[9px] border border-white/[0.08] bg-white/[0.03] px-3 py-2 text-xs font-medium text-[#C8CCD4] transition-colors duration-[150ms] hover:border-white/[0.18] hover:text-[#F2F1F0]"
                >
                  <span>Abrir comparador completo</span>
                  <ArrowRight className="h-3.5 w-3.5 text-[#DC7387]" aria-hidden="true" />
                </Link>
              </div>
            )}
            <p className="text-[11px] text-[#969AA3]">
              FIPE · desempenho · consumo · equipamentos · custos
            </p>
          </div>
        </Card>
      </div>

      {/* Blueprint Bottom Row: 1.65fr Market Radar + 1fr Featured Catalog */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1.65fr_1fr]">
        {/* Market Radar — Real FIPE Rankings */}
        <Card className="min-h-[420px] space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <SectionEyebrow>Mercado FIPE · 12 meses</SectionEyebrow>
              <h2 className="mt-1 font-[family-name:var(--font-display)] text-lg font-semibold text-[#F2F1F0]">
                Radar de mercado
              </h2>
              <p className="text-xs text-[#A5A9B1]">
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
                className="inline-flex items-center gap-1 rounded-[10px] border border-white/[0.08] bg-[#090A0C] p-1"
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
                        'rounded-[7px] px-2.5 py-1 text-[11px] font-medium cursor-pointer transition-colors duration-[150ms]',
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

              <Link href="/mercado">
                <Button variant="ghost" size="sm" tabIndex={-1}>
                  Ver mercado
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
              </Link>
            </div>
          </div>

          {radarRankingsQuery.isLoading ? (
            <div className="min-h-[312px] space-y-2" role="status" aria-label="Carregando radar de mercado">
              {Array.from({ length: 5 }).map((_, idx) => (
                <Skeleton key={idx} className="h-[54px] w-full rounded-[10px]" />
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
              icon={<TrendingDown className="h-4 w-4 text-[#DC7387]" aria-hidden="true" />}
              action={
                <Link href="/mercado">
                  <Button variant="secondary" size="sm" tabIndex={-1}>
                    Abrir painel Mercado FIPE
                  </Button>
                </Link>
              }
            />
          ) : (
            <div className="space-y-3">
              <ul className="divide-y divide-white/[0.07]" role="list">
                {rankingItems.slice(0, 5).map((item) => {
                  const dir = getDeltaDirection(item.percentChange);
                  const DirIcon =
                    dir === 'up' ? ArrowUpRight : dir === 'down' ? ArrowDownRight : Minus;
                  const dirColor =
                    dir === 'up'
                      ? 'text-[#4ADE80]'
                      : dir === 'down'
                        ? 'text-[#F27482]'
                        : 'text-[#A5A9B1]';

                  return (
                    <li key={`${item.vehicleId}-${item.rank}`}>
                      <Link
                        href={`/mercado?v=${encodeURIComponent(item.vehicleId)}`}
                        className="group flex items-center justify-between gap-3 py-2.5 px-2 -mx-2 rounded-[10px] transition-colors duration-[150ms] hover:bg-white/[0.03]"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[7px] bg-[#16191F] font-mono text-[11px] font-semibold text-[#A5A9B1]">
                            {item.rank}
                          </span>
                          <div className="min-w-0">
                            <div className="truncate text-xs sm:text-[13px] font-medium text-[#F2F1F0] group-hover:text-[#DC7387] transition-colors duration-[150ms]">
                              {item.identityLabel}
                            </div>
                            <div className="text-[11px] text-[#969AA3] font-mono">
                              {item.fipeCode ? `FIPE ${item.fipeCode} · ` : ''}
                              Ref. {item.referenceMonth}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-3 shrink-0 text-right font-mono tabular-nums">
                          <div>
                            <div className="text-xs font-semibold text-[#F2F1F0]">
                              {formatBrlDisplay(item.currentPriceBrl)}
                            </div>
                            {item.percentChange ? (
                              <div
                                className={cn(
                                  'inline-flex items-center justify-end gap-0.5 text-[11px] font-semibold',
                                  dirColor,
                                )}
                              >
                                <DirIcon className="h-3 w-3 shrink-0" aria-hidden="true" />
                                <span>{formatSignedPercent(item.percentChange)}</span>
                              </div>
                            ) : null}
                          </div>
                          <ArrowRight
                            className="h-3.5 w-3.5 text-[#7F848F] transition-transform duration-[150ms] group-hover:translate-x-0.5 group-hover:text-[#F2F1F0]"
                            aria-hidden="true"
                          />
                        </div>
                      </Link>
                    </li>
                  );
                })}
              </ul>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-2.5 text-[11px] text-[#969AA3]">
                <span>
                  Avaliados:{' '}
                  <strong className="font-mono text-[#D0D3DA]">
                    {formatIntegerPtBr(rankingsData.universe.evaluatedCount)}
                  </strong>{' '}
                  de{' '}
                  <strong className="font-mono text-[#D0D3DA]">
                    {formatIntegerPtBr(rankingsData.universe.totalActiveCatalogCount)}
                  </strong>{' '}
                  versões ativas ({rankingsData.universe.coveragePercent}% cobertura)
                </span>
                <span>Referência média FIPE · BRL</span>
              </div>
            </div>
          )}
        </Card>

        {/* Featured Real Catalog Card */}
        <Card className="min-h-[420px] space-y-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <SectionEyebrow>Versões reais</SectionEyebrow>
              <h2 className="mt-1 font-[family-name:var(--font-display)] text-lg font-semibold text-[#F2F1F0]">
                Catálogo em destaque
              </h2>
              <p className="text-xs text-[#A5A9B1]">
                Maiores referências FIPE com acesso direto à ficha técnica
              </p>
            </div>
            <Link href="/explorar">
              <Button variant="ghost" size="sm" tabIndex={-1}>
                Ver todos
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
            </Link>
          </div>

          {featuredCatalogQuery.isLoading ? (
            <div className="min-h-[340px] space-y-2.5" role="status" aria-label="Carregando catálogo em destaque">
              {Array.from({ length: 4 }).map((_, idx) => (
                <Skeleton key={idx} className="h-[78px] w-full rounded-[12px]" />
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
            featuredItems.length === 0 ? (
            <EmptyState
              compact
              title="Nenhum veículo publicado no catálogo"
              description="Assim que a base FIPE estiver disponível, as versões aparecerão aqui com acesso direto à ficha técnica."
              icon={<Search className="h-4 w-4 text-[#DC7387]" aria-hidden="true" />}
              action={
                <Link href="/explorar">
                  <Button variant="secondary" size="sm" tabIndex={-1}>
                    Abrir Explorar
                  </Button>
                </Link>
              }
            />
          ) : (
            <div className="min-h-[340px] space-y-2.5">
              {featuredItems.slice(0, 4).map((item) => (
                <FeaturedVehicleRow key={item.id} item={item} />
              ))}
            </div>
          )}
        </Card>
      </div>

      {/* Discreet Platform Transparency Footer */}
      <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.08] pt-4 text-[11px] text-[#969AA3]">
        <span>
          <strong className="font-medium text-[#DC7387]">RPM · Inteligência sobre rodas.</strong>{' '}
          Plataforma pessoal, não comercial, sem anúncios ou ofertas de venda.
        </span>
        <span>Referência FIPE, Inmetro PBEV e simuladores determinísticos em BRL.</span>
      </footer>
    </div>
  );
}
