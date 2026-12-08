import type {
  ChangeEvent,
  InputHTMLAttributes,
  ReactNode,
  SelectHTMLAttributes,
  TextareaHTMLAttributes,
} from 'react';
import { Search, Upload, X } from 'lucide-react';

export function Field({
  label,
  hint,
  rightSlot,
  children,
  className = '',
}: {
  label: ReactNode;
  hint?: ReactNode;
  rightSlot?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={`space-y-1.5 ${className}`}>
      <div className="flex items-center justify-between gap-2">
        <label className="block pf-label">{label}</label>
        {rightSlot}
      </div>
      {children}
      {hint && <p className="text-xs text-[var(--pf-ink-muted)] leading-relaxed">{hint}</p>}
    </div>
  );
}

export interface TextInputProps extends InputHTMLAttributes<HTMLInputElement> {
  mono?: boolean;
}

export function TextInput({ mono = false, className = '', ...rest }: TextInputProps) {
  return (
    <input
      className={`pf-input h-9 px-3 ${mono ? 'font-mono-tech' : ''} ${className}`}
      {...rest}
    />
  );
}

export interface SelectInputProps extends SelectHTMLAttributes<HTMLSelectElement> {
  mono?: boolean;
}

export function SelectInput({ mono = false, className = '', ...rest }: SelectInputProps) {
  return (
    <select
      className={`pf-input h-9 px-3 ${mono ? 'font-mono-tech' : ''} ${className}`}
      {...rest}
    />
  );
}

export function TextArea({ className = '', ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={`pf-input px-3 py-2 ${className}`} {...rest} />;
}

export interface SearchInputProps {
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
  className?: string;
}

/**
 * Standardized Search Field — 36px height, left search icon, inline clear trigger.
 */
export function SearchInput({
  value,
  onChange,
  placeholder = 'Buscar...',
  className = '',
}: SearchInputProps) {
  return (
    <div className={`relative ${className}`}>
      <Search className="w-3.5 h-3.5 text-[var(--pf-ink-faint)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
      <input
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="pf-input h-9 pl-9 pr-8"
      />
      {value && (
        <button
          type="button"
          onClick={() => onChange('')}
          aria-label="Limpiar búsqueda"
          className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-[3px] text-[var(--pf-ink-faint)] hover:text-[var(--pf-ink)] hover:bg-[var(--pf-inset)] transition cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
}

export function FileDropzone({
  accept,
  onChange,
  title,
  subtitle,
  icon,
}: {
  accept: string;
  onChange: (e: ChangeEvent<HTMLInputElement>) => void;
  title: string;
  subtitle?: string;
  icon?: ReactNode;
}) {
  return (
    <label className="flex flex-col items-center justify-center gap-1.5 p-4 border border-dashed border-[var(--pf-border-strong)] bg-[var(--pf-inset-subtle)] rounded-[4px] cursor-pointer hover:border-[var(--pf-ink)] hover:bg-[var(--pf-inset)]/60 transition">
      {icon ?? <Upload className="w-4 h-4 text-[var(--pf-ink-muted)]" />}
      <span className="text-[13px] font-medium text-[var(--pf-ink)] text-center">{title}</span>
      {subtitle && (
        <span className="text-xs text-[var(--pf-ink-muted)] text-center leading-relaxed">
          {subtitle}
        </span>
      )}
      <input type="file" accept={accept} onChange={onChange} className="hidden" />
    </label>
  );
}

export function ChoiceOption({
  active,
  onClick,
  children,
  className = '',
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`h-9 px-3 rounded-[4px] text-[13px] border transition-colors duration-100 cursor-pointer ${
        active
          ? 'bg-[var(--pf-ink)] text-[var(--pf-surface)] border-[var(--pf-ink)] font-semibold'
          : 'bg-[var(--pf-surface)] text-[var(--pf-ink-secondary)] border-[var(--pf-border-strong)] hover:bg-[var(--pf-inset-subtle)] hover:text-[var(--pf-ink)] font-medium'
      } ${className}`}
    >
      {children}
    </button>
  );
}
