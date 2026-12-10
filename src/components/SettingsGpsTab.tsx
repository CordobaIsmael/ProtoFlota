import { useState, type FormEvent } from 'react';
import {
  Check,
  Copy,
  Plus,
  Radio,
  Save,
  Sliders,
} from 'lucide-react';
import { copyToClipboard, friendlyDbError } from '../lib/compliance';
import { supabase } from '../lib/supabase';
import type {
  DocumentRequirement,
  EntityType,
  GpsIntegration,
  Responsibility,
  Vehicle,
} from '../types/fleet';
import {
  AlertBanner,
  Button,
  Field,
  MetaTag,
  Modal,
  ModalFooter,
  PageHeader,
  SectionHeader,
  SelectInput,
  StatusBadge,
  TabBar,
  TextArea,
  TextInput,
} from './ui';

interface SettingsGpsTabProps {
  vehicles: Vehicle[];
  requirements: DocumentRequirement[];
  gpsIntegrations: GpsIntegration[];
  onReload: () => Promise<void>;
}

const PROVIDER_REQUEST_TEMPLATE = `Hola! Somos clientes corporativos con flota activa y estamos unificando nuestros vehículos en un sistema interno de gestión (ProtoFlota).
¿Nos podrían enviar la documentación técnica de su API / WebService (REST JSON o SOAP) para consultar:
1) Última posición y velocidad de las unidades
2) Odómetro / kilometraje acumulado
3) Estado de ignición / alertas

También por favor confirmen si el acceso API ya está incluido en nuestro abono actual y qué credenciales/tokens necesitamos. ¡Muchas gracias!`;

export function SettingsGpsTab({
  vehicles,
  requirements,
  gpsIntegrations,
  onReload,
}: SettingsGpsTabProps) {
  const [subTab, setSubTab] = useState<'gps' | 'requirements'>('gps');
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [editingGps, setEditingGps] = useState<Record<string, { url: string; interval: number; notes: string }>>({});
  const [savingGpsId, setSavingGpsId] = useState<string | null>(null);
  const [savedGpsId, setSavedGpsId] = useState<string | null>(null);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [reqError, setReqError] = useState<string | null>(null);
  const [warningDaysDraft, setWarningDaysDraft] = useState<Record<string, string>>({});

  // Add Requirement Modal
  const [showNewReq, setShowNewReq] = useState(false);
  const [reqName, setReqName] = useState('');
  const [reqDesc, setReqDesc] = useState('');
  const [reqEntity, setReqEntity] = useState<EntityType>('DRIVER');
  const [reqEmployment, setReqEmployment] = useState<'ALL' | 'PROPIO' | 'TERCERO'>('ALL');
  const [reqHasExp, setReqHasExp] = useState(true);
  const [reqWarnDays, setReqWarnDays] = useState(30);
  const [reqResp, setReqResp] = useState<Responsibility>('CHOFER');
  const [reqClause, setReqClause] = useState(false);
  const [savingReq, setSavingReq] = useState(false);
  const [newReqError, setNewReqError] = useState<string | null>(null);

  const megatransUnits = vehicles.filter((v) => v.status !== 'BAJA' && v.gps_provider === 'MEGATRANS');
  const globalGpsUnits = vehicles.filter((v) => v.status !== 'BAJA' && v.gps_provider === 'GLOBALGPS');
  const noGpsUnits = vehicles.filter((v) => v.status !== 'BAJA' && v.gps_provider === 'NINGUNO');

  async function handleSaveGpsConfig(integ: GpsIntegration) {
    const draft = editingGps[integ.id] ?? {
      url: integ.api_base_url ?? '',
      interval: integ.sync_interval_minutes,
      notes: integ.notes ?? '',
    };
    setGpsError(null);

    const trimmedUrl = draft.url.trim();
    if (trimmedUrl) {
      let valid = false;
      try {
        const parsed = new URL(trimmedUrl);
        const host = parsed.hostname.toLowerCase();
        const isIp = /^(\d{1,3}\.){3}\d{1,3}$/.test(host) || host.includes(':');
        valid =
          parsed.protocol === 'https:' &&
          !isIp &&
          host !== 'localhost' &&
          !host.endsWith('.local') &&
          !host.endsWith('.internal') &&
          host.includes('.');
      } catch {
        valid = false;
      }
      if (!valid) {
        setGpsError('La URL del proveedor GPS debe usar HTTPS y un dominio público válido (ej. https://api.proveedor.com.ar).');
        return;
      }
    }

    setSavingGpsId(integ.id);
    try {
      const { error } = await supabase
        .from('gps_integrations')
        .update({
          api_base_url: trimmedUrl || null,
          sync_interval_minutes: Math.min(60, Math.max(1, Number(draft.interval) || 5)),
          notes: draft.notes.trim() || null,
          last_sync_status: trimmedUrl ? 'URL_CARGADA_LISTO_FASE_2' : 'PENDIENTE_CREDENCIALES',
        })
        .eq('id', integ.id);
      if (error) {
        setGpsError(friendlyDbError(error, 'No se pudo guardar la configuración GPS.'));
        return;
      }
      setEditingGps((prev) => {
        const next = { ...prev };
        delete next[integ.id];
        return next;
      });
      setSavedGpsId(integ.id);
      setTimeout(() => setSavedGpsId((cur) => (cur === integ.id ? null : cur)), 2500);
      await onReload();
    } finally {
      setSavingGpsId(null);
    }
  }

  async function handleToggleRequirement(req: DocumentRequirement) {
    setReqError(null);
    const { error } = await supabase
      .from('document_requirements')
      .update({ is_active: !req.is_active })
      .eq('id', req.id);
    if (error) {
      setReqError(friendlyDbError(error, 'No se pudo cambiar el estado del requisito.'));
      return;
    }
    await onReload();
  }

  async function handleCommitWarningDays(req: DocumentRequirement) {
    const raw = warningDaysDraft[req.id];
    if (raw === undefined) return;
    setWarningDaysDraft((prev) => {
      const next = { ...prev };
      delete next[req.id];
      return next;
    });
    const trimmed = raw.trim();
    if (trimmed === '') return;
    const parsed = Math.min(365, Math.max(0, Math.round(Number(trimmed))));
    if (!Number.isFinite(parsed) || parsed === req.warning_days) return;

    setReqError(null);
    const { error } = await supabase
      .from('document_requirements')
      .update({ warning_days: parsed })
      .eq('id', req.id);
    if (error) {
      setReqError(friendlyDbError(error, 'No se pudo actualizar los días de aviso.'));
      return;
    }
    await onReload();
  }

  async function handleAddRequirement(e: FormEvent) {
    e.preventDefault();
    if (!reqName.trim()) return;
    setNewReqError(null);
    setSavingReq(true);
    try {
      const suffix =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID().slice(0, 8).toUpperCase()
          : `${Date.now()}`;
      const code = `CUSTOM_${reqEntity}_${suffix}`;
      const { error } = await supabase.from('document_requirements').insert({
        code,
        name: reqName.trim(),
        description: reqDesc.trim() || null,
        entity_type: reqEntity,
        applies_to_employment: reqEntity === 'DRIVER' ? reqEmployment : 'ALL',
        applies_to_ownership: 'ALL',
        applies_to_scope: 'ALL',
        requires_senasa_flag: false,
        has_expiration: reqHasExp,
        warning_days: reqHasExp ? Math.max(0, Number(reqWarnDays) || 30) : 0,
        is_mandatory: true,
        is_active: true,
        responsibility: reqResp,
        requires_clause_check: reqClause,
        clause_label: reqClause ? 'Cláusula verificada' : null,
        sort_order: 500,
      });
      if (error) throw error;
      setShowNewReq(false);
      setReqName('');
      setReqDesc('');
      setReqClause(false);
      await onReload();
    } catch (err) {
      setNewReqError(friendlyDbError(err, 'No se pudo crear el requisito.'));
    } finally {
      setSavingReq(false);
    }
  }

  const groupedReqs: { title: string; type: EntityType }[] = [
    { title: 'Choferes (Propios y Terceros)', type: 'DRIVER' },
    { title: 'Tractores (Unidades Motrices)', type: 'TRACTOR' },
    { title: 'Semirremolques', type: 'SEMI' },
    { title: 'Chasis / Utilitarios (Distribución Local)', type: 'CHASIS' },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Integraciones y Reglas de Negocio"
        title={subTab === 'gps' ? 'Telemetría GPS' : 'Matriz de Requisitos'}
        description={
          subTab === 'gps'
            ? 'Configuración de endpoints Megatrans y GlobalGPS y mapeo de equipos por unidad.'
            : 'Activá, desactivá o agregá requisitos documentales según normativa o clientes.'
        }
        actions={
          subTab === 'requirements' ? (
            <Button variant="primary" size="md" onClick={() => setShowNewReq(true)}>
              <Plus className="w-3.5 h-3.5" />
              Nuevo Requisito
            </Button>
          ) : undefined
        }
        bottomSlot={
          <TabBar
            value={subTab}
            onChange={setSubTab}
            items={[
              { value: 'gps', label: 'GPS (Megatrans + GlobalGPS)', icon: Radio },
              { value: 'requirements', label: 'Matriz de Requisitos', icon: Sliders },
            ]}
          />
        }
      />

      {subTab === 'gps' ? (
        <div className="space-y-4">
          {/* Compact Technical GPS Coverage Bar — replaces oversized KPI strip on config screen */}
          {(() => {
            const totalGpsFleet = megatransUnits.length + globalGpsUnits.length + noGpsUnits.length;
            const coveredCount = megatransUnits.length + globalGpsUnits.length;
            const coveragePct =
              totalGpsFleet > 0 ? Math.round((coveredCount / totalGpsFleet) * 100) : 0;
            return (
              <div className="space-y-2">
                <div className="h-1.5 w-full bg-[var(--pf-inset)] flex overflow-hidden">
                  {totalGpsFleet > 0 && (
                    <>
                      <div
                        style={{ width: `${(megatransUnits.length / totalGpsFleet) * 100}%` }}
                        className="h-full bg-[var(--pf-brand)]"
                      />
                      <div
                        style={{ width: `${(globalGpsUnits.length / totalGpsFleet) * 100}%` }}
                        className="h-full bg-[var(--pf-accent)]"
                      />
                    </>
                  )}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
                    <span className="inline-flex items-center gap-1.5 text-[var(--pf-ink-secondary)]">
                      <span className="w-2 h-2 rounded-[1px] bg-[var(--pf-brand)]" />
                      Megatrans:{' '}
                      <strong className="font-mono-tech font-semibold text-[var(--pf-ink)]">
                        {megatransUnits.length}
                      </strong>
                    </span>
                    <span className="inline-flex items-center gap-1.5 text-[var(--pf-ink-secondary)]">
                      <span className="w-2 h-2 rounded-[1px] bg-[var(--pf-accent)]" />
                      GlobalGPS:{' '}
                      <strong className="font-mono-tech font-semibold text-[var(--pf-ink)]">
                        {globalGpsUnits.length}
                      </strong>
                    </span>
                    <span className="inline-flex items-center gap-1.5 text-[var(--pf-ink-muted)]">
                      <span className="w-2 h-2 rounded-[1px] bg-[var(--pf-border-strong)]" />
                      Sin GPS (semis / otros):{' '}
                      <span className="font-mono-tech font-medium">{noGpsUnits.length}</span>
                    </span>
                  </div>
                  <span className="font-mono-tech text-xs font-medium text-[var(--pf-ink-secondary)]">
                    Cobertura: {coveragePct}% ({coveredCount}/{totalGpsFleet})
                  </span>
                </div>
              </div>
            );
          })()}

          {gpsError && <AlertBanner tone="danger">{gpsError}</AlertBanner>}

          {/* 12-Column Desktop Split: Config + Mapped Inventory (7 cols) | Sticky API Terminal (5 cols) */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
            <div className="xl:col-span-7 space-y-5">
              {/* Provider Config Workbench */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {gpsIntegrations.map((integ) => {
                  const draft = editingGps[integ.id] ?? {
                    url: integ.api_base_url ?? '',
                    interval: integ.sync_interval_minutes,
                    notes: integ.notes ?? '',
                  };

                  return (
                    <div
                      key={integ.id}
                      className="bg-[var(--pf-surface)] border border-[var(--pf-border)] p-4 space-y-3"
                    >
                      <div className="flex items-center justify-between gap-2 border-b border-[var(--pf-divider)] pb-2.5">
                        <h4 className="font-semibold text-sm text-[var(--pf-ink)]">
                          {integ.display_name}
                        </h4>
                        <StatusBadge tone="warn" showDot={false}>
                          {integ.last_sync_status.replace(/_/g, ' ')}
                        </StatusBadge>
                      </div>

                      <Field label="URL del Endpoint / WebService (HTTPS)">
                        <TextInput
                          type="url"
                          mono
                          value={draft.url}
                          onChange={(e) =>
                            setEditingGps((prev) => ({
                              ...prev,
                              [integ.id]: { ...draft, url: e.target.value },
                            }))
                          }
                          placeholder="https://api.proveedor.com.ar/..."
                        />
                      </Field>

                      <Field label="Intervalo de consulta (minutos)">
                        <TextInput
                          type="number"
                          min={1}
                          max={60}
                          mono
                          value={draft.interval}
                          onChange={(e) =>
                            setEditingGps((prev) => ({
                              ...prev,
                              [integ.id]: { ...draft, interval: Number(e.target.value) },
                            }))
                          }
                        />
                      </Field>

                      <Field label="Notas técnicas / Ejecutivo (sin claves ni tokens)">
                        <TextArea
                          rows={2}
                          value={draft.notes}
                          onChange={(e) =>
                            setEditingGps((prev) => ({
                              ...prev,
                              [integ.id]: { ...draft, notes: e.target.value },
                            }))
                          }
                        />
                      </Field>

                      <Button
                        variant="primary"
                        size="md"
                        fullWidth
                        onClick={() => handleSaveGpsConfig(integ)}
                        disabled={savingGpsId === integ.id}
                      >
                        {savedGpsId === integ.id ? (
                          <Check className="w-3.5 h-3.5" />
                        ) : (
                          <Save className="w-3.5 h-3.5" />
                        )}
                        {savingGpsId === integ.id
                          ? 'Guardando...'
                          : savedGpsId === integ.id
                            ? 'Guardado'
                            : 'Guardar Configuración'}
                      </Button>
                    </div>
                  );
                })}
              </div>

              {/* Open Hairline Mapped Units — 2-Column Compact Inventory */}
              <section className="space-y-2.5">
                <SectionHeader
                  eyebrow="Inventario de Equipos"
                  title="Mapeo Actual de Equipos GPS por Unidad"
                  meta="Proveedor · ID"
                />
                <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 border-b border-[var(--pf-border)]">
                  {vehicles
                    .filter((v) => v.status !== 'BAJA' && v.gps_provider !== 'NINGUNO')
                    .map((v) => (
                      <div
                        key={v.id}
                        className="py-2 px-1 border-t border-[var(--pf-divider)] flex items-center justify-between text-xs gap-2 hover:bg-[var(--pf-surface)] transition"
                      >
                        <div className="min-w-0 truncate">
                          <span className="font-mono-tech font-bold text-[var(--pf-ink)]">
                            {v.plate}
                          </span>{' '}
                          <span className="text-[var(--pf-ink-muted)]">
                            ({v.internal_code || v.asset_type})
                          </span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <MetaTag variant="outline">{v.gps_provider}</MetaTag>
                          <span className="font-mono-tech text-[11px] text-[var(--pf-ink-secondary)] min-w-[64px] text-right">
                            {v.gps_device_id || 'Sin ID'}
                          </span>
                        </div>
                      </div>
                    ))}
                </div>
              </section>
            </div>

            {/* Right Sticky 5 Columns: Level -1 Technical API Request Terminal */}
            <aside className="xl:col-span-5 xl:sticky xl:top-[64px] bg-[var(--pf-rail)] text-[#edf1f5] border border-[var(--pf-rail-border)] p-4 space-y-3">
              <div className="flex items-start justify-between gap-3 border-b border-[var(--pf-rail-border)] pb-3">
                <div className="min-w-0">
                  <p className="font-mono-tech text-[11px] font-medium uppercase tracking-[0.1em] text-[#e69422]">
                    Integración Fase 2 · Sin hardware
                  </p>
                  <h3 className="font-semibold text-sm text-white mt-0.5">
                    Solicitud técnica (Megatrans / GlobalGPS)
                  </h3>
                  <p className="text-xs text-[#b7c5d3] mt-1 leading-relaxed">
                    Enviá este pedido a soporte para conectar la Edge Function y sincronizar cada 5 minutos.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    const ok = await copyToClipboard(PROVIDER_REQUEST_TEMPLATE);
                    if (ok) {
                      setCopiedPrompt(true);
                      setTimeout(() => setCopiedPrompt(false), 2000);
                    } else {
                      setGpsError('No se pudo copiar la plantilla al portapapeles.');
                    }
                  }}
                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded-[4px] bg-[#e69422] hover:bg-[#f2a93b] text-[#0e151b] font-bold text-xs shrink-0 transition cursor-pointer"
                >
                  {copiedPrompt ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedPrompt ? 'Copiado' : 'Copiar'}
                </button>
              </div>
              <pre className="whitespace-pre-wrap font-mono-tech text-[11px] bg-[#141d26] border border-[var(--pf-rail-border)] rounded-[4px] p-3 text-[#d5dce2] leading-relaxed">
                {PROVIDER_REQUEST_TEMPLATE}
              </pre>
            </aside>
          </div>
        </div>
      ) : (
        /* Configurable Requirements Matrix — Compact 2-Column Editorial Specification */
        <div className="space-y-4">
          {reqError && (
            <AlertBanner tone="danger" onDismiss={() => setReqError(null)}>
              {reqError}
            </AlertBanner>
          )}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-x-8 gap-y-5">
            {groupedReqs.map((group) => {
              const list = requirements
                .filter((r) => r.entity_type === group.type)
                .sort((a, b) => a.sort_order - b.sort_order);

              return (
                <section key={group.type} className="space-y-2.5">
                  <SectionHeader
                    title={group.title}
                    meta={`${list.length} reglas`}
                  />
                  <div className="divide-y divide-[var(--pf-border)] border-b border-[var(--pf-border)]">
                    {list.map((req) => (
                      <div
                        key={req.id}
                        className={`py-2 px-1 flex items-center justify-between gap-3 hover:bg-[var(--pf-surface)] transition ${
                          !req.is_active ? 'opacity-45' : ''
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="font-semibold text-xs text-[var(--pf-ink)]">{req.name}</p>
                          <div className="flex flex-wrap gap-1.5 mt-1">
                            {req.applies_to_employment !== 'ALL' && (
                              <MetaTag>Solo {req.applies_to_employment}</MetaTag>
                            )}
                            {req.applies_to_ownership !== 'ALL' && (
                              <MetaTag>Solo {req.applies_to_ownership}</MetaTag>
                            )}
                            {req.requires_senasa_flag && <MetaTag variant="outline">SENASA</MetaTag>}
                            {req.requires_clause_check && (
                              <MetaTag variant="outline">Exige Cláusula</MetaTag>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          {req.has_expiration && (
                            <div className="flex items-center gap-1 text-[11px] text-[var(--pf-ink-muted)]">
                              <span>Aviso</span>
                              <input
                                type="number"
                                min={0}
                                max={365}
                                value={warningDaysDraft[req.id] ?? String(req.warning_days)}
                                onChange={(e) =>
                                  setWarningDaysDraft((prev) => ({
                                    ...prev,
                                    [req.id]: e.target.value,
                                  }))
                                }
                                onBlur={() => handleCommitWarningDays(req)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    (e.currentTarget as HTMLInputElement).blur();
                                  }
                                }}
                                className="pf-input w-12 h-7 px-1.5 text-center font-mono-tech font-semibold text-xs"
                              />
                              <span className="font-mono-tech">d</span>
                            </div>
                          )}
                          <button
                            type="button"
                            onClick={() => handleToggleRequirement(req)}
                            className="cursor-pointer"
                          >
                            <StatusBadge tone={req.is_active ? 'ok' : 'neutral'} showDot={false}>
                              {req.is_active ? 'Activo' : 'Inactivo'}
                            </StatusBadge>
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              );
            })}
          </div>
        </div>
      )}

      {/* Modal New Requirement */}
      {showNewReq && (
        <Modal
          eyebrow="Reglas Documentales"
          title="Agregar Nuevo Requisito"
          size="sm"
          onClose={() => setShowNewReq(false)}
        >
          <form onSubmit={handleAddRequirement} className="p-5 space-y-4">
            {newReqError && <AlertBanner tone="danger">{newReqError}</AlertBanner>}
            <Field label="Nombre del Documento *">
              <TextInput
                type="text"
                required
                value={reqName}
                onChange={(e) => setReqName(e.target.value)}
                placeholder="Ej. Certificado de Desinfección Mensual"
              />
            </Field>

            <div className="grid grid-cols-2 gap-3">
              <Field label="Aplica a">
                <SelectInput
                  value={reqEntity}
                  onChange={(e) => setReqEntity(e.target.value as EntityType)}
                >
                  <option value="DRIVER">Chofer</option>
                  <option value="TRACTOR">Tractor</option>
                  <option value="SEMI">Semirremolque</option>
                  <option value="CHASIS">Chasis Local</option>
                </SelectInput>
              </Field>
              <Field label="Responsable">
                <SelectInput
                  value={reqResp}
                  onChange={(e) => setReqResp(e.target.value as Responsibility)}
                >
                  <option value="CHOFER">Chofer</option>
                  <option value="ADMINISTRACION">Administración</option>
                  <option value="ESTUDIO_CONTABLE">Estudio Contable</option>
                  <option value="SEGURO">Seguro</option>
                </SelectInput>
              </Field>
            </div>

            {reqEntity === 'DRIVER' && (
              <Field label="Modalidad del Chofer">
                <SelectInput
                  value={reqEmployment}
                  onChange={(e) => setReqEmployment(e.target.value as 'ALL' | 'PROPIO' | 'TERCERO')}
                >
                  <option value="ALL">Todos los choferes</option>
                  <option value="PROPIO">Solo Propios (Nómina)</option>
                  <option value="TERCERO">Solo Terceros / Monotributistas</option>
                </SelectInput>
              </Field>
            )}

            <div className="flex items-center justify-between p-3 rounded-[4px] bg-[var(--pf-inset-subtle)] border border-[var(--pf-border)]">
              <label className="flex items-center gap-2 text-xs font-semibold text-[var(--pf-ink)]">
                <input
                  type="checkbox"
                  checked={reqHasExp}
                  onChange={(e) => setReqHasExp(e.target.checked)}
                  className="w-4 h-4 accent-[var(--pf-ink)]"
                />
                Tiene fecha de vencimiento
              </label>
              {reqHasExp && (
                <div className="flex items-center gap-1.5 text-xs text-[var(--pf-ink-secondary)]">
                  <span>Aviso</span>
                  <input
                    type="number"
                    value={reqWarnDays}
                    onChange={(e) => setReqWarnDays(Number(e.target.value))}
                    className="pf-input w-14 h-7 px-2 text-center font-mono-tech"
                  />
                  <span>días</span>
                </div>
              )}
            </div>

            <label className="flex items-center gap-2 text-xs font-semibold text-[var(--pf-ink-secondary)]">
              <input
                type="checkbox"
                checked={reqClause}
                onChange={(e) => setReqClause(e.target.checked)}
                className="w-4 h-4 accent-[var(--pf-ink)]"
              />
              Exigir tilde de verificación de cláusula especial
            </label>

            <Field label="Descripción (opcional)">
              <TextInput
                type="text"
                value={reqDesc}
                onChange={(e) => setReqDesc(e.target.value)}
              />
            </Field>

            <ModalFooter>
              <Button variant="tertiary" onClick={() => setShowNewReq(false)}>
                Cancelar
              </Button>
              <Button type="submit" variant="primary" disabled={savingReq}>
                {savingReq ? 'Guardando...' : 'Agregar'}
              </Button>
            </ModalFooter>
          </form>
        </Modal>
      )}
    </div>
  );
}
