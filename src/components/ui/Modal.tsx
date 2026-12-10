import { useEffect, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';

// Tracks stacked modals so pressing Escape only closes the topmost modal.
const modalStack: symbol[] = [];

export type ModalSize = 'sm' | 'md' | 'lg' | 'xl';

const MODAL_WIDTH: Record<ModalSize, string> = {
  sm: 'sm:max-w-md',
  md: 'sm:max-w-lg',
  lg: 'sm:max-w-xl',
  xl: 'sm:max-w-2xl',
};

const EYEBROW_TONE = {
  accent: 'text-[#e69422]',
  warn: 'text-[#e69422]',
  danger: 'text-[#eb5e54]',
};

export interface ModalProps {
  eyebrow: string;
  eyebrowTone?: 'accent' | 'warn' | 'danger';
  title: ReactNode;
  subtitle?: string;
  icon?: ReactNode;
  size?: ModalSize;
  onClose: () => void;
  children: ReactNode;
}

/**
 * Level 2 Dialog Shell — consistent carbon header, crisp 6px radius, functional shadow, Escape support.
 */
export function Modal({
  eyebrow,
  eyebrowTone = 'accent',
  title,
  subtitle,
  icon,
  size = 'md',
  onClose,
  children,
}: ModalProps) {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const token = Symbol('modal');
    modalStack.push(token);

    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape' && modalStack[modalStack.length - 1] === token) {
        e.stopPropagation();
        onCloseRef.current();
      }
    }
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      const idx = modalStack.lastIndexOf(token);
      if (idx >= 0) modalStack.splice(idx, 1);
    };
  }, []);

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div
        style={{ boxShadow: 'var(--pf-shadow-modal)' }}
        className={`bg-[var(--pf-surface)] w-full ${MODAL_WIDTH[size]} rounded-t-[8px] sm:rounded-[6px] border border-[var(--pf-border-strong)] max-h-[94vh] flex flex-col overflow-hidden`}
      >
        <div className="bg-[var(--pf-rail)] text-white px-5 py-4 border-b border-[var(--pf-rail-border)] flex items-start justify-between gap-3 shrink-0">
          <div className="flex items-start gap-3 min-w-0">
            {icon && (
              <div className="w-8 h-8 rounded-[4px] bg-white/6 border border-white/12 flex items-center justify-center shrink-0 mt-0.5">
                {icon}
              </div>
            )}
            <div className="min-w-0">
              <p
                className={`font-mono-tech text-[11px] font-medium uppercase tracking-[0.1em] ${EYEBROW_TONE[eyebrowTone]}`}
              >
                {eyebrow}
              </p>
              <h3 className="font-semibold text-base leading-snug text-white mt-0.5 flex items-center gap-2">
                {title}
              </h3>
              {subtitle && (
                <p className="text-xs text-[#b7c5d3] mt-1 leading-relaxed">{subtitle}</p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar ventana"
            className="p-1.5 rounded-[4px] hover:bg-white/10 text-[#9aa4ae] hover:text-white transition cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function ModalFooter({
  leftSlot,
  children,
  className = '',
}: {
  leftSlot?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`flex items-center justify-between gap-2 pt-3 border-t border-[var(--pf-divider)] ${className}`}
    >
      <div>{leftSlot}</div>
      <div className="flex items-center gap-2">{children}</div>
    </div>
  );
}
