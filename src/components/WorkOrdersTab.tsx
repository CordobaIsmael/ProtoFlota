import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Building2,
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
  Share2,
  Trash2,
  Upload,
  Wrench,
} from 'lucide-react';
import type { AfipQrData } from '../lib/afipQr';
import { companyLabel, formatDateAr, friendlyDbError, todayLocalIso } from '../lib/compliance';
import { formatFileSize, getSignedWorkOrderUrl, prepareUploadFile, supabase } from '../lib/supabase';

const DEFAULT_OT_CONDITIONS = `Sin excepción, requerimos que al momento de devolver la flota:
- Se entregue informe correspondiente al trabajo realizado.
- Se entregue la factura correspondiente.
- Se entregue esta orden de trabajo adjunta a la factura.`;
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
import {
  AlertBanner,
  Button,
  ChoiceOption,
  CompanyMarker,
  ConfirmDialog,
  EmptyState,
  Field,
  FileDropzone,
  IconButton,
  MetaTag,
  MetricCell,
  MetricStrip,
  Modal,
  ModalFooter,
  PageHeader,
  SearchInput,
  SegmentedFilter,
  SelectInput,
  StatusBadge,
  TabBar,
  TextArea,
  TextInput,
  type StatusTone,
} from './ui';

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
  initialSearch?: string | null;
  onConsumeSearch?: () => void;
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

function otStatusTone(status: OtStatus): StatusTone {
  switch (status) {
    case 'EMITIDA':
      return 'info';
    case 'EN_CURSO':
      return 'warn';
    case 'FACTURADA':
      return 'ok';
    case 'ANULADA':
      return 'neutral';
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
  initialSearch,
  onConsumeSearch,
  onReload,
}: WorkOrdersTabProps) {
  const [subTab, setSubTab] = useState<'orders' | 'providers'>('orders');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'PENDIENTES' | OtStatus | 'COMBUSTIBLE'>('ALL');
  const [search, setSearch] = useState('');

  // New OT modal state
  const [showNewOt, setShowNewOt] = useState(false);
  const [otType, setOtType] = useState<OtType>('GENERAL');
  const [otCompany, setOtCompany] = useState<CompanyName>(defaultCompany);
  const [otNumber, setOtNumber] = useState<string>('');
  const [issueDate, setIssueDate] = useState(() => todayLocalIso());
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
  const [readingInvoice, setReadingInvoice] = useState(false);
  const [invoiceFileError, setInvoiceFileError] = useState<string | null>(null);
  const [scanningQr, setScanningQr] = useState(false);
  const [qrResult, setQrResult] = useState<AfipQrData | null>(null);
  const [qrNotice, setQrNotice] = useState<string | null>(null);
  const [editError, setEditError] = useState<string | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [provError, setProvError] = useState<string | null>(null);
  const [confirmDeleteOt, setConfirmDeleteOt] = useState<WorkOrder | null>(null);
  const [confirmDeleteProv, setConfirmDeleteProv] = useState<OtProvider | null>(null);
  const [deletingBusy, setDeletingBusy] = useState(false);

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

  // Clean up blob URL when createdBanner changes or component unmounts
  useEffect(() => {
    const url = createdBanner?.url;
    return () => {
      if (url) {
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
      }
    };
  }, [createdBanner]);

  // Apply search filter when jumping to a specific OT from Command Palette
  useEffect(() => {
    if (!initialSearch) return;
    setSubTab('orders');
    setStatusFilter('ALL');
    setSearch(initialSearch);
    onConsumeSearch?.();
  }, [initialSearch, onConsumeSearch]);

  // Auto-open New OT modal pre-filled when triggered from a Fleet Incident
  useEffect(() => {
    if (!initialDraft) return;
    setSubTab('orders');
    setOtError(null);
    setCreatedBanner(null);
    setOtType('GENERAL');
    setOtCompany(initialDraft.company);
    setIssueDate(todayLocalIso());
    setCategory(initialDraft.category === 'COMBUSTIBLE' ? 'TALLER' : initialDraft.category);
    setQuickProvCat(initialDraft.category === 'COMBUSTIBLE' ? 'TALLER' : initialDraft.category);
    setProviderId('');
    setCustomProviderName('');

    // If the incident's primary vehicle is a SEMI, place it in semiId (not vehicleId dropdown which excludes SEMIs)
    const draftVeh = initialDraft.vehicleId
      ? allVehicles.find((v) => v.id === initialDraft.vehicleId)
      : undefined;
    if (draftVeh?.asset_type === 'SEMI') {
      const coupledSet = currentSets.find((s) => s.semi_id === draftVeh.id);
      setVehicleId(coupledSet?.tractor_id ?? '');
      setCustomVehiclePlate('');
      setSemiId(draftVeh.id);
      setDriverId(initialDraft.driverId ?? coupledSet?.driver_id ?? '');
    } else {
      setVehicleId(initialDraft.vehicleId ?? '');
      setCustomVehiclePlate(initialDraft.vehicleId ? '' : initialDraft.vehiclePlate);
      setSemiId(initialDraft.semiId ?? '');
      setDriverId(initialDraft.driverId ?? '');
    }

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
    setIssueDate(todayLocalIso());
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
    let insertedOtId: string | null = null;
    let uploadedCloudPath: string | null = null;
    try {
      const selectedDriver = allDrivers.find((d) => d.id === driverId);
      const selectedVehicle = allVehicles.find((v) => v.id === vehicleId);
      const selectedSemi = allVehicles.find((v) => v.id === semiId);

      const finalDriverName = selectedDriver?.full_name || customDriverName.trim() || null;
      const finalVehiclePlate = selectedVehicle?.plate || customVehiclePlate.trim().toUpperCase() || null;
      const finalSemiPlate = selectedSemi?.plate || null;
      const litersVal = fuelLiters.trim() !== '' ? Number(fuelLiters) : null;
      if (litersVal !== null && (!Number.isFinite(litersVal) || litersVal < 0)) {
        setOtError('Ingresá una cantidad de litros válida mayor o igual a 0.');
        setSavingOt(false);
        return;
      }

      // 1. Insert Work Order FIRST so Postgres validates uniqueness BEFORE touching Cloud Storage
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
          pdf_path: null,
          pdf_name: null,
          created_by: userId,
        })
        .select()
        .single();

      if (insErr) throw insErr;
      insertedOtId = insertedOt.id;

      // 2. Generate Official PDF (lazy-loaded pdf-lib chunk) matching Interprovincial / Otapeya letterhead
      const { generateWorkOrderPdf } = await import('../lib/workOrderPdf');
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

      // 3. Upload PDF into organized Cloud Folder in Supabase Storage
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
      uploadedCloudPath = cloudPath;

      // 4. Attach pdf_path & pdf_name to the created OT record
      const { data: finalizedOt, error: updErr } = await supabase
        .from('work_orders')
        .update({ pdf_path: cloudPath, pdf_name: pdfResult.filename })
        .eq('id', insertedOt.id)
        .select()
        .single();
      if (updErr) throw updErr;

      // If created from a Fleet Incident, link the OT and move incident to EN_TALLER automatically
      if (linkedIncidentId && finalizedOt) {
        await supabase
          .from('fleet_incidents')
          .update({ work_order_id: finalizedOt.id, status: 'EN_TALLER' })
          .eq('id', linkedIncidentId);
        setLinkedIncidentId(null);
      }

      const blobUrl = URL.createObjectURL(pdfResult.blob);
      setCreatedBanner({
        ot: finalizedOt as WorkOrder,
        blob: pdfResult.blob,
        url: blobUrl,
        filename: pdfResult.filename,
      });
      setShowNewOt(false);
      await onReload();
    } catch (err) {
      // Roll back partial state if PDF generation/upload failed after DB insert
      if (uploadedCloudPath) {
        try {
          await supabase.storage.from('ordenes-trabajo').remove([uploadedCloudPath]);
        } catch {
          // ignore cleanup errors
        }
      }
      if (insertedOtId) {
        try {
          await supabase.from('work_orders').delete().eq('id', insertedOtId);
        } catch {
          // ignore rollback errors
        }
      }
      const msg = err instanceof Error ? err.message : 'Error al emitir la OT';
      if (msg.includes('uq_work_orders_company')) {
        setOtError(
          `Ya existe la ${otType === 'GASOIL' ? 'OT Gasoil' : 'OT'} N° ${otNumber} para ${companyLabel(otCompany)}. Cambiá el número.`
        );
      } else {
        setOtError(friendlyDbError(err, 'Error al emitir la OT'));
      }
    } finally {
      setSavingOt(false);
    }
  }

  async function openCloudFile(path: string | null) {
    if (!path) return;
    setActionError(null);
    const url = await getSignedWorkOrderUrl(path);
    if (url) window.open(url, '_blank', 'noopener,noreferrer');
    else setActionError('No se pudo abrir el archivo en la nube. Intentá nuevamente en unos segundos.');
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
    setEditFinalAmount(
      ot.final_amount !== null && ot.final_amount !== undefined ? String(ot.final_amount) : ''
    );
    setEditNotes(ot.notes ?? '');
    setInvoiceFile(null);
    setReadingInvoice(false);
    setInvoiceFileError(null);
    setScanningQr(false);
    setQrResult(null);
    setQrNotice(null);
    setEditError(null);
  }

  async function handleInvoiceFileSelected(picked: File) {
    setQrResult(null);
    setQrNotice(null);
    setInvoiceFileError(null);
    setEditError(null);

    setReadingInvoice(true);
    let preparedFile: File;
    try {
      const prepared = await prepareUploadFile(picked, 15);
      if (!prepared.ok) {
        setInvoiceFile(null);
        setInvoiceFileError(prepared.error);
        return;
      }
      preparedFile = prepared.file;
      setInvoiceFile(preparedFile);
    } finally {
      setReadingInvoice(false);
    }

    setScanningQr(true);
    try {
      const { extractAfipQrFromFile } = await import('../lib/afipQr');
      const parsed = await extractAfipQrFromFile(preparedFile);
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
    setEditError(null);
    setSavingEdit(true);
    let newlyUploadedInvoicePath: string | null = null;
    try {
      const parsedFinalAmount = editFinalAmount.trim() !== '' ? Number(editFinalAmount) : null;
      if (parsedFinalAmount !== null && (!Number.isFinite(parsedFinalAmount) || parsedFinalAmount < 0)) {
        setEditError('El precio final debe ser un monto válido mayor o igual a 0.');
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
          .upload(invPath, invoiceFile, {
            upsert: true,
            contentType: invoiceFile.type,
          });
        if (upErr) throw upErr;
        newlyUploadedInvoicePath = invPath;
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
    } catch (err) {
      if (newlyUploadedInvoicePath) {
        await supabase.storage.from('ordenes-trabajo').remove([newlyUploadedInvoicePath]).catch(() => {});
      }
      setEditError(friendlyDbError(err, 'No se pudieron guardar los cambios de la OT.'));
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleConfirmDeleteOt() {
    if (!confirmDeleteOt) return;
    setDeletingBusy(true);
    setActionError(null);
    try {
      const filesToDelete = [confirmDeleteOt.pdf_path, confirmDeleteOt.invoice_file_path].filter(
        (p): p is string => Boolean(p)
      );
      // Delete DB row FIRST so files are never destroyed if DB delete fails
      const { error } = await supabase.from('work_orders').delete().eq('id', confirmDeleteOt.id);
      if (error) {
        setActionError(`No se pudo eliminar la OT: ${error.message}`);
        setConfirmDeleteOt(null);
        return;
      }
      if (filesToDelete.length > 0) {
        await supabase.storage.from('ordenes-trabajo').remove(filesToDelete);
      }
      setConfirmDeleteOt(null);
      await onReload();
    } finally {
      setDeletingBusy(false);
    }
  }

  async function handleCreateProvider(e: FormEvent) {
    e.preventDefault();
    if (!provName.trim()) return;
    setProvError(null);
    setSavingProv(true);
    try {
      const { error } = await supabase.from('ot_providers').insert({
        name: provName.trim(),
        category: provCat,
        phone: provPhone.trim() || null,
        address: provAddress.trim() || null,
      });
      if (error) {
        setProvError(friendlyDbError(error, 'No se pudo crear el proveedor.'));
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
    setActionError(null);
    const { error } = await supabase.from('ot_providers').update({ is_active: !p.is_active }).eq('id', p.id);
    if (error) {
      setActionError(`No se pudo actualizar el proveedor: ${error.message}`);
      return;
    }
    await onReload();
  }

  async function handleConfirmDeleteProvider() {
    if (!confirmDeleteProv) return;
    setDeletingBusy(true);
    setActionError(null);
    try {
      const { error } = await supabase.from('ot_providers').delete().eq('id', confirmDeleteProv.id);
      if (error) {
        setActionError(`No se pudo eliminar el proveedor: ${error.message}`);
        setConfirmDeleteProv(null);
        return;
      }
      setConfirmDeleteProv(null);
      await onReload();
    } finally {
      setDeletingBusy(false);
    }
  }

  // Filter work orders
  const filteredOrders = useMemo(() => {
    return workOrders.filter((ot) => {
      if (statusFilter === 'COMBUSTIBLE' && ot.category !== 'COMBUSTIBLE') return false;
      if (statusFilter === 'PENDIENTES' && ot.status !== 'EMITIDA' && ot.status !== 'EN_CURSO') {
        return false;
      }
      if (
        statusFilter !== 'ALL' &&
        statusFilter !== 'COMBUSTIBLE' &&
        statusFilter !== 'PENDIENTES' &&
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

  const validOrders = workOrders.filter((w) => w.status !== 'ANULADA');
  const pendingInvoiceCount = validOrders.filter(
    (w) => w.status === 'EMITIDA' || w.status === 'EN_CURSO'
  ).length;
  const invoicedCount = validOrders.filter((w) => w.status === 'FACTURADA').length;
  const invoicedPct =
    validOrders.length > 0 ? Math.round((invoicedCount / validOrders.length) * 100) : 0;
  const invoicedTotal = validOrders
    .filter((w) => w.status === 'FACTURADA' && w.final_amount)
    .reduce((acc, w) => acc + Number(w.final_amount || 0), 0);
  const authorizedFuelLiters = validOrders.reduce(
    (acc, w) => acc + Number(w.fuel_liters || 0),
    0
  );

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Mantenimiento · Compras · Combustible"
        title="Órdenes de Trabajo y Gasoil"
        description="Emisión de PDF oficial con membrete corporativo, archivado en nube y lectura QR ARCA."
        actions={
          subTab === 'orders' ? (
            <>
              <Button variant="warning" size="md" onClick={() => openNewOtModal('GASOIL')}>
                <Fuel className="w-3.5 h-3.5" />
                OT Gasoil
              </Button>
              <Button variant="primary" size="md" onClick={() => openNewOtModal('GENERAL')}>
                <Plus className="w-3.5 h-3.5" />
                Nueva OT
              </Button>
            </>
          ) : (
            <Button variant="primary" size="md" onClick={() => setShowProvModal(true)}>
              <Plus className="w-3.5 h-3.5" />
              Nuevo Proveedor
            </Button>
          )
        }
        bottomSlot={
          <TabBar
            value={subTab}
            onChange={setSubTab}
            items={[
              {
                value: 'orders',
                label: 'Órdenes de Trabajo',
                count: workOrders.length,
                icon: ClipboardList,
              },
              {
                value: 'providers',
                label: 'Proveedores Habituales',
                count: activeProviders.length,
                icon: Building2,
              },
            ]}
          />
        }
      />

      {subTab === 'orders' ? (
        <div className="space-y-4">
          {createdBanner && (
            <AlertBanner
              tone="ok"
              title={`OT N° ${createdBanner.ot.ot_number} (${companyLabel(createdBanner.ot.company)}) emitida y archivada en la nube`}
              onDismiss={() => setCreatedBanner(null)}
              actions={
                <>
                  <Button
                    variant="accent"
                    size="sm"
                    onClick={() =>
                      shareWorkOrderPdf(createdBanner.ot, createdBanner.blob, createdBanner.filename)
                    }
                  >
                    <Share2 className="w-3.5 h-3.5" />
                    Compartir PDF (WhatsApp)
                  </Button>
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => window.open(createdBanner.url, '_blank', 'noopener,noreferrer')}
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    Ver PDF Online
                  </Button>
                  <a
                    href={createdBanner.url}
                    download={createdBanner.filename}
                    className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-[4px] bg-[var(--pf-surface)] border border-[var(--pf-border-strong)] text-[var(--pf-ink)] text-xs font-semibold hover:bg-[var(--pf-inset-subtle)]"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Descargar
                  </a>
                </>
              }
            >
              Ruta nube:{' '}
              <span className="font-mono-tech text-xs break-all">{createdBanner.ot.pdf_path}</span>
            </AlertBanner>
          )}

          {actionError && (
            <AlertBanner tone="danger" onDismiss={() => setActionError(null)}>
              {actionError}
            </AlertBanner>
          )}

          {/* Enriched 4-Column Financial Operations Ticker */}
          <MetricStrip columns={4}>
            <MetricCell
              label="Total facturado"
              value={`$${invoicedTotal.toLocaleString('es-AR')}`}
              caption={`${invoicedCount}/${validOrders.length} OTs facturadas (${invoicedPct}%)`}
              tone="ok"
              onClick={() => setStatusFilter('FACTURADA')}
            />
            <MetricCell
              label="Pendientes de factura"
              value={pendingInvoiceCount}
              caption="Órdenes emitidas o en curso"
              tone="warn"
              onClick={() => setStatusFilter('PENDIENTES')}
            />
            <MetricCell
              label="Gasoil autorizado"
              value={`${authorizedFuelLiters.toLocaleString('es-AR')} L`}
              caption="Filtrar órdenes de combustible"
              tone="accent"
              onClick={() => setStatusFilter('COMBUSTIBLE')}
            />
            <MetricCell
              label="Órdenes registradas"
              value={workOrders.length}
              caption="Ver historial completo"
              onClick={() => setStatusFilter('ALL')}
            />
          </MetricStrip>

          {/* Search & Recessed Segmented Filters */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <SearchInput
              value={search}
              onChange={setSearch}
              placeholder="Buscar por N° OT, patente, chofer, proveedor o tarea..."
              className="flex-1 max-w-lg"
            />

            <div className="flex items-center overflow-x-auto pb-1 lg:pb-0">
              <SegmentedFilter
                value={statusFilter}
                onChange={setStatusFilter}
                options={[
                  { value: 'ALL', label: 'Todas' },
                  { value: 'PENDIENTES', label: 'Pendientes' },
                  { value: 'EMITIDA', label: 'Emitidas' },
                  { value: 'EN_CURSO', label: 'En Curso' },
                  { value: 'FACTURADA', label: 'Facturadas' },
                  { value: 'COMBUSTIBLE', label: 'Solo Gasoil' },
                  { value: 'ANULADA', label: 'Anuladas' },
                ]}
              />
            </div>
          </div>

          {/* Work Orders Desktop 12-Column Ledger */}
          {filteredOrders.length === 0 ? (
            <EmptyState
              icon={<Wrench className="w-7 h-7" />}
              title={
                statusFilter !== 'ALL' || search.trim()
                  ? 'No hay órdenes que coincidan con esos filtros'
                  : 'Todavía no hay Órdenes de Trabajo cargadas'
              }
              description={
                statusFilter !== 'ALL' || search.trim() ? (
                  'Probá limpiar la búsqueda o cambiar el estado seleccionado.'
                ) : (
                  <>
                    Usá <strong>Nueva OT</strong> o <strong>OT Gasoil</strong> para emitir la N° 809 (Interprovincial) o N° 144 (Otapeya).
                  </>
                )
              }
              action={
                statusFilter !== 'ALL' || search.trim() ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setSearch('');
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
              <div className="hidden lg:grid lg:grid-cols-12 gap-3 px-4 py-2.5 bg-[var(--pf-inset-subtle)] border-b border-[var(--pf-border)] pf-col-header">
                <div className="col-span-2">OT / Empresa</div>
                <div className="col-span-2">Proveedor / Rubro</div>
                <div className="col-span-2">Unidad / Chofer</div>
                <div className="col-span-3">Detalle / Facturación</div>
                <div className="col-span-1">Estado</div>
                <div className="col-span-2 text-right">Acciones</div>
              </div>

              <div className="divide-y divide-[var(--pf-divider)]">
                {filteredOrders.map((ot) => {
                  const isFuel = ot.ot_type === 'GASOIL';
                  return (
                    <div
                      key={ot.id}
                      className="pf-ledger-row px-4 py-3 grid grid-cols-1 lg:grid-cols-12 gap-2.5 lg:gap-3 items-center"
                    >
                      {/* Col 1-2: OT Number, Date, Company */}
                      <div className="lg:col-span-2 flex items-start justify-between lg:block gap-2 min-w-0">
                        <div className="min-w-0 space-y-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span
                              className={`font-mono-tech font-semibold text-[13px] ${
                                isFuel ? 'text-[var(--pf-warn)]' : 'text-[var(--pf-ink)]'
                              }`}
                            >
                              {isFuel ? `GASOIL #${ot.ot_number}` : `OT #${ot.ot_number}`}
                            </span>
                            <span className="font-mono-tech text-xs text-[var(--pf-ink-muted)]">
                              {formatDateAr(ot.issue_date)}
                            </span>
                          </div>
                          <CompanyMarker company={ot.company} />
                        </div>
                        <div className="lg:hidden">
                          <StatusBadge tone={otStatusTone(ot.status)}>
                            {ot.status.replace('_', ' ')}
                          </StatusBadge>
                        </div>
                      </div>

                      {/* Col 3-4: Provider & Category */}
                      <div className="lg:col-span-2 min-w-0 space-y-1">
                        <p
                          className="text-[13px] font-semibold text-[var(--pf-ink)] truncate"
                          title={ot.provider_name}
                        >
                          {ot.provider_name}
                        </p>
                        <MetaTag>{ot.category}</MetaTag>
                      </div>

                      {/* Col 5-6: Vehicle, Semi, Driver */}
                      <div className="lg:col-span-2 min-w-0 space-y-0.5 text-[13px]">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {ot.vehicle_plate ? (
                            <span className="font-mono-tech font-semibold text-[var(--pf-ink)]">
                              {ot.vehicle_plate}
                            </span>
                          ) : (
                            <span className="text-xs text-[var(--pf-ink-muted)]">Sin unidad</span>
                          )}
                          {ot.semi_plate && (
                            <span className="font-mono-tech text-xs text-[var(--pf-ink-muted)]">
                              + {ot.semi_plate}
                            </span>
                          )}
                        </div>
                        {ot.driver_name && (
                          <p className="text-xs text-[var(--pf-ink-secondary)] truncate">
                            {ot.driver_name}
                          </p>
                        )}
                      </div>

                      {/* Col 7-9: Task Summary + Liters / Invoice Amount */}
                      <div className="lg:col-span-3 min-w-0 space-y-1">
                        <p
                          className="text-[13px] text-[var(--pf-ink-secondary)] line-clamp-2 leading-snug"
                          title={ot.tasks}
                        >
                          {ot.tasks}
                        </p>
                        <div className="flex items-center gap-2.5 flex-wrap text-xs">
                          {ot.fuel_liters !== null && ot.fuel_liters > 0 && (
                            <span className="font-mono-tech font-semibold text-[var(--pf-warn)]">
                              {ot.fuel_liters} Lts Gasoil
                            </span>
                          )}
                          {ot.final_amount !== null && ot.final_amount !== undefined && (
                            <span className="font-mono-tech font-semibold text-[var(--pf-ok)]">
                              ${Number(ot.final_amount).toLocaleString('es-AR')}
                              {ot.invoice_number ? ` · Fact. ${ot.invoice_number}` : ''}
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Col 10: Status (Desktop) */}
                      <div className="hidden lg:flex lg:col-span-1 items-center">
                        <StatusBadge tone={otStatusTone(ot.status)} showDot={false}>
                          {ot.status.replace('_', ' ')}
                        </StatusBadge>
                      </div>

                      {/* Col 11-12: Compact Action Cluster */}
                      <div className="lg:col-span-2 flex items-center justify-between lg:justify-end gap-1 flex-wrap">
                        <div className="flex items-center gap-1">
                          {ot.pdf_path && (
                            <>
                              <IconButton
                                variant="secondary"
                                size="sm"
                                onClick={() => openCloudFile(ot.pdf_path)}
                                title="Ver PDF oficial"
                              >
                                <FileText className="w-3.5 h-3.5 text-[var(--pf-info)]" />
                              </IconButton>
                              <IconButton
                                variant="tertiary"
                                size="sm"
                                onClick={() => shareWorkOrderPdf(ot)}
                                title="Compartir PDF por WhatsApp"
                              >
                                <Share2 className="w-3.5 h-3.5 text-[var(--pf-ok)]" />
                              </IconButton>
                            </>
                          )}
                          {ot.invoice_file_path && (
                            <IconButton
                              variant="tertiary"
                              size="sm"
                              onClick={() => openCloudFile(ot.invoice_file_path)}
                              title="Ver factura adjunta"
                            >
                              <FileCheck2 className="w-3.5 h-3.5 text-[var(--pf-accent)]" />
                            </IconButton>
                          )}
                        </div>

                        <div className="flex items-center gap-1">
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => openEditModal(ot)}
                            title="Cambiar estado, cargar factura o escanear QR ARCA"
                          >
                            <Receipt className="w-3.5 h-3.5" />
                            <span>Estado / Fact.</span>
                          </Button>
                          <IconButton
                            variant="danger-ghost"
                            size="sm"
                            onClick={() => setConfirmDeleteOt(ot)}
                            title="Eliminar OT"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </IconButton>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      ) : (
        /* Providers Catalog — Compact Multi-Column Directory Grid (2-col on 1366/1440, 3-col on 1920) */
        <div className="grid grid-cols-1 lg:grid-cols-2 2xl:grid-cols-3 gap-x-6 border-b border-[var(--pf-border)]">
          {providers
            .slice()
            .sort((a, b) => a.name.localeCompare(b.name))
            .map((p) => (
              <div
                key={p.id}
                className={`px-2 py-2.5 border-t border-[var(--pf-divider)] flex items-center justify-between gap-3 hover:bg-[var(--pf-surface)] transition ${
                  !p.is_active ? 'opacity-45' : ''
                }`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <p className="font-semibold text-xs sm:text-[13px] text-[var(--pf-ink)] truncate">
                      {p.name}
                    </p>
                    <MetaTag>{p.category}</MetaTag>
                  </div>
                  {(p.phone || p.address) && (
                    <p className="text-[11px] text-[var(--pf-ink-muted)] mt-0.5 truncate">
                      {[p.phone, p.address].filter(Boolean).join(' · ')}
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleToggleProvider(p)}
                    className="cursor-pointer"
                  >
                    <StatusBadge tone={p.is_active ? 'ok' : 'neutral'} showDot={false}>
                      {p.is_active ? 'Activo' : 'Inactivo'}
                    </StatusBadge>
                  </button>
                  <IconButton
                    variant="danger-ghost"
                    size="sm"
                    onClick={() => setConfirmDeleteProv(p)}
                    title="Eliminar proveedor"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </IconButton>
                </div>
              </div>
            ))}
        </div>
      )}

      {/* === MODAL: NUEVA ORDEN DE TRABAJO === */}
      {showNewOt && (
        <Modal
          eyebrow={otType === 'GASOIL' ? 'Combustible · Serie 121+' : 'Emisión Oficial de Orden'}
          eyebrowTone={otType === 'GASOIL' ? 'warn' : 'accent'}
          title={
            otType === 'GASOIL' ? (
              <>
                <Fuel className="w-4 h-4 text-[#e09a32]" />
                Emitir Orden de Gasoil
              </>
            ) : (
              'Emitir Nueva Orden de Trabajo'
            )
          }
          size="lg"
          onClose={() => setShowNewOt(false)}
        >
          <form onSubmit={handleCreateWorkOrder} className="flex-1 overflow-y-auto p-5 space-y-4">
            {otError && <AlertBanner tone="danger">{otError}</AlertBanner>}

            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  ['INTERPROVINCIAL', 'Interprovincial SRL'],
                  ['OTAPEYA', 'Otapeya Logística SA'],
                ] as const
              ).map(([val, lbl]) => (
                <ChoiceOption
                  key={val}
                  active={otCompany === val}
                  onClick={() => handleCompanySwitch(val)}
                >
                  {lbl}
                </ChoiceOption>
              ))}
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              <Field label="N° OT *">
                <TextInput
                  type="number"
                  required
                  mono
                  value={otNumber}
                  onChange={(e) => setOtNumber(e.target.value)}
                  className="font-bold"
                />
              </Field>
              <Field label="Fecha *">
                <TextInput
                  type="date"
                  required
                  mono
                  value={issueDate}
                  onChange={(e) => setIssueDate(e.target.value)}
                />
              </Field>
              <Field label="Rubro">
                <SelectInput
                  value={category}
                  disabled={otType === 'GASOIL'}
                  onChange={(e) => setCategory(e.target.value as OtCategory)}
                >
                  {modalCategories.map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.label}
                    </option>
                  ))}
                </SelectInput>
              </Field>
            </div>

            <div className="p-3.5 rounded-[4px] bg-[var(--pf-inset-subtle)] border border-[var(--pf-border)] space-y-3">
              <p className="pf-eyebrow">
                Unidad, Semi y Chofer (al elegir unidad completa conjunto automáticamente)
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <Field label="Tractor / Chasis">
                  <SelectInput
                    value={vehicleId}
                    onChange={(e) => handleSelectVehicle(e.target.value)}
                  >
                    <option value="">— Seleccionar patente —</option>
                    {activeTractorsAndChasis.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.plate} · {v.brand || v.asset_type} ({companyLabel(v.company)})
                      </option>
                    ))}
                  </SelectInput>
                </Field>

                <Field label="Semirremolque (opcional)">
                  <SelectInput value={semiId} onChange={(e) => setSemiId(e.target.value)}>
                    <option value="">— Sin semirremolque —</option>
                    {activeSemis.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.plate} ({companyLabel(v.company)})
                      </option>
                    ))}
                  </SelectInput>
                </Field>
              </div>

              {!vehicleId && (
                <TextInput
                  type="text"
                  value={customVehiclePlate}
                  onChange={(e) => setCustomVehiclePlate(e.target.value)}
                  placeholder="O escribir equipo/patente manual (ej. SAMPI)"
                />
              )}

              <Field label="Chofer / Empleado autorizado">
                <SelectInput value={driverId} onChange={(e) => handleSelectDriver(e.target.value)}>
                  <option value="">— Seleccionar chofer —</option>
                  {activeDrivers.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.full_name} ({companyLabel(d.company)})
                    </option>
                  ))}
                </SelectInput>
                {!driverId && (
                  <TextInput
                    type="text"
                    value={customDriverName}
                    onChange={(e) => setCustomDriverName(e.target.value)}
                    placeholder="O escribir nombre eventual (ej. operario SAMPI / depósito)"
                    className="mt-2"
                  />
                )}
              </Field>
            </div>

            <Field
              label={
                otType === 'GASOIL'
                  ? 'Estación / Proveedor de Gasoil *'
                  : 'Asignado a (Proveedor) *'
              }
              rightSlot={
                <button
                  type="button"
                  onClick={() => setShowQuickProvider((v) => !v)}
                  className="text-xs font-semibold text-[var(--pf-accent)] hover:underline cursor-pointer"
                >
                  {showQuickProvider ? 'Cancelar nuevo' : '+ Agregar proveedor nuevo'}
                </button>
              }
            >
              {showQuickProvider ? (
                <div className="p-3 rounded-[4px] bg-[var(--pf-inset-subtle)] border border-[var(--pf-border)] space-y-2">
                  <div className="flex gap-2">
                    <TextInput
                      type="text"
                      value={quickProvName}
                      onChange={(e) => setQuickProvName(e.target.value)}
                      placeholder={
                        otType === 'GASOIL'
                          ? 'Ej. Shell / Puma / YPF...'
                          : 'Nombre del proveedor nuevo...'
                      }
                      className="flex-1"
                    />
                    <SelectInput
                      value={quickProvCat}
                      disabled={otType === 'GASOIL'}
                      onChange={(e) => setQuickProvCat(e.target.value as OtCategory)}
                      className="w-auto"
                    >
                      {modalCategories.map((c) => (
                        <option key={c.value} value={c.value}>
                          {c.value}
                        </option>
                      ))}
                    </SelectInput>
                  </div>
                  <Button variant="primary" size="sm" onClick={handleQuickAddProvider}>
                    Guardar y seleccionar
                  </Button>
                </div>
              ) : (
                <div className="space-y-2">
                  <SelectInput
                    value={providerId}
                    onChange={(e) => handleSelectProvider(e.target.value)}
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
                  </SelectInput>
                  {!providerId && (
                    <TextInput
                      type="text"
                      value={customProviderName}
                      onChange={(e) => setCustomProviderName(e.target.value)}
                      placeholder="O escribir proveedor eventual sin guardar en catálogo..."
                    />
                  )}
                </div>
              )}
            </Field>

            {category === 'COMBUSTIBLE' && (
              <Field label="Litros de Gasoil autorizados (opcional)">
                <TextInput
                  type="number"
                  step="0.5"
                  mono
                  value={fuelLiters}
                  onChange={(e) => setFuelLiters(e.target.value)}
                  placeholder="Ej. 90 o 250"
                  className="font-bold"
                />
              </Field>
            )}

            <Field label="Tareas a realizar / Compra o carga autorizada *">
              <TextArea
                rows={4}
                required
                value={tasks}
                onChange={(e) => setTasks(e.target.value)}
                placeholder="Ej. Reparación de neumático radial, parche y balanceo de dos ruedas..."
              />
            </Field>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="Autorizado por (firma)">
                <TextInput
                  type="text"
                  value={authorizedBy}
                  onChange={(e) => setAuthorizedBy(e.target.value)}
                />
              </Field>
            </div>

            <details className="text-xs text-[var(--pf-ink-secondary)]">
              <summary className="cursor-pointer font-semibold text-[var(--pf-ink)]">
                Ver / editar texto de CONDICIONES del PDF
              </summary>
              <TextArea
                rows={4}
                value={conditionsText}
                onChange={(e) => setConditionsText(e.target.value)}
                className="mt-2"
              />
            </details>

            <ModalFooter>
              <Button variant="tertiary" onClick={() => setShowNewOt(false)}>
                Cancelar
              </Button>
              <Button type="submit" variant="primary" disabled={savingOt}>
                {savingOt ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Generando y archivando...
                  </>
                ) : (
                  <>
                    <FileText className="w-3.5 h-3.5" />
                    Emitir OT y Guardar en Nube
                  </>
                )}
              </Button>
            </ModalFooter>
          </form>
        </Modal>
      )}

      {/* === MODAL: EDITAR ESTADO Y ADJUNTAR FACTURA === */}
      {editingOt && (
        <Modal
          eyebrow="Facturación y Estado"
          title={`OT N° ${editingOt.ot_number} — ${editingOt.provider_name}`}
          size="sm"
          onClose={() => setEditingOt(null)}
        >
          <form onSubmit={handleSaveEditOt} className="p-5 space-y-4 overflow-y-auto">
            {editError && <AlertBanner tone="danger">{editError}</AlertBanner>}
            <Field
              label={
                <span className="inline-flex items-center gap-1.5">
                  <QrCode className="w-3.5 h-3.5 text-[var(--pf-accent)]" />
                  Subir Factura (lectura automática QR AFIP/ARCA)
                </span>
              }
            >
              <FileDropzone
                accept="application/pdf,image/*,.pdf,.jpg,.jpeg,.png,.webp"
                onFileSelect={handleInvoiceFileSelected}
                loading={readingInvoice}
                ready={Boolean(invoiceFile)}
                error={invoiceFileError}
                icon={
                  scanningQr ? (
                    <Loader2 className="w-5 h-5 text-[var(--pf-accent)] animate-spin" />
                  ) : (
                    <Upload className="w-5 h-5 text-[var(--pf-ink-muted)]" />
                  )
                }
                title={
                  scanningQr
                    ? 'Leyendo código QR AFIP/ARCA de la factura...'
                    : invoiceFile
                      ? `Factura cargada: ${invoiceFile.name} (${formatFileSize(invoiceFile.size)})`
                      : editingOt.invoice_file_name
                        ? `Reemplazar factura (${editingOt.invoice_file_name})`
                        : 'Tocá para subir PDF o sacar foto a la factura'
                }
                subtitle="Compatible con Google Drive · Completa automáticamente N° de comprobante, monto final y estado FACTURADA"
              />
            </Field>

            {qrResult && (
              <AlertBanner
                tone="ok"
                title={`QR AFIP/ARCA leído: ${qrResult.tipoCmpLabel} (${qrResult.formattedNumber})`}
              >
                <p className="text-[var(--pf-ink)]">
                  Total:{' '}
                  <strong className="font-mono-tech">
                    ${qrResult.importeArs.toLocaleString('es-AR', { minimumFractionDigits: 2 })}
                  </strong>
                  {qrResult.moneda !== 'PES'
                    ? ` (${qrResult.moneda} ${qrResult.importe} · cotiz. ${qrResult.cotizacion})`
                    : ''}
                  {qrResult.fecha ? ` · Fecha: ${formatDateAr(qrResult.fecha)}` : ''}
                </p>
                <p className="font-mono-tech text-[10px] text-[var(--pf-ink-secondary)] mt-0.5">
                  {qrResult.cuitEmisor ? `CUIT Emisor: ${qrResult.cuitEmisor}` : ''}
                  {qrResult.nroDocRec ? ` · Receptor: ${qrResult.nroDocRec}` : ''}
                  {qrResult.codAut ? ` · CAE: ${qrResult.codAut}` : ''}
                </p>

                {editingOt.company === 'INTERPROVINCIAL' &&
                  qrResult.nroDocRec === '33-71733189-9' && (
                    <p className="mt-2 p-2 rounded-[3px] bg-[var(--pf-warn-soft)] border border-[var(--pf-warn-border)] text-[var(--pf-warn)] font-semibold text-[11px]">
                      Atención: esta factura está emitida a CUIT 33-71733189-9 (Otapeya Logística SA), pero la OT es de Interprovincial.
                    </p>
                  )}

                {editingOt.company === 'OTAPEYA' &&
                  qrResult.nroDocRec &&
                  qrResult.nroDocRec !== '33-71733189-9' && (
                    <p className="mt-2 p-2 rounded-[3px] bg-[var(--pf-warn-soft)] border border-[var(--pf-warn-border)] text-[var(--pf-warn)] font-semibold text-[11px]">
                      Atención: la OT es de Otapeya (CUIT 33-71733189-9), pero esta factura figura emitida al CUIT {qrResult.nroDocRec}.
                    </p>
                  )}
              </AlertBanner>
            )}

            {qrNotice && <AlertBanner tone="warn">{qrNotice}</AlertBanner>}

            <div className="grid grid-cols-2 gap-3">
              <Field label="N° Comprobante / Factura">
                <TextInput
                  type="text"
                  mono
                  value={editInvoiceNum}
                  onChange={(e) => setEditInvoiceNum(e.target.value)}
                  placeholder="A-0001-00004821"
                  className="font-semibold"
                />
              </Field>
              <Field label="Precio Final ($)">
                <TextInput
                  type="number"
                  step="0.01"
                  mono
                  value={editFinalAmount}
                  onChange={(e) => setEditFinalAmount(e.target.value)}
                  placeholder="185450.50"
                  className="font-semibold"
                />
              </Field>
            </div>

            <Field label="Estado de la OT">
              <div className="grid grid-cols-2 gap-2">
                {(['EMITIDA', 'EN_CURSO', 'FACTURADA', 'ANULADA'] as OtStatus[]).map((st) => (
                  <ChoiceOption
                    key={st}
                    active={editStatus === st}
                    onClick={() => setEditStatus(st)}
                  >
                    {st.replace('_', ' ')}
                  </ChoiceOption>
                ))}
              </div>
            </Field>

            <Field label="Observaciones">
              <TextArea
                rows={2}
                value={editNotes}
                onChange={(e) => setEditNotes(e.target.value)}
              />
            </Field>

            <ModalFooter>
              <Button variant="tertiary" onClick={() => setEditingOt(null)}>
                Cancelar
              </Button>
              <Button type="submit" variant="primary" disabled={savingEdit || readingInvoice || scanningQr}>
                {savingEdit ? 'Guardando...' : readingInvoice ? 'Leyendo archivo...' : 'Guardar Cambios'}
              </Button>
            </ModalFooter>
          </form>
        </Modal>
      )}

      {/* === MODAL: NUEVO PROVEEDOR === */}
      {showProvModal && (
        <Modal
          eyebrow="Catálogo"
          title="Agregar Proveedor Habitual"
          size="sm"
          onClose={() => setShowProvModal(false)}
        >
          <form onSubmit={handleCreateProvider} className="p-5 space-y-4">
            <Field label="Nombre del Proveedor *">
              <TextInput
                type="text"
                required
                value={provName}
                onChange={(e) => setProvName(e.target.value)}
                placeholder="Ej. Gomería Sur / Taller López"
              />
            </Field>
            {provError && <AlertBanner tone="danger">{provError}</AlertBanner>}
            <Field label="Rubro principal">
              <SelectInput
                value={provCat}
                onChange={(e) => setProvCat(e.target.value as OtCategory)}
              >
                {CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </SelectInput>
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Teléfono (opcional)">
                <TextInput
                  type="text"
                  mono
                  value={provPhone}
                  onChange={(e) => setProvPhone(e.target.value)}
                  placeholder="291-..."
                />
              </Field>
              <Field label="Dirección (opcional)">
                <TextInput
                  type="text"
                  value={provAddress}
                  onChange={(e) => setProvAddress(e.target.value)}
                  placeholder="Bahía Blanca"
                />
              </Field>
            </div>
            <ModalFooter>
              <Button variant="tertiary" onClick={() => setShowProvModal(false)}>
                Cancelar
              </Button>
              <Button type="submit" variant="primary" disabled={savingProv}>
                {savingProv ? 'Guardando...' : 'Guardar Proveedor'}
              </Button>
            </ModalFooter>
          </form>
        </Modal>
      )}

      {confirmDeleteOt && (
        <ConfirmDialog
          tone="danger"
          title={`Eliminar OT #${confirmDeleteOt.ot_number}`}
          description={
            <>
              Se eliminará la{' '}
              <strong className="font-mono-tech text-[var(--pf-ink)]">
                OT #{confirmDeleteOt.ot_number}
              </strong>{' '}
              ({companyLabel(confirmDeleteOt.company)} · {confirmDeleteOt.provider_name}).
            </>
          }
          consequence="Esta acción es irreversible y también eliminará el PDF oficial y la factura adjunta almacenados en la nube."
          confirmLabel="Eliminar OT"
          busy={deletingBusy}
          onConfirm={handleConfirmDeleteOt}
          onCancel={() => setConfirmDeleteOt(null)}
        />
      )}

      {confirmDeleteProv && (
        <ConfirmDialog
          tone="warn"
          title={`Quitar proveedor "${confirmDeleteProv.name}"`}
          description="El proveedor dejará de aparecer en el selector rápido de nuevas Órdenes de Trabajo."
          consequence="Las Órdenes de Trabajo ya emitidas conservarán el nombre de este proveedor en su historial."
          confirmLabel="Quitar del catálogo"
          busy={deletingBusy}
          onConfirm={handleConfirmDeleteProvider}
          onCancel={() => setConfirmDeleteProv(null)}
        />
      )}
    </div>
  );
}
