import type { HTMLAttributes } from 'react';
import { cn } from './cn';

export interface CardProps extends HTMLAttributes<HTMLDivElement> {
  elevated?: boolean;
  interactive?: boolean;
}

export function Card({
  className,
  elevated = false,
  interactive = false,
  ...props
}: CardProps) {
  return (
    <div
      className={cn(
        'min-w-0 rounded-[16px] border border-white/[0.08] p-4 sm:p-5',
        elevated ? 'bg-[#1C1F24]' : 'bg-[#111316]',
        interactive &&
          'transition-[border-color,background-color] duration-[170ms] ease-[cubic-bezier(0.22,1,0.36,1)] hover:border-white/[0.16]',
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
        'font-[family-name:var(--font-display)] text-[18px] font-semibold tracking-[-0.02em] text-[#F2F1F0] leading-snug',
        className,
      )}
      {...props}
    />
  );
}

export function CardDescription({ className, ...props }: HTMLAttributes<HTMLParagraphElement>) {
  return <p className={cn('text-xs text-[#A5A9B1] leading-relaxed', className)} {...props} />;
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
        'text-[10px] font-semibold uppercase tracking-[0.14em] text-[#A5A9B1]',
        className,
      )}
      {...props}
    />
  );
}

export type BadgeVariant = 'neutral' | 'ruby' | 'verified' | 'warning' | 'error' | 'outline';

const badgeVariants: Record<BadgeVariant, string> = {
  neutral: 'bg-white/[0.06] text-[#D0D3DA] border-white/[0.1]',
  ruby: 'bg-[#8C1025]/25 text-[#F3BAC4] border-[#D45368]/35',
  verified: 'bg-[#4ADE80]/12 text-[#86EFAC] border-[#4ADE80]/30',
  warning: 'bg-[#F0B454]/12 text-[#F7CA7A] border-[#F0B454]/30',
  error: 'bg-[#F27482]/12 text-[#F9A8B2] border-[#F27482]/35',
  outline: 'bg-transparent text-[#A5A9B1] border-white/[0.14]',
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
