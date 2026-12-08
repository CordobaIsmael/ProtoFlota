import { useState, type ChangeEvent, type FormEvent } from 'react';
import { X, Upload, ExternalLink, ShieldAlert, CheckCircle2, FileText, Trash2 } from 'lucide-react';
import {
  supabase,
  getSignedDocumentUrl,
  validateUploadFile,
  removeUnreferencedComplianceFiles,
} from '../lib/supabase';
import type { ComplianceDocument, DocStatus, DocumentRequirement } from '../types/fleet';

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
    <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="bg-white w-full sm:max-w-lg rounded-t-3xl sm:rounded-2xl max-h-[92vh] overflow-y-auto shadow-2xl">
        <div className="sticky top-0 bg-white border-b border-slate-100 px-5 py-4 flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold text-sky-600 uppercase tracking-wide">{ownerLabel}</p>
            <h3 className="text-lg font-bold text-slate-900">{requirement.name}</h3>
            {requirement.description && (
              <p className="text-xs text-slate-500 mt-0.5">{requirement.description}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl hover:bg-slate-100 text-slate-500"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {error && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm">
              {error}
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-600 uppercase mb-1.5">
              Estado del Documento
            </label>
            <div className="grid grid-cols-3 gap-2">
              {(['PRESENTADO', 'PENDIENTE', 'RECHAZADO'] as DocStatus[]).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatus(st)}
                  className={`py-2.5 rounded-xl text-xs font-bold border transition ${
                    status === st
                      ? st === 'PRESENTADO'
                        ? 'bg-emerald-600 text-white border-emerald-600'
                        : st === 'RECHAZADO'
                          ? 'bg-rose-600 text-white border-rose-600'
                          : 'bg-slate-800 text-white border-slate-800'
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
          </div>

          {requirement.requires_clause_check && (
            <label
              className={`flex items-start gap-3 p-3.5 rounded-xl border-2 cursor-pointer transition ${
                clauseVerified
                  ? 'bg-emerald-50 border-emerald-400 text-emerald-950'
                  : 'bg-amber-50 border-amber-400 text-amber-950'
              }`}
            >
              <input
                type="checkbox"
                checked={clauseVerified}
                onChange={(e) => setClauseVerified(e.target.checked)}
                className="mt-0.5 w-5 h-5 rounded accent-emerald-600 shrink-0"
              />
              <div className="text-sm">
                <div className="font-bold flex items-center gap-1.5">
                  {clauseVerified ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  ) : (
                    <ShieldAlert className="w-4 h-4 text-amber-600" />
                  )}
                  <span>
                    {requirement.clause_label ||
                      'Cláusula de no repetición a favor de Interprovincial verificada'}
                  </span>
                </div>
                <p className="text-xs opacity-80 mt-0.5">
                  Si no está tildado, el chofer seguirá figurando como NO APTO aunque haya entregado la póliza.
                </p>
              </div>
            </label>
          )}

          {requirement.has_expiration && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 uppercase mb-1">
                  Fecha de Vencimiento *
                </label>
                <input
                  type="date"
                  value={expirationDate}
                  onChange={(e) => setExpirationDate(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 uppercase mb-1">
                  Fecha de Emisión (opcional)
                </label>
                <input
                  type="date"
                  value={issueDate}
                  onChange={(e) => setIssueDate(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500"
                />
              </div>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-600 uppercase mb-1">
              N° de Póliza / Habilitación / Comprobante (opcional)
            </label>
            <input
              type="text"
              value={documentNumber}
              onChange={(e) => setDocumentNumber(e.target.value)}
              placeholder="Ej. Póliza #88412 / SENASA #10294"
              className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 uppercase mb-1.5">
              Adjuntar Foto o PDF (desde celular o PC)
            </label>

            {filePath && !selectedFile && (
              <div className="mb-2 flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                <div className="flex items-center gap-2 min-w-0">
                  <FileText className="w-4 h-4 text-sky-600 shrink-0" />
                  <span className="text-xs font-medium text-slate-700 truncate">
                    {fileName || 'Archivo adjunto'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleOpenExisting}
                  disabled={openingFile}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-100 text-sky-800 text-xs font-semibold shrink-0 hover:bg-sky-200"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  {openingFile ? 'Abriendo...' : 'Ver'}
                </button>
              </div>
            )}

            <label className="flex flex-col items-center justify-center gap-1.5 p-4 border-2 border-dashed border-slate-300 rounded-xl cursor-pointer hover:border-sky-400 hover:bg-sky-50/40 transition">
              <Upload className="w-5 h-5 text-slate-400" />
              <span className="text-xs font-semibold text-slate-700 text-center">
                {selectedFile
                  ? `Listo para subir: ${selectedFile.name}`
                  : 'Tocá para sacar foto o elegir PDF / imagen (máx. 10 MB)'}
              </span>
              <input
                type="file"
                accept="image/*,application/pdf"
                onChange={handleFileChange}
                className="hidden"
              />
            </label>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 uppercase mb-1">
              Observaciones
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Ej. Pagado hasta fin de mes, falta recibo..."
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500"
            />
          </div>

          <div className="flex items-center justify-between gap-2 pt-2">
            {existingDoc ? (
              <button
                type="button"
                onClick={handleDeleteDoc}
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl text-rose-600 hover:bg-rose-50 text-xs font-semibold"
              >
                <Trash2 className="w-4 h-4" />
                Limpiar
              </button>
            ) : (
              <div />
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2.5 rounded-xl border border-slate-200 text-slate-600 text-sm font-semibold hover:bg-slate-50"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2.5 rounded-xl bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800 disabled:opacity-60"
              >
                {saving ? 'Guardando...' : 'Guardar'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
