'use client';

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  AlertCircle,
  ArrowRight,
  CarFront,
  CheckCircle2,
  Gauge,
  Heart,
  RefreshCw,
  Search,
  Settings,
  Tag,
  UserRound,
  X,
} from 'lucide-react';
import type {
  CatalogListResponse,
  CatalogVehicleSummary,
  CoverageTier,
} from '@/shared/api-contracts';
import { formatBrlDisplay } from '@/shared/money';
import { fetchApiJson, type ApiClientError } from '@/components/providers/query-provider';
import { Badge } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/components/ui/cn';
import { BrandLogo } from './brand-logo';
import { PRIMARY_NAV_ITEMS, isNavItemActive } from './navigation';

type AccountModalTab = 'favorites' | 'settings' | 'visitor' | null;

const COVERAGE_BADGE_META: Record<
  CoverageTier,
  { label: string; variant: 'verified' | 'ruby' | 'outline'; icon: typeof CheckCircle2 }
> = {
  curated_complete: { label: 'Ficha verificada', variant: 'verified', icon: CheckCircle2 },
  fipe_pbev: { label: 'FIPE + PBEV', variant: 'ruby', icon: Gauge },
  fipe_only: { label: 'FIPE', variant: 'outline', icon: Tag },
};

function formatVehicleYearTag(item: CatalogVehicleSummary): string {
  if (item.isZeroKm) {
    return item.modelYear ? `0 km · ${item.modelYear}` : '0 km';
  }
  return item.modelYear ? String(item.modelYear) : '';
}

interface GlobalSearchState {
  status: 'idle' | 'loading' | 'success' | 'error';
  items: CatalogVehicleSummary[];
  totalMatched: number;
  databaseState: 'ready' | 'empty' | 'not_configured';
  errorMessage: string | null;
  requestId?: string;
}

const INITIAL_SEARCH_STATE: GlobalSearchState = {
  status: 'idle',
  items: [],
  totalMatched: 0,
  databaseState: 'ready',
  errorMessage: null,
};

export interface AppShellProps {
  children: ReactNode;
}

export function AppShell({ children }: AppShellProps) {
  const pathname = usePathname() ?? '/';
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchRetryTick, setSearchRetryTick] = useState(0);
  const [catalogSearch, setCatalogSearch] = useState<GlobalSearchState>(INITIAL_SEARCH_STATE);
  const [accountModal, setAccountModal] = useState<AccountModalTab>(null);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const trimmedQuery = searchQuery.trim();
  const shouldQueryCatalog = searchOpen && trimmedQuery.length >= 2;

  useEffect(() => {
    if (!shouldQueryCatalog) {
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setCatalogSearch((prev) => ({
        ...prev,
        status: 'loading',
        errorMessage: null,
        requestId: undefined,
      }));

      const params = new URLSearchParams({
        q: trimmedQuery,
        limit: '6',
      });

      fetchApiJson<CatalogListResponse>(`/api/v1/catalog?${params.toString()}`, controller.signal)
        .then((response) => {
          if (controller.signal.aborted) return;
          setCatalogSearch({
            status: 'success',
            items: response.data.items,
            totalMatched: response.data.pagination.totalMatched,
            databaseState: response.data.databaseState,
            errorMessage: null,
          });
        })
        .catch((err: unknown) => {
          if (controller.signal.aborted) return;
          const apiErr = err as ApiClientError | Error;
          setCatalogSearch({
            status: 'error',
            items: [],
            totalMatched: 0,
            databaseState: 'ready',
            errorMessage:
              apiErr instanceof Error
                ? apiErr.message
                : 'Não foi possível consultar o catálogo agora.',
            requestId: 'requestId' in apiErr ? apiErr.requestId : undefined,
          });
        });
    }, 180);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [shouldQueryCatalog, trimmedQuery, searchRetryTick]);

  const filteredAreas = useMemo(() => {
    const normalized = trimmedQuery
      .toLowerCase()
      .normalize('NFD')
      .replace(/\p{Diacritic}/gu, '');

    if (!normalized) return PRIMARY_NAV_ITEMS;

    return PRIMARY_NAV_ITEMS.filter((item) => {
      const hay = `${item.label} ${item.description}`
        .toLowerCase()
        .normalize('NFD')
        .replace(/\p{Diacritic}/gu, '');
      return hay.includes(normalized);
    });
  }, [trimmedQuery]);

  function handleSearchOpenChange(nextOpen: boolean) {
    setSearchOpen(nextOpen);
    if (!nextOpen) {
      setSearchQuery('');
      setCatalogSearch(INITIAL_SEARCH_STATE);
    }
  }

  return (
    <div className="min-h-dvh bg-[#090A0C] text-[#F2F1F0] md:grid md:grid-cols-[72px_minmax(0,1fr)] lg:grid-cols-[224px_minmax(0,1fr)]">
      {/* Accessible skip link for keyboard users */}
      <a
        href="#rpm-main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] focus:rounded-[10px] focus:bg-[#8C1025] focus:px-4 focus:py-2.5 focus:text-sm focus:font-medium focus:text-[#F2F1F0]"
      >
        Pular para o conteúdo principal
      </a>

      {/*
        Single responsive navigation landmark:
        - Mobile (<768px): fixed bottom dock with 6 balanced touch targets
        - Tablet (768–1023px): compact 72px left rail with Radix tooltips
        - Desktop (>=1024px): persistent 224px left sidebar with brand, 6 areas & secondary actions
      */}
      <aside className="fixed inset-x-0 bottom-0 z-40 border-t border-white/[0.08] rpm-glass px-1.5 pt-1.5 pb-[max(0.375rem,env(safe-area-inset-bottom))] md:static md:sticky md:top-0 md:z-20 md:flex md:h-dvh md:flex-col md:border-r md:border-t-0 md:bg-[#101114] md:backdrop-blur-none md:shadow-none md:px-2.5 md:py-5 lg:px-3.5 lg:py-6">
        {/* Brand header (tablet compact + desktop full) */}
        <div className="hidden md:flex md:items-center md:justify-center md:pb-6 lg:justify-start lg:px-2 lg:pb-7">
          <Link
            href="/"
            aria-label="RPM — Ir para o início"
            className="inline-flex items-center rounded-[10px] transition-opacity duration-[170ms] hover:opacity-90"
          >
            <span className="lg:hidden">
              <BrandLogo compact size={34} />
            </span>
            <span className="hidden lg:inline-flex">
              <BrandLogo size={38} />
            </span>
          </Link>
        </div>

        {/* Exact 6 primary areas */}
        <nav
          aria-label="Navegação principal"
          className="grid grid-cols-6 gap-0.5 md:flex md:flex-col md:gap-1"
        >
          {PRIMARY_NAV_ITEMS.map((item) => {
            const active = isNavItemActive(pathname, item.href);
            const Icon = item.icon;

            return (
              <Tooltip key={item.id}>
                <TooltipTrigger asChild>
                  <Link
                    href={item.href}
                    aria-label={item.label}
                    aria-current={active ? 'page' : undefined}
                    className={cn(
                      'group relative flex min-h-[48px] flex-col items-center justify-center gap-1 rounded-[10px] border border-transparent px-1 py-1.5 text-center font-medium select-none',
                      'transition-[background-color,border-color,color,transform] duration-[170ms] ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.98]',
                      'md:min-h-[44px] md:flex-row md:justify-center md:px-0 md:py-2.5 lg:justify-start lg:gap-3 lg:px-3 lg:text-left',
                      active
                        ? 'rpm-nav-active border-transparent md:border-[#D45368]/30 text-[#F5E9EC]'
                        : 'text-[#A5A9B1] hover:bg-white/[0.05] hover:text-[#F2F1F0]',
                    )}
                  >
                    {/* Crisp Ruby top indicator bar on mobile dock */}
                    {active ? (
                      <span
                        aria-hidden="true"
                        className="absolute top-0.5 left-1/2 h-0.5 w-6 -translate-x-1/2 rounded-full bg-[#DC7387] md:hidden"
                      />
                    ) : null}

                    <Icon
                      className={cn(
                        'h-[18px] w-[18px] shrink-0 transition-colors duration-[170ms]',
                        active
                          ? 'text-[#DC7387]'
                          : 'text-[#A5A9B1] group-hover:text-[#F2F1F0]',
                      )}
                      aria-hidden="true"
                    />

                    <span
                      aria-hidden="true"
                      className="max-w-full truncate text-[9.5px] leading-tight tracking-[-0.01em] md:sr-only lg:not-sr-only lg:text-[13px] lg:tracking-normal"
                    >
                      {item.mobilePrefixSrOnly ? (
                        <>
                          <span className="hidden lg:inline">{item.mobilePrefixSrOnly}</span>
                          <span className="capitalize lg:normal-case">
                            {item.mobileVisibleLabel}
                          </span>
                        </>
                      ) : (
                        item.label
                      )}
                    </span>
                  </Link>
                </TooltipTrigger>
                <TooltipContent side="right" className="hidden md:block lg:hidden">
                  {item.label}
                </TooltipContent>
              </Tooltip>
            );
          })}
        </nav>

        <div className="hidden md:block md:flex-1" />

        {/* Secondary navigation (desktop & tablet; accessed via top visitor button on mobile) */}
        <nav
          aria-label="Navegação secundária"
          className="hidden md:flex md:flex-col md:gap-1"
        >
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={() => setAccountModal('favorites')}
                className="flex min-h-[42px] w-full items-center justify-center gap-3 rounded-[10px] border border-transparent px-3 py-2 text-[13px] font-medium text-[#A5A9B1] transition-colors duration-[170ms] hover:bg-white/[0.05] hover:text-[#F2F1F0] lg:justify-start cursor-pointer"
              >
                <Heart className="h-[17px] w-[17px] shrink-0" aria-hidden="true" />
                <span className="md:sr-only lg:not-sr-only">Favoritos</span>
              </button>
            </TooltipTrigger>
            <TooltipContent side="right" className="hidden md:block lg:hidden">
              Favoritos
            </TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={() => setAccountModal('settings')}
                className="flex min-h-[42px] w-full items-center justify-center gap-3 rounded-[10px] border border-transparent px-3 py-2 text-[13px] font-medium text-[#A5A9B1] transition-colors duration-[170ms] hover:bg-white/[0.05] hover:text-[#F2F1F0] lg:justify-start cursor-pointer"
              >
                <Settings className="h-[17px] w-[17px] shrink-0" aria-hidden="true" />
                <span className="md:sr-only lg:not-sr-only">Configurações</span>
              </button>
            </TooltipTrigger>
            <TooltipContent side="right" className="hidden md:block lg:hidden">
              Configurações
            </TooltipContent>
          </Tooltip>
        </nav>

        {/* Discreet desktop footer */}
        <div className="hidden lg:block mt-3 border-t border-white/[0.08] px-3 pt-3.5">
          <div className="text-[11px] font-medium text-[#A5A9B1]">RPM · Plataforma BR</div>
          <div className="mt-0.5 text-[11px] text-[#969AA3]">Pessoal · Não comercial</div>
        </div>
      </aside>

      {/* Main workspace column */}
      <div className="flex min-w-0 flex-col">
        {/* Sticky 68px Liquid Glass Topbar */}
        <header className="sticky top-0 z-30 flex h-[60px] md:h-[68px] items-center justify-between gap-3 border-b border-white/[0.08] rpm-glass-topbar px-3.5 sm:px-6 lg:px-8">
          {/* Mobile brand mark */}
          <Link
            href="/"
            aria-label="RPM — Início"
            className="inline-flex shrink-0 items-center md:hidden"
          >
            <BrandLogo compact size={30} />
          </Link>

          {/* Global search trigger (⌘K / Ctrl+K) */}
          <button
            type="button"
            onClick={() => setSearchOpen(true)}
            aria-label="Pesquisar marca, modelo ou versão (atalho Command K ou Control K)"
            className="flex h-10 min-w-0 flex-1 max-w-[440px] items-center gap-2.5 rounded-[10px] border border-white/[0.09] bg-white/[0.04] px-3 text-left text-xs sm:text-[13px] text-[#A5A9B1] transition-colors duration-[170ms] hover:border-white/[0.2] hover:bg-white/[0.07] hover:text-[#F2F1F0] cursor-pointer"
          >
            <Search className="h-4 w-4 shrink-0 text-[#A5A9B1]" aria-hidden="true" />
            <span className="truncate flex-1">Pesquisar marca, modelo ou versão</span>
            <kbd className="hidden sm:inline-flex shrink-0 items-center rounded-[5px] border border-white/[0.12] bg-[#14161B] px-1.5 py-0.5 font-mono text-[10px] text-[#A5A9B1]">
              ⌘K
            </kbd>
          </button>

          {/* Right status & honest visitor control */}
          <div className="flex shrink-0 items-center gap-2 sm:gap-3">
            <Badge
              variant="outline"
              className="hidden sm:inline-flex font-mono text-[10px] tracking-[0.06em]"
            >
              BRASIL · PT-BR
            </Badge>

            <button
              type="button"
              onClick={() => setAccountModal('visitor')}
              aria-label="Visitante — opções de sessão e configurações"
              className="inline-flex h-9 items-center gap-2 rounded-full border border-white/[0.12] bg-[#16191F] pl-2 pr-3 text-xs font-medium text-[#F2F1F0] transition-colors duration-[170ms] hover:border-[#DC7387]/45 hover:bg-[#1E222A] cursor-pointer"
            >
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#24191D] text-[#DC7387]">
                <UserRound className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
              <span className="hidden xs:inline sm:inline">Visitante</span>
            </button>
          </div>
        </header>

        {/* Page Content */}
        <main
          id="rpm-main-content"
          tabIndex={-1}
          className="mx-auto w-full max-w-[1440px] flex-1 px-4 pt-5 pb-24 sm:px-6 md:pb-10 lg:px-8 lg:pt-7 focus:outline-none"
        >
          {children}
        </main>
      </div>

      {/* Global Search Dialog (⌘K / Ctrl+K) connected to real /api/v1/catalog */}
      <Dialog open={searchOpen} onOpenChange={handleSearchOpenChange}>
        <DialogContent className="max-w-xl p-0 overflow-hidden" aria-describedby="rpm-search-desc">
          <div className="border-b border-white/[0.08] p-4 sm:p-5">
            <DialogHeader>
              <DialogTitle>Pesquisa global</DialogTitle>
              <DialogDescription id="rpm-search-desc">
                Busque veículos reais por fabricante, modelo, versão, ano ou código FIPE, ou navegue
                diretamente pelas áreas do RPM.
              </DialogDescription>
            </DialogHeader>
            <div className="relative mt-4">
              <Search
                className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#DC7387]"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(event) => {
                  const next = event.target.value;
                  setSearchQuery(next);
                  if (next.trim().length < 2) {
                    setCatalogSearch(INITIAL_SEARCH_STATE);
                  }
                }}
                placeholder="Buscar Corolla, Onix, 2026, 004519-5 ou ir para uma área..."
                aria-label="Pesquisar veículos ou áreas do RPM"
                autoFocus
                className="h-11 w-full rounded-[11px] border border-white/[0.12] bg-[#14171C] pl-10 pr-9 text-sm text-[#F2F1F0] placeholder:text-[#969AA3] focus:border-[#DC7387]/65 focus:outline-none"
              />
              {searchQuery ? (
                <button
                  type="button"
                  aria-label="Limpar pesquisa"
                  onClick={() => {
                    setSearchQuery('');
                    setCatalogSearch(INITIAL_SEARCH_STATE);
                  }}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 inline-flex h-6 w-6 items-center justify-center rounded-md text-[#A5A9B1] hover:bg-white/[0.08] hover:text-[#F2F1F0] cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              ) : null}
            </div>
          </div>

          <div className="max-h-[420px] overflow-y-auto p-3 sm:p-4 space-y-4">
            {/* Real Catalog Vehicle Results (>= 2 characters) */}
            {shouldQueryCatalog ? (
              <section aria-label="Veículos encontrados no catálogo" className="space-y-2">
                <div className="flex items-center justify-between gap-2 px-2">
                  <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#A5A9B1]">
                    Veículos no catálogo
                  </span>
                  {catalogSearch.status === 'success' && catalogSearch.databaseState === 'ready' ? (
                    <span className="font-mono text-[10px] text-[#969AA3]">
                      {catalogSearch.totalMatched}{' '}
                      {catalogSearch.totalMatched === 1 ? 'resultado' : 'resultados'}
                    </span>
                  ) : null}
                </div>

                {catalogSearch.status === 'loading' || catalogSearch.status === 'idle' ? (
                  <div
                    role="status"
                    aria-label="Buscando veículos no catálogo"
                    className="space-y-1.5 px-1"
                  >
                    <Skeleton className="h-12 w-full rounded-[10px]" />
                    <Skeleton className="h-12 w-full rounded-[10px]" />
                    <Skeleton className="h-12 w-full rounded-[10px]" />
                  </div>
                ) : catalogSearch.status === 'error' ? (
                  <div
                    role="alert"
                    className="rounded-[12px] border border-[#F27482]/35 bg-[#1B1215] p-3.5 space-y-2"
                  >
                    <div className="flex items-start gap-2.5">
                      <AlertCircle
                        className="mt-0.5 h-4 w-4 shrink-0 text-[#F27482]"
                        aria-hidden="true"
                      />
                      <div className="min-w-0 flex-1 space-y-1">
                        <p className="text-xs font-medium text-[#F2F1F0]">
                          Não foi possível consultar o catálogo
                        </p>
                        <p className="text-[11px] text-[#E4C7CC]">
                          {catalogSearch.errorMessage}
                        </p>
                      </div>
                    </div>
                    <Button
                      variant="secondary"
                      size="sm"
                      className="h-8 text-[11px]"
                      onClick={() => setSearchRetryTick((tick) => tick + 1)}
                    >
                      <RefreshCw className="h-3 w-3" aria-hidden="true" />
                      Tentar novamente
                    </Button>
                  </div>
                ) : catalogSearch.databaseState !== 'ready' ? (
                  <div className="rounded-[12px] border border-dashed border-white/[0.12] px-4 py-4 text-xs text-[#A5A9B1]">
                    {catalogSearch.databaseState === 'not_configured'
                      ? 'Banco PostgreSQL ainda não conectado neste ambiente.'
                      : 'Catálogo aguardando publicação da carga FIPE + PBEV.'}
                  </div>
                ) : catalogSearch.items.length === 0 ? (
                  <div className="rounded-[12px] border border-dashed border-white/[0.12] px-4 py-4 text-xs text-[#A5A9B1]">
                    Nenhum veículo encontrado para &ldquo;{trimmedQuery}&rdquo;.
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    <ul className="space-y-1" role="list">
                      {catalogSearch.items.map((item) => {
                        const yearTag = formatVehicleYearTag(item);
                        const coverageMeta = COVERAGE_BADGE_META[item.coverageTier];
                        const CoverageIcon = coverageMeta.icon;
                        return (
                          <li key={item.id}>
                            <Link
                              href={`/explorar/${encodeURIComponent(item.id)}`}
                              onClick={() => handleSearchOpenChange(false)}
                              className="group flex items-center gap-3 rounded-[11px] border border-transparent px-3 py-2.5 transition-colors duration-[150ms] hover:border-white/[0.1] hover:bg-white/[0.05]"
                            >
                              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px] border border-white/[0.08] bg-[#171A20] text-[#DC7387]">
                                <CarFront className="h-4 w-4" aria-hidden="true" />
                              </span>
                              <span className="min-w-0 flex-1">
                                <span className="flex flex-wrap items-center gap-1.5 text-[13px] font-medium text-[#F2F1F0]">
                                  <span className="truncate">
                                    {item.manufacturer} {item.subModel ?? item.model}
                                  </span>
                                  {yearTag ? (
                                    <span className="font-mono text-[11px] text-[#A5A9B1]">
                                      · {yearTag}
                                    </span>
                                  ) : null}
                                  {item.variants && item.variants.length > 1 ? (
                                    <span className="rounded border border-white/[0.1] bg-white/[0.04] px-1.5 py-0 font-mono text-[9.5px] text-[#C8CCD4]">
                                      {item.variants.length} opções
                                    </span>
                                  ) : null}
                                </span>
                                <span className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-[#A5A9B1]">
                                  <span className="truncate max-w-[230px]">{item.versionName}</span>
                                  {item.latestFipePriceBrl ? (
                                    <span className="font-mono font-medium text-[#F2F1F0] tabular-nums">
                                      {formatBrlDisplay(item.latestFipePriceBrl)}
                                    </span>
                                  ) : null}
                                </span>
                              </span>
                              <Badge
                                variant={coverageMeta.variant}
                                className="hidden sm:inline-flex shrink-0 text-[10px]"
                              >
                                <CoverageIcon className="h-3 w-3" aria-hidden="true" />
                                <span>{coverageMeta.label}</span>
                              </Badge>
                              <ArrowRight
                                className="h-4 w-4 shrink-0 text-[#A5A9B1] transition-transform duration-[150ms] group-hover:translate-x-0.5 group-hover:text-[#F2F1F0]"
                                aria-hidden="true"
                              />
                            </Link>
                          </li>
                        );
                      })}
                    </ul>

                    {catalogSearch.totalMatched > catalogSearch.items.length ? (
                      <Link
                        href={`/explorar?q=${encodeURIComponent(trimmedQuery)}`}
                        onClick={() => handleSearchOpenChange(false)}
                        className="flex items-center justify-between rounded-[10px] border border-white/[0.08] bg-[#14171D] px-3 py-2 text-xs font-medium text-[#DC7387] transition-colors duration-[150ms] hover:border-[#DC7387]/40 hover:bg-[#191D24]"
                      >
                        <span>
                          Ver todos os {catalogSearch.totalMatched} resultados em Explorar
                        </span>
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </Link>
                    ) : null}
                  </div>
                )}
              </section>
            ) : (
              <p className="px-2 text-[11px] text-[#969AA3]">
                Digite ao menos 2 caracteres para consultar o catálogo real por fabricante, modelo,
                versão, ano ou código FIPE.
              </p>
            )}

            {/* Primary Platform Routes */}
            <section aria-label="Áreas da plataforma" className="space-y-2">
              <div className="flex items-center justify-between px-2">
                <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#A5A9B1]">
                  Áreas da plataforma
                </span>
                <Badge variant="outline">Catálogo ativo</Badge>
              </div>

              {filteredAreas.length > 0 ? (
                <ul className="space-y-1" role="list">
                  {filteredAreas.map((item) => {
                    const Icon = item.icon;
                    return (
                      <li key={item.id}>
                        <Link
                          href={item.href}
                          onClick={() => handleSearchOpenChange(false)}
                          className="group flex items-center gap-3 rounded-[11px] border border-transparent px-3 py-2.5 transition-colors duration-[150ms] hover:border-white/[0.1] hover:bg-white/[0.05]"
                        >
                          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px] border border-white/[0.08] bg-[#171A20] text-[#DC7387]">
                            <Icon className="h-4 w-4" aria-hidden="true" />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block text-[13px] font-medium text-[#F2F1F0]">
                              {item.label}
                            </span>
                            <span className="block truncate text-xs text-[#A5A9B1]">
                              {item.description}
                            </span>
                          </span>
                          <ArrowRight
                            className="h-4 w-4 shrink-0 text-[#A5A9B1] transition-transform duration-[150ms] group-hover:translate-x-0.5 group-hover:text-[#F2F1F0]"
                            aria-hidden="true"
                          />
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              ) : !shouldQueryCatalog ? (
                <div className="rounded-[12px] border border-dashed border-white/[0.12] px-4 py-5 text-center text-xs text-[#A5A9B1]">
                  Nenhuma área corresponde a &ldquo;{trimmedQuery}&rdquo;.
                </div>
              ) : null}
            </section>
          </div>
        </DialogContent>
      </Dialog>

      {/* Visitor / Favorites / Settings Honest Dialog */}
      <Dialog
        open={accountModal !== null}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setAccountModal(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {accountModal === 'favorites'
                ? 'Favoritos'
                : accountModal === 'settings'
                  ? 'Configurações da sessão'
                  : 'Modo visitante'}
            </DialogTitle>
            <DialogDescription>
              {accountModal === 'favorites'
                ? 'Você está navegando como visitante sem conta autenticada.'
                : accountModal === 'settings'
                  ? 'Preferências sincronizadas por conta são opcionais e ainda não estão habilitadas.'
                  : 'Consulta pública aberta sem login: catálogo, comparador, mercado FIPE e simuladores operam sem cadastro.'}
            </DialogDescription>
          </DialogHeader>

          <div className="mt-4 space-y-3">
            <div className="rounded-[12px] border border-white/[0.08] bg-[#111316] p-3.5 text-xs text-[#A5A9B1] space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#F2F1F0] font-medium">Estado de autenticação</span>
                <Badge variant="outline">Visitante</Badge>
              </div>
              <p className="leading-relaxed">
                Nenhum dado pessoal, favorito ou veículo está associado a esta sessão. O RPM não
                solicita placa, Renavam ou CPF para o uso do catálogo, comparador ou simuladores.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Button
                variant={accountModal === 'favorites' ? 'primary' : 'ghost'}
                size="sm"
                onClick={() => setAccountModal('favorites')}
              >
                <Heart className="h-3.5 w-3.5" aria-hidden="true" />
                Favoritos
              </Button>
              <Button
                variant={accountModal === 'settings' ? 'primary' : 'ghost'}
                size="sm"
                onClick={() => setAccountModal('settings')}
              >
                <Settings className="h-3.5 w-3.5" aria-hidden="true" />
                Configurações
              </Button>
              <Button
                variant="secondary"
                size="sm"
                className="ml-auto"
                onClick={() => setAccountModal(null)}
              >
                Entendi
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
