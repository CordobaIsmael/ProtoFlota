import type { ReactNode } from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';

export type AlertTone = 'danger' | 'warn' | 'ok' | 'info';

const ALERT_STYLES: Record<AlertTone, { wrap: string; title: string; Icon: typeof AlertCircle }> = {
  danger: {
    wrap: 'bg-[var(--pf-danger-soft)] border-[var(--pf-danger-border)] border-l-[var(--pf-danger)]',
    title: 'text-[var(--pf-danger)]',
    Icon: AlertCircle,
  },
  warn: {
    wrap: 'bg-[var(--pf-warn-soft)] border-[var(--pf-warn-border)] border-l-[var(--pf-warn)]',
    title: 'text-[var(--pf-warn)]',
    Icon: AlertTriangle,
  },
  ok: {
    wrap: 'bg-[var(--pf-ok-soft)] border-[var(--pf-ok-border)] border-l-[var(--pf-ok)]',
    title: 'text-[var(--pf-ok)]',
    Icon: CheckCircle2,
  },
  info: {
    wrap: 'bg-[var(--pf-info-soft)] border-[var(--pf-info-border)] border-l-[var(--pf-info)]',
    title: 'text-[var(--pf-info)]',
    Icon: Info,
  },
};

export interface AlertBannerProps {
  tone: AlertTone;
  title?: ReactNode;
  children?: ReactNode;
  actions?: ReactNode;
  onDismiss?: () => void;
  className?: string;
}

export function AlertBanner({
  tone,
  title,
  children,
  actions,
  onDismiss,
  className = '',
}: AlertBannerProps) {
  const { wrap, title: titleColor, Icon } = ALERT_STYLES[tone];

  return (
    <div
      role={tone === 'danger' ? 'alert' : 'status'}
      className={`p-3.5 rounded-[4px] border border-l-[3px] text-[13px] space-y-2.5 max-w-full overflow-hidden ${wrap} ${className}`}
    >
      <div className="flex items-start justify-between gap-2.5 min-w-0">
        <div className="flex items-start gap-2.5 min-w-0 flex-1">
          <Icon className={`w-4 h-4 shrink-0 mt-0.5 ${titleColor}`} />
          <div className="min-w-0 flex-1 space-y-1">
            {title && (
              <p className={`font-semibold text-[13.5px] leading-snug break-words [overflow-wrap:anywhere] ${titleColor}`}>
                {title}
              </p>
            )}
            {children && (
              <div
                className={`${title ? 'text-[var(--pf-ink-secondary)]' : `${titleColor} font-medium`} leading-relaxed break-words [overflow-wrap:anywhere]`}
              >
                {children}
              </div>
            )}
          </div>
        </div>
        {onDismiss && (
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Cerrar notificación"
            className={`p-1 rounded-[3px] hover:opacity-75 shrink-0 cursor-pointer ${titleColor}`}
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2 sm:pl-6">{actions}</div>}
    </div>
  );
}
