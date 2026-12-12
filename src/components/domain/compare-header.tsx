'use client';

import { Plus, Scale, X } from 'lucide-react';
import { formatBrlDisplay } from '@/shared/money';
import { Badge } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { cn } from '@/components/ui/cn';

export interface CompareSlot {
  slotIndex: number;
  vehicleId?: string;
  manufacturer?: string;
  model?: string;
  versionLabel?: string;
  modelYear?: number;
  fipePriceBrl?: string | null;
}

export interface CompareHeaderProps {
  slots: readonly CompareSlot[];
  maxSlots?: number;
  catalogReady?: boolean;
  onSelectSlot?: (slotIndex: number) => void;
  onRemoveSlot?: (slotIndex: number) => void;
  onAddSlot?: () => void;
  className?: string;
}

export function CompareHeader({
  slots,
  maxSlots = 4,
  catalogReady = false,
  onSelectSlot,
  onRemoveSlot,
  onAddSlot,
  className,
}: CompareHeaderProps) {
  const canAddMore = slots.length < maxSlots;

  return (
    <div className={cn('space-y-3', className)}>
      <div className="overflow-x-auto pb-1">
        <div
          className="grid min-w-[520px] gap-3"
          style={{
            gridTemplateColumns: `repeat(${slots.length}, minmax(220px, 1fr))${canAddMore ? ' minmax(180px, 0.7fr)' : ''}`,
          }}
        >
          {slots.map((slot) => {
            const populated = Boolean(slot.vehicleId && slot.model);
            return (
              <div
                key={slot.slotIndex}
                className="relative flex flex-col justify-between gap-3 rounded-[14px] border border-white/[0.09] bg-[#16191F] p-4"
              >
                <div className="flex items-start justify-between gap-2">
                  <Badge variant={populated ? 'ruby' : 'outline'} className="font-mono text-[10px]">
                    Veículo {slot.slotIndex + 1}
                  </Badge>
                  {populated && onRemoveSlot && slots.length > 2 ? (
                    <button
                      type="button"
                      onClick={() => onRemoveSlot(slot.slotIndex)}
                      aria-label={`Remover veículo ${slot.slotIndex + 1} da comparação`}
                      className="inline-flex h-6 w-6 items-center justify-center rounded-[6px] text-[#A5A9B1] hover:bg-white/[0.08] hover:text-[#F2F1F0] cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  ) : null}
                </div>

                {populated ? (
                  <div className="space-y-1">
                    <div className="text-[11px] uppercase tracking-[0.08em] text-[#A5A9B1]">
                      {slot.manufacturer} · {slot.modelYear}
                    </div>
                    <h2 className="font-[family-name:var(--font-display)] text-base font-semibold text-[#F2F1F0]">
                      {slot.model}
                    </h2>
                    <p className="truncate text-xs text-[#A5A9B1]">{slot.versionLabel}</p>
                    <p className="pt-1 font-mono text-sm font-semibold text-[#F2F1F0] tabular-nums">
                      {slot.fipePriceBrl ? formatBrlDisplay(slot.fipePriceBrl) : 'FIPE indisponível'}
                    </p>
                  </div>
                ) : (
                  <div className="space-y-1.5 py-2">
                    <div className="flex items-center gap-2 text-[#A5A9B1]">
                      <Scale className="h-4 w-4 text-[#DC7387]" aria-hidden="true" />
                      <span className="text-xs font-medium text-[#F2F1F0]">
                        Versão não selecionada
                      </span>
                    </div>
                    <p className="text-[11px] text-[#969AA3] leading-relaxed">
                      {catalogReady
                        ? 'Escolha fabricante, modelo, ano e versão canônica.'
                        : 'A seleção por versão canônica e FIPE entra na Fase 3.'}
                    </p>
                  </div>
                )}

                <Button
                  variant={populated ? 'ghost' : 'secondary'}
                  size="sm"
                  disabled={!catalogReady || !onSelectSlot}
                  onClick={() => onSelectSlot?.(slot.slotIndex)}
                  className="w-full"
                >
                  {populated
                    ? 'Alterar versão'
                    : catalogReady
                      ? 'Selecionar veículo'
                      : 'Catálogo na Fase 3'}
                </Button>
              </div>
            );
          })}

          {canAddMore ? (
            <button
              type="button"
              disabled={!catalogReady || !onAddSlot}
              onClick={() => onAddSlot?.()}
              className="flex flex-col items-center justify-center gap-2 rounded-[14px] border border-dashed border-white/[0.14] bg-[#111316]/70 p-4 text-center text-xs text-[#A5A9B1] transition-colors duration-[170ms] hover:border-white/[0.25] hover:text-[#F2F1F0] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              <span className="flex h-9 w-9 items-center justify-center rounded-full border border-white/[0.1] bg-[#171A20]">
                <Plus className="h-4 w-4 text-[#DC7387]" aria-hidden="true" />
              </span>
              <span className="font-medium text-[#F2F1F0]">Adicionar veículo</span>
              <span className="text-[11px] text-[#969AA3]">Até {maxSlots} versões</span>
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
