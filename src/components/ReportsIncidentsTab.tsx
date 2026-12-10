import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  BarChart3,
  Camera,
  ClipboardList,
  Download,
  Edit3,
  Gauge,
  Image as ImageIcon,
  Loader2,
  Plus,
  Trash2,
  Wrench,
  Zap,
} from 'lucide-react';
import { companyLabel, formatDateAr, friendlyDbError, todayLocalIso } from '../lib/compliance';
import { downloadExcelCsv } from '../lib/csvExport';
import { formatFileSize, getSignedIncidentUrl, prepareUploadFile, supabase } from '../lib/supabase';
import type {
  ActiveSet,
  CompanyName,
  Driver,
  FleetIncident,
  IncidentSeverity,
  IncidentStatus,
  IncidentType,
  OtCategory,
  OtDraftFromIncident,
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
  ProgressBar,
  SearchInput,
  SectionHeader,
  SegmentedFilter,
  SelectInput,
  StatusBadge,
  TabBar,
  TextArea,
  TextInput,
  type StatusTone,
} from './ui';

interface ReportsIncidentsTabProps {
  incidents: FleetIncident[];
  workOrders: WorkOrder[];
  allVehicles: Vehicle[];
  allDrivers: Driver[];
  activeSets: ActiveSet[];
  defaultCompany: CompanyName;
  userId: string;
  userLabel: string;
  onCreateOtFromIncident: (draft: OtDraftFromIncident) => void;
  onNavigateVehicle: (vehicleId: string) => void;
  onReload: () => Promise<void>;
}

const INCIDENT_TYPES: { value: IncidentType; label: string; otCat: OtCategory }[] = [
  { value: 'MECANICO', label: 'Falla Mecánica', otCat: 'TALLER' },
  { value: 'CHOQUE_SINIESTRO', label: 'Choque / Siniestro / Toque', otCat: 'TALLER' },
  { value: 'NEUMATICO', label: 'Neumático / Gomería', otCat: 'GOMERIA' },
  { value: 'LONA_CAJA', label: 'Lona / Caja / Puertas', otCat: 'LONERIA' },
  { value: 'ELECTRICO', label: 'Sistema Eléctrico / Luces', otCat: 'TALLER' },
  { value: 'MULTA', label: 'Multa / Infracción', otCat: 'OTRO' },
  { value: 'OTRO', label: 'Otra Novedad', otCat: 'OTRO' },
];

const MONTHS_ES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

function buildLast12MonthBuckets(): { key: string; label: string }[] {
  const now = new Date();
  const buckets: { key: string; label: string }[] = [];
  for (let offset = 11; offset >= 0; offset--) {
    const d = new Date(now.getFullYear(), now.getMonth() - offset, 1);
    const y = d.getFullYear();
    const m = d.getMonth();
    const key = `${y}-${String(m + 1).padStart(2, '0')}`;
    const label = `${MONTHS_ES[m]}/${String(y).slice(-2)}`;
    buckets.push({ key, label });
  }
  return buckets;
}

function incidentStatusTone(st: IncidentStatus): StatusTone {
  switch (st) {
    case 'PENDIENTE':
      return 'warn';
    case 'EN_TALLER':
      return 'info';
    case 'RESUELTO':
      return 'ok';
    case 'DESCARTADO':
      return 'neutral';
  }
}

function formatMoneyShort(val: number): string {
  if (val >= 1_000_000) return `$${(val / 1_000_000).toFixed(1)}M`;
  if (val >= 1_000) return `$${Math.round(val / 1_000)}k`;
  return `$${Math.round(val)}`;
}

export function ReportsIncidentsTab({
  incidents,
  workOrders,
  allVehicles,
  allDrivers,
  activeSets,
  defaultCompany,
  userId,
  userLabel,
  onCreateOtFromIncident,
  onNavigateVehicle,
  onReload,
}: ReportsIncidentsTabProps) {
  const [subTab, setSubTab] = useState<'incidents' | 'analytics'>('incidents');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ABIERTOS' | IncidentStatus | 'CRITICO'>('ALL');
  const [search, setSearch] = useState('');
  const [hoveredIncMonth, setHoveredIncMonth] = useState<string | null>(null);
  const [hoveredSpendMonth, setHoveredSpendMonth] = useState<string | null>(null);

  // Signed thumbnail URLs keyed by photo_path so replacing a photo always refreshes thumbnail
  const [photoUrls, setPhotoUrls] = useState<Record<string, string>>({});
  const failedPhotoPathsRef = useRef<Set<string>>(new Set());
  const [actionError, setActionError] = useState<string | null>(null);

  // Report / Edit Incident Modal
  const [showModal, setShowModal] = useState(false);
  const [editingInc, setEditingInc] = useState<FleetIncident | null>(null);
  const [company, setCompany] = useState<CompanyName>(defaultCompany);
  const [incidentDate, setIncidentDate] = useState(() => todayLocalIso());
  const [dueDate, setDueDate] = useState('');
  const [vehicleId, setVehicleId] = useState('');
  const [customPlate, setCustomPlate] = useState('');
  const [semiId, setSemiId] = useState('');
  const [driverId, setDriverId] = useState('');
  const [incidentType, setIncidentType] = useState<IncidentType>('MECANICO');
  const [severity, setSeverity] = useState<IncidentSeverity>('MEDIO');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [odometerKm, setOdometerKm] = useState('');
  const [reportedBy, setReportedBy] = useState(userLabel);
  const [status, setStatus] = useState<IncidentStatus>('PENDIENTE');
  const [estimatedCost, setEstimatedCost] = useState('');
  const [resolutionNotes, setResolutionNotes] = useState('');
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [readingPhoto, setReadingPhoto] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmDeleteInc, setConfirmDeleteInc] = useState<FleetIncident | null>(null);
  const [deletingInc, setDeletingInc] = useState(false);

  const activeVehicles = useMemo(
    () =>
      allVehicles
        .filter((v) => v.status !== 'BAJA')
        .sort((a, b) => a.plate.localeCompare(b.plate)),
    [allVehicles]
  );
  const activeSemis = useMemo(
    () => activeVehicles.filter((v) => v.asset_type === 'SEMI'),
    [activeVehicles]
  );
  const activeDrivers = useMemo(
    () =>
      allDrivers
        .filter((d) => d.onboarding_status !== 'BAJA')
        .sort((a, b) => a.full_name.localeCompare(b.full_name)),
    [allDrivers]
  );
  const currentSets = useMemo(() => activeSets.filter((s) => !s.ended_at), [activeSets]);

  // Load signed URLs for incident photos (keyed by photo_path)
  useEffect(() => {
    let cancelled = false;
    async function loadThumbs() {
      const neededPaths = Array.from(
        new Set(
          incidents
            .map((inc) => inc.photo_path)
            .filter((p): p is string => Boolean(p))
            .filter((p) => !photoUrls[p] && !failedPhotoPathsRef.current.has(p))
        )
      );
      if (neededPaths.length === 0) return;
      const entries = await Promise.all(
        neededPaths.slice(0, 30).map(async (path) => {
          const url = await getSignedIncidentUrl(path);
          return [path, url] as const;
        })
      );
      if (cancelled) return;
      setPhotoUrls((prev) => {
        let changed = false;
        const next = { ...prev };
        for (const [path, url] of entries) {
          if (url) {
            next[path] = url;
            changed = true;
          } else {
            failedPhotoPathsRef.current.add(path);
          }
        }
        return changed ? next : prev;
      });
    }
    loadThumbs();
    return () => {
      cancelled = true;
    };
  }, [incidents, photoUrls]);

  // Linked Work Order lookup
  const otMap = useMemo(() => {
    const m = new Map<string, WorkOrder>();
    for (const w of workOrders) m.set(w.id, w);
    return m;
  }, [workOrders]);

  const monthBuckets = useMemo(() => buildLast12MonthBuckets(), []);

  // === INCIDENTS 12-MONTH CHART DATA ===
  const incidentsByMonth = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const b of monthBuckets) counts[b.key] = 0;
    for (const inc of incidents) {
      if (inc.status === 'DESCARTADO') continue;
      const key = inc.incident_date.slice(0, 7);
      if (key in counts) counts[key]++;
    }
    const maxCount = Math.max(1, ...Object.values(counts));
    return {
      rows: monthBuckets.map((b) => ({
        ...b,
        count: counts[b.key] || 0,
      })),
      maxCount,
    };
  }, [incidents, monthBuckets]);

  // === FINANCIAL / OT ANALYTICS ===
  const analytics = useMemo(() => {
    const validOts = workOrders.filter((w) => w.status !== 'ANULADA');
    let totalSpent = 0;
    let fuelSpent = 0;
    let maintSpent = 0;
    let totalLiters = 0;
    let pendingInvoice = 0;

    const monthlyMap: Record<string, { fuel: number; maint: number }> = {};
    for (const b of monthBuckets) monthlyMap[b.key] = { fuel: 0, maint: 0 };

    const byPlate: Record<
      string,
      { plate: string; company: CompanyName; spent: number; otCount: number; incidentCount: number }
    > = {};
    const byProvider: Record<string, { name: string; spent: number; otCount: number }> = {};
    const byCategory: Record<string, { category: string; spent: number; otCount: number }> = {};

    for (const ot of validOts) {
      const amount = ot.status === 'FACTURADA' ? Number(ot.final_amount || 0) : 0;
      const isFuel = ot.ot_type === 'GASOIL' || ot.category === 'COMBUSTIBLE';

      if (ot.status === 'EMITIDA' || ot.status === 'EN_CURSO') pendingInvoice++;
      if (ot.fuel_liters) totalLiters += Number(ot.fuel_liters);

      if (amount > 0) {
        totalSpent += amount;
        if (isFuel) fuelSpent += amount;
        else maintSpent += amount;

        const mKey = ot.issue_date.slice(0, 7);
        if (mKey in monthlyMap) {
          if (isFuel) monthlyMap[mKey].fuel += amount;
          else monthlyMap[mKey].maint += amount;
        }
      }

      // Plate aggregation
      const plate = ot.vehicle_plate || 'SIN_PATENTE';
      if (!byPlate[plate]) {
        byPlate[plate] = { plate, company: ot.company, spent: 0, otCount: 0, incidentCount: 0 };
      }
      byPlate[plate].spent += amount;
      byPlate[plate].otCount += 1;

      // Provider aggregation
      const prov = ot.provider_name || 'Sin proveedor';
      if (!byProvider[prov]) byProvider[prov] = { name: prov, spent: 0, otCount: 0 };
      byProvider[prov].spent += amount;
      byProvider[prov].otCount += 1;

      // Category aggregation
      const cat = ot.category;
      if (!byCategory[cat]) byCategory[cat] = { category: cat, spent: 0, otCount: 0 };
      byCategory[cat].spent += amount;
      byCategory[cat].otCount += 1;
    }

    for (const inc of incidents) {
      if (inc.status === 'DESCARTADO') continue;
      const plate = inc.vehicle_plate || 'SIN_PATENTE';
      if (!byPlate[plate]) {
        byPlate[plate] = { plate, company: inc.company, spent: 0, otCount: 0, incidentCount: 0 };
      }
      byPlate[plate].incidentCount += 1;
    }

    const monthlyRows = monthBuckets.map((b) => ({
      ...b,
      fuel: monthlyMap[b.key].fuel,
      maint: monthlyMap[b.key].maint,
      total: monthlyMap[b.key].fuel + monthlyMap[b.key].maint,
    }));
    const maxMonthSpent = Math.max(1, ...monthlyRows.map((r) => r.total));

    const topPlates = Object.values(byPlate)
      .sort((a, b) => b.spent - a.spent || b.incidentCount - a.incidentCount || b.otCount - a.otCount)
      .slice(0, 10);

    const topProviders = Object.values(byProvider)
      .sort((a, b) => b.spent - a.spent || b.otCount - a.otCount)
      .slice(0, 10);

    const categoriesList = Object.values(byCategory).sort(
      (a, b) => b.spent - a.spent || b.otCount - a.otCount
    );

    return {
      totalOts: validOts.length,
      totalSpent,
      fuelSpent,
      maintSpent,
      totalLiters,
      pendingInvoice,
      monthlyRows,
      maxMonthSpent,
      topPlates,
      topProviders,
      categoriesList,
    };
  }, [workOrders, incidents, monthBuckets]);

  function openNewIncident() {
    setEditingInc(null);
    setCompany(defaultCompany);
    setIncidentDate(todayLocalIso());
    setDueDate('');
    setVehicleId('');
    setCustomPlate('');
    setSemiId('');
    setDriverId('');
    setIncidentType('MECANICO');
    setSeverity('MEDIO');
    setTitle('');
    setDescription('');
    setOdometerKm('');
    setReportedBy(userLabel);
    setStatus('PENDIENTE');
    setEstimatedCost('');
    setResolutionNotes('');
    setPhotoFile(null);
    setPhotoError(null);
    setReadingPhoto(false);
    setFormError(null);
    setShowModal(true);
  }

  function openEditIncident(inc: FleetIncident) {
    setEditingInc(inc);
    setCompany(inc.company);
    setIncidentDate(inc.incident_date);
    setDueDate(inc.due_date ?? '');
    setVehicleId(inc.vehicle_id ?? '');
    setCustomPlate(inc.vehicle_id ? '' : inc.vehicle_plate);
    setSemiId(inc.semi_id ?? '');
    setDriverId(inc.driver_id ?? '');
    setIncidentType(inc.incident_type);
    setSeverity(inc.severity);
    setTitle(inc.title);
    setDescription(inc.description ?? '');
    setOdometerKm(inc.odometer_km !== null && inc.odometer_km !== undefined ? String(inc.odometer_km) : '');
    setReportedBy(inc.reported_by);
    setStatus(inc.status);
    setEstimatedCost(
      inc.estimated_cost !== null && inc.estimated_cost !== undefined ? String(inc.estimated_cost) : ''
    );
    setResolutionNotes(inc.resolution_notes ?? '');
    setPhotoFile(null);
    setPhotoError(null);
    setReadingPhoto(false);
    setFormError(null);
    setShowModal(true);
  }

  async function handlePhotoSelected(picked: File) {
    setPhotoError(null);
    setFormError(null);
    setReadingPhoto(true);
    try {
      const prepared = await prepareUploadFile(picked, 10);
      if (!prepared.ok) {
        setPhotoFile(null);
        setPhotoError(prepared.error);
        return;
      }
      setPhotoFile(prepared.file);
    } finally {
      setReadingPhoto(false);
    }
  }

  function handlePickVehicle(vId: string) {
    setVehicleId(vId);
    const veh = allVehicles.find((v) => v.id === vId);
    if (!veh) return;
    setCompany(veh.company);
    if (veh.odometer_km) setOdometerKm(String(veh.odometer_km));

    const setMatch = currentSets.find((s) => s.tractor_id === vId || s.semi_id === vId);
    if (setMatch) {
      if (setMatch.driver_id) setDriverId(setMatch.driver_id);
      if (veh.asset_type !== 'SEMI' && setMatch.semi_id) setSemiId(setMatch.semi_id);
    }
  }

  async function handleSaveIncident(e: FormEvent) {
    e.preventDefault();
    setFormError(null);

    const veh = allVehicles.find((v) => v.id === vehicleId);
    const finalPlate = veh?.plate || customPlate.trim().toUpperCase();
    if (!finalPlate) {
      setFormError('Seleccioná un vehículo o escribí la patente.');
      return;
    }
    if (!title.trim()) {
      setFormError('Ingresá un título corto del incidente (ej. Choque espejo conductor).');
      return;
    }

    const parsedOdo = odometerKm.trim() !== '' ? Number(odometerKm) : null;
    if (parsedOdo !== null && (!Number.isFinite(parsedOdo) || parsedOdo < 0)) {
      setFormError('El odómetro debe ser un número mayor o igual a 0.');
      return;
    }
    const parsedEstCost = estimatedCost.trim() !== '' ? Number(estimatedCost) : null;
    if (parsedEstCost !== null && (!Number.isFinite(parsedEstCost) || parsedEstCost < 0)) {
      setFormError('El costo estimado debe ser mayor o igual a 0.');
      return;
    }

    setSaving(true);
    let newlyUploadedPhotoPath: string | null = null;
    try {
      const oldPhotoPath = editingInc?.photo_path ?? null;
      let photoPath = oldPhotoPath;
      let photoName = editingInc?.photo_name ?? null;

      if (photoFile) {
        const safe = photoFile.name.replace(/[^a-zA-Z0-9._-]/g, '_');
        const yr = incidentDate.slice(0, 4) || String(new Date().getFullYear());
        photoPath = `${company}/${yr}/INC_${finalPlate}_${Date.now()}_${safe}`;
        photoName = photoFile.name;
        const { error: upErr } = await supabase.storage
          .from('incidentes')
          .upload(photoPath, photoFile, {
            upsert: true,
            contentType: photoFile.type,
          });
        if (upErr) throw upErr;
        newlyUploadedPhotoPath = photoPath;
      }

      const semiVeh = allVehicles.find((v) => v.id === semiId);
      const drv = allDrivers.find((d) => d.id === driverId);

      const payload = {
        company,
        incident_date: incidentDate,
        due_date: dueDate || null,
        vehicle_id: veh?.id ?? null,
        vehicle_plate: finalPlate,
        semi_id: semiVeh?.id ?? null,
        semi_plate: semiVeh?.plate ?? null,
        driver_id: drv?.id ?? null,
        driver_name: drv?.full_name ?? null,
        incident_type: incidentType,
        severity,
        title: title.trim(),
        description: description.trim() || null,
        odometer_km: parsedOdo !== null ? Math.round(parsedOdo) : null,
        reported_by: reportedBy.trim() || userLabel,
        status,
        estimated_cost: parsedEstCost,
        photo_path: photoPath,
        photo_name: photoName,
        resolution_notes: resolutionNotes.trim() || null,
        resolved_at:
          status === 'RESUELTO' ? (editingInc?.resolved_at ?? new Date().toISOString()) : null,
        created_by: editingInc ? editingInc.created_by : userId,
      };

      if (editingInc) {
        const { error } = await supabase
          .from('fleet_incidents')
          .update(payload)
          .eq('id', editingInc.id);
        if (error) throw error;
        if (photoFile && oldPhotoPath && oldPhotoPath !== photoPath) {
          await supabase.storage.from('incidentes').remove([oldPhotoPath]);
        }
      } else {
        const { error } = await supabase.from('fleet_incidents').insert(payload);
        if (error) throw error;
      }

      setShowModal(false);
      await onReload();
    } catch (err) {
      if (newlyUploadedPhotoPath) {
        await supabase.storage.from('incidentes').remove([newlyUploadedPhotoPath]).catch(() => {});
      }
      setFormError(friendlyDbError(err, 'Error guardando el incidente'));
    } finally {
      setSaving(false);
    }
  }

  async function handleConfirmDeleteIncident() {
    if (!confirmDeleteInc) return;
    setDeletingInc(true);
    setActionError(null);
    try {
      const oldPhoto = confirmDeleteInc.photo_path;
      // Delete DB row FIRST so photo is not lost if DB delete fails
      const { error } = await supabase
        .from('fleet_incidents')
        .delete()
        .eq('id', confirmDeleteInc.id);
      if (error) {
        setActionError(`No se pudo eliminar el incidente: ${error.message}`);
        setConfirmDeleteInc(null);
        return;
      }
      if (oldPhoto) {
        await supabase.storage.from('incidentes').remove([oldPhoto]);
      }
      setConfirmDeleteInc(null);
      await onReload();
    } finally {
      setDeletingInc(false);
    }
  }

  function handleTriggerOtFromIncident(inc: FleetIncident) {
    const typeInfo = INCIDENT_TYPES.find((t) => t.value === inc.incident_type);
    const taskBody = `[Incidente #${inc.incident_number}] ${inc.title}${
      inc.description ? `\nDetalle: ${inc.description}` : ''
    }`;
    onCreateOtFromIncident({
      incidentId: inc.id,
      incidentNumber: inc.incident_number,
      company: inc.company,
      vehicleId: inc.vehicle_id,
      vehiclePlate: inc.vehicle_plate,
      semiId: inc.semi_id,
      driverId: inc.driver_id,
      category: typeInfo?.otCat ?? 'TALLER',
      tasks: taskBody,
    });
  }

  function handleExportIncidentsCsv() {
    const headers = [
      'N°',
      'Empresa',
      'Fecha Reporte',
      'Fecha Límite',
      'Patente',
      'Semi',
      'Chofer',
      'Tipo',
      'Gravedad',
      'Incidente',
      'Detalle',
      'Odómetro (km)',
      'Reportó',
      'Estado',
      'OT Vinculada',
      'Costo Real / Estimado ($)',
    ];

    const rows = filteredIncidents.map((inc) => {
      const linkedOt = inc.work_order_id ? otMap.get(inc.work_order_id) : null;
      const cost = linkedOt?.final_amount ?? inc.estimated_cost ?? '';
      return [
        inc.incident_number,
        companyLabel(inc.company),
        formatDateAr(inc.incident_date),
        inc.due_date ? formatDateAr(inc.due_date) : '',
        inc.vehicle_plate,
        inc.semi_plate ?? '',
        inc.driver_name ?? '',
        inc.incident_type,
        inc.severity,
        inc.title,
        inc.description ?? '',
        inc.odometer_km ?? '',
        inc.reported_by,
        inc.status,
        linkedOt ? `OT N° ${linkedOt.ot_number}` : '',
        cost,
      ];
    });

    downloadExcelCsv(
      `ProtoFlota_Incidentes_${todayLocalIso()}.csv`,
      headers,
      rows
    );
  }

  function handleExportWorkOrdersCsv() {
    const headers = [
      'Empresa',
      'Tipo OT',
      'N° OT',
      'Fecha',
      'Rubro',
      'Proveedor',
      'Patente',
      'Semirremolque',
      'Chofer',
      'Tareas / Detalle',
      'Litros Gasoil',
      'Estado',
      'N° Factura',
      'Monto Final ($)',
    ];

    const rows = workOrders.map((ot) => [
      companyLabel(ot.company),
      ot.ot_type === 'GASOIL' ? 'OT Gasoil' : 'OT General',
      ot.ot_number,
      formatDateAr(ot.issue_date),
      ot.category,
      ot.provider_name,
      ot.vehicle_plate ?? '',
      ot.semi_plate ?? '',
      ot.driver_name ?? '',
      ot.tasks,
      ot.fuel_liters ?? '',
      ot.status,
      ot.invoice_number ?? '',
      ot.final_amount ?? '',
    ]);

    downloadExcelCsv(
      `ProtoFlota_Reporte_OTs_Gastos_${todayLocalIso()}.csv`,
      headers,
      rows
    );
  }

  const filteredIncidents = useMemo(() => {
    return incidents.filter((inc) => {
      if (statusFilter === 'ABIERTOS' && inc.status !== 'PENDIENTE' && inc.status !== 'EN_TALLER') {
        return false;
      }
      if (
        statusFilter === 'CRITICO' &&
        !(inc.severity === 'CRITICO' && (inc.status === 'PENDIENTE' || inc.status === 'EN_TALLER'))
      ) {
        return false;
      }
      if (
        statusFilter !== 'ALL' &&
        statusFilter !== 'ABIERTOS' &&
        statusFilter !== 'CRITICO' &&
        inc.status !== statusFilter
      ) {
        return false;
      }
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        const hay = `${inc.incident_number} ${inc.vehicle_plate} ${inc.semi_plate ?? ''} ${inc.driver_name ?? ''} ${inc.title} ${inc.description ?? ''} ${inc.reported_by}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [incidents, statusFilter, search]);

  const openIncidentsCount = incidents.filter(
    (i) => i.status === 'PENDIENTE' || i.status === 'EN_TALLER'
  ).length;
  const criticalOpenCount = incidents.filter(
    (i) => i.severity === 'CRITICO' && (i.status === 'PENDIENTE' || i.status === 'EN_TALLER')
  ).length;
  const resolvedCount = incidents.filter((i) => i.status === 'RESUELTO').length;

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Auditoría Operativa · Costos e Incidentes"
        title={
          subTab === 'incidents'
            ? 'Incidentes y Novedades'
            : 'Reportes de Gastos y Rendimiento'
        }
        description={
          subTab === 'incidents'
            ? 'Registro de fallas, choques, neumáticos y multas con generación directa de OT.'
            : 'Consolidado financiero de Órdenes de Trabajo, Facturas QR ARCA e Incidentes.'
        }
        actions={
          subTab === 'incidents' ? (
            <>
              <Button variant="secondary" size="md" onClick={handleExportIncidentsCsv}>
                <Download className="w-3.5 h-3.5 text-[var(--pf-accent)]" />
                Exportar CSV
              </Button>
              <Button variant="danger" size="md" onClick={openNewIncident}>
                <Plus className="w-3.5 h-3.5" />
                Reportar Incidente
              </Button>
            </>
          ) : (
            <Button variant="primary" size="md" onClick={handleExportWorkOrdersCsv}>
              <Download className="w-3.5 h-3.5" />
              Exportar Excel / CSV
            </Button>
          )
        }
        bottomSlot={
          <TabBar
            value={subTab}
            onChange={setSubTab}
            items={[
              {
                value: 'incidents',
                label: 'Incidentes de Flota',
                count: `${openIncidentsCount} abiertos`,
                icon: Zap,
              },
              {
                value: 'analytics',
                label: 'Reportes y Gastos ($)',
                count: `${analytics.totalOts} OTs`,
                icon: BarChart3,
              },
            ]}
          />
        }
      />

      {subTab === 'incidents' ? (
        <div className="space-y-4">
          {actionError && (
            <AlertBanner tone="danger" onDismiss={() => setActionError(null)}>
              {actionError}
            </AlertBanner>
          )}
          {/* Paired Compact Telemetry Band: KPIs (3 cols) + 12-Month Bar Chart (9 cols) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
            <div className="lg:col-span-3 bg-[var(--pf-surface)] border border-[var(--pf-border)] grid grid-cols-3 lg:grid-cols-1 divide-x lg:divide-x-0 lg:divide-y divide-[var(--pf-divider)]">
              <button
                type="button"
                onClick={() => setStatusFilter(statusFilter === 'ABIERTOS' ? 'ALL' : 'ABIERTOS')}
                title="Filtrar incidentes abiertos (pendientes y en taller)"
                className={`text-left px-3.5 py-2.5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-1 hover:bg-[var(--pf-surface-hover)] transition cursor-pointer ${
                  statusFilter === 'ABIERTOS' ? 'bg-[var(--pf-warn-soft)]' : ''
                }`}
              >
                <span className="text-xs font-medium text-[var(--pf-ink-secondary)]">Abiertos</span>
                <span className="font-mono-tech text-xl lg:text-2xl font-semibold text-[var(--pf-warn)] leading-none">
                  {openIncidentsCount}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setStatusFilter(statusFilter === 'CRITICO' ? 'ALL' : 'CRITICO')}
                title="Filtrar incidentes críticos"
                className={`text-left px-3.5 py-2.5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-1 hover:bg-[var(--pf-surface-hover)] transition cursor-pointer ${
                  statusFilter === 'CRITICO' ? 'bg-[var(--pf-danger-soft)]' : ''
                }`}
              >
                <span className="text-xs font-medium text-[var(--pf-ink-secondary)]">Críticos</span>
                <span className="font-mono-tech text-xl lg:text-2xl font-semibold text-[var(--pf-danger)] leading-none">
                  {criticalOpenCount}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setStatusFilter(statusFilter === 'RESUELTO' ? 'ALL' : 'RESUELTO')}
                title="Filtrar incidentes resueltos"
                className={`text-left px-3.5 py-2.5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-1 hover:bg-[var(--pf-surface-hover)] transition cursor-pointer ${
                  statusFilter === 'RESUELTO' ? 'bg-[var(--pf-ok-soft)]' : ''
                }`}
              >
                <span className="text-xs font-medium text-[var(--pf-ink-secondary)]">Resueltos</span>
                <span className="font-mono-tech text-xl lg:text-2xl font-semibold text-[var(--pf-ok)] leading-none">
                  {resolvedCount}
                </span>
              </button>
            </div>

            {/* 12-Month Architectural Bar Chart */}
            <div className="lg:col-span-9 bg-[var(--pf-surface)] border border-[var(--pf-border)] px-4 py-3 space-y-2">
              <div className="flex items-baseline justify-between gap-2">
                <p className="text-xs font-medium text-[var(--pf-ink-secondary)]">
                  Incidentes por mes · Últimos 12 meses
                </p>
                <span className="font-mono-tech text-xs font-semibold text-[var(--pf-ink-muted)]">
                  Total: {incidentsByMonth.rows.reduce((s, r) => s + r.count, 0)}
                </span>
              </div>

              <div className="h-24 flex items-end gap-1.5 sm:gap-2 pt-6 border-b border-[var(--pf-border)] pb-0">
                {incidentsByMonth.rows.map((row) => {
                  const heightPct =
                    row.count === 0 ? 4 : Math.max(14, Math.round((row.count / incidentsByMonth.maxCount) * 100));
                  const isHovered = hoveredIncMonth === row.key;
                  return (
                    <div
                      key={row.key}
                      onMouseEnter={() => setHoveredIncMonth(row.key)}
                      onMouseLeave={() => setHoveredIncMonth(null)}
                      onClick={() => setHoveredIncMonth((prev) => (prev === row.key ? null : row.key))}
                      className="relative flex-1 h-full flex flex-col items-center justify-end gap-0.5 min-w-0 cursor-pointer"
                    >
                      {isHovered && (
                        <div
                          style={{ boxShadow: 'var(--pf-shadow-tooltip)' }}
                          className="absolute -top-7 z-20 whitespace-nowrap px-2 py-0.5 rounded-[3px] bg-[var(--pf-rail)] text-white font-mono-tech text-[11px] font-medium pointer-events-none"
                        >
                          {row.label} · {row.count} inc.
                        </div>
                      )}
                      <span
                        className={`font-mono-tech text-[11px] font-medium ${
                          row.count > 0 ? 'text-[var(--pf-ink-secondary)]' : 'text-transparent'
                        }`}
                      >
                        {row.count}
                      </span>
                      <div className="w-full h-full flex items-end bg-[var(--pf-inset-subtle)]">
                        <div
                          style={{ height: `${heightPct}%` }}
                          className={`w-full transition-all duration-200 ${
                            row.count > 0
                              ? isHovered
                                ? 'bg-[var(--pf-danger-hover)]'
                                : 'bg-[var(--pf-danger)]'
                              : 'bg-[var(--pf-border)]'
                          }`}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
              <div className="flex gap-1.5 sm:gap-2">
                {incidentsByMonth.rows.map((row) => (
                  <div
                    key={row.key}
                    className="flex-1 text-center font-mono-tech text-[11px] text-[var(--pf-ink-muted)] truncate"
                  >
                    {row.label}
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Search & Recessed Segmented Filters */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <SearchInput
              value={search}
              onChange={setSearch}
              placeholder="Buscar por patente, chofer, N° incidente o descripción..."
              className="flex-1 max-w-lg"
            />

            <div className="flex items-center overflow-x-auto pb-1 lg:pb-0">
              <SegmentedFilter
                value={statusFilter}
                onChange={setStatusFilter}
                options={[
                  { value: 'ALL', label: 'Todos' },
                  { value: 'ABIERTOS', label: 'Abiertos' },
                  { value: 'PENDIENTE', label: 'Pendientes' },
                  { value: 'EN_TALLER', label: 'En Taller' },
                  { value: 'CRITICO', label: 'Críticos' },
                  { value: 'RESUELTO', label: 'Resueltos' },
                  ...(incidents.some((i) => i.status === 'DESCARTADO')
                    ? [{ value: 'DESCARTADO' as const, label: 'Descartados' }]
                    : []),
                ]}
              />
            </div>
          </div>

          {/* Incidents Desktop 12-Column Register */}
          {filteredIncidents.length === 0 ? (
            <EmptyState
              icon={<Camera className="w-7 h-7" />}
              title="No hay incidentes reportados con ese filtro"
              description={
                statusFilter !== 'ALL' || search.trim() ? (
                  'Probá limpiar la búsqueda o ver todos los estados.'
                ) : (
                  <>
                    Usá <strong>Reportar Incidente</strong> para registrar una falla, choque o novedad con foto.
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
                <div className="col-span-2">N° / Unidad</div>
                <div className="col-span-3">Incidente / Detalle</div>
                <div className="col-span-2">Fecha / Chofer / Km</div>
                <div className="col-span-2">OT / Evidencia</div>
                <div className="col-span-1">Estado</div>
                <div className="col-span-2 text-right">Acciones</div>
              </div>

              <div className="divide-y divide-[var(--pf-divider)]">
                {filteredIncidents.map((inc) => {
                  const linkedOt = inc.work_order_id ? otMap.get(inc.work_order_id) : null;
                  const thumbUrl = inc.photo_path ? photoUrls[inc.photo_path] : undefined;
                  const isImage =
                    inc.photo_name && !inc.photo_name.toLowerCase().endsWith('.pdf');
                  const sevText =
                    inc.severity === 'CRITICO'
                      ? 'text-[var(--pf-danger)]'
                      : inc.severity === 'MEDIO'
                        ? 'text-[var(--pf-warn)]'
                        : 'text-[var(--pf-ink-muted)]';

                  return (
                    <div
                      key={inc.id}
                      className="pf-ledger-row px-4 py-3 grid grid-cols-1 lg:grid-cols-12 gap-2.5 lg:gap-3 items-center"
                    >
                      {/* Col 1-2: # + Plate + Company + Severity */}
                      <div className="lg:col-span-2 flex items-start justify-between lg:block gap-2 min-w-0">
                        <div className="min-w-0 space-y-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-mono-tech font-semibold text-[11px] text-[var(--pf-ink-muted)]">
                              #{inc.incident_number}
                            </span>
                            <button
                              type="button"
                              disabled={!inc.vehicle_id}
                              onClick={() => inc.vehicle_id && onNavigateVehicle(inc.vehicle_id)}
                              className="font-mono-tech font-bold text-xs sm:text-[13px] text-[var(--pf-ink)] hover:text-[var(--pf-accent)] hover:underline disabled:no-underline cursor-pointer disabled:cursor-default"
                            >
                              {inc.vehicle_plate}
                            </button>
                            {inc.semi_plate && <MetaTag>+{inc.semi_plate}</MetaTag>}
                          </div>
                          <div className="flex items-center gap-2 flex-wrap">
                            <CompanyMarker company={inc.company} />
                            <span
                              className={`font-mono-tech text-[11px] font-semibold uppercase tracking-wide ${sevText}`}
                            >
                              · {inc.severity}
                            </span>
                          </div>
                        </div>
                        <div className="lg:hidden">
                          <StatusBadge tone={incidentStatusTone(inc.status)}>
                            {inc.status.replace('_', ' ')}
                          </StatusBadge>
                        </div>
                      </div>

                      {/* Col 3-5: Title + Description */}
                      <div className="lg:col-span-3 min-w-0 space-y-0.5">
                        <p className="font-semibold text-xs sm:text-[13px] text-[var(--pf-ink)] truncate" title={inc.title}>
                          {inc.title}
                        </p>
                        {inc.description && (
                          <p
                            className="text-xs text-[var(--pf-ink-secondary)] line-clamp-2 leading-snug"
                            title={inc.description}
                          >
                            {inc.description}
                          </p>
                        )}
                      </div>

                      {/* Col 6-7: Dates + Driver + Odometer */}
                      <div className="lg:col-span-2 min-w-0 space-y-0.5 text-[11px] text-[var(--pf-ink-muted)]">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-mono-tech text-[var(--pf-ink-secondary)]">
                            {formatDateAr(inc.incident_date)}
                          </span>
                          {inc.due_date && (
                            <span className="font-mono-tech font-semibold text-[var(--pf-warn)]">
                              · Lím. {formatDateAr(inc.due_date)}
                            </span>
                          )}
                        </div>
                        <p className="truncate">
                          {inc.driver_name || inc.reported_by}
                          {inc.odometer_km ? (
                            <span className="font-mono-tech inline-flex items-center gap-0.5 ml-1.5">
                              · <Gauge className="w-3 h-3" />
                              {inc.odometer_km.toLocaleString('es-AR')}
                            </span>
                          ) : null}
                        </p>
                      </div>

                      {/* Col 8-9: Linked OT + Photo Evidence */}
                      <div className="lg:col-span-2 flex items-center gap-2.5 min-w-0">
                        {inc.photo_path && (
                          <button
                            type="button"
                            onClick={async () => {
                              const url = await getSignedIncidentUrl(inc.photo_path!);
                              if (url) window.open(url, '_blank', 'noopener,noreferrer');
                              else setActionError('No se pudo abrir la foto del incidente.');
                            }}
                            className="w-12 h-9 rounded-[4px] border border-[var(--pf-border-strong)] overflow-hidden bg-[var(--pf-inset)] flex items-center justify-center hover:border-[var(--pf-ink)] transition cursor-pointer shrink-0"
                            title="Ver imagen adjunta"
                          >
                            {thumbUrl && isImage ? (
                              <img
                                src={thumbUrl}
                                alt={inc.title}
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <ImageIcon className="w-3.5 h-3.5 text-[var(--pf-ink-muted)]" />
                            )}
                          </button>
                        )}
                        <div className="min-w-0 text-[11px]">
                          {linkedOt ? (
                            <div className="text-[var(--pf-ok)] font-semibold truncate">
                              <span className="inline-flex items-center gap-1">
                                <ClipboardList className="w-3 h-3 shrink-0" />
                                <span className="font-mono-tech">OT #{linkedOt.ot_number}</span>
                              </span>
                              <p className="text-[11px] text-[var(--pf-ink-muted)] font-normal truncate">
                                {linkedOt.provider_name}
                                {linkedOt.final_amount
                                  ? ` · $${Number(linkedOt.final_amount).toLocaleString('es-AR')}`
                                  : ''}
                              </p>
                            </div>
                          ) : (
                            <span className="text-[var(--pf-ink-faint)]">Sin OT vinculada</span>
                          )}
                        </div>
                      </div>

                      {/* Col 10: Status (Desktop) */}
                      <div className="hidden lg:flex lg:col-span-1 items-center">
                        <StatusBadge tone={incidentStatusTone(inc.status)} showDot={false}>
                          {inc.status.replace('_', ' ')}
                        </StatusBadge>
                      </div>

                      {/* Col 11-12: Actions */}
                      <div className="lg:col-span-2 flex items-center justify-between lg:justify-end gap-1.5 flex-wrap">
                        {!linkedOt &&
                          (inc.status === 'PENDIENTE' || inc.status === 'EN_TALLER') && (
                            <Button
                              variant="primary"
                              size="sm"
                              onClick={() => handleTriggerOtFromIncident(inc)}
                              title="Emitir una Orden de Trabajo vinculada a este incidente"
                            >
                              <Wrench className="w-3.5 h-3.5 text-[#e69422]" />
                              <span>Generar OT</span>
                            </Button>
                          )}
                        <div className="flex items-center gap-1">
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => openEditIncident(inc)}
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>Editar</span>
                          </Button>
                          <IconButton
                            variant="danger-ghost"
                            size="sm"
                            onClick={() => setConfirmDeleteInc(inc)}
                            title="Eliminar incidente"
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
        /* === REPORTES Y GASTOS ($) === */
        <div className="space-y-5">
          <MetricStrip columns={4}>
            <MetricCell
              label="Total facturado"
              value={`$${analytics.totalSpent.toLocaleString('es-AR')}`}
              caption={`${analytics.totalOts} OTs válidas`}
            />
            <MetricCell
              label="Gasoil"
              value={`$${analytics.fuelSpent.toLocaleString('es-AR')}`}
              caption={`${analytics.totalLiters.toLocaleString('es-AR')} lts (${
                analytics.totalSpent > 0
                  ? Math.round((analytics.fuelSpent / analytics.totalSpent) * 100)
                  : 0
              }% del gasto)`}
              tone="warn"
            />
            <MetricCell
              label="Taller y repuestos"
              value={`$${analytics.maintSpent.toLocaleString('es-AR')}`}
              caption={`${
                analytics.totalSpent > 0
                  ? Math.round((analytics.maintSpent / analytics.totalSpent) * 100)
                  : 0
              }% del gasto total`}
              tone="accent"
            />
            <MetricCell
              label="Sin factura aún"
              value={analytics.pendingInvoice}
              caption="OTs emitidas pendientes"
              tone="danger"
            />
          </MetricStrip>

          {/* Desktop 12-Col Analytics Canvas: Stacked on 1366/1440, Side-by-Side on 1920px */}
          <div className="grid grid-cols-1 2xl:grid-cols-12 gap-6 items-start">
            {/* 12-Month Stacked Spend Chart */}
            <div className="2xl:col-span-6 bg-[var(--pf-surface)] border border-[var(--pf-border)] p-4 space-y-3">
              <div className="flex items-end justify-between flex-wrap gap-3 border-b border-[var(--pf-divider)] pb-2.5">
                <div>
                  <p className="pf-eyebrow">Evolución Mensual · ARS</p>
                  <h3 className="text-sm font-bold text-[var(--pf-ink)] mt-0.5">
                    Gastos Facturados — Últimos 12 Meses
                  </h3>
                </div>
                <div className="flex items-center gap-4 font-mono-tech text-[11px] font-semibold">
                  <span className="inline-flex items-center gap-1.5 text-[var(--pf-warn)]">
                    <span className="w-2.5 h-2.5 rounded-[1px] bg-[var(--pf-warn)]" />
                    Gasoil
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-[var(--pf-accent)]">
                    <span className="w-2.5 h-2.5 rounded-[1px] bg-[var(--pf-accent)]" />
                    Taller / Compras
                  </span>
                </div>
              </div>

              <div className="h-40 2xl:h-52 flex items-end gap-1.5 sm:gap-2 pt-8 border-b border-[var(--pf-border)] pb-0">
                {analytics.monthlyRows.map((row) => {
                  const totalPct =
                    row.total === 0
                      ? 3
                      : Math.max(12, Math.round((row.total / analytics.maxMonthSpent) * 100));
                  const fuelShare = row.total > 0 ? Math.round((row.fuel / row.total) * 100) : 0;
                  const maintShare = 100 - fuelShare;
                  const isHovered = hoveredSpendMonth === row.key;
                  return (
                    <div
                      key={row.key}
                      onMouseEnter={() => setHoveredSpendMonth(row.key)}
                      onMouseLeave={() => setHoveredSpendMonth(null)}
                      onClick={() => setHoveredSpendMonth((prev) => (prev === row.key ? null : row.key))}
                      className="relative flex-1 h-full flex flex-col items-center justify-end gap-1 min-w-0 cursor-pointer"
                    >
                      {isHovered && (
                        <div
                          style={{ boxShadow: 'var(--pf-shadow-tooltip)' }}
                          className="absolute -top-8 z-20 whitespace-nowrap px-2 py-1 rounded-[3px] bg-[var(--pf-rail)] text-white font-mono-tech text-[11px] font-medium pointer-events-none"
                        >
                          {row.label} · ${row.total.toLocaleString('es-AR')}
                        </div>
                      )}
                      <span
                        className={`font-mono-tech text-[11px] font-medium truncate max-w-full ${
                          row.total > 0 ? 'text-[var(--pf-ink-secondary)]' : 'text-transparent'
                        }`}
                      >
                        {row.total > 0 ? formatMoneyShort(row.total) : '0'}
                      </span>
                      <div className="w-full h-full flex items-end bg-[var(--pf-inset-subtle)]">
                        <div
                          style={{ height: `${totalPct}%` }}
                          className="w-full overflow-hidden flex flex-col justify-end bg-[var(--pf-border)] transition-all duration-200"
                        >
                          {row.total > 0 && (
                            <>
                              {maintShare > 0 && (
                                <div
                                  className="w-full bg-[var(--pf-accent)]"
                                  style={{ height: `${maintShare}%` }}
                                />
                              )}
                              {fuelShare > 0 && (
                                <div
                                  className="w-full bg-[var(--pf-warn)]"
                                  style={{ height: `${fuelShare}%` }}
                                />
                              )}
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
              <div className="flex gap-1.5 sm:gap-2">
                {analytics.monthlyRows.map((row) => (
                  <div
                    key={row.key}
                    className="flex-1 text-center font-mono-tech text-[11px] text-[var(--pf-ink-muted)] truncate"
                  >
                    {row.label}
                  </div>
                ))}
              </div>
            </div>

            {/* Open-Canvas 2-Column Editorial Rankings */}
            <div className="2xl:col-span-6 grid grid-cols-1 md:grid-cols-2 gap-6">
              <section className="space-y-2.5">
                <SectionHeader
                  eyebrow="Unidades"
                  title="Ranking de Patentes"
                  meta="Gasto · OTs · Inc."
                />
                {analytics.topPlates.length === 0 ? (
                  <p className="text-xs text-[var(--pf-ink-muted)] py-6 text-center">
                    Cuando cargues OTs o Incidentes vas a ver acá qué unidades demandan más gasto.
                  </p>
                ) : (
                  <div className="divide-y divide-[var(--pf-border)] border-b border-[var(--pf-border)]">
                    {analytics.topPlates.map((row) => {
                      const maxVal = Math.max(
                        1,
                        analytics.topPlates[0].spent || analytics.topPlates[0].otCount
                      );
                      const pct =
                        analytics.topPlates[0].spent > 0
                          ? Math.max(4, Math.round((row.spent / maxVal) * 100))
                          : Math.max(8, Math.round((row.otCount / maxVal) * 100));
                      return (
                        <div key={row.plate} className="py-2.5 space-y-1">
                          <div className="flex items-center justify-between text-xs gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="font-mono-tech font-bold text-[var(--pf-ink)]">
                                {row.plate}
                              </span>
                              <CompanyMarker company={row.company} />
                              <span className="font-mono-tech text-xs text-[var(--pf-ink-muted)]">
                                {row.otCount} OT · {row.incidentCount} inc.
                              </span>
                            </div>
                            <span className="font-mono-tech font-semibold text-[var(--pf-ink)] shrink-0">
                              ${row.spent.toLocaleString('es-AR')}
                            </span>
                          </div>
                          <ProgressBar percent={pct} tone="ink" size="xs" />
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              <section className="space-y-2.5">
                <SectionHeader
                  eyebrow="Talleres y Estaciones"
                  title="Gasto por Proveedor"
                  meta="Acumulado"
                />
                {analytics.topProviders.length === 0 ? (
                  <p className="text-xs text-[var(--pf-ink-muted)] py-6 text-center">
                    Sin datos de proveedores todavía.
                  </p>
                ) : (
                  <div className="divide-y divide-[var(--pf-border)] border-b border-[var(--pf-border)]">
                    {analytics.topProviders.map((row) => {
                      const maxVal = Math.max(
                        1,
                        analytics.topProviders[0].spent || analytics.topProviders[0].otCount
                      );
                      const pct =
                        analytics.topProviders[0].spent > 0
                          ? Math.max(4, Math.round((row.spent / maxVal) * 100))
                          : Math.max(8, Math.round((row.otCount / maxVal) * 100));
                      return (
                        <div key={row.name} className="py-2.5 space-y-1">
                          <div className="flex items-center justify-between text-xs gap-2">
                            <div className="min-w-0 truncate">
                              <span className="font-semibold text-[var(--pf-ink)]">{row.name}</span>{' '}
                              <span className="font-mono-tech text-xs text-[var(--pf-ink-muted)]">
                                ({row.otCount} OT)
                              </span>
                            </div>
                            <span className="font-mono-tech font-semibold text-[var(--pf-ok)] shrink-0">
                              ${row.spent.toLocaleString('es-AR')}
                            </span>
                          </div>
                          <ProgressBar percent={pct} tone="accent" size="xs" />
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            </div>
          </div>
        </div>
      )}

      {/* === MODAL: REPORTAR / EDITAR INCIDENTE === */}
      {showModal && (
        <Modal
          eyebrow="Registro de Novedad"
          eyebrowTone="danger"
          title={
            editingInc
              ? `Editar Incidente #${editingInc.incident_number}`
              : 'Reportar Nuevo Incidente'
          }
          size="md"
          onClose={() => setShowModal(false)}
        >
          <form onSubmit={handleSaveIncident} className="flex-1 overflow-y-auto p-5 space-y-4">
            {formError && <AlertBanner tone="danger">{formError}</AlertBanner>}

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

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="Unidad / Patente *">
                <SelectInput value={vehicleId} onChange={(e) => handlePickVehicle(e.target.value)}>
                  <option value="">— Elegir unidad —</option>
                  {activeVehicles.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.plate} · {v.asset_type} ({companyLabel(v.company)})
                    </option>
                  ))}
                </SelectInput>
                {!vehicleId && (
                  <TextInput
                    type="text"
                    mono
                    value={customPlate}
                    onChange={(e) => setCustomPlate(e.target.value.toUpperCase())}
                    placeholder="O escribir patente manual..."
                    className="mt-1.5 uppercase"
                  />
                )}
              </Field>

              <Field label="Semirremolque (opcional)">
                <SelectInput value={semiId} onChange={(e) => setSemiId(e.target.value)}>
                  <option value="">— Sin semi —</option>
                  {activeSemis.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.plate} ({companyLabel(v.company)})
                    </option>
                  ))}
                </SelectInput>
              </Field>
            </div>

            <Field label="Título del Incidente *">
              <TextInput
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Ej. Choque tapabarros copiloto / Rotura cubierta trasera"
              />
            </Field>

            <div className="grid grid-cols-2 gap-3">
              <Field label="Tipo de Novedad">
                <SelectInput
                  value={incidentType}
                  onChange={(e) => setIncidentType(e.target.value as IncidentType)}
                >
                  {INCIDENT_TYPES.map((t) => (
                    <option key={t.value} value={t.value}>
                      {t.label}
                    </option>
                  ))}
                </SelectInput>
              </Field>
              <Field label="Gravedad">
                <SelectInput
                  value={severity}
                  onChange={(e) => setSeverity(e.target.value as IncidentSeverity)}
                >
                  <option value="CRITICO">CRÍTICO (Camión parado)</option>
                  <option value="MEDIO">MEDIO (Programar taller)</option>
                  <option value="LEVE">LEVE (Estético / Seguimiento)</option>
                </SelectInput>
              </Field>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <Field label="Fecha Reporte *">
                <TextInput
                  type="date"
                  required
                  mono
                  value={incidentDate}
                  onChange={(e) => setIncidentDate(e.target.value)}
                />
              </Field>
              <Field label="Fecha Límite / Vencimiento">
                <TextInput
                  type="date"
                  mono
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                />
              </Field>
            </div>

            <div className="grid grid-cols-1 gap-3">
              <Field label="Chofer">
                <SelectInput value={driverId} onChange={(e) => setDriverId(e.target.value)}>
                  <option value="">— Sin chofer —</option>
                  {activeDrivers.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.full_name}
                    </option>
                  ))}
                </SelectInput>
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Odómetro (km)">
                <TextInput
                  type="number"
                  min={0}
                  mono
                  value={odometerKm}
                  onChange={(e) => setOdometerKm(e.target.value)}
                  placeholder="Ej. 342500"
                />
              </Field>
              <Field label="Reportado por">
                <TextInput
                  type="text"
                  value={reportedBy}
                  onChange={(e) => setReportedBy(e.target.value)}
                  placeholder="Nombre de quien reporta"
                />
              </Field>
            </div>

            <Field label="Detalle / Observaciones">
              <TextArea
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Descripción del daño o falla reportada..."
              />
            </Field>

            <Field label="Foto del Incidente / Acta (desde celular o PC)">
              <FileDropzone
                accept="application/pdf,image/*,.pdf,.jpg,.jpeg,.png,.webp"
                loading={readingPhoto}
                ready={Boolean(photoFile)}
                error={photoError}
                title={
                  photoFile
                    ? `Archivo listo: ${photoFile.name} (${formatFileSize(photoFile.size)})`
                    : editingInc?.photo_name
                      ? `Reemplazar (${editingInc.photo_name})`
                      : 'Tocá para subir foto del daño o PDF'
                }
                subtitle="Compatible con Google Drive, cámara y archivos del equipo"
                onFileSelect={handlePhotoSelected}
              />
            </Field>

            {editingInc && (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Estado">
                    <SelectInput
                      value={status}
                      onChange={(e) => setStatus(e.target.value as IncidentStatus)}
                    >
                      <option value="PENDIENTE">Pendiente</option>
                      <option value="EN_TALLER">En Taller</option>
                      <option value="RESUELTO">Resuelto</option>
                      <option value="DESCARTADO">Descartado</option>
                    </SelectInput>
                  </Field>
                  <Field label="Costo Estimado ($)">
                    <TextInput
                      type="number"
                      min={0}
                      mono
                      value={estimatedCost}
                      onChange={(e) => setEstimatedCost(e.target.value)}
                    />
                  </Field>
                </div>
                <Field label="Notas de Resolución (opcional)">
                  <TextArea
                    rows={2}
                    value={resolutionNotes}
                    onChange={(e) => setResolutionNotes(e.target.value)}
                    placeholder="Ej. Reparado en Taller Sur, se cambió manguera..."
                  />
                </Field>
              </div>
            )}

            <ModalFooter>
              <Button variant="tertiary" onClick={() => setShowModal(false)}>
                Cancelar
              </Button>
              <Button type="submit" variant="primary" disabled={saving || readingPhoto}>
                {saving ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Guardando...
                  </>
                ) : readingPhoto ? (
                  'Leyendo archivo...'
                ) : (
                  'Guardar Incidente'
                )}
              </Button>
            </ModalFooter>
          </form>
        </Modal>
      )}

      {confirmDeleteInc && (
        <ConfirmDialog
          tone="danger"
          title={`Eliminar incidente #${confirmDeleteInc.incident_number}`}
          description={
            <>
              Se eliminará el incidente{' '}
              <strong className="font-mono-tech text-[var(--pf-ink)]">
                #{confirmDeleteInc.incident_number}
              </strong>{' '}
              de la unidad <span className="font-mono-tech">{confirmDeleteInc.vehicle_plate}</span> ({confirmDeleteInc.title}).
            </>
          }
          consequence="Esta acción es irreversible y también eliminará la foto adjunta si existía."
          confirmLabel="Eliminar incidente"
          busy={deletingInc}
          onConfirm={handleConfirmDeleteIncident}
          onCancel={() => setConfirmDeleteInc(null)}
        />
      )}
    </div>
  );
}
