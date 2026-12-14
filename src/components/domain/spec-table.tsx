'use client';

import { AlertTriangle } from 'lucide-react';
import type { DataStatus, EquipmentStatus, Evidence } from '@/shared/provenance';
import { Badge } from '@/components/ui/card';
import { EmptyState, StatusPill } from '@/components/ui/states';
import { cn } from '@/components/ui/cn';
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
        'rpm-surface-solid overflow-hidden rounded-[14px] bg-[#111316]',
        className,
      )}
    >
      <div className="overflow-x-auto" role="region" aria-label={caption} tabIndex={0}>
        <table className="w-full min-w-[520px] border-collapse text-left text-[13px]">
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr className="border-b border-white/[0.1] bg-[#15181D]">
              <th
                scope="col"
                className="sticky left-0 z-10 min-w-[180px] bg-[#15181D] px-4 py-3 text-xs font-medium text-[#A5A9B1]"
              >
                Especificação
              </th>
              {columns.map((column) => (
                <th
                  key={column.id}
                  scope="col"
                  className="px-4 py-3 text-center text-xs font-medium text-[#F2F1F0]"
                >
                  <div className="font-[family-name:var(--font-display)] font-semibold">
                    {column.label}
                  </div>
                  {column.subtitle ? (
                    <div className="mt-0.5 text-[11px] font-normal text-[#969AA3]">
                      {column.subtitle}
                    </div>
                  ) : null}
                </th>
              ))}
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
                    'border-b border-white/[0.07] last:border-b-0 transition-colors duration-[150ms] hover:bg-white/[0.02]',
                    isIncompatible
                      ? 'bg-[#F0B454]/[0.05]'
                      : differs && 'bg-[#8C1025]/[0.06]',
                  )}
                >
                  <th
                    scope="row"
                    className="sticky left-0 z-10 bg-[#111316] px-4 py-3 font-medium text-[#E5E7EB]"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span>{row.label}</span>
                          {isIncompatible ? (
                            <Badge
                              variant="warning"
                              className="px-1.5 py-0 text-[10px]"
                              title={
                                row.incompatibilityNote ??
                                'Unidade, combustível ou metodologia distintos entre versões.'
                              }
                            >
                              <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
                              <span>Metodologia incompatível</span>
                            </Badge>
                          ) : differs ? (
                            <span className="rounded bg-[#8C1025]/30 px-1.5 py-0.5 text-[10px] font-medium text-[#F3BAC4]">
                              Difere
                            </span>
                          ) : null}
                        </div>
                        {isIncompatible && row.incompatibilityNote ? (
                          <div className="mt-0.5 text-[11px] font-normal text-[#F7CA7A]">
                            {row.incompatibilityNote}
                          </div>
                        ) : null}
                        {row.methodologyNote ? (
                          <div className="mt-0.5 text-[11px] font-normal text-[#969AA3]">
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
                      <td key={column.id} className="px-4 py-3 text-center align-middle">
                        {hasValue ? (
                          <div className="inline-flex flex-col items-center gap-0.5">
                            <span className="font-mono text-[13px] text-[#F2F1F0] tabular-nums">
                              {cell?.value}
                              {cell?.unit ? (
                                <span className="ml-1 text-[11px] text-[#A5A9B1]">
                                  {cell.unit}
                                </span>
                              ) : null}
                            </span>
                            {cell?.deltaNote ? (
                              <span className="font-mono tabular-nums text-[11px] text-[var(--rpm-text-muted)]">
                                {cell.deltaNote}
                              </span>
                            ) : null}
                            {cell?.note ? (
                              <span className="text-[10px] text-[#969AA3]">{cell.note}</span>
                            ) : null}
                          </div>
                        ) : cell?.status ? (
                          <StatusPill status={cell.status} />
                        ) : (
                          <span className="font-mono text-[#7F848F]" aria-label="Não carregado">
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
