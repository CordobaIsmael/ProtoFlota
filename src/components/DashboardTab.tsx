import { useState, type FormEvent } from 'react';
import { motion } from 'framer-motion';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Copy,
  FileStack,
  Link2,
  Plus,
  Truck,
  Unlink,
  UserPlus,
  X,
  Check,
  MessageCircle,
} from 'lucide-react';
import type { PdfBundleInitialSelection } from './PdfBundleModal';
import {
  buildDriverWhatsAppMessage,
  cleanWhatsAppPhone,
  evaluateActiveSet,
  evaluateDriver,
  evaluateVehicle,
  getWhatsAppUrl,
  statusBadgeStyle,
  statusLabel,
} from '../lib/compliance';
import { supabase } from '../lib/supabase';
import type {
  ActiveSet,
  ComplianceDocument,
  DocumentRequirement,
  Driver,
  Vehicle,
} from '../types/fleet';

interface DashboardTabProps {
  vehicles: Vehicle[];
  drivers: Driver[];
  activeSets: ActiveSet[];
  requirements: DocumentRequirement[];
  documents: ComplianceDocument[];
  onNavigateVehicle: (vehicleId: string) => void;
  onNavigateDriver: (driverId: string) => void;
  onJumpTab: (tab: 'fleet' | 'drivers', filter?: string) => void;
  onOpenPdfBundle: (sel: PdfBundleInitialSelection) => void;
  onReload: () => Promise<void>;
}

export function DashboardTab({
  vehicles,
  drivers,
  activeSets,
  requirements,
  documents,
  onNavigateVehicle,
  onNavigateDriver,
  onJumpTab,
  onOpenPdfBundle,
  onReload,
}: DashboardTabProps) {
  const [showNewSet, setShowNewSet] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // New Active Set modal state
  const [setName, setSetName] = useState('');
  const [tractorId, setTractorId] = useState('');
  const [semiId, setSemiId] = useState('');
  const [driverId, setDriverId] = useState('');
  const [scope, setScope] = useState<'LARGA_DISTANCIA' | 'LOCAL'>('LARGA_DISTANCIA');
  const [savingSet, setSavingSet] = useState(false);

  const activeVehicles = vehicles.filter((v) => v.status !== 'BAJA');
  const activeDrivers = drivers.filter((d) => d.onboarding_status !== 'BAJA');
  const currentSets = activeSets.filter((s) => !s.ended_at);

  // Evaluate everything
  const vehicleEvals = activeVehicles.map((v) => ({
    vehicle: v,
    eval: evaluateVehicle(v, requirements, documents),
  }));
  const driverEvals = activeDrivers.map((d) => ({
    driver: d,
    eval: evaluateDriver(d, requirements, documents),
  }));
  const setEvals = currentSets.map((s) =>
    evaluateActiveSet(s, vehicles, drivers, requirements, documents)
  );

  // Urgent alerts list
  interface UrgentAlert {
    id: string;
    entityKind: 'VEHICLE' | 'DRIVER';
    entityId: string;
    entityTitle: string;
    subtitle: string;
    reqName: string;
    status: 'VENCIDO' | 'SIN_CLAUSULA' | 'FALTANTE' | 'POR_VENCER';
    daysLeft: number | null;
    reason: string;
    driverObj?: Driver;
  }

  const urgentAlerts: UrgentAlert[] = [];

  for (const { vehicle, eval: ev } of vehicleEvals) {
    for (const item of ev.items) {
      if (item.status !== 'VIGENTE') {
        urgentAlerts.push({
          id: `v-${vehicle.id}-${item.requirement.id}`,
          entityKind: 'VEHICLE',
          entityId: vehicle.id,
          entityTitle: `${vehicle.plate}${vehicle.internal_code ? ` (${vehicle.internal_code})` : ''}`,
          subtitle: vehicle.asset_type,
          reqName: item.requirement.name,
          status: item.status,
          daysLeft: item.daysLeft,
          reason: item.reason,
        });
      }
    }
  }

  for (const { driver, eval: ev } of driverEvals) {
    for (const item of ev.items) {
      if (item.status !== 'VIGENTE') {
        urgentAlerts.push({
          id: `d-${driver.id}-${item.requirement.id}`,
          entityKind: 'DRIVER',
          entityId: driver.id,
          entityTitle: driver.full_name,
          subtitle: driver.onboarding_status === 'EN_ALTA' ? 'CHOFER EN ALTA' : `CHOFER ${driver.employment_type}`,
          reqName: item.requirement.name,
          status: item.status,
          daysLeft: item.daysLeft,
          reason: item.reason,
          driverObj: driver,
        });
      }
    }
  }

  const severityRank: Record<UrgentAlert['status'], number> = {
    VENCIDO: 0,
    SIN_CLAUSULA: 1,
    FALTANTE: 2,
    POR_VENCER: 3,
  };

  urgentAlerts.sort((a, b) => {
    const rankDiff = severityRank[a.status] - severityRank[b.status];
    if (rankDiff !== 0) return rankDiff;
    return (a.daysLeft ?? 999) - (b.daysLeft ?? 999);
  });

  const blockingCount = urgentAlerts.filter((a) => a.status !== 'POR_VENCER').length;
  const warningCount = urgentAlerts.filter((a) => a.status === 'POR_VENCER').length;
  const onboardingCount = activeDrivers.filter((d) => d.onboarding_status === 'EN_ALTA').length;
  const aptoVehiclesCount = vehicleEvals.filter((v) => v.eval.aptitude === 'APTO').length;

  async function handleCreateSet(e: FormEvent) {
    e.preventDefault();
    if (!tractorId) return;
    setSavingSet(true);
    try {
      const tractor = vehicles.find((v) => v.id === tractorId);
      const semi = vehicles.find((v) => v.id === semiId);
      const autoName =
        setName.trim() ||
        `${tractor?.internal_code || tractor?.plate || 'Unidad'}${semi ? ` + ${semi.internal_code || semi.plate}` : ''}`;

      const { error } = await supabase.from('active_sets').insert({
        name: autoName,
        tractor_id: tractorId,
        semi_id: semiId || null,
        driver_id: driverId || null,
        operation_scope: scope,
      });
      if (error) throw error;
      setShowNewSet(false);
      setSetName('');
      setTractorId('');
      setSemiId('');
      setDriverId('');
      await onReload();
    } finally {
      setSavingSet(false);
    }
  }

  async function handleEndSet(setId: string) {
    if (!confirm('¿Desenganchar este conjunto? Quedará guardado en el historial.')) return;
    await supabase
      .from('active_sets')
      .update({ ended_at: new Date().toISOString() })
      .eq('id', setId);
    await onReload();
  }

  function handleCopySetSummary(evalSet: ReturnType<typeof evaluateActiveSet>) {
    const lines = [
      `*CONJUNTO: ${evalSet.set.name}*`,
      `Estado general: ${evalSet.overall === 'APTO' ? '✅ APTO PARA RUTA' : evalSet.overall === 'POR_VENCER' ? '⚠️ APTO CON AVISOS' : '❌ NO APTO'}`,
      `Tractor/Unidad: ${evalSet.tractor ? `${evalSet.tractor.plate} (${evalSet.tractor.brand || ''} ${evalSet.tractor.model || ''})` : 'Sin asignar'}`,
      evalSet.semi ? `Semirremolque: ${evalSet.semi.plate}${evalSet.semi.has_senasa ? ' [SENASA]' : ''}` : null,
      `Chofer: ${evalSet.driver ? `${evalSet.driver.full_name} (DNI ${evalSet.driver.dni})` : 'Sin asignar'}`,
    ].filter(Boolean) as string[];

    if (evalSet.blockers.length > 0) {
      lines.push('', 'Bloqueos:');
      evalSet.blockers.forEach((b) => lines.push(`• ${b}`));
    }
    if (evalSet.warnings.length > 0) {
      lines.push('', 'Próximos vencimientos:');
      evalSet.warnings.forEach((w) => lines.push(`• ${w}`));
    }

    navigator.clipboard.writeText(lines.join('\n'));
    setCopiedId(evalSet.set.id);
    setTimeout(() => setCopiedId(null), 2000);
  }

  const tractorsAndChasis = activeVehicles.filter((v) => v.asset_type !== 'SEMI');
  const semis = activeVehicles.filter((v) => v.asset_type === 'SEMI');

  return (
    <div className="space-y-6">
      {/* KPI Cards (staggered spring entrance + tactile lift) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <motion.button
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2, delay: 0.02 }}
          whileHover={{ y: -2 }}
          whileTap={{ scale: 0.98 }}
          type="button"
          onClick={() => onJumpTab('fleet', 'NO_APTO')}
          className="text-left bg-white p-4 rounded-3xl border border-slate-200/80 shadow-xs hover:border-rose-300 transition"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 uppercase">Vencidos / Faltan</span>
            <AlertTriangle className="w-4 h-4 text-rose-500" />
          </div>
          <p className="text-3xl font-extrabold text-rose-600 mt-1">{blockingCount}</p>
          <p className="text-[11px] text-slate-500 mt-0.5">Ítems bloqueantes hoy</p>
        </motion.button>

        <motion.button
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2, delay: 0.06 }}
          whileHover={{ y: -2 }}
          whileTap={{ scale: 0.98 }}
          type="button"
          onClick={() => onJumpTab('fleet', 'POR_VENCER')}
          className="text-left bg-white p-4 rounded-3xl border border-slate-200/80 shadow-xs hover:border-amber-300 transition"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 uppercase">Por Vencer</span>
            <Clock className="w-4 h-4 text-amber-500" />
          </div>
          <p className="text-3xl font-extrabold text-amber-600 mt-1">{warningCount}</p>
          <p className="text-[11px] text-slate-500 mt-0.5">Alertas anticipadas</p>
        </motion.button>

        <motion.button
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2, delay: 0.1 }}
          whileHover={{ y: -2 }}
          whileTap={{ scale: 0.98 }}
          type="button"
          onClick={() => onJumpTab('drivers', 'EN_ALTA')}
          className="text-left bg-white p-4 rounded-3xl border border-slate-200/80 shadow-xs hover:border-sky-300 transition"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 uppercase">Choferes En Alta</span>
            <UserPlus className="w-4 h-4 text-sky-500" />
          </div>
          <p className="text-3xl font-extrabold text-sky-600 mt-1">{onboardingCount}</p>
          <p className="text-[11px] text-slate-500 mt-0.5">Pendientes de habilitar</p>
        </motion.button>

        <motion.button
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2, delay: 0.14 }}
          whileHover={{ y: -2 }}
          whileTap={{ scale: 0.98 }}
          type="button"
          onClick={() => onJumpTab('fleet', 'APTO')}
          className="text-left bg-white p-4 rounded-3xl border border-slate-200/80 shadow-xs hover:border-emerald-300 transition"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 uppercase">Unidades Aptas</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-500" />
          </div>
          <p className="text-3xl font-extrabold text-emerald-600 mt-1">
            {aptoVehiclesCount}
            <span className="text-base font-semibold text-slate-400">/{activeVehicles.length}</span>
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">100% papeles al día</p>
        </motion.button>
      </div>

      {/* Active Sets (Conjuntos: Tractor + Semi + Chofer) */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Link2 className="w-4 h-4 text-sky-600" />
              Conjuntos Activos (¿Puede salir a ruta?)
            </h2>
            <p className="text-xs text-slate-500">
              Cruza automáticamente el semáforo de Tractor + Semirremolque + Chofer.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowNewSet(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 shrink-0"
          >
            <Plus className="w-4 h-4" />
            Armar Conjunto
          </button>
        </div>

        {setEvals.length === 0 ? (
          <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">
            Todavía no armaste ningún conjunto activo. Tocá <strong>Armar Conjunto</strong> para vincular un Tractor + Semirremolque + Chofer.
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            {setEvals.map((ev) => (
              <div
                key={ev.set.id}
                className="bg-white rounded-2xl border border-slate-200 shadow-xs p-4 flex flex-col justify-between gap-3"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="font-bold text-slate-900 text-sm">{ev.set.name}</h3>
                      <span className="text-[11px] font-medium text-slate-500">
                        {ev.set.operation_scope === 'LARGA_DISTANCIA' ? 'Larga Distancia' : 'Distribución Local'}
                      </span>
                    </div>
                    <span
                      className={`px-2.5 py-1 rounded-full text-[11px] font-bold border ${statusBadgeStyle(ev.overall)}`}
                    >
                      {ev.overall === 'APTO'
                        ? 'APTO RUTA'
                        : ev.overall === 'POR_VENCER'
                          ? 'CON AVISOS'
                          : 'NO APTO'}
                    </span>
                  </div>

                  {/* 3 chips */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 mt-3">
                    <button
                      type="button"
                      onClick={() => ev.tractor && onNavigateVehicle(ev.tractor.id)}
                      className="text-left p-2.5 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200/80 transition"
                    >
                      <p className="text-[10px] font-bold text-slate-400 uppercase">Tractor / Unidad</p>
                      <p className="text-xs font-bold text-slate-900 truncate mt-0.5">
                        {ev.tractor ? `${ev.tractor.plate}` : 'Sin asignar'}
                      </p>
                      {ev.tractorEval && (
                        <span
                          className={`inline-block mt-1 px-1.5 py-0.5 rounded text-[10px] font-bold border ${statusBadgeStyle(ev.tractorEval.aptitude)}`}
                        >
                          {statusLabel(ev.tractorEval.aptitude)}
                        </span>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => ev.semi && onNavigateVehicle(ev.semi.id)}
                      disabled={!ev.semi}
                      className="text-left p-2.5 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200/80 transition disabled:opacity-60"
                    >
                      <p className="text-[10px] font-bold text-slate-400 uppercase">Semirremolque</p>
                      <p className="text-xs font-bold text-slate-900 truncate mt-0.5">
                        {ev.semi ? `${ev.semi.plate}` : 'No aplica'}
                      </p>
                      {ev.semiEval && (
                        <span
                          className={`inline-block mt-1 px-1.5 py-0.5 rounded text-[10px] font-bold border ${statusBadgeStyle(ev.semiEval.aptitude)}`}
                        >
                          {statusLabel(ev.semiEval.aptitude)}
                        </span>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => ev.driver && onNavigateDriver(ev.driver.id)}
                      disabled={!ev.driver}
                      className="text-left p-2.5 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200/80 transition disabled:opacity-60"
                    >
                      <p className="text-[10px] font-bold text-slate-400 uppercase">Chofer</p>
                      <p className="text-xs font-bold text-slate-900 truncate mt-0.5">
                        {ev.driver ? ev.driver.full_name : 'Sin asignar'}
                      </p>
                      {ev.driverEval && (
                        <span
                          className={`inline-block mt-1 px-1.5 py-0.5 rounded text-[10px] font-bold border ${statusBadgeStyle(ev.driverEval.aptitude)}`}
                        >
                          {statusLabel(ev.driverEval.aptitude)}
                        </span>
                      )}
                    </button>
                  </div>

                  {ev.blockers.length > 0 && (
                    <div className="mt-3 p-2.5 rounded-xl bg-rose-50 border border-rose-200 space-y-1">
                      {ev.blockers.slice(0, 3).map((b, i) => (
                        <p key={i} className="text-xs text-rose-800 leading-snug">
                          • {b}
                        </p>
                      ))}
                      {ev.blockers.length > 3 && (
                        <p className="text-[11px] font-semibold text-rose-700">
                          + {ev.blockers.length - 3} bloqueo(s) más...
                        </p>
                      )}
                    </div>
                  )}

                  {ev.blockers.length === 0 && ev.warnings.length > 0 && (
                    <div className="mt-3 p-2.5 rounded-xl bg-amber-50 border border-amber-200 space-y-1">
                      {ev.warnings.slice(0, 2).map((w, i) => (
                        <p key={i} className="text-xs text-amber-900 leading-snug">
                          • {w}
                        </p>
                      ))}
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between gap-1 pt-2 border-t border-slate-100 flex-wrap">
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() =>
                        onOpenPdfBundle({
                          driverId: ev.driver?.id ?? null,
                          tractorId: ev.tractor?.id ?? null,
                          semiId: ev.semi?.id ?? null,
                        })
                      }
                      className="inline-flex items-center gap-1.5 text-xs font-bold text-sky-700 bg-sky-50 hover:bg-sky-100 border border-sky-200 px-2.5 py-1.5 rounded-lg"
                    >
                      <FileStack className="w-3.5 h-3.5" />
                      Carpeta PDF
                    </button>
                    <button
                      type="button"
                      onClick={() => handleCopySetSummary(ev)}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 hover:text-sky-700 px-2.5 py-1.5 rounded-lg hover:bg-slate-100"
                    >
                      {copiedId === ev.set.id ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                          Copiado
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          Copiar texto
                        </>
                      )}
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleEndSet(ev.set.id)}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-rose-600 px-2.5 py-1.5 rounded-lg hover:bg-rose-50"
                  >
                    <Unlink className="w-3.5 h-3.5" />
                    Desenganchar
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Radar de Vencimientos y Faltantes */}
      <section className="space-y-3">
        <div>
          <h2 className="text-base font-bold text-slate-900">
            Radar de Vencimientos y Faltantes ({urgentAlerts.length})
          </h2>
          <p className="text-xs text-slate-500">
            Ordenado por prioridad: primero vencidos y faltas de cláusula Interprovincial.
          </p>
        </div>

        {urgentAlerts.length === 0 ? (
          <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-6 text-center">
            <CheckCircle2 className="w-8 h-8 text-emerald-600 mx-auto mb-2" />
            <p className="font-bold text-emerald-900">Toda la flota y los choferes están al día</p>
          </div>
        ) : (
          <div className="bg-white rounded-2xl border border-slate-200 divide-y divide-slate-100 overflow-hidden">
            {urgentAlerts.slice(0, 15).map((alert) => {
              const hasDriverPhone = Boolean(
                alert.driverObj && cleanWhatsAppPhone(alert.driverObj.phone_whatsapp).length >= 10
              );
              const waHref =
                alert.driverObj && hasDriverPhone
                  ? getWhatsAppUrl(
                      alert.driverObj.phone_whatsapp,
                      buildDriverWhatsAppMessage(
                        alert.driverObj,
                        evaluateDriver(alert.driverObj, requirements, documents)
                      ).text
                    )
                  : null;

              return (
                <div
                  key={alert.id}
                  className="p-3.5 flex items-center justify-between gap-3 hover:bg-slate-50 transition"
                >
                  <button
                    type="button"
                    onClick={() =>
                      alert.entityKind === 'VEHICLE'
                        ? onNavigateVehicle(alert.entityId)
                        : onNavigateDriver(alert.entityId)
                    }
                    className="flex-1 text-left min-w-0"
                  >
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-bold text-sm text-slate-900">{alert.entityTitle}</span>
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
                        {alert.subtitle}
                      </span>
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${statusBadgeStyle(alert.status)}`}
                      >
                        {statusLabel(alert.status)}
                      </span>
                    </div>
                    <p className="text-xs font-semibold text-slate-700 mt-1">{alert.reqName}</p>
                    <p className="text-xs text-slate-500">{alert.reason}</p>
                  </button>

                  {waHref ? (
                    <a
                      href={waHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      title="Avisar faltantes directo por WhatsApp"
                      className="p-2.5 rounded-xl bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200 shrink-0"
                    >
                      <MessageCircle className="w-4 h-4" />
                    </a>
                  ) : alert.entityKind === 'DRIVER' ? (
                    <button
                      type="button"
                      onClick={() => onNavigateDriver(alert.entityId)}
                      title="Cargar WhatsApp y avisar faltantes"
                      className="p-2.5 rounded-xl bg-amber-50 text-amber-700 hover:bg-amber-100 border border-amber-200 shrink-0"
                    >
                      <MessageCircle className="w-4 h-4" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onNavigateVehicle(alert.entityId)}
                      className="p-2.5 rounded-xl bg-slate-100 text-slate-700 hover:bg-slate-200 shrink-0"
                    >
                      <Truck className="w-4 h-4" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Modal Nuevo Conjunto */}
      {showNewSet && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <h3 className="font-bold text-slate-900">Armar Nuevo Conjunto</h3>
              <button
                type="button"
                onClick={() => setShowNewSet(false)}
                className="p-1.5 rounded-lg hover:bg-slate-100"
              >
                <X className="w-5 h-5 text-slate-500" />
              </button>
            </div>
            <form onSubmit={handleCreateSet} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-600 uppercase mb-1">
                  Nombre del Equipo (opcional)
                </label>
                <input
                  type="text"
                  value={setName}
                  onChange={(e) => setSetName(e.target.value)}
                  placeholder="Ej. Equipo 03 — Express Córdoba"
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 uppercase mb-1">
                  Operación
                </label>
                <select
                  value={scope}
                  onChange={(e) => setScope(e.target.value as 'LARGA_DISTANCIA' | 'LOCAL')}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm bg-white"
                >
                  <option value="LARGA_DISTANCIA">Larga Distancia</option>
                  <option value="LOCAL">Distribución Local</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 uppercase mb-1">
                  Tractor o Chasis *
                </label>
                <select
                  required
                  value={tractorId}
                  onChange={(e) => setTractorId(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm bg-white"
                >
                  <option value="">Seleccionar unidad motriz...</option>
                  {tractorsAndChasis.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.plate} {v.internal_code ? `(${v.internal_code})` : ''} — {v.asset_type}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 uppercase mb-1">
                  Semirremolque (opcional)
                </label>
                <select
                  value={semiId}
                  onChange={(e) => setSemiId(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm bg-white"
                >
                  <option value="">Sin semirremolque</option>
                  {semis.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.plate} {v.internal_code ? `(${v.internal_code})` : ''} {v.has_senasa ? '[SENASA]' : ''}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 uppercase mb-1">
                  Chofer Asignado (opcional)
                </label>
                <select
                  value={driverId}
                  onChange={(e) => setDriverId(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm bg-white"
                >
                  <option value="">Sin chofer asignado</option>
                  {activeDrivers.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.full_name} ({d.employment_type}) — {d.onboarding_status}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowNewSet(false)}
                  className="px-4 py-2.5 rounded-xl border border-slate-200 text-sm font-semibold text-slate-600"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingSet}
                  className="px-5 py-2.5 rounded-xl bg-slate-900 text-white text-sm font-semibold disabled:opacity-60"
                >
                  {savingSet ? 'Guardando...' : 'Crear Conjunto'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
