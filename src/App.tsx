import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { Session } from '@supabase/supabase-js';
import { AnimatePresence, motion } from 'framer-motion';
import {
  BarChart3,
  ClipboardList,
  FileStack,
  KeyRound,
  Layers,
  LayoutDashboard,
  LogOut,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Radio,
  RefreshCw,
  Search,
  ShieldAlert,
  Sun,
  Truck,
  Users,
} from 'lucide-react';
import { AuthScreen } from './components/AuthScreen';
import { BulkUploadModal } from './components/BulkUploadModal';
import { CommandPalette } from './components/CommandPalette';
import { DashboardTab } from './components/DashboardTab';
import { DriversTab } from './components/DriversTab';
import { FleetTab } from './components/FleetTab';
import { PdfBundleModal, type PdfBundleInitialSelection } from './components/PdfBundleModal';
import { ReportsIncidentsTab } from './components/ReportsIncidentsTab';
import { SettingsGpsTab } from './components/SettingsGpsTab';
import { WorkOrdersTab } from './components/WorkOrdersTab';
import { AlertBanner, BrandMark, Button, Field, SidebarNavItem, TextInput } from './components/ui';
import { supabase } from './lib/supabase';
import type {
  ActiveSet,
  CompanyName,
  ComplianceDocument,
  DocumentRequirement,
  Driver,
  EntityType,
  FleetIncident,
  GpsIntegration,
  OtDraftFromIncident,
  OtProvider,
  Profile,
  Vehicle,
  WhatsAppLog,
  WorkOrder,
} from './types/fleet';

type TabKey = 'dashboard' | 'fleet' | 'drivers' | 'orders' | 'reports' | 'settings';

export function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [recoveryMode, setRecoveryMode] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordOk, setPasswordOk] = useState(false);

  const [tab, setTab] = useState<TabKey>('dashboard');
  const [companyFilter, setCompanyFilter] = useState<'ALL' | CompanyName>('ALL');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem('protoflota-theme') === 'dark';
    } catch {
      return false;
    }
  });

  const [selectedVehicleId, setSelectedVehicleId] = useState<string | null>(null);
  const [selectedDriverId, setSelectedDriverId] = useState<string | null>(null);
  const [fleetFilterHint, setFleetFilterHint] = useState<string | undefined>(undefined);
  const [driverFilterHint, setDriverFilterHint] = useState<string | undefined>(undefined);

  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [drivers, setDrivers] = useState<Driver[]>([]);
  const [activeSets, setActiveSets] = useState<ActiveSet[]>([]);
  const [requirements, setRequirements] = useState<DocumentRequirement[]>([]);
  const [documents, setDocuments] = useState<ComplianceDocument[]>([]);
  const [whatsappLogs, setWhatsappLogs] = useState<WhatsAppLog[]>([]);
  const [gpsIntegrations, setGpsIntegrations] = useState<GpsIntegration[]>([]);
  const [workOrders, setWorkOrders] = useState<WorkOrder[]>([]);
  const [otProviders, setOtProviders] = useState<OtProvider[]>([]);
  const [incidents, setIncidents] = useState<FleetIncident[]>([]);
  const [pendingOtDraft, setPendingOtDraft] = useState<OtDraftFromIncident | null>(null);
  const [loadingData, setLoadingData] = useState(false);
  const [pdfModalSelection, setPdfModalSelection] = useState<PdfBundleInitialSelection | null>(null);
  const [bulkEntityType, setBulkEntityType] = useState<EntityType | null>(null);

  // Sync dark mode class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) root.classList.add('dark');
    else root.classList.remove('dark');
    try {
      localStorage.setItem('protoflota-theme', darkMode ? 'dark' : 'light');
    } catch {
      // ignore storage errors
    }
  }, [darkMode]);

  // Global keyboard shortcuts: Ctrl/Cmd+K (search) and [ (toggle sidebar like Dosely)
  useEffect(() => {
    function handleKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      } else if (
        e.key === '[' &&
        !['INPUT', 'TEXTAREA', 'SELECT'].includes((e.target as HTMLElement)?.tagName || '')
      ) {
        setSidebarCollapsed((v) => !v);
      }
    }
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, []);

  const clearAllData = useCallback(() => {
    setVehicles([]);
    setDrivers([]);
    setActiveSets([]);
    setRequirements([]);
    setDocuments([]);
    setWhatsappLogs([]);
    setGpsIntegrations([]);
    setWorkOrders([]);
    setOtProviders([]);
    setIncidents([]);
    setSelectedVehicleId(null);
    setSelectedDriverId(null);
    setPendingOtDraft(null);
    setPdfModalSelection(null);
    setBulkEntityType(null);
  }, []);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setAuthReady(true);
    });

    const { data: listener } = supabase.auth.onAuthStateChange((event, nextSession) => {
      setSession(nextSession);
      if (event === 'PASSWORD_RECOVERY') {
        setRecoveryMode(true);
        setPasswordError(null);
        setPasswordOk(false);
      }
      if (!nextSession) {
        setProfile(null);
        setRecoveryMode(false);
        clearAllData();
      }
    });

    return () => listener.subscription.unsubscribe();
  }, [clearAllData]);

  const isAuthorizedAdmin = Boolean(
    profile && profile.is_active && (profile.role === 'owner' || profile.role === 'admin')
  );

  useEffect(() => {
    let cancelled = false;
    async function fetchProfile() {
      if (!session) {
        setProfile(null);
        setProfileLoading(false);
        return;
      }
      setProfileLoading(true);
      const { data } = await supabase
        .from('profiles')
        .select('id, email, full_name, role, is_active, created_at')
        .eq('id', session.user.id)
        .maybeSingle();
      if (!cancelled) {
        setProfile((data as Profile | null) ?? null);
        setProfileLoading(false);
      }
    }
    fetchProfile();
    return () => {
      cancelled = true;
    };
  }, [session]);

  const loadAllData = useCallback(async () => {
    if (!session || !isAuthorizedAdmin) return;
    setLoadingData(true);
    try {
      const [vRes, dRes, sRes, rRes, docRes, waRes, gpsRes, otRes, provRes, incRes] =
        await Promise.all([
          supabase.from('vehicles').select('*').order('plate', { ascending: true }),
          supabase.from('drivers').select('*').order('full_name', { ascending: true }),
          supabase.from('active_sets').select('*').order('created_at', { ascending: false }),
          supabase.from('document_requirements').select('*').order('sort_order', { ascending: true }),
          supabase.from('compliance_documents').select('*'),
          supabase.from('whatsapp_logs').select('*').order('sent_at', { ascending: false }).limit(100),
          supabase.from('gps_integrations').select('*').order('provider', { ascending: true }),
          supabase
            .from('work_orders')
            .select('*')
            .order('issue_date', { ascending: false })
            .order('ot_number', { ascending: false }),
          supabase.from('ot_providers').select('*').order('name', { ascending: true }),
          supabase
            .from('fleet_incidents')
            .select('*')
            .order('incident_date', { ascending: false })
            .order('incident_number', { ascending: false }),
        ]);

      if (vRes.data) setVehicles(vRes.data as Vehicle[]);
      if (dRes.data) setDrivers(dRes.data as Driver[]);
      if (sRes.data) setActiveSets(sRes.data as ActiveSet[]);
      if (rRes.data) setRequirements(rRes.data as DocumentRequirement[]);
      if (docRes.data) setDocuments(docRes.data as ComplianceDocument[]);
      if (waRes.data) setWhatsappLogs(waRes.data as WhatsAppLog[]);
      if (gpsRes.data) setGpsIntegrations(gpsRes.data as GpsIntegration[]);
      if (otRes.data) setWorkOrders(otRes.data as WorkOrder[]);
      if (provRes.data) setOtProviders(provRes.data as OtProvider[]);
      if (incRes.data) setIncidents(incRes.data as FleetIncident[]);
    } finally {
      setLoadingData(false);
    }
  }, [session, isAuthorizedAdmin]);

  useEffect(() => {
    if (session && isAuthorizedAdmin) {
      loadAllData();
    }
  }, [session, isAuthorizedAdmin, loadAllData]);

  async function handleUpdateRecoveredPassword(e: FormEvent) {
    e.preventDefault();
    setPasswordError(null);
    if (newPassword.length < 12) {
      setPasswordError('La nueva contraseña debe tener al menos 12 caracteres.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('Las contraseñas no coinciden.');
      return;
    }
    setSavingPassword(true);
    try {
      const { error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) throw error;
      setPasswordOk(true);
      setNewPassword('');
      setConfirmPassword('');
      setTimeout(() => setRecoveryMode(false), 1200);
    } catch {
      setPasswordError('No se pudo actualizar la contraseña. Probá con otra más segura.');
    } finally {
      setSavingPassword(false);
    }
  }

  if (!authReady || (session && profileLoading)) {
    return (
      <div className="min-h-screen bg-[#0a0f14] flex items-center justify-center">
        <div className="flex items-center gap-3 px-4 py-2.5 border border-[#212e3b] rounded-[4px] bg-[#0e151b]">
          <BrandMark size={22} />
          <span className="font-mono-tech text-xs tracking-wider uppercase text-[#edf1f5]">
            Verificando acceso a ProtoFlota...
          </span>
        </div>
      </div>
    );
  }

  if (!session) {
    return <AuthScreen />;
  }

  if (recoveryMode) {
    return (
      <div className="min-h-screen bg-[#0e151b] pf-tech-grid flex items-center justify-center p-4">
        <div
          style={{ boxShadow: 'var(--pf-shadow-modal)' }}
          className="w-full max-w-md bg-[var(--pf-surface)] rounded-[6px] border border-[var(--pf-border)] overflow-hidden"
        >
          <div className="px-6 py-5 border-b border-[var(--pf-divider)] flex items-center gap-3">
            <div className="w-9 h-9 rounded-[4px] bg-[#0e151b] text-[#e69422] flex items-center justify-center shrink-0">
              <KeyRound className="w-4 h-4" />
            </div>
            <div>
              <p className="pf-eyebrow">Seguridad de Cuenta</p>
              <h2 className="text-base font-bold text-[var(--pf-ink)]">Definir Nueva Contraseña</h2>
            </div>
          </div>

          <div className="p-6 space-y-4">
            <p className="text-xs text-[var(--pf-ink-muted)]">
              Definí una contraseña única de al menos 12 caracteres para acceder a la consola.
            </p>

            {passwordError && <AlertBanner tone="danger">{passwordError}</AlertBanner>}

            {passwordOk && (
              <AlertBanner tone="ok">
                Contraseña actualizada correctamente. Ingresando...
              </AlertBanner>
            )}

            <form onSubmit={handleUpdateRecoveredPassword} className="space-y-4">
              <Field label="Nueva contraseña (mín. 12 caracteres)">
                <TextInput
                  type="password"
                  required
                  minLength={12}
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                />
              </Field>
              <Field label="Repetir contraseña">
                <TextInput
                  type="password"
                  required
                  minLength={12}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                />
              </Field>
              <Button type="submit" variant="primary" size="lg" fullWidth disabled={savingPassword}>
                {savingPassword ? 'Guardando...' : 'Guardar nueva contraseña'}
              </Button>
            </form>
          </div>
        </div>
      </div>
    );
  }

  if (!isAuthorizedAdmin) {
    return (
      <div className="min-h-screen bg-[#0e151b] pf-tech-grid flex items-center justify-center p-4">
        <div
          style={{ boxShadow: 'var(--pf-shadow-modal)' }}
          className="w-full max-w-md bg-[var(--pf-surface)] rounded-[6px] border border-[var(--pf-border)] p-6 space-y-5"
        >
          <div className="flex items-start gap-3 border-b border-[var(--pf-divider)] pb-4">
            <div className="w-10 h-10 rounded-[4px] bg-[var(--pf-warn-soft)] border border-[var(--pf-warn-border)] text-[var(--pf-warn)] flex items-center justify-center shrink-0">
              <ShieldAlert className="w-5 h-5" />
            </div>
            <div>
              <p className="pf-eyebrow">Control de Acceso</p>
              <h2 className="text-base font-bold text-[var(--pf-ink)] mt-0.5">
                Acceso Pendiente de Autorización
              </h2>
            </div>
          </div>
          <p className="text-xs text-[var(--pf-ink-secondary)] leading-relaxed">
            La cuenta <strong className="font-mono-tech text-[var(--pf-ink)]">{session.user.email}</strong> todavía no fue habilitada por Dirección para operar en ProtoFlota.
          </p>
          <Button variant="primary" size="lg" fullWidth onClick={() => supabase.auth.signOut()}>
            <LogOut className="w-4 h-4" />
            Cerrar sesión
          </Button>
        </div>
      </div>
    );
  }

  const filteredVehicles =
    companyFilter === 'ALL' ? vehicles : vehicles.filter((v) => v.company === companyFilter);
  const filteredDrivers =
    companyFilter === 'ALL' ? drivers : drivers.filter((d) => d.company === companyFilter);
  const filteredSets =
    companyFilter === 'ALL'
      ? activeSets
      : activeSets.filter((s) => {
          const trc = vehicles.find((v) => v.id === s.tractor_id);
          const drv = drivers.find((d) => d.id === s.driver_id);
          return trc?.company === companyFilter || drv?.company === companyFilter;
        });
  const filteredOrders =
    companyFilter === 'ALL'
      ? workOrders
      : workOrders.filter((w) => w.company === companyFilter);
  const filteredIncidents =
    companyFilter === 'ALL'
      ? incidents
      : incidents.filter((i) => i.company === companyFilter);

  const openIncidentsBadge = filteredIncidents.filter(
    (i) => i.status === 'PENDIENTE' || i.status === 'EN_TALLER'
  ).length;
  const pendingOrdersBadge = filteredOrders.filter(
    (w) => w.status === 'EMITIDA' || w.status === 'EN_CURSO'
  ).length;
  const onboardingDriversBadge = filteredDrivers.filter(
    (d) => d.onboarding_status === 'EN_ALTA'
  ).length;

  const navItems: {
    key: TabKey;
    label: string;
    mobileLabel: string;
    icon: typeof LayoutDashboard;
    badge?: number;
  }[] = [
    { key: 'dashboard', label: 'Tablero', mobileLabel: 'Tablero', icon: LayoutDashboard },
    { key: 'fleet', label: 'Flota', mobileLabel: 'Flota', icon: Truck },
    {
      key: 'drivers',
      label: 'Choferes',
      mobileLabel: 'Choferes',
      icon: Users,
      badge: onboardingDriversBadge,
    },
    {
      key: 'orders',
      label: 'Órdenes (OT)',
      mobileLabel: 'Órdenes',
      icon: ClipboardList,
      badge: pendingOrdersBadge,
    },
    {
      key: 'reports',
      label: 'Reportes',
      mobileLabel: 'Reportes',
      icon: BarChart3,
      badge: openIncidentsBadge,
    },
    { key: 'settings', label: 'GPS y Reglas', mobileLabel: 'GPS', icon: Radio },
  ];
  const mobileNavItems = navItems.filter((n) => n.key !== 'settings');

  const companyCounts = {
    ALL: vehicles.filter((v) => v.status !== 'BAJA').length,
    INTERPROVINCIAL: vehicles.filter((v) => v.status !== 'BAJA' && v.company === 'INTERPROVINCIAL')
      .length,
    OTAPEYA: vehicles.filter((v) => v.status !== 'BAJA' && v.company === 'OTAPEYA').length,
  };

  function handleNavClick(next: TabKey) {
    setTab(next);
    setSelectedVehicleId(null);
    setSelectedDriverId(null);
    setFleetFilterHint(undefined);
    setDriverFilterHint(undefined);
  }

  const activeNavLabel = navItems.find((n) => n.key === tab)?.label ?? 'Tablero';
  const companyScopeLabel =
    companyFilter === 'ALL'
      ? 'Todas las empresas'
      : companyFilter === 'INTERPROVINCIAL'
        ? 'Expreso Interprovincial'
        : 'Otapeya Logística';

  return (
    <div className="min-h-screen bg-[var(--pf-canvas)] text-[var(--pf-ink)] flex flex-col md:flex-row">
      {/* Level -1: Desktop Structural Carbon Rail */}
      <aside
        style={{ width: sidebarCollapsed ? 60 : 224 }}
        className="hidden md:flex bg-[var(--pf-rail)] text-[#eef1f3] flex-col justify-between sticky top-0 h-screen shrink-0 border-r border-[var(--pf-rail-border)] transition-[width] duration-150 ease-out overflow-hidden select-none"
      >
        <div className="flex flex-col min-h-0">
          {/* Brand Lockup — Original ProtoFlota Truck + Amber Beacon */}
          <div className="h-12 px-3 border-b border-[var(--pf-rail-border)] flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <BrandMark size={28} />
              {!sidebarCollapsed && (
                <div className="min-w-0">
                  <h1 className="font-semibold text-sm tracking-[-0.02em] truncate text-white leading-none">
                    ProtoFlota
                  </h1>
                  <p className="font-mono-tech text-[11px] font-medium tracking-[0.06em] text-[#e69422] truncate mt-1">
                    Control · Flota
                  </p>
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() => setSidebarCollapsed((c) => !c)}
              title={sidebarCollapsed ? 'Expandir menú [' : 'Colapsar menú ['}
              className="p-1.5 rounded-[4px] text-[#7c8792] hover:text-white hover:bg-white/8 transition shrink-0 cursor-pointer"
            >
              {sidebarCollapsed ? (
                <PanelLeftOpen className="w-4 h-4" />
              ) : (
                <PanelLeftClose className="w-4 h-4" />
              )}
            </button>
          </div>

          {/* Company Scope Selector */}
          {!sidebarCollapsed && (
            <div className="px-3 py-3 border-b border-[var(--pf-rail-border)] space-y-1.5">
              <p className="text-[11px] font-medium text-[#97a7b7] px-1">
                Razón social
              </p>
              <div className="space-y-0.5">
                {(
                  [
                    ['ALL', 'Todas', companyCounts.ALL, 'bg-[#edf1f5]'],
                    ['INTERPROVINCIAL', 'Interprovincial', companyCounts.INTERPROVINCIAL, 'bg-[#e69422]'],
                    ['OTAPEYA', 'Otapeya', companyCounts.OTAPEYA, 'bg-[#5899cc]'],
                  ] as const
                ).map(([val, label, count, dotClass]) => {
                  const active = companyFilter === val;
                  return (
                    <button
                      key={val}
                      type="button"
                      onClick={() => {
                        setCompanyFilter(val);
                        setSelectedVehicleId(null);
                        setSelectedDriverId(null);
                      }}
                      className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-[4px] text-[13px] transition cursor-pointer ${
                        active
                          ? 'bg-[#edf1f5] text-[#0e151b] font-semibold'
                          : 'text-[#b7c5d3] hover:text-white hover:bg-white/6 font-medium'
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <span
                          className={`w-1.5 h-1.5 rounded-[1px] shrink-0 ${
                            active ? 'bg-[#0e151b]' : dotClass
                          }`}
                        />
                        <span className="truncate">{label}</span>
                      </span>
                      <span
                        className={`font-mono-tech text-xs ${
                          active ? 'text-[#0e151b]/80' : 'text-[#97a7b7]'
                        }`}
                      >
                        {count}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Primary Navigation */}
          <nav className="p-2.5 space-y-0.5 flex-1 overflow-y-auto">
            {!sidebarCollapsed && (
              <p className="text-[11px] font-medium text-[#97a7b7] px-2 pt-1 pb-1.5">
                Módulos
              </p>
            )}
            {navItems.map((item) => (
              <SidebarNavItem
                key={item.key}
                label={item.label}
                icon={item.icon}
                active={tab === item.key}
                collapsed={sidebarCollapsed}
                badge={item.badge}
                onClick={() => handleNavClick(item.key)}
              />
            ))}
          </nav>
        </div>

        {/* Bottom Operator Ledger & Sign Out */}
        <div className="border-t border-[var(--pf-rail-border)] p-2.5 space-y-1">
          {!sidebarCollapsed && (
            <div className="px-2.5 py-2 rounded-[4px] bg-[#141d26] border border-[var(--pf-rail-border)]">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-mono-tech text-[11px] font-medium text-[#32b986]">
                  <span className="w-1.5 h-1.5 rounded-[1px] bg-[#32b986]" />
                  En línea
                </span>
                <span className="font-mono-tech text-[11px] text-[#97a7b7]">Activo</span>
              </div>
              <p className="font-mono-tech text-[11px] text-[#b7c5d3] truncate mt-1">
                {session.user.email}
              </p>
            </div>
          )}
          <button
            type="button"
            onClick={() => supabase.auth.signOut()}
            title="Cerrar sesión"
            className={`w-full flex items-center ${
              sidebarCollapsed ? 'justify-center' : 'gap-2 px-2.5'
            } py-2 rounded-[4px] text-xs font-medium text-[#8a949e] hover:bg-white/6 hover:text-white transition cursor-pointer`}
          >
            <LogOut className="w-3.5 h-3.5 shrink-0" />
            {!sidebarCollapsed && <span>Cerrar sesión</span>}
          </button>
        </div>
      </aside>

      {/* Main Content Workspace */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Sticky Utility Header (48px, flush hairline-bounded) */}
        <header className="sticky top-0 z-30 h-12 bg-[#0e151b] md:bg-[var(--pf-surface)] text-[#edf1f5] md:text-[var(--pf-ink)] border-b border-[#212e3b] md:border-[var(--pf-border)] px-3 sm:px-5 lg:px-6 2xl:px-8 flex items-center justify-between gap-3">
          {/* Mobile Brand */}
          <div className="flex items-center gap-2 md:hidden shrink-0">
            <BrandMark size={26} />
            <h1 className="font-bold text-sm tracking-tight text-white">ProtoFlota</h1>
          </div>

          {/* Desktop Context Breadcrumb + Command Trigger */}
          <div className="hidden md:flex items-center gap-4 min-w-0">
            <div className="flex items-center gap-2 text-xs min-w-0">
              <span className="w-1.5 h-1.5 rounded-[1px] bg-[var(--pf-brand)] shrink-0" />
              <span className="font-semibold text-[var(--pf-ink)] truncate">{activeNavLabel}</span>
              <span className="text-[var(--pf-border-strong)]">/</span>
              <span
                className={`font-mono-tech text-[11px] truncate ${
                  companyFilter === 'ALL'
                    ? 'text-[var(--pf-ink-muted)]'
                    : 'text-[var(--pf-brand)] font-semibold'
                }`}
              >
                {companyScopeLabel}
              </span>
              {companyFilter !== 'ALL' && (
                <button
                  type="button"
                  onClick={() => {
                    setCompanyFilter('ALL');
                    setSelectedVehicleId(null);
                    setSelectedDriverId(null);
                  }}
                  title="Quitar filtro de empresa y ver toda la flota"
                  className="text-[11px] font-medium px-2 py-0.5 rounded-[2px] bg-[var(--pf-brand-soft)] text-[var(--pf-brand)] border border-[var(--pf-brand-border)] hover:opacity-80 transition cursor-pointer shrink-0"
                >
                  Ver todas ×
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              className="flex items-center gap-2.5 px-2.5 py-1.5 rounded-[4px] bg-[var(--pf-inset-subtle)] hover:bg-[var(--pf-inset)] border border-[var(--pf-border)] text-[var(--pf-ink-muted)] text-[13px] w-64 lg:w-72 transition cursor-pointer"
            >
              <Search className="w-3.5 h-3.5 shrink-0" />
              <span className="flex-1 text-left truncate">Buscar patente, chofer, OT...</span>
              <kbd className="font-mono-tech px-1.5 py-0.5 rounded-[3px] bg-[var(--pf-surface)] border border-[var(--pf-border)] text-[11px] font-medium text-[var(--pf-ink-secondary)]">
                Ctrl K
              </kbd>
            </button>
          </div>

          {/* Right Quick Actions */}
          <div className="flex items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              title="Buscar patente, chofer u OT"
              className="md:hidden p-1.5 rounded-[4px] bg-white/8 text-[#eef1f3] hover:bg-white/15"
            >
              <Search className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => setBulkEntityType(tab === 'fleet' ? 'TRACTOR' : 'DRIVER')}
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-[4px] bg-white/10 md:bg-[var(--pf-surface)] hover:bg-white/15 md:hover:bg-[var(--pf-inset-subtle)] border border-white/15 md:border-[var(--pf-border-strong)] text-white md:text-[var(--pf-ink)] text-xs font-semibold transition cursor-pointer"
              title="Carga Masiva Mensual (F.931 / Seguros)"
            >
              <Layers className="w-3.5 h-3.5 text-[#e69422] md:text-[var(--pf-brand)]" />
              <span className="hidden sm:inline">Carga Masiva</span>
              <span className="sm:hidden">Masiva</span>
            </button>

            <button
              type="button"
              onClick={() => setPdfModalSelection({})}
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-[4px] bg-[#e69422] md:bg-[var(--pf-ink)] hover:opacity-90 text-[#0e151b] md:text-[var(--pf-surface)] text-xs font-semibold transition cursor-pointer"
            >
              <FileStack className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Carpeta PDF</span>
              <span className="sm:hidden">PDF</span>
            </button>

            <span className="hidden md:block w-px h-5 bg-[var(--pf-border)] mx-0.5" />

            <button
              type="button"
              onClick={() => setDarkMode((d) => !d)}
              title={darkMode ? 'Cambiar a Modo Claro' : 'Cambiar a Modo Oscuro'}
              className="w-8 h-8 rounded-[4px] inline-flex items-center justify-center bg-white/8 md:bg-transparent text-amber-300 md:text-[var(--pf-ink-secondary)] hover:bg-white/15 md:hover:bg-[var(--pf-inset-subtle)] md:border md:border-transparent md:hover:border-[var(--pf-border)] transition cursor-pointer"
            >
              {darkMode ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={loadAllData}
              disabled={loadingData}
              title="Actualizar datos"
              className="hidden sm:inline-flex w-8 h-8 rounded-[4px] items-center justify-center bg-white/8 md:bg-transparent text-[#eef1f3] md:text-[var(--pf-ink-secondary)] hover:bg-white/15 md:hover:bg-[var(--pf-inset-subtle)] md:border md:border-transparent md:hover:border-[var(--pf-border)] transition cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingData ? 'animate-spin' : ''}`} />
            </button>

            <button
              type="button"
              onClick={() => handleNavClick('settings')}
              title="GPS y Reglas"
              className={`md:hidden w-8 h-8 rounded-[4px] inline-flex items-center justify-center ${
                tab === 'settings' ? 'bg-[#eef1f3] text-[#111416]' : 'bg-white/8 text-[#eef1f3]'
              }`}
            >
              <Radio className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Mobile Company Scope Strip */}
        <div className="md:hidden bg-[#141d26] px-3 py-1.5 grid grid-cols-3 gap-1 border-b border-[#212e3b]">
          {(
            [
              ['ALL', `Todas (${companyCounts.ALL})`],
              ['INTERPROVINCIAL', `Interprov. (${companyCounts.INTERPROVINCIAL})`],
              ['OTAPEYA', `Otapeya (${companyCounts.OTAPEYA})`],
            ] as const
          ).map(([val, label]) => {
            const active = companyFilter === val;
            return (
              <button
                key={val}
                type="button"
                onClick={() => {
                  setCompanyFilter(val);
                  setSelectedVehicleId(null);
                  setSelectedDriverId(null);
                }}
                className={`py-1.5 px-2 rounded-[3px] text-[11px] font-semibold transition ${
                  active
                    ? 'bg-[#eef1f3] text-[#111416]'
                    : 'text-[#9aa4ae] hover:text-white'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>

        {/* Workspace Container — Desktop-First Fluid Grid (1366 / 1440 / 1920px) */}
        <main className="flex-1 px-4 sm:px-5 lg:px-6 2xl:px-8 py-4 lg:py-5 pb-24 md:pb-8 max-w-[1780px] w-full mx-auto">
          <AnimatePresence mode="wait">
            <motion.div
              key={`${tab}-${companyFilter}`}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.12 }}
            >
              {tab === 'dashboard' && (
                <DashboardTab
                  vehicles={filteredVehicles}
                  drivers={filteredDrivers}
                  activeSets={filteredSets}
                  requirements={requirements}
                  documents={documents}
                  onNavigateVehicle={(id) => {
                    setSelectedVehicleId(id);
                    setTab('fleet');
                  }}
                  onNavigateDriver={(id) => {
                    setSelectedDriverId(id);
                    setTab('drivers');
                  }}
                  onJumpTab={(nextTab, filter) => {
                    if (nextTab === 'fleet') {
                      setFleetFilterHint(filter);
                      setSelectedVehicleId(null);
                      setTab('fleet');
                    } else {
                      setDriverFilterHint(filter);
                      setSelectedDriverId(null);
                      setTab('drivers');
                    }
                  }}
                  onOpenPdfBundle={(sel) => setPdfModalSelection(sel)}
                  onReload={loadAllData}
                />
              )}

              {tab === 'fleet' && (
                <FleetTab
                  key={`${companyFilter}-${fleetFilterHint || 'fleet-default'}`}
                  vehicles={filteredVehicles}
                  requirements={requirements}
                  documents={documents}
                  workOrders={workOrders}
                  userId={session.user.id}
                  defaultCompany={companyFilter === 'ALL' ? 'INTERPROVINCIAL' : companyFilter}
                  selectedVehicleId={selectedVehicleId}
                  initialStatusFilter={fleetFilterHint}
                  onSelectVehicle={setSelectedVehicleId}
                  onOpenPdfBundle={(sel) => setPdfModalSelection(sel)}
                  onOpenBulkUpload={(entity) => setBulkEntityType(entity)}
                  onReload={loadAllData}
                />
              )}

              {tab === 'drivers' && (
                <DriversTab
                  key={`${companyFilter}-${driverFilterHint || 'drivers-default'}`}
                  drivers={filteredDrivers}
                  requirements={requirements}
                  documents={documents}
                  whatsappLogs={whatsappLogs}
                  workOrders={workOrders}
                  userId={session.user.id}
                  defaultCompany={companyFilter === 'ALL' ? 'INTERPROVINCIAL' : companyFilter}
                  selectedDriverId={selectedDriverId}
                  initialFilter={driverFilterHint}
                  onSelectDriver={setSelectedDriverId}
                  onOpenPdfBundle={(sel) => setPdfModalSelection(sel)}
                  onOpenBulkUpload={() => setBulkEntityType('DRIVER')}
                  onReload={loadAllData}
                />
              )}

              {tab === 'orders' && (
                <WorkOrdersTab
                  workOrders={filteredOrders}
                  providers={otProviders}
                  vehicles={filteredVehicles}
                  drivers={filteredDrivers}
                  activeSets={activeSets}
                  allVehicles={vehicles}
                  allDrivers={drivers}
                  defaultCompany={companyFilter === 'ALL' ? 'INTERPROVINCIAL' : companyFilter}
                  userId={session.user.id}
                  userLabel={
                    (session.user.user_metadata?.full_name as string | undefined) ||
                    session.user.email?.split('@')[0] ||
                    'Administración'
                  }
                  initialDraft={pendingOtDraft}
                  onConsumeDraft={() => setPendingOtDraft(null)}
                  onReload={loadAllData}
                />
              )}

              {tab === 'reports' && (
                <ReportsIncidentsTab
                  incidents={filteredIncidents}
                  workOrders={filteredOrders}
                  allVehicles={vehicles}
                  allDrivers={drivers}
                  activeSets={activeSets}
                  defaultCompany={companyFilter === 'ALL' ? 'INTERPROVINCIAL' : companyFilter}
                  userId={session.user.id}
                  userLabel={
                    (session.user.user_metadata?.full_name as string | undefined) ||
                    session.user.email?.split('@')[0] ||
                    'Administración'
                  }
                  onCreateOtFromIncident={(draft) => {
                    setPendingOtDraft(draft);
                    setTab('orders');
                  }}
                  onNavigateVehicle={(id) => {
                    setSelectedVehicleId(id);
                    setTab('fleet');
                  }}
                  onReload={loadAllData}
                />
              )}

              {tab === 'settings' && (
                <SettingsGpsTab
                  vehicles={filteredVehicles}
                  requirements={requirements}
                  gpsIntegrations={gpsIntegrations}
                  onReload={loadAllData}
                />
              )}
            </motion.div>
          </AnimatePresence>
        </main>
      </div>

      {/* Mobile Bottom Navigation — Architectural Tab Rail */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-[var(--pf-surface)] border-t border-[var(--pf-border)] safe-bottom">
        <div className="grid grid-cols-5">
          {mobileNavItems.map((item) => {
            const Icon = item.icon;
            const active = tab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => handleNavClick(item.key)}
                className={`relative py-2.5 flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition ${
                  active ? 'text-[var(--pf-ink)] font-semibold' : 'text-[var(--pf-ink-muted)]'
                }`}
              >
                {active && (
                  <span className="absolute top-0 inset-x-3 h-[2px] bg-[var(--pf-brand)]" />
                )}
                <span className="relative">
                  <Icon className="w-[18px] h-[18px]" />
                  {item.badge && item.badge > 0 ? (
                    <span className="font-mono-tech absolute -top-1 -right-2 min-w-[15px] h-[15px] px-1 rounded-[2px] bg-[var(--pf-danger)] text-white text-[10px] font-semibold flex items-center justify-center">
                      {item.badge}
                    </span>
                  ) : null}
                </span>
                <span>{item.mobileLabel}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Global Ctrl+K Command Palette */}
      <CommandPalette
        open={paletteOpen}
        darkMode={darkMode}
        vehicles={vehicles}
        drivers={drivers}
        workOrders={workOrders}
        onClose={() => setPaletteOpen(false)}
        onSelectVehicle={(id) => {
          setSelectedVehicleId(id);
          setTab('fleet');
        }}
        onSelectDriver={(id) => {
          setSelectedDriverId(id);
          setTab('drivers');
        }}
        onGoOrders={() => handleNavClick('orders')}
        onGoReports={() => handleNavClick('reports')}
        onOpenPdf={() => setPdfModalSelection({})}
        onOpenBulk={() => setBulkEntityType(tab === 'fleet' ? 'TRACTOR' : 'DRIVER')}
        onToggleDark={() => setDarkMode((d) => !d)}
      />

      {pdfModalSelection !== null && (
        <PdfBundleModal
          drivers={drivers}
          vehicles={vehicles}
          activeSets={activeSets}
          requirements={requirements}
          documents={documents}
          initialSelection={pdfModalSelection}
          onClose={() => setPdfModalSelection(null)}
        />
      )}

      {bulkEntityType !== null && (
        <BulkUploadModal
          drivers={drivers}
          vehicles={vehicles}
          requirements={requirements}
          userId={session.user.id}
          initialEntityType={bulkEntityType}
          initialCompany={companyFilter}
          onClose={() => setBulkEntityType(null)}
          onSaved={loadAllData}
        />
      )}
    </div>
  );
}
