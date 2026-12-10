import type { ReactNode } from 'react';
import { ArrowUpRight } from 'lucide-react';

export type MetricTone = 'default' | 'ok' | 'warn' | 'danger' | 'info' | 'accent';

const VALUE_COLOR: Record<MetricTone, string> = {
  default: 'text-[var(--pf-ink)]',
  ok: 'text-[var(--pf-ok)]',
  warn: 'text-[var(--pf-warn)]',
  danger: 'text-[var(--pf-danger)]',
  info: 'text-[var(--pf-info)]',
  accent: 'text-[var(--pf-accent)]',
};

const TOP_ACCENT: Record<MetricTone, string> = {
  default: 'bg-[var(--pf-brand)]',
  ok: 'bg-[var(--pf-ok)]',
  warn: 'bg-[var(--pf-warn)]',
  danger: 'bg-[var(--pf-danger)]',
  info: 'bg-[var(--pf-info)]',
  accent: 'bg-[var(--pf-brand)]',
};

/**
 * Open-Canvas Horizontal Telemetry Strip — bounded strictly by top & bottom 1px rules
 * (no left/right enclosing box borders) to break card-soup monotony.
 */
export function MetricStrip({
  columns = 4,
  children,
  className = '',
}: {
  columns?: 3 | 4;
  children: ReactNode;
  className?: string;
}) {
  const gridCols =
    columns === 3 ? 'grid-cols-3' : 'grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0';
  return (
    <div
      className={`grid ${gridCols} border-y border-[var(--pf-border)] divide-x divide-[var(--pf-divider)] ${className}`}
    >
      {children}
    </div>
  );
}

export interface MetricCellProps {
  label: string;
  value: ReactNode;
  denominator?: ReactNode;
  caption?: string;
  tone?: MetricTone;
  icon?: ReactNode;
  onClick?: () => void;
}

export function MetricCell({
  label,
  value,
  denominator,
  caption,
  tone = 'default',
  icon,
  onClick,
}: MetricCellProps) {
  const hasSignalBar = tone === 'danger' || tone === 'warn';
  const content = (
    <>
      {hasSignalBar ? (
        <span
          aria-hidden="true"
          className={`absolute left-0 top-0 w-7 h-[2px] ${TOP_ACCENT[tone]} ${
            onClick ? 'group-hover:w-full transition-all duration-150' : ''
          }`}
        />
      ) : (
        onClick && (
          <span
            aria-hidden="true"
            className={`absolute inset-x-0 top-0 h-[2px] opacity-0 group-hover:opacity-100 transition-opacity ${TOP_ACCENT[tone]}`}
          />
        )
      )}
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-[var(--pf-ink-secondary)]">{label}</span>
        {icon && <span className={`shrink-0 ${VALUE_COLOR[tone]}`}>{icon}</span>}
      </div>
      <p
        className={`font-mono-tech text-2xl sm:text-[28px] font-semibold tracking-tight leading-none mt-2 truncate ${VALUE_COLOR[tone]}`}
      >
        {value}
        {denominator !== undefined && (
          <span className="text-sm sm:text-base font-normal text-[var(--pf-ink-muted)]">
            {String(denominator).includes('/') ? ` (${denominator})` : `/${denominator}`}
          </span>
        )}
      </p>
      {(caption || onClick) && (
        <div className="flex items-center justify-between gap-2 mt-1.5 text-xs text-[var(--pf-ink-muted)]">
          <span className="truncate">{caption}</span>
          {onClick && (
            <ArrowUpRight className="w-3.5 h-3.5 shrink-0 opacity-0 group-hover:opacity-100 transition-opacity" />
          )}
        </div>
      )}
    </>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className="group relative text-left px-3.5 py-3 sm:px-4 sm:py-3.5 hover:bg-[var(--pf-surface)] transition-colors duration-100 cursor-pointer min-w-0"
      >
        {content}
      </button>
    );
  }

  return <div className="relative px-3.5 py-3 sm:px-4 sm:py-3.5 min-w-0">{content}</div>;
}
