'use client';

import { useState } from 'react';
import Link from 'next/link';
import {
  CameraOff,
  CheckCircle2,
  Fuel,
  Gauge,
  Heart,
  LineChart,
  Scale,
  Tag,
} from 'lucide-react';
import type { CatalogVehicleSummary, CoverageTier } from '@/shared/api-contracts';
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
  modelYear: number | null;
  isZeroKm?: boolean;
  bodyType?: string | null;
  fuelType?: string;
  fipeCode?: string | null;
  fipePriceBrl?: string | null;
  fipeReferenceMonth?: string | null;
  fipeStatus?: DataStatus;
  pbevUrbanKmL?: string | null;
  pbevHighwayKmL?: string | null;
  pbevEnergyMjKm?: string | null;
  pbevFuelLabel?: string | null;
  coverageTier?: CoverageTier;
  verifiedSpecsCount?: number;
  imageUrl?: string | null;
  imageAlt?: string;
  imageAttribution?: string | null;
  specCoverageStatus?: DataStatus;
  evidence?: Evidence | null;
}

export function mapCatalogSummaryToCardData(item: CatalogVehicleSummary): VehicleCardData {
  return {
    id: item.id,
    manufacturer: item.manufacturer,
    model: item.model,
    versionLabel: item.versionName,
    modelYear: item.modelYear,
    isZeroKm: item.isZeroKm,
    bodyType: item.bodyType,
    fuelType: item.fuelType,
    fipeCode: item.fipeCode,
    fipePriceBrl: item.latestFipePriceBrl,
    fipeReferenceMonth: item.latestFipeReferenceMonth,
    fipeStatus: item.fipeStatus,
    pbevUrbanKmL: item.pbevUrbanKmL,
    pbevHighwayKmL: item.pbevHighwayKmL,
    pbevEnergyMjKm: item.pbevEnergyMjKm,
    pbevFuelLabel: item.pbevFuelLabel,
    coverageTier: item.coverageTier,
    verifiedSpecsCount: item.verifiedSpecsCount,
    imageUrl: item.photoUrl,
    imageAlt: `${item.manufacturer} ${item.model} ${item.versionName}`,
    imageAttribution: item.photoAttribution,
  };
}

const COVERAGE_BADGE_META: Record<
  CoverageTier,
  { label: string; variant: 'verified' | 'ruby' | 'outline'; icon: typeof CheckCircle2 }
> = {
  curated_complete: { label: 'Ficha verificada', variant: 'verified', icon: CheckCircle2 },
  fipe_pbev: { label: 'FIPE + PBEV', variant: 'ruby', icon: Gauge },
  fipe_only: { label: 'FIPE', variant: 'outline', icon: Tag },
};

function formatKmL(value: string): string {
  return value.replace('.', ',');
}

function isElectricFuelLabel(label: string | null | undefined, fuelType?: string): boolean {
  const normalized = `${label ?? ''} ${fuelType ?? ''}`
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '');
  return normalized.includes('eletric') || normalized.includes('electric');
}

export interface VehicleCardProps {
  vehicle: VehicleCardData;
  detailHref?: string;
  marketHref?: string;
  compareHref?: string;
  isFavorite?: boolean;
  onToggleFavorite?: (vehicleId: string) => void;
  onSelectDetail?: (vehicleId: string) => void;
  onAddCompare?: (vehicleId: string) => void;
  className?: string;
}

export function VehicleCard({
  vehicle,
  detailHref,
  marketHref,
  compareHref,
  isFavorite = false,
  onToggleFavorite,
  onSelectDetail,
  onAddCompare,
  className,
}: VehicleCardProps) {
  const [failedImageUrl, setFailedImageUrl] = useState<string | null>(null);
  const showPhoto = Boolean(vehicle.imageUrl && failedImageUrl !== vehicle.imageUrl);

  const formattedPrice = vehicle.fipePriceBrl ? formatBrlDisplay(vehicle.fipePriceBrl) : null;
  const resolvedDetailHref = detailHref ?? `/explorar/${encodeURIComponent(vehicle.id)}`;
  const resolvedMarketHref = marketHref ?? `/mercado?v=${encodeURIComponent(vehicle.id)}`;
  const resolvedCompareHref = compareHref ?? `/comparar?v=${encodeURIComponent(vehicle.id)}`;

  const yearBadgeText = vehicle.isZeroKm
    ? vehicle.modelYear
      ? `0 km · ${vehicle.modelYear}`
      : '0 km'
    : vehicle.modelYear
      ? String(vehicle.modelYear)
      : null;

  const coverageMeta = vehicle.coverageTier ? COVERAGE_BADGE_META[vehicle.coverageTier] : null;
  const CoverageIcon = coverageMeta?.icon;
  const hasPbevKm = Boolean(vehicle.pbevUrbanKmL || vehicle.pbevHighwayKmL);
  const hasPbev = hasPbevKm || Boolean(vehicle.pbevEnergyMjKm);
  const pbevUnit = isElectricFuelLabel(vehicle.pbevFuelLabel, vehicle.fuelType) ? 'km/le' : 'km/l';

  return (
    <Card
      interactive
      className={cn(
        'group flex flex-col gap-3.5 p-4 transition-[border-color,background-color,transform] duration-[170ms] ease-[cubic-bezier(0.22,1,0.36,1)]',
        className,
      )}
    >
      {/* Media frame: authorized photo or refined Ruby Studio editorial plaque */}
      <div className="relative flex aspect-[16/9] w-full items-center justify-center overflow-hidden rounded-[12px] border border-white/[0.08] bg-[radial-gradient(ellipse_at_28%_18%,rgba(140,16,37,0.16),transparent_62%),linear-gradient(145deg,#141820,#0B0D11)]">
        {showPhoto && vehicle.imageUrl ? (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={vehicle.imageUrl}
              alt={vehicle.imageAlt ?? `${vehicle.manufacturer} ${vehicle.model} ${vehicle.versionLabel}`}
              loading="lazy"
              referrerPolicy="no-referrer"
              onError={() => setFailedImageUrl(vehicle.imageUrl ?? null)}
              className="h-full w-full object-cover transition-transform duration-[260ms] ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-[1.02]"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-[#090A0C]/80 via-[#090A0C]/25 to-transparent"
            />
          </>
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-2 px-5 text-center">
            <div
              aria-hidden="true"
              className="font-[family-name:var(--font-display)] text-sm font-semibold uppercase tracking-[0.22em] text-[#DC7387]/75"
            >
              {vehicle.manufacturer}
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.09] bg-[#090A0C]/65 px-2.5 py-0.5 text-[10px] font-medium text-[#A5A9B1]">
              <CameraOff className="h-3 w-3 text-[#7F848F]" aria-hidden="true" />
              Foto licenciada indisponível
            </span>
          </div>
        )}

        <div className="absolute left-2.5 top-2.5 flex flex-wrap items-center gap-1.5">
          {vehicle.bodyType ? (
            <Badge variant="neutral" className="bg-[#090A0C]/85 backdrop-blur-sm">
              {vehicle.bodyType}
            </Badge>
          ) : null}
          {yearBadgeText ? (
            <Badge
              variant={vehicle.isZeroKm ? 'ruby' : 'outline'}
              className="bg-[#090A0C]/85 font-mono text-[10px]"
            >
              {yearBadgeText}
            </Badge>
          ) : null}
        </div>

        {coverageMeta && CoverageIcon ? (
          <div className="absolute bottom-2.5 left-2.5">
            <Badge variant={coverageMeta.variant} className="bg-[#090A0C]/88 backdrop-blur-sm text-[10px]">
              <CoverageIcon className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span>{coverageMeta.label}</span>
            </Badge>
          </div>
        ) : null}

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

      {/* Canonical Identity */}
      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-medium uppercase tracking-[0.08em] text-[#A5A9B1]">
          <span>{vehicle.manufacturer}</span>
          {vehicle.fuelType ? (
            <>
              <span aria-hidden="true" className="text-[#4B505A]">
                ·
              </span>
              <span className="normal-case tracking-normal text-[#969AA3]">{vehicle.fuelType}</span>
            </>
          ) : null}
        </div>
        <h3 className="font-[family-name:var(--font-display)] text-base font-semibold tracking-[-0.02em] text-[#F2F1F0]">
          {onSelectDetail ? (
            <button
              type="button"
              onClick={() => onSelectDetail(vehicle.id)}
              className="text-left hover:text-[#DC7387] transition-colors duration-[150ms] cursor-pointer"
            >
              {vehicle.model}
            </button>
          ) : (
            <Link
              href={resolvedDetailHref}
              className="hover:text-[#DC7387] transition-colors duration-[150ms]"
            >
              {vehicle.model}
            </Link>
          )}
        </h3>
        <p className="truncate text-xs text-[#A5A9B1]" title={vehicle.versionLabel}>
          {vehicle.versionLabel}
        </p>
      </div>

      {/* Solid Telemetry & FIPE Reference Strip */}
      <div className="rounded-[11px] border border-white/[0.07] bg-[#0E1014] px-3 py-2.5 space-y-2">
        <div className="flex items-end justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[11px] text-[#969AA3]">
              Referência FIPE
              {vehicle.fipeReferenceMonth ? ` · ${vehicle.fipeReferenceMonth}` : ''}
            </div>
            <div
              className={cn(
                'mt-0.5 font-mono tabular-nums',
                formattedPrice
                  ? 'text-[15px] font-semibold text-[#F2F1F0]'
                  : 'text-xs font-medium text-[#969AA3]',
              )}
              aria-label={formattedPrice ? `FIPE ${formattedPrice}` : 'Sem cotação FIPE registrada'}
            >
              {formattedPrice ?? 'Sem cotação FIPE'}
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {vehicle.specCoverageStatus ? (
              <StatusPill status={vehicle.specCoverageStatus} />
            ) : null}
            {vehicle.evidence ? (
              <ProvenancePopover
                evidence={vehicle.evidence}
                status={vehicle.specCoverageStatus ?? vehicle.fipeStatus}
                triggerLabel={`Origem dos dados de ${vehicle.manufacturer} ${vehicle.model}`}
              />
            ) : null}
          </div>
        </div>

        {hasPbev ? (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-2 text-[11px]">
            <span className="inline-flex items-center gap-1 text-[#A5A9B1]">
              <Fuel className="h-3 w-3 text-[#DC7387]" aria-hidden="true" />
              <span>PBEV{vehicle.pbevFuelLabel ? ` · ${vehicle.pbevFuelLabel}` : ''}</span>
            </span>
            <span className="font-mono text-[#E5E7EB] tabular-nums">
              {hasPbevKm ? (
                <>
                  {vehicle.pbevUrbanKmL ? `Urb. ${formatKmL(vehicle.pbevUrbanKmL)}` : ''}
                  {vehicle.pbevUrbanKmL && vehicle.pbevHighwayKmL ? ' · ' : ''}
                  {vehicle.pbevHighwayKmL ? `Rod. ${formatKmL(vehicle.pbevHighwayKmL)}` : ''}
                  {` ${pbevUnit}`}
                </>
              ) : vehicle.pbevEnergyMjKm ? (
                `${formatKmL(vehicle.pbevEnergyMjKm)} MJ/km`
              ) : null}
            </span>
          </div>
        ) : null}
      </div>

      {showPhoto && vehicle.imageAttribution ? (
        <p className="text-[10px] text-[#969AA3] truncate" title={vehicle.imageAttribution}>
          Foto: {vehicle.imageAttribution}
        </p>
      ) : null}

      {/* Actions */}
      <div className="mt-auto flex items-center gap-2 pt-1">
        {onSelectDetail ? (
          <Button
            variant="secondary"
            size="sm"
            className="flex-1"
            onClick={() => onSelectDetail(vehicle.id)}
          >
            Ver ficha técnica
          </Button>
        ) : (
          <Link href={resolvedDetailHref} className="flex-1">
            <Button variant="secondary" size="sm" className="w-full" tabIndex={-1}>
              Ver ficha técnica
            </Button>
          </Link>
        )}

        <Link
          href={resolvedMarketHref}
          aria-label={`Ver histórico FIPE de ${vehicle.manufacturer} ${vehicle.model}`}
          title="Histórico FIPE"
          className="inline-flex h-9 w-9 items-center justify-center rounded-[10px] border border-white/[0.08] bg-white/[0.04] text-[#A5A9B1] transition-colors duration-[170ms] hover:border-white/[0.18] hover:bg-white/[0.09] hover:text-[#F2F1F0]"
        >
          <LineChart className="h-4 w-4" aria-hidden="true" />
        </Link>

        {onAddCompare ? (
          <Button
            variant="ghost"
            size="icon"
            className="h-9 w-9"
            aria-label={`Comparar ${vehicle.manufacturer} ${vehicle.model}`}
            onClick={() => onAddCompare(vehicle.id)}
          >
            <Scale className="h-4 w-4" aria-hidden="true" />
          </Button>
        ) : (
          <Link
            href={resolvedCompareHref}
            aria-label={`Comparar ${vehicle.manufacturer} ${vehicle.model}`}
            title="Abrir no Comparador"
            className="inline-flex h-9 w-9 items-center justify-center rounded-[10px] border border-white/[0.08] bg-white/[0.04] text-[#A5A9B1] transition-colors duration-[170ms] hover:border-white/[0.18] hover:bg-white/[0.09] hover:text-[#F2F1F0]"
          >
            <Scale className="h-4 w-4" aria-hidden="true" />
          </Link>
        )}
      </div>
    </Card>
  );
}
