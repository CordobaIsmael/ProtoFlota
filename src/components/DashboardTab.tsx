import { useState, type FormEvent } from 'react';
import {
  CalendarDays,
  Check,
  Copy,
  FileStack,
  MessageCircle,
  Plus,
  Sparkles,
  Truck,
  Unlink,
} from 'lucide-react';
import type { PdfBundleInitialSelection } from './PdfBundleModal';
import {
  buildDriverWhatsAppMessage,
  cleanWhatsAppPhone,
  copyToClipboard,
  evaluateActiveSet,
  evaluateDriver,
  evaluateVehicle,
  formatDateAr,
  friendlyDbError,
  getWhatsAppUrl,
  statusLabel,
  todayLocalIso,
} from '../lib/compliance';
import { getActiveDriverLeave, getLeaveTypeMeta } from '../lib/driverHr';
import { supabase } from '../lib/supabase';
import type {
  ActiveSet,
  ComplianceDocument,
  DocumentRequirement,
  Driver,
  DriverLeave,
  Vehicle,
} from '../types/fleet';
import {
  AlertBanner,
  Button,
  ConfirmDialog,
  EmptyState,
  Field,
  IconButton,
  MetricCell,
  MetricStrip,
  Modal,
  ModalFooter,
  PageHeader,
  SectionHeader,
  SegmentedFilter,
  SelectInput,
  StatusBadge,
  TextInput,
  complianceStatusToTone,
} from './ui';

interface DashboardTabProps {
  vehicles: Vehicle[];
  drivers: Driver[];
  allVehicles: Vehicle[];
  allDrivers: Driver[];
  driverLeaves: DriverLeave[];
  activeSets: ActiveSet[];
  requirements: DocumentRequirement[];
  documents: ComplianceDocument[];
  userId: string;
  onNavigateVehicle: (vehicleId: string) => void;
  onNavigateDriver: (driverId: string) => void;
  onJumpTab: (tab: 'fleet' | 'drivers', filter?: string) => void;
  onOpenPdfBundle: (sel: PdfBundleInitialSelection) => void;
  onOpenSmartUpload: () => void;
  onReload: () => Promise<void>;
}

export function DashboardTab({
  vehicles,
  drivers,
  allVehicles,
  allDrivers,
  driverLeaves,
  activeSets,
  requirements,
  documents,
  userId,
  onNavigateVehicle,
  onNavigateDriver,
  onJumpTab,
  onOpenPdfBundle,
  onOpenSmartUpload,
  onReload,
}: DashboardTabProps) {
  const [showNewSet, setShowNewSet] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [radarFilter, setRadarFilter] = useState<'ALL' | 'BLOCKING' | 'WARNING'>('ALL');
  const [pendingEndSet, setPendingEndSet] = useState<{ id: string; name: string } | null>(null);
  const [endingSet, setEndingSet] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  // New Active Set modal state
  const [setName, setSetName] = useState('');
  const [tractorId, setTractorId] = useState('');
  const [semiId, setSemiId] = useState('');
  const [driverId, setDriverId] = useState('');
  const [scope, setScope] = useState<'LARGA_DISTANCIA' | 'LOCAL'>('LARGA_DISTANCIA');
  const [savingSet, setSavingSet] = useState(false);
  const [setFormError, setSetFormError] = useState<string | null>(null);

  const activeVehicles = vehicles.filter((v) => v.status !== 'BAJA');
  const activeDrivers = drivers.filter((d) => d.onboarding_status !== 'BAJA');
  const currentSets = activeSets.filter((s) => !s.ended_at);
  const todayIso = todayLocalIso();

  const absentTodayList = activeDrivers
    .map((d) => ({ driver: d, leave: getActiveDriverLeave(d.id, driverLeaves, todayIso) }))
    .filter((x): x is { driver: Driver; leave: DriverLeave } => Boolean(x.leave));

  // Evaluate everything (Active Sets use allVehicles/allDrivers so cross-company sets remain accurate under company filters)
  const vehicleEvals = activeVehicles.map((v) => ({
    vehicle: v,
    eval: evaluateVehicle(v, requirements, documents),
  }));
  const driverEvals = activeDrivers.map((d) => ({
    driver: d,
    eval: evaluateDriver(d, requirements, documents),
  }));
  const aptitudeRank = { NO_APTO: 0, POR_VENCER: 1, APTO: 2 } as const;
  const setEvals = currentSets
    .map((s) => evaluateActiveSet(s, allVehicles, allDrivers, requirements, documents))
    .sort((a, b) => aptitudeRank[a.overall] - aptitudeRank[b.overall]);

  const vehicleEvalMap = new Map(vehicleEvals.map((v) => [v.vehicle.id, v.eval]));
  const driverEvalMap = new Map(driverEvals.map((d) => [d.driver.id, d.eval]));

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
      if (!item.requirement.is_mandatory) continue;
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
      if (!item.requirement.is_mandatory) continue;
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
  const vehicleBlockingCount = vehicleEvals.filter((v) => v.eval.aptitude === 'NO_APTO').length;
  const vehicleWarningCount = vehicleEvals.filter((v) => v.eval.aptitude === 'POR_VENCER').length;
  const onboardingCount = activeDrivers.filter((d) => d.onboarding_status === 'EN_ALTA').length;
  const aptoVehiclesCount = vehicleEvals.filter((v) => v.eval.aptitude === 'APTO').length;
  const fleetReadinessPct =
    activeVehicles.length > 0
      ? Math.round((aptoVehiclesCount / activeVehicles.length) * 100)
      : 0;
  const readySetsCount = setEvals.filter((s) => s.overall !== 'NO_APTO').length;
  const blockedSetsCount = setEvals.filter((s) => s.overall === 'NO_APTO').length;
  const visibleRadarAlerts = urgentAlerts.filter((a) => {
    if (radarFilter === 'BLOCKING') return a.status !== 'POR_VENCER';
    if (radarFilter === 'WARNING') return a.status === 'POR_VENCER';
    return true;
  });

  async function handleCreateSet(e: FormEvent) {
    e.preventDefault();
    setSetFormError(null);
    if (!tractorId) return;

    const dupTractor = currentSets.find((s) => s.tractor_id === tractorId);
    if (dupTractor) {
      setSetFormError(`Esa unidad motriz ya está asignada al conjunto activo "${dupTractor.name}". Desenganchalo primero.`);
      return;
    }
    if (semiId) {
      const dupSemi = currentSets.find((s) => s.semi_id === semiId);
      if (dupSemi) {
        setSetFormError(`Ese semirremolque ya está asignado al conjunto activo "${dupSemi.name}". Desenganchalo primero.`);
        return;
      }
    }
    if (driverId) {
      const dupDriver = currentSets.find((s) => s.driver_id === driverId);
      if (dupDriver) {
        setSetFormError(`Ese chofer ya está asignado al conjunto activo "${dupDriver.name}". Desenganchalo primero.`);
        return;
      }
    }

    setSavingSet(true);
    try {
      const tractor = allVehicles.find((v) => v.id === tractorId);
      const semi = allVehicles.find((v) => v.id === semiId);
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
    } catch (err) {
      setSetFormError(friendlyDbError(err, 'No se pudo crear el conjunto.'));
    } finally {
      setSavingSet(false);
    }
  }

  async function confirmEndSet() {
    if (!pendingEndSet) return;
    setEndingSet(true);
    setActionError(null);
    try {
      const { error } = await supabase
        .from('active_sets')
        .update({ ended_at: new Date().toISOString() })
        .eq('id', pendingEndSet.id);
      if (error) throw error;
      setPendingEndSet(null);
      await onReload();
    } catch (err) {
      setActionError(friendlyDbError(err, 'No se pudo desenganchar el conjunto.'));
      setPendingEndSet(null);
    } finally {
      setEndingSet(false);
    }
  }

  async function handleRadarWhatsApp(driver: Driver) {
    const ev = driverEvalMap.get(driver.id) ?? evaluateDriver(driver, requirements, documents);
    const wa = buildDriverWhatsAppMessage(driver, ev);
    const url = getWhatsAppUrl(driver.phone_whatsapp, wa.text);
    window.open(url, '_blank', 'noopener,noreferrer');
    const { error } = await supabase.from('whatsapp_logs').insert({
      driver_id: driver.id,
      message_text: wa.text,
      missing_count: wa.pendingCount,
      sent_by: userId,
    });
    if (error) {
      setActionError(`Se abrió WhatsApp pero no se pudo registrar el aviso en el historial: ${error.message}`);
    } else {
      await onReload();
    }
  }

  async function handleCopySetSummary(evalSet: ReturnType<typeof evaluateActiveSet>) {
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

    const ok = await copyToClipboard(lines.join('\n'));
    if (ok) {
      setCopiedId(evalSet.set.id);
      setTimeout(() => setCopiedId(null), 2000);
    } else {
      setActionError('No se pudo copiar al portapapeles en este navegador.');
    }
  }

  const tractorsAndChasis = activeVehicles.filter((v) => v.asset_type !== 'SEMI');
  const semis = activeVehicles.filter((v) => v.asset_type === 'SEMI');

  return (
    <div className="space-y-5">
      {/* Flush Editorial Page Header */}
      <PageHeader
        eyebrow="Control Operativo · Habilitación a Ruta"
        title="Tablero de Despacho"
        description="Estado documental unificado de tractores, semirremolques y choferes habilitados."
        actions={
          <>
            <div className="hidden lg:flex items-center gap-4 pr-3 border-r border-[var(--pf-border)] font-mono-tech text-[11px] text-[var(--pf-ink-muted)]">
              <span>{activeVehicles.length} UNID.</span>
              <span>{activeDrivers.length} CHOF.</span>
              <span>{currentSets.length} CONJ.</span>
            </div>
            <Button variant="secondary" size="md" onClick={onOpenSmartUpload}>
              <Sparkles className="w-3.5 h-3.5 text-[var(--pf-brand)]" />
              Subida IA
            </Button>
            <Button
              variant="primary"
              size="md"
              onClick={() => {
                setSetFormError(null);
                setShowNewSet(true);
              }}
            >
              <Plus className="w-3.5 h-3.5" />
              Armar Conjunto
            </Button>
          </>
        }
      />

      {actionError && (
        <AlertBanner tone="danger" onDismiss={() => setActionError(null)}>
          {actionError}
        </AlertBanner>
      )}

      {absentTodayList.length > 0 && (
        <AlertBanner
          tone="info"
          title={`Personal en vacaciones / licencia hoy (${absentTodayList.length})`}
          actions={
            <Button
              variant="secondary"
              size="sm"
              onClick={() => onJumpTab('drivers', 'LICENCIAS')}
            >
              <CalendarDays className="w-3.5 h-3.5" />
              Ver Vacaciones y Licencias
            </Button>
          }
        >
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
            {absentTodayList.slice(0, 6).map(({ driver, leave }) => (
              <button
                key={leave.id}
                type="button"
                onClick={() => onNavigateDriver(driver.id)}
                className="text-left hover:underline cursor-pointer"
              >
                <strong>{driver.full_name}</strong> ({getLeaveTypeMeta(leave.leave_type).shortLabel} hasta{' '}
                <span className="font-mono-tech">{formatDateAr(leave.end_date)}</span>
                {leave.replacement_driver_name ? ` · Cubre: ${leave.replacement_driver_name}` : ''})
              </button>
            ))}
          </div>
        </AlertBanner>
      )}

      {/* Open-Canvas 4-Column Operational Telemetry Band — contextualized with readiness ratios */}
      <MetricStrip columns={4}>
        <MetricCell
          label="Bloqueos activos"
          value={blockingCount}
          caption={
            blockedSetsCount > 0
              ? `${blockedSetsCount} conjunto(s) frenado(s) hoy`
              : 'Sin conjuntos bloqueados hoy'
          }
          tone="danger"
          onClick={() =>
            vehicleBlockingCount > 0
              ? onJumpTab('fleet', 'NO_APTO')
              : onJumpTab('drivers', 'NO_APTO')
          }
        />
        <MetricCell
          label="Próximos vencimientos"
          value={warningCount}
          caption="Dentro de ventana de aviso"
          tone="warn"
          onClick={() =>
            vehicleWarningCount > 0
              ? onJumpTab('fleet', 'POR_VENCER')
              : setRadarFilter('WARNING')
          }
        />
        <MetricCell
          label="Choferes en alta"
          value={onboardingCount}
          caption={`de ${activeDrivers.length} en nómina activa`}
          tone="info"
          onClick={() => onJumpTab('drivers', 'EN_ALTA')}
        />
        <MetricCell
          label="Habilitación de flota"
          value={`${fleetReadinessPct}%`}
          denominator={`${aptoVehiclesCount}/${activeVehicles.length}`}
          caption={`${readySetsCount}/${setEvals.length} conjuntos listos para ruta`}
          tone="ok"
          onClick={() => onJumpTab('fleet', 'APTO')}
        />
      </MetricStrip>

      {/* Asymmetric 12-Column Editorial Dispatch Workspace (Desktop-First: 1366 / 1440 / 1920) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left 7 (1366/1440) -> 8 (1920) Columns: Structured Dispatch Units */}
        <section className="lg:col-span-7 2xl:col-span-8 space-y-3.5">
          <SectionHeader
            eyebrow="Despacho Operativo"
            title="Conjuntos Activos — ¿Puede salir a ruta?"
            meta={`${readySetsCount} listo${readySetsCount === 1 ? '' : 's'} · ${setEvals.length} total`}
          />

          {setEvals.length === 0 ? (
            <EmptyState
              title="Sin conjuntos acoplados actualmente"
              description={
                <>
                  Usá <strong>Armar Conjunto</strong> para vincular un Tractor + Semirremolque + Chofer y validar automáticamente su habilitación a ruta.
                </>
              }
            />
          ) : (
            <div
              className={`grid grid-cols-1 ${
                setEvals.length > 1 ? '2xl:grid-cols-2' : ''
              } gap-3 items-start`}
            >
              {setEvals.map((ev) => {
                const railColor =
                  ev.overall === 'APTO'
                    ? 'border-l-[var(--pf-ok)]'
                    : ev.overall === 'POR_VENCER'
                      ? 'border-l-[var(--pf-warn)]'
                      : 'border-l-[var(--pf-danger)]';

                return (
                  <div
                    key={ev.set.id}
                    className={`bg-[var(--pf-surface)] border border-[var(--pf-border)] border-l-[3px] ${railColor}`}
                  >
                    {/* Set Title Bar */}
                    <div className="px-3.5 py-2.5 flex items-center justify-between gap-2.5">
                      <div className="flex items-center gap-2 flex-wrap min-w-0">
                        <h4 className="font-semibold text-sm text-[var(--pf-ink)] tracking-tight truncate">
                          {ev.set.name}
                        </h4>
                        <span className="text-xs text-[var(--pf-ink-muted)]">
                          {ev.set.operation_scope === 'LARGA_DISTANCIA'
                            ? 'Larga distancia'
                            : 'Dist. local'}
                        </span>
                      </div>
                      <StatusBadge tone={complianceStatusToTone(ev.overall)}>
                        {ev.overall === 'APTO'
                          ? 'APTO RUTA'
                          : ev.overall === 'POR_VENCER'
                            ? 'CON AVISOS'
                            : 'NO APTO'}
                      </StatusBadge>
                    </div>

                    {/* 3-Column Horizontal Coupling Schematic — single dot signal instead of 3 nested badges */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-[var(--pf-divider)] border-y border-[var(--pf-divider)] bg-[var(--pf-inset-subtle)]">
                      <button
                        type="button"
                        onClick={() => ev.tractor && onNavigateVehicle(ev.tractor.id)}
                        className="text-left px-3 py-2 hover:bg-[var(--pf-surface-hover)] transition cursor-pointer min-w-0"
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <p className="text-[11px] font-medium text-[var(--pf-ink-muted)]">
                            01 · Tractor
                          </p>
                          {ev.tractorEval && (
                            <span
                              className={`inline-flex items-center gap-1 text-[11px] font-medium ${
                                ev.tractorEval.aptitude === 'APTO'
                                  ? 'text-[var(--pf-ok)]'
                                  : ev.tractorEval.aptitude === 'POR_VENCER'
                                    ? 'text-[var(--pf-warn)]'
                                    : 'text-[var(--pf-danger)]'
                              }`}
                            >
                              <span
                                className={`w-1.5 h-1.5 rounded-[1px] ${
                                  ev.tractorEval.aptitude === 'APTO'
                                    ? 'bg-[var(--pf-ok)]'
                                    : ev.tractorEval.aptitude === 'POR_VENCER'
                                      ? 'bg-[var(--pf-warn)]'
                                      : 'bg-[var(--pf-danger)]'
                                }`}
                              />
                              {statusLabel(ev.tractorEval.aptitude)}
                            </span>
                          )}
                        </div>
                        <p className="font-mono-tech text-[13px] font-semibold text-[var(--pf-ink)] truncate mt-0.5">
                          {ev.tractor ? ev.tractor.plate : 'Sin asignar'}
                        </p>
                      </button>

                      <button
                        type="button"
                        onClick={() => ev.semi && onNavigateVehicle(ev.semi.id)}
                        disabled={!ev.semi}
                        className="text-left px-3 py-2 hover:bg-[var(--pf-surface-hover)] transition disabled:opacity-55 disabled:cursor-default cursor-pointer min-w-0"
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <p className="text-[11px] font-medium text-[var(--pf-ink-muted)]">
                            02 · Semi
                          </p>
                          {ev.semiEval && (
                            <span
                              className={`inline-flex items-center gap-1 text-[11px] font-medium ${
                                ev.semiEval.aptitude === 'APTO'
                                  ? 'text-[var(--pf-ok)]'
                                  : ev.semiEval.aptitude === 'POR_VENCER'
                                    ? 'text-[var(--pf-warn)]'
                                    : 'text-[var(--pf-danger)]'
                              }`}
                            >
                              <span
                                className={`w-1.5 h-1.5 rounded-[1px] ${
                                  ev.semiEval.aptitude === 'APTO'
                                    ? 'bg-[var(--pf-ok)]'
                                    : ev.semiEval.aptitude === 'POR_VENCER'
                                      ? 'bg-[var(--pf-warn)]'
                                      : 'bg-[var(--pf-danger)]'
                                }`}
                              />
                              {statusLabel(ev.semiEval.aptitude)}
                            </span>
                          )}
                        </div>
                        <p className="font-mono-tech text-[13px] font-semibold text-[var(--pf-ink)] truncate mt-0.5">
                          {ev.semi ? ev.semi.plate : 'No aplica'}
                        </p>
                      </button>

                      <button
                        type="button"
                        onClick={() => ev.driver && onNavigateDriver(ev.driver.id)}
                        disabled={!ev.driver}
                        className="text-left px-3 py-2 hover:bg-[var(--pf-surface-hover)] transition disabled:opacity-55 disabled:cursor-default cursor-pointer min-w-0"
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <p className="text-[11px] font-medium text-[var(--pf-ink-muted)]">
                            03 · Chofer
                          </p>
                          {ev.driverEval && (
                            <span
                              className={`inline-flex items-center gap-1 text-[11px] font-medium ${
                                ev.driverEval.aptitude === 'APTO'
                                  ? 'text-[var(--pf-ok)]'
                                  : ev.driverEval.aptitude === 'POR_VENCER'
                                    ? 'text-[var(--pf-warn)]'
                                    : 'text-[var(--pf-danger)]'
                              }`}
                            >
                              <span
                                className={`w-1.5 h-1.5 rounded-[1px] ${
                                  ev.driverEval.aptitude === 'APTO'
                                    ? 'bg-[var(--pf-ok)]'
                                    : ev.driverEval.aptitude === 'POR_VENCER'
                                      ? 'bg-[var(--pf-warn)]'
                                      : 'bg-[var(--pf-danger)]'
                                }`}
                              />
                              {statusLabel(ev.driverEval.aptitude)}
                            </span>
                          )}
                        </div>
                        <p className="text-[13px] font-semibold text-[var(--pf-ink)] truncate mt-0.5">
                          {ev.driver ? ev.driver.full_name : 'Sin asignar'}
                        </p>
                      </button>
                    </div>

                    {/* Active Leave Notice on Set */}
                    {ev.driver && (() => {
                      const activeLeave = getActiveDriverLeave(ev.driver.id, driverLeaves, todayIso);
                      if (!activeLeave) return null;
                      const meta = getLeaveTypeMeta(activeLeave.leave_type);
                      return (
                        <div className="px-3.5 py-2 bg-[var(--pf-info-soft)] border-b border-[var(--pf-info-border)] flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--pf-info)]">
                          <span className="inline-flex items-center gap-1.5 font-semibold">
                            <CalendarDays className="w-3.5 h-3.5 shrink-0" />
                            Chofer en {meta.shortLabel} hasta{' '}
                            <span className="font-mono-tech">{formatDateAr(activeLeave.end_date)}</span>
                          </span>
                          <span className="font-medium text-[var(--pf-ink-secondary)]">
                            {activeLeave.replacement_driver_name
                              ? `Cubre: ${activeLeave.replacement_driver_name}`
                              : 'Sin reemplazo asignado'}
                          </span>
                        </div>
                      );
                    })()}

                    {/* Blockers / Warnings Inline Strip */}
                    {ev.blockers.length > 0 && (
                      <div className="px-3.5 py-2 bg-[var(--pf-danger-soft)] border-b border-[var(--pf-danger-border)] space-y-1">
                        {ev.blockers.slice(0, 3).map((b, i) => (
                          <p key={i} className="text-xs text-[var(--pf-danger)] leading-relaxed">
                            <span className="font-mono-tech mr-1.5">×</span>
                            {b}
                          </p>
                        ))}
                        {ev.blockers.length > 3 && (
                          <p className="font-mono-tech text-[11px] font-medium text-[var(--pf-danger)]">
                            + {ev.blockers.length - 3} bloqueo(s) adicional(es)
                          </p>
                        )}
                      </div>
                    )}

                    {ev.blockers.length === 0 && ev.warnings.length > 0 && (
                      <div className="px-3.5 py-2 bg-[var(--pf-warn-soft)] border-b border-[var(--pf-warn-border)] space-y-0.5">
                        {ev.warnings.slice(0, 2).map((w, i) => (
                          <p key={i} className="text-xs text-[var(--pf-warn)] leading-snug">
                            <span className="font-mono-tech mr-1.5">!</span>
                            {w}
                          </p>
                        ))}
                      </div>
                    )}

                    {/* Action Bar: Secondary / Tertiary / Danger-Ghost Hierarchy */}
                    <div className="px-3.5 py-1.5 flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-1.5">
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() =>
                            onOpenPdfBundle({
                              driverId: ev.driver?.id ?? null,
                              tractorId: ev.tractor?.id ?? null,
                              semiId: ev.semi?.id ?? null,
                            })
                          }
                        >
                          <FileStack className="w-3.5 h-3.5 text-[var(--pf-accent)]" />
                          Carpeta PDF
                        </Button>
                        <Button
                          variant="tertiary"
                          size="sm"
                          onClick={() => handleCopySetSummary(ev)}
                        >
                          {copiedId === ev.set.id ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-[var(--pf-ok)]" />
                              Copiado
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" />
                              Copiar resumen
                            </>
                          )}
                        </Button>
                      </div>
                      <Button
                        variant="danger-ghost"
                        size="sm"
                        onClick={() => setPendingEndSet({ id: ev.set.id, name: ev.set.name })}
                      >
                        <Unlink className="w-3.5 h-3.5" />
                        Desenganchar
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Right 5 (1366/1440) -> 4 (1920) Columns: Sticky Bounded Priority Radar */}
        <section className="lg:col-span-5 2xl:col-span-4 lg:sticky lg:top-[64px] space-y-3">
          <SectionHeader
            eyebrow="Prioridad de Vencimientos"
            title="Radar de Alertas y Faltantes"
            meta={`${visibleRadarAlerts.length} de ${urgentAlerts.length}`}
          />

          {urgentAlerts.length > 0 && (
            <SegmentedFilter
              value={radarFilter}
              onChange={setRadarFilter}
              options={[
                { value: 'ALL', label: `Todos (${urgentAlerts.length})` },
                { value: 'BLOCKING', label: `Bloqueantes (${blockingCount})` },
                { value: 'WARNING', label: `Por vencer (${warningCount})` },
              ]}
            />
          )}

          {urgentAlerts.length === 0 ? (
            <AlertBanner tone="ok" title="Toda la flota y los choferes están al día">
              Sin vencimientos próximos ni documentación faltante.
            </AlertBanner>
          ) : visibleRadarAlerts.length === 0 ? (
            <EmptyState
              title="Sin alertas en esta categoría"
              action={
                <Button variant="secondary" size="sm" onClick={() => setRadarFilter('ALL')}>
                  Ver todas las alertas
                </Button>
              }
            />
          ) : (
            <div className="divide-y divide-[var(--pf-border)] border-b border-[var(--pf-border)] lg:max-h-[calc(100vh-275px)] lg:overflow-y-auto pr-1">
              {visibleRadarAlerts.slice(0, 25).map((alert) => {
                const hasDriverPhone = Boolean(
                  alert.driverObj && cleanWhatsAppPhone(alert.driverObj.phone_whatsapp).length >= 10
                );
                const isBlocking = alert.status !== 'POR_VENCER';

                return (
                  <div
                    key={alert.id}
                    className={`pl-3 pr-1 py-2.5 flex items-center justify-between gap-2.5 hover:bg-[var(--pf-surface)] transition-colors border-l-[3px] ${
                      isBlocking
                        ? 'border-l-[var(--pf-danger)]'
                        : 'border-l-[var(--pf-warn)]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() =>
                        alert.entityKind === 'VEHICLE'
                          ? onNavigateVehicle(alert.entityId)
                          : onNavigateDriver(alert.entityId)
                      }
                      className="flex-1 text-left min-w-0 cursor-pointer"
                    >
                      <div className="flex items-center gap-2 flex-wrap">
                        <span
                          className={`${
                            alert.entityKind === 'VEHICLE' ? 'font-mono-tech' : ''
                          } font-semibold text-[13px] text-[var(--pf-ink)] truncate`}
                        >
                          {alert.entityTitle}
                        </span>
                        <span className="text-xs text-[var(--pf-ink-muted)] truncate">
                          · {alert.subtitle.toLowerCase()}
                        </span>
                        <StatusBadge tone={complianceStatusToTone(alert.status)} showDot={false}>
                          {statusLabel(alert.status)}
                        </StatusBadge>
                      </div>
                      <p className="text-xs text-[var(--pf-ink-secondary)] mt-1 leading-snug truncate">
                        <span className="font-medium text-[var(--pf-ink)]">{alert.reqName}</span>{' '}
                        <span className="text-[var(--pf-ink-muted)]">· {alert.reason}</span>
                      </p>
                    </button>

                    {alert.driverObj && hasDriverPhone ? (
                      <IconButton
                        variant="ok-soft"
                        onClick={() => handleRadarWhatsApp(alert.driverObj!)}
                        title="Avisar faltantes directo por WhatsApp"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                      </IconButton>
                    ) : alert.entityKind === 'DRIVER' ? (
                      <IconButton
                        variant="warn-soft"
                        onClick={() => onNavigateDriver(alert.entityId)}
                        title="Cargar WhatsApp y avisar faltantes"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                      </IconButton>
                    ) : (
                      <IconButton
                        variant="secondary"
                        onClick={() => onNavigateVehicle(alert.entityId)}
                        title="Abrir ficha de unidad"
                      >
                        <Truck className="w-3.5 h-3.5" />
                      </IconButton>
                    )}
                  </div>
                );
              })}
              {visibleRadarAlerts.length > 25 && (
                <div className="py-2.5 px-2 text-center font-mono-tech text-[11px] text-[var(--pf-ink-muted)]">
                  + {visibleRadarAlerts.length - 25} alerta(s) más en Flota / Choferes
                </div>
              )}
            </div>
          )}
        </section>
      </div>

      {/* Confirmación de desenganche */}
      {pendingEndSet && (
        <ConfirmDialog
          tone="warn"
          title={`Desenganchar "${pendingEndSet.name}"`}
          description="El conjunto dejará de figurar como activo en el Tablero de Despacho."
          consequence="La desvinculación se registra con fecha de cierre y queda preservada en el historial operativo sin borrar unidades ni choferes."
          confirmLabel="Desenganchar conjunto"
          busy={endingSet}
          onConfirm={confirmEndSet}
          onCancel={() => setPendingEndSet(null)}
        />
      )}

      {/* Modal Nuevo Conjunto */}
      {showNewSet && (
        <Modal
          eyebrow="Despacho"
          title="Armar Nuevo Conjunto"
          size="sm"
          onClose={() => setShowNewSet(false)}
        >
          <form onSubmit={handleCreateSet} className="p-5 space-y-4">
            {setFormError && <AlertBanner tone="danger">{setFormError}</AlertBanner>}
            <Field label="Nombre del Equipo (opcional)">
              <TextInput
                type="text"
                value={setName}
                onChange={(e) => setSetName(e.target.value)}
                placeholder="Ej. Equipo 03 — Express Córdoba"
              />
            </Field>
            <Field label="Operación">
              <SelectInput
                value={scope}
                onChange={(e) => setScope(e.target.value as 'LARGA_DISTANCIA' | 'LOCAL')}
              >
                <option value="LARGA_DISTANCIA">Larga Distancia</option>
                <option value="LOCAL">Distribución Local</option>
              </SelectInput>
            </Field>
            <Field label="Tractor o Chasis *">
              <SelectInput
                required
                value={tractorId}
                onChange={(e) => setTractorId(e.target.value)}
              >
                <option value="">Seleccionar unidad motriz...</option>
                {tractorsAndChasis.map((v) => {
                  const apt = vehicleEvalMap.get(v.id)?.aptitude;
                  return (
                    <option key={v.id} value={v.id}>
                      {v.plate} {v.internal_code ? `(${v.internal_code})` : ''} — {v.asset_type}
                      {apt ? ` [${statusLabel(apt)}]` : ''}
                    </option>
                  );
                })}
              </SelectInput>
            </Field>
            <Field label="Semirremolque (opcional)">
              <SelectInput value={semiId} onChange={(e) => setSemiId(e.target.value)}>
                <option value="">Sin semirremolque</option>
                {semis.map((v) => {
                  const apt = vehicleEvalMap.get(v.id)?.aptitude;
                  return (
                    <option key={v.id} value={v.id}>
                      {v.plate} {v.internal_code ? `(${v.internal_code})` : ''}
                      {v.has_senasa ? ' [SENASA]' : ''}
                      {apt ? ` [${statusLabel(apt)}]` : ''}
                    </option>
                  );
                })}
              </SelectInput>
            </Field>
            <Field label="Chofer Asignado (opcional)">
              <SelectInput value={driverId} onChange={(e) => setDriverId(e.target.value)}>
                <option value="">Sin chofer asignado</option>
                {activeDrivers.map((d) => {
                  const apt = driverEvalMap.get(d.id)?.aptitude;
                  return (
                    <option key={d.id} value={d.id}>
                      {d.full_name} ({d.employment_type})
                      {apt ? ` [${statusLabel(apt)}]` : ''}
                    </option>
                  );
                })}
              </SelectInput>
            </Field>
            <ModalFooter>
              <Button variant="tertiary" onClick={() => setShowNewSet(false)}>
                Cancelar
              </Button>
              <Button type="submit" variant="primary" disabled={savingSet}>
                {savingSet ? 'Guardando...' : 'Crear Conjunto'}
              </Button>
            </ModalFooter>
          </form>
        </Modal>
      )}
    </div>
  );
}
