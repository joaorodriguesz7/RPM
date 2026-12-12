'use client';

import type { ComponentPropsWithoutRef } from 'react';
import * as TabsPrimitive from '@radix-ui/react-tabs';
import { cn } from './cn';

export const Tabs = TabsPrimitive.Root;

export function TabsList({
  className,
  ...props
}: ComponentPropsWithoutRef<typeof TabsPrimitive.List>) {
  return (
    <TabsPrimitive.List
      className={cn(
        'flex w-full items-center gap-1 overflow-x-auto rounded-[12px] border border-white/[0.08] bg-[#090A0C] p-1',
        className,
      )}
      {...props}
    />
  );
}

export function TabsTrigger({
  className,
  ...props
}: ComponentPropsWithoutRef<typeof TabsPrimitive.Trigger>) {
  return (
    <TabsPrimitive.Trigger
      className={cn(
        'inline-flex flex-1 min-w-fit items-center justify-center gap-1.5 whitespace-nowrap rounded-[8px] border border-transparent px-3 py-2 text-xs font-medium text-[#A5A9B1] cursor-pointer select-none',
        'transition-[background-color,color,border-color,box-shadow] duration-[200ms] ease-[cubic-bezier(0.22,1,0.36,1)]',
        'hover:text-[#F2F1F0] hover:bg-white/[0.04]',
        'data-[state=active]:bg-[#23262D] data-[state=active]:text-[#F2F1F0] data-[state=active]:border-white/[0.1] data-[state=active]:shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]',
        'disabled:opacity-45 disabled:cursor-not-allowed',
        className,
      )}
      {...props}
    />
  );
}

export function TabsContent({
  className,
  ...props
}: ComponentPropsWithoutRef<typeof TabsPrimitive.Content>) {
  return (
    <TabsPrimitive.Content
      className={cn('mt-4 focus-visible:outline-none', className)}
      {...props}
    />
  );
}
