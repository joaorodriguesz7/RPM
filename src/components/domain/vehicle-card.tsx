'use client';

import Image from 'next/image';
import { CameraOff, Heart, Scale } from 'lucide-react';
import { formatBrlDisplay } from '@/shared/money';
import type { DataStatus, Evidence } from '@/shared/provenance';
import { Badge, Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { StatusPill } from '@/components/ui/states';
import { cn } from '@/components/ui/cn';
import { ProvenancePopover } from './provenance-popover';

export interface VehicleCardData {
  id: string;
  manufacturer: string;
  model: string;
  versionLabel: string;
  modelYear: number;
  bodyType: string;
  fipePriceBrl?: string | null;
  fipeReferenceMonth?: string | null;
  imageUrl?: string | null;
  imageAlt?: string;
  imageAttribution?: string;
  specCoverageStatus?: DataStatus;
  evidence?: Evidence | null;
}

export interface VehicleCardProps {
  vehicle: VehicleCardData;
  isFavorite?: boolean;
  onToggleFavorite?: (vehicleId: string) => void;
  onSelectDetail?: (vehicleId: string) => void;
  onAddCompare?: (vehicleId: string) => void;
  className?: string;
}

export function VehicleCard({
  vehicle,
  isFavorite = false,
  onToggleFavorite,
  onSelectDetail,
  onAddCompare,
  className,
}: VehicleCardProps) {
  const formattedPrice = vehicle.fipePriceBrl ? formatBrlDisplay(vehicle.fipePriceBrl) : null;

  return (
    <Card interactive className={cn('flex flex-col gap-3.5 p-4', className)}>
      {/* Media frame: authorized photo or honest pending frame — NEVER a fake schematic SVG */}
      <div className="relative flex aspect-[16/9] w-full items-center justify-center overflow-hidden rounded-[12px] border border-white/[0.08] bg-[#16191F]">
        {vehicle.imageUrl ? (
          <Image
            src={vehicle.imageUrl}
            alt={vehicle.imageAlt ?? `${vehicle.manufacturer} ${vehicle.model} ${vehicle.versionLabel}`}
            fill
            sizes="(max-width: 768px) 100vw, (max-width: 1200px) 50vw, 33vw"
            className="object-cover"
          />
        ) : (
          <div className="flex flex-col items-center justify-center gap-1.5 px-4 text-center">
            <CameraOff className="h-5 w-5 text-[#7F848F]" aria-hidden="true" />
            <span className="text-[11px] font-medium text-[#A5A9B1]">
              Foto licenciada indisponível
            </span>
          </div>
        )}

        <div className="absolute left-2.5 top-2.5 flex items-center gap-1.5">
          <Badge variant="neutral" className="bg-[#090A0C]/80 backdrop-blur-sm">
            {vehicle.bodyType}
          </Badge>
          <Badge variant="outline" className="bg-[#090A0C]/80 font-mono text-[10px]">
            {vehicle.modelYear}
          </Badge>
        </div>

        {onToggleFavorite ? (
          <button
            type="button"
            onClick={() => onToggleFavorite(vehicle.id)}
            aria-label={
              isFavorite
                ? `Remover ${vehicle.manufacturer} ${vehicle.model} dos favoritos`
                : `Adicionar ${vehicle.manufacturer} ${vehicle.model} aos favoritos`
            }
            aria-pressed={isFavorite}
            className={cn(
              'absolute right-2.5 top-2.5 inline-flex h-8 w-8 items-center justify-center rounded-full border cursor-pointer',
              'transition-[background-color,border-color,transform] duration-[170ms] active:scale-[0.94]',
              isFavorite
                ? 'border-[#DC7387]/55 bg-[#8C1025]/85 text-[#F2F1F0]'
                : 'border-white/[0.12] bg-[#090A0C]/75 text-[#A5A9B1] hover:text-[#F2F1F0]',
            )}
          >
            <Heart
              className={cn('h-4 w-4', isFavorite && 'fill-current')}
              aria-hidden="true"
            />
          </button>
        ) : null}
      </div>

      {/* Identity */}
      <div className="space-y-1">
        <div className="text-[11px] font-medium uppercase tracking-[0.08em] text-[#A5A9B1]">
          {vehicle.manufacturer}
        </div>
        <h3 className="font-[family-name:var(--font-display)] text-base font-semibold tracking-[-0.02em] text-[#F2F1F0]">
          {vehicle.model}
        </h3>
        <p className="truncate text-xs text-[#A5A9B1]">{vehicle.versionLabel}</p>
      </div>

      {/* FIPE Reference */}
      <div className="flex items-end justify-between gap-2 rounded-[11px] border border-white/[0.07] bg-[#0E1014] px-3 py-2.5">
        <div>
          <div className="text-[11px] text-[#969AA3]">
            Referência FIPE{vehicle.fipeReferenceMonth ? ` · ${vehicle.fipeReferenceMonth}` : ''}
          </div>
          <div className="mt-0.5 font-mono text-[15px] font-semibold text-[#F2F1F0] tabular-nums">
            {formattedPrice ?? '—'}
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          {vehicle.specCoverageStatus ? <StatusPill status={vehicle.specCoverageStatus} /> : null}
          <ProvenancePopover
            evidence={vehicle.evidence}
            status={vehicle.specCoverageStatus}
            triggerLabel={`Origem dos dados de ${vehicle.manufacturer} ${vehicle.model}`}
          />
        </div>
      </div>

      {vehicle.imageAttribution ? (
        <p className="text-[10px] text-[#969AA3] truncate">{vehicle.imageAttribution}</p>
      ) : null}

      {/* Actions */}
      <div className="mt-auto flex items-center gap-2 pt-1">
        <Button
          variant="secondary"
          size="sm"
          className="flex-1"
          disabled={!onSelectDetail}
          onClick={() => onSelectDetail?.(vehicle.id)}
        >
          Ver ficha técnica
        </Button>
        {onAddCompare ? (
          <Button
            variant="ghost"
            size="icon"
            aria-label={`Comparar ${vehicle.manufacturer} ${vehicle.model}`}
            onClick={() => onAddCompare(vehicle.id)}
          >
            <Scale className="h-4 w-4" aria-hidden="true" />
          </Button>
        ) : null}
      </div>
    </Card>
  );
}
