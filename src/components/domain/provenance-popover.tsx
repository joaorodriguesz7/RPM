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
  triggerLabel = 'Fonte — Origem e rastreabilidade',
  fallbackNote = 'Nenhuma evidência documental está vinculada a este indicador no momento.',
  className,
}: ProvenancePopoverProps) {
  const accessibleTriggerLabel = /\bfonte\b/i.test(triggerLabel)
    ? triggerLabel
    : `Fonte — ${triggerLabel}`;

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={accessibleTriggerLabel}
          className={cn(
            'inline-flex min-h-[34px] items-center gap-1.5 rounded-[9px] border border-white/[0.1] bg-white/[0.04] px-2.5 text-xs font-medium text-rpm-secondary cursor-pointer select-none',
            'transition-[background-color,border-color,color,transform] duration-[170ms] ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.975]',
            'hover:border-rpm-ruby-text/45 hover:bg-white/[0.08] hover:text-rpm-text',
            className,
          )}
        >
          <Info className="h-3.5 w-3.5 shrink-0 text-rpm-ruby-text" aria-hidden="true" />
          <span>Fonte</span>
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[320px] sm:w-[360px] space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2">
            <FileCheck2 className="h-4 w-4 text-rpm-ruby-text shrink-0" aria-hidden="true" />
            <h3 className="font-[family-name:var(--font-display)] text-sm font-semibold text-rpm-text">
              Rastreabilidade do dado
            </h3>
          </div>
          {status ? <StatusPill status={status} /> : null}
        </div>

        {evidence ? (
          <dl className="space-y-2 text-xs">
            <div className="flex items-start justify-between gap-3 border-b border-white/[0.08] pb-2">
              <dt className="text-rpm-secondary">Fonte</dt>
              <dd className="text-right font-medium text-rpm-text">{evidence.sourceName}</dd>
            </div>
            <div className="flex items-start justify-between gap-3 border-b border-white/[0.08] pb-2">
              <dt className="text-rpm-secondary">Camada</dt>
              <dd className="text-right text-rpm-text">
                {SOURCE_TIER_LABELS[evidence.sourceTier]}
              </dd>
            </div>
            <div className="flex items-start justify-between gap-3 border-b border-white/[0.08] pb-2">
              <dt className="text-rpm-secondary">Licença</dt>
              <dd className="text-right font-mono text-[11px] text-rpm-text">
                {evidence.licenseId}
              </dd>
            </div>
            {evidence.referencePeriod ? (
              <div className="flex items-start justify-between gap-3 border-b border-white/[0.08] pb-2">
                <dt className="text-rpm-secondary">Referência</dt>
                <dd className="text-right font-mono text-[11px] text-rpm-text">
                  {evidence.referencePeriod}
                </dd>
              </div>
            ) : null}
            {evidence.methodology ? (
              <div className="flex items-start justify-between gap-3 border-b border-white/[0.08] pb-2">
                <dt className="text-rpm-secondary">Metodologia</dt>
                <dd className="text-right text-rpm-text">{evidence.methodology}</dd>
              </div>
            ) : null}
            <div className="flex items-start justify-between gap-3">
              <dt className="text-rpm-secondary">Coletado em</dt>
              <dd className="text-right font-mono text-[11px] text-rpm-secondary">
                {formatDatePtBr(evidence.retrievedAt)}
              </dd>
            </div>
            {evidence.documentLocator ? (
              <div className="rounded-[9px] border border-white/[0.06] bg-rpm-inset px-2.5 py-2 font-mono text-[11px] text-rpm-secondary break-all">
                {evidence.documentLocator}
              </div>
            ) : null}
            <div className="pt-1">
              <a
                href={evidence.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[34px] items-center gap-1.5 text-xs font-medium text-rpm-ruby-text hover:underline"
              >
                <span>Consultar documento de origem</span>
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
            </div>
          </dl>
        ) : (
          <div className="space-y-2 text-xs text-rpm-secondary">
            <Badge variant="outline">Sem evidência vinculada</Badge>
            <p className="leading-relaxed">{fallbackNote}</p>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
