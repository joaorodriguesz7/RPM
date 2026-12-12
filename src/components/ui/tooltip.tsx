'use client';

import type { ComponentPropsWithoutRef } from 'react';
import * as TooltipPrimitive from '@radix-ui/react-tooltip';
import { cn } from './cn';

export const TooltipProvider = TooltipPrimitive.Provider;
export const Tooltip = TooltipPrimitive.Root;
export const TooltipTrigger = TooltipPrimitive.Trigger;

export function TooltipContent({
  className,
  sideOffset = 8,
  ...props
}: ComponentPropsWithoutRef<typeof TooltipPrimitive.Content>) {
  return (
    <TooltipPrimitive.Portal>
      <TooltipPrimitive.Content
        sideOffset={sideOffset}
        className={cn(
          'rpm-popover-content z-50 rounded-[9px] border border-white/[0.14] bg-[#1C1F24] px-2.5 py-1.5 text-xs font-medium text-[#F2F1F0] shadow-lg select-none',
          className,
        )}
        {...props}
      />
    </TooltipPrimitive.Portal>
  );
}
