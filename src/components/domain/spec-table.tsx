'use client';

import { AlertTriangle } from 'lucide-react';
import type { DataStatus, EquipmentStatus, Evidence } from '@/shared/provenance';
import { Badge } from '@/components/ui/card';
import { EmptyState, StatusPill } from '@/components/ui/states';
import { cn } from '@/components/ui/cn';
import { getCompareSlotAccent } from './compare-header';
import { ProvenancePopover } from './provenance-popover';

export interface SpecCell {
  value?: string | null;
  unit?: string;
  status?: DataStatus | EquipmentStatus;
  note?: string;
  deltaNote?: string | null;
}

export interface SpecRow {
  id: string;
  label: string;
  methodologyNote?: string;
  comparabilityStatus?: 'comparable' | 'incompatible_methodology';
  incompatibilityNote?: string | null;
  cells: SpecCell[];
  hasDifference?: boolean;
  evidence?: Evidence | null;
}

export interface SpecColumn {
  id: string;
  label: string;
  subtitle?: string;
  slotIndex?: number;
}

export interface SpecTableProps {
  columns: readonly SpecColumn[];
  rows: readonly SpecRow[];
  onlyDifferences?: boolean;
  caption?: string;
  emptyTitle?: string;
  emptyDescription?: string;
  className?: string;
}

function rowHasDifference(row: SpecRow): boolean {
  if (typeof row.hasDifference === 'boolean') return row.hasDifference;
  if (row.cells.length < 2) return false;
  const signatures = new Set(
    row.cells.map((cell) => `${cell.value ?? ''}|${cell.unit ?? ''}|${cell.status ?? ''}`),
  );
  return signatures.size > 1;
}

export function SpecTable({
  columns,
  rows,
  onlyDifferences = false,
  caption = 'Tabela comparativa de especificações técnicas',
  emptyTitle = 'Nenhuma diferença encontrada neste grupo',
  emptyDescription = 'Todos os campos visíveis possuem o mesmo estado ou ainda aguardam carregamento de versões canônicas.',
  className,
}: SpecTableProps) {
  const visibleRows = onlyDifferences ? rows.filter(rowHasDifference) : rows;

  if (visibleRows.length === 0) {
    return (
      <EmptyState
        compact
        title={emptyTitle}
        description={emptyDescription}
        className={className}
      />
    );
  }

  return (
    <div
      className={cn(
        'overflow-hidden rounded-[14px] border border-white/[0.07] bg-rpm-surface',
        className,
      )}
    >
      <div
        className="max-h-[70vh] overflow-auto"
        role="region"
        aria-label={caption}
        tabIndex={0}
      >
        <table className="w-full min-w-[540px] border-collapse text-left text-[13px]">
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr className="border-b border-white/[0.08] bg-rpm-inset">
              <th
                scope="col"
                className="sticky left-0 top-0 z-30 min-w-[188px] sm:min-w-[224px] border-b border-white/[0.08] bg-rpm-inset px-4 py-3.5 font-mono text-[11px] font-medium uppercase tracking-[0.12em] text-rpm-secondary shadow-[1px_0_0_rgba(255,255,255,0.06)]"
              >
                Especificação
              </th>
              {columns.map((column, colIndex) => {
                const accent = getCompareSlotAccent(column.slotIndex ?? colIndex);
                return (
                  <th
                    key={column.id}
                    scope="col"
                    className="sticky top-0 z-20 min-w-[156px] border-b border-white/[0.08] bg-rpm-inset px-4 py-3.5 text-center text-xs font-medium text-rpm-text"
                  >
                    <span
                      aria-hidden="true"
                      className={cn(
                        'pointer-events-none absolute inset-x-5 top-0 h-[2px] rounded-b-full opacity-85',
                        accent.barClass,
                      )}
                    />
                    <div className="inline-flex items-center justify-center gap-1.5 font-[family-name:var(--font-display)] font-medium tracking-[-0.015em]">
                      <span
                        aria-hidden="true"
                        className={cn('h-1.5 w-1.5 rounded-full shrink-0', accent.dotClass)}
                      />
                      <span>{column.label}</span>
                    </div>
                    {column.subtitle ? (
                      <div className="mt-0.5 truncate max-w-[210px] mx-auto text-[11px] font-normal text-rpm-muted">
                        {column.subtitle}
                      </div>
                    ) : null}
                  </th>
                );
              })}
            </tr>
          </thead>

          <tbody>
            {visibleRows.map((row) => {
              const differs = rowHasDifference(row);
              const isIncompatible = row.comparabilityStatus === 'incompatible_methodology';
              return (
                <tr
                  key={row.id}
                  className={cn(
                    'border-b border-white/[0.06] last:border-b-0 transition-colors duration-[150ms] hover:bg-white/[0.02]',
                    isIncompatible
                      ? 'bg-rpm-warning/[0.035]'
                      : differs && 'bg-rpm-ruby/[0.035]',
                  )}
                >
                  <th
                    scope="row"
                    className={cn(
                      'sticky left-0 z-10 bg-rpm-surface px-4 py-3.5 font-medium text-rpm-label shadow-[1px_0_0_rgba(255,255,255,0.06)]',
                      isIncompatible
                        ? 'shadow-[inset_2px_0_0_var(--rpm-status-warning),1px_0_0_rgba(255,255,255,0.06)]'
                        : differs &&
                          'shadow-[inset_2px_0_0_var(--rpm-ruby-light),1px_0_0_rgba(255,255,255,0.06)]',
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-rpm-text">{row.label}</span>
                          {isIncompatible ? (
                            <Badge
                              variant="warning"
                              className="px-2 py-0 text-[11px]"
                              title={
                                row.incompatibilityNote ??
                                'Unidade, combustível ou metodologia distintos entre versões.'
                              }
                            >
                              <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
                              <span>Metodologia incompatível</span>
                            </Badge>
                          ) : differs ? (
                            <span className="inline-flex items-center rounded-full border border-rpm-ruby-light/28 bg-rpm-ruby/18 px-2 py-0 text-[11px] font-medium text-rpm-ruby-soft">
                              Difere
                            </span>
                          ) : null}
                        </div>
                        {isIncompatible && row.incompatibilityNote ? (
                          <div className="mt-1 text-[11px] font-normal text-rpm-warning-text leading-snug">
                            {row.incompatibilityNote}
                          </div>
                        ) : null}
                        {row.methodologyNote ? (
                          <div className="mt-0.5 text-[11px] font-normal text-rpm-muted leading-snug">
                            {row.methodologyNote}
                          </div>
                        ) : null}
                      </div>
                      {row.evidence ? (
                        <ProvenancePopover
                          evidence={row.evidence}
                          triggerLabel={`Fonte de ${row.label}`}
                        />
                      ) : null}
                    </div>
                  </th>

                  {columns.map((column, colIndex) => {
                    const cell = row.cells[colIndex];
                    const hasValue = Boolean(cell?.value && cell.value.trim().length > 0);
                    return (
                      <td key={column.id} className="px-4 py-3.5 text-center align-middle">
                        {hasValue ? (
                          <div className="inline-flex flex-col items-center gap-0.5">
                            <span className="inline-flex items-baseline justify-center gap-1 font-mono text-[13px] font-medium text-rpm-text tabular-nums">
                              <span>{cell?.value}</span>
                              {cell?.unit ? (
                                <span className="font-mono text-[11px] font-normal text-rpm-secondary">
                                  {cell.unit}
                                </span>
                              ) : null}
                            </span>
                            {cell?.deltaNote ? (
                              <span className="font-mono tabular-nums text-[11px] text-rpm-muted">
                                {cell.deltaNote}
                              </span>
                            ) : null}
                            {cell?.note ? (
                              <span className="text-[11px] text-rpm-muted">{cell.note}</span>
                            ) : null}
                          </div>
                        ) : cell?.status ? (
                          <StatusPill status={cell.status} />
                        ) : (
                          <span className="font-mono text-rpm-muted" aria-label="Não carregado">
                            —
                          </span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
