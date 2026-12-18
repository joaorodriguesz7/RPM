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
        'flex w-full items-center gap-1 overflow-x-auto rounded-[12px] border border-white/[0.09] bg-rpm-bg p-1 shadow-[inset_0_1px_2px_rgba(0,0,0,0.4)]',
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
        'relative inline-flex min-h-[40px] sm:min-h-[36px] flex-1 min-w-fit items-center justify-center gap-1.5 whitespace-nowrap rounded-[9px] border border-transparent px-3.5 py-1.5 text-xs font-medium text-rpm-secondary cursor-pointer select-none',
        'transition-[background-color,color,border-color,box-shadow] duration-[250ms] ease-[cubic-bezier(0.22,1,0.36,1)]',
        'hover:text-rpm-text hover:bg-white/[0.04]',
        'data-[state=active]:bg-rpm-elevated data-[state=active]:text-rpm-text data-[state=active]:border-white/[0.12] data-[state=active]:shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_2px_8px_rgba(0,0,0,0.28)]',
        'after:pointer-events-none after:absolute after:inset-x-3 after:bottom-0 after:h-[2px] after:rounded-full after:bg-rpm-ruby-text after:opacity-0 after:scale-x-50 after:transition-[opacity,transform] after:duration-[250ms] after:ease-[cubic-bezier(0.22,1,0.36,1)]',
        'data-[state=active]:after:opacity-100 data-[state=active]:after:scale-x-100',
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
