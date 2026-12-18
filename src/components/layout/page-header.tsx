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
    <header className={cn('mb-7 space-y-3', className)}>
      {breadcrumbs && breadcrumbs.length > 0 ? (
        <nav
          aria-label="Caminho de navegação"
          className="flex flex-wrap items-center gap-1.5 text-xs text-rpm-secondary"
        >
          {breadcrumbs.map((crumb, index) => {
            const isLast = index === breadcrumbs.length - 1;
            return (
              <span key={`${crumb.label}-${index}`} className="inline-flex items-center gap-1.5">
                {index > 0 ? (
                  <ChevronRight className="h-3.5 w-3.5 text-rpm-muted" aria-hidden="true" />
                ) : null}
                {crumb.href && !isLast ? (
                  <Link
                    href={crumb.href}
                    className="transition-colors duration-[150ms] hover:text-rpm-text"
                  >
                    {crumb.label}
                  </Link>
                ) : (
                  <span
                    aria-current={isLast ? 'page' : undefined}
                    className={isLast ? 'font-medium text-rpm-text' : undefined}
                  >
                    {crumb.label}
                  </span>
                )}
              </span>
            );
          })}
        </nav>
      ) : null}

      <div className="flex flex-col gap-3.5 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h1 className="font-[family-name:var(--font-display)] text-[26px] sm:text-[34px] font-semibold tracking-[-0.035em] text-rpm-text leading-[1.12]">
            {title}
          </h1>
          <p className="mt-2 text-[13px] sm:text-sm text-rpm-secondary max-w-2xl leading-relaxed">
            {description}
          </p>
        </div>

        {statusLabel || actions ? (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {statusLabel ? (
              <Badge variant={statusVariant} className="uppercase tracking-[0.06em] text-[11px]">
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
