import { useState, type FormEvent } from 'react';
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
import {
  AlertBanner,
  Button,
  EmptyState,
  Field,
  IconButton,
  MetaTag,
  MetricCell,
  MetricStrip,
  Modal,
  ModalFooter,
  PageHeader,
  SectionHeader,
  SelectInput,
  StatusBadge,
  TextInput,
  complianceStatusToTone,
} from './ui';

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
    <div className="space-y-8">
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
            <Button variant="primary" size="md" onClick={() => setShowNewSet(true)}>
              <Plus className="w-3.5 h-3.5" />
              Armar Conjunto
            </Button>
          </>
        }
      />

      {/* Open-Canvas 4-Column Telemetry Band (No enclosing card walls) */}
      <MetricStrip columns={4}>
        <MetricCell
          label="Vencidos / Faltan"
          value={blockingCount}
          caption="Ítems bloqueantes hoy"
          tone="danger"
          icon={<AlertTriangle className="w-3.5 h-3.5" />}
          onClick={() => onJumpTab('fleet', 'NO_APTO')}
        />
        <MetricCell
          label="Por Vencer"
          value={warningCount}
          caption="Alertas anticipadas"
          tone="warn"
          icon={<Clock className="w-3.5 h-3.5" />}
          onClick={() => onJumpTab('fleet', 'POR_VENCER')}
        />
        <MetricCell
          label="Choferes En Alta"
          value={onboardingCount}
          caption="Pendientes de habilitar"
          tone="info"
          icon={<UserPlus className="w-3.5 h-3.5" />}
          onClick={() => onJumpTab('drivers', 'EN_ALTA')}
        />
        <MetricCell
          label="Unidades Aptas"
          value={aptoVehiclesCount}
          denominator={activeVehicles.length}
          caption="100% papeles al día"
          tone="ok"
          icon={<CheckCircle2 className="w-3.5 h-3.5" />}
          onClick={() => onJumpTab('fleet', 'APTO')}
        />
      </MetricStrip>

      {/* Asymmetric 12-Column Editorial Dispatch Workspace */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-8 items-start">
        {/* Left 7 Columns: Structured Dispatch Units */}
        <section className="xl:col-span-7 space-y-4">
          <SectionHeader
            eyebrow="Despacho Operativo"
            title="Conjuntos Activos — ¿Puede salir a ruta?"
            icon={<Link2 className="w-3 h-3 text-[var(--pf-accent)]" />}
            meta={`${setEvals.length} activo${setEvals.length === 1 ? '' : 's'}`}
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
            <div className="space-y-3">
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
                    <div className="px-4 py-3 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5 flex-wrap min-w-0">
                        <h4 className="font-bold text-sm text-[var(--pf-ink)] tracking-tight">
                          {ev.set.name}
                        </h4>
                        <span className="font-mono-tech text-[10px] uppercase tracking-wider text-[var(--pf-ink-muted)]">
                          {ev.set.operation_scope === 'LARGA_DISTANCIA'
                            ? 'LARGA DISTANCIA'
                            : 'DIST. LOCAL'}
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

                    {/* 3-Column Horizontal Coupling Schematic */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-[var(--pf-divider)] border-y border-[var(--pf-divider)] bg-[var(--pf-inset-subtle)]">
                      <button
                        type="button"
                        onClick={() => ev.tractor && onNavigateVehicle(ev.tractor.id)}
                        className="text-left px-4 py-2.5 hover:bg-[var(--pf-surface-hover)] transition cursor-pointer"
                      >
                        <p className="font-mono-tech text-[9px] font-semibold text-[var(--pf-ink-faint)] uppercase tracking-[0.12em]">
                          01 · Tractor / Unidad
                        </p>
                        <div className="flex items-center justify-between gap-2 mt-1">
                          <span className="font-mono-tech text-xs font-bold text-[var(--pf-ink)] truncate">
                            {ev.tractor ? ev.tractor.plate : 'Sin asignar'}
                          </span>
                          {ev.tractorEval && (
                            <StatusBadge
                              tone={complianceStatusToTone(ev.tractorEval.aptitude)}
                              showDot={false}
                            >
                              {statusLabel(ev.tractorEval.aptitude)}
                            </StatusBadge>
                          )}
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => ev.semi && onNavigateVehicle(ev.semi.id)}
                        disabled={!ev.semi}
                        className="text-left px-4 py-2.5 hover:bg-[var(--pf-surface-hover)] transition disabled:opacity-55 disabled:cursor-default cursor-pointer"
                      >
                        <p className="font-mono-tech text-[9px] font-semibold text-[var(--pf-ink-faint)] uppercase tracking-[0.12em]">
                          02 · Semirremolque
                        </p>
                        <div className="flex items-center justify-between gap-2 mt-1">
                          <span className="font-mono-tech text-xs font-bold text-[var(--pf-ink)] truncate">
                            {ev.semi ? ev.semi.plate : 'No aplica'}
                          </span>
                          {ev.semiEval && (
                            <StatusBadge
                              tone={complianceStatusToTone(ev.semiEval.aptitude)}
                              showDot={false}
                            >
                              {statusLabel(ev.semiEval.aptitude)}
                            </StatusBadge>
                          )}
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => ev.driver && onNavigateDriver(ev.driver.id)}
                        disabled={!ev.driver}
                        className="text-left px-4 py-2.5 hover:bg-[var(--pf-surface-hover)] transition disabled:opacity-55 disabled:cursor-default cursor-pointer"
                      >
                        <p className="font-mono-tech text-[9px] font-semibold text-[var(--pf-ink-faint)] uppercase tracking-[0.12em]">
                          03 · Chofer
                        </p>
                        <div className="flex items-center justify-between gap-2 mt-1">
                          <span className="text-xs font-semibold text-[var(--pf-ink)] truncate">
                            {ev.driver ? ev.driver.full_name : 'Sin asignar'}
                          </span>
                          {ev.driverEval && (
                            <StatusBadge
                              tone={complianceStatusToTone(ev.driverEval.aptitude)}
                              showDot={false}
                            >
                              {statusLabel(ev.driverEval.aptitude)}
                            </StatusBadge>
                          )}
                        </div>
                      </button>
                    </div>

                    {/* Blockers / Warnings Inline Strip */}
                    {ev.blockers.length > 0 && (
                      <div className="px-4 py-2.5 bg-[var(--pf-danger-soft)] border-b border-[var(--pf-danger-border)] space-y-1">
                        {ev.blockers.slice(0, 3).map((b, i) => (
                          <p key={i} className="text-xs text-[var(--pf-danger)] leading-snug">
                            <span className="font-mono-tech mr-1.5">×</span>
                            {b}
                          </p>
                        ))}
                        {ev.blockers.length > 3 && (
                          <p className="font-mono-tech text-[10px] font-semibold text-[var(--pf-danger)]">
                            + {ev.blockers.length - 3} bloqueo(s) adicional(es)
                          </p>
                        )}
                      </div>
                    )}

                    {ev.blockers.length === 0 && ev.warnings.length > 0 && (
                      <div className="px-4 py-2.5 bg-[var(--pf-warn-soft)] border-b border-[var(--pf-warn-border)] space-y-1">
                        {ev.warnings.slice(0, 2).map((w, i) => (
                          <p key={i} className="text-xs text-[var(--pf-warn)] leading-snug">
                            <span className="font-mono-tech mr-1.5">!</span>
                            {w}
                          </p>
                        ))}
                      </div>
                    )}

                    {/* Action Bar: Secondary / Tertiary / Danger-Ghost Hierarchy */}
                    <div className="px-4 py-2 flex items-center justify-between gap-2 flex-wrap">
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
                              Copiar texto
                            </>
                          )}
                        </Button>
                      </div>
                      <Button
                        variant="danger-ghost"
                        size="sm"
                        onClick={() => handleEndSet(ev.set.id)}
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

        {/* Right 5 Columns: Open Hairline Priority Radar (No outer box — distinct visual plane) */}
        <section className="xl:col-span-5 space-y-4">
          <SectionHeader
            eyebrow="Prioridad de Vencimientos"
            title="Radar de Alertas y Faltantes"
            meta={`${urgentAlerts.length} ítem${urgentAlerts.length === 1 ? '' : 's'}`}
          />

          {urgentAlerts.length === 0 ? (
            <AlertBanner tone="ok" title="Toda la flota y los choferes están al día">
              Sin vencimientos próximos ni documentación faltante.
            </AlertBanner>
          ) : (
            <div className="divide-y divide-[var(--pf-border)] border-b border-[var(--pf-border)]">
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

                const isBlocking = alert.status !== 'POR_VENCER';

                return (
                  <div
                    key={alert.id}
                    className={`pl-3 pr-1 py-3 flex items-center justify-between gap-3 hover:bg-[var(--pf-surface)] transition-colors border-l-[3px] ${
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
                          } font-bold text-xs sm:text-[13px] text-[var(--pf-ink)]`}
                        >
                          {alert.entityTitle}
                        </span>
                        <MetaTag>{alert.subtitle}</MetaTag>
                        <StatusBadge tone={complianceStatusToTone(alert.status)} showDot={false}>
                          {statusLabel(alert.status)}
                        </StatusBadge>
                      </div>
                      <p className="text-xs font-semibold text-[var(--pf-ink-secondary)] mt-1">
                        {alert.reqName}
                      </p>
                      <p className="text-[11px] text-[var(--pf-ink-muted)] mt-0.5">
                        {alert.reason}
                      </p>
                    </button>

                    {waHref ? (
                      <a
                        href={waHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        title="Avisar faltantes directo por WhatsApp"
                        className="w-8 h-8 rounded-[4px] bg-[var(--pf-ok-soft)] text-[var(--pf-ok)] hover:opacity-85 border border-[var(--pf-ok-border)] flex items-center justify-center shrink-0 transition"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                      </a>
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
            </div>
          )}
        </section>
      </div>

      {/* Modal Nuevo Conjunto */}
      {showNewSet && (
        <Modal
          eyebrow="Despacho"
          title="Armar Nuevo Conjunto"
          size="sm"
          onClose={() => setShowNewSet(false)}
        >
          <form onSubmit={handleCreateSet} className="p-5 space-y-4">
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
                {tractorsAndChasis.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.plate} {v.internal_code ? `(${v.internal_code})` : ''} — {v.asset_type}
                  </option>
                ))}
              </SelectInput>
            </Field>
            <Field label="Semirremolque (opcional)">
              <SelectInput value={semiId} onChange={(e) => setSemiId(e.target.value)}>
                <option value="">Sin semirremolque</option>
                {semis.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.plate} {v.internal_code ? `(${v.internal_code})` : ''} {v.has_senasa ? '[SENASA]' : ''}
                  </option>
                ))}
              </SelectInput>
            </Field>
            <Field label="Chofer Asignado (opcional)">
              <SelectInput value={driverId} onChange={(e) => setDriverId(e.target.value)}>
                <option value="">Sin chofer asignado</option>
                {activeDrivers.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.full_name} ({d.employment_type}) — {d.onboarding_status}
                  </option>
                ))}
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
