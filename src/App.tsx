import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { Session } from '@supabase/supabase-js';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertCircle,
  BarChart3,
  CheckCircle2,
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
      <div className="min-h-screen bg-[#0b1110] flex items-center justify-center text-emerald-300 text-sm font-semibold">
        Verificando acceso a ProtoFlota...
      </div>
    );
  }

  if (!session) {
    return <AuthScreen />;
  }

  if (recoveryMode) {
    return (
      <div className="min-h-screen bg-[#16342c] flex items-center justify-center p-4">
        <div className="w-full max-w-md bg-[#fffdf9] rounded-3xl shadow-2xl border border-[#e4dac7] p-6 space-y-4">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-[#16342c] text-[#f5efe4] flex items-center justify-center shrink-0">
              <KeyRound className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-extrabold text-slate-900">Definir Nueva Contraseña</h2>
              <p className="text-xs text-slate-500">Usá al menos 12 caracteres únicos.</p>
            </div>
          </div>

          {passwordError && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{passwordError}</span>
            </div>
          )}

          {passwordOk && (
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>Contraseña actualizada correctamente. Ingresando...</span>
            </div>
          )}

          <form onSubmit={handleUpdateRecoveredPassword} className="space-y-3">
            <div>
              <label className="block text-xs font-semibold text-slate-600 uppercase mb-1">
                Nueva contraseña (mín. 12 caracteres)
              </label>
              <input
                type="password"
                required
                minLength={12}
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 uppercase mb-1">
                Repetir contraseña
              </label>
              <input
                type="password"
                required
                minLength={12}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm"
              />
            </div>
            <button
              type="submit"
              disabled={savingPassword}
              className="w-full py-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold disabled:opacity-60"
            >
              {savingPassword ? 'Guardando...' : 'Guardar nueva contraseña'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  if (!isAuthorizedAdmin) {
    return (
      <div className="min-h-screen bg-[#16342c] flex items-center justify-center p-4">
        <div className="w-full max-w-md bg-[#fffdf9] rounded-3xl shadow-2xl border border-[#e4dac7] p-6 text-center space-y-4">
          <div className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-amber-100 text-amber-700 mx-auto">
            <ShieldAlert className="w-7 h-7" />
          </div>
          <div>
            <h2 className="text-lg font-extrabold text-slate-900">Acceso Pendiente de Autorización</h2>
            <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">
              La cuenta <strong>{session.user.email}</strong> todavía no fue habilitada por Dirección para operar en ProtoFlota.
            </p>
          </div>
          <button
            type="button"
            onClick={() => supabase.auth.signOut()}
            className="w-full py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold inline-flex items-center justify-center gap-2"
          >
            <LogOut className="w-4 h-4" />
            Cerrar sesión
          </button>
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

  return (
    <div className="min-h-screen bg-[#f5efe4] dark:bg-[#0b1110] flex flex-col md:flex-row transition-colors duration-200">
      {/* Desktop Collapsible Sidebar — 30% Balsam Green + Brioche Cream active pills + Roma Tomato alerts */}
      <motion.aside
        animate={{ width: sidebarCollapsed ? 78 : 256 }}
        transition={{ type: 'spring', stiffness: 380, damping: 34 }}
        className="hidden md:flex bg-[#16342c] dark:bg-[#0d1514] text-[#f5efe4] flex-col justify-between p-3 sticky top-0 h-screen shrink-0 border-r border-white/10 overflow-hidden"
      >
        <div className="space-y-5">
          {/* Brand + Collapse Toggle */}
          <div className="flex items-center justify-between gap-2 px-1 pt-1">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="relative w-10 h-10 rounded-full bg-[#f5efe4]/15 border border-[#f5efe4]/25 flex items-center justify-center shrink-0">
                <Truck className="w-5 h-5 text-[#f5efe4]" />
                <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-[#cf432e] ring-2 ring-[#16342c]" />
              </div>
              {!sidebarCollapsed && (
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  className="min-w-0"
                >
                  <h1 className="font-extrabold text-base tracking-tight truncate text-[#fffdf9]">
                    ProtoFlota
                  </h1>
                  <p className="text-[11px] text-[#f5efe4]/65 truncate">
                    Interprovincial · Otapeya
                  </p>
                </motion.div>
              )}
            </div>
            <button
              type="button"
              onClick={() => setSidebarCollapsed((c) => !c)}
              title={sidebarCollapsed ? 'Expandir menú [' : 'Colapsar menú ['}
              className="p-1.5 rounded-xl text-[#f5efe4]/70 hover:text-white hover:bg-white/10 transition shrink-0"
            >
              {sidebarCollapsed ? (
                <PanelLeftOpen className="w-4 h-4" />
              ) : (
                <PanelLeftClose className="w-4 h-4" />
              )}
            </button>
          </div>

          {/* Animated Company Switcher */}
          {!sidebarCollapsed && (
            <div className="px-1 space-y-1.5">
              <p className="text-[10px] font-bold text-[#f5efe4]/50 uppercase tracking-wider px-2">
                Empresa
              </p>
              <div className="grid grid-cols-1 gap-1 bg-black/20 p-1 rounded-2xl">
                {(
                  [
                    ['ALL', `Todas (${companyCounts.ALL})`],
                    ['INTERPROVINCIAL', `Interprovincial (${companyCounts.INTERPROVINCIAL})`],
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
                      className={`relative w-full text-left px-3 py-1.5 rounded-xl text-xs font-bold transition ${
                        active ? 'text-[#16342c]' : 'text-[#f5efe4]/75 hover:text-white'
                      }`}
                    >
                      {active && (
                        <motion.div
                          layoutId="company-pill"
                          transition={{ type: 'spring', stiffness: 450, damping: 34 }}
                          className={`absolute inset-0 rounded-xl ${
                            val === 'OTAPEYA' ? 'bg-[#e8def8]' : 'bg-[#f5efe4]'
                          }`}
                        />
                      )}
                      <span className="relative z-10">{label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Animated Sidebar Nav with Sliding Brioche Cream Pill */}
          <nav className="space-y-1">
            {!sidebarCollapsed && (
              <p className="text-[10px] font-bold text-[#f5efe4]/50 uppercase tracking-wider px-3 pb-1">
                Menú Principal
              </p>
            )}
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = tab === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => handleNavClick(item.key)}
                  title={sidebarCollapsed ? item.label : undefined}
                  className={`relative w-full flex items-center ${
                    sidebarCollapsed ? 'justify-center px-0' : 'justify-between px-3.5'
                  } py-2.5 rounded-full text-sm font-semibold transition-colors ${
                    active
                      ? 'text-[#16342c] font-extrabold'
                      : 'text-[#f5efe4]/80 hover:text-white hover:bg-white/10'
                  }`}
                >
                  {active && (
                    <motion.div
                      layoutId="sidebar-active-pill"
                      transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                      className="absolute inset-0 rounded-full bg-[#f5efe4] shadow-xs"
                    />
                  )}
                  <span className="relative z-10 flex items-center gap-3 min-w-0">
                    <span className="relative">
                      <Icon className="w-4 h-4 shrink-0" />
                      {sidebarCollapsed && item.badge && item.badge > 0 ? (
                        <span className="absolute -top-1 -right-1 w-2 h-2 rounded-full bg-[#cf432e]" />
                      ) : null}
                    </span>
                    {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
                  </span>

                  {!sidebarCollapsed && item.badge && item.badge > 0 ? (
                    <span
                      className={`relative z-10 px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                        active
                          ? 'bg-[#cf432e] text-white'
                          : 'bg-[#cf432e]/90 text-white'
                      }`}
                    >
                      {item.badge}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Bottom Status & Sign Out */}
        <div className="pt-3 border-t border-white/15 space-y-2">
          {!sidebarCollapsed && (
            <div className="px-3 py-2 rounded-2xl bg-black/20 border border-white/10 flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-emerald-400 shrink-0 animate-pulse" />
              <div className="min-w-0">
                <p className="text-[11px] font-bold text-[#f5efe4] truncate">Supabase Online</p>
                <p className="text-[10px] text-[#f5efe4]/60 truncate">{session.user.email}</p>
              </div>
            </div>
          )}
          <button
            type="button"
            onClick={() => supabase.auth.signOut()}
            title="Cerrar sesión"
            className={`w-full flex items-center ${
              sidebarCollapsed ? 'justify-center' : 'gap-2 px-3'
            } py-2 rounded-full text-xs font-semibold text-[#f5efe4]/70 hover:bg-white/10 hover:text-white transition`}
          >
            <LogOut className="w-4 h-4 shrink-0" />
            {!sidebarCollapsed && <span>Cerrar sesión</span>}
          </button>
        </div>
      </motion.aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Sticky Top Bar */}
        <header className="sticky top-0 z-30 bg-[#16342c] md:bg-[#fffdf9]/90 dark:md:bg-[#131c1a]/90 md:backdrop-blur-md text-[#f5efe4] md:text-[#162d26] border-b border-white/10 md:border-[#e4dac7] px-3 sm:px-5 py-2.5 flex items-center justify-between gap-2 transition-colors">
          {/* Mobile Brand */}
          <div className="flex items-center gap-2 md:hidden shrink-0">
            <div className="relative w-8 h-8 rounded-full bg-[#f5efe4]/15 border border-[#f5efe4]/25 flex items-center justify-center">
              <Truck className="w-4 h-4 text-[#f5efe4]" />
              <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-[#cf432e]" />
            </div>
            <h1 className="font-extrabold text-sm tracking-tight text-[#fffdf9]">ProtoFlota</h1>
          </div>

          {/* Desktop Search Pill (Ctrl+K) */}
          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            className="hidden md:flex items-center gap-2.5 px-3.5 py-2 rounded-full bg-[#f5efe4] hover:bg-[#efe7d8] border border-[#e4dac7] text-[#5a6c65] text-xs font-semibold w-72 transition"
          >
            <Search className="w-3.5 h-3.5 text-[#5a6c65]" />
            <span className="flex-1 text-left">Buscar patente, chofer, OT...</span>
            <kbd className="px-1.5 py-0.5 rounded-md bg-[#fffdf9] border border-[#e4dac7] text-[10px] font-bold text-[#16342c]">
              Ctrl K
            </kbd>
          </button>

          {/* Right Quick Actions */}
          <div className="flex items-center gap-1.5 sm:gap-2">
            {/* Mobile Quick Search Button */}
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              title="Buscar patente, chofer u OT"
              className="md:hidden p-2 rounded-full bg-white/10 text-[#f5efe4] hover:bg-white/20"
            >
              <Search className="w-4 h-4" />
            </button>

            <motion.button
              whileTap={{ scale: 0.96 }}
              type="button"
              onClick={() => setBulkEntityType(tab === 'fleet' ? 'TRACTOR' : 'DRIVER')}
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3.5 py-1.5 rounded-full bg-[#efe7d8] hover:bg-[#e4dac7] border border-[#d6c9b2] text-[#16342c] text-xs font-extrabold transition"
              title="Carga Masiva Mensual (F.931 / Seguros)"
            >
              <Layers className="w-3.5 h-3.5 text-[#1d4439]" />
              <span className="hidden sm:inline">Carga Masiva</span>
              <span className="sm:hidden">Masiva</span>
            </motion.button>

            <motion.button
              whileTap={{ scale: 0.96 }}
              type="button"
              onClick={() => setPdfModalSelection({})}
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3.5 py-1.5 rounded-full bg-[#1d4439] hover:bg-[#16342c] text-[#fffdf9] border border-white/15 md:border-transparent text-xs font-extrabold transition"
            >
              <FileStack className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Carpeta PDF</span>
              <span className="sm:hidden">PDF</span>
            </motion.button>

            {/* Light / Dark Mode Switch */}
            <motion.button
              whileTap={{ scale: 0.92 }}
              type="button"
              onClick={() => setDarkMode((d) => !d)}
              title={darkMode ? 'Cambiar a Brioche & Balsam (Claro)' : 'Cambiar a Modo Oscuro'}
              className="p-2 rounded-full bg-white/10 md:bg-[#f5efe4] text-amber-300 md:text-[#16342c] hover:bg-white/20 md:hover:bg-[#efe7d8] border border-transparent md:border-[#e4dac7] transition"
            >
              {darkMode ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4" />}
            </motion.button>

            <button
              type="button"
              onClick={loadAllData}
              disabled={loadingData}
              title="Actualizar datos"
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/10 md:bg-[#f5efe4] text-[#f5efe4] md:text-[#16342c] hover:bg-white/20 md:hover:bg-[#efe7d8] border border-transparent md:border-[#e4dac7] text-xs font-semibold transition"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingData ? 'animate-spin' : ''}`} />
            </button>

            <button
              type="button"
              onClick={() => handleNavClick('settings')}
              title="GPS y Reglas"
              className={`md:hidden p-2 rounded-full ${
                tab === 'settings' ? 'bg-[#f5efe4] text-[#16342c]' : 'bg-white/10 text-[#f5efe4]'
              }`}
            >
              <Radio className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Mobile Animated Company Filter Strip */}
        <div className="md:hidden bg-[#16342c] px-3 py-2 flex gap-1.5 border-b border-white/10">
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
                className={`relative flex-1 py-1.5 px-2 rounded-full text-[11px] font-extrabold transition ${
                  active ? 'text-[#16342c]' : 'text-[#f5efe4]/80'
                }`}
              >
                {active && (
                  <motion.div
                    layoutId="mobile-company-pill"
                    transition={{ type: 'spring', stiffness: 450, damping: 34 }}
                    className={`absolute inset-0 rounded-full ${
                      val === 'OTAPEYA' ? 'bg-[#e8def8]' : 'bg-[#f5efe4]'
                    }`}
                  />
                )}
                <span className="relative z-10">{label}</span>
              </button>
            );
          })}
        </div>

        {/* Animated Page Container */}
        <main className="flex-1 p-4 pb-24 md:pb-8 max-w-5xl w-full mx-auto">
          <AnimatePresence mode="wait">
            <motion.div
              key={`${tab}-${companyFilter}`}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.17, ease: 'easeOut' }}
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

      {/* Mobile Bottom Navigation with Sliding Active Pill */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-[#fffdf9] dark:bg-[#131c1a] border-t border-[#e4dac7] safe-bottom shadow-lg">
        <div className="grid grid-cols-5 px-1 py-1">
          {mobileNavItems.map((item) => {
            const Icon = item.icon;
            const active = tab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => handleNavClick(item.key)}
                className={`relative py-2 flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold transition ${
                  active ? 'text-[#16342c] dark:text-emerald-300' : 'text-slate-500'
                }`}
              >
                {active && (
                  <motion.div
                    layoutId="mobile-bottom-pill"
                    transition={{ type: 'spring', stiffness: 450, damping: 32 }}
                    className="absolute inset-x-1.5 inset-y-0.5 rounded-2xl bg-[#16342c]/12 dark:bg-emerald-500/15"
                  />
                )}
                <span className="relative z-10">
                  <Icon className="w-5 h-5" />
                  {item.badge && item.badge > 0 ? (
                    <span className="absolute -top-1 -right-1.5 min-w-[14px] h-[14px] px-0.5 rounded-full bg-[#cf432e] text-white text-[9px] font-extrabold flex items-center justify-center">
                      {item.badge}
                    </span>
                  ) : null}
                </span>
                <span className="relative z-10">{item.mobileLabel}</span>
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
