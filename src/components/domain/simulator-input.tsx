'use client';

import { useId, type InputHTMLAttributes, type SelectHTMLAttributes } from 'react';
import { cn } from '@/components/ui/cn';

export interface SimulatorInputProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, 'id' | 'prefix'> {
  id?: string;
  label: string;
  prefix?: string;
  suffix?: string;
  hint?: string;
  error?: string;
}

export function SimulatorInput({
  id: providedId,
  label,
  prefix,
  suffix,
  hint,
  error,
  className,
  disabled,
  ...props
}: SimulatorInputProps) {
  const generatedId = useId();
  const id = providedId ?? generatedId;
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [errorId, hintId].filter(Boolean).join(' ') || undefined;

  return (
    <div className={cn('space-y-1.5', className)}>
      <label htmlFor={id} className="block text-xs font-medium text-rpm-label">
        {label}
      </label>

      <div
        className={cn(
          'flex min-h-[44px] sm:min-h-[42px] items-center rounded-[10px] border bg-rpm-input transition-[border-color,background-color,box-shadow] duration-[170ms] ease-[cubic-bezier(0.22,1,0.36,1)]',
          error
            ? 'border-rpm-error/70 focus-within:border-rpm-error focus-within:ring-2 focus-within:ring-rpm-error/20'
            : 'border-white/[0.11] hover:border-white/[0.2] focus-within:border-rpm-ruby-text/75 focus-within:ring-2 focus-within:ring-rpm-ruby-text/15',
          disabled && 'opacity-50 bg-rpm-surface',
        )}
      >
        {prefix ? (
          <span
            aria-hidden="true"
            className="select-none pl-3 pr-1.5 font-mono text-xs text-rpm-secondary"
          >
            {prefix}
          </span>
        ) : null}

        <input
          id={id}
          disabled={disabled}
          aria-invalid={error ? 'true' : undefined}
          aria-describedby={describedBy}
          className={cn(
            'min-h-[42px] sm:min-h-[40px] w-full min-w-0 bg-transparent font-mono text-[13px] text-rpm-text placeholder:font-sans placeholder:text-rpm-muted focus:outline-none tabular-nums',
            prefix ? 'pl-1' : 'pl-3',
            suffix ? 'pr-1' : 'pr-3',
          )}
          {...props}
        />

        {suffix ? (
          <span
            aria-hidden="true"
            className="select-none pl-1.5 pr-3 font-mono text-xs text-rpm-secondary whitespace-nowrap"
          >
            {suffix}
          </span>
        ) : null}
      </div>

      {error ? (
        <p id={errorId} role="alert" className="text-[11px] font-medium text-rpm-error">
          {error}
        </p>
      ) : null}

      {hint ? (
        <p id={hintId} className="text-[11px] text-rpm-muted leading-relaxed">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export interface SimulatorSelectOption {
  value: string;
  label: string;
}

export interface SimulatorSelectProps
  extends Omit<SelectHTMLAttributes<HTMLSelectElement>, 'id'> {
  id?: string;
  label: string;
  options: readonly SimulatorSelectOption[];
  hint?: string;
  error?: string;
}

export function SimulatorSelect({
  id: providedId,
  label,
  options,
  hint,
  error,
  className,
  disabled,
  ...props
}: SimulatorSelectProps) {
  const generatedId = useId();
  const id = providedId ?? generatedId;
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [errorId, hintId].filter(Boolean).join(' ') || undefined;

  return (
    <div className={cn('space-y-1.5', className)}>
      <label htmlFor={id} className="block text-xs font-medium text-rpm-label">
        {label}
      </label>

      <select
        id={id}
        disabled={disabled}
        aria-invalid={error ? 'true' : undefined}
        aria-describedby={describedBy}
        className={cn(
          'min-h-[44px] sm:min-h-[42px] w-full rounded-[10px] border bg-rpm-input px-3 text-[13px] text-rpm-text transition-[border-color,background-color,box-shadow] duration-[170ms] ease-[cubic-bezier(0.22,1,0.36,1)] focus:outline-none',
          error
            ? 'border-rpm-error/70 focus:border-rpm-error focus:ring-2 focus:ring-rpm-error/20'
            : 'border-white/[0.11] hover:border-white/[0.2] focus:border-rpm-ruby-text/75 focus:ring-2 focus:ring-rpm-ruby-text/15',
          disabled && 'opacity-50 cursor-not-allowed bg-rpm-surface',
        )}
        {...props}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value} className="bg-rpm-input text-rpm-text">
            {option.label}
          </option>
        ))}
      </select>

      {error ? (
        <p id={errorId} role="alert" className="text-[11px] font-medium text-rpm-error">
          {error}
        </p>
      ) : null}

      {hint ? (
        <p id={hintId} className="text-[11px] text-rpm-muted leading-relaxed">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
