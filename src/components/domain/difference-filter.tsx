'use client';

import { useId } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import { Badge } from '@/components/ui/card';
import { cn } from '@/components/ui/cn';

export interface DifferenceFilterProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  differenceCount?: number;
  disabled?: boolean;
  label?: string;
  className?: string;
}

export function DifferenceFilter({
  checked,
  onChange,
  differenceCount,
  disabled = false,
  label = 'Somente diferenças',
  className,
}: DifferenceFilterProps) {
  const id = useId();

  return (
    <div
      className={cn(
        'inline-flex min-h-[40px] sm:min-h-[36px] items-center gap-3 rounded-[11px] border border-white/[0.09] bg-rpm-surface px-3 py-1.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.03)]',
        disabled && 'opacity-55',
        className,
      )}
    >
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cn(
          'relative inline-flex h-6 w-10 shrink-0 items-center rounded-full border transition-colors duration-[180ms] ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer',
          checked
            ? 'border-rpm-ruby-text/60 bg-rpm-ruby'
            : 'border-white/[0.15] bg-rpm-bg',
          'disabled:cursor-not-allowed',
        )}
      >
        <span
          aria-hidden="true"
          className={cn(
            'inline-block h-4 w-4 rounded-full bg-rpm-text shadow-sm transition-transform duration-[180ms] ease-[cubic-bezier(0.22,1,0.36,1)]',
            checked ? 'translate-x-[20px]' : 'translate-x-[3px]',
          )}
        />
      </button>

      <label
        htmlFor={id}
        className={cn(
          'inline-flex items-center gap-1.5 text-xs font-medium text-rpm-text select-none',
          disabled ? 'cursor-not-allowed' : 'cursor-pointer',
        )}
      >
        <SlidersHorizontal className="h-3.5 w-3.5 text-rpm-ruby-text" aria-hidden="true" />
        <span>{label}</span>
      </label>

      {typeof differenceCount === 'number' ? (
        <Badge variant={checked ? 'ruby' : 'neutral'} className="font-mono text-[11px]">
          {differenceCount}
        </Badge>
      ) : null}
    </div>
  );
}
