import type { HTMLAttributes } from 'react';
import { cn } from './cn';

export function Skeleton({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      aria-hidden="true"
      className={cn('rpm-skeleton rounded-[10px] bg-rpm-elevated', className)}
      {...props}
    />
  );
}

export function SkeletonCard({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        'rounded-[16px] border border-white/[0.08] bg-rpm-surface p-5 space-y-3',
        className,
      )}
    >
      <Skeleton className="h-3 w-24" />
      <Skeleton className="h-7 w-40" />
      <Skeleton className="h-3 w-3/4" />
    </div>
  );
}

export function SkeletonTableRow({ columns = 3 }: { columns?: number }) {
  return (
    <tr aria-hidden="true" className="border-b border-white/[0.08]">
      {Array.from({ length: columns }).map((_, index) => (
        <td key={index} className="py-3.5 px-3">
          <Skeleton className={cn('h-4', index === 0 ? 'w-32' : 'w-20 mx-auto')} />
        </td>
      ))}
    </tr>
  );
}
