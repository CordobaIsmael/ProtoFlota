import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  BarChart3,
  ClipboardList,
  FileStack,
  Layers,
  Moon,
  Search,
  Sun,
  Truck,
  Users,
  X,
} from 'lucide-react';
import { companyLabel } from '../lib/compliance';
import type { Driver, Vehicle, WorkOrder } from '../types/fleet';
import { MetaTag } from './ui';

interface CommandPaletteProps {
  open: boolean;
  darkMode: boolean;
  vehicles: Vehicle[];
  drivers: Driver[];
  workOrders: WorkOrder[];
  onClose: () => void;
  onSelectVehicle: (id: string) => void;
  onSelectDriver: (id: string) => void;
  onGoOrders: () => void;
  onGoReports: () => void;
  onOpenPdf: () => void;
  onOpenBulk: () => void;
  onToggleDark: () => void;
}

interface PaletteItem {
  id: string;
  group: 'Acciones' | 'Flota' | 'Choferes' | 'Órdenes (OT)';
  title: string;
  subtitle: string;
  icon: typeof Truck;
  onRun: () => void;
}

export function CommandPalette({
  open,
  darkMode,
  vehicles,
  drivers,
  workOrders,
  onClose,
  onSelectVehicle,
  onSelectDriver,
  onGoOrders,
  onGoReports,
  onOpenPdf,
  onOpenBulk,
  onToggleDark,
}: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIdx(0);
      setTimeout(() => inputRef.current?.focus(), 40);
    }
  }, [open]);

  const results = useMemo<PaletteItem[]>(() => {
    const q = query.trim().toLowerCase();

    const quickActions: PaletteItem[] = [
      {
        id: 'act-pdf',
        group: 'Acciones',
        title: 'Armar Carpeta PDF Unificada',
        subtitle: 'Unir fotos y PDFs de Chofer + Tractor/Chasis + Semi',
        icon: FileStack,
        onRun: () => {
          onClose();
          onOpenPdf();
        },
      },
      {
        id: 'act-bulk',
        group: 'Acciones',
        title: 'Carga Masiva Mensual (F.931 / Seguros)',
        subtitle: 'Subir 1 PDF y aplicar a múltiples choferes o unidades',
        icon: Layers,
        onRun: () => {
          onClose();
          onOpenBulk();
        },
      },
      {
        id: 'act-ot',
        group: 'Acciones',
        title: 'Ir a Órdenes de Trabajo y Gasoil',
        subtitle: 'Emitir OT oficial, cargar facturas QR o ver proveedores',
        icon: ClipboardList,
        onRun: () => {
          onClose();
          onGoOrders();
        },
      },
      {
        id: 'act-reports',
        group: 'Acciones',
        title: 'Ver Reportes e Incidentes de Flota',
        subtitle: 'Gráficos de 12 meses, gastos por patente y exportar Excel',
        icon: BarChart3,
        onRun: () => {
          onClose();
          onGoReports();
        },
      },
      {
        id: 'act-theme',
        group: 'Acciones',
        title: darkMode ? 'Cambiar a Modo Claro' : 'Cambiar a Modo Oscuro',
        subtitle: 'Alternar apariencia de toda la plataforma',
        icon: darkMode ? Sun : Moon,
        onRun: () => {
          onToggleDark();
          onClose();
        },
      },
    ];

    const filteredActions = q
      ? quickActions.filter((a) => `${a.title} ${a.subtitle}`.toLowerCase().includes(q))
      : quickActions;

    const matchedVehicles: PaletteItem[] = vehicles
      .filter((v) => v.status !== 'BAJA')
      .filter((v) => {
        if (!q) return false;
        return `${v.plate} ${v.internal_code ?? ''} ${v.brand ?? ''} ${v.model ?? ''} ${v.gps_provider} ${companyLabel(v.company)}`
          .toLowerCase()
          .includes(q);
      })
      .slice(0, 8)
      .map((v) => ({
        id: `veh-${v.id}`,
        group: 'Flota',
        title: `${v.plate}${v.internal_code ? ` (${v.internal_code})` : ''}`,
        subtitle: `${v.asset_type} · ${companyLabel(v.company)} · ${[v.brand, v.model].filter(Boolean).join(' ') || 'Sin modelo'} · GPS ${v.gps_provider}`,
        icon: Truck,
        onRun: () => {
          onClose();
          onSelectVehicle(v.id);
        },
      }));

    const matchedDrivers: PaletteItem[] = drivers
      .filter((d) => d.onboarding_status !== 'BAJA')
      .filter((d) => {
        if (!q) return false;
        return `${d.full_name} ${d.dni} ${companyLabel(d.company)} ${d.employment_type}`
          .toLowerCase()
          .includes(q);
      })
      .slice(0, 8)
      .map((d) => ({
        id: `drv-${d.id}`,
        group: 'Choferes',
        title: d.full_name,
        subtitle: `${companyLabel(d.company)} · DNI ${d.dni} · ${d.employment_type}`,
        icon: Users,
        onRun: () => {
          onClose();
          onSelectDriver(d.id);
        },
      }));

    const matchedOts: PaletteItem[] = workOrders
      .filter((ot) => {
        if (!q) return false;
        return `${ot.ot_number} ${ot.provider_name} ${ot.vehicle_plate ?? ''} ${ot.driver_name ?? ''} ${ot.tasks}`
          .toLowerCase()
          .includes(q);
      })
      .slice(0, 5)
      .map((ot) => ({
        id: `ot-${ot.id}`,
        group: 'Órdenes (OT)',
        title: `${ot.ot_type === 'GASOIL' ? 'OT Gasoil' : 'OT'} N° ${ot.ot_number} — ${ot.provider_name}`,
        subtitle: `${companyLabel(ot.company)} · ${ot.vehicle_plate || 'Sin patente'} · ${ot.tasks.slice(0, 55)}`,
        icon: ClipboardList,
        onRun: () => {
          onClose();
          onGoOrders();
        },
      }));

    return [...matchedVehicles, ...matchedDrivers, ...matchedOts, ...filteredActions];
  }, [
    query,
    vehicles,
    drivers,
    workOrders,
    darkMode,
    onClose,
    onOpenPdf,
    onOpenBulk,
    onGoOrders,
    onGoReports,
    onSelectVehicle,
    onSelectDriver,
    onToggleDark,
  ]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIdx((i) => Math.min(results.length - 1, i + 1));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIdx((i) => Math.max(0, i - 1));
      } else if (e.key === 'Enter' && results[activeIdx]) {
        e.preventDefault();
        results[activeIdx].onRun();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, results, activeIdx, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.12 }}
          onClick={onClose}
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-[2px] flex items-start justify-center pt-[10vh] px-3"
        >
          <motion.div
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.12 }}
            onClick={(e) => e.stopPropagation()}
            style={{ boxShadow: 'var(--pf-shadow-modal)' }}
            className="w-full max-w-xl bg-[var(--pf-surface)] rounded-[6px] border border-[var(--pf-border-strong)] overflow-hidden"
          >
            <div className="flex items-center gap-3 px-4 py-3 border-b border-[var(--pf-border)]">
              <Search className="w-4 h-4 text-[var(--pf-accent)] shrink-0" />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Buscar patente (ej. AF579SS), chofer, N° OT o acción..."
                className="flex-1 bg-transparent border-none shadow-none focus:shadow-none outline-none text-sm font-medium text-[var(--pf-ink)] placeholder:text-[var(--pf-ink-faint)]"
              />
              <button
                type="button"
                onClick={onClose}
                className="p-1 rounded-[4px] hover:bg-[var(--pf-inset)] text-[var(--pf-ink-muted)] hover:text-[var(--pf-ink)] transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="max-h-[55vh] overflow-y-auto divide-y divide-[var(--pf-divider)]">
              {results.length === 0 ? (
                <p className="py-10 text-center text-xs text-[var(--pf-ink-muted)]">
                  No se encontraron resultados para "{query}".
                </p>
              ) : (
                results.map((item, idx) => {
                  const Icon = item.icon;
                  const active = idx === activeIdx;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onMouseEnter={() => setActiveIdx(idx)}
                      onClick={item.onRun}
                      className={`relative w-full text-left px-4 py-2.5 flex items-center gap-3 transition cursor-pointer ${
                        active
                          ? 'bg-[var(--pf-inset-subtle)] text-[var(--pf-ink)]'
                          : 'bg-[var(--pf-surface)] hover:bg-[var(--pf-surface-hover)] text-[var(--pf-ink-secondary)]'
                      }`}
                    >
                      {active && (
                        <span className="absolute left-0 top-0 bottom-0 w-[3px] bg-[var(--pf-accent)]" />
                      )}
                      <div
                        className={`w-8 h-8 rounded-[4px] border flex items-center justify-center shrink-0 ${
                          active
                            ? 'bg-[var(--pf-ink)] text-[var(--pf-surface)] border-[var(--pf-ink)]'
                            : 'bg-[var(--pf-inset-subtle)] text-[var(--pf-ink-muted)] border-[var(--pf-border)]'
                        }`}
                      >
                        <Icon className="w-4 h-4" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-xs sm:text-[13px] text-[var(--pf-ink)] truncate">
                            {item.title}
                          </span>
                          <MetaTag>{item.group}</MetaTag>
                        </div>
                        <p className="text-[11px] text-[var(--pf-ink-muted)] truncate mt-0.5">
                          {item.subtitle}
                        </p>
                      </div>
                    </button>
                  );
                })
              )}
            </div>

            <div className="px-4 py-2 bg-[var(--pf-inset-subtle)] border-t border-[var(--pf-border)] flex items-center justify-between font-mono-tech text-[10px] text-[var(--pf-ink-muted)]">
              <span>↑↓ navegar · ↵ ejecutar · esc cerrar</span>
              <span className="uppercase tracking-wider text-[var(--pf-accent)] font-semibold">
                Comando Rápido
              </span>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
