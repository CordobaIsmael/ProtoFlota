import type { ReactNode } from 'react';
import { AlertTriangle } from 'lucide-react';
import { Button } from './Button';
import { Modal, ModalFooter } from './Modal';

export interface ConfirmDialogProps {
  title: string;
  description: ReactNode;
  consequence?: string;
  confirmLabel: string;
  cancelLabel?: string;
  tone?: 'danger' | 'warn';
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/**
 * Standardized Enterprise Confirmation Dialog — replaces native window.confirm()
 * with explicit impact explanation and clear action verb.
 */
export function ConfirmDialog({
  title,
  description,
  consequence,
  confirmLabel,
  cancelLabel = 'Cancelar',
  tone = 'danger',
  busy = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  return (
    <Modal
      eyebrow={tone === 'danger' ? 'Confirmar Acción Destructiva' : 'Confirmar Operación'}
      eyebrowTone={tone === 'danger' ? 'danger' : 'warn'}
      title={title}
      icon={
        <AlertTriangle
          className={`w-4 h-4 ${tone === 'danger' ? 'text-[#eb5e54]' : 'text-[#e69422]'}`}
        />
      }
      size="sm"
      onClose={busy ? () => {} : onCancel}
    >
      <div className="p-5 space-y-4">
        <div className="text-xs sm:text-[13px] text-[var(--pf-ink-secondary)] leading-relaxed">
          {description}
        </div>
        {consequence && (
          <div
            className={`px-3 py-2 rounded-[4px] border border-l-[3px] text-[11px] leading-snug ${
              tone === 'danger'
                ? 'bg-[var(--pf-danger-soft)] border-[var(--pf-danger-border)] border-l-[var(--pf-danger)] text-[var(--pf-danger)]'
                : 'bg-[var(--pf-warn-soft)] border-[var(--pf-warn-border)] border-l-[var(--pf-warn)] text-[var(--pf-warn)]'
            }`}
          >
            {consequence}
          </div>
        )}
        <ModalFooter>
          <Button variant="tertiary" onClick={onCancel} disabled={busy}>
            {cancelLabel}
          </Button>
          <Button
            variant={tone === 'danger' ? 'danger' : 'primary'}
            onClick={onConfirm}
            disabled={busy}
          >
            {busy ? 'Procesando...' : confirmLabel}
          </Button>
        </ModalFooter>
      </div>
    </Modal>
  );
}
