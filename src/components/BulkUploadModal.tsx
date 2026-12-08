import { useMemo, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  CheckSquare,
  FileUp,
  Layers,
  Loader2,
  ShieldCheck,
  Square,
  Upload,
  X,
} from 'lucide-react';
import { companyLabel } from '../lib/compliance';
import { supabase, validateUploadFile } from '../lib/supabase';
import type { CompanyName, DocumentRequirement, Driver, EntityType, Vehicle } from '../types/fleet';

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

  function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    const picked = e.target.files?.[0];
    if (!picked) return;
    const validationError = validateUploadFile(picked, 10);
    if (validationError) {
      setError(validationError);
      e.target.value = '';
      return;
    }
    setError(null);
    setFile(picked);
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
    try {
      // Upload file ONCE into shared bulk folder so all selected entities share the same clean file
      let uploadedPath: string | null = null;
      let uploadedName: string | null = null;

      if (file) {
        const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
        uploadedPath = `bulk/${activeRequirement.code}_${Date.now()}_${safeName}`;
        uploadedName = file.name;
        const { error: uploadErr } = await supabase.storage
          .from('documentos')
          .upload(uploadedPath, file, { upsert: true });
        if (uploadErr) throw uploadErr;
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
      const updatePromises: PromiseLike<unknown>[] = [];

      for (const targetId of ids) {
        const prev = existingMap.get(targetId);
        const finalPath = uploadedPath ?? prev?.file_path ?? null;
        const finalName = uploadedName ?? prev?.file_name ?? null;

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
      }

      if (updatePromises.length > 0) {
        await Promise.all(updatePromises);
      }

      await onSaved();
      setSuccessMsg(
        `¡Listo! Se actualizó "${activeRequirement.name}" en ${ids.length} ${
          isDriver ? 'chofer(es)' : 'unidad(es)'
        } al mismo tiempo.`
      );
      setFile(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al aplicar la carga masiva.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="bg-white w-full sm:max-w-xl rounded-t-3xl sm:rounded-2xl max-h-[94vh] flex flex-col shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="bg-slate-950 text-white px-5 py-4 flex items-start justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/20 border border-emerald-400/30 flex items-center justify-center shrink-0">
              <Layers className="w-5 h-5 text-emerald-400" />
            </div>
            <div>
              <h3 className="font-extrabold text-base leading-tight">Carga Masiva Mensual</h3>
              <p className="text-xs text-slate-300 mt-0.5">
                Subí 1 solo PDF (ej. F.931 o Seguro de Flota) y actualizá múltiples legajos en 1 clic.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl hover:bg-slate-800 text-slate-300"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-5 space-y-4">
          {error && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {successMsg && (
            <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-300 text-emerald-900 text-xs font-semibold flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <span>{successMsg}</span>
            </div>
          )}

          {/* Step 0: Company Filter */}
          <div>
            <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1.5">
              Empresa (ej. F.931 de Interprovincial vs. Otapeya)
            </label>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  ['ALL', 'Todas'],
                  ['INTERPROVINCIAL', 'Interprovincial'],
                  ['OTAPEYA', 'Otapeya'],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => {
                    setCompanyFilter(val);
                    setSelectedIds(new Set());
                  }}
                  className={`py-2 px-2 rounded-xl text-xs font-bold border transition ${
                    companyFilter === val
                      ? val === 'OTAPEYA'
                        ? 'bg-violet-600 text-white border-violet-600'
                        : 'bg-sky-600 text-white border-sky-600'
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* Step 1: Entity Type */}
          <div>
            <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1.5">
              1. ¿A qué grupo querés aplicar el documento?
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
              {(
                [
                  ['DRIVER', 'Choferes'],
                  ['TRACTOR', 'Tractores'],
                  ['SEMI', 'Semis'],
                  ['CHASIS', 'Chasis Local'],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => handleSwitchEntity(val)}
                  className={`py-2 px-2.5 rounded-xl text-xs font-bold border transition ${
                    entityType === val
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* Step 2: Document Requirement */}
          <div>
            <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">
              2. Documento a renovar masivamente
            </label>
            <select
              value={activeRequirement?.id ?? ''}
              onChange={(e) => handleSelectRequirement(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm font-semibold bg-white"
            >
              {availableRequirements.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                  {r.applies_to_employment !== 'ALL' ? ` (Solo ${r.applies_to_employment})` : ''}
                </option>
              ))}
            </select>
          </div>

          {/* Step 3: Select Targets */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-[11px] font-bold text-slate-500 uppercase">
                3. Seleccioná los destinatarios ({selectedIds.size}/{eligibleEntities.length})
              </label>
              {eligibleEntities.length > 0 && (
                <button
                  type="button"
                  onClick={toggleAll}
                  className="inline-flex items-center gap-1 text-xs font-bold text-sky-700 hover:underline"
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
              )}
            </div>

            {eligibleEntities.length === 0 ? (
              <div className="p-4 rounded-xl bg-slate-50 border border-dashed border-slate-300 text-xs text-slate-500 text-center">
                No hay {entityType === 'DRIVER' ? 'choferes' : 'unidades'} elegibles para este documento.
              </div>
            ) : (
              <div className="max-h-44 overflow-y-auto rounded-xl border border-slate-200 divide-y divide-slate-100">
                {eligibleEntities.map((ent) => {
                  const checked = selectedIds.has(ent.id);
                  return (
                    <label
                      key={ent.id}
                      className={`px-3.5 py-2.5 flex items-center justify-between gap-2 cursor-pointer hover:bg-slate-50 ${
                        checked ? 'bg-sky-50/60' : 'bg-white'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleOne(ent.id)}
                          className="w-4 h-4 accent-slate-900 shrink-0"
                        />
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-slate-900 truncate">{ent.title}</p>
                          <p className="text-[11px] text-slate-500 truncate">{ent.subtitle}</p>
                        </div>
                      </div>
                      {ent.badge && (
                        <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-bold shrink-0">
                          {ent.badge}
                        </span>
                      )}
                    </label>
                  );
                })}
              </div>
            )}
          </div>

          {/* Step 4: Expiration, Clause, File */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {activeRequirement?.has_expiration && (
              <div>
                <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">
                  Nuevo Vencimiento *
                </label>
                <input
                  type="date"
                  required
                  value={expirationDate}
                  onChange={(e) => setExpirationDate(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm"
                />
              </div>
            )}
            <div>
              <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">
                Fecha de Emisión (opcional)
              </label>
              <input
                type="date"
                value={issueDate}
                onChange={(e) => setIssueDate(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm"
              />
            </div>
          </div>

          {activeRequirement?.requires_clause_check && (
            <label className="flex items-start gap-2.5 p-3 rounded-xl bg-amber-50 border border-amber-300 cursor-pointer text-xs">
              <input
                type="checkbox"
                checked={clauseVerified}
                onChange={(e) => setClauseVerified(e.target.checked)}
                className="mt-0.5 w-4 h-4 accent-emerald-600 shrink-0"
              />
              <div>
                <p className="font-bold text-amber-950 flex items-center gap-1">
                  <ShieldCheck className="w-4 h-4 text-amber-700" />
                  {activeRequirement.clause_label ||
                    'Cláusula de no repetición a favor de Interprovincial verificada'}
                </p>
              </div>
            </label>
          )}

          <div>
            <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">
              N° de Póliza / Período / Comprobante (opcional)
            </label>
            <input
              type="text"
              value={documentNumber}
              onChange={(e) => setDocumentNumber(e.target.value)}
              placeholder="Ej. F.931 Período 12/2026 o Recibo Flota #441"
              className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1.5">
              4. Archivo PDF o Foto (se adjunta a todos los seleccionados)
            </label>
            <label className="flex flex-col items-center justify-center gap-1.5 p-4 border-2 border-dashed border-slate-300 rounded-xl cursor-pointer hover:border-emerald-400 hover:bg-emerald-50/40 transition">
              {file ? (
                <FileUp className="w-5 h-5 text-emerald-600" />
              ) : (
                <Upload className="w-5 h-5 text-slate-400" />
              )}
              <span className="text-xs font-semibold text-slate-700 text-center">
                {file
                  ? `Archivo listo: ${file.name}`
                  : 'Tocá para subir el PDF del F.931 o recibo de seguro (máx. 10 MB)'}
              </span>
              <input
                type="file"
                accept="application/pdf,image/*"
                onChange={handleFileChange}
                className="hidden"
              />
            </label>
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">
              Observaciones (opcional)
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Ej. Pago al día enviado por estudio contable"
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-600"
            >
              Cerrar
            </button>
            <button
              type="submit"
              disabled={saving || selectedIds.size === 0}
              className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold flex items-center gap-2 disabled:opacity-50"
            >
              {saving ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Aplicando...
                </>
              ) : (
                <>
                  <Layers className="w-4 h-4" />
                  Aplicar a {selectedIds.size} seleccionado(s)
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
