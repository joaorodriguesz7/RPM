'use client';

import { cn } from '@/components/ui/cn';

export type MarketPeriodKey = '6m' | '1a' | '3a' | '5a' | 'max';

export interface PeriodOption {
  value: MarketPeriodKey;
  label: string;
  disabled?: boolean;
  hint?: string;
}

export const DEFAULT_MARKET_PERIODS: readonly PeriodOption[] = [
  { value: '6m', label: '6 meses' },
  { value: '1a', label: '1 ano' },
  { value: '3a', label: '3 anos' },
  { value: '5a', label: '5 anos' },
  { value: 'max', label: 'Máximo' },
] as const;

export interface PeriodSelectorProps {
  value: MarketPeriodKey;
  onChange: (next: MarketPeriodKey) => void;
  options?: readonly PeriodOption[];
  label?: string;
  disabled?: boolean;
  className?: string;
}

export function PeriodSelector({
  value,
  onChange,
  options = DEFAULT_MARKET_PERIODS,
  label = 'Período da série histórica',
  disabled = false,
  className,
}: PeriodSelectorProps) {
  return (
    <div
      role="group"
      aria-label={label}
      className={cn(
        'inline-flex max-w-full items-center gap-1 overflow-x-auto rounded-[11px] border border-white/[0.08] bg-[#090A0C] p-1',
        className,
      )}
    >
      {options.map((option) => {
        const active = option.value === value;
        const isDisabled = disabled || option.disabled;
        return (
          <button
            key={option.value}
            type="button"
            disabled={isDisabled}
            aria-pressed={active}
            title={option.hint}
            onClick={() => onChange(option.value)}
            className={cn(
              'whitespace-nowrap rounded-[8px] border border-transparent px-3 py-1.5 text-xs font-medium cursor-pointer select-none',
              'transition-[background-color,color,border-color,transform] duration-[170ms] ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.98]',
              active
                ? 'bg-[#23262D] border-white/[0.11] text-[#F2F1F0] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]'
                : 'text-[#A5A9B1] hover:bg-white/[0.05] hover:text-[#F2F1F0]',
              'disabled:opacity-45 disabled:cursor-not-allowed disabled:active:scale-100',
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
