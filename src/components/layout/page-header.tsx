import type { ReactNode } from 'react';
import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { Badge, type BadgeVariant } from '@/components/ui/card';
import { cn } from '@/components/ui/cn';

export interface BreadcrumbItem {
  label: string;
  href?: string;
}

export interface PageHeaderProps {
  title: string;
  description: string;
  breadcrumbs?: BreadcrumbItem[];
  statusLabel?: string;
  statusVariant?: BadgeVariant;
  actions?: ReactNode;
  className?: string;
}

export function PageHeader({
  title,
  description,
  breadcrumbs,
  statusLabel,
  statusVariant = 'outline',
  actions,
  className,
}: PageHeaderProps) {
  return (
    <header className={cn('mb-6 space-y-2.5', className)}>
      {breadcrumbs && breadcrumbs.length > 0 ? (
        <nav aria-label="Caminho de navegação" className="flex items-center gap-1.5 text-xs text-[#A5A9B1]">
          {breadcrumbs.map((crumb, index) => {
            const isLast = index === breadcrumbs.length - 1;
            return (
              <span key={`${crumb.label}-${index}`} className="inline-flex items-center gap-1.5">
                {index > 0 ? (
                  <ChevronRight className="h-3.5 w-3.5 text-[#6E737D]" aria-hidden="true" />
                ) : null}
                {crumb.href && !isLast ? (
                  <Link
                    href={crumb.href}
                    className="transition-colors duration-[150ms] hover:text-[#F2F1F0]"
                  >
                    {crumb.label}
                  </Link>
                ) : (
                  <span aria-current={isLast ? 'page' : undefined} className={isLast ? 'text-[#F2F1F0]' : undefined}>
                    {crumb.label}
                  </span>
                )}
              </span>
            );
          })}
        </nav>
      ) : null}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h1 className="font-[family-name:var(--font-display)] text-[26px] sm:text-[32px] font-semibold tracking-[-0.035em] text-[#F2F1F0] leading-[1.14]">
            {title}
          </h1>
          <p className="mt-1.5 text-[13px] sm:text-sm text-[#A5A9B1] max-w-2xl leading-relaxed">
            {description}
          </p>
        </div>

        {(statusLabel || actions) ? (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {statusLabel ? (
              <Badge variant={statusVariant} className="uppercase tracking-[0.06em] text-[10px]">
                {statusLabel}
              </Badge>
            ) : null}
            {actions}
          </div>
        ) : null}
      </div>
    </header>
  );
}
