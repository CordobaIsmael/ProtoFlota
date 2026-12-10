import { useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Copy,
  Edit3,
  ExternalLink,
  FileStack,
  FileText,
  Layers,
  MessageCircle,
  Phone,
  Plus,
  Trash2,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import type { PdfBundleInitialSelection } from './PdfBundleModal';
import {
  buildDriverWhatsAppMessage,
  cleanWhatsAppPhone,
  companyLabel,
  copyToClipboard,
  evaluateDriver,
  formatDateAr,
  friendlyDbError,
  getWhatsAppUrl,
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
import {
  AlertBanner,
  Button,
  ChoiceOption,
  CompanyMarker,
  ConfirmDialog,
  EmptyState,
  Field,
  IconButton,
  MetaTag,
  Modal,
  ModalFooter,
  PageHeader,
  ProgressBar,
  SearchInput,
  SectionHeader,
  SegmentedFilter,
  SelectInput,
  StatusBadge,
  TextArea,
  TextInput,
  complianceStatusToTone,
} from './ui';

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
  const [confirmDeleteDriver, setConfirmDeleteDriver] = useState<Driver | null>(null);
  const [deletingDriver, setDeletingDriver] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [quickPhoneError, setQuickPhoneError] = useState<string | null>(null);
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
    const trimmedPhone = phoneWhatsapp.trim();
    const normalizedPhone = trimmedPhone ? cleanWhatsAppPhone(trimmedPhone) : '';
    if (trimmedPhone && normalizedPhone.length < 10) {
      setFormError('Ingresá un número de WhatsApp válido (con código de área, ej. 291 516-1388) o dejalo vacío.');
      return;
    }
    const cleanDni = dni.replace(/\D/g, '');
    if (cleanDni.length < 7) {
      setFormError('Ingresá un DNI válido (solo números, al menos 7 dígitos).');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        company,
        full_name: fullName.trim(),
        dni: cleanDni,
        cuil_cuit: cuilCuit.trim() || null,
        phone_whatsapp: normalizedPhone || null,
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
      setFormError(friendlyDbError(err, 'Error al guardar el chofer'));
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

    const { error } = await supabase.from('whatsapp_logs').insert({
      driver_id: driver.id,
      message_text: text,
      missing_count: pendingCount,
      sent_by: userId,
    });
    if (error) {
      setActionError(`Se abrió WhatsApp pero no se pudo guardar el registro en el historial: ${error.message}`);
    } else {
      await onReload();
    }
  }

  async function handleSaveQuickPhoneAndSend(
    driver: Driver,
    text: string,
    pendingCount: number,
    openChatAfter: boolean
  ) {
    setQuickPhoneError(null);
    const normalized = cleanWhatsAppPhone(quickPhone);
    if (!normalized || normalized.length < 10) {
      setQuickPhoneError('Ingresá un número de WhatsApp válido con código de área (ej. 291 516-1388).');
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
    } catch (err) {
      setQuickPhoneError(friendlyDbError(err, 'No se pudo guardar el número de WhatsApp.'));
    } finally {
      setSavingQuickPhone(false);
    }
  }

  async function handlePromoteActive(driver: Driver) {
    setActionError(null);
    const { error } = await supabase
      .from('drivers')
      .update({ onboarding_status: 'ACTIVO' })
      .eq('id', driver.id);
    if (error) {
      setActionError(friendlyDbError(error, 'No se pudo cambiar el estado del chofer a ACTIVO.'));
      return;
    }
    await onReload();
  }

  async function handleConfirmDeleteDriver() {
    if (!confirmDeleteDriver) return;
    setDeletingDriver(true);
    setActionError(null);
    try {
      const orphanPaths = documents
        .filter((d) => d.driver_id === confirmDeleteDriver.id && d.file_path)
        .map((d) => d.file_path);
      const { error } = await supabase.from('drivers').delete().eq('id', confirmDeleteDriver.id);
      if (error) {
        setActionError(`No se pudo eliminar el chofer: ${error.message}`);
        setConfirmDeleteDriver(null);
        return;
      }
      await removeUnreferencedComplianceFiles(orphanPaths);
      setConfirmDeleteDriver(null);
      onSelectDriver(null);
      await onReload();
    } finally {
      setDeletingDriver(false);
    }
  }

  const selectedDriver = selectedDriverId
    ? drivers.find((d) => d.id === selectedDriverId) ?? null
    : null;

  function renderDriverModal() {
    return (
      <Modal
        eyebrow="Personal de Conducción"
        title={editingDriver ? `Editar a ${editingDriver.full_name}` : 'Alta de Nuevo Chofer'}
        size="md"
        onClose={() => setShowDriverModal(false)}
      >
        <form onSubmit={handleSaveDriver} className="flex-1 overflow-y-auto p-5 space-y-4">
          {formError && <AlertBanner tone="danger">{formError}</AlertBanner>}

          <Field label="Empresa *">
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  ['INTERPROVINCIAL', 'Interprovincial'],
                  ['OTAPEYA', 'Otapeya'],
                ] as const
              ).map(([val, lbl]) => (
                <ChoiceOption key={val} active={company === val} onClick={() => setCompany(val)}>
                  {lbl}
                </ChoiceOption>
              ))}
            </div>
          </Field>

          <Field label="Nombre y Apellido *">
            <TextInput
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Ej. Lucas Fernández"
            />
          </Field>

          <div className="grid grid-cols-2 gap-3">
            <Field label="DNI *">
              <TextInput
                type="text"
                required
                mono
                value={dni}
                onChange={(e) => setDni(e.target.value)}
                placeholder="35123456"
              />
            </Field>
            <Field label="CUIL / CUIT">
              <TextInput
                type="text"
                mono
                value={cuilCuit}
                onChange={(e) => setCuilCuit(e.target.value)}
                placeholder="20-35123456-2"
              />
            </Field>
          </div>

          <Field
            label="Número de WhatsApp (recomendado)"
            hint={
              cleanWhatsAppPhone(phoneWhatsapp).length >= 10
                ? `Se abrirá directo en WhatsApp: +${cleanWhatsAppPhone(phoneWhatsapp)}`
                : 'Escribilo con código de área (ej. 291 516-1388). El 549 de Argentina se agrega automáticamente.'
            }
          >
            <TextInput
              type="tel"
              mono
              value={phoneWhatsapp}
              onChange={(e) => setPhoneWhatsapp(e.target.value)}
              placeholder="Ej. 291 516-1388 o 5492915161388"
              className="font-semibold"
            />
          </Field>

          <div className="p-3.5 rounded-[4px] bg-[var(--pf-inset-subtle)] border border-[var(--pf-border)] space-y-2">
            <label className="block pf-eyebrow">
              Modalidad (define el checklist automático) *
            </label>
            <div className="grid grid-cols-2 gap-2">
              <ChoiceOption
                active={employmentType === 'PROPIO'}
                onClick={() => setEmploymentType('PROPIO')}
                className="h-auto py-2.5 text-left"
              >
                <p className="font-semibold">PROPIO (Nómina)</p>
                <p className="text-[11px] opacity-75 mt-0.5 font-normal">Exige F.931 mensual</p>
              </ChoiceOption>
              <ChoiceOption
                active={employmentType === 'TERCERO'}
                onClick={() => setEmploymentType('TERCERO')}
                className="h-auto py-2.5 text-left"
              >
                <p className="font-semibold">TERCERO / Fletero</p>
                <p className="text-[11px] opacity-75 mt-0.5 font-normal">
                  Acc. Pers. + Cláusula + RI/Mono
                </p>
              </ChoiceOption>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <Field label="Estado de Alta">
              <SelectInput
                value={onboardingStatus}
                onChange={(e) => setOnboardingStatus(e.target.value as OnboardingStatus)}
              >
                <option value="EN_ALTA">En Alta (Nuevo chofer)</option>
                <option value="ACTIVO">Activo</option>
                <option value="SUSPENDIDO">Suspendido</option>
                <option value="BAJA">Baja</option>
              </SelectInput>
            </Field>
            <Field label="Operación">
              <SelectInput
                value={operationScope}
                onChange={(e) => setOperationScope(e.target.value as OperationScope)}
              >
                <option value="LARGA_DISTANCIA">Larga Distancia</option>
                <option value="LOCAL">Distribución Local</option>
                <option value="AMBOS">Ambos</option>
              </SelectInput>
            </Field>
          </div>

          <Field label="Categoría de Carnet">
            <TextInput
              type="text"
              value={licenseCategory}
              onChange={(e) => setLicenseCategory(e.target.value)}
              placeholder="Ej. E1 Interjurisdiccional / C2 Local"
            />
          </Field>

          <Field label="Notas">
            <TextArea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </Field>

          <ModalFooter>
            <Button variant="tertiary" onClick={() => setShowDriverModal(false)}>
              Cancelar
            </Button>
            <Button type="submit" variant="primary" disabled={saving}>
              {saving ? 'Guardando...' : editingDriver ? 'Guardar Cambios' : 'Crear Chofer'}
            </Button>
          </ModalFooter>
        </form>
      </Modal>
    );
  }

  // Detail View — Split 12-Column Editorial Dossier
  if (selectedDriver) {
    const ev = evaluateDriver(selectedDriver, requirements, documents);
    const wa = buildDriverWhatsAppMessage(selectedDriver, ev);
    const driverLogs = whatsappLogs
      .filter((l) => l.driver_id === selectedDriver.id)
      .sort((a, b) => b.sent_at.localeCompare(a.sent_at));
    const driverOts = workOrders.filter((ot) => ot.driver_id === selectedDriver.id);
    const missingClause = ev.items.find((i) => i.status === 'SIN_CLAUSULA');
    const tone = complianceStatusToTone(ev.aptitude);
    const itemRank: Record<EvaluatedItem['status'], number> = {
      SIN_CLAUSULA: 0,
      VENCIDO: 1,
      FALTANTE: 2,
      POR_VENCER: 3,
      VIGENTE: 4,
    };
    const sortedItems = ev.items.slice().sort((a, b) => itemRank[a.status] - itemRank[b.status]);
    const blockingItemsCount = ev.blockingCount;

    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-3 border-b border-[var(--pf-border)] pb-3 flex-wrap">
          <Button variant="tertiary" size="sm" className="-ml-2.5" onClick={() => onSelectDriver(null)}>
            <ArrowLeft className="w-4 h-4" />
            Volver a Choferes
          </Button>
          <div className="flex items-center gap-2">
            <Button
              variant="primary"
              size="sm"
              onClick={() => onOpenPdfBundle({ driverId: selectedDriver.id })}
            >
              <FileStack className="w-3.5 h-3.5" />
              Carpeta PDF
            </Button>
            <Button variant="secondary" size="sm" onClick={() => openEditDriver(selectedDriver)}>
              <Edit3 className="w-3.5 h-3.5" />
              Editar chofer
            </Button>
            <IconButton
              variant="danger-ghost"
              size="sm"
              onClick={() => setConfirmDeleteDriver(selectedDriver)}
              title="Eliminar chofer"
            >
              <Trash2 className="w-4 h-4" />
            </IconButton>
          </div>
        </div>

        {actionError && (
          <AlertBanner tone="danger" onDismiss={() => setActionError(null)}>
            {actionError}
          </AlertBanner>
        )}

        {missingClause && (
          <AlertBanner
            tone="warn"
            title={
              missingClause.requirement.clause_label ||
              `Falta Cláusula de No Repetición a favor de ${companyLabel(selectedDriver.company)}`
            }
          >
            El seguro fue cargado, pero todavía no se verificó la cláusula obligatoria. Hacé clic en el primer ítem del checklist para revisarlo y tildarlo.
          </AlertBanner>
        )}

        {!missingClause && ev.aptitude === 'NO_APTO' && (
          <AlertBanner
            tone="danger"
            title={`Chofer NO APTO para ruta (${blockingItemsCount} requisito${blockingItemsCount === 1 ? '' : 's'} bloqueante${blockingItemsCount === 1 ? '' : 's'})`}
          >
            Podés cargar los documentos recibidos haciendo clic en los ítems rojos de abajo, o reclamarle el listado de faltantes por WhatsApp desde el panel izquierdo.
          </AlertBanner>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Sticky Columns: Driver Spec Sheet + WhatsApp Console + Audit Log */}
          <aside className="lg:col-span-5 2xl:col-span-4 lg:sticky lg:top-[64px] space-y-4">
            <div className="bg-[var(--pf-surface)] border border-[var(--pf-border)]">
              <div className="p-4 border-b border-[var(--pf-divider)] space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="pf-eyebrow">Legajo Personal</p>
                      {selectedDriver.onboarding_status === 'EN_ALTA' && (
                        <MetaTag variant="outline">EN ALTA</MetaTag>
                      )}
                    </div>
                    <h2 className="text-xl font-bold tracking-tight text-[var(--pf-ink)] mt-1">
                      {selectedDriver.full_name}
                    </h2>
                  </div>
                  <StatusBadge tone={tone}>{statusLabel(ev.aptitude)}</StatusBadge>
                </div>

                <div className="pt-1 space-y-1.5">
                  <div className="flex justify-between items-baseline text-xs">
                    <span className="font-medium text-[var(--pf-ink-secondary)]">Progreso para APTO</span>
                    <span className="font-mono-tech font-semibold text-[var(--pf-ink)]">
                      {ev.completedMandatory}/{ev.totalMandatory} ({ev.progressPercent}%)
                    </span>
                  </div>
                  <ProgressBar
                    percent={ev.progressPercent}
                    tone={tone === 'ok' ? 'ok' : tone === 'warn' ? 'warn' : 'danger'}
                  />
                </div>

                {selectedDriver.onboarding_status === 'EN_ALTA' && ev.aptitude !== 'NO_APTO' && (
                  <Button
                    variant="accent"
                    size="md"
                    fullWidth
                    onClick={() => handlePromoteActive(selectedDriver)}
                  >
                    <UserCheck className="w-4 h-4" />
                    Documentación Completa — Pasar a ACTIVO
                  </Button>
                )}
              </div>

              <dl className="divide-y divide-[var(--pf-divider)] text-xs">
                <div className="px-5 py-2.5 flex items-center justify-between gap-2">
                  <dt className="text-[var(--pf-ink-muted)]">Razón Social</dt>
                  <dd>
                    <CompanyMarker company={selectedDriver.company} />
                  </dd>
                </div>
                <div className="px-5 py-2.5 flex items-center justify-between gap-2">
                  <dt className="text-[var(--pf-ink-muted)]">DNI / CUIL</dt>
                  <dd className="font-mono-tech font-semibold text-[var(--pf-ink)]">
                    {selectedDriver.dni}
                    {selectedDriver.cuil_cuit ? ` · ${selectedDriver.cuil_cuit}` : ''}
                  </dd>
                </div>
                <div className="px-5 py-2.5 flex items-center justify-between gap-2">
                  <dt className="text-[var(--pf-ink-muted)]">Modalidad</dt>
                  <dd className="font-semibold text-[var(--pf-ink)] text-right">
                    {selectedDriver.employment_type === 'PROPIO'
                      ? 'Propio (Nómina · F.931)'
                      : 'Tercero / Monotributista'}
                  </dd>
                </div>
                {selectedDriver.license_category && (
                  <div className="px-5 py-2.5 flex items-center justify-between gap-2">
                    <dt className="text-[var(--pf-ink-muted)]">Carnet</dt>
                    <dd className="font-medium text-[var(--pf-ink)]">
                      {selectedDriver.license_category}
                    </dd>
                  </div>
                )}
                {selectedDriver.phone_whatsapp && (
                  <div className="px-5 py-2.5 flex items-center justify-between gap-2">
                    <dt className="text-[var(--pf-ink-muted)]">WhatsApp</dt>
                    <dd className="font-mono-tech font-semibold text-[var(--pf-ink)]">
                      +{cleanWhatsAppPhone(selectedDriver.phone_whatsapp) || selectedDriver.phone_whatsapp}
                    </dd>
                  </div>
                )}
              </dl>
            </div>

            {/* Level -1 WhatsApp Dispatch Terminal */}
            <div className="bg-[var(--pf-rail)] text-[#edf1f5] border border-[var(--pf-rail-border)] p-4 space-y-3">
              <div className="flex items-start gap-2.5 border-b border-[var(--pf-rail-border)] pb-3">
                <MessageCircle className="w-4 h-4 text-[#32b986] shrink-0 mt-0.5" />
                <div>
                  <h3 className="font-semibold text-xs text-white">
                    Aviso de Faltantes por WhatsApp
                  </h3>
                  <p className="text-[11px] text-[#8a9bab] mt-0.5">
                    El chofer recibe únicamente su listado de pendientes.
                  </p>
                </div>
              </div>

              <pre className="whitespace-pre-wrap font-mono-tech text-[11px] bg-[#141d26] border border-[var(--pf-rail-border)] rounded-[4px] p-3 text-[#d5dce2] leading-relaxed">
                {wa.text}
              </pre>

              {!cleanWhatsAppPhone(selectedDriver.phone_whatsapp) ? (
                <div className="p-3 rounded-[4px] bg-[#2a2114] border border-[#614418] space-y-2">
                  <p className="text-xs font-semibold text-[#f2a93b] flex items-center gap-1.5">
                    <Phone className="w-3.5 h-3.5" />
                    Sin número de WhatsApp cargado
                  </p>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="tel"
                      value={quickPhone}
                      onChange={(e) => setQuickPhone(e.target.value)}
                      placeholder="Ej. 291 516-1388"
                      className="flex-1 h-9 px-3 rounded-[4px] bg-[#0e151b] text-white border border-[#314152] font-mono-tech text-xs font-semibold placeholder:text-[#6c7c8c]"
                    />
                    <button
                      type="button"
                      disabled={savingQuickPhone}
                      onClick={() =>
                        handleSaveQuickPhoneAndSend(selectedDriver, wa.text, wa.pendingCount, true)
                      }
                      className="h-9 px-3 rounded-[4px] bg-[#32b986] hover:bg-[#3cc994] text-[#071510] font-bold text-xs flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      {savingQuickPhone ? 'Guardando...' : 'Guardar y Enviar'}
                    </button>
                  </div>
                  {cleanWhatsAppPhone(quickPhone).length >= 10 && (
                    <p className="font-mono-tech text-[11px] text-[#32b986]">
                      Destino directo: +{cleanWhatsAppPhone(quickPhone)}
                    </p>
                  )}
                  {quickPhoneError && (
                    <p className="text-[11px] font-medium text-[#eb5e54]">{quickPhoneError}</p>
                  )}
                </div>
              ) : (
                <div className="flex flex-col sm:flex-row gap-2">
                  <button
                    type="button"
                    onClick={() => handleSendWhatsApp(selectedDriver, wa.text, wa.pendingCount)}
                    className="flex-1 h-9 px-3 rounded-[4px] bg-[#32b986] hover:bg-[#3cc994] text-[#071510] font-bold text-xs flex items-center justify-center gap-1.5 transition cursor-pointer"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    Enviar a +{cleanWhatsAppPhone(selectedDriver.phone_whatsapp)}
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const ok = await copyToClipboard(wa.text);
                      if (ok) {
                        setCopiedMsg(true);
                        setTimeout(() => setCopiedMsg(false), 2000);
                      } else {
                        setActionError('No se pudo copiar el mensaje al portapapeles.');
                      }
                    }}
                    className="h-9 px-3 rounded-[4px] bg-[#17212b] hover:bg-[#212e3b] border border-[#2d3d4e] text-[#edf1f5] font-semibold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    {copiedMsg ? (
                      <Check className="w-3.5 h-3.5 text-[#32b986]" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    {copiedMsg ? 'Copiado' : 'Copiar'}
                  </button>
                </div>
              )}
            </div>

            {driverLogs.length > 0 && (
              <div className="space-y-2 pt-2">
                <SectionHeader
                  title="Historial de Avisos Enviados"
                  meta={driverLogs.length}
                />
                <div className="divide-y divide-[var(--pf-border)] border-b border-[var(--pf-border)]">
                  {driverLogs.slice(0, 5).map((log) => (
                    <div
                      key={log.id}
                      className="py-2.5 flex justify-between items-center text-xs"
                    >
                      <span className="font-mono-tech text-[11px] text-[var(--pf-ink-muted)]">
                        {new Date(log.sent_at).toLocaleString('es-AR', {
                          dateStyle: 'short',
                          timeStyle: 'short',
                        })}
                      </span>
                      <span className="font-medium text-[var(--pf-ink-secondary)]">
                        {log.missing_count} pendiente(s) reclamado(s)
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </aside>

          {/* Right Columns: Compact Checklist (2-col on 1920px) + Coupled OTs */}
          <div className="lg:col-span-7 2xl:col-span-8 space-y-6">
            <section className="space-y-3">
              <SectionHeader
                eyebrow={`Cumplimiento · Modalidad ${selectedDriver.employment_type}`}
                title={`Checklist Documental (${ev.items.length} requisitos)`}
                meta="Tocá para editar"
              />

              <div className="grid grid-cols-1 2xl:grid-cols-2 gap-x-6 border-b border-[var(--pf-border)]">
                {sortedItems.map((item) => {
                  const itemTone = complianceStatusToTone(item.status);
                  const rail =
                    itemTone === 'ok'
                      ? 'border-l-[var(--pf-ok)]'
                      : itemTone === 'warn'
                        ? 'border-l-[var(--pf-warn)]'
                        : 'border-l-[var(--pf-danger)]';
                  const actionHint =
                    item.status === 'SIN_CLAUSULA'
                      ? 'Verificar cláusula →'
                      : item.status === 'FALTANTE'
                        ? 'Cargar →'
                        : item.status === 'VENCIDO' || item.status === 'POR_VENCER'
                          ? 'Renovar →'
                          : 'Ver / Editar';
                  return (
                    <button
                      key={item.requirement.id}
                      type="button"
                      onClick={() => setActiveDocEdit({ driver: selectedDriver, item })}
                      className={`group w-full text-left pl-3 pr-2 py-2.5 border-t border-[var(--pf-divider)] hover:bg-[var(--pf-surface)] transition flex items-start justify-between gap-3 border-l-[3px] ${rail} cursor-pointer`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-semibold text-sm text-[var(--pf-ink)]">
                            {item.requirement.name}
                          </span>
                          {item.document?.file_path && (
                            <MetaTag variant="outline">
                              <FileText className="w-3 h-3" />
                              Adjunto
                            </MetaTag>
                          )}
                        </div>
                        <p className="text-xs text-[var(--pf-ink-secondary)] mt-0.5 leading-snug">{item.reason}</p>
                        <p className="text-xs text-[var(--pf-ink-muted)] mt-1">
                          Responsable: {item.requirement.responsibility.replace('_', ' ').toLowerCase()}
                        </p>
                      </div>
                      <div className="flex flex-col items-end gap-1 shrink-0">
                        <StatusBadge tone={itemTone} showDot={false}>
                          {statusLabel(item.status)}
                        </StatusBadge>
                        <span className="font-mono-tech text-[11px] font-medium text-[var(--pf-ink-muted)] group-hover:text-[var(--pf-brand)] transition-colors">
                          {actionHint}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>

            <section className="space-y-3">
              <SectionHeader
                title="Órdenes de Trabajo del Chofer"
                meta={driverOts.length}
              />

              {driverOts.length === 0 ? (
                <p className="text-xs text-[var(--pf-ink-muted)] py-3">
                  Sin Órdenes de Trabajo registradas para este chofer todavía.
                </p>
              ) : (
                <div className="divide-y divide-[var(--pf-border)] border-b border-[var(--pf-border)]">
                  {driverOts.map((ot) => (
                    <div
                      key={ot.id}
                      className="py-3 px-1 flex items-start justify-between gap-3 text-xs hover:bg-[var(--pf-surface)] transition"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono-tech font-bold text-[var(--pf-ink)]">
                            OT N° {ot.ot_number}
                          </span>
                          <span className="font-mono-tech text-[11px] text-[var(--pf-ink-muted)]">
                            {formatDateAr(ot.issue_date)}
                          </span>
                          {ot.vehicle_plate && <MetaTag>{ot.vehicle_plate}</MetaTag>}
                          {ot.semi_plate && <MetaTag variant="outline">Semi {ot.semi_plate}</MetaTag>}
                        </div>
                        <p className="font-semibold text-[var(--pf-ink)] mt-1">{ot.provider_name}</p>
                        <p className="text-[var(--pf-ink-muted)] truncate mt-0.5">{ot.tasks}</p>
                      </div>
                      {ot.pdf_path && (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={async () => {
                            const url = await getSignedWorkOrderUrl(ot.pdf_path!);
                            if (url) window.open(url, '_blank', 'noopener,noreferrer');
                          }}
                        >
                          <ExternalLink className="w-3 h-3" />
                          PDF
                        </Button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>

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

        {confirmDeleteDriver && (
          <ConfirmDialog
            tone="danger"
            title={`Eliminar a ${confirmDeleteDriver.full_name}`}
            description={
              <>
                Se eliminará el legajo de{' '}
                <strong className="text-[var(--pf-ink)]">{confirmDeleteDriver.full_name}</strong>{' '}
                (DNI <span className="font-mono-tech">{confirmDeleteDriver.dni}</span>).
              </>
            }
            consequence="Esta acción es irreversible y borrará toda su documentación adjunta de la nube."
            confirmLabel="Eliminar chofer"
            busy={deletingDriver}
            onConfirm={handleConfirmDeleteDriver}
            onCancel={() => setConfirmDeleteDriver(null)}
          />
        )}
      </div>
    );
  }

  // List view — summary metrics for instant situational awareness
  const allEvaluated = drivers
    .filter((d) => d.onboarding_status !== 'BAJA')
    .map((d) => ({ driver: d, eval: evaluateDriver(d, requirements, documents) }));
  const bajaEvaluated = drivers
    .filter((d) => d.onboarding_status === 'BAJA')
    .map((d) => ({ driver: d, eval: evaluateDriver(d, requirements, documents) }));

  const driversEnAltaCount = allEvaluated.filter((x) => x.driver.onboarding_status === 'EN_ALTA').length;
  const driversNoAptoCount = allEvaluated.filter((x) => x.eval.aptitude === 'NO_APTO').length;
  const driversAptoCount = allEvaluated.filter((x) => x.eval.aptitude === 'APTO').length;

  const sourceDrivers = filter === 'BAJA' ? bajaEvaluated : allEvaluated;
  const evaluated = sourceDrivers
    .filter(({ driver, eval: ev }) => {
      if (filter === 'EN_ALTA' && driver.onboarding_status !== 'EN_ALTA') return false;
      if (filter === 'ACTIVO' && driver.onboarding_status !== 'ACTIVO') return false;
      if (filter === 'APTO' && ev.aptitude !== 'APTO') return false;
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

  const hasActiveFilters = filter !== 'ALL' || search.trim() !== '';

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Personal Habilitado · Nómina y Terceros"
        title="Choferes y Altas"
        count={evaluated.length}
        description="Checklist automático por modalidad y reclamo directo por WhatsApp."
        actions={
          <>
            <Button variant="secondary" size="md" onClick={onOpenBulkUpload}>
              <Layers className="w-3.5 h-3.5 text-[var(--pf-accent)]" />
              <span className="hidden sm:inline">Masiva F.931</span>
            </Button>
            <Button variant="primary" size="md" onClick={openNewDriver}>
              <Plus className="w-3.5 h-3.5" />
              Nuevo Chofer
            </Button>
          </>
        }
      />

      {/* Compact Onboarding Funnel Strip — reflects real driver readiness pipeline */}
      <div className="grid grid-cols-1 sm:grid-cols-3 border-y border-[var(--pf-border)] divide-y sm:divide-y-0 sm:divide-x divide-[var(--pf-divider)]">
        <button
          type="button"
          onClick={() => setFilter(filter === 'EN_ALTA' ? 'ALL' : 'EN_ALTA')}
          className={`px-4 py-2.5 flex items-center justify-between gap-3 text-left transition cursor-pointer ${
            filter === 'EN_ALTA' ? 'bg-[var(--pf-info-soft)]' : 'hover:bg-[var(--pf-surface)]'
          }`}
        >
          <div>
            <p className="text-xs font-medium text-[var(--pf-ink-secondary)]">
              1 · En proceso de alta
            </p>
            <p className="text-xs text-[var(--pf-ink-muted)] mt-0.5">
              Esperando legajo inicial
            </p>
          </div>
          <span className="font-mono-tech text-2xl font-semibold text-[var(--pf-info)]">
            {driversEnAltaCount}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setFilter(filter === 'NO_APTO' ? 'ALL' : 'NO_APTO')}
          className={`px-4 py-2.5 flex items-center justify-between gap-3 text-left transition cursor-pointer ${
            filter === 'NO_APTO' ? 'bg-[var(--pf-danger-soft)]' : 'hover:bg-[var(--pf-surface)]'
          }`}
        >
          <div>
            <p className="text-xs font-medium text-[var(--pf-ink-secondary)]">
              2 · Con bloqueos / faltantes
            </p>
            <p className="text-xs text-[var(--pf-ink-muted)] mt-0.5">
              Reclamar documentación
            </p>
          </div>
          <span className="font-mono-tech text-2xl font-semibold text-[var(--pf-danger)]">
            {driversNoAptoCount}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setFilter(filter === 'APTO' ? 'ALL' : 'APTO')}
          className={`px-4 py-2.5 flex items-center justify-between gap-3 text-left transition cursor-pointer ${
            filter === 'APTO' ? 'bg-[var(--pf-ok-soft)]' : 'hover:bg-[var(--pf-surface)]'
          }`}
        >
          <div>
            <p className="text-xs font-medium text-[var(--pf-ink-secondary)]">
              3 · Habilitados para ruta
            </p>
            <p className="text-xs text-[var(--pf-ink-muted)] mt-0.5">
              {allEvaluated.length > 0
                ? `${Math.round((driversAptoCount / allEvaluated.length) * 100)}% de ${allEvaluated.length} choferes`
                : 'Sin choferes activos'}
            </p>
          </div>
          <span className="font-mono-tech text-2xl font-semibold text-[var(--pf-ok)]">
            {driversAptoCount}
          </span>
        </button>
      </div>

      {/* Search + Recessed Segmented Filter */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder="Buscar por nombre, DNI o CUIT..."
          className="flex-1 max-w-lg"
        />

        <div className="flex items-center overflow-x-auto pb-1 lg:pb-0">
          <SegmentedFilter
            value={filter}
            onChange={setFilter}
            options={[
              { value: 'ALL', label: 'Todos' },
              { value: 'EN_ALTA', label: 'En Alta' },
              { value: 'NO_APTO', label: 'No Aptos' },
              { value: 'APTO', label: 'Aptos' },
              { value: 'ACTIVO', label: 'Activos' },
              { value: 'PROPIO', label: 'Propios (F.931)' },
              { value: 'TERCERO', label: 'Terceros / Mono' },
              ...(bajaEvaluated.length > 0
                ? [{ value: 'BAJA', label: `Baja (${bajaEvaluated.length})` }]
                : []),
            ]}
          />
        </div>
      </div>

      {/* Drivers Compliance Ledger */}
      {evaluated.length === 0 ? (
        <EmptyState
          title="No hay choferes con ese filtro."
          description="Probá limpiar la búsqueda o cambiar el estado seleccionado."
          action={
            hasActiveFilters ? (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setSearch('');
                  setFilter('ALL');
                }}
              >
                Limpiar filtros
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="bg-[var(--pf-surface)] border border-[var(--pf-border)] overflow-hidden">
          <div className="hidden lg:grid lg:grid-cols-12 gap-4 px-4 py-2.5 bg-[var(--pf-inset-subtle)] border-b border-[var(--pf-border)] pf-col-header">
            <div className="col-span-3">Chofer / DNI</div>
            <div className="col-span-2">Empresa / Modalidad</div>
            <div className="col-span-3">Cumplimiento documental</div>
            <div className="col-span-2">Reclamo WhatsApp</div>
            <div className="col-span-2 text-right">Aptitud</div>
          </div>

          <div className="divide-y divide-[var(--pf-divider)]">
            {evaluated.map(({ driver, eval: ev }) => {
              const wa = buildDriverWhatsAppMessage(driver, ev);
              const tone = complianceStatusToTone(ev.aptitude);

              return (
                <div
                  key={driver.id}
                  className="pf-ledger-row px-4 py-2.5 grid grid-cols-1 lg:grid-cols-12 gap-2.5 lg:gap-4 items-center"
                >
                  <button
                    type="button"
                    onClick={() => onSelectDriver(driver.id)}
                    className="lg:col-span-3 text-left flex items-start justify-between lg:block gap-2 min-w-0 cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-semibold text-sm text-[var(--pf-ink)] truncate">
                          {driver.full_name}
                        </span>
                        {driver.onboarding_status === 'EN_ALTA' && (
                          <MetaTag variant="outline">
                            <UserPlus className="w-2.5 h-2.5" />
                            ALTA
                          </MetaTag>
                        )}
                      </div>
                      <p className="font-mono-tech text-xs text-[var(--pf-ink-muted)] mt-0.5">
                        DNI {driver.dni}
                      </p>
                    </div>
                    <div className="lg:hidden">
                      <StatusBadge tone={tone}>{statusLabel(ev.aptitude)}</StatusBadge>
                    </div>
                  </button>

                  <div className="lg:col-span-2 flex items-center lg:flex-col lg:items-start gap-2 lg:gap-0.5 text-[11px]">
                    <CompanyMarker company={driver.company} />
                    <span className="text-[var(--pf-ink-muted)]">
                      {driver.employment_type === 'PROPIO' ? 'Propio (F.931)' : 'Tercero / Mono'}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => onSelectDriver(driver.id)}
                    className="lg:col-span-3 text-left space-y-1.5 cursor-pointer"
                  >
                    <div className="flex justify-between text-[11px] font-mono-tech">
                      <span className="text-[var(--pf-ink-secondary)]">
                        {ev.completedMandatory}/{ev.totalMandatory} requisitos
                      </span>
                      <span className="font-semibold text-[var(--pf-ink)]">
                        {ev.progressPercent}%
                      </span>
                    </div>
                    <ProgressBar
                      percent={ev.progressPercent}
                      tone={tone === 'ok' ? 'ok' : tone === 'warn' ? 'warn' : 'danger'}
                    />
                  </button>

                  <div className="lg:col-span-2 flex items-center justify-between lg:justify-start gap-2">
                    {wa.pendingCount > 0 ? (
                      cleanWhatsAppPhone(driver.phone_whatsapp) ? (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => handleSendWhatsApp(driver, wa.text, wa.pendingCount)}
                        >
                          <MessageCircle className="w-3.5 h-3.5 text-[var(--pf-ok)]" />
                          Reclamar ({wa.pendingCount})
                        </Button>
                      ) : (
                        <Button
                          variant="warning"
                          size="sm"
                          onClick={() => onSelectDriver(driver.id)}
                        >
                          <Phone className="w-3.5 h-3.5" />
                          Cargar WA ({wa.pendingCount})
                        </Button>
                      )
                    ) : (
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-[var(--pf-ok)]">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Sin faltantes
                      </span>
                    )}

                    <Button
                      variant="tertiary"
                      size="sm"
                      className="lg:hidden"
                      onClick={() => onSelectDriver(driver.id)}
                    >
                      Legajo →
                    </Button>
                  </div>

                  <div className="hidden lg:flex lg:col-span-2 items-center justify-end gap-2">
                    <StatusBadge tone={tone}>{statusLabel(ev.aptitude)}</StatusBadge>
                    <Button
                      variant="tertiary"
                      size="sm"
                      onClick={() => onSelectDriver(driver.id)}
                    >
                      Abrir →
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {showDriverModal && renderDriverModal()}
    </div>
  );
}
