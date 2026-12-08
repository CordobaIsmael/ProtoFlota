import type { ButtonHTMLAttributes, ReactNode } from 'react';

export type ButtonVariant =
  | 'primary'
  | 'secondary'
  | 'tertiary'
  | 'danger'
  | 'danger-ghost'
  | 'accent'
  | 'warning';

export type ButtonSize = 'sm' | 'md' | 'lg';

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'bg-[var(--pf-ink)] text-[var(--pf-surface)] border border-transparent hover:opacity-90 font-semibold',
  secondary:
    'bg-[var(--pf-surface)] text-[var(--pf-ink)] border border-[var(--pf-border-strong)] hover:bg-[var(--pf-inset-subtle)] hover:border-[var(--pf-ink-muted)] font-medium',
  tertiary:
    'bg-transparent text-[var(--pf-ink-secondary)] border border-transparent hover:bg-[var(--pf-inset)] hover:text-[var(--pf-ink)] font-medium',
  danger:
    'bg-[var(--pf-danger)] text-white border border-transparent hover:bg-[var(--pf-danger-hover)] font-semibold',
  'danger-ghost':
    'bg-transparent text-[var(--pf-ink-muted)] border border-transparent hover:bg-[var(--pf-danger-soft)] hover:text-[var(--pf-danger)] font-medium',
  accent:
    'bg-[var(--pf-ok)] text-white border border-transparent hover:opacity-90 font-semibold',
  warning:
    'bg-[var(--pf-warn-soft)] text-[var(--pf-warn)] border border-[var(--pf-warn-border)] hover:opacity-90 font-medium',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'h-7 px-2.5 text-xs gap-1.5',
  md: 'h-9 px-3.5 text-[13px] gap-1.5',
  lg: 'h-10 px-4 text-sm gap-2',
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  fullWidth?: boolean;
  children: ReactNode;
}

export function Button({
  variant = 'secondary',
  size = 'md',
  fullWidth = false,
  type = 'button',
  className = '',
  children,
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      className={`inline-flex items-center justify-center rounded-[4px] whitespace-nowrap transition-colors duration-100 cursor-pointer active:translate-y-[0.5px] disabled:opacity-45 disabled:pointer-events-none shrink-0 ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${fullWidth ? 'w-full' : ''} ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
}

export type IconButtonVariant = 'secondary' | 'tertiary' | 'danger-ghost' | 'ok-soft' | 'warn-soft';

const ICON_VARIANT_CLASSES: Record<IconButtonVariant, string> = {
  secondary:
    'bg-[var(--pf-surface)] text-[var(--pf-ink-secondary)] border border-[var(--pf-border-strong)] hover:bg-[var(--pf-inset-subtle)] hover:text-[var(--pf-ink)]',
  tertiary:
    'bg-transparent text-[var(--pf-ink-muted)] border border-transparent hover:bg-[var(--pf-inset)] hover:text-[var(--pf-ink)]',
  'danger-ghost':
    'bg-transparent text-[var(--pf-ink-muted)] border border-transparent hover:bg-[var(--pf-danger-soft)] hover:text-[var(--pf-danger)]',
  'ok-soft':
    'bg-[var(--pf-ok-soft)] text-[var(--pf-ok)] border border-[var(--pf-ok-border)] hover:opacity-85',
  'warn-soft':
    'bg-[var(--pf-warn-soft)] text-[var(--pf-warn)] border border-[var(--pf-warn-border)] hover:opacity-85',
};

export interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: IconButtonVariant;
  size?: 'sm' | 'md';
  children: ReactNode;
}

export function IconButton({
  variant = 'tertiary',
  size = 'md',
  type = 'button',
  className = '',
  children,
  ...rest
}: IconButtonProps) {
  const dim = size === 'sm' ? 'w-7 h-7' : 'w-8 h-8';
  return (
    <button
      type={type}
      className={`inline-flex items-center justify-center rounded-[4px] transition-colors duration-100 cursor-pointer active:translate-y-[0.5px] disabled:opacity-45 disabled:pointer-events-none shrink-0 ${dim} ${ICON_VARIANT_CLASSES[variant]} ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
}
