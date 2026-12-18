import Image from 'next/image';
import { cn } from '@/components/ui/cn';

export interface BrandLogoProps {
  compact?: boolean;
  size?: number;
  className?: string;
  showSlogan?: boolean;
}

/**
 * Official RPM brand mark using the faithfully processed transparent asset
 * derived from references/rpm-logo-oficial.webp. Never substitute with a
 * redrawn SVG or alter the mark geometry.
 */
export function BrandLogo({
  compact = false,
  size = 38,
  className,
  showSlogan = true,
}: BrandLogoProps) {
  return (
    <div className={cn('inline-flex items-center gap-2.5 select-none', className)}>
      <Image
        src="/brand/rpm-logo-mark.webp"
        alt="RPM"
        width={size}
        height={size}
        priority
        className="shrink-0 object-contain"
      />
      {!compact ? (
        <div className="min-w-0 leading-none">
          <div className="font-[family-name:var(--font-display)] text-[26px] font-extrabold italic tracking-[-0.04em] text-rpm-text leading-none">
            RPM
          </div>
          {showSlogan ? (
            <div className="mt-1 text-[11px] tracking-[0.01em] text-rpm-secondary whitespace-nowrap">
              Inteligência sobre rodas.
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
