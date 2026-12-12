'use client';

import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Heart, Search, Settings, UserRound } from 'lucide-react';
import { Badge } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/components/ui/cn';
import { BrandLogo } from './brand-logo';
import { PRIMARY_NAV_ITEMS, isNavItemActive } from './navigation';
import { SearchCommandDialog } from './search-command-dialog';

type AccountModalTab = 'favorites' | 'settings' | 'visitor' | null;

export interface AppShellProps {
  children: ReactNode;
}

export function AppShell({ children }: AppShellProps) {
  const pathname = usePathname() ?? '/';
  const [searchOpen, setSearchOpen] = useState(false);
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

      {/* Global Search Dialog (⌘K / Ctrl+K) */}
      <SearchCommandDialog open={searchOpen} onOpenChange={setSearchOpen} />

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
                  ? 'Preferências pessoais e sincronização de conta serão ativadas na Fase 5.'
                  : 'Consulta pública aberta sem login. Conta opcional para favoritos, simulações salvas e garagem entra na Fase 5.'}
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
