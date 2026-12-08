import type { ReactNode } from 'react';
import type { CompanyName, ItemTrafficStatus, OverallAptitude } from '../../types/fleet';

export type StatusTone = 'ok' | 'warn' | 'danger' | 'info' | 'neutral';

const TONE_STYLE: Record<StatusTone, { wrap: string; dot: string }> = {
  ok: {
    wrap: 'bg-[var(--pf-ok-soft)] text-[var(--pf-ok)] border-[var(--pf-ok-border)]',
    dot: 'bg-[var(--pf-ok)]',
  },
  warn: {
    wrap: 'bg-[var(--pf-warn-soft)] text-[var(--pf-warn)] border-[var(--pf-warn-border)]',
    dot: 'bg-[var(--pf-warn)]',
  },
  danger: {
    wrap: 'bg-[var(--pf-danger-soft)] text-[var(--pf-danger)] border-[var(--pf-danger-border)]',
    dot: 'bg-[var(--pf-danger)]',
  },
  info: {
    wrap: 'bg-[var(--pf-info-soft)] text-[var(--pf-info)] border-[var(--pf-info-border)]',
    dot: 'bg-[var(--pf-info)]',
  },
  neutral: {
    wrap: 'bg-[var(--pf-inset)] text-[var(--pf-ink-muted)] border-[var(--pf-border-strong)]',
    dot: 'bg-[var(--pf-ink-muted)]',
  },
};

export function complianceStatusToTone(status: ItemTrafficStatus | OverallAptitude): StatusTone {
  switch (status) {
    case 'APTO':
    case 'VIGENTE':
      return 'ok';
    case 'POR_VENCER':
      return 'warn';
    case 'NO_APTO':
    case 'VENCIDO':
    case 'FALTANTE':
    case 'SIN_CLAUSULA':
      return 'danger';
  }
}

export interface StatusBadgeProps {
  tone: StatusTone;
  children: ReactNode;
  showDot?: boolean;
  className?: string;
}

/**
 * Operational Status Badge — reserved EXCLUSIVELY for live status / compliance / severity.
 * Keeps color meaning unmistakable by preventing metadata from competing with status signals.
 */
export function StatusBadge({
  tone,
  children,
  showDot = true,
  className = '',
}: StatusBadgeProps) {
  const s = TONE_STYLE[tone];
  return (
    <span
      className={`inline-flex items-center gap-1.5 font-mono-tech px-2 py-0.5 rounded-[2px] text-[10px] font-semibold uppercase tracking-[0.06em] border whitespace-nowrap shrink-0 ${s.wrap} ${className}`}
    >
      {showDot && <span className={`w-1.5 h-1.5 rounded-[1px] shrink-0 ${s.dot}`} />}
      {children}
    </span>
  );
}

export interface MetaTagProps {
  children: ReactNode;
  variant?: 'default' | 'inverted' | 'outline';
  className?: string;
}

/**
 * Neutral Metadata Tag — used for non-status attributes (internal code, category, SENASA, GPS, etc.)
 * Deliberately achromatic so it never competes with operational status signals.
 */
export function MetaTag({ children, variant = 'default', className = '' }: MetaTagProps) {
  const styles =
    variant === 'inverted'
      ? 'bg-[var(--pf-ink)] text-[var(--pf-surface)] border-transparent'
      : variant === 'outline'
        ? 'bg-transparent text-[var(--pf-ink-secondary)] border-[var(--pf-border-strong)]'
        : 'bg-[var(--pf-inset)] text-[var(--pf-ink-secondary)] border-transparent';

  return (
    <span
      className={`inline-flex items-center gap-1 font-mono-tech px-1.5 py-0.5 rounded-[2px] text-[10px] font-semibold uppercase tracking-[0.04em] border whitespace-nowrap shrink-0 ${styles} ${className}`}
    >
      {children}
    </span>
  );
}

/**
 * Subtle Company Identifier — a 6px geometric key marker + plain text instead of loud colored pills.
 */
export function CompanyMarker({
  company,
  className = '',
}: {
  company: CompanyName;
  className?: string;
}) {
  const isOtapeya = company === 'OTAPEYA';
  return (
    <span
      className={`inline-flex items-center gap-1.5 text-[11px] font-medium text-[var(--pf-ink-secondary)] whitespace-nowrap ${className}`}
    >
      <span
        className={`w-1.5 h-1.5 rounded-[1px] shrink-0 ${
          isOtapeya ? 'bg-[var(--pf-company-otapeya)]' : 'bg-[var(--pf-company-inter)]'
        }`}
      />
      <span>{isOtapeya ? 'Otapeya' : 'Interprovincial'}</span>
    </span>
  );
}
