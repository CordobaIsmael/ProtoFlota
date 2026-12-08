import { useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  ClipboardList,
  Edit3,
  ExternalLink,
  FileStack,
  FileText,
  Gauge,
  Layers,
  Plus,
  Radio,
  Search,
  ShieldCheck,
  Trash2,
  Truck,
  X,
} from 'lucide-react';
import type { PdfBundleInitialSelection } from './PdfBundleModal';
import {
  companyBadgeStyle,
  companyLabel,
  evaluateVehicle,
  formatDateAr,
  statusBadgeStyle,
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
        year: year ? Number(year) : null,
        has_senasa: assetType === 'TRACTOR' ? false : hasSenasa,
        gps_provider: gpsProvider,
        gps_device_id: gpsProvider === 'NINGUNO' ? null : gpsDeviceId.trim() || null,
        odometer_km: Number(odometerKm) || 0,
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
      setFormError(err instanceof Error ? err.message : 'Error al guardar la unidad');
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteVehicle(v: Vehicle) {
    if (!confirm(`¿Eliminar la unidad ${v.plate}, su documentación y sus enganches asociados?`)) return;
    const orphanPaths = documents
      .filter((d) => d.vehicle_id === v.id && d.file_path)
      .map((d) => d.file_path);
    const { error } = await supabase.from('vehicles').delete().eq('id', v.id);
    if (error) {
      alert(`No se pudo eliminar la unidad: ${error.message}`);
      return;
    }
    await removeUnreferencedComplianceFiles(orphanPaths);
    onSelectVehicle(null);
    await onReload();
  }

  const selectedVehicle = selectedVehicleId
    ? vehicles.find((v) => v.id === selectedVehicleId) ?? null
    : null;

  if (selectedVehicle) {
    const ev = evaluateVehicle(selectedVehicle, requirements, documents);
    const vehicleOts = workOrders.filter(
      (ot) => ot.vehicle_id === selectedVehicle.id || ot.semi_id === selectedVehicle.id
    );
    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => onSelectVehicle(null)}
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-700 hover:text-slate-950"
          >
            <ArrowLeft className="w-4 h-4" />
            Volver a Flota
          </button>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() =>
                onOpenPdfBundle(
                  selectedVehicle.asset_type === 'SEMI'
                    ? { semiId: selectedVehicle.id }
                    : { tractorId: selectedVehicle.id }
                )
              }
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-xs font-bold text-white"
            >
              <FileStack className="w-3.5 h-3.5" />
              PDF Legajo
            </button>
            <button
              type="button"
              onClick={() => openEditVehicle(selectedVehicle)}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Edit3 className="w-3.5 h-3.5" />
              Editar
            </button>
            <button
              type="button"
              onClick={() => handleDeleteVehicle(selectedVehicle)}
              className="p-2 rounded-xl bg-white border border-slate-200 text-rose-600 hover:bg-rose-50"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Vehicle Header Card */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-2xl font-extrabold text-slate-900 tracking-tight">
                  {selectedVehicle.plate}
                </h2>
                {selectedVehicle.internal_code && (
                  <span className="px-2.5 py-0.5 rounded-lg bg-slate-900 text-white text-xs font-bold">
                    {selectedVehicle.internal_code}
                  </span>
                )}
                <span className="px-2.5 py-0.5 rounded-lg bg-sky-50 text-sky-800 border border-sky-200 text-xs font-bold">
                  {selectedVehicle.asset_type}
                </span>
                <span
                  className={`px-2.5 py-0.5 rounded-lg border text-xs font-bold ${companyBadgeStyle(selectedVehicle.company)}`}
                >
                  {companyLabel(selectedVehicle.company)}
                </span>
              </div>
              <p className="text-sm text-slate-600 mt-1">
                {[selectedVehicle.brand, selectedVehicle.model, selectedVehicle.year]
                  .filter(Boolean)
                  .join(' ') || 'Sin marca/modelo cargado'}
              </p>
            </div>
            <span
              className={`px-3 py-1.5 rounded-full text-xs font-extrabold border shrink-0 ${statusBadgeStyle(ev.aptitude)}`}
            >
              {statusLabel(ev.aptitude)}
            </span>
          </div>

          <div className="flex flex-wrap gap-2 text-xs">
            <span className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 font-semibold">
              {selectedVehicle.ownership === 'PROPIO'
                ? 'Propio'
                : `Tercero${selectedVehicle.owner_name ? `: ${selectedVehicle.owner_name}` : ''}`}
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 font-semibold">
              {selectedVehicle.operation_scope === 'LARGA_DISTANCIA'
                ? 'Larga Distancia'
                : selectedVehicle.operation_scope === 'LOCAL'
                  ? 'Distribución Local'
                  : 'Larga Dist. + Local'}
            </span>
            {selectedVehicle.has_senasa && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200 font-bold">
                <ShieldCheck className="w-3.5 h-3.5" />
                SENASA Carga Seca
              </span>
            )}
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-800 border border-indigo-200 font-semibold">
              <Radio className="w-3.5 h-3.5" />
              GPS: {selectedVehicle.gps_provider}
              {selectedVehicle.gps_device_id ? ` (${selectedVehicle.gps_device_id})` : ''}
            </span>
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 font-semibold">
              <Gauge className="w-3.5 h-3.5" />
              {(selectedVehicle.odometer_km || 0).toLocaleString('es-AR')} km
            </span>
          </div>

          <div>
            <div className="flex justify-between text-xs font-semibold text-slate-600 mb-1">
              <span>Cumplimiento Documental</span>
              <span>
                {ev.completedMandatory} / {ev.totalMandatory} ({ev.progressPercent}%)
              </span>
            </div>
            <div className="h-2.5 w-full rounded-full bg-slate-100 overflow-hidden">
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
        </div>

        {/* Checklist */}
        <div className="space-y-2.5">
          <h3 className="text-sm font-bold text-slate-900">
            Documentación Requerida (tocá para cargar foto/PDF o vencimiento)
          </h3>
          {ev.items.map((item) => (
            <button
              key={item.requirement.id}
              type="button"
              onClick={() => setActiveDocEdit({ vehicle: selectedVehicle, item })}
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
                {item.document?.document_number && (
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    Ref: {item.document.document_number}
                  </p>
                )}
              </div>
              <span
                className={`px-2.5 py-1 rounded-full text-[11px] font-bold border shrink-0 ${statusBadgeStyle(item.status)}`}
              >
                {statusLabel(item.status)}
              </span>
            </button>
          ))}
        </div>

        {/* Coupled Work Orders History for this Vehicle / Semi */}
        <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2.5">
          <h3 className="text-xs font-bold text-slate-700 uppercase flex items-center gap-1.5">
            <ClipboardList className="w-4 h-4 text-sky-600" />
            Órdenes de Trabajo de esta Unidad ({vehicleOts.length})
          </h3>
          {vehicleOts.length === 0 ? (
            <p className="text-xs text-slate-500">
              Todavía no tiene Órdenes de Trabajo registradas. Podés emitirlas desde la pestaña <strong>Órdenes</strong>.
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {vehicleOts.map((ot) => (
                <div key={ot.id} className="py-2.5 flex items-start justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-extrabold text-slate-900">OT N° {ot.ot_number}</span>
                      <span className="text-slate-400">{formatDateAr(ot.issue_date)}</span>
                      <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-bold text-[10px]">
                        {ot.category}
                      </span>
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
      </div>
    );
  }

  // List view
  const evaluated = vehicles
    .filter((v) => v.status !== 'BAJA')
    .map((v) => ({ vehicle: v, eval: evaluateVehicle(v, requirements, documents) }))
    .filter(({ vehicle, eval: ev }) => {
      if (typeFilter !== 'ALL' && vehicle.asset_type !== typeFilter) return false;
      if (statusFilter !== 'ALL' && ev.aptitude !== statusFilter) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        const hay = `${vehicle.plate} ${vehicle.internal_code ?? ''} ${vehicle.brand ?? ''} ${vehicle.model ?? ''} ${vehicle.gps_provider}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

  function renderVehicleModal() {
    return (
      <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
        <div className="bg-white w-full sm:max-w-lg rounded-t-3xl sm:rounded-2xl max-h-[92vh] overflow-y-auto shadow-2xl">
          <div className="sticky top-0 bg-white px-5 py-4 border-b border-slate-100 flex items-center justify-between">
            <h3 className="font-bold text-slate-900">
              {editingVehicle ? `Editar ${editingVehicle.plate}` : 'Alta de Nueva Unidad'}
            </h3>
            <button
              type="button"
              onClick={() => setShowVehicleModal(false)}
              className="p-1.5 rounded-lg hover:bg-slate-100"
            >
              <X className="w-5 h-5 text-slate-500" />
            </button>
          </div>

          <form onSubmit={handleSaveVehicle} className="p-5 space-y-4">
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

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 uppercase mb-1">
                  Patente *
                </label>
                <input
                  type="text"
                  required
                  value={plate}
                  onChange={(e) => setPlate(e.target.value.toUpperCase())}
                  placeholder="AE412KP"
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm font-bold uppercase"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 uppercase mb-1">
                  Interno
                </label>
                <input
                  type="text"
                  value={internalCode}
                  onChange={(e) => setInternalCode(e.target.value)}
                  placeholder="T-05 / S-03"
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 uppercase mb-1">
                  Tipo de Unidad *
                </label>
                <select
                  value={assetType}
                  onChange={(e) => {
                    const next = e.target.value as AssetType;
                    setAssetType(next);
                    if (next === 'SEMI' || next === 'CHASIS') setHasSenasa(true);
                    else setHasSenasa(false);
                  }}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm bg-white"
                >
                  <option value="TRACTOR">Tractor (Motriz)</option>
                  <option value="SEMI">Semirremolque</option>
                  <option value="CHASIS">Chasis / Utilitario Local</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 uppercase mb-1">
                  Propiedad
                </label>
                <select
                  value={ownership}
                  onChange={(e) => setOwnership(e.target.value as OwnershipType)}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm bg-white"
                >
                  <option value="PROPIO">Propio</option>
                  <option value="TERCERO">Tercero (exige autorización)</option>
                </select>
              </div>
            </div>

            {ownership === 'TERCERO' && (
              <div>
                <label className="block text-xs font-semibold text-slate-600 uppercase mb-1">
                  Titular / Fletero Dueño
                </label>
                <input
                  type="text"
                  value={ownerName}
                  onChange={(e) => setOwnerName(e.target.value)}
                  placeholder="Ej. Transporte Norte SRL"
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm"
                />
              </div>
            )}

            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block text-xs font-semibold text-slate-600 uppercase mb-1">Marca</label>
                <input
                  type="text"
                  value={brand}
                  onChange={(e) => setBrand(e.target.value)}
                  placeholder="Scania"
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 uppercase mb-1">Modelo</label>
                <input
                  type="text"
                  value={model}
                  onChange={(e) => setModel(e.target.value)}
                  placeholder="R450"
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 uppercase mb-1">Año</label>
                <input
                  type="number"
                  value={year}
                  onChange={(e) => setYear(e.target.value)}
                  placeholder="2022"
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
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
              <div>
                <label className="block text-xs font-semibold text-slate-600 uppercase mb-1">
                  Estado Operativo
                </label>
                <select
                  value={vehicleStatus}
                  onChange={(e) => setVehicleStatus(e.target.value as VehicleStatus)}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm bg-white"
                >
                  <option value="ACTIVO">Activo</option>
                  <option value="TALLER">En Taller</option>
                  <option value="BAJA">Baja</option>
                </select>
              </div>
            </div>

            {assetType !== 'TRACTOR' && (
              <label className="flex items-center gap-3 p-3 rounded-xl bg-emerald-50 border border-emerald-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={hasSenasa}
                  onChange={(e) => setHasSenasa(e.target.checked)}
                  className="w-5 h-5 accent-emerald-600"
                />
                <div className="text-xs">
                  <p className="font-bold text-emerald-950">Requiere Habilitación SENASA (Carga Seca)</p>
                  <p className="text-emerald-800">
                    Controla automáticamente el vencimiento anual de SENASA en el semáforo.
                  </p>
                </div>
              </label>
            )}

            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
              <p className="text-xs font-bold text-slate-700 uppercase">Rastreo GPS y Odómetro</p>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                    Proveedor GPS
                  </label>
                  <select
                    value={gpsProvider}
                    onChange={(e) => setGpsProvider(e.target.value as GpsProvider)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
                  >
                    <option value="MEGATRANS">Megatrans</option>
                    <option value="GLOBALGPS">GlobalGPS</option>
                    <option value="NINGUNO">Sin GPS</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                    ID / IMEI Equipo
                  </label>
                  <input
                    type="text"
                    value={gpsDeviceId}
                    onChange={(e) => setGpsDeviceId(e.target.value)}
                    disabled={gpsProvider === 'NINGUNO'}
                    placeholder="Ej. MT-88401"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm disabled:bg-slate-100"
                  />
                </div>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                  Kilometraje Actual (km)
                </label>
                <input
                  type="number"
                  value={odometerKm}
                  onChange={(e) => setOdometerKm(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowVehicleModal(false)}
                className="px-4 py-2.5 rounded-xl border border-slate-200 text-sm font-semibold text-slate-600"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2.5 rounded-xl bg-slate-900 text-white text-sm font-semibold disabled:opacity-60"
              >
                {saving ? 'Guardando...' : editingVehicle ? 'Guardar Cambios' : 'Crear Unidad'}
              </button>
            </div>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-extrabold text-slate-900">Flota ({evaluated.length})</h2>
          <p className="text-xs text-slate-500">Tractores, semirremolques y distribución local</p>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => onOpenBulkUpload(typeFilter === 'ALL' ? 'TRACTOR' : typeFilter)}
            className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-900 border border-emerald-200 text-xs font-bold"
          >
            <Layers className="w-4 h-4" />
            <span className="hidden sm:inline">Carga Masiva</span>
          </button>
          <button
            type="button"
            onClick={openNewVehicle}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-bold hover:bg-slate-800"
          >
            <Plus className="w-4 h-4" />
            Nueva Unidad
          </button>
        </div>
      </div>

      {/* Search + filters */}
      <div className="space-y-2.5">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por patente, interno, marca o GPS..."
            className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-white border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500"
          />
        </div>

        <div className="flex gap-1.5 overflow-x-auto pb-1">
          {(
            [
              ['ALL', 'Todos'],
              ['TRACTOR', 'Tractores'],
              ['SEMI', 'Semis'],
              ['CHASIS', 'Chasis Local'],
            ] as const
          ).map(([val, label]) => (
            <button
              key={val}
              type="button"
              onClick={() => setTypeFilter(val)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold shrink-0 transition ${
                typeFilter === val
                  ? 'bg-slate-900 text-white'
                  : 'bg-white text-slate-600 border border-slate-200'
              }`}
            >
              {label}
            </button>
          ))}
          <div className="w-px bg-slate-200 mx-1 shrink-0" />
          {(
            [
              ['ALL', 'Cualquier estado'],
              ['NO_APTO', 'No Aptos'],
              ['POR_VENCER', 'Por Vencer'],
              ['APTO', 'Aptos'],
            ] as const
          ).map(([val, label]) => (
            <button
              key={val}
              type="button"
              onClick={() => setStatusFilter(val)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold shrink-0 transition ${
                statusFilter === val
                  ? 'bg-sky-600 text-white'
                  : 'bg-white text-slate-600 border border-slate-200'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Cards */}
      {evaluated.length === 0 ? (
        <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-8 text-center text-sm text-slate-500">
          No hay unidades con esos filtros.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {evaluated.map(({ vehicle, eval: ev }) => {
            const nextUrgent = ev.items.find((i) => i.status !== 'VIGENTE');
            return (
              <button
                key={vehicle.id}
                type="button"
                onClick={() => onSelectVehicle(vehicle.id)}
                className="text-left bg-white p-4 rounded-2xl border border-slate-200 hover:border-sky-300 shadow-xs transition space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-slate-100 flex items-center justify-center shrink-0">
                      <Truck className="w-5 h-5 text-slate-700" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="font-extrabold text-slate-900">{vehicle.plate}</span>
                        {vehicle.internal_code && (
                          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-800 text-white">
                            {vehicle.internal_code}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-500 truncate">
                        {vehicle.asset_type} · {[vehicle.brand, vehicle.model].filter(Boolean).join(' ') || 'Sin modelo'}
                      </p>
                    </div>
                  </div>
                  <span
                    className={`px-2.5 py-1 rounded-full text-[10px] font-extrabold border shrink-0 ${statusBadgeStyle(ev.aptitude)}`}
                  >
                    {statusLabel(ev.aptitude)}
                  </span>
                </div>

                <div className="flex flex-wrap gap-1.5 text-[11px]">
                  <span
                    className={`px-2 py-0.5 rounded-md border font-bold ${companyBadgeStyle(vehicle.company)}`}
                  >
                    {companyLabel(vehicle.company)}
                  </span>
                  {vehicle.has_senasa && (
                    <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 font-bold">
                      SENASA
                    </span>
                  )}
                  {vehicle.ownership === 'TERCERO' && (
                    <span className="px-2 py-0.5 rounded-md bg-purple-50 text-purple-700 font-bold">
                      Tercero
                    </span>
                  )}
                  {vehicle.gps_provider !== 'NINGUNO' && (
                    <span className="px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 font-semibold">
                      {vehicle.gps_provider}
                    </span>
                  )}
                  <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 font-semibold">
                    {ev.completedMandatory}/{ev.totalMandatory} docs
                  </span>
                </div>

                {nextUrgent ? (
                  <p className="text-xs text-rose-700 bg-rose-50/80 px-2.5 py-1.5 rounded-xl truncate">
                    <strong>{nextUrgent.requirement.name}:</strong> {nextUrgent.reason}
                  </p>
                ) : (
                  <p className="text-xs text-emerald-700 bg-emerald-50/80 px-2.5 py-1.5 rounded-xl flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    Toda la documentación vigente (próx. control{' '}
                    {formatDateAr(
                      ev.items
                        .map((i) => i.document?.expiration_date)
                        .filter((d): d is string => Boolean(d))
                        .sort()[0] ?? null
                    )}
                    )
                  </p>
                )}
              </button>
            );
          })}
        </div>
      )}

      {showVehicleModal && renderVehicleModal()}
    </div>
  );
}
