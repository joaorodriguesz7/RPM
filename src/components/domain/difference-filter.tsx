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
        'inline-flex items-center gap-3 rounded-[11px] border border-white/[0.09] bg-[#15171C] px-3 py-2',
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
          'relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors duration-[180ms] ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer',
          checked
            ? 'border-[#DC7387]/60 bg-[#8C1025]'
            : 'border-white/[0.14] bg-[#0B0C0F]',
          'disabled:cursor-not-allowed',
        )}
      >
        <span
          aria-hidden="true"
          className={cn(
            'inline-block h-3.5 w-3.5 rounded-full bg-[#F2F1F0] transition-transform duration-[180ms] ease-[cubic-bezier(0.22,1,0.36,1)]',
            checked ? 'translate-x-[18px]' : 'translate-x-[3px]',
          )}
        />
      </button>

      <label
        htmlFor={id}
        className={cn(
          'inline-flex items-center gap-1.5 text-xs font-medium text-[#F2F1F0] select-none',
          disabled ? 'cursor-not-allowed' : 'cursor-pointer',
        )}
      >
        <SlidersHorizontal className="h-3.5 w-3.5 text-[#DC7387]" aria-hidden="true" />
        <span>{label}</span>
      </label>

      {typeof differenceCount === 'number' ? (
        <Badge variant={checked ? 'ruby' : 'neutral'} className="font-mono text-[10px]">
          {differenceCount}
        </Badge>
      ) : null}
    </div>
  );
}
