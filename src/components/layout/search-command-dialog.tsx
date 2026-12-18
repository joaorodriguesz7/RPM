'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Search } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Badge } from '@/components/ui/card';
import { PRIMARY_NAV_ITEMS } from './navigation';

export interface SearchCommandDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function SearchCommandDialog({ open, onOpenChange }: SearchCommandDialogProps) {
  const [query, setQuery] = useState('');

  const filteredAreas = useMemo(() => {
    const normalized = query
      .trim()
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
  }, [query]);

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        onOpenChange(nextOpen);
        if (!nextOpen) setQuery('');
      }}
    >
      <DialogContent className="max-w-xl p-0 overflow-hidden" aria-describedby="rpm-search-desc">
        <div className="border-b border-white/[0.08] p-4 sm:p-5">
          <DialogHeader>
            <DialogTitle>Pesquisa rápida</DialogTitle>
            <DialogDescription id="rpm-search-desc">
              Navegue rapidamente pelas seis áreas principais do RPM ou filtre atalhos da
              plataforma.
            </DialogDescription>
          </DialogHeader>
          <div className="relative mt-4">
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-rpm-ruby-text"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Ir para uma área ou filtrar comandos..."
              aria-label="Pesquisar áreas do RPM"
              autoFocus
              className="rpm-input h-11 pl-10 pr-4 text-sm"
            />
          </div>
        </div>

        <div className="max-h-80 overflow-y-auto p-3 sm:p-4 space-y-3">
          <div className="flex items-center justify-between px-2">
            <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-rpm-secondary">
              Áreas da plataforma
            </span>
            <Badge variant="outline">Navegação rápida</Badge>
          </div>

          {filteredAreas.length > 0 ? (
            <ul className="space-y-1" role="list">
              {filteredAreas.map((item) => {
                const Icon = item.icon;
                return (
                  <li key={item.id}>
                    <Link
                      href={item.href}
                      onClick={() => onOpenChange(false)}
                      className="group flex min-h-[48px] items-center gap-3 rounded-[11px] border border-transparent px-3 py-2.5 transition-colors duration-[170ms] hover:border-white/[0.1] hover:bg-white/[0.05]"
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
                        className="h-4 w-4 shrink-0 text-rpm-secondary transition-transform duration-[170ms] group-hover:translate-x-0.5 group-hover:text-rpm-text"
                        aria-hidden="true"
                      />
                    </Link>
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="rounded-[12px] border border-dashed border-white/[0.12] px-4 py-6 text-center text-xs text-rpm-secondary">
              Nenhuma área corresponde a &ldquo;{query}&rdquo;.
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
