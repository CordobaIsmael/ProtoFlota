import { useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  ClipboardList,
  Copy,
  Edit3,
  ExternalLink,
  FileStack,
  FileText,
  History,
  Layers,
  MessageCircle,
  Phone,
  Plus,
  Search,
  ShieldAlert,
  Trash2,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import type { PdfBundleInitialSelection } from './PdfBundleModal';
import {
  buildDriverWhatsAppMessage,
  cleanWhatsAppPhone,
  companyBadgeStyle,
  companyLabel,
  evaluateDriver,
  formatDateAr,
  getWhatsAppUrl,
  statusBadgeStyle,
  statusLabel,
} from '../lib/compliance';
import { getSignedWorkOrderUrl, removeUnreferencedComplianceFiles, supabase } from '../lib/supabase';
import type {
  CompanyName,
  ComplianceDocument,
  DocumentRequirement,
  Driver,
  EmploymentType,
  EvaluatedItem,
  OnboardingStatus,
  OperationScope,
  WhatsAppLog,
  WorkOrder,
} from '../types/fleet';
import { DocumentModal } from './DocumentModal';

interface DriversTabProps {
  drivers: Driver[];
  requirements: DocumentRequirement[];
  documents: ComplianceDocument[];
  whatsappLogs: WhatsAppLog[];
  workOrders: WorkOrder[];
  userId: string;
  defaultCompany: CompanyName;
  selectedDriverId: string | null;
  initialFilter?: string;
  onSelectDriver: (id: string | null) => void;
  onOpenPdfBundle: (sel: PdfBundleInitialSelection) => void;
  onOpenBulkUpload: () => void;
  onReload: () => Promise<void>;
}

export function DriversTab({
  drivers,
  requirements,
  documents,
  whatsappLogs,
  workOrders,
  userId,
  defaultCompany,
  selectedDriverId,
  initialFilter,
  onSelectDriver,
  onOpenPdfBundle,
  onOpenBulkUpload,
  onReload,
}: DriversTabProps) {
  const [filter, setFilter] = useState<string>(initialFilter || 'ALL');
  const [search, setSearch] = useState('');
  const [showDriverModal, setShowDriverModal] = useState(false);
  const [editingDriver, setEditingDriver] = useState<Driver | null>(null);
  const [activeDocEdit, setActiveDocEdit] = useState<{
    driver: Driver;
    item: EvaluatedItem;
  } | null>(null);
  const [copiedMsg, setCopiedMsg] = useState(false);
  const [quickPhone, setQuickPhone] = useState('');
  const [savingQuickPhone, setSavingQuickPhone] = useState(false);

  // Form state
  const [company, setCompany] = useState<CompanyName>(defaultCompany);
  const [fullName, setFullName] = useState('');
  const [dni, setDni] = useState('');
  const [cuilCuit, setCuilCuit] = useState('');
  const [phoneWhatsapp, setPhoneWhatsapp] = useState('');
  const [employmentType, setEmploymentType] = useState<EmploymentType>('TERCERO');
  const [operationScope, setOperationScope] = useState<OperationScope>('LARGA_DISTANCIA');
  const [licenseCategory, setLicenseCategory] = useState('E1 Interjurisdiccional');
  const [onboardingStatus, setOnboardingStatus] = useState<OnboardingStatus>('EN_ALTA');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  function openNewDriver() {
    setEditingDriver(null);
    setCompany(defaultCompany);
    setFullName('');
    setDni('');
    setCuilCuit('');
    setPhoneWhatsapp('');
    setEmploymentType('TERCERO');
    setOperationScope('LARGA_DISTANCIA');
    setLicenseCategory('E1 Interjurisdiccional');
    setOnboardingStatus('EN_ALTA');
    setNotes('');
    setFormError(null);
    setShowDriverModal(true);
  }

  function openEditDriver(d: Driver) {
    setEditingDriver(d);
    setCompany(d.company ?? 'INTERPROVINCIAL');
    setFullName(d.full_name);
    setDni(d.dni);
    setCuilCuit(d.cuil_cuit ?? '');
    setPhoneWhatsapp(d.phone_whatsapp ?? '');
    setEmploymentType(d.employment_type);
    setOperationScope(d.operation_scope);
    setLicenseCategory(d.license_category ?? '');
    setOnboardingStatus(d.onboarding_status);
    setNotes(d.notes ?? '');
    setFormError(null);
    setShowDriverModal(true);
  }

  async function handleSaveDriver(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    const normalizedPhone = cleanWhatsAppPhone(phoneWhatsapp);
    if (!normalizedPhone || normalizedPhone.length < 10) {
      setFormError('Ingresá un número de WhatsApp válido (con código de área, ej. 291 516-1388).');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        company,
        full_name: fullName.trim(),
        dni: dni.trim().replace(/\./g, ''),
        cuil_cuit: cuilCuit.trim() || null,
        phone_whatsapp: normalizedPhone,
        employment_type: employmentType,
        operation_scope: operationScope,
        license_category: licenseCategory.trim() || null,
        onboarding_status: onboardingStatus,
        notes: notes.trim() || null,
      };

      if (editingDriver) {
        const { error } = await supabase
          .from('drivers')
          .update(payload)
          .eq('id', editingDriver.id);
        if (error) throw error;
      } else {
        const { data, error } = await supabase
          .from('drivers')
          .insert(payload)
          .select()
          .single();
        if (error) throw error;
        if (data) onSelectDriver(data.id);
      }

      setShowDriverModal(false);
      await onReload();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Error al guardar el chofer');
    } finally {
      setSaving(false);
    }
  }

  async function handleSendWhatsApp(
    driver: Driver,
    text: string,
    pendingCount: number,
    overridePhone?: string
  ) {
    const phoneToUse = cleanWhatsAppPhone(overridePhone ?? driver.phone_whatsapp);
    if (!phoneToUse || phoneToUse.length < 10) {
      // Open driver detail or edit modal so user can enter WhatsApp number first
      if (selectedDriverId !== driver.id) {
        onSelectDriver(driver.id);
      } else {
        openEditDriver(driver);
      }
      return;
    }

    const url = getWhatsAppUrl(phoneToUse, text);
    window.open(url, '_blank', 'noopener,noreferrer');

    await supabase.from('whatsapp_logs').insert({
      driver_id: driver.id,
      message_text: text,
      missing_count: pendingCount,
      sent_by: userId,
    });
    await onReload();
  }

  async function handleSaveQuickPhoneAndSend(
    driver: Driver,
    text: string,
    pendingCount: number,
    openChatAfter: boolean
  ) {
    const normalized = cleanWhatsAppPhone(quickPhone);
    if (!normalized || normalized.length < 10) {
      alert('Ingresá un número de WhatsApp válido con código de área (ej. 291 516-1388).');
      return;
    }
    setSavingQuickPhone(true);
    try {
      const { error } = await supabase
        .from('drivers')
        .update({ phone_whatsapp: normalized })
        .eq('id', driver.id);
      if (error) throw error;
      setQuickPhone('');
      await onReload();
      if (openChatAfter) {
        await handleSendWhatsApp({ ...driver, phone_whatsapp: normalized }, text, pendingCount, normalized);
      }
    } finally {
      setSavingQuickPhone(false);
    }
  }

  async function handlePromoteActive(driver: Driver) {
    await supabase
      .from('drivers')
      .update({ onboarding_status: 'ACTIVO' })
      .eq('id', driver.id);
    await onReload();
  }

  async function handleDeleteDriver(driver: Driver) {
    if (!confirm(`¿Eliminar a ${driver.full_name} y toda su documentación?`)) return;
    const orphanPaths = documents
      .filter((d) => d.driver_id === driver.id && d.file_path)
      .map((d) => d.file_path);
    const { error } = await supabase.from('drivers').delete().eq('id', driver.id);
    if (error) {
      alert(`No se pudo eliminar el chofer: ${error.message}`);
      return;
    }
    await removeUnreferencedComplianceFiles(orphanPaths);
    onSelectDriver(null);
    await onReload();
  }

  const selectedDriver = selectedDriverId
    ? drivers.find((d) => d.id === selectedDriverId) ?? null
    : null;

  function renderDriverModal() {
    return (
      <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
        <div className="bg-white w-full sm:max-w-lg rounded-t-3xl sm:rounded-2xl max-h-[92vh] overflow-y-auto shadow-2xl">
          <div className="sticky top-0 bg-white px-5 py-4 border-b border-slate-100 flex items-center justify-between">
            <h3 className="font-bold text-slate-900">
              {editingDriver ? `Editar a ${editingDriver.full_name}` : 'Alta de Nuevo Chofer'}
            </h3>
            <button
              type="button"
              onClick={() => setShowDriverModal(false)}
              className="p-1.5 rounded-lg hover:bg-slate-100"
            >
              <X className="w-5 h-5 text-slate-500" />
            </button>
          </div>

          <form onSubmit={handleSaveDriver} className="p-5 space-y-4">
            {formError && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm">
                {formError}
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-600 uppercase mb-1">
                Empresa *
              </label>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    ['INTERPROVINCIAL', 'Interprovincial'],
                    ['OTAPEYA', 'Otapeya'],
                  ] as const
                ).map(([val, lbl]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setCompany(val)}
                    className={`py-2 rounded-xl text-xs font-bold border transition ${
                      company === val
                        ? val === 'OTAPEYA'
                          ? 'bg-violet-600 text-white border-violet-600'
                          : 'bg-sky-600 text-white border-sky-600'
                        : 'bg-white text-slate-600 border-slate-200'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 uppercase mb-1">
                Nombre y Apellido *
              </label>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Ej. Lucas Fernández"
                className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 uppercase mb-1">
                  DNI *
                </label>
                <input
                  type="text"
                  required
                  value={dni}
                  onChange={(e) => setDni(e.target.value)}
                  placeholder="35123456"
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 uppercase mb-1">
                  CUIL / CUIT
                </label>
                <input
                  type="text"
                  value={cuilCuit}
                  onChange={(e) => setCuilCuit(e.target.value)}
                  placeholder="20-35123456-2"
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 uppercase mb-1">
                Número de WhatsApp *
              </label>
              <input
                type="tel"
                required
                value={phoneWhatsapp}
                onChange={(e) => setPhoneWhatsapp(e.target.value)}
                placeholder="Ej. 291 516-1388 o 5492915161388"
                className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm font-semibold"
              />
              <p className="text-[11px] text-slate-500 mt-1">
                {cleanWhatsAppPhone(phoneWhatsapp).length >= 10
                  ? `Se abrirá directo en WhatsApp: +${cleanWhatsAppPhone(phoneWhatsapp)}`
                  : 'Escribilo con código de área (ej. 291 516-1388). El 549 de Argentina se agrega automáticamente.'}
              </p>
            </div>

            <div className="p-3.5 rounded-xl bg-sky-50 border border-sky-200 space-y-2">
              <label className="block text-xs font-bold text-sky-950 uppercase">
                Modalidad (define el checklist automático) *
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setEmploymentType('PROPIO')}
                  className={`p-2.5 rounded-xl text-left border text-xs transition ${
                    employmentType === 'PROPIO'
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-700 border-slate-200'
                  }`}
                >
                  <p className="font-bold">PROPIO (Nómina)</p>
                  <p className="text-[11px] opacity-80">Exige F.931 mensual</p>
                </button>
                <button
                  type="button"
                  onClick={() => setEmploymentType('TERCERO')}
                  className={`p-2.5 rounded-xl text-left border text-xs transition ${
                    employmentType === 'TERCERO'
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-700 border-slate-200'
                  }`}
                >
                  <p className="font-bold">TERCERO / Fletero</p>
                  <p className="text-[11px] opacity-80">Acc. Pers. + Cláusula + RI/Mono</p>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 uppercase mb-1">
                  Estado de Alta
                </label>
                <select
                  value={onboardingStatus}
                  onChange={(e) => setOnboardingStatus(e.target.value as OnboardingStatus)}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm bg-white"
                >
                  <option value="EN_ALTA">En Alta (Nuevo chofer)</option>
                  <option value="ACTIVO">Activo</option>
                  <option value="SUSPENDIDO">Suspendido</option>
                  <option value="BAJA">Baja</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 uppercase mb-1">
                  Operación
                </label>
                <select
                  value={operationScope}
                  onChange={(e) => setOperationScope(e.target.value as OperationScope)}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm bg-white"
                >
                  <option value="LARGA_DISTANCIA">Larga Distancia</option>
                  <option value="LOCAL">Distribución Local</option>
                  <option value="AMBOS">Ambos</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 uppercase mb-1">
                Categoría de Carnet
              </label>
              <input
                type="text"
                value={licenseCategory}
                onChange={(e) => setLicenseCategory(e.target.value)}
                placeholder="Ej. E1 Interjurisdiccional / C2 Local"
                className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 uppercase mb-1">
                Notas
              </label>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowDriverModal(false)}
                className="px-4 py-2.5 rounded-xl border border-slate-200 text-sm font-semibold text-slate-600"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2.5 rounded-xl bg-slate-900 text-white text-sm font-semibold disabled:opacity-60"
              >
                {saving ? 'Guardando...' : editingDriver ? 'Guardar Cambios' : 'Crear Chofer'}
              </button>
            </div>
          </form>
        </div>
      </div>
    );
  }

  // Detail View
  if (selectedDriver) {
    const ev = evaluateDriver(selectedDriver, requirements, documents);
    const wa = buildDriverWhatsAppMessage(selectedDriver, ev);
    const driverLogs = whatsappLogs
      .filter((l) => l.driver_id === selectedDriver.id)
      .sort((a, b) => b.sent_at.localeCompare(a.sent_at));
    const driverOts = workOrders.filter((ot) => ot.driver_id === selectedDriver.id);
    const missingClause = ev.items.find((i) => i.status === 'SIN_CLAUSULA');

    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => onSelectDriver(null)}
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-700 hover:text-slate-950"
          >
            <ArrowLeft className="w-4 h-4" />
            Volver a Choferes
          </button>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => onOpenPdfBundle({ driverId: selectedDriver.id })}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-xs font-bold text-white"
            >
              <FileStack className="w-3.5 h-3.5" />
              PDF Legajo
            </button>
            <button
              type="button"
              onClick={() => openEditDriver(selectedDriver)}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Edit3 className="w-3.5 h-3.5" />
              Editar
            </button>
            <button
              type="button"
              onClick={() => handleDeleteDriver(selectedDriver)}
              className="p-2 rounded-xl bg-white border border-slate-200 text-rose-600 hover:bg-rose-50"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Driver Header */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-xl font-extrabold text-slate-900">{selectedDriver.full_name}</h2>
                {selectedDriver.onboarding_status === 'EN_ALTA' && (
                  <span className="px-2.5 py-0.5 rounded-lg bg-sky-100 text-sky-800 text-xs font-extrabold">
                    EN ALTA
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 mt-1">
                DNI {selectedDriver.dni}
                {selectedDriver.cuil_cuit ? ` · CUIT/L ${selectedDriver.cuil_cuit}` : ''}
                {selectedDriver.license_category ? ` · Carnet ${selectedDriver.license_category}` : ''}
              </p>
            </div>
            <span
              className={`px-3 py-1.5 rounded-full text-xs font-extrabold border shrink-0 ${statusBadgeStyle(ev.aptitude)}`}
            >
              {statusLabel(ev.aptitude)}
            </span>
          </div>

          <div className="flex flex-wrap gap-2 text-xs">
            <span
              className={`px-2.5 py-1 rounded-lg border font-bold ${companyBadgeStyle(selectedDriver.company)}`}
            >
              {companyLabel(selectedDriver.company)}
            </span>
            <span
              className={`px-2.5 py-1 rounded-lg font-bold ${
                selectedDriver.employment_type === 'PROPIO'
                  ? 'bg-indigo-50 text-indigo-800 border border-indigo-200'
                  : 'bg-purple-50 text-purple-800 border border-purple-200'
              }`}
            >
              {selectedDriver.employment_type === 'PROPIO'
                ? 'Propio — Relación de Dependencia (F.931)'
                : 'Tercero / Monotributista (Acc. Pers. + Cláusula Interprovincial)'}
            </span>
            {selectedDriver.phone_whatsapp && (
              <span className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 font-semibold">
                WA: +{selectedDriver.phone_whatsapp}
              </span>
            )}
          </div>

          {/* Progress Bar */}
          <div>
            <div className="flex justify-between text-xs font-semibold text-slate-600 mb-1">
              <span>Progreso para quedar APTO</span>
              <span>
                {ev.completedMandatory} de {ev.totalMandatory} requisitos ({ev.progressPercent}%)
              </span>
            </div>
            <div className="h-3 w-full rounded-full bg-slate-100 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all ${
                  ev.aptitude === 'APTO'
                    ? 'bg-emerald-500'
                    : ev.aptitude === 'POR_VENCER'
                      ? 'bg-amber-500'
                      : 'bg-rose-500'
                }`}
                style={{ width: `${ev.progressPercent}%` }}
              />
            </div>
          </div>

          {selectedDriver.onboarding_status === 'EN_ALTA' && ev.aptitude !== 'NO_APTO' && (
            <button
              type="button"
              onClick={() => handlePromoteActive(selectedDriver)}
              className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm flex items-center justify-center gap-2 transition"
            >
              <UserCheck className="w-4 h-4" />
              ¡Documentación Completa! Pasar a Chofer ACTIVO
            </button>
          )}
        </div>

        {/* Highlighted Clause Alert */}
        {missingClause && (
          <div className="p-4 rounded-2xl bg-amber-50 border-2 border-amber-400 flex items-start gap-3">
            <ShieldAlert className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
            <div className="text-xs text-amber-950">
              <p className="font-extrabold text-sm">Falta Cláusula de No Repetición a favor de Interprovincial</p>
              <p className="mt-0.5">
                El seguro de accidentes personales fue cargado, pero todavía no se verificó la cláusula obligatoria. Tocá el ítem abajo para revisarlo y tildarlo.
              </p>
            </div>
          </div>
        )}

        {/* WhatsApp Generator Box */}
        <div className="bg-emerald-950 text-white rounded-2xl p-4 space-y-3 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <MessageCircle className="w-5 h-5 text-emerald-400" />
              <div>
                <h3 className="font-bold text-sm">Aviso de Faltantes al Chofer (WhatsApp)</h3>
                <p className="text-[11px] text-emerald-200/80">
                  El chofer no entra al sistema: solo recibe qué tiene que presentar.
                </p>
              </div>
            </div>
          </div>

          <pre className="whitespace-pre-wrap font-sans text-xs bg-emerald-900/60 border border-emerald-700/60 rounded-xl p-3 text-emerald-50 leading-relaxed">
            {wa.text}
          </pre>

          {!cleanWhatsAppPhone(selectedDriver.phone_whatsapp) ? (
            <div className="p-3 rounded-xl bg-amber-500/20 border border-amber-400/50 space-y-2">
              <p className="text-xs font-bold text-amber-200 flex items-center gap-1.5">
                <Phone className="w-3.5 h-3.5" />
                Este chofer todavía no tiene número de WhatsApp cargado
              </p>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="tel"
                  value={quickPhone}
                  onChange={(e) => setQuickPhone(e.target.value)}
                  placeholder="Ej. 291 516-1388"
                  className="flex-1 px-3 py-2 rounded-xl bg-white text-slate-900 text-xs font-bold placeholder:text-slate-400"
                />
                <button
                  type="button"
                  disabled={savingQuickPhone}
                  onClick={() =>
                    handleSaveQuickPhoneAndSend(selectedDriver, wa.text, wa.pendingCount, true)
                  }
                  className="py-2 px-4 rounded-xl bg-emerald-400 hover:bg-emerald-300 text-slate-950 font-extrabold text-xs flex items-center justify-center gap-1.5 disabled:opacity-60"
                >
                  <MessageCircle className="w-4 h-4" />
                  {savingQuickPhone ? 'Guardando...' : 'Guardar y Enviar WhatsApp'}
                </button>
              </div>
              {cleanWhatsAppPhone(quickPhone).length >= 10 && (
                <p className="text-[11px] text-emerald-200">
                  Destino directo: +{cleanWhatsAppPhone(quickPhone)}
                </p>
              )}
            </div>
          ) : (
            <div className="flex flex-col sm:flex-row gap-2">
              <button
                type="button"
                onClick={() => handleSendWhatsApp(selectedDriver, wa.text, wa.pendingCount)}
                className="flex-1 py-2.5 px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold text-xs flex items-center justify-center gap-2 transition"
              >
                <MessageCircle className="w-4 h-4" />
                Enviar directo a +{cleanWhatsAppPhone(selectedDriver.phone_whatsapp)}
              </button>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(wa.text);
                  setCopiedMsg(true);
                  setTimeout(() => setCopiedMsg(false), 2000);
                }}
                className="py-2.5 px-4 rounded-xl bg-emerald-900 hover:bg-emerald-800 text-emerald-100 font-semibold text-xs flex items-center justify-center gap-1.5"
              >
                {copiedMsg ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                {copiedMsg ? 'Copiado' : 'Copiar texto'}
              </button>
            </div>
          )}
        </div>

        {/* Checklist */}
        <div className="space-y-2.5">
          <h3 className="text-sm font-bold text-slate-900">
            Checklist Documental ({ev.items.length} ítems para {selectedDriver.employment_type})
          </h3>
          {ev.items.map((item) => (
            <button
              key={item.requirement.id}
              type="button"
              onClick={() => setActiveDocEdit({ driver: selectedDriver, item })}
              className="w-full text-left bg-white p-4 rounded-2xl border border-slate-200 hover:border-sky-300 shadow-xs transition flex items-start justify-between gap-3"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-bold text-sm text-slate-900">{item.requirement.name}</span>
                  {item.document?.file_path && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-sky-50 text-sky-700 text-[10px] font-bold">
                      <FileText className="w-3 h-3" />
                      Adjunto
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-600 mt-0.5">{item.reason}</p>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Responsable: {item.requirement.responsibility.replace('_', ' ')}
                </p>
              </div>
              <span
                className={`px-2.5 py-1 rounded-full text-[11px] font-bold border shrink-0 ${statusBadgeStyle(item.status)}`}
              >
                {statusLabel(item.status)}
              </span>
            </button>
          ))}
        </div>

        {/* Coupled Work Orders History for this Driver */}
        <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2.5">
          <h3 className="text-xs font-bold text-slate-700 uppercase flex items-center gap-1.5">
            <ClipboardList className="w-4 h-4 text-sky-600" />
            Órdenes de Trabajo de este Chofer ({driverOts.length})
          </h3>
          {driverOts.length === 0 ? (
            <p className="text-xs text-slate-500">
              Sin Órdenes de Trabajo registradas para este chofer todavía.
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {driverOts.map((ot) => (
                <div key={ot.id} className="py-2.5 flex items-start justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-extrabold text-slate-900">OT N° {ot.ot_number}</span>
                      <span className="text-slate-400">{formatDateAr(ot.issue_date)}</span>
                      {ot.vehicle_plate && (
                        <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-800 font-bold text-[10px]">
                          {ot.vehicle_plate}
                        </span>
                      )}
                      {ot.semi_plate && (
                        <span className="px-1.5 py-0.5 rounded bg-sky-50 text-sky-800 font-bold text-[10px]">
                          Semi {ot.semi_plate}
                        </span>
                      )}
                    </div>
                    <p className="font-semibold text-slate-800 mt-0.5">{ot.provider_name}</p>
                    <p className="text-slate-500 truncate">{ot.tasks}</p>
                  </div>
                  {ot.pdf_path && (
                    <button
                      type="button"
                      onClick={async () => {
                        const url = await getSignedWorkOrderUrl(ot.pdf_path!);
                        if (url) window.open(url, '_blank', 'noopener,noreferrer');
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-sky-50 text-sky-800 border border-sky-200 font-bold shrink-0 hover:bg-sky-100"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      PDF
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* WhatsApp Audit Log */}
        {driverLogs.length > 0 && (
          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2.5">
            <h3 className="text-xs font-bold text-slate-700 uppercase flex items-center gap-1.5">
              <History className="w-4 h-4 text-slate-400" />
              Historial de Avisos Enviados ({driverLogs.length})
            </h3>
            <div className="divide-y divide-slate-100">
              {driverLogs.slice(0, 5).map((log) => (
                <div key={log.id} className="py-2 text-xs">
                  <div className="flex justify-between text-slate-500">
                    <span>
                      {new Date(log.sent_at).toLocaleString('es-AR', {
                        dateStyle: 'short',
                        timeStyle: 'short',
                      })}
                    </span>
                    <span className="font-semibold text-slate-700">
                      {log.missing_count} pendiente(s) reclamado(s)
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {activeDocEdit && (
          <DocumentModal
            requirement={activeDocEdit.item.requirement}
            existingDoc={activeDocEdit.item.document}
            ownerType="driver"
            ownerId={activeDocEdit.driver.id}
            ownerLabel={`Chofer: ${activeDocEdit.driver.full_name}`}
            userId={userId}
            onClose={() => setActiveDocEdit(null)}
            onSaved={onReload}
          />
        )}

        {showDriverModal && renderDriverModal()}
      </div>
    );
  }

  // List view
  const evaluated = drivers
    .filter((d) => d.onboarding_status !== 'BAJA')
    .map((d) => ({ driver: d, eval: evaluateDriver(d, requirements, documents) }))
    .filter(({ driver, eval: ev }) => {
      if (filter === 'EN_ALTA' && driver.onboarding_status !== 'EN_ALTA') return false;
      if (filter === 'ACTIVO' && driver.onboarding_status !== 'ACTIVO') return false;
      if (filter === 'PROPIO' && driver.employment_type !== 'PROPIO') return false;
      if (filter === 'TERCERO' && driver.employment_type !== 'TERCERO') return false;
      if (filter === 'NO_APTO' && ev.aptitude !== 'NO_APTO') return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        const hay = `${driver.full_name} ${driver.dni} ${driver.cuil_cuit ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    })
    .sort((a, b) => {
      // Show EN_ALTA and NO_APTO first
      if (a.driver.onboarding_status === 'EN_ALTA' && b.driver.onboarding_status !== 'EN_ALTA') return -1;
      if (b.driver.onboarding_status === 'EN_ALTA' && a.driver.onboarding_status !== 'EN_ALTA') return 1;
      return a.eval.progressPercent - b.eval.progressPercent;
    });

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-extrabold text-slate-900">
            Choferes y Altas ({evaluated.length})
          </h2>
          <p className="text-xs text-slate-500">
            Checklist automático por modalidad + reclamo por WhatsApp en 1 clic
          </p>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onOpenBulkUpload}
            className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-900 border border-emerald-200 text-xs font-bold"
          >
            <Layers className="w-4 h-4" />
            <span className="hidden sm:inline">Masiva F.931</span>
          </button>
          <button
            type="button"
            onClick={openNewDriver}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-bold hover:bg-slate-800"
          >
            <Plus className="w-4 h-4" />
            Nuevo Chofer
          </button>
        </div>
      </div>

      <div className="space-y-2.5">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por nombre, DNI o CUIT..."
            className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-white border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500"
          />
        </div>

        <div className="flex gap-1.5 overflow-x-auto pb-1">
          {(
            [
              ['ALL', 'Todos'],
              ['EN_ALTA', 'En Alta (Nuevos)'],
              ['NO_APTO', 'No Aptos'],
              ['ACTIVO', 'Activos'],
              ['PROPIO', 'Propios (F.931)'],
              ['TERCERO', 'Terceros / Mono'],
            ] as const
          ).map(([val, label]) => (
            <button
              key={val}
              type="button"
              onClick={() => setFilter(val)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold shrink-0 transition ${
                filter === val
                  ? 'bg-slate-900 text-white'
                  : 'bg-white text-slate-600 border border-slate-200'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {evaluated.length === 0 ? (
        <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-8 text-center text-sm text-slate-500">
          No hay choferes con ese filtro.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {evaluated.map(({ driver, eval: ev }) => {
            const wa = buildDriverWhatsAppMessage(driver, ev);
            return (
              <div
                key={driver.id}
                className="bg-white rounded-2xl border border-slate-200 hover:border-sky-300 shadow-xs transition p-4 space-y-3"
              >
                <button
                  type="button"
                  onClick={() => onSelectDriver(driver.id)}
                  className="w-full text-left space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-extrabold text-slate-900">{driver.full_name}</span>
                        <span
                          className={`px-2 py-0.5 rounded-md border text-[10px] font-bold ${companyBadgeStyle(driver.company)}`}
                        >
                          {companyLabel(driver.company)}
                        </span>
                        {driver.onboarding_status === 'EN_ALTA' && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-sky-100 text-sky-800 text-[10px] font-extrabold">
                            <UserPlus className="w-3 h-3" />
                            EN ALTA
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-500 mt-0.5">
                        DNI {driver.dni} ·{' '}
                        {driver.employment_type === 'PROPIO' ? 'Propio (F.931)' : 'Tercero / Mono'}
                      </p>
                    </div>
                    <span
                      className={`px-2.5 py-1 rounded-full text-[10px] font-extrabold border shrink-0 ${statusBadgeStyle(ev.aptitude)}`}
                    >
                      {statusLabel(ev.aptitude)}
                    </span>
                  </div>

                  {/* Progress bar */}
                  <div>
                    <div className="flex justify-between text-[11px] font-semibold text-slate-600 mb-1">
                      <span>
                        {ev.completedMandatory} / {ev.totalMandatory} requisitos completos
                      </span>
                      <span>{ev.progressPercent}%</span>
                    </div>
                    <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                      <div
                        className={`h-full rounded-full ${
                          ev.aptitude === 'APTO'
                            ? 'bg-emerald-500'
                            : ev.aptitude === 'POR_VENCER'
                              ? 'bg-amber-500'
                              : 'bg-rose-500'
                        }`}
                        style={{ width: `${ev.progressPercent}%` }}
                      />
                    </div>
                  </div>
                </button>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
                  {wa.pendingCount > 0 ? (
                    cleanWhatsAppPhone(driver.phone_whatsapp) ? (
                      <button
                        type="button"
                        onClick={() => handleSendWhatsApp(driver, wa.text, wa.pendingCount)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-xs font-bold"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        Reclamar {wa.pendingCount} por WhatsApp
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onSelectDriver(driver.id)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-xs font-bold"
                      >
                        <Phone className="w-3.5 h-3.5" />
                        Cargar WhatsApp ({wa.pendingCount} pend.)
                      </button>
                    )
                  ) : (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Sin faltantes
                    </span>
                  )}

                  <button
                    type="button"
                    onClick={() => onSelectDriver(driver.id)}
                    className="text-xs font-bold text-sky-700 hover:underline"
                  >
                    Ver legajo →
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {showDriverModal && renderDriverModal()}
    </div>
  );
}
