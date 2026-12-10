import { useMemo, useState, type FormEvent } from 'react';
import {
  CheckSquare,
  FileUp,
  Layers,
  Loader2,
  ShieldCheck,
  Square,
  Upload,
} from 'lucide-react';
import { companyLabel } from '../lib/compliance';
import {
  formatFileSize,
  prepareUploadFile,
  removeUnreferencedComplianceFiles,
  supabase,
} from '../lib/supabase';
import type { CompanyName, DocumentRequirement, Driver, EntityType, Vehicle } from '../types/fleet';
import {
  AlertBanner,
  Button,
  ChoiceOption,
  Field,
  FileDropzone,
  MetaTag,
  Modal,
  ModalFooter,
  SelectInput,
  TextInput,
} from './ui';

interface BulkUploadModalProps {
  drivers: Driver[];
  vehicles: Vehicle[];
  requirements: DocumentRequirement[];
  userId: string;
  initialEntityType?: EntityType;
  initialCompany?: 'ALL' | CompanyName;
  onClose: () => void;
  onSaved: () => Promise<void>;
}

export function BulkUploadModal({
  drivers,
  vehicles,
  requirements,
  userId,
  initialEntityType = 'DRIVER',
  initialCompany = 'ALL',
  onClose,
  onSaved,
}: BulkUploadModalProps) {
  const [companyFilter, setCompanyFilter] = useState<'ALL' | CompanyName>(initialCompany);
  const [entityType, setEntityType] = useState<EntityType>(initialEntityType);
  const [requirementId, setRequirementId] = useState<string>('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [expirationDate, setExpirationDate] = useState('');
  const [issueDate, setIssueDate] = useState('');
  const [documentNumber, setDocumentNumber] = useState('');
  const [clauseVerified, setClauseVerified] = useState(false);
  const [notes, setNotes] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [readingFile, setReadingFile] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const [fileInputKey, setFileInputKey] = useState(0);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Requirements available for chosen entity type
  const availableRequirements = useMemo(
    () =>
      requirements
        .filter((r) => r.is_active && r.entity_type === entityType)
        .sort((a, b) => a.sort_order - b.sort_order),
    [requirements, entityType]
  );

  // Pick a smart default requirement when entityType changes
  const activeRequirement = useMemo(() => {
    const found = availableRequirements.find((r) => r.id === requirementId);
    if (found) return found;
    // Prefer monthly/common bulk docs like F.931 or Seguro
    const preferred = availableRequirements.find(
      (r) =>
        r.code === 'DRV_F931' ||
        r.code === 'TRC_SEGURO' ||
        r.code === 'SMI_SEGURO' ||
        r.code === 'CHS_SEGURO'
    );
    return preferred ?? availableRequirements[0] ?? null;
  }, [availableRequirements, requirementId]);

  // Entities eligible for the chosen requirement
  const eligibleEntities = useMemo(() => {
    if (!activeRequirement) return [];

    if (entityType === 'DRIVER') {
      return drivers
        .filter((d) => {
          if (d.onboarding_status === 'BAJA') return false;
          if (companyFilter !== 'ALL' && d.company !== companyFilter) return false;
          if (
            activeRequirement.applies_to_employment !== 'ALL' &&
            activeRequirement.applies_to_employment !== d.employment_type
          ) {
            return false;
          }
          if (
            activeRequirement.applies_to_scope !== 'ALL' &&
            d.operation_scope !== 'AMBOS' &&
            activeRequirement.applies_to_scope !== d.operation_scope
          ) {
            return false;
          }
          return true;
        })
        .map((d) => ({
          id: d.id,
          title: d.full_name,
          subtitle: `${companyLabel(d.company)} · DNI ${d.dni} · ${d.employment_type === 'PROPIO' ? 'Propio (F.931)' : 'Tercero / Mono'}`,
          badge: d.onboarding_status === 'EN_ALTA' ? 'EN ALTA' : undefined,
        }));
    }

    return vehicles
      .filter((v) => {
        if (v.status === 'BAJA' || v.asset_type !== entityType) return false;
        if (companyFilter !== 'ALL' && v.company !== companyFilter) return false;
        if (
          activeRequirement.applies_to_ownership !== 'ALL' &&
          activeRequirement.applies_to_ownership !== v.ownership
        ) {
          return false;
        }
        if (
          activeRequirement.applies_to_scope !== 'ALL' &&
          v.operation_scope !== 'AMBOS' &&
          activeRequirement.applies_to_scope !== v.operation_scope
        ) {
          return false;
        }
        if (activeRequirement.requires_senasa_flag && !v.has_senasa) {
          return false;
        }
        return true;
      })
      .map((v) => ({
        id: v.id,
        title: `${v.plate}${v.internal_code ? ` (${v.internal_code})` : ''}`,
        subtitle: `${companyLabel(v.company)} · ${[v.brand, v.model].filter(Boolean).join(' ') || v.asset_type} · ${v.ownership}`,
        badge: v.has_senasa ? 'SENASA' : undefined,
      }));
  }, [entityType, activeRequirement, drivers, vehicles, companyFilter]);

  function handleSwitchEntity(next: EntityType) {
    setEntityType(next);
    setRequirementId('');
    setSelectedIds(new Set());
    setClauseVerified(false);
    setError(null);
    setSuccessMsg(null);
  }

  function handleSelectRequirement(nextId: string) {
    setRequirementId(nextId);
    setSelectedIds(new Set());
    setClauseVerified(false);
    setError(null);
    setSuccessMsg(null);
  }

  function toggleOne(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleAll() {
    if (selectedIds.size === eligibleEntities.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(eligibleEntities.map((e) => e.id)));
    }
  }

  async function handleFileSelected(picked: File) {
    setFileError(null);
    setError(null);
    setReadingFile(true);
    try {
      const prepared = await prepareUploadFile(picked, 10);
      if (!prepared.ok) {
        setFile(null);
        setFileError(prepared.error);
        return;
      }
      setFile(prepared.file);
    } finally {
      setReadingFile(false);
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);

    if (!activeRequirement) {
      setError('Seleccioná un documento.');
      return;
    }
    if (selectedIds.size === 0) {
      setError('Tildá al menos un chofer o unidad para aplicar esta carga.');
      return;
    }
    if (activeRequirement.has_expiration && !expirationDate) {
      setError('Ingresá la fecha de vencimiento.');
      return;
    }

    setSaving(true);
    let uploadedPath: string | null = null;
    let dbWritten = false;
    try {
      // Upload file ONCE into shared bulk folder so all selected entities share the same clean file
      let uploadedName: string | null = null;

      if (file) {
        const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
        uploadedPath = `bulk/${activeRequirement.code}_${Date.now()}_${safeName}`;
        uploadedName = file.name;
        const { error: uploadErr } = await supabase.storage
          .from('documentos')
          .upload(uploadedPath, file, {
            upsert: true,
            contentType: file.type,
          });
        if (uploadErr) {
          uploadedPath = null;
          throw uploadErr;
        }
      }

      const ids = Array.from(selectedIds);
      const isDriver = entityType === 'DRIVER';

      // Fetch existing docs for this requirement + target IDs to update cleanly
      const existingQuery = supabase
        .from('compliance_documents')
        .select('id, driver_id, vehicle_id, file_path, file_name')
        .eq('requirement_id', activeRequirement.id);

      const { data: existingRows, error: fetchErr } = isDriver
        ? await existingQuery.in('driver_id', ids)
        : await existingQuery.in('vehicle_id', ids);

      if (fetchErr) throw fetchErr;

      const existingMap = new Map<string, { id: string; file_path: string | null; file_name: string | null }>();
      for (const row of existingRows || []) {
        const ownerKey = isDriver ? row.driver_id : row.vehicle_id;
        if (ownerKey) {
          existingMap.set(ownerKey, {
            id: row.id,
            file_path: row.file_path,
            file_name: row.file_name,
          });
        }
      }

      // Apply updates and inserts in parallel batches
      const toInsert: Record<string, unknown>[] = [];
      const updatePromises: Array<PromiseLike<{ error: { message: string } | null }>> = [];
      const replacedOldPaths: string[] = [];

      for (const targetId of ids) {
        const prev = existingMap.get(targetId);
        const finalPath = uploadedPath ?? prev?.file_path ?? null;
        const finalName = uploadedName ?? prev?.file_name ?? null;

        if (uploadedPath && prev?.file_path && prev.file_path !== uploadedPath) {
          replacedOldPaths.push(prev.file_path);
        }

        const basePayload = {
          requirement_id: activeRequirement.id,
          driver_id: isDriver ? targetId : null,
          vehicle_id: isDriver ? null : targetId,
          status: 'PRESENTADO',
          issue_date: issueDate || null,
          expiration_date: activeRequirement.has_expiration ? expirationDate || null : null,
          clause_verified: activeRequirement.requires_clause_check ? clauseVerified : false,
          document_number: documentNumber.trim() || null,
          file_path: finalPath,
          file_name: finalName,
          notes: notes.trim() || null,
          updated_by: userId,
        };

        if (prev) {
          updatePromises.push(
            supabase.from('compliance_documents').update(basePayload).eq('id', prev.id)
          );
        } else {
          toInsert.push(basePayload);
        }
      }

      if (toInsert.length > 0) {
        const { error: insErr } = await supabase.from('compliance_documents').insert(toInsert);
        if (insErr) throw insErr;
        dbWritten = true;
      }

      if (updatePromises.length > 0) {
        const updateResults = await Promise.all(updatePromises);
        const failedUpdates = updateResults.filter((r) => r.error);
        if (failedUpdates.length < updateResults.length) {
          dbWritten = true;
        }
        if (failedUpdates.length > 0) {
          throw new Error(
            `Fallaron ${failedUpdates.length} de ${updateResults.length} actualizaciones: ${failedUpdates[0].error?.message}`
          );
        }
      }

      if (replacedOldPaths.length > 0) {
        await removeUnreferencedComplianceFiles(replacedOldPaths);
      }

      await onSaved();
      setSuccessMsg(
        `¡Listo! Se actualizó "${activeRequirement.name}" en ${ids.length} ${
          isDriver ? 'chofer(es)' : 'unidad(es)'
        } al mismo tiempo.`
      );
      setFile(null);
      setFileInputKey((k) => k + 1);
    } catch (err) {
      if (uploadedPath && !dbWritten) {
        await supabase.storage.from('documentos').remove([uploadedPath]).catch(() => {});
      }
      setError(err instanceof Error ? err.message : 'Error al aplicar la carga masiva.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      eyebrow="Renovación en Lote"
      title="Carga Masiva Mensual"
      subtitle="Subí 1 solo PDF (F.931 o Seguro de Flota) y aplicá a múltiples legajos en simultáneo."
      icon={<Layers className="w-4 h-4 text-[#e69422]" />}
      size="lg"
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-5 space-y-4">
        {error && <AlertBanner tone="danger">{error}</AlertBanner>}

        {successMsg && <AlertBanner tone="ok">{successMsg}</AlertBanner>}

        <Field label="Empresa (ej. F.931 de Interprovincial vs. Otapeya)">
          <div className="grid grid-cols-3 gap-1.5">
            {(
              [
                ['ALL', 'Todas'],
                ['INTERPROVINCIAL', 'Interprovincial'],
                ['OTAPEYA', 'Otapeya'],
              ] as const
            ).map(([val, label]) => (
              <ChoiceOption
                key={val}
                active={companyFilter === val}
                onClick={() => {
                  setCompanyFilter(val);
                  setSelectedIds(new Set());
                }}
              >
                {label}
              </ChoiceOption>
            ))}
          </div>
        </Field>

        <Field label="1. ¿A qué grupo querés aplicar el documento?">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
            {(
              [
                ['DRIVER', 'Choferes'],
                ['TRACTOR', 'Tractores'],
                ['SEMI', 'Semis'],
                ['CHASIS', 'Chasis Local'],
              ] as const
            ).map(([val, label]) => (
              <ChoiceOption
                key={val}
                active={entityType === val}
                onClick={() => handleSwitchEntity(val)}
              >
                {label}
              </ChoiceOption>
            ))}
          </div>
        </Field>

        <Field label="2. Documento a renovar masivamente">
          <SelectInput
            value={activeRequirement?.id ?? ''}
            onChange={(e) => handleSelectRequirement(e.target.value)}
          >
            {availableRequirements.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
                {r.applies_to_employment !== 'ALL' ? ` (Solo ${r.applies_to_employment})` : ''}
              </option>
            ))}
          </SelectInput>
        </Field>

        <Field
          label={`3. Destinatarios (${selectedIds.size}/${eligibleEntities.length})`}
          rightSlot={
            eligibleEntities.length > 0 ? (
              <button
                type="button"
                onClick={toggleAll}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--pf-accent)] hover:underline cursor-pointer"
              >
                {selectedIds.size === eligibleEntities.length ? (
                  <>
                    <CheckSquare className="w-3.5 h-3.5" />
                    Desmarcar todos
                  </>
                ) : (
                  <>
                    <Square className="w-3.5 h-3.5" />
                    Seleccionar todos
                  </>
                )}
              </button>
            ) : undefined
          }
        >
          {eligibleEntities.length === 0 ? (
            <div className="p-4 rounded-[4px] bg-[var(--pf-inset-subtle)] border border-dashed border-[var(--pf-border-strong)] text-xs text-[var(--pf-ink-muted)] text-center">
              No hay {entityType === 'DRIVER' ? 'choferes' : 'unidades'} elegibles para este documento.
            </div>
          ) : (
            <div className="max-h-44 overflow-y-auto rounded-[4px] border border-[var(--pf-border)] divide-y divide-[var(--pf-divider)]">
              {eligibleEntities.map((ent) => {
                const checked = selectedIds.has(ent.id);
                return (
                  <label
                    key={ent.id}
                    className={`px-3.5 py-2.5 flex items-center justify-between gap-2 cursor-pointer transition ${
                      checked
                        ? 'bg-[var(--pf-accent-soft)]'
                        : 'bg-[var(--pf-surface)] hover:bg-[var(--pf-surface-hover)]'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleOne(ent.id)}
                        className="w-4 h-4 accent-[var(--pf-ink)] shrink-0"
                      />
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-[var(--pf-ink)] truncate">
                          {ent.title}
                        </p>
                        <p className="text-[11px] text-[var(--pf-ink-muted)] truncate">
                          {ent.subtitle}
                        </p>
                      </div>
                    </div>
                    {ent.badge && <MetaTag>{ent.badge}</MetaTag>}
                  </label>
                );
              })}
            </div>
          )}
        </Field>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {activeRequirement?.has_expiration && (
            <Field label="Nuevo Vencimiento *">
              <TextInput
                type="date"
                required
                mono
                value={expirationDate}
                onChange={(e) => setExpirationDate(e.target.value)}
              />
            </Field>
          )}
          <Field label="Fecha de Emisión (opcional)">
            <TextInput
              type="date"
              mono
              value={issueDate}
              onChange={(e) => setIssueDate(e.target.value)}
            />
          </Field>
        </div>

        {activeRequirement?.requires_clause_check && (
          <label className="flex items-start gap-2.5 p-3 rounded-[4px] bg-[var(--pf-warn-soft)] border border-[var(--pf-warn-border)] border-l-[3px] border-l-[var(--pf-warn)] cursor-pointer text-xs">
            <input
              type="checkbox"
              checked={clauseVerified}
              onChange={(e) => setClauseVerified(e.target.checked)}
              className="mt-0.5 w-4 h-4 accent-[var(--pf-ok)] shrink-0"
            />
            <p className="font-semibold text-[var(--pf-warn)] flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 shrink-0" />
              {activeRequirement.clause_label ||
                'Cláusula de no repetición a favor de Interprovincial verificada'}
            </p>
          </label>
        )}

        <Field label="N° de Póliza / Período / Comprobante (opcional)">
          <TextInput
            type="text"
            mono
            value={documentNumber}
            onChange={(e) => setDocumentNumber(e.target.value)}
            placeholder="Ej. F.931 Período 12/2026 o Recibo Flota #441"
          />
        </Field>

        <Field label="4. Archivo PDF o Foto (se adjunta a todos los seleccionados)">
          <FileDropzone
            key={fileInputKey}
            accept="application/pdf,image/*,.pdf,.jpg,.jpeg,.png,.webp"
            onFileSelect={handleFileSelected}
            loading={readingFile}
            ready={Boolean(file)}
            error={fileError}
            icon={
              file ? (
                <FileUp className="w-4 h-4 text-[var(--pf-ok)]" />
              ) : (
                <Upload className="w-4 h-4 text-[var(--pf-ink-muted)]" />
              )
            }
            title={
              file
                ? `Archivo listo: ${file.name} (${formatFileSize(file.size)})`
                : 'Tocá para subir el PDF del F.931 o recibo de seguro (máx. 10 MB)'
            }
            subtitle={
              file
                ? 'Tocá de nuevo para cambiar el archivo'
                : 'Compatible con Google Drive, cámara y archivos del equipo'
            }
          />
        </Field>

        <Field label="Observaciones (opcional)">
          <TextInput
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Ej. Pago al día enviado por estudio contable"
          />
        </Field>

        <ModalFooter>
          <Button variant="tertiary" onClick={onClose}>
            Cerrar
          </Button>
          <Button type="submit" variant="primary" disabled={saving || readingFile || selectedIds.size === 0}>
            {saving ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                Aplicando...
              </>
            ) : (
              <>
                <Layers className="w-3.5 h-3.5" />
                Aplicar a {selectedIds.size} seleccionado(s)
              </>
            )}
          </Button>
        </ModalFooter>
      </form>
    </Modal>
  );
}
