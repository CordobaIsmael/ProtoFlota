import { useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Edit3,
  ExternalLink,
  FileStack,
  FileText,
  Gauge,
  Layers,
  Plus,
  Radio,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import type { PdfBundleInitialSelection } from './PdfBundleModal';
import {
  evaluateVehicle,
  formatDateAr,
  friendlyDbError,
  statusLabel,
} from '../lib/compliance';
import { getSignedWorkOrderUrl, removeUnreferencedComplianceFiles, supabase } from '../lib/supabase';
import type {
  AssetType,
  CompanyName,
  ComplianceDocument,
  DocumentRequirement,
  EvaluatedItem,
  GpsProvider,
  OperationScope,
  OwnershipType,
  Vehicle,
  VehicleStatus,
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

interface FleetTabProps {
  vehicles: Vehicle[];
  requirements: DocumentRequirement[];
  documents: ComplianceDocument[];
  workOrders: WorkOrder[];
  userId: string;
  defaultCompany: CompanyName;
  selectedVehicleId: string | null;
  initialStatusFilter?: string;
  onSelectVehicle: (id: string | null) => void;
  onOpenPdfBundle: (sel: PdfBundleInitialSelection) => void;
  onOpenBulkUpload: (entity: AssetType) => void;
  onReload: () => Promise<void>;
}

export function FleetTab({
  vehicles,
  requirements,
  documents,
  workOrders,
  userId,
  defaultCompany,
  selectedVehicleId,
  initialStatusFilter,
  onSelectVehicle,
  onOpenPdfBundle,
  onOpenBulkUpload,
  onReload,
}: FleetTabProps) {
  const [typeFilter, setTypeFilter] = useState<'ALL' | AssetType>('ALL');
  const [statusFilter, setStatusFilter] = useState<string>(initialStatusFilter || 'ALL');
  const [search, setSearch] = useState('');
  const [showVehicleModal, setShowVehicleModal] = useState(false);
  const [editingVehicle, setEditingVehicle] = useState<Vehicle | null>(null);
  const [activeDocEdit, setActiveDocEdit] = useState<{
    vehicle: Vehicle;
    item: EvaluatedItem;
  } | null>(null);
  const [confirmDeleteVehicle, setConfirmDeleteVehicle] = useState<Vehicle | null>(null);
  const [deletingVehicle, setDeletingVehicle] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  // Form state
  const [company, setCompany] = useState<CompanyName>(defaultCompany);
  const [plate, setPlate] = useState('');
  const [internalCode, setInternalCode] = useState('');
  const [assetType, setAssetType] = useState<AssetType>('TRACTOR');
  const [operationScope, setOperationScope] = useState<OperationScope>('LARGA_DISTANCIA');
  const [ownership, setOwnership] = useState<OwnershipType>('PROPIO');
  const [ownerName, setOwnerName] = useState('');
  const [brand, setBrand] = useState('');
  const [model, setModel] = useState('');
  const [year, setYear] = useState('');
  const [hasSenasa, setHasSenasa] = useState(false);
  const [gpsProvider, setGpsProvider] = useState<GpsProvider>('MEGATRANS');
  const [gpsDeviceId, setGpsDeviceId] = useState('');
  const [odometerKm, setOdometerKm] = useState('0');
  const [vehicleStatus, setVehicleStatus] = useState<VehicleStatus>('ACTIVO');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  function openNewVehicle() {
    setEditingVehicle(null);
    setCompany(defaultCompany);
    setPlate('');
    setInternalCode('');
    setAssetType('TRACTOR');
    setOperationScope('LARGA_DISTANCIA');
    setOwnership('PROPIO');
    setOwnerName('');
    setBrand('');
    setModel('');
    setYear('');
    setHasSenasa(false);
    setGpsProvider('MEGATRANS');
    setGpsDeviceId('');
    setOdometerKm('0');
    setVehicleStatus('ACTIVO');
    setNotes('');
    setFormError(null);
    setShowVehicleModal(true);
  }

  function openEditVehicle(v: Vehicle) {
    setEditingVehicle(v);
    setCompany(v.company ?? 'INTERPROVINCIAL');
    setPlate(v.plate);
    setInternalCode(v.internal_code ?? '');
    setAssetType(v.asset_type);
    setOperationScope(v.operation_scope);
    setOwnership(v.ownership);
    setOwnerName(v.owner_name ?? '');
    setBrand(v.brand ?? '');
    setModel(v.model ?? '');
    setYear(v.year ? String(v.year) : '');
    setHasSenasa(v.has_senasa);
    setGpsProvider(v.gps_provider);
    setGpsDeviceId(v.gps_device_id ?? '');
    setOdometerKm(String(v.odometer_km ?? 0));
    setVehicleStatus(v.status);
    setNotes(v.notes ?? '');
    setFormError(null);
    setShowVehicleModal(true);
  }

  async function handleSaveVehicle(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    const normalizedPlate = plate.trim().toUpperCase().replace(/\s+/g, '');
    if (!normalizedPlate) {
      setFormError('Ingresá la patente.');
      return;
    }

    const parsedYear = year.trim() ? Number(year) : null;
    if (parsedYear !== null && (!Number.isInteger(parsedYear) || parsedYear < 1950 || parsedYear > 2035)) {
      setFormError('Ingresá un año válido entre 1950 y 2035.');
      return;
    }

    const parsedOdo = odometerKm.trim() ? Number(odometerKm) : 0;
    if (!Number.isFinite(parsedOdo) || parsedOdo < 0) {
      setFormError('El kilometraje debe ser mayor o igual a 0.');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        company,
        plate: normalizedPlate,
        internal_code: internalCode.trim() || null,
        asset_type: assetType,
        operation_scope: operationScope,
        ownership,
        owner_name: ownership === 'TERCERO' ? ownerName.trim() || null : null,
        brand: brand.trim() || null,
        model: model.trim() || null,
        year: parsedYear,
        has_senasa: assetType === 'TRACTOR' ? false : hasSenasa,
        gps_provider: gpsProvider,
        gps_device_id: gpsProvider === 'NINGUNO' ? null : gpsDeviceId.trim() || null,
        odometer_km: Math.round(parsedOdo),
        status: vehicleStatus,
        notes: notes.trim() || null,
      };

      if (editingVehicle) {
        const { error } = await supabase
          .from('vehicles')
          .update(payload)
          .eq('id', editingVehicle.id);
        if (error) throw error;
      } else {
        const { data, error } = await supabase
          .from('vehicles')
          .insert(payload)
          .select()
          .single();
        if (error) throw error;
        if (data) onSelectVehicle(data.id);
      }

      setShowVehicleModal(false);
      await onReload();
    } catch (err) {
      setFormError(friendlyDbError(err, 'Error al guardar la unidad'));
    } finally {
      setSaving(false);
    }
  }

  async function handleConfirmDeleteVehicle() {
    if (!confirmDeleteVehicle) return;
    setDeletingVehicle(true);
    setActionError(null);
    try {
      const orphanPaths = documents
        .filter((d) => d.vehicle_id === confirmDeleteVehicle.id && d.file_path)
        .map((d) => d.file_path);
      const { error } = await supabase.from('vehicles').delete().eq('id', confirmDeleteVehicle.id);
      if (error) {
        setActionError(`No se pudo eliminar la unidad: ${error.message}`);
        setConfirmDeleteVehicle(null);
        return;
      }
      await removeUnreferencedComplianceFiles(orphanPaths);
      setConfirmDeleteVehicle(null);
      onSelectVehicle(null);
      await onReload();
    } finally {
      setDeletingVehicle(false);
    }
  }

  const selectedVehicle = selectedVehicleId
    ? vehicles.find((v) => v.id === selectedVehicleId) ?? null
    : null;

  if (selectedVehicle) {
    const ev = evaluateVehicle(selectedVehicle, requirements, documents);
    const vehicleOts = workOrders.filter(
      (ot) => ot.vehicle_id === selectedVehicle.id || ot.semi_id === selectedVehicle.id
    );
    const tone = complianceStatusToTone(ev.aptitude);
    const itemRank: Record<EvaluatedItem['status'], number> = {
      VENCIDO: 0,
      SIN_CLAUSULA: 1,
      FALTANTE: 2,
      POR_VENCER: 3,
      VIGENTE: 4,
    };
    const sortedItems = ev.items.slice().sort((a, b) => itemRank[a.status] - itemRank[b.status]);
    const blockingItemsCount = ev.blockingCount;
    const expiringItemsCount = ev.warningCount;

    return (
      <div className="space-y-4">
        {/* Dossier Action Bar */}
        <div className="flex items-center justify-between gap-3 border-b border-[var(--pf-border)] pb-3 flex-wrap">
          <Button variant="tertiary" size="sm" className="-ml-2.5" onClick={() => onSelectVehicle(null)}>
            <ArrowLeft className="w-4 h-4" />
            Volver a Flota
          </Button>
          <div className="flex items-center gap-2">
            <Button
              variant="primary"
              size="sm"
              onClick={() =>
                onOpenPdfBundle(
                  selectedVehicle.asset_type === 'SEMI'
                    ? { semiId: selectedVehicle.id }
                    : { tractorId: selectedVehicle.id }
                )
              }
            >
              <FileStack className="w-3.5 h-3.5" />
              Carpeta PDF
            </Button>
            <Button variant="secondary" size="sm" onClick={() => openEditVehicle(selectedVehicle)}>
              <Edit3 className="w-3.5 h-3.5" />
              Editar unidad
            </Button>
            <IconButton
              variant="danger-ghost"
              size="sm"
              onClick={() => setConfirmDeleteVehicle(selectedVehicle)}
              title="Eliminar unidad"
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

        {ev.aptitude === 'NO_APTO' && (
          <AlertBanner
            tone="danger"
            title={`Unidad NO APTA para salir a ruta (${blockingItemsCount} bloqueo${blockingItemsCount === 1 ? '' : 's'})`}
          >
            Los requisitos vencidos o faltantes aparecen primero en el listado. Hacé clic en cada ítem rojo para cargar o renovar la documentación y habilitar esta unidad.
          </AlertBanner>
        )}

        {ev.aptitude === 'POR_VENCER' && (
          <AlertBanner
            tone="warn"
            title={`Unidad habilitada con ${expiringItemsCount} vencimiento${expiringItemsCount === 1 ? '' : 's'} próximo${expiringItemsCount === 1 ? '' : 's'}`}
          >
            Todavía puede circular, pero conviene gestionar las renovaciones marcadas en ámbar antes de que bloqueen el conjunto.
          </AlertBanner>
        )}

        {/* Split 12-Column Technical Dossier (Sticky Spec Sheet + 2-Col Checklist on 1920px) */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Sticky Spec Sheet */}
          <aside className="lg:col-span-4 2xl:col-span-3 lg:sticky lg:top-[64px] bg-[var(--pf-surface)] border border-[var(--pf-border)]">
            <div className="p-4 border-b border-[var(--pf-divider)] space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="pf-eyebrow">{selectedVehicle.asset_type}</p>
                  <div className="flex items-center gap-2 mt-1 flex-wrap">
                    <h2 className="font-mono-tech text-2xl font-bold tracking-tight text-[var(--pf-ink)]">
                      {selectedVehicle.plate}
                    </h2>
                    {selectedVehicle.internal_code && (
                      <MetaTag variant="inverted">{selectedVehicle.internal_code}</MetaTag>
                    )}
                  </div>
                  <p className="text-xs text-[var(--pf-ink-muted)] mt-1">
                    {[selectedVehicle.brand, selectedVehicle.model, selectedVehicle.year]
                      .filter(Boolean)
                      .join(' ') || 'Sin marca/modelo cargado'}
                  </p>
                </div>
                <StatusBadge tone={tone}>{statusLabel(ev.aptitude)}</StatusBadge>
              </div>

              <div className="pt-2 space-y-1.5">
                <div className="flex justify-between items-baseline text-xs">
                  <span className="font-medium text-[var(--pf-ink-secondary)]">Cumplimiento documental</span>
                  <span className="font-mono-tech font-semibold text-[var(--pf-ink)]">
                    {ev.completedMandatory}/{ev.totalMandatory} ({ev.progressPercent}%)
                  </span>
                </div>
                <ProgressBar
                  percent={ev.progressPercent}
                  tone={tone === 'ok' ? 'ok' : tone === 'warn' ? 'warn' : 'danger'}
                />
              </div>
            </div>

            <dl className="divide-y divide-[var(--pf-divider)] text-xs">
              <div className="px-5 py-2.5 flex items-center justify-between gap-2">
                <dt className="text-[var(--pf-ink-muted)]">Razón Social</dt>
                <dd>
                  <CompanyMarker company={selectedVehicle.company} />
                </dd>
              </div>
              <div className="px-5 py-2.5 flex items-center justify-between gap-2">
                <dt className="text-[var(--pf-ink-muted)]">Propiedad</dt>
                <dd className="font-semibold text-[var(--pf-ink)] text-right">
                  {selectedVehicle.ownership === 'PROPIO'
                    ? 'Propio'
                    : `Tercero${selectedVehicle.owner_name ? ` · ${selectedVehicle.owner_name}` : ''}`}
                </dd>
              </div>
              <div className="px-5 py-2.5 flex items-center justify-between gap-2">
                <dt className="text-[var(--pf-ink-muted)]">Operación</dt>
                <dd className="font-medium text-[var(--pf-ink)]">
                  {selectedVehicle.operation_scope === 'LARGA_DISTANCIA'
                    ? 'Larga Distancia'
                    : selectedVehicle.operation_scope === 'LOCAL'
                      ? 'Distribución Local'
                      : 'Larga Dist. + Local'}
                </dd>
              </div>
              {selectedVehicle.has_senasa && (
                <div className="px-5 py-2.5 flex items-center justify-between gap-2">
                  <dt className="text-[var(--pf-ink-muted)]">Habilitación</dt>
                  <dd className="inline-flex items-center gap-1 font-mono-tech text-[11px] font-semibold text-[var(--pf-ink)]">
                    <ShieldCheck className="w-3.5 h-3.5 text-[var(--pf-ok)]" />
                    SENASA Carga Seca
                  </dd>
                </div>
              )}
              <div className="px-5 py-2.5 flex items-center justify-between gap-2">
                <dt className="text-[var(--pf-ink-muted)] inline-flex items-center gap-1.5">
                  <Radio className="w-3.5 h-3.5" />
                  Rastreo GPS
                </dt>
                <dd className="font-mono-tech text-[11px] font-semibold text-[var(--pf-ink)]">
                  {selectedVehicle.gps_provider}
                  {selectedVehicle.gps_device_id ? ` · ${selectedVehicle.gps_device_id}` : ''}
                </dd>
              </div>
              <div className="px-5 py-2.5 flex items-center justify-between gap-2">
                <dt className="text-[var(--pf-ink-muted)] inline-flex items-center gap-1.5">
                  <Gauge className="w-3.5 h-3.5" />
                  Odómetro
                </dt>
                <dd className="font-mono-tech text-xs font-semibold text-[var(--pf-ink)]">
                  {(selectedVehicle.odometer_km || 0).toLocaleString('es-AR')} km
                </dd>
              </div>
            </dl>
          </aside>

          {/* Right Columns: Compact Checklist (2-col on 1920px) & Coupled OTs */}
          <div className="lg:col-span-8 2xl:col-span-9 space-y-6">
            <section className="space-y-3">
              <SectionHeader
                eyebrow="Legajo Digital"
                title="Documentación Requerida"
                meta="Tocá un requisito para editar"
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
                    item.status === 'FALTANTE'
                      ? 'Cargar →'
                      : item.status === 'VENCIDO' || item.status === 'POR_VENCER'
                        ? 'Renovar →'
                        : 'Ver / Editar';

                  return (
                    <button
                      key={item.requirement.id}
                      type="button"
                      onClick={() => setActiveDocEdit({ vehicle: selectedVehicle, item })}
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
                        <p className="text-xs text-[var(--pf-ink-secondary)] mt-0.5">{item.reason}</p>
                        {item.document?.document_number && (
                          <p className="font-mono-tech text-[11px] text-[var(--pf-ink-muted)] mt-0.5">
                            REF: {item.document.document_number}
                          </p>
                        )}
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
                title="Órdenes de Trabajo de esta Unidad"
                meta={vehicleOts.length}
              />

              {vehicleOts.length === 0 ? (
                <p className="text-xs text-[var(--pf-ink-muted)] py-3">
                  Todavía no tiene Órdenes de Trabajo registradas. Podés emitirlas desde la pestaña{' '}
                  <strong className="text-[var(--pf-ink)]">Órdenes (OT)</strong>.
                </p>
              ) : (
                <div className="divide-y divide-[var(--pf-border)] border-b border-[var(--pf-border)]">
                  {vehicleOts.map((ot) => (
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
                          <MetaTag>{ot.category}</MetaTag>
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
            ownerType="vehicle"
            ownerId={activeDocEdit.vehicle.id}
            ownerLabel={`${activeDocEdit.vehicle.asset_type} ${activeDocEdit.vehicle.plate}`}
            userId={userId}
            onClose={() => setActiveDocEdit(null)}
            onSaved={onReload}
          />
        )}

        {showVehicleModal && renderVehicleModal()}

        {confirmDeleteVehicle && (
          <ConfirmDialog
            tone="danger"
            title={`Eliminar unidad ${confirmDeleteVehicle.plate}`}
            description={
              <>
                Se eliminará permanentemente la unidad{' '}
                <strong className="font-mono-tech text-[var(--pf-ink)]">
                  {confirmDeleteVehicle.plate}
                </strong>{' '}
                del parque móvil.
              </>
            }
            consequence="Esta acción es irreversible: también borrará su documentación adjunta y sus enganches asociados."
            confirmLabel="Eliminar unidad"
            busy={deletingVehicle}
            onConfirm={handleConfirmDeleteVehicle}
            onCancel={() => setConfirmDeleteVehicle(null)}
          />
        )}
      </div>
    );
  }

  // List view — compute status summary before filtering for immediate situational awareness
  const allEvaluated = vehicles
    .filter((v) => v.status !== 'BAJA')
    .map((v) => ({ vehicle: v, eval: evaluateVehicle(v, requirements, documents) }));
  const bajaEvaluated = vehicles
    .filter((v) => v.status === 'BAJA')
    .map((v) => ({ vehicle: v, eval: evaluateVehicle(v, requirements, documents) }));

  const fleetNoAptoCount = allEvaluated.filter((x) => x.eval.aptitude === 'NO_APTO').length;
  const fleetWarnCount = allEvaluated.filter((x) => x.eval.aptitude === 'POR_VENCER').length;
  const fleetAptoCount = allEvaluated.filter((x) => x.eval.aptitude === 'APTO').length;

  const aptRank = { NO_APTO: 0, POR_VENCER: 1, APTO: 2 } as const;
  const sourceList = statusFilter === 'BAJA' ? bajaEvaluated : allEvaluated;
  const evaluated = sourceList
    .filter(({ vehicle, eval: ev }) => {
      if (typeFilter !== 'ALL' && vehicle.asset_type !== typeFilter) return false;
      if (statusFilter !== 'ALL' && statusFilter !== 'BAJA' && ev.aptitude !== statusFilter) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        const hay = `${vehicle.plate} ${vehicle.internal_code ?? ''} ${vehicle.brand ?? ''} ${vehicle.model ?? ''} ${vehicle.gps_provider}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    })
    .sort((a, b) => aptRank[a.eval.aptitude] - aptRank[b.eval.aptitude]);

  const hasActiveFilters = typeFilter !== 'ALL' || statusFilter !== 'ALL' || search.trim() !== '';

  function renderVehicleModal() {
    return (
      <Modal
        eyebrow="Registro de Flota"
        title={editingVehicle ? `Editar Unidad ${editingVehicle.plate}` : 'Alta de Nueva Unidad'}
        size="md"
        onClose={() => setShowVehicleModal(false)}
      >
        <form onSubmit={handleSaveVehicle} className="flex-1 overflow-y-auto p-5 space-y-4">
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

          <div className="grid grid-cols-2 gap-3">
            <Field label="Patente *">
              <TextInput
                type="text"
                required
                mono
                value={plate}
                onChange={(e) => setPlate(e.target.value.toUpperCase())}
                placeholder="AE412KP"
                className="font-bold uppercase"
              />
            </Field>
            <Field label="Interno">
              <TextInput
                type="text"
                mono
                value={internalCode}
                onChange={(e) => setInternalCode(e.target.value)}
                placeholder="T-05 / S-03"
              />
            </Field>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <Field label="Tipo de Unidad *">
              <SelectInput
                value={assetType}
                onChange={(e) => {
                  const next = e.target.value as AssetType;
                  setAssetType(next);
                  if (next === 'SEMI' || next === 'CHASIS') setHasSenasa(true);
                  else setHasSenasa(false);
                }}
              >
                <option value="TRACTOR">Tractor (Motriz)</option>
                <option value="SEMI">Semirremolque</option>
                <option value="CHASIS">Chasis / Utilitario Local</option>
              </SelectInput>
            </Field>
            <Field label="Propiedad">
              <SelectInput
                value={ownership}
                onChange={(e) => setOwnership(e.target.value as OwnershipType)}
              >
                <option value="PROPIO">Propio</option>
                <option value="TERCERO">Tercero (exige autorización)</option>
              </SelectInput>
            </Field>
          </div>

          {ownership === 'TERCERO' && (
            <Field label="Titular / Fletero Dueño">
              <TextInput
                type="text"
                value={ownerName}
                onChange={(e) => setOwnerName(e.target.value)}
                placeholder="Ej. Transporte Norte SRL"
              />
            </Field>
          )}

          <div className="grid grid-cols-3 gap-2">
            <Field label="Marca">
              <TextInput
                type="text"
                value={brand}
                onChange={(e) => setBrand(e.target.value)}
                placeholder="Scania"
              />
            </Field>
            <Field label="Modelo">
              <TextInput
                type="text"
                value={model}
                onChange={(e) => setModel(e.target.value)}
                placeholder="R450"
              />
            </Field>
            <Field label="Año">
              <TextInput
                type="number"
                min={1950}
                max={2035}
                mono
                value={year}
                onChange={(e) => setYear(e.target.value)}
                placeholder="2022"
              />
            </Field>
          </div>

          <div className="grid grid-cols-2 gap-3">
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
            <Field label="Estado Operativo">
              <SelectInput
                value={vehicleStatus}
                onChange={(e) => setVehicleStatus(e.target.value as VehicleStatus)}
              >
                <option value="ACTIVO">Activo</option>
                <option value="TALLER">En Taller</option>
                <option value="BAJA">Baja</option>
              </SelectInput>
            </Field>
          </div>

          {assetType !== 'TRACTOR' && (
            <label className="flex items-start gap-3 p-3 rounded-[4px] bg-[var(--pf-ok-soft)] border border-[var(--pf-ok-border)] cursor-pointer">
              <input
                type="checkbox"
                checked={hasSenasa}
                onChange={(e) => setHasSenasa(e.target.checked)}
                className="w-4 h-4 mt-0.5 accent-[var(--pf-ok)]"
              />
              <div className="text-xs">
                <p className="font-semibold text-[var(--pf-ok)]">
                  Requiere Habilitación SENASA (Carga Seca)
                </p>
                <p className="text-[var(--pf-ink-secondary)] mt-0.5">
                  Controla automáticamente el vencimiento anual de SENASA en el semáforo.
                </p>
              </div>
            </label>
          )}

          <div className="p-3.5 rounded-[4px] bg-[var(--pf-inset-subtle)] border border-[var(--pf-border)] space-y-3">
            <p className="pf-eyebrow">Rastreo GPS y Odómetro</p>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Proveedor GPS">
                <SelectInput
                  value={gpsProvider}
                  onChange={(e) => setGpsProvider(e.target.value as GpsProvider)}
                >
                  <option value="MEGATRANS">Megatrans</option>
                  <option value="GLOBALGPS">GlobalGPS</option>
                  <option value="NINGUNO">Sin GPS</option>
                </SelectInput>
              </Field>
              <Field label="ID / IMEI Equipo">
                <TextInput
                  type="text"
                  mono
                  value={gpsDeviceId}
                  onChange={(e) => setGpsDeviceId(e.target.value)}
                  disabled={gpsProvider === 'NINGUNO'}
                  placeholder="Ej. MT-88401"
                />
              </Field>
            </div>
            <Field label="Kilometraje Actual (km)">
              <TextInput
                type="number"
                min={0}
                mono
                value={odometerKm}
                onChange={(e) => setOdometerKm(e.target.value)}
              />
            </Field>
          </div>

          <Field label="Observaciones (opcional)">
            <TextArea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Ej. Unidad en comodato, observaciones técnicas..."
            />
          </Field>

          <ModalFooter>
            <Button variant="tertiary" onClick={() => setShowVehicleModal(false)}>
              Cancelar
            </Button>
            <Button type="submit" variant="primary" disabled={saving}>
              {saving ? 'Guardando...' : editingVehicle ? 'Guardar Cambios' : 'Crear Unidad'}
            </Button>
          </ModalFooter>
        </form>
      </Modal>
    );
  }

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Parque Móvil · Control Documental"
        title="Flota Activa"
        count={evaluated.length}
        description="Tractores, semirremolques y unidades de distribución local."
        actions={
          <>
            <Button
              variant="secondary"
              size="md"
              onClick={() => onOpenBulkUpload(typeFilter === 'ALL' ? 'TRACTOR' : typeFilter)}
            >
              <Layers className="w-3.5 h-3.5 text-[var(--pf-accent)]" />
              <span className="hidden sm:inline">Carga Masiva</span>
            </Button>
            <Button variant="primary" size="md" onClick={openNewVehicle}>
              <Plus className="w-3.5 h-3.5" />
              Nueva Unidad
            </Button>
          </>
        }
      />

      {/* Proportional Fleet Health Bar — distinct from Dashboard KPI strip */}
      <div className="space-y-2">
        <div className="h-2 w-full bg-[var(--pf-inset)] flex overflow-hidden">
          {allEvaluated.length > 0 && (
            <>
              <div
                style={{ width: `${(fleetAptoCount / allEvaluated.length) * 100}%` }}
                className="h-full bg-[var(--pf-ok)] transition-all duration-200"
                title={`Aptas: ${fleetAptoCount}`}
              />
              <div
                style={{ width: `${(fleetWarnCount / allEvaluated.length) * 100}%` }}
                className="h-full bg-[var(--pf-warn)] transition-all duration-200"
                title={`Por vencer: ${fleetWarnCount}`}
              />
              <div
                style={{ width: `${(fleetNoAptoCount / allEvaluated.length) * 100}%` }}
                className="h-full bg-[var(--pf-danger)] transition-all duration-200"
                title={`No aptas: ${fleetNoAptoCount}`}
              />
            </>
          )}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5">
            <button
              type="button"
              onClick={() => setStatusFilter(statusFilter === 'APTO' ? 'ALL' : 'APTO')}
              className={`inline-flex items-center gap-1.5 cursor-pointer transition ${
                statusFilter === 'APTO'
                  ? 'font-semibold text-[var(--pf-ink)] underline underline-offset-4'
                  : 'text-[var(--pf-ink-secondary)] hover:text-[var(--pf-ink)]'
              }`}
            >
              <span className="w-2 h-2 rounded-[1px] bg-[var(--pf-ok)]" />
              <span>Aptas</span>
              <span className="font-mono-tech font-semibold text-[var(--pf-ink)]">
                {fleetAptoCount}
              </span>
              <span className="font-mono-tech text-[var(--pf-ink-muted)]">
                ({allEvaluated.length > 0 ? Math.round((fleetAptoCount / allEvaluated.length) * 100) : 0}%)
              </span>
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter(statusFilter === 'POR_VENCER' ? 'ALL' : 'POR_VENCER')}
              className={`inline-flex items-center gap-1.5 cursor-pointer transition ${
                statusFilter === 'POR_VENCER'
                  ? 'font-semibold text-[var(--pf-ink)] underline underline-offset-4'
                  : 'text-[var(--pf-ink-secondary)] hover:text-[var(--pf-ink)]'
              }`}
            >
              <span className="w-2 h-2 rounded-[1px] bg-[var(--pf-warn)]" />
              <span>Por vencer</span>
              <span className="font-mono-tech font-semibold text-[var(--pf-warn)]">
                {fleetWarnCount}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter(statusFilter === 'NO_APTO' ? 'ALL' : 'NO_APTO')}
              className={`inline-flex items-center gap-1.5 cursor-pointer transition ${
                statusFilter === 'NO_APTO'
                  ? 'font-semibold text-[var(--pf-ink)] underline underline-offset-4'
                  : 'text-[var(--pf-ink-secondary)] hover:text-[var(--pf-ink)]'
              }`}
            >
              <span className="w-2 h-2 rounded-[1px] bg-[var(--pf-danger)]" />
              <span>No aptas (bloqueadas)</span>
              <span className="font-mono-tech font-semibold text-[var(--pf-danger)]">
                {fleetNoAptoCount}
              </span>
            </button>
          </div>
          <span className="font-mono-tech text-xs text-[var(--pf-ink-muted)]">
            {evaluated.length} de {allEvaluated.length} unidades
          </span>
        </div>
      </div>

      {/* Search + Recessed Segmented Filters */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder="Buscar por patente, interno, marca o GPS..."
          className="flex-1 max-w-lg"
        />

        <div className="flex items-center gap-2 overflow-x-auto pb-1 lg:pb-0">
          <SegmentedFilter
            value={typeFilter}
            onChange={setTypeFilter}
            options={[
              { value: 'ALL', label: 'Todos' },
              { value: 'TRACTOR', label: 'Tractores' },
              { value: 'SEMI', label: 'Semis' },
              { value: 'CHASIS', label: 'Chasis' },
            ]}
          />
          <SegmentedFilter
            value={statusFilter}
            onChange={setStatusFilter}
            accent="brand"
            options={[
              { value: 'ALL', label: 'Todos estados' },
              { value: 'NO_APTO', label: 'No Aptos' },
              { value: 'POR_VENCER', label: 'Por Vencer' },
              { value: 'APTO', label: 'Aptos' },
              ...(bajaEvaluated.length > 0
                ? [{ value: 'BAJA', label: `Baja (${bajaEvaluated.length})` }]
                : []),
            ]}
          />
        </div>
      </div>

      {/* Fleet Structured Specification Ledger */}
      {evaluated.length === 0 ? (
        <EmptyState
          title="No hay unidades que coincidan con esos filtros."
          description="Probá limpiar la búsqueda o cambiar el filtro de estado."
          action={
            hasActiveFilters ? (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setSearch('');
                  setTypeFilter('ALL');
                  setStatusFilter('ALL');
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
            <div className="col-span-3">Patente / Unidad</div>
            <div className="col-span-2">Empresa / Propiedad</div>
            <div className="col-span-2">GPS / Habilitación</div>
            <div className="col-span-3">Estado documental / Próximo hito</div>
            <div className="col-span-2 text-right">Aptitud</div>
          </div>

          <div className="divide-y divide-[var(--pf-divider)]">
            {evaluated.map(({ vehicle, eval: ev }) => {
              const sevOrder: Record<EvaluatedItem['status'], number> = {
                VENCIDO: 0,
                SIN_CLAUSULA: 1,
                FALTANTE: 2,
                POR_VENCER: 3,
                VIGENTE: 4,
              };
              const nextUrgent = ev.items
                .filter((i) => i.requirement.is_mandatory && i.status !== 'VIGENTE')
                .sort((a, b) => sevOrder[a.status] - sevOrder[b.status])[0];
              const tone = complianceStatusToTone(ev.aptitude);

              return (
                <button
                  key={vehicle.id}
                  type="button"
                  onClick={() => onSelectVehicle(vehicle.id)}
                  className="pf-ledger-row w-full text-left px-4 py-2.5 grid grid-cols-1 lg:grid-cols-12 gap-2 lg:gap-4 items-center cursor-pointer"
                >
                  <div className="lg:col-span-3 flex items-center justify-between lg:justify-start gap-3 min-w-0">
                    <div className="min-w-0">
                      <div className="flex items-baseline gap-2 flex-wrap">
                        <span className="font-mono-tech font-semibold text-sm text-[var(--pf-ink)]">
                          {vehicle.plate}
                        </span>
                        {vehicle.internal_code && (
                          <span className="font-mono-tech text-xs font-medium text-[var(--pf-ink-muted)]">
                            · {vehicle.internal_code}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-[var(--pf-ink-muted)] truncate mt-0.5">
                        {vehicle.asset_type} ·{' '}
                        {[vehicle.brand, vehicle.model].filter(Boolean).join(' ') || 'Sin modelo'}
                      </p>
                    </div>

                    <div className="lg:hidden">
                      <StatusBadge tone={tone}>{statusLabel(ev.aptitude)}</StatusBadge>
                    </div>
                  </div>

                  <div className="lg:col-span-2 flex items-center lg:flex-col lg:items-start gap-2 lg:gap-0.5 text-[11px]">
                    <CompanyMarker company={vehicle.company} />
                    <span className="text-[var(--pf-ink-muted)]">
                      {vehicle.ownership === 'TERCERO' ? 'Tercero' : 'Propio'}
                    </span>
                  </div>

                  <div className="lg:col-span-2 flex items-center flex-wrap gap-1.5 text-[11px]">
                    {vehicle.gps_provider !== 'NINGUNO' ? (
                      <span className="font-mono-tech text-[11px] text-[var(--pf-ink-secondary)]">
                        {vehicle.gps_provider}
                      </span>
                    ) : (
                      <span className="text-[var(--pf-ink-faint)]">Sin GPS</span>
                    )}
                    {vehicle.has_senasa && <MetaTag variant="outline">SENASA</MetaTag>}
                  </div>

                  <div className="lg:col-span-3 min-w-0 space-y-1.5">
                    {nextUrgent ? (
                      <p
                        className={`text-xs truncate ${
                          nextUrgent.status === 'POR_VENCER'
                            ? 'text-[var(--pf-warn)]'
                            : 'text-[var(--pf-danger)]'
                        }`}
                      >
                        <strong className="font-semibold">{nextUrgent.requirement.name}:</strong>{' '}
                        {nextUrgent.reason}
                      </p>
                    ) : (
                      <p className="text-xs text-[var(--pf-ok)] flex items-center gap-1.5 truncate">
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">
                          Al día · próx.{' '}
                          <span className="font-mono-tech">
                            {formatDateAr(
                              ev.items
                                .map((i) => i.document?.expiration_date)
                                .filter((d): d is string => Boolean(d))
                                .sort()[0] ?? null
                            )}
                          </span>
                        </span>
                      </p>
                    )}
                    <div className="flex items-center gap-2">
                      <ProgressBar
                        percent={ev.progressPercent}
                        tone={tone === 'ok' ? 'ok' : tone === 'warn' ? 'warn' : 'danger'}
                        size="xs"
                        className="max-w-[180px]"
                      />
                      <span className="font-mono-tech text-[11px] text-[var(--pf-ink-muted)]">
                        {ev.completedMandatory}/{ev.totalMandatory} docs
                      </span>
                    </div>
                  </div>

                  <div className="hidden lg:flex lg:col-span-2 justify-end">
                    <StatusBadge tone={tone}>{statusLabel(ev.aptitude)}</StatusBadge>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {showVehicleModal && renderVehicleModal()}
    </div>
  );
}
