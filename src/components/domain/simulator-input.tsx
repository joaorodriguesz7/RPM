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
      <label
        htmlFor={id}
        className="block text-xs font-medium text-[#D0D3DA]"
      >
        {label}
      </label>

      <div
        className={cn(
          'flex h-11 items-center rounded-[10px] border bg-[#16191F] transition-colors duration-[170ms]',
          error
            ? 'border-[#F27482]/70 focus-within:border-[#F27482]'
            : 'border-white/[0.1] focus-within:border-[#DC7387]/70 hover:border-white/[0.18]',
          disabled && 'opacity-50 bg-[#111316]',
        )}
      >
        {prefix ? (
          <span
            aria-hidden="true"
            className="select-none pl-3 pr-1.5 font-mono text-xs text-[#A5A9B1]"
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
            'h-full w-full min-w-0 bg-transparent font-mono text-[13px] text-[#F2F1F0] placeholder:font-sans placeholder:text-[#7F848F] focus:outline-none tabular-nums',
            prefix ? 'pl-1' : 'pl-3',
            suffix ? 'pr-1' : 'pr-3',
          )}
          {...props}
        />

        {suffix ? (
          <span
            aria-hidden="true"
            className="select-none pl-1.5 pr-3 font-mono text-xs text-[#A5A9B1] whitespace-nowrap"
          >
            {suffix}
          </span>
        ) : null}
      </div>

      {error ? (
        <p id={errorId} role="alert" className="text-[11px] font-medium text-[#F27482]">
          {error}
        </p>
      ) : null}

      {hint ? (
        <p id={hintId} className="text-[11px] text-[#969AA3] leading-relaxed">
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
      <label htmlFor={id} className="block text-xs font-medium text-[#D0D3DA]">
        {label}
      </label>

      <select
        id={id}
        disabled={disabled}
        aria-invalid={error ? 'true' : undefined}
        aria-describedby={describedBy}
        className={cn(
          'h-11 w-full rounded-[10px] border bg-[#16191F] px-3 text-[13px] text-[#F2F1F0] transition-colors duration-[170ms] focus:outline-none',
          error
            ? 'border-[#F27482]/70 focus:border-[#F27482]'
            : 'border-white/[0.1] focus:border-[#DC7387]/70 hover:border-white/[0.18]',
          disabled && 'opacity-50 cursor-not-allowed bg-[#111316]',
        )}
        {...props}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value} className="bg-[#16191F] text-[#F2F1F0]">
            {option.label}
          </option>
        ))}
      </select>

      {error ? (
        <p id={errorId} role="alert" className="text-[11px] font-medium text-[#F27482]">
          {error}
        </p>
      ) : null}

      {hint ? (
        <p id={hintId} className="text-[11px] text-[#969AA3] leading-relaxed">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
