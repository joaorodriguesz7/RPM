import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react';
import type { DataStatus, Evidence } from '@/shared/provenance';
import { Card } from '@/components/ui/card';
import { cn } from '@/components/ui/cn';
import { ProvenancePopover } from './provenance-popover';

export type MetricDeltaDirection = 'up' | 'down' | 'flat';

export interface MetricCardProps {
  label: string;
  value?: string | null;
  unit?: string;
  subtitle?: string;
  deltaLabel?: string;
  deltaDirection?: MetricDeltaDirection;
  status?: DataStatus;
  evidence?: Evidence | null;
  provenanceNote?: string;
  showProvenance?: boolean;
  emphasis?: 'default' | 'large';
  className?: string;
}

export function MetricCard({
  label,
  value,
  unit,
  subtitle,
  deltaLabel,
  deltaDirection = 'flat',
  status,
  evidence,
  provenanceNote,
  showProvenance = false,
  emphasis = 'default',
  className,
}: MetricCardProps) {
  const displayValue = value && value.trim().length > 0 ? value : '—';
  const DeltaIcon =
    deltaDirection === 'up'
      ? ArrowUpRight
      : deltaDirection === 'down'
        ? ArrowDownRight
        : Minus;

  const deltaColor =
    deltaDirection === 'up'
      ? 'text-[#4ADE80]'
      : deltaDirection === 'down'
        ? 'text-[#F27482]'
        : 'text-[#A5A9B1]';

  return (
    <Card className={cn('flex flex-col justify-between gap-2.5 bg-[#111316]', className)}>
      <div className="flex items-start justify-between gap-2">
        <span className="text-xs font-medium text-[#A5A9B1]">{label}</span>
        {showProvenance || evidence ? (
          <ProvenancePopover
            evidence={evidence}
            status={status}
            fallbackNote={provenanceNote}
            triggerLabel={`Origem do indicador ${label}`}
          />
        ) : null}
      </div>

      <div className="flex flex-wrap items-baseline gap-1.5">
        <span
          className={cn(
            'font-mono font-semibold tracking-[-0.03em] text-[#F2F1F0] tabular-nums',
            emphasis === 'large' ? 'text-2xl sm:text-[32px]' : 'text-xl sm:text-[24px]',
            displayValue === '—' && 'text-[#969AA3]',
          )}
        >
          {displayValue}
        </span>
        {unit && displayValue !== '—' ? (
          <span className="text-xs font-medium text-[#A5A9B1]">{unit}</span>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 min-h-[18px]">
        {subtitle ? <span className="text-[11px] text-[#969AA3] leading-snug">{subtitle}</span> : null}
        {deltaLabel ? (
          <span className={cn('inline-flex items-center gap-1 font-mono text-[11px] font-medium', deltaColor)}>
            <DeltaIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{deltaLabel}</span>
          </span>
        ) : null}
      </div>
    </Card>
  );
}
