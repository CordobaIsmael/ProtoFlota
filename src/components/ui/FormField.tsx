import {
  useState,
  type ChangeEvent,
  type DragEvent,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';
import { AlertCircle, CheckCircle2, Loader2, Search, Upload, X } from 'lucide-react';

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
  onFileSelect,
  title,
  subtitle,
  icon,
  loading = false,
  ready = false,
  error = null,
}: {
  accept: string;
  onChange?: (e: ChangeEvent<HTMLInputElement>) => void;
  onFileSelect?: (file: File) => void;
  title: string;
  subtitle?: string;
  icon?: ReactNode;
  loading?: boolean;
  ready?: boolean;
  error?: string | null;
}) {
  const [dragging, setDragging] = useState(false);

  function handleInputChange(e: ChangeEvent<HTMLInputElement>) {
    const picked = e.target.files?.[0];
    if (onFileSelect && picked) {
      onFileSelect(picked);
    }
    onChange?.(e);
  }

  function handleDragOver(e: DragEvent<HTMLLabelElement>) {
    e.preventDefault();
    e.stopPropagation();
    if (!dragging) setDragging(true);
  }

  function handleDragLeave(e: DragEvent<HTMLLabelElement>) {
    e.preventDefault();
    e.stopPropagation();
    setDragging(false);
  }

  function handleDrop(e: DragEvent<HTMLLabelElement>) {
    e.preventDefault();
    e.stopPropagation();
    setDragging(false);
    const dropped = e.dataTransfer.files?.[0];
    if (dropped && onFileSelect) {
      onFileSelect(dropped);
    }
  }

  const borderClasses = error
    ? 'border-[var(--pf-danger-border)] bg-[var(--pf-danger-soft)]/50 hover:border-[var(--pf-danger)]'
    : dragging
      ? 'border-[var(--pf-accent)] bg-[var(--pf-inset)]'
      : ready
        ? 'border-[var(--pf-ok-border)] bg-[var(--pf-ok-soft)]/50 hover:border-[var(--pf-ok)]'
        : 'border-[var(--pf-border-strong)] bg-[var(--pf-inset-subtle)] hover:border-[var(--pf-ink)] hover:bg-[var(--pf-inset)]/60';

  return (
    <div className="space-y-1.5">
      <label
        onDragOver={onFileSelect ? handleDragOver : undefined}
        onDragLeave={onFileSelect ? handleDragLeave : undefined}
        onDrop={onFileSelect ? handleDrop : undefined}
        className={`relative flex flex-col items-center justify-center gap-1.5 p-4 border border-dashed rounded-[4px] cursor-pointer transition ${borderClasses}`}
      >
        {loading ? (
          <Loader2 className="w-4 h-4 text-[var(--pf-accent)] animate-spin" />
        ) : ready && !icon ? (
          <CheckCircle2 className="w-4 h-4 text-[var(--pf-ok)]" />
        ) : (
          icon ?? <Upload className="w-4 h-4 text-[var(--pf-ink-muted)]" />
        )}
        <span className="text-[13px] font-medium text-[var(--pf-ink)] text-center break-all">
          {loading ? 'Leyendo archivo...' : title}
        </span>
        {subtitle && (
          <span className="text-xs text-[var(--pf-ink-muted)] text-center leading-relaxed">
            {subtitle}
          </span>
        )}
        <input
          type="file"
          accept={accept}
          disabled={loading}
          onClick={(e) => {
            // Reset value so re-selecting the same file (or retrying after a Drive error) always fires onChange
            e.currentTarget.value = '';
          }}
          onChange={handleInputChange}
          className="sr-only"
        />
      </label>
      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 px-2.5 py-2 rounded-[4px] bg-[var(--pf-danger-soft)] border border-[var(--pf-danger-border)] text-xs text-[var(--pf-danger)]"
        >
          <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span className="leading-snug">{error}</span>
        </div>
      )}
    </div>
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
