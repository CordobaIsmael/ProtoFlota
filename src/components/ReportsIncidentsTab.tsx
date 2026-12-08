import { useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from 'react';
import { motion } from 'framer-motion';
import {
  AlertTriangle,
  BarChart3,
  Camera,
  CheckCircle2,
  ClipboardList,
  Download,
  Edit3,
  Fuel,
  Gauge,
  Image as ImageIcon,
  Loader2,
  Plus,
  Search,
  Trash2,
  Truck,
  Upload,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import { companyBadgeStyle, companyLabel, formatDateAr } from '../lib/compliance';
import { downloadExcelCsv } from '../lib/csvExport';
import { getSignedIncidentUrl, supabase, validateUploadFile } from '../lib/supabase';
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

function severityBadge(sev: IncidentSeverity): string {
  switch (sev) {
    case 'CRITICO':
      return 'bg-rose-100 text-rose-800 border-rose-300';
    case 'MEDIO':
      return 'bg-amber-100 text-amber-800 border-amber-300';
    case 'LEVE':
      return 'bg-sky-100 text-sky-800 border-sky-200';
  }
}

function incidentStatusBadge(st: IncidentStatus): string {
  switch (st) {
    case 'PENDIENTE':
      return 'bg-amber-100 text-amber-900 border-amber-300';
    case 'EN_TALLER':
      return 'bg-sky-100 text-sky-900 border-sky-300';
    case 'RESUELTO':
      return 'bg-emerald-100 text-emerald-800 border-emerald-200';
    case 'DESCARTADO':
      return 'bg-slate-200 text-slate-600 border-slate-300';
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
  const [statusFilter, setStatusFilter] = useState<'ALL' | IncidentStatus | 'CRITICO'>('ALL');
  const [search, setSearch] = useState('');
  const [hoveredIncMonth, setHoveredIncMonth] = useState<string | null>(null);
  const [hoveredSpendMonth, setHoveredSpendMonth] = useState<string | null>(null);

  // Signed thumbnail URLs for incident photos
  const [photoUrls, setPhotoUrls] = useState<Record<string, string>>({});

  // Report / Edit Incident Modal
  const [showModal, setShowModal] = useState(false);
  const [editingInc, setEditingInc] = useState<FleetIncident | null>(null);
  const [company, setCompany] = useState<CompanyName>(defaultCompany);
  const [incidentDate, setIncidentDate] = useState(() => new Date().toISOString().slice(0, 10));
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
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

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

  // Load signed URLs for incident photos
  useEffect(() => {
    let cancelled = false;
    async function loadThumbs() {
      const toFetch = incidents.filter((inc) => inc.photo_path && !photoUrls[inc.id]);
      if (toFetch.length === 0) return;
      const entries = await Promise.all(
        toFetch.slice(0, 30).map(async (inc) => {
          const url = await getSignedIncidentUrl(inc.photo_path!);
          return [inc.id, url] as const;
        })
      );
      if (cancelled) return;
      setPhotoUrls((prev) => {
        const next = { ...prev };
        for (const [id, url] of entries) {
          if (url) next[id] = url;
        }
        return next;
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
      const amount = Number(ot.final_amount || 0);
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
    setIncidentDate(new Date().toISOString().slice(0, 10));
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
    setOdometerKm(inc.odometer_km ? String(inc.odometer_km) : '');
    setReportedBy(inc.reported_by);
    setStatus(inc.status);
    setEstimatedCost(inc.estimated_cost ? String(inc.estimated_cost) : '');
    setResolutionNotes(inc.resolution_notes ?? '');
    setPhotoFile(null);
    setFormError(null);
    setShowModal(true);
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

    setSaving(true);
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
          .upload(photoPath, photoFile, { upsert: true });
        if (upErr) throw upErr;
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
        odometer_km: odometerKm ? Number(odometerKm) : null,
        reported_by: reportedBy.trim() || userLabel,
        status,
        estimated_cost: estimatedCost ? Number(estimatedCost) : null,
        photo_path: photoPath,
        photo_name: photoName,
        resolution_notes: resolutionNotes.trim() || null,
        resolved_at: status === 'RESUELTO' ? new Date().toISOString() : null,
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
      setFormError(err instanceof Error ? err.message : 'Error guardando el incidente');
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteIncident(inc: FleetIncident) {
    if (!confirm(`¿Eliminar el incidente #${inc.incident_number} (${inc.vehicle_plate})?`)) return;
    if (inc.photo_path) {
      await supabase.storage.from('incidentes').remove([inc.photo_path]);
    }
    await supabase.from('fleet_incidents').delete().eq('id', inc.id);
    await onReload();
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
      `ProtoFlota_Incidentes_${new Date().toISOString().slice(0, 10)}.csv`,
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
      `ProtoFlota_Reporte_OTs_Gastos_${new Date().toISOString().slice(0, 10)}.csv`,
      headers,
      rows
    );
  }

  const filteredIncidents = useMemo(() => {
    return incidents.filter((inc) => {
      if (statusFilter === 'CRITICO' && inc.severity !== 'CRITICO') return false;
      if (statusFilter !== 'ALL' && statusFilter !== 'CRITICO' && inc.status !== statusFilter) {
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
      {/* Animated Sliding Sub-tabs (Dosely style) */}
      <div className="flex rounded-full bg-white border border-slate-200 p-1">
        {(
          [
            ['incidents', `Incidentes de Flota (${openIncidentsCount} abiertos)`, Zap],
            ['analytics', 'Reportes y Gastos ($)', BarChart3],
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
                  layoutId="reports-subtab-pill"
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

      {subTab === 'incidents' ? (
        <div className="space-y-4">
          {/* Header + Actions */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div>
              <h2 className="text-lg font-extrabold text-slate-900">
                Incidentes y Novedades de Flota
              </h2>
              <p className="text-xs text-slate-500">
                Registrá fallas, choques, gomas o multas con foto y generá la OT en 1 clic.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleExportIncidentsCsv}
                className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl bg-white border border-slate-300 hover:bg-slate-50 text-slate-800 text-xs font-bold"
              >
                <Download className="w-4 h-4 text-sky-600" />
                Exportar (CSV)
              </button>
              <button
                type="button"
                onClick={openNewIncident}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-full bg-[#cf432e] hover:bg-[#b63623] text-white text-xs font-extrabold shadow-xs transition"
              >
                <Plus className="w-4 h-4" />
                Reportar Incidente
              </button>
            </div>
          </div>

          {/* KPIs */}
          <div className="grid grid-cols-3 gap-2.5">
            <div className="bg-white p-3.5 rounded-2xl border border-slate-200">
              <p className="text-[10px] font-bold text-amber-600 uppercase">Abiertos</p>
              <p className="text-2xl font-extrabold text-amber-600 mt-0.5">{openIncidentsCount}</p>
            </div>
            <div className="bg-white p-3.5 rounded-2xl border border-slate-200">
              <p className="text-[10px] font-bold text-rose-600 uppercase">Críticos</p>
              <p className="text-2xl font-extrabold text-rose-600 mt-0.5">{criticalOpenCount}</p>
            </div>
            <div className="bg-white p-3.5 rounded-2xl border border-slate-200">
              <p className="text-[10px] font-bold text-emerald-700 uppercase">Resueltos</p>
              <p className="text-2xl font-extrabold text-emerald-700 mt-0.5">{resolvedCount}</p>
            </div>
          </div>

          {/* 12-Month Bar Chart (Amber bars like classic fleet dashboards) */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-xs space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-extrabold text-slate-700 uppercase tracking-wide">
                Incidentes Últimos 12 Meses
              </h3>
              <span className="text-[11px] font-semibold text-slate-400">
                Total período: {incidentsByMonth.rows.reduce((s, r) => s + r.count, 0)}
              </span>
            </div>

            <div className="h-48 flex items-end gap-1.5 sm:gap-2.5 pt-10 border-b border-slate-200 pb-1">
              {incidentsByMonth.rows.map((row, idx) => {
                const heightPct =
                  row.count === 0 ? 5 : Math.max(14, Math.round((row.count / incidentsByMonth.maxCount) * 100));
                const isHovered = hoveredIncMonth === row.key;
                return (
                  <div
                    key={row.key}
                    onMouseEnter={() => setHoveredIncMonth(row.key)}
                    onMouseLeave={() => setHoveredIncMonth(null)}
                    onClick={() => setHoveredIncMonth((prev) => (prev === row.key ? null : row.key))}
                    className="relative flex-1 h-full flex flex-col items-center justify-end gap-1 group min-w-0 cursor-pointer"
                  >
                    {isHovered && (
                      <motion.div
                        initial={{ opacity: 0, y: 4, scale: 0.94 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        className="absolute -top-9 z-20 whitespace-nowrap px-2.5 py-1 rounded-full bg-[#0f3d3a] text-white text-[10px] font-extrabold shadow-lg pointer-events-none"
                      >
                        {row.label} · {row.count} inc.
                      </motion.div>
                    )}
                    <span
                      className={`text-[10px] font-extrabold ${
                        row.count > 0 ? 'text-slate-700' : 'text-transparent'
                      }`}
                    >
                      {row.count}
                    </span>
                    <div className="w-full h-full flex items-end rounded-t-lg bg-slate-100/70 overflow-hidden">
                      <motion.div
                        initial={{ height: 0 }}
                        animate={{ height: `${heightPct}%` }}
                        transition={{
                          type: 'spring',
                          stiffness: 260,
                          damping: 26,
                          delay: idx * 0.025,
                        }}
                        className={`w-full rounded-t-lg transition-colors ${
                          row.count > 0
                            ? isHovered
                              ? 'bg-[#b63623]'
                              : 'bg-[#cf432e]'
                            : 'bg-[#e4dac7]/70'
                        }`}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="flex gap-1.5 sm:gap-2.5">
              {incidentsByMonth.rows.map((row) => (
                <div
                  key={row.key}
                  className="flex-1 text-center text-[9px] sm:text-[10px] font-semibold text-slate-500 truncate"
                >
                  {row.label}
                </div>
              ))}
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
                placeholder="Buscar por patente, chofer, N° incidente o descripción..."
                className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-white border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
            </div>

            <div className="flex gap-1.5 overflow-x-auto pb-1">
              {(
                [
                  ['ALL', 'Todos'],
                  ['PENDIENTE', 'Pendientes'],
                  ['EN_TALLER', 'En Taller'],
                  ['CRITICO', 'Críticos'],
                  ['RESUELTO', 'Resueltos'],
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

          {/* Incidents Reported List */}
          {filteredIncidents.length === 0 ? (
            <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-8 text-center space-y-2">
              <Camera className="w-8 h-8 text-slate-300 mx-auto" />
              <p className="text-sm font-bold text-slate-700">No hay incidentes reportados todavía</p>
              <p className="text-xs text-slate-500">
                Tocá <strong>Reportar Incidente</strong> para registrar una falla, choque o novedad con foto.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {filteredIncidents.map((inc) => {
                const linkedOt = inc.work_order_id ? otMap.get(inc.work_order_id) : null;
                const thumbUrl = photoUrls[inc.id];
                const isImage =
                  inc.photo_name && !inc.photo_name.toLowerCase().endsWith('.pdf');

                return (
                  <div
                    key={inc.id}
                    className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs space-y-3"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-extrabold text-sm text-slate-400">
                            #{inc.incident_number}
                          </span>
                          <button
                            type="button"
                            disabled={!inc.vehicle_id}
                            onClick={() => inc.vehicle_id && onNavigateVehicle(inc.vehicle_id)}
                            className="font-extrabold text-sm text-sky-700 hover:underline disabled:text-slate-900 disabled:no-underline"
                          >
                            {inc.vehicle_plate}
                          </button>
                          {inc.semi_plate && (
                            <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-bold">
                              + Semi {inc.semi_plate}
                            </span>
                          )}
                          <span
                            className={`px-2 py-0.5 rounded-md border text-[10px] font-bold ${companyBadgeStyle(inc.company)}`}
                          >
                            {companyLabel(inc.company)}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-md border text-[10px] font-extrabold ${severityBadge(inc.severity)}`}
                          >
                            {inc.severity}
                          </span>
                        </div>

                        <p className="font-bold text-sm text-slate-900">{inc.title}</p>
                        {inc.description && (
                          <p className="text-xs text-slate-600 whitespace-pre-line">
                            {inc.description}
                          </p>
                        )}

                        <div className="flex flex-wrap gap-2 text-[11px] text-slate-500 pt-0.5">
                          <span>Reporte: {formatDateAr(inc.incident_date)}</span>
                          {inc.due_date && (
                            <span className="font-semibold text-amber-700">
                              · Límite: {formatDateAr(inc.due_date)}
                            </span>
                          )}
                          {inc.odometer_km && (
                            <span className="inline-flex items-center gap-0.5">
                              · <Gauge className="w-3 h-3" />{' '}
                              {inc.odometer_km.toLocaleString('es-AR')} km
                            </span>
                          )}
                          {inc.driver_name && <span>· Chofer: {inc.driver_name}</span>}
                          <span>· Reportó: {inc.reported_by}</span>
                        </div>

                        {linkedOt && (
                          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-[11px] font-bold mt-1">
                            <ClipboardList className="w-3.5 h-3.5 text-emerald-700" />
                            <span>
                              Vinculado a OT N° {linkedOt.ot_number} ({linkedOt.provider_name})
                              {linkedOt.final_amount
                                ? ` · $${Number(linkedOt.final_amount).toLocaleString('es-AR')}`
                                : ''}
                            </span>
                          </div>
                        )}
                      </div>

                      {/* Right side: Status + Photo thumbnail */}
                      <div className="flex flex-col items-end gap-2 shrink-0">
                        <span
                          className={`px-2.5 py-1 rounded-full text-[10px] font-extrabold border ${incidentStatusBadge(inc.status)}`}
                        >
                          {inc.status.replace('_', ' ')}
                        </span>

                        {inc.photo_path && (
                          <button
                            type="button"
                            onClick={async () => {
                              const url = thumbUrl || (await getSignedIncidentUrl(inc.photo_path!));
                              if (url) window.open(url, '_blank', 'noopener,noreferrer');
                            }}
                            className="w-20 h-16 rounded-xl border border-slate-200 overflow-hidden bg-slate-100 flex items-center justify-center hover:ring-2 hover:ring-sky-400 transition"
                            title="Ver imagen adjunta"
                          >
                            {thumbUrl && isImage ? (
                              <img
                                src={thumbUrl}
                                alt={inc.title}
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <ImageIcon className="w-5 h-5 text-slate-400" />
                            )}
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Action Bar */}
                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 flex-wrap">
                      <div>
                        {!linkedOt &&
                          (inc.status === 'PENDIENTE' || inc.status === 'EN_TALLER') && (
                            <button
                              type="button"
                              onClick={() => handleTriggerOtFromIncident(inc)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold"
                            >
                              <Wrench className="w-3.5 h-3.5 text-sky-400" />
                              Generar OT para resolver
                            </button>
                          )}
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEditIncident(inc)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          Editar / Estado
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteIncident(inc)}
                          className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50"
                          title="Eliminar incidente"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        /* === REPORTES Y GASTOS ($) === */
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div>
              <h2 className="text-lg font-extrabold text-slate-900">
                Reportes de Gastos y Rendimiento de Flota
              </h2>
              <p className="text-xs text-slate-500">
                Calculado automáticamente desde tus Órdenes de Trabajo, Facturas QR e Incidentes.
              </p>
            </div>
            <button
              type="button"
              onClick={handleExportWorkOrdersCsv}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold shrink-0"
            >
              <Download className="w-4 h-4" />
              Exportar Excel / CSV (OTs y Facturas)
            </button>
          </div>

          {/* 4 Financial KPIs */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
              <span className="text-[10px] font-bold text-slate-500 uppercase">
                Total Facturado
              </span>
              <p className="text-2xl font-extrabold text-slate-900 mt-1 truncate">
                ${analytics.totalSpent.toLocaleString('es-AR')}
              </p>
              <p className="text-[11px] text-slate-500 mt-0.5">{analytics.totalOts} OTs válidas</p>
            </div>

            <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold text-amber-700 uppercase">Gasoil</span>
                <Fuel className="w-4 h-4 text-amber-500" />
              </div>
              <p className="text-2xl font-extrabold text-amber-600 mt-1 truncate">
                ${analytics.fuelSpent.toLocaleString('es-AR')}
              </p>
              <p className="text-[11px] text-slate-500 mt-0.5">
                {analytics.totalLiters.toLocaleString('es-AR')} lts autorizados
              </p>
            </div>

            <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold text-sky-700 uppercase">
                  Taller y Repuestos
                </span>
                <Wrench className="w-4 h-4 text-sky-500" />
              </div>
              <p className="text-2xl font-extrabold text-sky-700 mt-1 truncate">
                ${analytics.maintSpent.toLocaleString('es-AR')}
              </p>
              <p className="text-[11px] text-slate-500 mt-0.5">Gomería, taller, compras</p>
            </div>

            <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold text-rose-600 uppercase">
                  Sin Factura Aún
                </span>
                <AlertTriangle className="w-4 h-4 text-rose-500" />
              </div>
              <p className="text-2xl font-extrabold text-rose-600 mt-1">
                {analytics.pendingInvoice}
              </p>
              <p className="text-[11px] text-slate-500 mt-0.5">OTs emitidas pendientes</p>
            </div>
          </div>

          {/* 12-Month Stacked Spend Chart */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-xs space-y-3">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <h3 className="text-xs font-extrabold text-slate-700 uppercase tracking-wide">
                Gastos Facturados — Últimos 12 Meses ($)
              </h3>
              <div className="flex items-center gap-3 text-[11px] font-bold">
                <span className="inline-flex items-center gap-1 text-amber-700">
                  <span className="w-2.5 h-2.5 rounded-xs bg-[#d98a2b]" />
                  Gasoil
                </span>
                <span className="inline-flex items-center gap-1 text-[#1d4439]">
                  <span className="w-2.5 h-2.5 rounded-xs bg-[#1d4439]" />
                  Taller / Compras
                </span>
              </div>
            </div>

            <div className="h-48 flex items-end gap-1.5 sm:gap-2.5 pt-10 border-b border-slate-200 pb-1">
              {analytics.monthlyRows.map((row, idx) => {
                const totalPct =
                  row.total === 0
                    ? 5
                    : Math.max(14, Math.round((row.total / analytics.maxMonthSpent) * 100));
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
                      <motion.div
                        initial={{ opacity: 0, y: 4, scale: 0.94 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        className="absolute -top-9 z-20 whitespace-nowrap px-2.5 py-1 rounded-full bg-[#0f3d3a] text-white text-[10px] font-extrabold shadow-lg pointer-events-none"
                      >
                        {row.label} · ${row.total.toLocaleString('es-AR')}
                      </motion.div>
                    )}
                    <span
                      className={`text-[9px] font-extrabold truncate max-w-full ${
                        row.total > 0 ? 'text-slate-700' : 'text-transparent'
                      }`}
                    >
                      {row.total > 0 ? formatMoneyShort(row.total) : '0'}
                    </span>
                    <div className="w-full h-full flex items-end rounded-t-lg bg-slate-100/70 overflow-hidden">
                      <motion.div
                        initial={{ height: 0 }}
                        animate={{ height: `${totalPct}%` }}
                        transition={{
                          type: 'spring',
                          stiffness: 260,
                          damping: 26,
                          delay: idx * 0.025,
                        }}
                        className="w-full rounded-t-lg overflow-hidden flex flex-col justify-end bg-slate-200/70"
                      >
                        {row.total > 0 && (
                          <>
                            {maintShare > 0 && (
                              <div className="w-full bg-[#1d4439]" style={{ height: `${maintShare}%` }} />
                            )}
                            {fuelShare > 0 && (
                              <div className="w-full bg-[#d98a2b]" style={{ height: `${fuelShare}%` }} />
                            )}
                          </>
                        )}
                      </motion.div>
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="flex gap-1.5 sm:gap-2.5">
              {analytics.monthlyRows.map((row) => (
                <div
                  key={row.key}
                  className="flex-1 text-center text-[9px] sm:text-[10px] font-semibold text-slate-500 truncate"
                >
                  {row.label}
                </div>
              ))}
            </div>
          </div>

          {/* Side-by-side Rankings: Top Plates & Top Providers */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Top Plates */}
            <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
              <h3 className="text-xs font-extrabold text-slate-700 uppercase flex items-center gap-1.5">
                <Truck className="w-4 h-4 text-sky-600" />
                Ranking de Patentes (Gasto, OTs e Incidentes)
              </h3>
              {analytics.topPlates.length === 0 ? (
                <p className="text-xs text-slate-500 py-4 text-center">
                  Cuando cargues OTs o Incidentes vas a ver acá qué unidades demandan más gasto.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {analytics.topPlates.map((row) => {
                    const maxVal = Math.max(1, analytics.topPlates[0].spent || analytics.topPlates[0].otCount);
                    const pct =
                      analytics.topPlates[0].spent > 0
                        ? Math.max(6, Math.round((row.spent / maxVal) * 100))
                        : Math.max(10, Math.round((row.otCount / maxVal) * 100));
                    return (
                      <div key={row.plate} className="space-y-1">
                        <div className="flex items-center justify-between text-xs gap-2">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="font-extrabold text-slate-900">{row.plate}</span>
                            <span
                              className={`px-1.5 py-0.5 rounded border text-[9px] font-bold ${companyBadgeStyle(row.company)}`}
                            >
                              {companyLabel(row.company)}
                            </span>
                            <span className="text-[11px] text-slate-500">
                              {row.otCount} OT · {row.incidentCount} inc.
                            </span>
                          </div>
                          <span className="font-extrabold text-slate-900 shrink-0">
                            ${row.spent.toLocaleString('es-AR')}
                          </span>
                        </div>
                        <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                          <div className="h-full rounded-full bg-sky-500" style={{ width: `${pct}%` }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Top Providers */}
            <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
              <h3 className="text-xs font-extrabold text-slate-700 uppercase flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                Gasto y OTs por Proveedor
              </h3>
              {analytics.topProviders.length === 0 ? (
                <p className="text-xs text-slate-500 py-4 text-center">
                  Sin datos de proveedores todavía.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {analytics.topProviders.map((row) => {
                    const maxVal = Math.max(1, analytics.topProviders[0].spent || analytics.topProviders[0].otCount);
                    const pct =
                      analytics.topProviders[0].spent > 0
                        ? Math.max(6, Math.round((row.spent / maxVal) * 100))
                        : Math.max(10, Math.round((row.otCount / maxVal) * 100));
                    return (
                      <div key={row.name} className="space-y-1">
                        <div className="flex items-center justify-between text-xs gap-2">
                          <div className="min-w-0 truncate">
                            <span className="font-bold text-slate-900">{row.name}</span>{' '}
                            <span className="text-[11px] text-slate-500">({row.otCount} OT)</span>
                          </div>
                          <span className="font-extrabold text-emerald-800 shrink-0">
                            ${row.spent.toLocaleString('es-AR')}
                          </span>
                        </div>
                        <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-emerald-500"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* === MODAL: REPORTAR / EDITAR INCIDENTE === */}
      {showModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white w-full sm:max-w-lg rounded-t-3xl sm:rounded-2xl max-h-[94vh] flex flex-col shadow-2xl overflow-hidden">
            <div className="bg-slate-950 text-white px-5 py-4 flex items-center justify-between shrink-0">
              <div>
                <h3 className="font-extrabold text-base">
                  {editingInc ? `Editar Incidente #${editingInc.incident_number}` : 'Reportar Nuevo Incidente'}
                </h3>
                <p className="text-xs text-slate-300">
                  Queda guardado con foto en la nube y listo para generar su Orden de Trabajo.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="p-1.5 rounded-xl hover:bg-slate-800 text-slate-300"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveIncident} className="flex-1 overflow-y-auto p-5 space-y-4">
              {formError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs">
                  {formError}
                </div>
              )}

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
                    className={`py-2 rounded-xl text-xs font-extrabold border transition ${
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

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">
                    Unidad / Patente *
                  </label>
                  <select
                    value={vehicleId}
                    onChange={(e) => handlePickVehicle(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-xs font-semibold bg-white"
                  >
                    <option value="">— Elegir unidad —</option>
                    {activeVehicles.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.plate} · {v.asset_type} ({companyLabel(v.company)})
                      </option>
                    ))}
                  </select>
                  {!vehicleId && (
                    <input
                      type="text"
                      value={customPlate}
                      onChange={(e) => setCustomPlate(e.target.value.toUpperCase())}
                      placeholder="O escribir patente manual..."
                      className="w-full mt-1.5 px-3 py-2 rounded-xl border border-slate-300 text-xs uppercase"
                    />
                  )}
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">
                    Semirremolque (opcional)
                  </label>
                  <select
                    value={semiId}
                    onChange={(e) => setSemiId(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-xs font-semibold bg-white"
                  >
                    <option value="">— Sin semi —</option>
                    {activeSemis.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.plate} ({companyLabel(v.company)})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">
                  Título del Incidente *
                </label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Ej. Choque tapabarros copiloto / Rotura cubierta trasera"
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm font-semibold"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">
                    Tipo de Novedad
                  </label>
                  <select
                    value={incidentType}
                    onChange={(e) => setIncidentType(e.target.value as IncidentType)}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-xs font-semibold bg-white"
                  >
                    {INCIDENT_TYPES.map((t) => (
                      <option key={t.value} value={t.value}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">
                    Gravedad
                  </label>
                  <select
                    value={severity}
                    onChange={(e) => setSeverity(e.target.value as IncidentSeverity)}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-xs font-bold bg-white"
                  >
                    <option value="CRITICO">CRÍTICO (Camión parado)</option>
                    <option value="MEDIO">MEDIO (Programar taller)</option>
                    <option value="LEVE">LEVE (Estético / Seguimiento)</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">
                    Fecha Reporte *
                  </label>
                  <input
                    type="date"
                    required
                    value={incidentDate}
                    onChange={(e) => setIncidentDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">
                    Fecha Límite / Vencimiento
                  </label>
                  <input
                    type="date"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">
                    Chofer
                  </label>
                  <select
                    value={driverId}
                    onChange={(e) => setDriverId(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white"
                  >
                    <option value="">— Sin chofer —</option>
                    {activeDrivers.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.full_name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">
                    Odómetro (km)
                  </label>
                  <input
                    type="number"
                    value={odometerKm}
                    onChange={(e) => setOdometerKm(e.target.value)}
                    placeholder="Ej. 342500"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">
                  Detalle / Observaciones
                </label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Descripción del daño o falla reportada..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1.5">
                  Foto del Incidente / Acta (desde celular o PC)
                </label>
                <label className="flex flex-col items-center justify-center gap-1 p-3.5 border-2 border-dashed border-slate-300 rounded-xl cursor-pointer hover:border-sky-400">
                  <Upload className="w-4 h-4 text-slate-400" />
                  <span className="text-xs font-semibold text-slate-700 text-center">
                    {photoFile
                      ? `Foto lista: ${photoFile.name}`
                      : editingInc?.photo_name
                        ? `Reemplazar (${editingInc.photo_name})`
                        : 'Tocá para subir foto del daño o PDF'}
                  </span>
                  <input
                    type="file"
                    accept="image/*,application/pdf"
                    onChange={(e: ChangeEvent<HTMLInputElement>) => {
                      const picked = e.target.files?.[0] ?? null;
                      if (!picked) {
                        setPhotoFile(null);
                        return;
                      }
                      const validationError = validateUploadFile(picked, 10);
                      if (validationError) {
                        setFormError(validationError);
                        e.target.value = '';
                        return;
                      }
                      setFormError(null);
                      setPhotoFile(picked);
                    }}
                    className="hidden"
                  />
                </label>
              </div>

              {editingInc && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">
                      Estado
                    </label>
                    <select
                      value={status}
                      onChange={(e) => setStatus(e.target.value as IncidentStatus)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold bg-white"
                    >
                      <option value="PENDIENTE">Pendiente</option>
                      <option value="EN_TALLER">En Taller</option>
                      <option value="RESUELTO">Resuelto</option>
                      <option value="DESCARTADO">Descartado</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">
                      Costo Estimado ($)
                    </label>
                    <input
                      type="number"
                      value={estimatedCost}
                      onChange={(e) => setEstimatedCost(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                    />
                  </div>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="px-4 py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-600"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-extrabold flex items-center gap-1.5 disabled:opacity-60"
                >
                  {saving ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Guardando...
                    </>
                  ) : (
                    'Guardar Incidente'
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
