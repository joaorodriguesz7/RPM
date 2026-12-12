import {
  Calculator,
  CarFront,
  Home,
  Scale,
  Search,
  TrendingUp,
  type LucideIcon,
} from 'lucide-react';

export interface PrimaryNavItem {
  id: 'home' | 'explorar' | 'comparar' | 'mercado' | 'simuladores' | 'garagem';
  href: '/' | '/explorar' | '/comparar' | '/mercado' | '/simuladores' | '/garagem';
  label: string;
  mobilePrefixSrOnly?: string;
  mobileVisibleLabel: string;
  description: string;
  icon: LucideIcon;
}

/**
 * Exact 6 primary navigation areas defined by the approved RPM product & design blueprint.
 * Never add a 7th primary tab without explicit product approval.
 */
export const PRIMARY_NAV_ITEMS: readonly PrimaryNavItem[] = [
  {
    id: 'home',
    href: '/',
    label: 'Início',
    mobileVisibleLabel: 'Início',
    description: 'Visão geral, garagem e atalhos para o comparador e mercado.',
    icon: Home,
  },
  {
    id: 'explorar',
    href: '/explorar',
    label: 'Explorar',
    mobileVisibleLabel: 'Explorar',
    description: 'Catálogo público brasileiro por fabricante, modelo, versão e ano.',
    icon: Search,
  },
  {
    id: 'comparar',
    href: '/comparar',
    label: 'Comparar',
    mobileVisibleLabel: 'Comparar',
    description: 'Comparação técnica e de custos entre 2 e 4 versões equivalentes.',
    icon: Scale,
  },
  {
    id: 'mercado',
    href: '/mercado',
    label: 'Mercado',
    mobileVisibleLabel: 'Mercado',
    description: 'Referência FIPE, histórico mensal, variações e séries comparáveis.',
    icon: TrendingUp,
  },
  {
    id: 'simuladores',
    href: '/simuladores',
    label: 'Simuladores',
    mobileVisibleLabel: 'Simuladores',
    description: 'Financiamento, amortização, consórcio, combustível e propriedade.',
    icon: Calculator,
  },
  {
    id: 'garagem',
    href: '/garagem',
    label: 'Minha garagem',
    mobilePrefixSrOnly: 'Minha ',
    mobileVisibleLabel: 'garagem',
    description: 'Espaço pessoal do seu veículo, histórico e palco Ruby Studio.',
    icon: CarFront,
  },
] as const;

export function isNavItemActive(pathname: string, href: PrimaryNavItem['href']): boolean {
  if (href === '/') {
    return pathname === '/';
  }
  return pathname === href || pathname.startsWith(`${href}/`);
}
