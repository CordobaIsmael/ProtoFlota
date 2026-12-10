import type { ComponentType, ReactNode } from 'react';

/**
 * Editorial Page Header — sits flush on canvas with a single bottom hairline rule.
 */
export function PageHeader({
  eyebrow,
  title,
  count,
  description,
  actions,
  bottomSlot,
}: {
  eyebrow: string;
  title: string;
  count?: number;
  description?: string;
  actions?: ReactNode;
  bottomSlot?: ReactNode;
}) {
  return (
    <div
      className={`relative border-b border-[var(--pf-border)] ${bottomSlot ? 'space-y-3' : 'pb-3.5'}`}
    >
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="pf-eyebrow inline-flex items-center gap-2">
            <span className="w-1.5 h-1.5 rounded-[1px] bg-[var(--pf-brand)] shrink-0" />
            <span>{eyebrow}</span>
          </p>
          <div className="flex items-baseline gap-2.5 mt-1 flex-wrap">
            <h2 className="text-[22px] sm:text-2xl font-semibold tracking-[-0.025em] text-[var(--pf-ink)] leading-tight">
              {title}
            </h2>
            {count !== undefined && (
              <span className="font-mono-tech text-[13px] font-medium text-[var(--pf-ink-muted)]">
                [{count}]
              </span>
            )}
          </div>
          {description && (
            <p className="text-[13px] text-[var(--pf-ink-muted)] mt-1 leading-relaxed">{description}</p>
          )}
        </div>
        {actions && <div className="flex items-center gap-2 shrink-0 flex-wrap">{actions}</div>}
      </div>
      {bottomSlot}
      {!bottomSlot && (
        <span
          aria-hidden="true"
          className="absolute left-0 bottom-[-1px] w-9 h-[2px] bg-[var(--pf-brand)]"
        />
      )}
    </div>
  );
}

/**
 * Open Section Header — hairline divider without wrapping content in an unnecessary card.
 */
export function SectionHeader({
  eyebrow,
  title,
  meta,
  icon,
}: {
  eyebrow?: string;
  title: string;
  meta?: ReactNode;
  icon?: ReactNode;
}) {
  return (
    <div className="flex items-end justify-between gap-3 border-b border-[var(--pf-border)] pb-2">
      <div className="min-w-0">
        {eyebrow && (
          <p className="pf-eyebrow flex items-center gap-1.5">
            {icon}
            {eyebrow}
          </p>
        )}
        <h3 className="text-[15px] font-semibold tracking-[-0.015em] text-[var(--pf-ink)] mt-0.5 flex items-center gap-1.5">
          {!eyebrow && icon}
          {title}
        </h3>
      </div>
      {meta !== undefined && meta !== null && meta !== '' && (
        <span className="font-mono-tech text-xs text-[var(--pf-ink-muted)] shrink-0">
          {meta}
        </span>
      )}
    </div>
  );
}

/**
 * Quiet Empty State — uses open top/bottom dashed rules instead of an empty floating card box.
 */
export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon?: ReactNode;
  title: string;
  description?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="border-y border-dashed border-[var(--pf-border-strong)] py-9 px-6 text-center space-y-2">
      {icon && <div className="flex justify-center text-[var(--pf-ink-faint)] mb-1">{icon}</div>}
      <p className="text-sm font-semibold text-[var(--pf-ink)]">{title}</p>
      {description && (
        <p className="text-[13px] text-[var(--pf-ink-muted)] max-w-md mx-auto leading-relaxed">
          {description}
        </p>
      )}
      {action && <div className="pt-2 flex justify-center">{action}</div>}
    </div>
  );
}

export function ProgressBar({
  percent,
  tone = 'ink',
  size = 'sm',
  className = '',
}: {
  percent: number;
  tone?: 'ok' | 'warn' | 'danger' | 'ink' | 'accent';
  size?: 'xs' | 'sm';
  className?: string;
}) {
  const fill =
    tone === 'ok'
      ? 'bg-[var(--pf-ok)]'
      : tone === 'warn'
        ? 'bg-[var(--pf-warn)]'
        : tone === 'danger'
          ? 'bg-[var(--pf-danger)]'
          : tone === 'accent'
            ? 'bg-[var(--pf-accent)]'
            : 'bg-[var(--pf-ink)]';

  const height = size === 'xs' ? 'h-1' : 'h-1.5';

  return (
    <div className={`${height} w-full bg-[var(--pf-inset)] overflow-hidden ${className}`}>
      <div
        className={`h-full transition-all duration-200 ${fill}`}
        style={{ width: `${Math.min(100, Math.max(0, percent))}%` }}
      />
    </div>
  );
}

/**
 * Sidebar Navigation Item — Level -1 rail item with 2.5px left indicator and tabular badge.
 */
export function SidebarNavItem({
  label,
  icon: Icon,
  active,
  collapsed,
  badge,
  onClick,
}: {
  label: string;
  icon: ComponentType<{ className?: string }>;
  active: boolean;
  collapsed: boolean;
  badge?: number;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={collapsed ? label : undefined}
      aria-current={active ? 'page' : undefined}
      className={`relative w-full h-9 flex items-center ${
        collapsed ? 'justify-center px-0' : 'justify-between px-3'
      } rounded-[4px] text-[13.5px] transition-colors duration-100 cursor-pointer ${
        active
          ? 'bg-[var(--pf-rail-elevated)] text-white font-semibold'
          : 'text-[#b7c5d3] hover:text-white hover:bg-white/6 font-medium'
      }`}
    >
      {active && (
        <span className="absolute left-0 top-1.5 bottom-1.5 w-[2.5px] bg-[#e69422] rounded-r-[2px]" />
      )}
      <span className="flex items-center gap-2.5 min-w-0">
        <span className="relative">
          <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-[#e69422]' : 'text-[#8ea0b2]'}`} />
          {collapsed && badge && badge > 0 ? (
            <span className="absolute -top-1 -right-1 w-2 h-2 rounded-[1px] bg-[#eb5e54]" />
          ) : null}
        </span>
        {!collapsed && <span className="truncate">{label}</span>}
      </span>

      {!collapsed && badge && badge > 0 ? (
        <span
          className={`font-mono-tech px-1.5 py-0.5 rounded-[2px] text-[11px] font-semibold ${
            active
              ? 'bg-[#eb5e54] text-white'
              : 'bg-[#eb5e54]/20 text-[#ff9f98] border border-[#eb5e54]/35'
          }`}
        >
          {badge}
        </span>
      ) : null}
    </button>
  );
}
