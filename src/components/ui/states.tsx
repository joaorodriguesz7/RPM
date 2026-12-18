'use client';

import type { ReactNode } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  CircleDashed,
  CircleDot,
  Clock3,
  HelpCircle,
  Inbox,
  MinusCircle,
  RefreshCw,
  Slash,
} from 'lucide-react';
import type { DataStatus, EquipmentStatus } from '@/shared/provenance';
import { Button } from './button';
import { Badge } from './card';
import { cn } from './cn';

export interface EmptyStateProps {
  title: string;
  description: string;
  eyebrow?: string;
  icon?: ReactNode;
  action?: ReactNode;
  compact?: boolean;
  className?: string;
}

export function EmptyState({
  title,
  description,
  eyebrow,
  icon,
  action,
  compact = false,
  className,
}: EmptyStateProps) {
  return (
    <div
      role="status"
      className={cn(
        'flex flex-col items-center justify-center rounded-[14px] border border-dashed border-white/[0.14] bg-rpm-inset/80 text-center',
        compact ? 'px-4 py-6 gap-2' : 'px-6 py-10 gap-3',
        className,
      )}
    >
      <div className="flex h-10 w-10 items-center justify-center rounded-full border border-white/[0.1] bg-rpm-raised text-rpm-secondary">
        {icon ?? <Inbox className="h-4 w-4" aria-hidden="true" />}
      </div>
      {eyebrow ? (
        <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-rpm-ruby-text">
          {eyebrow}
        </span>
      ) : null}
      <div className="max-w-md space-y-1">
        <h3 className="font-[family-name:var(--font-display)] text-[15px] font-semibold text-rpm-text">
          {title}
        </h3>
        <p className="text-xs text-rpm-secondary leading-relaxed">{description}</p>
      </div>
      {action ? (
        <div className="mt-1 flex flex-wrap items-center justify-center gap-2">{action}</div>
      ) : null}
    </div>
  );
}

export interface ErrorStateProps {
  title?: string;
  message: string;
  requestId?: string;
  onRetry?: () => void;
  retryLabel?: string;
  className?: string;
}

export function ErrorState({
  title = 'Não foi possível concluir a operação',
  message,
  requestId,
  onRetry,
  retryLabel = 'Tentar novamente',
  className,
}: ErrorStateProps) {
  return (
    <div
      role="alert"
      className={cn(
        'rounded-[14px] border border-rpm-error/35 bg-rpm-danger-well p-4 sm:p-5 text-left',
        className,
      )}
    >
      <div className="flex items-start gap-3">
        <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-rpm-error" aria-hidden="true" />
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-[family-name:var(--font-display)] text-sm font-semibold text-rpm-text">
              {title}
            </h3>
            <Badge variant="error">Erro</Badge>
          </div>
          <p className="text-xs text-rpm-error-text/90 leading-relaxed">{message}</p>
          {requestId ? (
            <p className="font-mono text-[11px] text-rpm-secondary">
              Referência da requisição: <span className="text-rpm-text">{requestId}</span>
            </p>
          ) : null}
          {onRetry ? (
            <div className="pt-2">
              <Button variant="secondary" size="sm" onClick={onRetry}>
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                {retryLabel}
              </Button>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export interface StaleStateProps {
  title?: string;
  description: string;
  lastUpdatedLabel?: string;
  action?: ReactNode;
  className?: string;
}

export function StaleState({
  title = 'Dados sujeitos a atualização',
  description,
  lastUpdatedLabel,
  action,
  className,
}: StaleStateProps) {
  return (
    <div
      role="status"
      className={cn(
        'rounded-[14px] border border-rpm-warning/30 bg-rpm-warning-surface p-4 text-left',
        className,
      )}
    >
      <div className="flex items-start gap-3">
        <Clock3 className="mt-0.5 h-4 w-4 shrink-0 text-rpm-warning" aria-hidden="true" />
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-[13px] font-semibold text-rpm-text">{title}</h3>
            <Badge variant="warning">Referência defasada</Badge>
            {lastUpdatedLabel ? (
              <span className="font-mono text-[11px] text-rpm-warning-text">
                {lastUpdatedLabel}
              </span>
            ) : null}
          </div>
          <p className="text-xs text-rpm-warning-text/85 leading-relaxed">{description}</p>
          {action ? <div className="pt-2">{action}</div> : null}
        </div>
      </div>
    </div>
  );
}

type UnifiedStatus = DataStatus | EquipmentStatus;

const STATUS_META: Record<
  UnifiedStatus,
  {
    label: string;
    variant: 'verified' | 'warning' | 'error' | 'neutral' | 'outline';
    icon: typeof CheckCircle2;
  }
> = {
  verified: { label: 'Verificado', variant: 'verified', icon: CheckCircle2 },
  standard: { label: 'De série', variant: 'verified', icon: CheckCircle2 },
  optional: { label: 'Opcional', variant: 'warning', icon: CircleDot },
  absent: { label: 'Ausente', variant: 'neutral', icon: MinusCircle },
  unknown: { label: 'Desconhecido', variant: 'outline', icon: HelpCircle },
  not_applicable: { label: 'Não aplicável', variant: 'outline', icon: Slash },
  conflict: { label: 'Conflitante', variant: 'error', icon: AlertTriangle },
  stale: { label: 'Desatualizado', variant: 'warning', icon: CircleDashed },
};

export function StatusPill({
  status,
  className,
}: {
  status: UnifiedStatus;
  className?: string;
}) {
  const meta = STATUS_META[status];
  const Icon = meta.icon;
  return (
    <Badge variant={meta.variant} className={className}>
      <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
      <span>{meta.label}</span>
    </Badge>
  );
}
