'use client';

import { forwardRef, type ButtonHTMLAttributes } from 'react';
import { Loader2 } from 'lucide-react';
import { cn } from './cn';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'outline' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'lg' | 'icon';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
}

const variantClasses: Record<ButtonVariant, string> = {
  primary: 'rpm-btn-ruby',
  secondary:
    'bg-[#1C1F24] text-[#F2F1F0] border border-white/[0.11] hover:bg-[#252930] hover:border-white/[0.22]',
  ghost:
    'bg-white/[0.04] text-[#F2F1F0] border border-white/[0.08] hover:bg-white/[0.09] hover:border-white/[0.18]',
  outline:
    'bg-transparent text-[#F2F1F0] border border-[#353941] hover:bg-white/[0.05] hover:border-white/[0.26]',
  danger:
    'bg-[#2D151B] text-[#FFD5DC] border border-[#F27482]/40 hover:bg-[#3A1A22] hover:border-[#F27482]/65',
};

const sizeClasses: Record<ButtonSize, string> = {
  sm: 'h-9 px-3 text-xs rounded-[10px] gap-1.5',
  md: 'h-10 px-4 text-[13px] rounded-[10px] gap-2',
  lg: 'h-11 px-5 text-sm rounded-[12px] gap-2',
  icon: 'h-10 w-10 rounded-[10px] p-0',
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    className,
    variant = 'secondary',
    size = 'md',
    loading = false,
    disabled,
    type = 'button',
    children,
    ...props
  },
  ref,
) {
  const isDisabled = disabled || loading;

  return (
    <button
      ref={ref}
      type={type}
      disabled={isDisabled}
      aria-busy={loading || undefined}
      className={cn(
        'inline-flex items-center justify-center font-medium select-none cursor-pointer',
        'transition-[background-color,border-color,color,transform,opacity] duration-[170ms] ease-[cubic-bezier(0.22,1,0.36,1)]',
        'active:scale-[0.975] active:duration-[120ms]',
        'disabled:opacity-45 disabled:cursor-not-allowed disabled:active:scale-100',
        variantClasses[variant],
        sizeClasses[size],
        className,
      )}
      {...props}
    >
      {loading ? <Loader2 className="h-4 w-4 animate-spin shrink-0" aria-hidden="true" /> : null}
      {children}
    </button>
  );
});
