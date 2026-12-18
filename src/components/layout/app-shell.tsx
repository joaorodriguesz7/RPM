'use client';

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  AlertCircle,
  ArrowRight,
  CarFront,
  CheckCircle2,
  Download,
  Gauge,
  Heart,
  LogIn,
  LogOut,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  Tag,
  Trash2,
  UserRound,
  X,
} from 'lucide-react';
import type {
  AccountDataExportResponse,
  CatalogListResponse,
  CatalogVehicleSummary,
  CoverageTier,
  FavoriteVehicleItem,
  FavoritesListResponse,
} from '@/shared/api-contracts';
import { formatBrlDisplay } from '@/shared/money';
import { fetchApiJson, type ApiClientError } from '@/components/providers/query-provider';
import { mutateApiJson, useAuth } from '@/components/providers/auth-provider';
import { Badge } from '@/components/ui/card';
import { Button, ButtonLink } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { useToast } from '@/components/ui/toast';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/components/ui/cn';
import { BrandLogo } from './brand-logo';
import { PRIMARY_NAV_ITEMS, isNavItemActive, type PrimaryNavItem } from './navigation';

type AccountModalTab = 'favorites' | 'settings' | 'visitor' | null;

const MOBILE_DOCK_LABELS: Record<PrimaryNavItem['id'], string> = {
  home: 'Início',
  explorar: 'Explorar',
  comparar: 'Comparar',
  mercado: 'Mercado',
  simuladores: 'Simulador',
  garagem: 'Garagem',
};

const COVERAGE_BADGE_META: Record<
  CoverageTier,
  { label: string; variant: 'verified' | 'ruby' | 'outline'; icon: typeof CheckCircle2 }
> = {
  curated_complete: { label: 'Ficha verificada', variant: 'verified', icon: CheckCircle2 },
  fipe_pbev: { label: 'FIPE + PBEV', variant: 'ruby', icon: Gauge },
  fipe_only: { label: 'FIPE', variant: 'outline', icon: Tag },
};

const ROLE_LABELS: Record<'user' | 'curator' | 'admin', string> = {
  user: 'Conta pessoal',
  curator: 'Curador',
  admin: 'Administrador',
};

function formatVehicleYearTag(item: CatalogVehicleSummary): string {
  if (item.isZeroKm) {
    return item.modelYear ? `0 km · ${item.modelYear}` : '0 km';
  }
  return item.modelYear ? String(item.modelYear) : '';
}

function getUserInitials(name: string | null, email: string): string {
  const source = (name ?? '').trim();
  if (source.length > 0) {
    const parts = source.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      return `${parts[0]?.[0] ?? ''}${parts[parts.length - 1]?.[0] ?? ''}`.toUpperCase();
    }
    return source.slice(0, 2).toUpperCase();
  }
  return email.trim().slice(0, 1).toUpperCase() || 'U';
}

function getDisplayName(name: string | null, email: string): string {
  const trimmed = (name ?? '').trim();
  if (trimmed.length > 0) {
    return trimmed.split(/\s+/)[0] ?? trimmed;
  }
  const localPart = email.split('@')[0] ?? email;
  return localPart.length > 16 ? `${localPart.slice(0, 14)}…` : localPart;
}

interface GlobalSearchState {
  status: 'idle' | 'loading' | 'success' | 'error';
  items: CatalogVehicleSummary[];
  totalMatched: number;
  databaseState: 'ready' | 'empty' | 'not_configured';
  errorMessage: string | null;
  requestId?: string;
}

interface FavoritesPanelState {
  status: 'idle' | 'loading' | 'success' | 'error';
  items: FavoriteVehicleItem[];
  errorMessage: string | null;
}

const INITIAL_SEARCH_STATE: GlobalSearchState = {
  status: 'idle',
  items: [],
  totalMatched: 0,
  databaseState: 'ready',
  errorMessage: null,
};

const INITIAL_FAVORITES_STATE: FavoritesPanelState = {
  status: 'idle',
  items: [],
  errorMessage: null,
};

export interface AppShellProps {
  children: ReactNode;
}

export function AppShell({ children }: AppShellProps) {
  const pathname = usePathname() ?? '/';
  const { user, authenticated, openAuthDialog, signOut, refreshSession, clearLocalAccountCache } =
    useAuth();
  const { notify } = useToast();

  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchRetryTick, setSearchRetryTick] = useState(0);
  const [catalogSearch, setCatalogSearch] = useState<GlobalSearchState>(INITIAL_SEARCH_STATE);
  const [accountModal, setAccountModal] = useState<AccountModalTab>(null);

  const [favoritesState, setFavoritesState] = useState<FavoritesPanelState>(INITIAL_FAVORITES_STATE);
  const [favoritesReloadTick, setFavoritesReloadTick] = useState(0);
  const [removingFavoriteId, setRemovingFavoriteId] = useState<string | null>(null);

  const [exportingData, setExportingData] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [accountActionError, setAccountActionError] = useState<string | null>(null);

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

  // Fetch synced favorites ONLY when authenticated and the Favorites tab is open
  useEffect(() => {
    if (!authenticated || accountModal !== 'favorites') {
      return;
    }

    const controller = new AbortController();

    async function loadFavorites() {
      setFavoritesState((prev) => ({ ...prev, status: 'loading', errorMessage: null }));
      try {
        const response = await fetch('/api/v1/me/favorites', {
          method: 'GET',
          credentials: 'same-origin',
          headers: { Accept: 'application/json' },
          signal: controller.signal,
        });
        const json = (await response.json().catch(() => null)) as FavoritesListResponse | null;
        if (!response.ok || !json?.data) {
          throw new Error('Não foi possível carregar seus favoritos agora.');
        }
        if (controller.signal.aborted) return;
        setFavoritesState({
          status: 'success',
          items: json.data.items,
          errorMessage: null,
        });
      } catch (err: unknown) {
        if (controller.signal.aborted) return;
        setFavoritesState({
          status: 'error',
          items: [],
          errorMessage:
            err instanceof Error ? err.message : 'Não foi possível carregar seus favoritos agora.',
        });
      }
    }

    void loadFavorites();

    return () => controller.abort();
  }, [authenticated, accountModal, favoritesReloadTick]);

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

  function handleAccountModalOpenChange(nextOpen: boolean) {
    if (!nextOpen) {
      setAccountModal(null);
      setDeleteConfirmText('');
      setAccountActionError(null);
    }
  }

  async function handleRemoveFavorite(versionId: string) {
    setRemovingFavoriteId(versionId);
    setAccountActionError(null);
    try {
      await mutateApiJson(`/api/v1/me/favorites/${encodeURIComponent(versionId)}`, {
        method: 'DELETE',
      });
      setFavoritesState((prev) => ({
        ...prev,
        items: prev.items.filter((item) => item.versionId !== versionId),
      }));
      notify({
        title: 'Favorito removido',
        tone: 'neutral',
      });
    } catch (err: unknown) {
      setAccountActionError(
        err instanceof Error ? err.message : 'Não foi possível remover este favorito.',
      );
    } finally {
      setRemovingFavoriteId(null);
    }
  }

  async function handleExportAccountData() {
    setExportingData(true);
    setAccountActionError(null);
    try {
      const response = await fetch('/api/v1/me/export', {
        method: 'GET',
        credentials: 'same-origin',
        headers: { Accept: 'application/json' },
      });
      if (!response.ok) {
        throw new Error(`Falha ao exportar dados pessoais (HTTP ${response.status}).`);
      }
      const payload = (await response.json()) as AccountDataExportResponse;
      const blob = new Blob([JSON.stringify(payload, null, 2)], {
        type: 'application/json;charset=utf-8',
      });
      const url = URL.createObjectURL(blob);
      const dateStamp = new Date().toISOString().slice(0, 10);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `rpm-meus-dados-${dateStamp}.json`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);

      notify({
        title: 'Exportação JSON concluída',
        description: 'Arquivo com seus dados pessoais, favoritos e garagem baixado.',
        tone: 'success',
      });
    } catch (err: unknown) {
      setAccountActionError(
        err instanceof Error ? err.message : 'Não foi possível exportar seus dados agora.',
      );
    } finally {
      setExportingData(false);
    }
  }

  async function handleDeleteAccount() {
    if (deleteConfirmText.trim() !== 'EXCLUIR') {
      setAccountActionError('Digite EXCLUIR em maiúsculas para confirmar a exclusão.');
      return;
    }

    setDeletingAccount(true);
    setAccountActionError(null);
    try {
      await mutateApiJson<{ data: { deleted: true } }>('/api/v1/me', {
        method: 'DELETE',
        body: { confirm: 'EXCLUIR' },
      });
      setDeleteConfirmText('');
      setFavoritesState(INITIAL_FAVORITES_STATE);
      clearLocalAccountCache();
      setAccountModal(null);
      await refreshSession();
      notify({
        title: 'Conta excluída permanentemente',
        description: 'Seus registros pessoais, favoritos e garagem foram removidos.',
        tone: 'neutral',
      });
    } catch (err: unknown) {
      setAccountActionError(
        err instanceof Error ? err.message : 'Não foi possível excluir sua conta agora.',
      );
    } finally {
      setDeletingAccount(false);
    }
  }

  async function handleSignOut() {
    setSigningOut(true);
    setAccountActionError(null);
    try {
      await signOut();
      setAccountModal(null);
    } finally {
      setSigningOut(false);
    }
  }

  const displayName = user ? getDisplayName(user.name, user.email) : 'Visitante';
  const userInitials = user ? getUserInitials(user.name, user.email) : null;

  return (
    <div className="min-h-dvh bg-rpm-bg text-rpm-text md:grid md:grid-cols-[76px_minmax(0,1fr)] lg:grid-cols-[236px_minmax(0,1fr)]">
      {/* Accessible skip link for keyboard users */}
      <a
        href="#rpm-main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] focus:rounded-[10px] focus:bg-rpm-ruby focus:px-4 focus:py-2.5 focus:text-sm focus:font-medium focus:text-rpm-text"
      >
        Pular para o conteúdo principal
      </a>

      {/*
        Single responsive navigation landmark:
        - Mobile (<768px): fixed bottom dock with 6 balanced touch targets, zero truncation
        - Tablet (768–1023px): compact 76px left rail with Radix tooltips
        - Desktop (>=1024px): persistent 236px left sidebar with brand, 6 areas & secondary utilities
      */}
      <aside className="fixed inset-x-0 bottom-0 z-40 border-t border-white/[0.1] rpm-glass-dock rpm-safe-bottom px-1 pt-1.5 md:static md:sticky md:top-0 md:z-20 md:flex md:h-dvh md:flex-col md:border-r md:border-t-0 md:border-white/[0.08] md:bg-rpm-side md:backdrop-blur-none md:shadow-none md:px-2.5 md:py-5 lg:px-3.5 lg:py-6">
        {/* Brand header (tablet compact rail + desktop full editorial header) */}
        <div className="hidden md:flex md:items-center md:justify-center md:pb-5 md:mb-1 md:border-b md:border-white/[0.07] lg:justify-start lg:px-2 lg:pb-6 lg:mb-2">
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
          className="grid grid-cols-6 gap-0.5 md:mt-2 md:flex md:flex-col md:gap-1.5"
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
                      'group relative flex min-h-[48px] flex-col items-center justify-center gap-1 rounded-[10px] border border-transparent px-0.5 py-1.5 text-center font-medium select-none',
                      'transition-[background-color,border-color,color,transform] duration-[170ms] ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.98]',
                      'md:min-h-[44px] md:flex-row md:justify-center md:px-0 md:py-2.5 lg:min-h-[42px] lg:justify-start lg:gap-3 lg:px-3 lg:text-left',
                      active
                        ? 'rpm-nav-active border-transparent md:border-rpm-ruby-light/30'
                        : 'text-rpm-secondary hover:bg-white/[0.05] hover:text-rpm-text',
                    )}
                  >
                    {/* Mobile top Ruby indicator bar */}
                    {active ? (
                      <span
                        aria-hidden="true"
                        className="absolute top-0 left-1/2 h-[2px] w-7 -translate-x-1/2 rounded-full bg-rpm-ruby-text md:hidden"
                      />
                    ) : null}

                    {/* Desktop & tablet vertical Ruby left indicator bar */}
                    {active ? (
                      <span
                        aria-hidden="true"
                        className="hidden md:block absolute left-0 top-2 bottom-2 w-[3px] rounded-r-full bg-rpm-ruby-text"
                      />
                    ) : null}

                    <Icon
                      className={cn(
                        'h-[18px] w-[18px] shrink-0 transition-colors duration-[170ms]',
                        active
                          ? 'text-rpm-ruby-text'
                          : 'text-rpm-secondary group-hover:text-rpm-text',
                      )}
                      aria-hidden="true"
                    />

                    <span
                      aria-hidden="true"
                      className="whitespace-nowrap text-[11px] leading-tight tracking-[-0.025em] md:hidden"
                    >
                      {MOBILE_DOCK_LABELS[item.id]}
                    </span>
                    <span
                      aria-hidden="true"
                      className="hidden lg:inline truncate text-[13px] tracking-normal"
                    >
                      {item.label}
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

        {/* Secondary navigation clearly separated from primary 6 areas */}
        <nav
          aria-label="Navegação secundária"
          className="hidden md:flex md:flex-col md:gap-1 md:border-t md:border-white/[0.07] md:pt-3"
        >
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={() => setAccountModal('favorites')}
                className="flex min-h-[44px] lg:min-h-[40px] w-full items-center justify-center gap-3 rounded-[10px] border border-transparent px-3 py-2 text-[13px] font-medium text-rpm-secondary transition-colors duration-[170ms] hover:bg-white/[0.05] hover:text-rpm-text lg:justify-start cursor-pointer"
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
                className="flex min-h-[44px] lg:min-h-[40px] w-full items-center justify-center gap-3 rounded-[10px] border border-transparent px-3 py-2 text-[13px] font-medium text-rpm-secondary transition-colors duration-[170ms] hover:bg-white/[0.05] hover:text-rpm-text lg:justify-start cursor-pointer"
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
        <div className="hidden lg:block mt-3 border-t border-white/[0.07] px-3 pt-3.5">
          <div className="text-[11px] font-medium text-rpm-secondary">RPM · Plataforma BR</div>
          <div className="mt-0.5 text-[11px] text-rpm-muted">Pessoal · Não comercial</div>
        </div>
      </aside>

      {/* Main workspace column */}
      <div className="flex min-w-0 flex-col">
        {/* Sticky Liquid Glass Topbar */}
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
            className="group flex min-h-[42px] sm:min-h-[40px] min-w-0 flex-1 max-w-[460px] items-center gap-2.5 rounded-[11px] border border-white/[0.1] bg-rpm-surface/80 px-3.5 text-left text-xs sm:text-[13px] text-rpm-secondary shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] transition-[background-color,border-color,color] duration-[170ms] hover:border-white/[0.2] hover:bg-rpm-raised hover:text-rpm-text cursor-pointer"
          >
            <Search
              className="h-4 w-4 shrink-0 text-rpm-secondary transition-colors duration-[170ms] group-hover:text-rpm-ruby-text"
              aria-hidden="true"
            />
            <span className="truncate flex-1">Pesquisar marca, modelo ou versão</span>
            <kbd className="hidden sm:inline-flex shrink-0 items-center rounded-[6px] border border-white/[0.12] bg-rpm-bg/90 px-1.5 py-0.5 font-mono text-[11px] text-rpm-secondary">
              ⌘K
            </kbd>
          </button>

          {/* Right status & honest visitor/authenticated account control */}
          <div className="flex shrink-0 items-center gap-2 sm:gap-3">
            <Badge
              variant="outline"
              className="hidden sm:inline-flex font-mono text-[11px] tracking-[0.06em]"
            >
              BRASIL · PT-BR
            </Badge>

            {authenticated && user ? (
              <button
                type="button"
                onClick={() => setAccountModal('visitor')}
                aria-label={`Conta de ${user.name ?? user.email} — favoritos, configurações e sessão`}
                className="inline-flex min-h-[40px] sm:min-h-[38px] items-center gap-2 rounded-full border border-rpm-ruby-light/35 bg-rpm-danger-well pl-1.5 pr-3.5 text-xs font-medium text-rpm-text transition-[background-color,border-color,transform] duration-[170ms] hover:border-rpm-ruby-text/65 hover:bg-rpm-danger-surface active:scale-[0.98] cursor-pointer"
              >
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-rpm-ruby font-mono text-[11px] font-semibold text-rpm-text">
                  {userInitials}
                </span>
                <span className="hidden sm:inline max-w-[120px] truncate">{displayName}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setAccountModal('visitor')}
                aria-label="Visitante — opções de sessão e configurações"
                className="inline-flex min-h-[40px] sm:min-h-[38px] items-center gap-2 rounded-full border border-white/[0.12] bg-rpm-raised pl-2 pr-3.5 text-xs font-medium text-rpm-text transition-[background-color,border-color,transform] duration-[170ms] hover:border-rpm-ruby-text/45 hover:bg-rpm-elevated active:scale-[0.98] cursor-pointer"
              >
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-rpm-danger-surface text-rpm-ruby-text">
                  <UserRound className="h-3.5 w-3.5" aria-hidden="true" />
                </span>
                <span className="hidden sm:inline">Visitante</span>
              </button>
            )}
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
                className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-rpm-ruby-text"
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
                className="rpm-input h-11 pl-10 pr-11 text-sm"
              />
              {searchQuery ? (
                <button
                  type="button"
                  aria-label="Limpar pesquisa"
                  onClick={() => {
                    setSearchQuery('');
                    setCatalogSearch(INITIAL_SEARCH_STATE);
                  }}
                  className="absolute right-1 top-1/2 -translate-y-1/2 inline-flex h-9 w-9 items-center justify-center rounded-[8px] text-rpm-secondary transition-colors duration-[150ms] hover:bg-white/[0.08] hover:text-rpm-text cursor-pointer"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              ) : null}
            </div>
          </div>

          <div className="max-h-[420px] overflow-y-auto p-3 sm:p-4 space-y-4">
            {/* Real Catalog Vehicle Results (>= 2 characters) */}
            {shouldQueryCatalog ? (
              <section aria-label="Veículos encontrados no catálogo" className="space-y-2">
                <div className="flex items-center justify-between gap-2 px-2">
                  <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-rpm-secondary">
                    Veículos no catálogo
                  </span>
                  {catalogSearch.status === 'success' && catalogSearch.databaseState === 'ready' ? (
                    <span className="font-mono text-[11px] text-rpm-muted">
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
                    className="rounded-[12px] border border-rpm-error/35 bg-rpm-danger-well p-3.5 space-y-2.5"
                  >
                    <div className="flex items-start gap-2.5">
                      <AlertCircle
                        className="mt-0.5 h-4 w-4 shrink-0 text-rpm-error"
                        aria-hidden="true"
                      />
                      <div className="min-w-0 flex-1 space-y-1">
                        <p className="text-xs font-medium text-rpm-text">
                          Não foi possível consultar o catálogo
                        </p>
                        <p className="text-[11px] text-rpm-error-text/90">
                          {catalogSearch.errorMessage}
                        </p>
                      </div>
                    </div>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => setSearchRetryTick((tick) => tick + 1)}
                    >
                      <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                      Tentar novamente
                    </Button>
                  </div>
                ) : catalogSearch.databaseState !== 'ready' ? (
                  <div className="rounded-[12px] border border-dashed border-white/[0.12] px-4 py-4 text-xs text-rpm-secondary">
                    {catalogSearch.databaseState === 'not_configured'
                      ? 'Banco PostgreSQL ainda não conectado neste ambiente.'
                      : 'Catálogo aguardando publicação da carga FIPE + PBEV.'}
                  </div>
                ) : catalogSearch.items.length === 0 ? (
                  <div className="rounded-[12px] border border-dashed border-white/[0.12] px-4 py-4 text-xs text-rpm-secondary">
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
                              className="group flex min-h-[52px] items-center gap-3 rounded-[11px] border border-transparent px-3 py-2.5 transition-colors duration-[150ms] hover:border-white/[0.1] hover:bg-white/[0.05]"
                            >
                              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[9px] border border-white/[0.08] bg-rpm-raised text-rpm-ruby-text">
                                <CarFront className="h-4 w-4" aria-hidden="true" />
                              </span>
                              <span className="min-w-0 flex-1">
                                <span className="flex flex-wrap items-center gap-1.5 text-[13px] font-medium text-rpm-text">
                                  <span className="truncate">
                                    {item.manufacturer} {item.subModel ?? item.model}
                                  </span>
                                  {yearTag ? (
                                    <span className="font-mono text-[11px] text-rpm-secondary">
                                      · {yearTag}
                                    </span>
                                  ) : null}
                                  {item.variants && item.variants.length > 1 ? (
                                    <span className="rounded border border-white/[0.1] bg-white/[0.04] px-1.5 py-0.5 font-mono text-[11px] text-rpm-label">
                                      {item.variants.length} opções
                                    </span>
                                  ) : null}
                                </span>
                                <span className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-rpm-secondary">
                                  <span className="truncate max-w-[230px]">{item.versionName}</span>
                                  {item.latestFipePriceBrl ? (
                                    <span className="font-mono font-medium text-rpm-text tabular-nums">
                                      {formatBrlDisplay(item.latestFipePriceBrl)}
                                    </span>
                                  ) : null}
                                </span>
                              </span>
                              <Badge
                                variant={coverageMeta.variant}
                                className="hidden sm:inline-flex shrink-0 text-[11px]"
                              >
                                <CoverageIcon className="h-3 w-3" aria-hidden="true" />
                                <span>{coverageMeta.label}</span>
                              </Badge>
                              <ArrowRight
                                className="h-4 w-4 shrink-0 text-rpm-secondary transition-transform duration-[150ms] group-hover:translate-x-0.5 group-hover:text-rpm-text"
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
                        className="flex min-h-[42px] items-center justify-between rounded-[10px] border border-white/[0.08] bg-rpm-input px-3.5 py-2 text-xs font-medium text-rpm-ruby-text transition-colors duration-[150ms] hover:border-rpm-ruby-text/40 hover:bg-rpm-raised"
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
              <p className="px-2 text-xs text-rpm-muted">
                Digite ao menos 2 caracteres para consultar o catálogo real por fabricante, modelo,
                versão, ano ou código FIPE.
              </p>
            )}

            {/* Primary Platform Routes */}
            <section aria-label="Áreas da plataforma" className="space-y-2">
              <div className="flex items-center justify-between px-2">
                <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-rpm-secondary">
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
                          className="group flex min-h-[48px] items-center gap-3 rounded-[11px] border border-transparent px-3 py-2.5 transition-colors duration-[150ms] hover:border-white/[0.1] hover:bg-white/[0.05]"
                        >
                          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[9px] border border-white/[0.08] bg-rpm-raised text-rpm-ruby-text">
                            <Icon className="h-4 w-4" aria-hidden="true" />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block text-[13px] font-medium text-rpm-text">
                              {item.label}
                            </span>
                            <span className="block truncate text-xs text-rpm-secondary">
                              {item.description}
                            </span>
                          </span>
                          <ArrowRight
                            className="h-4 w-4 shrink-0 text-rpm-secondary transition-transform duration-[150ms] group-hover:translate-x-0.5 group-hover:text-rpm-text"
                            aria-hidden="true"
                          />
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              ) : !shouldQueryCatalog ? (
                <div className="rounded-[12px] border border-dashed border-white/[0.12] px-4 py-5 text-center text-xs text-rpm-secondary">
                  Nenhuma área corresponde a &ldquo;{trimmedQuery}&rdquo;.
                </div>
              ) : null}
            </section>
          </div>
        </DialogContent>
      </Dialog>

      {/* Account / Visitor / Favorites / Settings (LGPD) Dialog */}
      <Dialog open={accountModal !== null} onOpenChange={handleAccountModalOpenChange}>
        <DialogContent className="max-w-lg max-h-[88dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {accountModal === 'favorites'
                ? 'Favoritos'
                : accountModal === 'settings'
                  ? authenticated
                    ? 'Configurações da conta'
                    : 'Configurações da sessão'
                  : authenticated
                    ? 'Minha conta'
                    : 'Modo visitante'}
            </DialogTitle>
            <DialogDescription>
              {accountModal === 'favorites'
                ? authenticated
                  ? 'Versões salvas na sua conta pessoal para consulta rápida e acompanhamento FIPE.'
                  : 'Você está navegando como visitante sem conta autenticada.'
                : accountModal === 'settings'
                  ? authenticated
                    ? 'Controle de privacidade, portabilidade LGPD em JSON e exclusão permanente da conta.'
                    : 'Entre ou crie uma conta opcional para sincronizar favoritos e gerenciar sua garagem.'
                  : authenticated
                    ? 'Sessão privada ativa com isolamento estrito dos seus favoritos e veículos.'
                    : 'Consulta pública aberta sem login: catálogo, comparador, mercado FIPE e simuladores operam sem cadastro.'}
            </DialogDescription>
          </DialogHeader>

          <div className="mt-4 space-y-4">
            {accountActionError ? (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-[11px] border border-rpm-error/35 bg-rpm-danger-well px-3 py-2.5 text-xs text-rpm-error-text"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rpm-error" aria-hidden="true" />
                <span>{accountActionError}</span>
              </div>
            ) : null}

            {/* Unauthenticated Visitor Panel */}
            {!authenticated || !user ? (
              <>
                <div className="rounded-[12px] border border-white/[0.08] bg-rpm-surface/90 p-3.5 text-xs text-rpm-secondary space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-rpm-text font-medium">Estado de autenticação</span>
                    <Badge variant="outline">Visitante</Badge>
                  </div>
                  <p className="leading-relaxed">
                    Nenhum dado pessoal, favorito ou veículo está associado a esta sessão. O RPM não
                    solicita placa, Renavam ou CPF para o uso do catálogo, comparador ou simuladores.
                  </p>
                  <div className="pt-1">
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => {
                        setAccountModal(null);
                        openAuthDialog('login');
                      }}
                    >
                      <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
                      Entrar ou criar conta
                    </Button>
                  </div>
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
              </>
            ) : (
              /* Authenticated Account / Favorites / LGPD Settings Panel */
              <>
                {/* Tab Switcher inside Authenticated Modal */}
                <div className="flex flex-wrap items-center gap-1.5 border-b border-white/[0.08] pb-3">
                  <Button
                    variant={accountModal === 'visitor' ? 'primary' : 'ghost'}
                    size="sm"
                    onClick={() => {
                      setAccountActionError(null);
                      setAccountModal('visitor');
                    }}
                  >
                    <UserRound className="h-3.5 w-3.5" aria-hidden="true" />
                    Conta
                  </Button>
                  <Button
                    variant={accountModal === 'favorites' ? 'primary' : 'ghost'}
                    size="sm"
                    onClick={() => {
                      setAccountActionError(null);
                      setAccountModal('favorites');
                    }}
                  >
                    <Heart className="h-3.5 w-3.5" aria-hidden="true" />
                    Favoritos
                  </Button>
                  <Button
                    variant={accountModal === 'settings' ? 'primary' : 'ghost'}
                    size="sm"
                    onClick={() => {
                      setAccountActionError(null);
                      setAccountModal('settings');
                    }}
                  >
                    <Settings className="h-3.5 w-3.5" aria-hidden="true" />
                    Configurações
                  </Button>
                </div>

                {/* Tab: Account Profile */}
                {accountModal === 'visitor' ? (
                  <div className="space-y-3">
                    <div className="rounded-[12px] border border-white/[0.08] bg-rpm-surface/90 p-4 space-y-3">
                      <div className="flex items-center gap-3">
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-rpm-ruby font-mono text-sm font-semibold text-rpm-text">
                          {userInitials}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-semibold text-rpm-text">
                            {user.name ?? displayName}
                          </p>
                          <p className="truncate text-xs text-rpm-secondary">{user.email}</p>
                        </div>
                        <Badge variant="verified">{ROLE_LABELS[user.role]}</Badge>
                      </div>

                      <div className="flex items-center gap-2 border-t border-white/[0.07] pt-3 text-[11px] text-rpm-secondary">
                        <ShieldCheck
                          className="h-3.5 w-3.5 shrink-0 text-rpm-verified"
                          aria-hidden="true"
                        />
                        <span>Dados isolados na sua conta · Sem placa, Renavam ou CPF.</span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <ButtonLink
                        href="/garagem"
                        variant="primary"
                        size="sm"
                        onClick={() => setAccountModal(null)}
                      >
                        <CarFront className="h-3.5 w-3.5" aria-hidden="true" />
                        Ir para Minha garagem
                      </ButtonLink>
                      <Button
                        variant="outline"
                        size="sm"
                        loading={signingOut}
                        onClick={() => void handleSignOut()}
                        className="ml-auto"
                      >
                        <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                        Sair
                      </Button>
                    </div>
                  </div>
                ) : null}

                {/* Tab: Synced Favorites */}
                {accountModal === 'favorites' ? (
                  <div className="space-y-3">
                    {favoritesState.status === 'loading' ? (
                      <div role="status" aria-label="Carregando favoritos" className="space-y-2">
                        <Skeleton className="h-14 w-full rounded-[11px]" />
                        <Skeleton className="h-14 w-full rounded-[11px]" />
                      </div>
                    ) : favoritesState.status === 'error' ? (
                      <div
                        role="alert"
                        className="rounded-[12px] border border-rpm-error/35 bg-rpm-danger-well p-3.5 space-y-2 text-xs text-rpm-error-text"
                      >
                        <p>{favoritesState.errorMessage}</p>
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => setFavoritesReloadTick((t) => t + 1)}
                        >
                          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                          Tentar novamente
                        </Button>
                      </div>
                    ) : favoritesState.items.length === 0 ? (
                      <div className="rounded-[12px] border border-dashed border-white/[0.12] bg-rpm-inset p-5 text-center space-y-2.5">
                        <p className="text-xs font-medium text-rpm-text">
                          Nenhum veículo favoritado ainda
                        </p>
                        <p className="text-xs text-rpm-secondary">
                          Explore fichas técnicas reais e salve suas versões preferidas para acesso
                          rápido.
                        </p>
                        <ButtonLink
                          href="/explorar"
                          variant="secondary"
                          size="sm"
                          onClick={() => setAccountModal(null)}
                        >
                          Explorar catálogo
                        </ButtonLink>
                      </div>
                    ) : (
                      <ul className="space-y-2 max-h-[300px] overflow-y-auto pr-1" role="list">
                        {favoritesState.items.map((fav) => (
                          <li
                            key={fav.id}
                            className="flex items-center gap-2.5 rounded-[11px] border border-white/[0.08] bg-rpm-surface px-3 py-2.5"
                          >
                            <Link
                              href={`/explorar/${encodeURIComponent(fav.versionId)}`}
                              onClick={() => setAccountModal(null)}
                              className="min-w-0 flex-1 group"
                            >
                              <p className="truncate text-xs font-semibold text-rpm-text group-hover:text-rpm-ruby-text transition-colors">
                                {fav.vehicle.manufacturer} {fav.vehicle.model}{' '}
                                {fav.vehicle.modelYear ? `· ${fav.vehicle.modelYear}` : ''}
                              </p>
                              <p className="truncate text-[11px] text-rpm-secondary">
                                {fav.vehicle.versionName}
                              </p>
                            </Link>
                            {fav.vehicle.latestFipePriceBrl ? (
                              <span className="shrink-0 font-mono text-xs font-medium text-rpm-text tabular-nums">
                                {formatBrlDisplay(fav.vehicle.latestFipePriceBrl)}
                              </span>
                            ) : null}
                            <button
                              type="button"
                              aria-label={`Remover ${fav.vehicle.manufacturer} ${fav.vehicle.model} dos favoritos`}
                              disabled={removingFavoriteId === fav.versionId}
                              onClick={() => void handleRemoveFavorite(fav.versionId)}
                              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[9px] border border-white/[0.08] text-rpm-secondary transition-colors duration-[150ms] hover:border-rpm-error/45 hover:bg-rpm-danger-surface hover:text-rpm-error-text disabled:opacity-45 cursor-pointer"
                            >
                              <Trash2 className="h-4 w-4" aria-hidden="true" />
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                ) : null}

                {/* Tab: LGPD Settings & Danger Zone */}
                {accountModal === 'settings' ? (
                  <div className="space-y-3.5">
                    <div className="rounded-[12px] border border-white/[0.08] bg-rpm-surface/90 p-3.5 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-rpm-text">
                          Portabilidade de dados (LGPD)
                        </span>
                        <Badge variant="outline">JSON</Badge>
                      </div>
                      <p className="text-xs text-rpm-secondary leading-relaxed">
                        Baixe uma cópia completa do seu perfil, favoritos, veículos da garagem,
                        manutenções, abastecimentos e despesas em formato estruturado.
                      </p>
                      <Button
                        variant="secondary"
                        size="sm"
                        loading={exportingData}
                        onClick={() => void handleExportAccountData()}
                      >
                        <Download className="h-3.5 w-3.5" aria-hidden="true" />
                        Exportar meus dados (JSON)
                      </Button>
                    </div>

                    <div className="rounded-[12px] border border-rpm-error/30 bg-rpm-danger-well p-3.5 space-y-2.5">
                      <span className="block text-xs font-semibold text-rpm-error-text">
                        Excluir minha conta
                      </span>
                      <p className="text-xs text-rpm-error-text/80 leading-relaxed">
                        Ação permanente: remove sua conta, sessões, favoritos e todo o histórico da
                        garagem pessoal. Para confirmar, digite{' '}
                        <strong className="font-mono text-rpm-text">EXCLUIR</strong> abaixo.
                      </p>
                      <div className="flex flex-col sm:flex-row gap-2">
                        <label htmlFor="rpm-delete-account-confirm" className="sr-only">
                          Digite EXCLUIR para confirmar a exclusão da conta
                        </label>
                        <input
                          id="rpm-delete-account-confirm"
                          type="text"
                          value={deleteConfirmText}
                          onChange={(e) => setDeleteConfirmText(e.target.value)}
                          placeholder="Digite EXCLUIR"
                          autoComplete="off"
                          className="rpm-input flex-1 border-rpm-error/30 bg-rpm-inset px-3 font-mono text-xs focus:border-rpm-error"
                        />
                        <Button
                          variant="danger"
                          size="sm"
                          loading={deletingAccount}
                          disabled={deleteConfirmText.trim() !== 'EXCLUIR'}
                          onClick={() => void handleDeleteAccount()}
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          Excluir conta
                        </Button>
                      </div>
                    </div>

                    <div className="flex justify-end">
                      <Button
                        variant="outline"
                        size="sm"
                        loading={signingOut}
                        onClick={() => void handleSignOut()}
                      >
                        <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                        Sair da conta
                      </Button>
                    </div>
                  </div>
                ) : null}
              </>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
