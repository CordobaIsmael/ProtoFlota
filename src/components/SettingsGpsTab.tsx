import { useState, type FormEvent } from 'react';
import {
  Check,
  Copy,
  Plus,
  Radio,
  Save,
  Settings2,
  Sliders,
  X,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import type {
  DocumentRequirement,
  EntityType,
  GpsIntegration,
  Responsibility,
  Vehicle,
} from '../types/fleet';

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
  const [gpsError, setGpsError] = useState<string | null>(null);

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

  const megatransUnits = vehicles.filter((v) => v.status !== 'BAJA' && v.gps_provider === 'MEGATRANS');
  const globalGpsUnits = vehicles.filter((v) => v.status !== 'BAJA' && v.gps_provider === 'GLOBALGPS');
  const noGpsUnits = vehicles.filter((v) => v.status !== 'BAJA' && v.gps_provider === 'NINGUNO');

  async function handleSaveGpsConfig(integ: GpsIntegration) {
    const draft = editingGps[integ.id];
    if (!draft) return;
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
        setGpsError('No se pudo guardar la configuración GPS. Verificá que la URL sea HTTPS válida.');
        return;
      }
      await onReload();
    } finally {
      setSavingGpsId(null);
    }
  }

  async function handleToggleRequirement(req: DocumentRequirement) {
    await supabase
      .from('document_requirements')
      .update({ is_active: !req.is_active })
      .eq('id', req.id);
    await onReload();
  }

  async function handleUpdateWarningDays(req: DocumentRequirement, days: number) {
    await supabase
      .from('document_requirements')
      .update({ warning_days: Math.max(0, days) })
      .eq('id', req.id);
    await onReload();
  }

  async function handleAddRequirement(e: FormEvent) {
    e.preventDefault();
    if (!reqName.trim()) return;
    setSavingReq(true);
    try {
      const code = `CUSTOM_${reqEntity}_${Date.now().toString().slice(-5)}`;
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
        warning_days: reqHasExp ? Number(reqWarnDays) || 30 : 0,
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
      <div className="flex rounded-2xl bg-white border border-slate-200 p-1">
        <button
          type="button"
          onClick={() => setSubTab('gps')}
          className={`flex-1 py-2.5 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition ${
            subTab === 'gps' ? 'bg-slate-900 text-white' : 'text-slate-600'
          }`}
        >
          <Radio className="w-4 h-4" />
          GPS (Megatrans + GlobalGPS)
        </button>
        <button
          type="button"
          onClick={() => setSubTab('requirements')}
          className={`flex-1 py-2.5 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition ${
            subTab === 'requirements' ? 'bg-slate-900 text-white' : 'text-slate-600'
          }`}
        >
          <Sliders className="w-4 h-4" />
          Matriz de Requisitos
        </button>
      </div>

      {subTab === 'gps' ? (
        <div className="space-y-4">
          {/* Distribution summary */}
          <div className="grid grid-cols-3 gap-2.5">
            <div className="bg-white p-3.5 rounded-2xl border border-slate-200 text-center">
              <p className="text-[11px] font-bold text-indigo-700 uppercase">Megatrans</p>
              <p className="text-2xl font-extrabold text-slate-900 mt-0.5">{megatransUnits.length}</p>
              <p className="text-[10px] text-slate-500">unidades</p>
            </div>
            <div className="bg-white p-3.5 rounded-2xl border border-slate-200 text-center">
              <p className="text-[11px] font-bold text-sky-700 uppercase">GlobalGPS</p>
              <p className="text-2xl font-extrabold text-slate-900 mt-0.5">{globalGpsUnits.length}</p>
              <p className="text-[10px] text-slate-500">unidades</p>
            </div>
            <div className="bg-white p-3.5 rounded-2xl border border-slate-200 text-center">
              <p className="text-[11px] font-bold text-slate-500 uppercase">Sin GPS</p>
              <p className="text-2xl font-extrabold text-slate-900 mt-0.5">{noGpsUnits.length}</p>
              <p className="text-[10px] text-slate-500">semis/otros</p>
            </div>
          </div>

          {/* Ready-to-send message for Megatrans & GlobalGPS */}
          <div className="bg-slate-900 text-white rounded-2xl p-4 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="font-bold text-sm">Paso previo para conectar Fase 2 (sin costo extra de hardware)</h3>
                <p className="text-xs text-slate-300 mt-0.5">
                  Copiá y mandale este mensaje a soporte de <strong>Megatrans</strong> y de <strong>GlobalGPS</strong>. Apenas nos pasen la documentación, conectamos la Edge Function de Supabase para traer posición y odómetro automático cada 5 minutos.
                </p>
              </div>
            </div>
            <pre className="whitespace-pre-wrap font-sans text-xs bg-slate-800 border border-slate-700 rounded-xl p-3 text-slate-200">
              {PROVIDER_REQUEST_TEMPLATE}
            </pre>
            <button
              type="button"
              onClick={() => {
                navigator.clipboard.writeText(PROVIDER_REQUEST_TEMPLATE);
                setCopiedPrompt(true);
                setTimeout(() => setCopiedPrompt(false), 2000);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-extrabold text-xs"
            >
              {copiedPrompt ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              {copiedPrompt ? 'Mensaje copiado' : 'Copiar mensaje para Megatrans / GlobalGPS'}
            </button>
          </div>

          {/* Provider config cards */}
          {gpsError && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">
              {gpsError}
            </div>
          )}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {gpsIntegrations.map((integ) => {
              const draft = editingGps[integ.id] ?? {
                url: integ.api_base_url ?? '',
                interval: integ.sync_interval_minutes,
                notes: integ.notes ?? '',
              };

              return (
                <div
                  key={integ.id}
                  className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h4 className="font-bold text-slate-900 text-sm">{integ.display_name}</h4>
                      <span className="inline-block mt-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800">
                        {integ.last_sync_status.replace(/_/g, ' ')}
                      </span>
                    </div>
                    <Radio className="w-5 h-5 text-indigo-500" />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                      URL del Endpoint / WebService (cuando te la pasen)
                    </label>
                    <input
                      type="url"
                      value={draft.url}
                      onChange={(e) =>
                        setEditingGps((prev) => ({
                          ...prev,
                          [integ.id]: { ...draft, url: e.target.value },
                        }))
                      }
                      placeholder="https://api.proveedor.com.ar/..."
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                      Intervalo de consulta (minutos)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={60}
                      value={draft.interval}
                      onChange={(e) =>
                        setEditingGps((prev) => ({
                          ...prev,
                          [integ.id]: { ...draft, interval: Number(e.target.value) },
                        }))
                      }
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                      Notas técnicas / Ejecutivo de cuenta (no guardar claves ni tokens acá)
                    </label>
                    <textarea
                      rows={2}
                      value={draft.notes}
                      onChange={(e) =>
                        setEditingGps((prev) => ({
                          ...prev,
                          [integ.id]: { ...draft, notes: e.target.value },
                        }))
                      }
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                    />
                  </div>

                  <button
                    type="button"
                    onClick={() => handleSaveGpsConfig(integ)}
                    disabled={savingGpsId === integ.id}
                    className="w-full py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold flex items-center justify-center gap-1.5"
                  >
                    <Save className="w-3.5 h-3.5" />
                    {savingGpsId === integ.id ? 'Guardando...' : 'Guardar Configuración'}
                  </button>
                </div>
              );
            })}
          </div>

          {/* Mapped units overview */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2.5">
            <h3 className="text-xs font-bold text-slate-700 uppercase">
              Mapeo Actual de Equipos GPS por Unidad
            </h3>
            <div className="divide-y divide-slate-100">
              {vehicles
                .filter((v) => v.status !== 'BAJA' && v.gps_provider !== 'NINGUNO')
                .map((v) => (
                  <div key={v.id} className="py-2 flex items-center justify-between text-xs gap-2">
                    <div>
                      <span className="font-bold text-slate-900">{v.plate}</span>{' '}
                      <span className="text-slate-500">({v.internal_code || v.asset_type})</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-800 font-bold">
                        {v.gps_provider}
                      </span>
                      <span className="font-mono text-slate-600">{v.gps_device_id || 'Sin ID'}</span>
                    </div>
                  </div>
                ))}
            </div>
          </div>
        </div>
      ) : (
        /* Configurable Requirements Matrix */
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="font-bold text-slate-900 text-sm flex items-center gap-1.5">
                <Settings2 className="w-4 h-4 text-sky-600" />
                Matriz de Requisitos Configurable
              </h3>
              <p className="text-xs text-slate-500">
                Prendé, apagá o sumá documentos cuando cambie una ley o un cliente pida algo nuevo.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowNewReq(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold shrink-0"
            >
              <Plus className="w-4 h-4" />
              Nuevo Requisito
            </button>
          </div>

          {groupedReqs.map((group) => {
            const list = requirements
              .filter((r) => r.entity_type === group.type)
              .sort((a, b) => a.sort_order - b.sort_order);

            return (
              <div key={group.type} className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
                <div className="px-4 py-3 bg-slate-50 border-b border-slate-200">
                  <h4 className="font-bold text-xs text-slate-700 uppercase">{group.title}</h4>
                </div>
                <div className="divide-y divide-slate-100">
                  {list.map((req) => (
                    <div
                      key={req.id}
                      className={`p-3.5 flex items-center justify-between gap-3 ${
                        !req.is_active ? 'opacity-50' : ''
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="font-bold text-xs text-slate-900">{req.name}</p>
                        <div className="flex flex-wrap gap-1.5 mt-1 text-[10px]">
                          {req.applies_to_employment !== 'ALL' && (
                            <span className="px-1.5 py-0.5 rounded bg-purple-50 text-purple-700 font-bold">
                              Solo {req.applies_to_employment}
                            </span>
                          )}
                          {req.applies_to_ownership !== 'ALL' && (
                            <span className="px-1.5 py-0.5 rounded bg-purple-50 text-purple-700 font-bold">
                              Solo unidad {req.applies_to_ownership}
                            </span>
                          )}
                          {req.requires_senasa_flag && (
                            <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 font-bold">
                              Si tiene SENASA
                            </span>
                          )}
                          {req.requires_clause_check && (
                            <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 font-bold">
                              Exige Cláusula
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {req.has_expiration && (
                          <div className="flex items-center gap-1 text-[11px] text-slate-600">
                            <span>Aviso</span>
                            <input
                              type="number"
                              min={0}
                              max={120}
                              defaultValue={req.warning_days}
                              onBlur={(e) => handleUpdateWarningDays(req, Number(e.target.value))}
                              className="w-12 px-1.5 py-1 rounded-lg border border-slate-300 text-center font-bold text-xs"
                            />
                            <span>d</span>
                          </div>
                        )}
                        <button
                          type="button"
                          onClick={() => handleToggleRequirement(req)}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold ${
                            req.is_active
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-slate-200 text-slate-600'
                          }`}
                        >
                          {req.is_active ? 'Activo' : 'Inactivo'}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Modal New Requirement */}
      {showNewReq && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <h3 className="font-bold text-slate-900">Agregar Nuevo Requisito</h3>
              <button
                type="button"
                onClick={() => setShowNewReq(false)}
                className="p-1.5 rounded-lg hover:bg-slate-100"
              >
                <X className="w-5 h-5 text-slate-500" />
              </button>
            </div>
            <form onSubmit={handleAddRequirement} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-600 uppercase mb-1">
                  Nombre del Documento *
                </label>
                <input
                  type="text"
                  required
                  value={reqName}
                  onChange={(e) => setReqName(e.target.value)}
                  placeholder="Ej. Certificado de Desinfección Mensual"
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 uppercase mb-1">
                    Aplica a
                  </label>
                  <select
                    value={reqEntity}
                    onChange={(e) => setReqEntity(e.target.value as EntityType)}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm bg-white"
                  >
                    <option value="DRIVER">Chofer</option>
                    <option value="TRACTOR">Tractor</option>
                    <option value="SEMI">Semirremolque</option>
                    <option value="CHASIS">Chasis Local</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 uppercase mb-1">
                    Responsable
                  </label>
                  <select
                    value={reqResp}
                    onChange={(e) => setReqResp(e.target.value as Responsibility)}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm bg-white"
                  >
                    <option value="CHOFER">Chofer</option>
                    <option value="ADMINISTRACION">Administración</option>
                    <option value="ESTUDIO_CONTABLE">Estudio Contable</option>
                    <option value="SEGURO">Seguro</option>
                  </select>
                </div>
              </div>

              {reqEntity === 'DRIVER' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-600 uppercase mb-1">
                    Modalidad del Chofer
                  </label>
                  <select
                    value={reqEmployment}
                    onChange={(e) => setReqEmployment(e.target.value as 'ALL' | 'PROPIO' | 'TERCERO')}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm bg-white"
                  >
                    <option value="ALL">Todos los choferes</option>
                    <option value="PROPIO">Solo Propios (Nómina)</option>
                    <option value="TERCERO">Solo Terceros / Monotributistas</option>
                  </select>
                </div>
              )}

              <div className="flex items-center justify-between p-3 rounded-xl bg-slate-50 border border-slate-200">
                <label className="flex items-center gap-2 text-xs font-semibold text-slate-800">
                  <input
                    type="checkbox"
                    checked={reqHasExp}
                    onChange={(e) => setReqHasExp(e.target.checked)}
                    className="w-4 h-4 accent-slate-900"
                  />
                  Tiene fecha de vencimiento
                </label>
                {reqHasExp && (
                  <div className="flex items-center gap-1.5 text-xs">
                    <span>Aviso</span>
                    <input
                      type="number"
                      value={reqWarnDays}
                      onChange={(e) => setReqWarnDays(Number(e.target.value))}
                      className="w-14 px-2 py-1 rounded-lg border border-slate-300 text-center"
                    />
                    <span>días</span>
                  </div>
                )}
              </div>

              <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                <input
                  type="checkbox"
                  checked={reqClause}
                  onChange={(e) => setReqClause(e.target.checked)}
                  className="w-4 h-4 accent-slate-900"
                />
                Exigir tilde de verificación de cláusula especial
              </label>

              <div>
                <label className="block text-xs font-semibold text-slate-600 uppercase mb-1">
                  Descripción (opcional)
                </label>
                <input
                  type="text"
                  value={reqDesc}
                  onChange={(e) => setReqDesc(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowNewReq(false)}
                  className="px-4 py-2.5 rounded-xl border border-slate-200 text-sm font-semibold text-slate-600"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingReq}
                  className="px-5 py-2.5 rounded-xl bg-slate-900 text-white text-sm font-semibold disabled:opacity-60"
                >
                  {savingReq ? 'Guardando...' : 'Agregar'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
