import { useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from 'react';
import { motion } from 'framer-motion';
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  ClipboardList,
  Download,
  ExternalLink,
  FileCheck2,
  FileText,
  Fuel,
  Loader2,
  Plus,
  QrCode,
  Receipt,
  Search,
  Share2,
  Trash2,
  Upload,
  Wrench,
  X,
} from 'lucide-react';
import { extractAfipQrFromFile, type AfipQrData } from '../lib/afipQr';
import { companyBadgeStyle, companyLabel, formatDateAr } from '../lib/compliance';
import { getSignedWorkOrderUrl, supabase, validateUploadFile } from '../lib/supabase';
import { DEFAULT_OT_CONDITIONS, generateWorkOrderPdf } from '../lib/workOrderPdf';
import type {
  ActiveSet,
  CompanyName,
  Driver,
  OtCategory,
  OtDraftFromIncident,
  OtProvider,
  OtStatus,
  OtType,
  Vehicle,
  WorkOrder,
} from '../types/fleet';

interface WorkOrdersTabProps {
  workOrders: WorkOrder[];
  providers: OtProvider[];
  vehicles: Vehicle[];
  drivers: Driver[];
  activeSets: ActiveSet[];
  allVehicles: Vehicle[];
  allDrivers: Driver[];
  defaultCompany: CompanyName;
  userId: string;
  userLabel: string;
  initialDraft?: OtDraftFromIncident | null;
  onConsumeDraft?: () => void;
  onReload: () => Promise<void>;
}

const CATEGORIES: { value: OtCategory; label: string }[] = [
  { value: 'COMBUSTIBLE', label: 'Combustible / Gasoil' },
  { value: 'GOMERIA', label: 'Gomería / Neumáticos' },
  { value: 'TALLER', label: 'Taller Mecánico / Eléctrico' },
  { value: 'REPUESTOS', label: 'Compra de Repuestos' },
  { value: 'CONCESIONARIO', label: 'Concesionario Oficial' },
  { value: 'LONERIA', label: 'Lonería / Carpas' },
  { value: 'LAVADERO', label: 'Lavadero' },
  { value: 'OTRO', label: 'Otro / Compra General' },
];

function otStatusBadge(status: OtStatus): string {
  switch (status) {
    case 'EMITIDA':
      return 'bg-sky-100 text-sky-800 border-sky-200';
    case 'EN_CURSO':
      return 'bg-amber-100 text-amber-800 border-amber-200';
    case 'FACTURADA':
      return 'bg-emerald-100 text-emerald-800 border-emerald-200';
    case 'ANULADA':
      return 'bg-slate-200 text-slate-600 border-slate-300';
  }
}

export function WorkOrdersTab({
  workOrders,
  providers,
  allVehicles,
  allDrivers,
  activeSets,
  defaultCompany,
  userId,
  userLabel,
  initialDraft,
  onConsumeDraft,
  onReload,
}: WorkOrdersTabProps) {
  const [subTab, setSubTab] = useState<'orders' | 'providers'>('orders');
  const [statusFilter, setStatusFilter] = useState<'ALL' | OtStatus | 'COMBUSTIBLE'>('ALL');
  const [search, setSearch] = useState('');

  // New OT modal state
  const [showNewOt, setShowNewOt] = useState(false);
  const [otType, setOtType] = useState<OtType>('GENERAL');
  const [otCompany, setOtCompany] = useState<CompanyName>(defaultCompany);
  const [otNumber, setOtNumber] = useState<string>('');
  const [issueDate, setIssueDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [providerId, setProviderId] = useState('');
  const [customProviderName, setCustomProviderName] = useState('');
  const [category, setCategory] = useState<OtCategory>('TALLER');
  const [driverId, setDriverId] = useState('');
  const [customDriverName, setCustomDriverName] = useState('');
  const [vehicleId, setVehicleId] = useState('');
  const [customVehiclePlate, setCustomVehiclePlate] = useState('');
  const [semiId, setSemiId] = useState('');
  const [fuelLiters, setFuelLiters] = useState('');
  const [tasks, setTasks] = useState('');
  const [authorizedBy, setAuthorizedBy] = useState(userLabel);
  const [conditionsText, setConditionsText] = useState(DEFAULT_OT_CONDITIONS);
  const [linkedIncidentId, setLinkedIncidentId] = useState<string | null>(null);
  const [savingOt, setSavingOt] = useState(false);
  const [otError, setOtError] = useState<string | null>(null);
  const [createdBanner, setCreatedBanner] = useState<{
    ot: WorkOrder;
    blob: Blob;
    url: string;
    filename: string;
  } | null>(null);

  // Quick inline provider add inside OT modal
  const [showQuickProvider, setShowQuickProvider] = useState(false);
  const [quickProvName, setQuickProvName] = useState('');
  const [quickProvCat, setQuickProvCat] = useState<OtCategory>('TALLER');

  // Edit / Invoice modal state
  const [editingOt, setEditingOt] = useState<WorkOrder | null>(null);
  const [editStatus, setEditStatus] = useState<OtStatus>('EMITIDA');
  const [editInvoiceNum, setEditInvoiceNum] = useState('');
  const [editFinalAmount, setEditFinalAmount] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [invoiceFile, setInvoiceFile] = useState<File | null>(null);
  const [scanningQr, setScanningQr] = useState(false);
  const [qrResult, setQrResult] = useState<AfipQrData | null>(null);
  const [qrNotice, setQrNotice] = useState<string | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);

  // Provider Catalog modal state
  const [showProvModal, setShowProvModal] = useState(false);
  const [provName, setProvName] = useState('');
  const [provCat, setProvCat] = useState<OtCategory>('TALLER');
  const [provPhone, setProvPhone] = useState('');
  const [provAddress, setProvAddress] = useState('');
  const [savingProv, setSavingProv] = useState(false);

  const activeProviders = useMemo(
    () => providers.filter((p) => p.is_active).sort((a, b) => a.name.localeCompare(b.name)),
    [providers]
  );
  const modalProviders = useMemo(
    () =>
      activeProviders.filter((p) =>
        otType === 'GASOIL' ? p.category === 'COMBUSTIBLE' : p.category !== 'COMBUSTIBLE'
      ),
    [activeProviders, otType]
  );
  const modalCategories = useMemo(
    () =>
      otType === 'GASOIL'
        ? CATEGORIES.filter((c) => c.value === 'COMBUSTIBLE')
        : CATEGORIES.filter((c) => c.value !== 'COMBUSTIBLE'),
    [otType]
  );
  const activeTractorsAndChasis = useMemo(
    () =>
      allVehicles
        .filter((v) => v.status !== 'BAJA' && v.asset_type !== 'SEMI')
        .sort((a, b) => a.plate.localeCompare(b.plate)),
    [allVehicles]
  );
  const activeSemis = useMemo(
    () =>
      allVehicles
        .filter((v) => v.status !== 'BAJA' && v.asset_type === 'SEMI')
        .sort((a, b) => a.plate.localeCompare(b.plate)),
    [allVehicles]
  );
  const activeDrivers = useMemo(
    () =>
      allDrivers
        .filter((d) => d.onboarding_status !== 'BAJA')
        .sort((a, b) => a.full_name.localeCompare(b.full_name)),
    [allDrivers]
  );
  const currentSets = useMemo(() => activeSets.filter((s) => !s.ended_at), [activeSets]);

  async function fetchNextNumber(comp: CompanyName, type: OtType) {
    const { data } = await supabase.rpc('next_ot_number', {
      p_company: comp,
      p_ot_type: type,
    });
    if (typeof data === 'number') {
      setOtNumber(String(data));
    } else {
      const base = type === 'GASOIL' ? 120 : comp === 'OTAPEYA' ? 143 : 808;
      const maxLocal = workOrders
        .filter((w) => w.company === comp && w.ot_type === type)
        .reduce((m, w) => Math.max(m, w.ot_number), base);
      setOtNumber(String(maxLocal + 1));
    }
  }

  // Auto-open New OT modal pre-filled when triggered from a Fleet Incident
  useEffect(() => {
    if (!initialDraft) return;
    setSubTab('orders');
    setOtError(null);
    setCreatedBanner(null);
    setOtType('GENERAL');
    setOtCompany(initialDraft.company);
    setIssueDate(new Date().toISOString().slice(0, 10));
    setCategory(initialDraft.category === 'COMBUSTIBLE' ? 'TALLER' : initialDraft.category);
    setQuickProvCat(initialDraft.category === 'COMBUSTIBLE' ? 'TALLER' : initialDraft.category);
    setProviderId('');
    setCustomProviderName('');
    setVehicleId(initialDraft.vehicleId ?? '');
    setCustomVehiclePlate(initialDraft.vehicleId ? '' : initialDraft.vehiclePlate);
    setSemiId(initialDraft.semiId ?? '');
    setDriverId(initialDraft.driverId ?? '');
    setCustomDriverName('');
    setFuelLiters('');
    setTasks(initialDraft.tasks);
    setAuthorizedBy(userLabel);
    setConditionsText(DEFAULT_OT_CONDITIONS);
    setLinkedIncidentId(initialDraft.incidentId);
    setShowQuickProvider(false);
    setShowNewOt(true);
    fetchNextNumber(initialDraft.company, 'GENERAL');
    onConsumeDraft?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialDraft]);

  async function openNewOtModal(type: OtType) {
    setOtError(null);
    setCreatedBanner(null);
    setLinkedIncidentId(null);
    setOtType(type);
    setOtCompany(defaultCompany);
    setIssueDate(new Date().toISOString().slice(0, 10));
    setCategory(type === 'GASOIL' ? 'COMBUSTIBLE' : 'TALLER');
    setQuickProvCat(type === 'GASOIL' ? 'COMBUSTIBLE' : 'TALLER');
    setProviderId('');
    setCustomProviderName('');
    setDriverId('');
    setCustomDriverName('');
    setVehicleId('');
    setCustomVehiclePlate('');
    setSemiId('');
    setFuelLiters('');
    setTasks(type === 'GASOIL' ? 'Cargar gasoil' : '');
    setAuthorizedBy(userLabel);
    setConditionsText(DEFAULT_OT_CONDITIONS);
    setShowQuickProvider(false);
    setShowNewOt(true);
    await fetchNextNumber(defaultCompany, type);
  }

  async function handleCompanySwitch(next: CompanyName) {
    setOtCompany(next);
    await fetchNextNumber(next, otType);
  }

  function handleSelectProvider(id: string) {
    setProviderId(id);
    const prov = providers.find((p) => p.id === id);
    if (prov) {
      setCategory(prov.category);
      if (prov.category === 'COMBUSTIBLE' && !tasks.trim()) {
        setTasks('Carga de gasoil autorizada.');
      }
    }
  }

  function handleSelectVehicle(vId: string) {
    setVehicleId(vId);
    const veh = allVehicles.find((v) => v.id === vId);
    if (!veh) return;

    // Auto-switch company to vehicle's company & update next OT number
    if (veh.company !== otCompany) {
      handleCompanySwitch(veh.company);
    }

    // Auto-couple driver & semi from Active Sets!
    const matchSet = currentSets.find((s) => s.tractor_id === vId);
    if (matchSet) {
      if (matchSet.driver_id) setDriverId(matchSet.driver_id);
      if (matchSet.semi_id) setSemiId(matchSet.semi_id);
    }
  }

  function handleSelectDriver(dId: string) {
    setDriverId(dId);
    const drv = allDrivers.find((d) => d.id === dId);
    if (!drv) return;

    const matchSet = currentSets.find((s) => s.driver_id === dId);
    if (matchSet) {
      if (!vehicleId && matchSet.tractor_id) {
        setVehicleId(matchSet.tractor_id);
        const veh = allVehicles.find((v) => v.id === matchSet.tractor_id);
        if (veh && veh.company !== otCompany) {
          handleCompanySwitch(veh.company);
        }
      }
      if (!semiId && matchSet.semi_id) setSemiId(matchSet.semi_id);
    } else if (drv.company !== otCompany) {
      handleCompanySwitch(drv.company);
    }
  }

  async function handleQuickAddProvider() {
    if (!quickProvName.trim()) return;
    const { data, error } = await supabase
      .from('ot_providers')
      .insert({ name: quickProvName.trim(), category: quickProvCat })
      .select()
      .single();
    if (error) {
      setOtError(`No se pudo crear el proveedor: ${error.message}`);
      return;
    }
    await onReload();
    if (data) {
      setProviderId(data.id);
      setCategory(data.category as OtCategory);
    }
    setQuickProvName('');
    setShowQuickProvider(false);
  }

  async function handleCreateWorkOrder(e: FormEvent) {
    e.preventDefault();
    setOtError(null);

    const selectedProv = providers.find((p) => p.id === providerId);
    const finalProviderName = selectedProv?.name || customProviderName.trim();
    if (!finalProviderName) {
      setOtError('Seleccioná un proveedor habitual o escribí uno eventual.');
      return;
    }

    const parsedNum = Number(otNumber);
    if (!parsedNum || parsedNum <= 0) {
      setOtError('Ingresá un número de OT válido.');
      return;
    }

    if (!tasks.trim()) {
      setOtError('Describí la tarea, compra o carga de gasoil a autorizar.');
      return;
    }

    setSavingOt(true);
    try {
      const selectedDriver = allDrivers.find((d) => d.id === driverId);
      const selectedVehicle = allVehicles.find((v) => v.id === vehicleId);
      const selectedSemi = allVehicles.find((v) => v.id === semiId);

      const finalDriverName = selectedDriver?.full_name || customDriverName.trim() || null;
      const finalVehiclePlate = selectedVehicle?.plate || customVehiclePlate.trim().toUpperCase() || null;
      const finalSemiPlate = selectedSemi?.plate || null;
      const litersVal = fuelLiters ? Number(fuelLiters) : null;
      if (litersVal !== null && (!Number.isFinite(litersVal) || litersVal < 0)) {
        setOtError('Ingresá una cantidad de litros válida mayor o igual a 0.');
        setSavingOt(false);
        return;
      }

      // 1. Generate Official PDF matching Interprovincial / Otapeya letterhead
      const pdfResult = await generateWorkOrderPdf({
        company: otCompany,
        otType,
        otNumber: parsedNum,
        issueDate,
        category: otType === 'GASOIL' ? 'COMBUSTIBLE' : category,
        providerName: finalProviderName,
        driverName: finalDriverName,
        vehiclePlate: finalVehiclePlate,
        vehicleDetail: selectedVehicle
          ? [selectedVehicle.brand, selectedVehicle.model].filter(Boolean).join(' ')
          : null,
        semiPlate: finalSemiPlate,
        tasks: tasks.trim(),
        fuelLiters: litersVal,
        authorizedBy: authorizedBy.trim() || 'Administración',
        conditionsText: conditionsText.trim() || DEFAULT_OT_CONDITIONS,
      });

      // 2. Upload PDF automatically into organized Cloud Folder in Supabase Storage
      const yearFolder = issueDate.slice(0, 4) || String(new Date().getFullYear());
      const subFolder = otType === 'GASOIL' ? 'GASOIL' : 'TALLER_COMPRAS';
      const cloudPath = `${otCompany}/${yearFolder}/${subFolder}/${pdfResult.filename}`;
      const { error: uploadErr } = await supabase.storage
        .from('ordenes-trabajo')
        .upload(cloudPath, pdfResult.blob, {
          contentType: 'application/pdf',
          upsert: true,
        });
      if (uploadErr) throw uploadErr;

      // 3. Save structured Work Order record in Postgres
      const { data: insertedOt, error: insErr } = await supabase
        .from('work_orders')
        .insert({
          company: otCompany,
          ot_type: otType,
          ot_number: parsedNum,
          issue_date: issueDate,
          category: otType === 'GASOIL' ? 'COMBUSTIBLE' : category,
          provider_id: selectedProv?.id ?? null,
          provider_name: finalProviderName,
          driver_id: selectedDriver?.id ?? null,
          driver_name: finalDriverName,
          vehicle_id: selectedVehicle?.id ?? null,
          vehicle_plate: finalVehiclePlate,
          semi_id: selectedSemi?.id ?? null,
          semi_plate: finalSemiPlate,
          tasks: tasks.trim(),
          fuel_liters: litersVal,
          authorized_by: authorizedBy.trim() || 'Administración',
          conditions_text: conditionsText.trim() || DEFAULT_OT_CONDITIONS,
          status: 'EMITIDA',
          pdf_path: cloudPath,
          pdf_name: pdfResult.filename,
          created_by: userId,
        })
        .select()
        .single();

      if (insErr) throw insErr;

      // If created from a Fleet Incident, link the OT and move incident to EN_TALLER automatically
      if (linkedIncidentId && insertedOt) {
        await supabase
          .from('fleet_incidents')
          .update({ work_order_id: insertedOt.id, status: 'EN_TALLER' })
          .eq('id', linkedIncidentId);
        setLinkedIncidentId(null);
      }

      const blobUrl = URL.createObjectURL(pdfResult.blob);
      setCreatedBanner({
        ot: insertedOt as WorkOrder,
        blob: pdfResult.blob,
        url: blobUrl,
        filename: pdfResult.filename,
      });
      setShowNewOt(false);
      await onReload();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Error al emitir la OT';
      if (msg.includes('uq_work_orders_company')) {
        setOtError(
          `Ya existe la ${otType === 'GASOIL' ? 'OT Gasoil' : 'OT'} N° ${otNumber} para ${companyLabel(otCompany)}. Cambiá el número.`
        );
      } else {
        setOtError(msg);
      }
    } finally {
      setSavingOt(false);
    }
  }

  async function openCloudFile(path: string | null) {
    if (!path) return;
    const url = await getSignedWorkOrderUrl(path);
    if (url) window.open(url, '_blank', 'noopener,noreferrer');
    else alert('No se pudo abrir el archivo de la nube.');
  }

  async function shareWorkOrderPdf(ot: WorkOrder, prebuiltBlob?: Blob, prebuiltFilename?: string) {
    try {
      let blob = prebuiltBlob;
      const filename = prebuiltFilename || ot.pdf_name || `OT_${ot.ot_number}.pdf`;

      if (!blob && ot.pdf_path) {
        const { data, error } = await supabase.storage
          .from('ordenes-trabajo')
          .download(ot.pdf_path);
        if (!error && data) blob = data;
      }

      if (blob) {
        const file = new File([blob], filename, { type: 'application/pdf' });
        const nav = navigator as Navigator & { canShare?: (d?: ShareData) => boolean };
        if (typeof nav.share === 'function' && (!nav.canShare || nav.canShare({ files: [file] }))) {
          await nav.share({
            title: `Orden de Trabajo N° ${ot.ot_number}`,
            text: `OT N° ${ot.ot_number} (${companyLabel(ot.company)}) — ${ot.provider_name} — ${ot.vehicle_plate || ''}`,
            files: [file],
          });
          return;
        }
        // Fallback desktop: download PDF + open WhatsApp text summary
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 5000);
      }
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
    }
  }

  function openEditModal(ot: WorkOrder) {
    setEditingOt(ot);
    setEditStatus(ot.status);
    setEditInvoiceNum(ot.invoice_number ?? '');
    setEditFinalAmount(ot.final_amount ? String(ot.final_amount) : '');
    setEditNotes(ot.notes ?? '');
    setInvoiceFile(null);
    setScanningQr(false);
    setQrResult(null);
    setQrNotice(null);
  }

  async function handleInvoiceFileSelected(e: ChangeEvent<HTMLInputElement>) {
    const picked = e.target.files?.[0] ?? null;
    setQrResult(null);
    setQrNotice(null);
    if (!picked) {
      setInvoiceFile(null);
      return;
    }

    const validationError = validateUploadFile(picked, 15);
    if (validationError) {
      setInvoiceFile(null);
      setQrNotice(validationError);
      e.target.value = '';
      return;
    }

    setInvoiceFile(picked);

    setScanningQr(true);
    try {
      const parsed = await extractAfipQrFromFile(picked);
      if (parsed) {
        setQrResult(parsed);
        setEditInvoiceNum(parsed.formattedNumber);
        setEditFinalAmount(String(parsed.importeArs));
        setEditStatus('FACTURADA');
      } else {
        setQrNotice(
          'No se detectó un QR AFIP/ARCA legible en este archivo. Podés cargar el número de comprobante y el monto manualmente.'
        );
      }
    } catch {
      setQrNotice(
        'No se pudo escanear el QR de este archivo. Podés cargar el comprobante y el monto manualmente.'
      );
    } finally {
      setScanningQr(false);
    }
  }

  async function handleSaveEditOt(e: FormEvent) {
    e.preventDefault();
    if (!editingOt) return;
    setSavingEdit(true);
    try {
      const parsedFinalAmount = editFinalAmount ? Number(editFinalAmount) : null;
      if (parsedFinalAmount !== null && (!Number.isFinite(parsedFinalAmount) || parsedFinalAmount < 0)) {
        setQrNotice('El precio final debe ser un monto válido mayor o igual a 0.');
        return;
      }

      const oldInvoicePath = editingOt.invoice_file_path;
      let invPath = oldInvoicePath;
      let invName = editingOt.invoice_file_name;

      if (invoiceFile) {
        const safe = invoiceFile.name.replace(/[^a-zA-Z0-9._-]/g, '_');
        const yearFolder = editingOt.issue_date.slice(0, 4);
        invPath = `${editingOt.company}/${yearFolder}/FACTURA_OT_${editingOt.ot_number}_${Date.now()}_${safe}`;
        invName = invoiceFile.name;
        const { error: upErr } = await supabase.storage
          .from('ordenes-trabajo')
          .upload(invPath, invoiceFile, { upsert: true });
        if (upErr) throw upErr;
      }

      const { error } = await supabase
        .from('work_orders')
        .update({
          status: editStatus,
          invoice_number: editInvoiceNum.trim() || null,
          final_amount: parsedFinalAmount,
          notes: editNotes.trim() || null,
          invoice_file_path: invPath,
          invoice_file_name: invName,
        })
        .eq('id', editingOt.id);
      if (error) throw error;

      if (invoiceFile && oldInvoicePath && oldInvoicePath !== invPath) {
        await supabase.storage.from('ordenes-trabajo').remove([oldInvoicePath]);
      }

      // If this OT is now FACTURADA, automatically resolve any linked fleet incident!
      if (editStatus === 'FACTURADA') {
        await supabase
          .from('fleet_incidents')
          .update({
            status: 'RESUELTO',
            resolved_at: new Date().toISOString(),
          })
          .eq('work_order_id', editingOt.id)
          .neq('status', 'RESUELTO');
      }

      setEditingOt(null);
      await onReload();
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleDeleteOt(ot: WorkOrder) {
    if (!confirm(`¿Eliminar la OT N° ${ot.ot_number} (${companyLabel(ot.company)}) y su archivo en la nube?`)) return;
    const filesToDelete = [ot.pdf_path, ot.invoice_file_path].filter((p): p is string => Boolean(p));
    if (filesToDelete.length > 0) {
      await supabase.storage.from('ordenes-trabajo').remove(filesToDelete);
    }
    await supabase.from('work_orders').delete().eq('id', ot.id);
    await onReload();
  }

  async function handleCreateProvider(e: FormEvent) {
    e.preventDefault();
    if (!provName.trim()) return;
    setSavingProv(true);
    try {
      const { error } = await supabase.from('ot_providers').insert({
        name: provName.trim(),
        category: provCat,
        phone: provPhone.trim() || null,
        address: provAddress.trim() || null,
      });
      if (error) {
        alert(error.message);
        return;
      }
      setShowProvModal(false);
      setProvName('');
      setProvPhone('');
      setProvAddress('');
      await onReload();
    } finally {
      setSavingProv(false);
    }
  }

  async function handleToggleProvider(p: OtProvider) {
    await supabase.from('ot_providers').update({ is_active: !p.is_active }).eq('id', p.id);
    await onReload();
  }

  async function handleDeleteProvider(p: OtProvider) {
    if (!confirm(`¿Quitar al proveedor "${p.name}" del catálogo? (Las OTs viejas conservan su nombre).`)) return;
    await supabase.from('ot_providers').delete().eq('id', p.id);
    await onReload();
  }

  // Filter work orders
  const filteredOrders = useMemo(() => {
    return workOrders.filter((ot) => {
      if (statusFilter === 'COMBUSTIBLE' && ot.category !== 'COMBUSTIBLE') return false;
      if (
        statusFilter !== 'ALL' &&
        statusFilter !== 'COMBUSTIBLE' &&
        ot.status !== statusFilter
      ) {
        return false;
      }
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        const hay = `${ot.ot_number} ${ot.provider_name} ${ot.driver_name ?? ''} ${ot.vehicle_plate ?? ''} ${ot.semi_plate ?? ''} ${ot.tasks} ${ot.invoice_number ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [workOrders, statusFilter, search]);

  const pendingInvoiceCount = workOrders.filter(
    (w) => w.status === 'EMITIDA' || w.status === 'EN_CURSO'
  ).length;
  const invoicedTotal = workOrders
    .filter((w) => w.status === 'FACTURADA' && w.final_amount)
    .reduce((acc, w) => acc + Number(w.final_amount || 0), 0);

  return (
    <div className="space-y-4">
      {/* Animated Sliding Sub-tabs (Dosely style) */}
      <div className="flex rounded-full bg-white border border-slate-200 p-1">
        {(
          [
            ['orders', `Órdenes de Trabajo (${workOrders.length})`, ClipboardList],
            ['providers', `Proveedores (${activeProviders.length})`, Building2],
          ] as const
        ).map(([val, lbl, Icon]) => {
          const active = subTab === val;
          return (
            <button
              key={val}
              type="button"
              onClick={() => setSubTab(val)}
              className={`relative flex-1 py-2.5 px-3 rounded-full text-xs font-extrabold flex items-center justify-center gap-1.5 transition ${
                active ? 'text-white' : 'text-slate-600'
              }`}
            >
              {active && (
                <motion.div
                  layoutId="orders-subtab-pill"
                  transition={{ type: 'spring', stiffness: 440, damping: 32 }}
                  className="absolute inset-0 rounded-full bg-[#0f3d3a]"
                />
              )}
              <span className="relative z-10 flex items-center gap-1.5">
                <Icon className="w-4 h-4" />
                {lbl}
              </span>
            </button>
          );
        })}
      </div>

      {subTab === 'orders' ? (
        <>
          {/* Quick Created Banner */}
          {createdBanner && (
            <div className="p-4 rounded-2xl bg-emerald-50 border-2 border-emerald-400 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-start gap-2.5">
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-extrabold text-sm text-emerald-950">
                      ¡OT N° {createdBanner.ot.ot_number} ({companyLabel(createdBanner.ot.company)}) emitida y guardada en la nube!
                    </p>
                    <p className="text-xs text-emerald-800 mt-0.5">
                      Guardada en carpeta nube: <span className="font-mono">{createdBanner.ot.pdf_path}</span>
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setCreatedBanner(null)}
                  className="p-1 text-emerald-700 hover:bg-emerald-100 rounded-lg"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() =>
                    shareWorkOrderPdf(createdBanner.ot, createdBanner.blob, createdBanner.filename)
                  }
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold"
                >
                  <Share2 className="w-4 h-4" />
                  Compartir PDF (WhatsApp)
                </button>
                <button
                  type="button"
                  onClick={() => window.open(createdBanner.url, '_blank', 'noopener,noreferrer')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold"
                >
                  <ExternalLink className="w-4 h-4" />
                  Ver PDF Online
                </button>
                <a
                  href={createdBanner.url}
                  download={createdBanner.filename}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-emerald-300 text-emerald-900 text-xs font-bold"
                >
                  <Download className="w-4 h-4" />
                  Descargar
                </a>
              </div>
            </div>
          )}

          {/* Header + Action Buttons */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div>
              <h2 className="text-lg font-extrabold text-slate-900">
                Órdenes de Trabajo y Gasoil
              </h2>
              <p className="text-xs text-slate-500">
                PDF oficial con membrete Interprovincial / Otapeya archivado automáticamente en la nube.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => openNewOtModal('GASOIL')}
                className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-extrabold"
              >
                <Fuel className="w-4 h-4" />
                OT Gasoil
              </button>
              <button
                type="button"
                onClick={() => openNewOtModal('GENERAL')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-extrabold"
              >
                <Plus className="w-4 h-4" />
                Nueva OT
              </button>
            </div>
          </div>

          {/* Mini KPIs */}
          <div className="grid grid-cols-3 gap-2.5">
            <div className="bg-white p-3.5 rounded-2xl border border-slate-200">
              <p className="text-[10px] font-bold text-slate-500 uppercase">Total Emitidas</p>
              <p className="text-2xl font-extrabold text-slate-900 mt-0.5">{workOrders.length}</p>
            </div>
            <div className="bg-white p-3.5 rounded-2xl border border-slate-200">
              <p className="text-[10px] font-bold text-amber-600 uppercase">Pend. Factura</p>
              <p className="text-2xl font-extrabold text-amber-600 mt-0.5">{pendingInvoiceCount}</p>
            </div>
            <div className="bg-white p-3.5 rounded-2xl border border-slate-200">
              <p className="text-[10px] font-bold text-emerald-700 uppercase">Facturado</p>
              <p className="text-lg sm:text-xl font-extrabold text-emerald-700 mt-1 truncate">
                ${invoicedTotal.toLocaleString('es-AR')}
              </p>
            </div>
          </div>

          {/* Search & Filters */}
          <div className="space-y-2">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar por N° OT, patente, chofer, proveedor o tarea..."
                className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-white border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
            </div>

            <div className="flex gap-1.5 overflow-x-auto pb-1">
              {(
                [
                  ['ALL', 'Todas'],
                  ['EMITIDA', 'Emitidas'],
                  ['EN_CURSO', 'En Curso'],
                  ['FACTURADA', 'Facturadas'],
                  ['COMBUSTIBLE', 'Solo Gasoil'],
                  ['ANULADA', 'Anuladas'],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setStatusFilter(val)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold shrink-0 transition ${
                    statusFilter === val
                      ? 'bg-slate-900 text-white'
                      : 'bg-white text-slate-600 border border-slate-200'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* Orders List */}
          {filteredOrders.length === 0 ? (
            <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-8 text-center space-y-2">
              <Wrench className="w-8 h-8 text-slate-300 mx-auto" />
              <p className="text-sm font-bold text-slate-700">Todavía no hay Órdenes de Trabajo cargadas</p>
              <p className="text-xs text-slate-500">
                Tocá <strong>Nueva OT</strong> o <strong>OT Gasoil</strong> para emitir la N° 809 (Interprovincial) o N° 144 (Otapeya).
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {filteredOrders.map((ot) => (
                <div
                  key={ot.id}
                  className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs space-y-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span
                          className={`font-extrabold text-base ${
                            ot.ot_type === 'GASOIL' ? 'text-amber-700' : 'text-slate-900'
                          }`}
                        >
                          {ot.ot_type === 'GASOIL' ? `OT Gasoil N° ${ot.ot_number}` : `OT N° ${ot.ot_number}`}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-md border text-[10px] font-bold ${companyBadgeStyle(ot.company)}`}
                        >
                          {companyLabel(ot.company)}
                        </span>
                        <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[10px] font-bold">
                          {ot.category}
                        </span>
                        <span className="text-[11px] text-slate-400 font-medium">
                          {formatDateAr(ot.issue_date)}
                        </span>
                      </div>
                      <p className="text-sm font-bold text-slate-800 mt-1">{ot.provider_name}</p>
                    </div>
                    <span
                      className={`px-2.5 py-1 rounded-full text-[10px] font-extrabold border shrink-0 ${otStatusBadge(ot.status)}`}
                    >
                      {ot.status.replace('_', ' ')}
                    </span>
                  </div>

                  {/* Coupled Driver + Vehicle + Semi */}
                  <div className="flex flex-wrap gap-1.5 text-xs">
                    {ot.vehicle_plate && (
                      <span className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-800 font-bold">
                        Unidad: {ot.vehicle_plate}
                      </span>
                    )}
                    {ot.semi_plate && (
                      <span className="px-2.5 py-1 rounded-lg bg-sky-50 text-sky-800 border border-sky-200 font-bold">
                        Semi: {ot.semi_plate}
                      </span>
                    )}
                    {ot.driver_name && (
                      <span className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 font-semibold">
                        Chofer: {ot.driver_name}
                      </span>
                    )}
                    {ot.fuel_liters && (
                      <span className="px-2.5 py-1 rounded-lg bg-amber-50 text-amber-900 border border-amber-200 font-bold">
                        {ot.fuel_liters} Lts Gasoil
                      </span>
                    )}
                    {ot.final_amount && (
                      <span className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200 font-bold">
                        ${Number(ot.final_amount).toLocaleString('es-AR')}
                        {ot.invoice_number ? ` · Fact. ${ot.invoice_number}` : ''}
                      </span>
                    )}
                  </div>

                  <p className="text-xs text-slate-700 bg-slate-50 border border-slate-100 rounded-xl p-2.5 whitespace-pre-line">
                    {ot.tasks}
                  </p>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 flex-wrap">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {ot.pdf_path && (
                        <>
                          <button
                            type="button"
                            onClick={() => openCloudFile(ot.pdf_path)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-sky-50 hover:bg-sky-100 text-sky-800 border border-sky-200 text-xs font-bold"
                          >
                            <FileText className="w-3.5 h-3.5" />
                            Ver PDF
                          </button>
                          <button
                            type="button"
                            onClick={() => shareWorkOrderPdf(ot)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-xs font-bold"
                          >
                            <Share2 className="w-3.5 h-3.5" />
                            WhatsApp
                          </button>
                        </>
                      )}
                      {ot.invoice_file_path && (
                        <button
                          type="button"
                          onClick={() => openCloudFile(ot.invoice_file_path)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-violet-50 hover:bg-violet-100 text-violet-800 border border-violet-200 text-xs font-bold"
                        >
                          <FileCheck2 className="w-3.5 h-3.5" />
                          Ver Factura
                        </button>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => openEditModal(ot)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold"
                      >
                        <Receipt className="w-3.5 h-3.5" />
                        Estado / Factura
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteOt(ot)}
                        className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50"
                        title="Eliminar OT"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      ) : (
        /* Providers Catalog Tab */
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-extrabold text-slate-900">Proveedores Habituales</h2>
              <p className="text-xs text-slate-500">
                Agregá, desactivá o quitá talleres, repuesteras y estaciones de servicio en cualquier momento.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowProvModal(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-bold shrink-0"
            >
              <Plus className="w-4 h-4" />
              Nuevo Proveedor
            </button>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 divide-y divide-slate-100 overflow-hidden">
            {providers
              .slice()
              .sort((a, b) => a.name.localeCompare(b.name))
              .map((p) => (
                <div
                  key={p.id}
                  className={`p-3.5 flex items-center justify-between gap-3 ${!p.is_active ? 'opacity-50' : ''}`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="font-bold text-sm text-slate-900">{p.name}</p>
                      <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 text-[10px] font-bold">
                        {p.category}
                      </span>
                    </div>
                    {(p.phone || p.address) && (
                      <p className="text-xs text-slate-500 mt-0.5">
                        {[p.phone, p.address].filter(Boolean).join(' · ')}
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleToggleProvider(p)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold ${
                        p.is_active
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-slate-200 text-slate-600'
                      }`}
                    >
                      {p.is_active ? 'Activo' : 'Inactivo'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteProvider(p)}
                      className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50"
                      title="Eliminar proveedor"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
          </div>
        </div>
      )}

      {/* === MODAL: NUEVA ORDEN DE TRABAJO === */}
      {showNewOt && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white w-full sm:max-w-xl rounded-t-3xl sm:rounded-2xl max-h-[94vh] flex flex-col shadow-2xl overflow-hidden">
            <div
              className={`px-5 py-4 flex items-center justify-between shrink-0 ${
                otType === 'GASOIL' ? 'bg-amber-500 text-slate-950' : 'bg-slate-950 text-white'
              }`}
            >
              <div>
                <h3 className="font-extrabold text-base flex items-center gap-2">
                  {otType === 'GASOIL' ? (
                    <>
                      <Fuel className="w-5 h-5" />
                      Emitir Orden de Gasoil
                    </>
                  ) : (
                    'Emitir Nueva Orden de Trabajo'
                  )}
                </h3>
                <p
                  className={`text-xs ${
                    otType === 'GASOIL' ? 'text-slate-900/80' : 'text-slate-300'
                  }`}
                >
                  {otType === 'GASOIL'
                    ? 'Numeración propia de Gasoil (serie 121+) y solo proveedores de combustible.'
                    : 'Genera el PDF oficial y lo archiva automáticamente en tu carpeta de la nube.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowNewOt(false)}
                className={`p-1.5 rounded-xl ${
                  otType === 'GASOIL'
                    ? 'hover:bg-amber-600/30 text-slate-900'
                    : 'hover:bg-slate-800 text-slate-300'
                }`}
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateWorkOrder} className="flex-1 overflow-y-auto p-5 space-y-4">
              {otError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{otError}</span>
                </div>
              )}

              {/* Company + Number + Date */}
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    ['INTERPROVINCIAL', 'Interprovincial SRL'],
                    ['OTAPEYA', 'Otapeya Logística SA'],
                  ] as const
                ).map(([val, lbl]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => handleCompanySwitch(val)}
                    className={`py-2.5 px-3 rounded-xl text-xs font-extrabold border transition ${
                      otCompany === val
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

              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">
                    N° OT *
                  </label>
                  <input
                    type="number"
                    required
                    value={otNumber}
                    onChange={(e) => setOtNumber(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm font-extrabold"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">
                    Fecha *
                  </label>
                  <input
                    type="date"
                    required
                    value={issueDate}
                    onChange={(e) => setIssueDate(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">
                    Rubro
                  </label>
                  <select
                    value={category}
                    disabled={otType === 'GASOIL'}
                    onChange={(e) => setCategory(e.target.value as OtCategory)}
                    className="w-full px-2.5 py-2.5 rounded-xl border border-slate-300 text-xs font-semibold bg-white disabled:bg-amber-50 disabled:text-amber-950"
                  >
                    {modalCategories.map((c) => (
                      <option key={c.value} value={c.value}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Coupled Vehicle + Semi + Driver */}
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                <p className="text-[11px] font-bold text-slate-500 uppercase">
                  Unidad, Semi y Chofer (al elegir unidad se completa chofer/semi/empresa solo)
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Tractor / Chasis
                    </label>
                    <select
                      value={vehicleId}
                      onChange={(e) => handleSelectVehicle(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold bg-white"
                    >
                      <option value="">— Seleccionar patente —</option>
                      {activeTractorsAndChasis.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.plate} · {v.brand || v.asset_type} ({companyLabel(v.company)})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Semirremolque (opcional)
                    </label>
                    <select
                      value={semiId}
                      onChange={(e) => setSemiId(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold bg-white"
                    >
                      <option value="">— Sin semirremolque —</option>
                      {activeSemis.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.plate} ({companyLabel(v.company)})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {!vehicleId && (
                  <input
                    type="text"
                    value={customVehiclePlate}
                    onChange={(e) => setCustomVehiclePlate(e.target.value)}
                    placeholder="O escribir equipo/patente manual (ej. SAMPI)"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white"
                  />
                )}

                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Chofer / Empleado autorizado
                  </label>
                  <select
                    value={driverId}
                    onChange={(e) => handleSelectDriver(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold bg-white"
                  >
                    <option value="">— Seleccionar chofer —</option>
                    {activeDrivers.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.full_name} ({companyLabel(d.company)})
                      </option>
                    ))}
                  </select>
                  {!driverId && (
                    <input
                      type="text"
                      value={customDriverName}
                      onChange={(e) => setCustomDriverName(e.target.value)}
                      placeholder="O escribir nombre eventual (ej. operario SAMPI / depósito)"
                      className="w-full mt-2 px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white"
                    />
                  )}
                </div>
              </div>

              {/* Provider Selector + Inline Add */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-[11px] font-bold text-slate-500 uppercase">
                    {otType === 'GASOIL'
                      ? 'Estación / Proveedor de Gasoil *'
                      : 'Asignado a (Proveedor) *'}
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowQuickProvider((v) => !v)}
                    className="text-xs font-bold text-sky-700 hover:underline"
                  >
                    {showQuickProvider ? 'Cancelar nuevo' : '+ Agregar proveedor nuevo'}
                  </button>
                </div>

                {showQuickProvider ? (
                  <div className="p-3 rounded-xl bg-sky-50 border border-sky-200 space-y-2">
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={quickProvName}
                        onChange={(e) => setQuickProvName(e.target.value)}
                        placeholder={
                          otType === 'GASOIL'
                            ? 'Ej. Shell / Puma / YPF...'
                            : 'Nombre del proveedor nuevo...'
                        }
                        className="flex-1 px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white"
                      />
                      <select
                        value={quickProvCat}
                        disabled={otType === 'GASOIL'}
                        onChange={(e) => setQuickProvCat(e.target.value as OtCategory)}
                        className="px-2.5 py-2 rounded-xl border border-slate-300 text-xs bg-white disabled:bg-amber-50"
                      >
                        {modalCategories.map((c) => (
                          <option key={c.value} value={c.value}>
                            {c.value}
                          </option>
                        ))}
                      </select>
                    </div>
                    <button
                      type="button"
                      onClick={handleQuickAddProvider}
                      className="px-3 py-1.5 rounded-lg bg-sky-600 text-white text-xs font-bold"
                    >
                      Guardar y seleccionar
                    </button>
                  </div>
                ) : (
                  <>
                    <select
                      value={providerId}
                      onChange={(e) => handleSelectProvider(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm font-semibold bg-white"
                    >
                      <option value="">
                        {otType === 'GASOIL'
                          ? '— Elegir estación (Petroeste, Cucchiara, Axion, YPF Ruta) —'
                          : '— Elegir proveedor habitual —'}
                      </option>
                      {modalProviders.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} {otType === 'GASOIL' ? '' : `(${p.category})`}
                        </option>
                      ))}
                    </select>
                    {!providerId && (
                      <input
                        type="text"
                        value={customProviderName}
                        onChange={(e) => setCustomProviderName(e.target.value)}
                        placeholder="O escribir proveedor eventual sin guardar en catálogo..."
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                      />
                    )}
                  </>
                )}
              </div>

              {category === 'COMBUSTIBLE' && (
                <div>
                  <label className="block text-[11px] font-bold text-amber-700 uppercase mb-1">
                    Litros de Gasoil autorizados (opcional)
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    value={fuelLiters}
                    onChange={(e) => setFuelLiters(e.target.value)}
                    placeholder="Ej. 90 o 250"
                    className="w-full px-3 py-2.5 rounded-xl border border-amber-300 bg-amber-50/40 text-sm font-bold"
                  />
                </div>
              )}

              {/* Tasks */}
              <div>
                <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">
                  Tareas a realizar / Compra o carga autorizada *
                </label>
                <textarea
                  rows={4}
                  required
                  value={tasks}
                  onChange={(e) => setTasks(e.target.value)}
                  placeholder="Ej. Reparación de neumático radial, parche y balanceo de dos ruedas..."
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">
                    Autorizado por (firma)
                  </label>
                  <input
                    type="text"
                    value={authorizedBy}
                    onChange={(e) => setAuthorizedBy(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold"
                  />
                </div>
              </div>

              <details className="text-xs text-slate-600">
                <summary className="cursor-pointer font-semibold text-slate-700">
                  Ver / editar texto de CONDICIONES del PDF
                </summary>
                <textarea
                  rows={4}
                  value={conditionsText}
                  onChange={(e) => setConditionsText(e.target.value)}
                  className="w-full mt-2 px-3 py-2 rounded-xl border border-slate-300 text-xs"
                />
              </details>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowNewOt(false)}
                  className="px-4 py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-600"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingOt}
                  className="px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-extrabold flex items-center gap-2 disabled:opacity-50"
                >
                  {savingOt ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Generando y archivando...
                    </>
                  ) : (
                    <>
                      <FileText className="w-4 h-4" />
                      Emitir OT y Guardar en Nube
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* === MODAL: EDITAR ESTADO Y ADJUNTAR FACTURA === */}
      {editingOt && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h3 className="font-bold text-slate-900">
                  OT N° {editingOt.ot_number} — Estado y Factura
                </h3>
                <p className="text-xs text-slate-500">{editingOt.provider_name}</p>
              </div>
              <button
                type="button"
                onClick={() => setEditingOt(null)}
                className="p-1.5 rounded-lg hover:bg-slate-100"
              >
                <X className="w-5 h-5 text-slate-500" />
              </button>
            </div>
            <form onSubmit={handleSaveEditOt} className="p-5 space-y-4 max-h-[82vh] overflow-y-auto">
              {/* Upload Invoice first -> auto-reads AFIP/ARCA QR */}
              <div>
                <label className="block text-xs font-bold text-slate-600 uppercase mb-1.5 flex items-center gap-1.5">
                  <QrCode className="w-4 h-4 text-sky-600" />
                  Subir Factura (lee el QR AFIP/ARCA automático)
                </label>
                <label className="flex flex-col items-center justify-center gap-1.5 p-4 border-2 border-dashed border-sky-300 bg-sky-50/40 rounded-xl cursor-pointer hover:border-sky-500 transition">
                  {scanningQr ? (
                    <Loader2 className="w-5 h-5 text-sky-600 animate-spin" />
                  ) : (
                    <Upload className="w-5 h-5 text-sky-600" />
                  )}
                  <span className="text-xs font-bold text-slate-800 text-center">
                    {scanningQr
                      ? 'Leyendo código QR AFIP/ARCA de la factura...'
                      : invoiceFile
                        ? `Factura cargada: ${invoiceFile.name}`
                        : editingOt.invoice_file_name
                          ? `Reemplazar factura (${editingOt.invoice_file_name})`
                          : 'Tocá para subir PDF o sacar foto a la factura'}
                  </span>
                  <span className="text-[11px] text-slate-500 text-center">
                    Completa automáticamente N° de comprobante, monto final y estado FACTURADA
                  </span>
                  <input
                    type="file"
                    accept="application/pdf,image/*"
                    onChange={handleInvoiceFileSelected}
                    className="hidden"
                  />
                </label>
              </div>

              {/* QR Success Box + CUIT Cross-Check */}
              {qrResult && (
                <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-300 space-y-1.5 text-xs">
                  <div className="flex items-center gap-1.5 font-extrabold text-emerald-950">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>
                      QR AFIP/ARCA leído: {qrResult.tipoCmpLabel} ({qrResult.formattedNumber})
                    </span>
                  </div>
                  <p className="text-emerald-900">
                    Total:{' '}
                    <strong>
                      ${qrResult.importeArs.toLocaleString('es-AR', { minimumFractionDigits: 2 })}
                    </strong>
                    {qrResult.moneda !== 'PES'
                      ? ` (${qrResult.moneda} ${qrResult.importe} · cotiz. ${qrResult.cotizacion})`
                      : ''}
                    {qrResult.fecha ? ` · Fecha: ${formatDateAr(qrResult.fecha)}` : ''}
                  </p>
                  <p className="text-[11px] text-emerald-800">
                    {qrResult.cuitEmisor ? `CUIT Emisor: ${qrResult.cuitEmisor}` : ''}
                    {qrResult.nroDocRec ? ` · Receptor: ${qrResult.nroDocRec}` : ''}
                    {qrResult.codAut ? ` · CAE: ${qrResult.codAut}` : ''}
                  </p>

                  {editingOt.company === 'INTERPROVINCIAL' &&
                    qrResult.nroDocRec === '33-71733189-9' && (
                      <p className="mt-1 p-2 rounded-lg bg-amber-100 border border-amber-300 text-amber-950 font-bold text-[11px]">
                        Atención: esta factura está emitida a CUIT 33-71733189-9 (Otapeya Logística SA), pero la OT es de Interprovincial.
                      </p>
                    )}

                  {editingOt.company === 'OTAPEYA' &&
                    qrResult.nroDocRec &&
                    qrResult.nroDocRec !== '33-71733189-9' && (
                      <p className="mt-1 p-2 rounded-lg bg-amber-100 border border-amber-300 text-amber-950 font-bold text-[11px]">
                        Atención: la OT es de Otapeya (CUIT 33-71733189-9), pero esta factura figura emitida al CUIT {qrResult.nroDocRec}.
                      </p>
                    )}
                </div>
              )}

              {qrNotice && (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
                  <span>{qrNotice}</span>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-600 uppercase mb-1">
                    N° Comprobante / Factura
                  </label>
                  <input
                    type="text"
                    value={editInvoiceNum}
                    onChange={(e) => setEditInvoiceNum(e.target.value)}
                    placeholder="A-0001-00004821"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-600 uppercase mb-1">
                    Precio Final ($)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    value={editFinalAmount}
                    onChange={(e) => setEditFinalAmount(e.target.value)}
                    placeholder="185450.50"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-600 uppercase mb-1.5">
                  Estado de la OT
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {(['EMITIDA', 'EN_CURSO', 'FACTURADA', 'ANULADA'] as OtStatus[]).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setEditStatus(st)}
                      className={`py-2 rounded-xl text-xs font-bold border ${
                        editStatus === st
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-600 border-slate-200'
                      }`}
                    >
                      {st.replace('_', ' ')}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-600 uppercase mb-1">
                  Observaciones
                </label>
                <textarea
                  rows={2}
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingOt(null)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingEdit || scanningQr}
                  className="px-5 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold disabled:opacity-60"
                >
                  {savingEdit ? 'Guardando...' : 'Guardar Cambios'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* === MODAL: NUEVO PROVEEDOR === */}
      {showProvModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <h3 className="font-bold text-slate-900">Agregar Proveedor Habitual</h3>
              <button
                type="button"
                onClick={() => setShowProvModal(false)}
                className="p-1.5 rounded-lg hover:bg-slate-100"
              >
                <X className="w-5 h-5 text-slate-500" />
              </button>
            </div>
            <form onSubmit={handleCreateProvider} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-600 uppercase mb-1">
                  Nombre del Proveedor *
                </label>
                <input
                  type="text"
                  required
                  value={provName}
                  onChange={(e) => setProvName(e.target.value)}
                  placeholder="Ej. Gomería Sur / Taller López"
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-600 uppercase mb-1">
                  Rubro principal
                </label>
                <select
                  value={provCat}
                  onChange={(e) => setProvCat(e.target.value as OtCategory)}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm bg-white"
                >
                  {CATEGORIES.map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-600 uppercase mb-1">
                    Teléfono (opcional)
                  </label>
                  <input
                    type="text"
                    value={provPhone}
                    onChange={(e) => setProvPhone(e.target.value)}
                    placeholder="291-..."
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-600 uppercase mb-1">
                    Dirección (opcional)
                  </label>
                  <input
                    type="text"
                    value={provAddress}
                    onChange={(e) => setProvAddress(e.target.value)}
                    placeholder="Bahía Blanca"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowProvModal(false)}
                  className="px-4 py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-600"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingProv}
                  className="px-5 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-bold disabled:opacity-60"
                >
                  {savingProv ? 'Guardando...' : 'Guardar Proveedor'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
