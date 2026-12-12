'use client';

import { ExternalLink, FileCheck2, Info } from 'lucide-react';
import type { DataStatus, Evidence, SourceTier } from '@/shared/provenance';
import { Badge } from '@/components/ui/card';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { StatusPill } from '@/components/ui/states';
import { cn } from '@/components/ui/cn';

const SOURCE_TIER_LABELS: Record<SourceTier, string> = {
  primary: 'Fonte primária',
  intermediary: 'Fonte intermediária homologada',
  derived: 'Indicador derivado',
  user_assumption: 'Premissa informada pelo usuário',
};

function formatDatePtBr(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('pt-BR', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}

export interface ProvenancePopoverProps {
  evidence?: Evidence | null;
  status?: DataStatus;
  triggerLabel?: string;
  fallbackNote?: string;
  className?: string;
}

export function ProvenancePopover({
  evidence,
  status,
  triggerLabel = 'Origem e rastreabilidade',
  fallbackNote = 'Nenhuma fonte ingerida está vinculada a este indicador ainda. A rastreabilidade por registro será anexada na ingestão da Fase 3.',
  className,
}: ProvenancePopoverProps) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={triggerLabel}
          className={cn(
            'inline-flex h-7 items-center gap-1 rounded-[8px] border border-white/[0.1] bg-white/[0.04] px-2 text-[11px] font-medium text-[#A5A9B1] cursor-pointer',
            'transition-colors duration-[170ms] hover:border-[#DC7387]/45 hover:bg-white/[0.08] hover:text-[#F2F1F0]',
            className,
          )}
        >
          <Info className="h-3.5 w-3.5 shrink-0 text-[#DC7387]" aria-hidden="true" />
          <span>Fonte</span>
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[320px] sm:w-[360px] space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2">
            <FileCheck2 className="h-4 w-4 text-[#DC7387] shrink-0" aria-hidden="true" />
            <h3 className="font-[family-name:var(--font-display)] text-sm font-semibold text-[#F2F1F0]">
              Rastreabilidade do dado
            </h3>
          </div>
          {status ? <StatusPill status={status} /> : null}
        </div>

        {evidence ? (
          <dl className="space-y-2 text-xs">
            <div className="flex items-start justify-between gap-3 border-b border-white/[0.08] pb-2">
              <dt className="text-[#A5A9B1]">Fonte</dt>
              <dd className="text-right font-medium text-[#F2F1F0]">{evidence.sourceName}</dd>
            </div>
            <div className="flex items-start justify-between gap-3 border-b border-white/[0.08] pb-2">
              <dt className="text-[#A5A9B1]">Camada</dt>
              <dd className="text-right text-[#F2F1F0]">
                {SOURCE_TIER_LABELS[evidence.sourceTier]}
              </dd>
            </div>
            <div className="flex items-start justify-between gap-3 border-b border-white/[0.08] pb-2">
              <dt className="text-[#A5A9B1]">Licença</dt>
              <dd className="text-right font-mono text-[11px] text-[#F2F1F0]">
                {evidence.licenseId}
              </dd>
            </div>
            {evidence.referencePeriod ? (
              <div className="flex items-start justify-between gap-3 border-b border-white/[0.08] pb-2">
                <dt className="text-[#A5A9B1]">Referência</dt>
                <dd className="text-right font-mono text-[11px] text-[#F2F1F0]">
                  {evidence.referencePeriod}
                </dd>
              </div>
            ) : null}
            {evidence.methodology ? (
              <div className="flex items-start justify-between gap-3 border-b border-white/[0.08] pb-2">
                <dt className="text-[#A5A9B1]">Metodologia</dt>
                <dd className="text-right text-[#F2F1F0]">{evidence.methodology}</dd>
              </div>
            ) : null}
            <div className="flex items-start justify-between gap-3">
              <dt className="text-[#A5A9B1]">Coletado em</dt>
              <dd className="text-right font-mono text-[11px] text-[#A5A9B1]">
                {formatDatePtBr(evidence.retrievedAt)}
              </dd>
            </div>
            {evidence.documentLocator ? (
              <div className="rounded-[9px] bg-[#0D0F13] px-2.5 py-2 font-mono text-[11px] text-[#A5A9B1] break-all">
                {evidence.documentLocator}
              </div>
            ) : null}
            <div className="pt-1">
              <a
                href={evidence.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#DC7387] hover:underline"
              >
                <span>Consultar documento de origem</span>
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
            </div>
          </dl>
        ) : (
          <div className="space-y-2 text-xs text-[#A5A9B1]">
            <Badge variant="outline">Sem evidência vinculada</Badge>
            <p className="leading-relaxed">{fallbackNote}</p>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
