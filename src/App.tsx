import { useCallback, useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import {
  BarChart3,
  ClipboardList,
  FileStack,
  Layers,
  LayoutDashboard,
  LogOut,
  Radio,
  RefreshCw,
  Truck,
  Users,
} from 'lucide-react';
import { AuthScreen } from './components/AuthScreen';
import { BulkUploadModal } from './components/BulkUploadModal';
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
  Vehicle,
  WhatsAppLog,
  WorkOrder,
} from './types/fleet';

type TabKey = 'dashboard' | 'fleet' | 'drivers' | 'orders' | 'reports' | 'settings';

export function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [authReady, setAuthReady] = useState(false);

  const [tab, setTab] = useState<TabKey>('dashboard');
  const [companyFilter, setCompanyFilter] = useState<'ALL' | CompanyName>('ALL');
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

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setAuthReady(true);
    });

    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
    });

    return () => listener.subscription.unsubscribe();
  }, []);

  const loadAllData = useCallback(async () => {
    if (!session) return;
    setLoadingData(true);
    try {
      const [vRes, dRes, sRes, rRes, docRes, waRes, gpsRes, otRes, provRes, incRes] = await Promise.all([
        supabase.from('vehicles').select('*').order('plate', { ascending: true }),
        supabase.from('drivers').select('*').order('full_name', { ascending: true }),
        supabase.from('active_sets').select('*').order('created_at', { ascending: false }),
        supabase.from('document_requirements').select('*').order('sort_order', { ascending: true }),
        supabase.from('compliance_documents').select('*'),
        supabase.from('whatsapp_logs').select('*').order('sent_at', { ascending: false }).limit(100),
        supabase.from('gps_integrations').select('*').order('provider', { ascending: true }),
        supabase.from('work_orders').select('*').order('issue_date', { ascending: false }).order('ot_number', { ascending: false }),
        supabase.from('ot_providers').select('*').order('name', { ascending: true }),
        supabase.from('fleet_incidents').select('*').order('incident_date', { ascending: false }).order('incident_number', { ascending: false }),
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
  }, [session]);

  useEffect(() => {
    if (session) {
      loadAllData();
    }
  }, [session, loadAllData]);

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-900 flex items-center justify-center text-white text-sm">
        Cargando ProtoFlota...
      </div>
    );
  }

  if (!session) {
    return <AuthScreen />;
  }

  const navItems: { key: TabKey; label: string; mobileLabel: string; icon: typeof LayoutDashboard }[] = [
    { key: 'dashboard', label: 'Tablero', mobileLabel: 'Tablero', icon: LayoutDashboard },
    { key: 'fleet', label: 'Flota', mobileLabel: 'Flota', icon: Truck },
    { key: 'drivers', label: 'Choferes', mobileLabel: 'Choferes', icon: Users },
    { key: 'orders', label: 'Órdenes (OT)', mobileLabel: 'Órdenes', icon: ClipboardList },
    { key: 'reports', label: 'Reportes e Incidentes', mobileLabel: 'Reportes', icon: BarChart3 },
    { key: 'settings', label: 'GPS y Reglas', mobileLabel: 'GPS', icon: Radio },
  ];
  const mobileNavItems = navItems.filter((n) => n.key !== 'settings');

  function handleNavClick(next: TabKey) {
    setTab(next);
    setSelectedVehicleId(null);
    setSelectedDriverId(null);
    setFleetFilterHint(undefined);
    setDriverFilterHint(undefined);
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

  const companyCounts = {
    ALL: vehicles.filter((v) => v.status !== 'BAJA').length,
    INTERPROVINCIAL: vehicles.filter((v) => v.status !== 'BAJA' && v.company === 'INTERPROVINCIAL').length,
    OTAPEYA: vehicles.filter((v) => v.status !== 'BAJA' && v.company === 'OTAPEYA').length,
  };

  return (
    <div className="min-h-screen bg-slate-100 flex flex-col md:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex md:w-64 bg-slate-950 text-white flex-col justify-between p-4 sticky top-0 h-screen shrink-0">
        <div className="space-y-6">
          <div className="flex items-center gap-3 px-2 pt-1">
            <div className="w-10 h-10 rounded-xl bg-sky-500/20 border border-sky-400/30 flex items-center justify-center">
              <Truck className="w-5 h-5 text-sky-400" />
            </div>
            <div>
              <h1 className="font-extrabold text-base tracking-tight">ProtoFlota</h1>
              <p className="text-[11px] text-slate-400">Interprovincial · Otapeya</p>
            </div>
          </div>

          {/* Company Switcher in Sidebar */}
          <div className="px-1 space-y-1.5">
            <p className="text-[10px] font-bold text-slate-500 uppercase px-2">Empresa</p>
            <div className="grid grid-cols-1 gap-1">
              {(
                [
                  ['ALL', `Todas (${companyCounts.ALL})`],
                  ['INTERPROVINCIAL', `Interprovincial (${companyCounts.INTERPROVINCIAL})`],
                  ['OTAPEYA', `Otapeya (${companyCounts.OTAPEYA})`],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => {
                    setCompanyFilter(val);
                    setSelectedVehicleId(null);
                    setSelectedDriverId(null);
                  }}
                  className={`w-full text-left px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                    companyFilter === val
                      ? val === 'OTAPEYA'
                        ? 'bg-violet-500 text-white'
                        : 'bg-slate-800 text-sky-300 border border-sky-500/40'
                      : 'text-slate-400 hover:bg-slate-900 hover:text-slate-200'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <nav className="space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = tab === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => handleNavClick(item.key)}
                  className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-semibold transition ${
                    active
                      ? 'bg-sky-500 text-slate-950 font-bold'
                      : 'text-slate-300 hover:bg-slate-800/80 hover:text-white'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  {item.label}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="pt-4 border-t border-slate-800 space-y-2">
          <p className="text-xs text-slate-400 truncate px-2">{session.user.email}</p>
          <button
            type="button"
            onClick={() => supabase.auth.signOut()}
            className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold text-slate-300 hover:bg-slate-800 hover:text-white transition"
          >
            <LogOut className="w-4 h-4" />
            Cerrar sesión
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="sticky top-0 z-30 bg-slate-950 md:bg-white text-white md:text-slate-900 border-b border-slate-800 md:border-slate-200 px-4 py-3 flex items-center justify-between">
          <div className="flex items-center gap-2.5 md:hidden">
            <div className="w-8 h-8 rounded-lg bg-sky-500/20 border border-sky-400/30 flex items-center justify-center">
              <Truck className="w-4 h-4 text-sky-400" />
            </div>
            <div>
              <h1 className="font-extrabold text-sm leading-tight">ProtoFlota</h1>
              <p className="text-[10px] text-slate-400">Control de Flota &amp; Papeles</p>
            </div>
          </div>

          <div className="hidden md:block">
            <h2 className="font-extrabold text-base text-slate-900">
              {navItems.find((n) => n.key === tab)?.label}
            </h2>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={() => setBulkEntityType(tab === 'fleet' ? 'TRACTOR' : 'DRIVER')}
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-extrabold transition"
              title="Carga Masiva Mensual (F.931 / Seguros)"
            >
              <Layers className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Carga Masiva</span>
              <span className="sm:hidden">Masiva</span>
            </button>
            <button
              type="button"
              onClick={() => setPdfModalSelection({})}
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-extrabold transition"
            >
              <FileStack className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Carpeta PDF</span>
              <span className="sm:hidden">PDF</span>
            </button>
            <button
              type="button"
              onClick={loadAllData}
              disabled={loadingData}
              title="Actualizar datos"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-800 md:bg-slate-100 text-slate-200 md:text-slate-700 hover:bg-slate-700 md:hover:bg-slate-200 text-xs font-semibold"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingData ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Actualizar</span>
            </button>
            <button
              type="button"
              onClick={() => handleNavClick('settings')}
              title="GPS y Reglas"
              className={`md:hidden p-2 rounded-xl ${
                tab === 'settings' ? 'bg-sky-500 text-slate-950' : 'bg-slate-800 text-slate-300'
              }`}
            >
              <Radio className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => supabase.auth.signOut()}
              title="Cerrar sesión"
              className="md:hidden p-2 rounded-xl bg-slate-800 text-slate-300 hover:text-white"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Mobile Company Filter Strip */}
        <div className="md:hidden bg-slate-900 px-3 py-2 flex gap-1.5 border-b border-slate-800">
          {(
            [
              ['ALL', `Todas (${companyCounts.ALL})`],
              ['INTERPROVINCIAL', `Interprov. (${companyCounts.INTERPROVINCIAL})`],
              ['OTAPEYA', `Otapeya (${companyCounts.OTAPEYA})`],
            ] as const
          ).map(([val, label]) => (
            <button
              key={val}
              type="button"
              onClick={() => {
                setCompanyFilter(val);
                setSelectedVehicleId(null);
                setSelectedDriverId(null);
              }}
              className={`flex-1 py-1.5 px-2 rounded-lg text-[11px] font-bold transition ${
                companyFilter === val
                  ? val === 'OTAPEYA'
                    ? 'bg-violet-500 text-white'
                    : 'bg-sky-500 text-slate-950'
                  : 'bg-slate-800 text-slate-300'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <main className="flex-1 p-4 pb-24 md:pb-8 max-w-5xl w-full mx-auto">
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
        </main>
      </div>

      {/* Mobile Bottom Navigation */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-white border-t border-slate-200 safe-bottom shadow-lg">
        <div className="grid grid-cols-5">
          {mobileNavItems.map((item) => {
            const Icon = item.icon;
            const active = tab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => handleNavClick(item.key)}
                className={`py-2.5 flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold transition ${
                  active ? 'text-sky-600' : 'text-slate-500'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span>{item.mobileLabel}</span>
              </button>
            );
          })}
        </div>
      </nav>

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
