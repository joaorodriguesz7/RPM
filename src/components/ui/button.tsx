'use client';

import { forwardRef, type ButtonHTMLAttributes, type ComponentPropsWithoutRef } from 'react';
import Link from 'next/link';
import { Loader2 } from 'lucide-react';
import { cn } from './cn';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'outline' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'lg' | 'icon';

export interface ButtonVariantsOptions {
  variant?: ButtonVariant;
  size?: ButtonSize;
  className?: string;
}

const variantClasses: Record<ButtonVariant, string> = {
  primary: 'rpm-btn-ruby',
  secondary:
    'bg-rpm-elevated text-rpm-text border border-white/[0.11] shadow-[inset_0_1px_0_rgba(255,255,255,0.05)] hover:bg-rpm-hover hover:border-white/[0.22]',
  ghost:
    'bg-white/[0.04] text-rpm-text border border-white/[0.08] hover:bg-white/[0.09] hover:border-white/[0.18]',
  outline:
    'bg-transparent text-rpm-text border border-rpm-border hover:bg-white/[0.05] hover:border-white/[0.26]',
  danger:
    'bg-rpm-danger-surface text-rpm-error-text border border-rpm-error/40 hover:bg-rpm-danger-surface-hover hover:border-rpm-error/65',
};

const sizeClasses: Record<ButtonSize, string> = {
  sm: 'min-h-[40px] sm:min-h-[36px] px-3.5 sm:px-3 text-xs rounded-[10px] gap-1.5',
  md: 'min-h-[44px] sm:min-h-[40px] px-4 text-[13px] rounded-[10px] gap-2',
  lg: 'min-h-[48px] sm:min-h-[44px] px-5 text-sm rounded-[12px] gap-2',
  icon: 'h-11 w-11 sm:h-10 sm:w-10 rounded-[10px] p-0',
};

export function buttonVariants({
  variant = 'secondary',
  size = 'md',
  className,
}: ButtonVariantsOptions = {}): string {
  return cn(
    'inline-flex items-center justify-center font-medium no-underline select-none cursor-pointer',
    'transition-[background-color,border-color,color,transform,opacity,box-shadow] duration-[170ms] ease-[cubic-bezier(0.22,1,0.36,1)]',
    'active:scale-[0.975] active:duration-[120ms]',
    'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rpm-ruby-text',
    'disabled:opacity-45 disabled:cursor-not-allowed disabled:active:scale-100',
    variantClasses[variant],
    sizeClasses[size],
    className,
  );
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
}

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
      className={buttonVariants({ variant, size, className })}
      {...props}
    >
      {loading ? <Loader2 className="h-4 w-4 animate-spin shrink-0" aria-hidden="true" /> : null}
      {children}
    </button>
  );
});

export interface ButtonLinkProps extends ComponentPropsWithoutRef<typeof Link> {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

export const ButtonLink = forwardRef<HTMLAnchorElement, ButtonLinkProps>(function ButtonLink(
  { className, variant = 'secondary', size = 'md', ...props },
  ref,
) {
  return <Link ref={ref} className={buttonVariants({ variant, size, className })} {...props} />;
});
