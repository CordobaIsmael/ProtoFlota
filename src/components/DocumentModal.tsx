import { useState, type ChangeEvent, type FormEvent } from 'react';
import { ExternalLink, ShieldAlert, CheckCircle2, FileText, Trash2 } from 'lucide-react';
import {
  supabase,
  getSignedDocumentUrl,
  validateUploadFile,
  removeUnreferencedComplianceFiles,
} from '../lib/supabase';
import type { ComplianceDocument, DocStatus, DocumentRequirement } from '../types/fleet';
import {
  AlertBanner,
  Button,
  Field,
  FileDropzone,
  Modal,
  ModalFooter,
  TextArea,
  TextInput,
} from './ui';

interface DocumentModalProps {
  requirement: DocumentRequirement;
  existingDoc: ComplianceDocument | null;
  ownerType: 'driver' | 'vehicle';
  ownerId: string;
  ownerLabel: string;
  userId: string;
  onClose: () => void;
  onSaved: () => Promise<void>;
}

export function DocumentModal({
  requirement,
  existingDoc,
  ownerType,
  ownerId,
  ownerLabel,
  userId,
  onClose,
  onSaved,
}: DocumentModalProps) {
  const [status, setStatus] = useState<DocStatus>(existingDoc?.status ?? 'PRESENTADO');
  const [issueDate, setIssueDate] = useState(existingDoc?.issue_date ?? '');
  const [expirationDate, setExpirationDate] = useState(existingDoc?.expiration_date ?? '');
  const [clauseVerified, setClauseVerified] = useState(existingDoc?.clause_verified ?? false);
  const [documentNumber, setDocumentNumber] = useState(existingDoc?.document_number ?? '');
  const [notes, setNotes] = useState(existingDoc?.notes ?? '');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const filePath = existingDoc?.file_path ?? null;
  const fileName = existingDoc?.file_name ?? null;
  const [saving, setSaving] = useState(false);
  const [openingFile, setOpeningFile] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const validationError = validateUploadFile(file, 10);
    if (validationError) {
      setError(validationError);
      e.target.value = '';
      return;
    }
    setError(null);
    setSelectedFile(file);
  }

  async function handleOpenExisting() {
    if (!filePath) return;
    setOpeningFile(true);
    const url = await getSignedDocumentUrl(filePath);
    setOpeningFile(false);
    if (url) {
      window.open(url, '_blank', 'noopener,noreferrer');
    } else {
      setError('No se pudo abrir el archivo adjunto.');
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (status === 'PRESENTADO' && requirement.has_expiration && !expirationDate) {
      setError('Este documento requiere fecha de vencimiento.');
      return;
    }

    setSaving(true);
    try {
      let finalPath = filePath;
      let finalName = fileName;

      if (selectedFile) {
        const safeName = selectedFile.name.replace(/[^a-zA-Z0-9._-]/g, '_');
        const uploadPath = `${ownerType}s/${ownerId}/${requirement.code}_${Date.now()}_${safeName}`;
        const { error: uploadError } = await supabase.storage
          .from('documentos')
          .upload(uploadPath, selectedFile, { upsert: true });
        if (uploadError) throw uploadError;
        finalPath = uploadPath;
        finalName = selectedFile.name;
      }

      const payload = {
        requirement_id: requirement.id,
        driver_id: ownerType === 'driver' ? ownerId : null,
        vehicle_id: ownerType === 'vehicle' ? ownerId : null,
        status,
        issue_date: issueDate || null,
        expiration_date: requirement.has_expiration ? expirationDate || null : null,
        clause_verified: requirement.requires_clause_check ? clauseVerified : false,
        document_number: documentNumber.trim() || null,
        file_path: finalPath,
        file_name: finalName,
        notes: notes.trim() || null,
        updated_by: userId,
      };

      if (existingDoc) {
        const { error: updateErr } = await supabase
          .from('compliance_documents')
          .update(payload)
          .eq('id', existingDoc.id);
        if (updateErr) throw updateErr;
        if (selectedFile && filePath && filePath !== finalPath) {
          await removeUnreferencedComplianceFiles([filePath]);
        }
      } else {
        const { error: insertErr } = await supabase
          .from('compliance_documents')
          .insert(payload);
        if (insertErr) throw insertErr;
      }

      await onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al guardar el documento');
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteDoc() {
    if (!existingDoc) return;
    setSaving(true);
    try {
      const oldPath = existingDoc.file_path;
      const { error: delErr } = await supabase
        .from('compliance_documents')
        .delete()
        .eq('id', existingDoc.id);
      if (delErr) throw delErr;
      if (oldPath) {
        await removeUnreferencedComplianceFiles([oldPath]);
      }
      await onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo eliminar');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      eyebrow={ownerLabel}
      title={requirement.name}
      subtitle={requirement.description ?? undefined}
      size="md"
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-5 space-y-4">
        {error && <AlertBanner tone="danger">{error}</AlertBanner>}

        <Field label="Estado del Documento">
          <div className="grid grid-cols-3 gap-2">
            {(['PRESENTADO', 'PENDIENTE', 'RECHAZADO'] as DocStatus[]).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatus(st)}
                className={`h-9 rounded-[4px] font-mono-tech text-[11px] font-semibold border transition cursor-pointer ${
                  status === st
                    ? st === 'PRESENTADO'
                      ? 'bg-[var(--pf-ok)] text-white border-[var(--pf-ok)]'
                      : st === 'RECHAZADO'
                        ? 'bg-[var(--pf-danger)] text-white border-[var(--pf-danger)]'
                        : 'bg-[var(--pf-ink)] text-[var(--pf-surface)] border-[var(--pf-ink)]'
                    : 'bg-[var(--pf-surface)] text-[var(--pf-ink-secondary)] border-[var(--pf-border-strong)] hover:bg-[var(--pf-inset-subtle)]'
                }`}
              >
                {st}
              </button>
            ))}
          </div>
        </Field>

        {requirement.requires_clause_check && (
          <label
            className={`flex items-start gap-3 p-3.5 rounded-[4px] border border-l-[3px] cursor-pointer transition ${
              clauseVerified
                ? 'bg-[var(--pf-ok-soft)] border-[var(--pf-ok-border)] border-l-[var(--pf-ok)]'
                : 'bg-[var(--pf-warn-soft)] border-[var(--pf-warn-border)] border-l-[var(--pf-warn)]'
            }`}
          >
            <input
              type="checkbox"
              checked={clauseVerified}
              onChange={(e) => setClauseVerified(e.target.checked)}
              className="mt-0.5 w-4 h-4 accent-[var(--pf-ok)] shrink-0"
            />
            <div className="text-xs">
              <div
                className={`font-bold flex items-center gap-1.5 ${
                  clauseVerified ? 'text-[var(--pf-ok)]' : 'text-[var(--pf-warn)]'
                }`}
              >
                {clauseVerified ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                ) : (
                  <ShieldAlert className="w-4 h-4 shrink-0" />
                )}
                <span>
                  {requirement.clause_label ||
                    'Cláusula de no repetición a favor de Interprovincial verificada'}
                </span>
              </div>
              <p className="text-[var(--pf-ink-secondary)] mt-0.5 leading-snug">
                Si no está tildado, el chofer seguirá figurando como NO APTO aunque haya entregado la póliza.
              </p>
            </div>
          </label>
        )}

        {requirement.has_expiration && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Fecha de Vencimiento *">
              <TextInput
                type="date"
                mono
                value={expirationDate}
                onChange={(e) => setExpirationDate(e.target.value)}
              />
            </Field>
            <Field label="Fecha de Emisión (opcional)">
              <TextInput
                type="date"
                mono
                value={issueDate}
                onChange={(e) => setIssueDate(e.target.value)}
              />
            </Field>
          </div>
        )}

        <Field label="N° de Póliza / Habilitación / Comprobante (opcional)">
          <TextInput
            type="text"
            mono
            value={documentNumber}
            onChange={(e) => setDocumentNumber(e.target.value)}
            placeholder="Ej. Póliza #88412 / SENASA #10294"
          />
        </Field>

        <Field label="Adjuntar Foto o PDF (desde celular o PC)">
          {filePath && !selectedFile && (
            <div className="mb-2 flex items-center justify-between gap-2 p-2.5 rounded-[4px] bg-[var(--pf-inset-subtle)] border border-[var(--pf-border)]">
              <div className="flex items-center gap-2 min-w-0">
                <FileText className="w-4 h-4 text-[var(--pf-info)] shrink-0" />
                <span className="text-xs font-medium text-[var(--pf-ink)] truncate">
                  {fileName || 'Archivo adjunto'}
                </span>
              </div>
              <Button
                variant="secondary"
                size="sm"
                onClick={handleOpenExisting}
                disabled={openingFile}
              >
                <ExternalLink className="w-3.5 h-3.5" />
                {openingFile ? 'Abriendo...' : 'Ver'}
              </Button>
            </div>
          )}

          <FileDropzone
            accept="image/*,application/pdf"
            onChange={handleFileChange}
            title={
              selectedFile
                ? `Listo para subir: ${selectedFile.name}`
                : 'Tocá para sacar foto o elegir PDF / imagen (máx. 10 MB)'
            }
          />
        </Field>

        <Field label="Observaciones">
          <TextArea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Ej. Pagado hasta fin de mes, falta recibo..."
          />
        </Field>

        <ModalFooter
          leftSlot={
            existingDoc ? (
              <Button
                variant="danger-ghost"
                size="md"
                onClick={handleDeleteDoc}
                disabled={saving}
              >
                <Trash2 className="w-3.5 h-3.5" />
                Limpiar
              </Button>
            ) : undefined
          }
        >
          <Button variant="tertiary" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" variant="primary" disabled={saving}>
            {saving ? 'Guardando...' : 'Guardar'}
          </Button>
        </ModalFooter>
      </form>
    </Modal>
  );
}
