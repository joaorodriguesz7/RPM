import type { HTMLAttributes } from 'react';
import { cn } from './cn';

export type CardVariant = 'default' | 'elevated' | 'open' | 'studio';

export interface CardProps extends HTMLAttributes<HTMLDivElement> {
  variant?: CardVariant;
  elevated?: boolean;
  interactive?: boolean;
}

const cardVariantClasses: Record<CardVariant, string> = {
  default:
    'rounded-[16px] border border-white/[0.08] bg-rpm-surface p-4 sm:p-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.03)]',
  elevated:
    'rounded-[16px] border border-white/[0.11] bg-rpm-elevated p-4 sm:p-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.06),0_12px_28px_rgba(0,0,0,0.28)]',
  open: 'rounded-none border-0 border-t border-white/[0.09] bg-transparent px-0 py-5 sm:py-6',
  studio: 'rpm-studio-hero rounded-[18px] border border-white/[0.1] p-5 sm:p-6',
};

const interactiveVariantClasses: Record<CardVariant, string> = {
  default:
    'transition-[border-color,background-color] duration-[170ms] ease-[cubic-bezier(0.22,1,0.36,1)] hover:border-white/[0.17] hover:bg-rpm-raised/85',
  elevated:
    'transition-[border-color,background-color] duration-[170ms] ease-[cubic-bezier(0.22,1,0.36,1)] hover:border-white/[0.2] hover:bg-rpm-hover/85',
  open: 'transition-colors duration-[170ms] ease-[cubic-bezier(0.22,1,0.36,1)] hover:border-white/[0.18]',
  studio:
    'transition-[border-color] duration-[170ms] ease-[cubic-bezier(0.22,1,0.36,1)] hover:border-rpm-ruby-light/35',
};

export function Card({
  className,
  variant,
  elevated = false,
  interactive = false,
  ...props
}: CardProps) {
  const resolvedVariant: CardVariant = variant ?? (elevated ? 'elevated' : 'default');

  return (
    <div
      className={cn(
        'min-w-0',
        cardVariantClasses[resolvedVariant],
        interactive && interactiveVariantClasses[resolvedVariant],
        className,
      )}
      {...props}
    />
  );
}

export function CardHeader({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('flex items-start justify-between gap-3', className)} {...props} />;
}

export function CardTitle({ className, ...props }: HTMLAttributes<HTMLHeadingElement>) {
  return (
    <h2
      className={cn(
        'font-[family-name:var(--font-display)] text-[18px] font-semibold tracking-[-0.02em] text-rpm-text leading-snug',
        className,
      )}
      {...props}
    />
  );
}

export function CardDescription({ className, ...props }: HTMLAttributes<HTMLParagraphElement>) {
  return <p className={cn('text-xs text-rpm-secondary leading-relaxed', className)} {...props} />;
}

export function CardContent({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('mt-4', className)} {...props} />;
}

export function CardFooter({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        'mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.08] pt-3.5',
        className,
      )}
      {...props}
    />
  );
}

export function SectionEyebrow({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        'text-[11px] font-semibold uppercase tracking-[0.14em] text-rpm-secondary',
        className,
      )}
      {...props}
    />
  );
}

export type BadgeVariant = 'neutral' | 'ruby' | 'verified' | 'warning' | 'error' | 'outline';

const badgeVariants: Record<BadgeVariant, string> = {
  neutral: 'bg-white/[0.06] text-rpm-label border-white/[0.1]',
  ruby: 'bg-rpm-ruby/25 text-rpm-ruby-soft border-rpm-ruby-light/35',
  verified: 'bg-rpm-verified/12 text-rpm-verified-text border-rpm-verified/30',
  warning: 'bg-rpm-warning/12 text-rpm-warning-text border-rpm-warning/30',
  error: 'bg-rpm-error/12 text-rpm-error-text border-rpm-error/35',
  outline: 'bg-transparent text-rpm-secondary border-white/[0.14]',
};

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  variant?: BadgeVariant;
}

export function Badge({ className, variant = 'neutral', ...props }: BadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium whitespace-nowrap',
        badgeVariants[variant],
        className,
      )}
      {...props}
    />
  );
}
