'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { cn } from '@/components/ui/cn';

interface TurntableTick {
  key: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  cardinal: boolean;
}

const TURNTABLE_TICKS: readonly TurntableTick[] = Array.from({ length: 24 }, (_, index) => {
  const angleDeg = index * 15;
  const rad = (angleDeg * Math.PI) / 180;
  const cardinal = angleDeg % 90 === 0;
  const innerScale = cardinal ? 0.915 : 0.955;
  const rx = 298;
  const ry = 44;
  const cx = 320;
  const cy = 60;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  return {
    key: angleDeg,
    x1: Number((cx + rx * innerScale * cos).toFixed(2)),
    y1: Number((cy + ry * innerScale * sin).toFixed(2)),
    x2: Number((cx + rx * cos).toFixed(2)),
    y2: Number((cy + ry * sin).toFixed(2)),
    cardinal,
  };
});

export interface StudioTurntableRingProps {
  className?: string;
}

/**
 * Purely decorative architectural studio turntable ring with radial degree
 * graduations and a subtle Ruby centerline datum.
 */
export function StudioTurntableRing({ className }: StudioTurntableRingProps) {
  return (
    <svg
      viewBox="0 0 640 120"
      fill="none"
      aria-hidden="true"
      focusable="false"
      className={cn('pointer-events-none select-none w-full h-auto', className)}
    >
      {/* Outer architectural turntable track */}
      <ellipse
        cx="320"
        cy="60"
        rx="298"
        ry="44"
        strokeWidth="1"
        className="stroke-white/[0.12]"
      />

      {/* Inner concentric precision guide */}
      <ellipse
        cx="320"
        cy="60"
        rx="262"
        ry="36"
        strokeWidth="1"
        strokeDasharray="3 7"
        className="stroke-white/[0.06]"
      />

      {/* Radial degree graduations */}
      {TURNTABLE_TICKS.map((tick) => (
        <line
          key={tick.key}
          x1={tick.x1}
          y1={tick.y1}
          x2={tick.x2}
          y2={tick.y2}
          strokeWidth={tick.cardinal ? 1.25 : 0.9}
          strokeLinecap="round"
          className={tick.cardinal ? 'stroke-white/[0.22]' : 'stroke-white/[0.1]'}
        />
      ))}

      {/* Subtle Ruby front datum arc & center reticle */}
      <path
        d="M 276 103.5 A 298 44 0 0 0 364 103.5"
        strokeWidth="1.5"
        strokeLinecap="round"
        className="stroke-rpm-ruby-light/75"
      />
      <line
        x1="320"
        y1="98.5"
        x2="320"
        y2="108.5"
        strokeWidth="1.25"
        strokeLinecap="round"
        className="stroke-rpm-ruby-text"
      />
      <circle cx="320" cy="104" r="2.25" className="fill-rpm-ruby-text" />
    </svg>
  );
}

const ASPECT_CLASS_MAP: Record<NonNullable<AutomotivePhotoFrameProps['aspect']>, string> = {
  '16/10': 'aspect-[16/10]',
  '16/9': 'aspect-video',
  '21/9': 'aspect-[21/9]',
};

export interface AutomotivePhotoFrameProps {
  src?: string | null;
  alt: string;
  manufacturer: string;
  aspect?: '16/10' | '16/9' | '21/9';
  breakout?: boolean;
  priority?: boolean;
  showTurntable?: boolean;
  topLeftSlot?: ReactNode;
  topRightSlot?: ReactNode;
  bottomOverlaySlot?: ReactNode;
  className?: string;
  onImageError?: () => void;
}

/**
 * Studio-calibrated automotive photograph stage. Gives licensed rectangular
 * vehicle photography editorial depth through calibrated vignettes, a crisp
 * specular inner rim, elliptical floor contact shadow, and optional controlled
 * card breakout or architectural turntable ring — with an honest fallback when
 * no verified photograph is available.
 */
export function AutomotivePhotoFrame({
  src,
  alt,
  manufacturer,
  aspect = '16/10',
  breakout = false,
  priority = false,
  showTurntable = false,
  topLeftSlot,
  topRightSlot,
  bottomOverlaySlot,
  className,
  onImageError,
}: AutomotivePhotoFrameProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);

  const normalizedSrc = src?.trim() ? src.trim() : null;
  const showPhoto = Boolean(normalizedSrc && failedSrc !== normalizedSrc);

  return (
    <div
      className={cn(
        'relative w-full',
        breakout && '-mt-8',
        showTurntable && 'pb-6 sm:pb-7',
        className,
      )}
    >
      {/* Photographic frame */}
      <div
        className={cn(
          'relative z-10 w-full overflow-hidden rounded-[14px] bg-rpm-inset ring-1 ring-inset ring-white/[0.1]',
          ASPECT_CLASS_MAP[aspect],
          breakout && 'rpm-breakout-frame',
          showTurntable && 'shadow-[0_24px_54px_-14px_rgba(0,0,0,0.88)]',
        )}
      >
        {showPhoto && normalizedSrc ? (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={normalizedSrc}
              alt={alt}
              referrerPolicy="no-referrer"
              loading={priority ? 'eager' : 'lazy'}
              decoding={priority ? 'sync' : 'async'}
              onError={() => {
                setFailedSrc(normalizedSrc);
                onImageError?.();
              }}
              className="h-full w-full object-cover transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-[1.03]"
            />

            {/* Subtle top scrim for AA legibility of overlaid controls */}
            {topLeftSlot || topRightSlot ? (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 top-0 h-16 bg-gradient-to-b from-rpm-bg/60 via-rpm-bg/18 to-transparent"
              />
            ) : null}

            {/* Calibrated lower studio vignette anchoring the vehicle */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-rpm-bg/88 via-rpm-bg/34 to-transparent"
            />
          </>
        ) : (
          <div className="rpm-studio-stage relative flex h-full w-full flex-col items-center justify-center gap-2.5 px-6 text-center">
            <StudioTurntableRing className="absolute inset-x-[8%] bottom-2 opacity-45" />
            <svg
              viewBox="0 0 180 48"
              fill="none"
              aria-hidden="true"
              focusable="false"
              className="relative z-10 h-9 w-36 text-rpm-ruby-soft/55"
            >
              <path
                d="M14 34H34C36.5 27.5 44 21 56 17.5L78 11.5C90 8.5 108 8.5 122 12L144 19.5C154 22.5 162 27.5 166 34H152"
                stroke="currentColor"
                strokeWidth="1.4"
                strokeLinecap="round"
              />
              <circle cx="48" cy="35" r="7.5" stroke="currentColor" strokeWidth="1.4" />
              <circle cx="134" cy="35" r="7.5" stroke="currentColor" strokeWidth="1.4" />
              <path
                d="M58 35H124"
                stroke="currentColor"
                strokeWidth="1.2"
                strokeLinecap="round"
                opacity="0.55"
              />
            </svg>
            <span
              aria-hidden="true"
              className="relative z-10 font-[family-name:var(--font-display)] text-[11px] font-semibold uppercase tracking-[0.24em] text-rpm-ruby-text"
            >
              {manufacturer}
            </span>
            <span className="relative z-10 text-xs font-medium text-rpm-secondary">
              Fotografia em curadoria
            </span>
          </div>
        )}

        {/* Specular inner rim & fine overhead highlight */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 rounded-[14px] ring-1 ring-inset ring-white/[0.1]"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-8 top-0 h-px bg-gradient-to-r from-transparent via-white/25 to-transparent"
        />

        {topLeftSlot ? <div className="absolute left-3 top-3 z-20">{topLeftSlot}</div> : null}
        {topRightSlot ? <div className="absolute right-3 top-3 z-20">{topRightSlot}</div> : null}
        {bottomOverlaySlot ? (
          <div className="absolute inset-x-3 bottom-3 z-20">{bottomOverlaySlot}</div>
        ) : null}
      </div>

      {/* Studio contact shadow & optional architectural turntable base */}
      {showTurntable ? (
        <>
          <div
            aria-hidden="true"
            className="rpm-contact-shadow absolute inset-x-[6%] bottom-2 z-0 h-7 sm:h-8 rounded-full"
          />
          <StudioTurntableRing className="absolute inset-x-[-3%] bottom-0 z-0 opacity-90" />
        </>
      ) : breakout ? (
        <div
          aria-hidden="true"
          className="rpm-contact-shadow absolute inset-x-[8%] -bottom-2.5 z-0 h-5 rounded-full"
        />
      ) : null}
    </div>
  );
}

export interface HorizontalDiscoveryRailProps {
  title: string;
  eyebrow?: string;
  action?: ReactNode;
  ariaLabel: string;
  children: ReactNode;
  className?: string;
}

/**
 * Editorial horizontal discovery rail with native touch/trackpad scroll,
 * scroll-snap alignment, subtle circular navigation buttons with edge-aware
 * disabled states, and generous top clearance for controlled breakout cards.
 */
export function HorizontalDiscoveryRail({
  title,
  eyebrow,
  action,
  ariaLabel,
  children,
  className,
}: HorizontalDiscoveryRailProps) {
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const syncScrollBounds = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const maxScrollLeft = el.scrollWidth - el.clientWidth;
    const nextLeft = el.scrollLeft > 2;
    const nextRight = maxScrollLeft > 2 && el.scrollLeft < maxScrollLeft - 2;
    setCanScrollLeft((prev) => (prev === nextLeft ? prev : nextLeft));
    setCanScrollRight((prev) => (prev === nextRight ? prev : nextRight));
  }, []);

  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;

    const rafId = window.requestAnimationFrame(syncScrollBounds);

    el.addEventListener('scroll', syncScrollBounds, { passive: true });
    window.addEventListener('resize', syncScrollBounds, { passive: true });

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(syncScrollBounds);
      resizeObserver.observe(el);
    }

    return () => {
      window.cancelAnimationFrame(rafId);
      el.removeEventListener('scroll', syncScrollBounds);
      window.removeEventListener('resize', syncScrollBounds);
      resizeObserver?.disconnect();
    };
  }, [syncScrollBounds]);

  function handleStepScroll(direction: 'left' | 'right') {
    const el = scrollerRef.current;
    if (!el) return;
    const step = Math.max(280, Math.round(el.clientWidth * 0.78));
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    el.scrollBy({
      left: direction === 'right' ? step : -step,
      behavior: prefersReducedMotion ? 'auto' : 'smooth',
    });
  }

  return (
    <section aria-label={ariaLabel} className={cn('space-y-1', className)}>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          {eyebrow ? (
            <p className="mb-1.5 font-mono text-[11px] uppercase tracking-[0.18em] text-rpm-secondary">
              {eyebrow}
            </p>
          ) : null}
          <h2 className="font-[family-name:var(--font-display)] text-2xl sm:text-[28px] font-medium tracking-[-0.03em] text-rpm-text leading-[1.15]">
            {title}
          </h2>
        </div>

        <div className="flex shrink-0 items-center gap-3">
          {action ? <div className="shrink-0">{action}</div> : null}

          <div className="inline-flex items-center gap-2">
            <button
              type="button"
              onClick={() => handleStepScroll('left')}
              disabled={!canScrollLeft}
              aria-label="Rolar para a esquerda"
              className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-white/[0.1] bg-rpm-surface/80 text-rpm-text transition-[background-color,border-color,color,opacity,transform] duration-[170ms] ease-[cubic-bezier(0.22,1,0.36,1)] hover:border-white/[0.22] hover:bg-rpm-raised active:scale-[0.96] disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:border-white/[0.1] disabled:hover:bg-rpm-surface/80 cursor-pointer"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => handleStepScroll('right')}
              disabled={!canScrollRight}
              aria-label="Rolar para a direita"
              className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-white/[0.1] bg-rpm-surface/80 text-rpm-text transition-[background-color,border-color,color,opacity,transform] duration-[170ms] ease-[cubic-bezier(0.22,1,0.36,1)] hover:border-white/[0.22] hover:bg-rpm-raised active:scale-[0.96] disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:border-white/[0.1] disabled:hover:bg-rpm-surface/80 cursor-pointer"
            >
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>

      <div
        ref={scrollerRef}
        className="flex gap-5 overflow-x-auto scroll-smooth snap-x snap-mandatory rpm-scrollbar-none pt-9 pb-3"
      >
        {children}
      </div>
    </section>
  );
}
