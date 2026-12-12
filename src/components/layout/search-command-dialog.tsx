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
              Navegue pelas áreas do RPM. A busca por fabricante, modelo, versão e código FIPE será
              habilitada após a ingestão do catálogo na Fase 3.
            </DialogDescription>
          </DialogHeader>
          <div className="relative mt-4">
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#A5A9B1]"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Ir para uma área ou filtrar comandos..."
              aria-label="Pesquisar áreas do RPM"
              autoFocus
              className="h-11 w-full rounded-[11px] border border-white/[0.12] bg-[#14171C] pl-10 pr-4 text-sm text-[#F2F1F0] placeholder:text-[#969AA3] focus:border-[#DC7387]/65 focus:outline-none"
            />
          </div>
        </div>

        <div className="max-h-80 overflow-y-auto p-3 sm:p-4 space-y-3">
          <div className="flex items-center justify-between px-2">
            <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#A5A9B1]">
              Áreas da plataforma
            </span>
            <Badge variant="outline">Catálogo FIPE · Fase 3</Badge>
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
                      className="group flex items-center gap-3 rounded-[11px] border border-transparent px-3 py-2.5 transition-colors duration-[170ms] hover:border-white/[0.1] hover:bg-white/[0.05]"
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
                        className="h-4 w-4 shrink-0 text-[#A5A9B1] transition-transform duration-[170ms] group-hover:translate-x-0.5 group-hover:text-[#F2F1F0]"
                        aria-hidden="true"
                      />
                    </Link>
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="rounded-[12px] border border-dashed border-white/[0.12] px-4 py-6 text-center text-xs text-[#A5A9B1]">
              Nenhuma área corresponde a &ldquo;{query}&rdquo;. A pesquisa por veículos e códigos
              FIPE entra na Fase 3.
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
