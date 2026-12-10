import type { ComponentType } from 'react';

export interface FilterOption<T extends string> {
  value: T;
  label: string;
}

/**
 * Recessed Segmented Filter — visually distinct from primary/secondary action buttons.
 * Uses a recessed track on canvas with crisp elevated active segment.
 */
export function SegmentedFilter<T extends string>({
  options,
  value,
  onChange,
  accent = 'ink',
  className = '',
}: {
  options: readonly FilterOption<T>[];
  value: T;
  onChange: (next: T) => void;
  accent?: 'ink' | 'brand';
  className?: string;
}) {
  const activeClass =
    accent === 'brand'
      ? 'bg-[var(--pf-brand)] text-white'
      : 'bg-[var(--pf-surface)] text-[var(--pf-ink)] border border-[var(--pf-border-strong)]';

  return (
    <div
      role="group"
      className={`inline-flex items-center p-0.5 rounded-[4px] bg-[var(--pf-inset)] gap-0.5 shrink-0 max-w-full overflow-x-auto ${className}`}
    >
      {options.map((opt) => {
        const active = value === opt.value;
        return (
          <button
            key={opt.value}
            type="button"
            onClick={() => onChange(opt.value)}
            aria-pressed={active}
            className={`h-8 px-2.5 rounded-[3px] text-xs transition-colors duration-100 whitespace-nowrap cursor-pointer ${
              active
                ? `${activeClass} font-semibold`
                : 'text-[var(--pf-ink-muted)] hover:text-[var(--pf-ink)] border border-transparent font-medium'
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

export interface TabBarItem<T extends string> {
  value: T;
  label: string;
  count?: string | number;
  icon?: ComponentType<{ className?: string }>;
}

/**
 * Editorial Underlined Tab Navigation — zero pill soup, sharp 2px bottom indicator.
 */
export function TabBar<T extends string>({
  items,
  value,
  onChange,
  className = '',
}: {
  items: readonly TabBarItem<T>[];
  value: T;
  onChange: (next: T) => void;
  className?: string;
}) {
  return (
    <div role="tablist" className={`flex items-center gap-6 overflow-x-auto ${className}`}>
      {items.map((item) => {
        const active = value === item.value;
        const Icon = item.icon;
        return (
          <button
            key={item.value}
            role="tab"
            type="button"
            aria-selected={active}
            onClick={() => onChange(item.value)}
            className={`relative pb-3 text-[13px] inline-flex items-center gap-2 whitespace-nowrap transition-colors duration-100 cursor-pointer ${
              active
                ? 'text-[var(--pf-ink)] font-semibold'
                : 'text-[var(--pf-ink-muted)] hover:text-[var(--pf-ink-secondary)] font-medium'
            }`}
          >
            {Icon && <Icon className="w-3.5 h-3.5" />}
            <span>{item.label}</span>
            {item.count !== undefined && (
              <span className="font-mono-tech text-[11px] font-medium px-1.5 py-0.5 rounded-[2px] bg-[var(--pf-inset)] text-[var(--pf-ink-secondary)]">
                {item.count}
              </span>
            )}
            {active && (
              <span className="absolute inset-x-0 bottom-[-1px] h-[2px] bg-[var(--pf-brand)]" />
            )}
          </button>
        );
      })}
    </div>
  );
}
