import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  ExternalLink,
  FileStack,
  FileText,
  Loader2,
  Paperclip,
  Share2,
  Sparkles,
  X,
} from 'lucide-react';
import {
  companyLabel,
  evaluateDriver,
  evaluateVehicle,
  statusBadgeStyle,
  statusLabel,
} from '../lib/compliance';
import {
  generateUnifiedPdfBundle,
  type BundleSectionInput,
  type GeneratedPdfResult,
} from '../lib/pdfBundle';
import type {
  ActiveSet,
  ComplianceDocument,
  DocumentRequirement,
  Driver,
  EvaluatedItem,
  Vehicle,
} from '../types/fleet';

export interface PdfBundleInitialSelection {
  driverId?: string | null;
  tractorId?: string | null;
  semiId?: string | null;
}

interface PdfBundleModalProps {
  drivers: Driver[];
  vehicles: Vehicle[];
  activeSets: ActiveSet[];
  requirements: DocumentRequirement[];
  documents: ComplianceDocument[];
  initialSelection?: PdfBundleInitialSelection;
  onClose: () => void;
}

export function PdfBundleModal({
  drivers,
  vehicles,
  activeSets,
  requirements,
  documents,
  initialSelection,
  onClose,
}: PdfBundleModalProps) {
  const [driverId, setDriverId] = useState<string>(initialSelection?.driverId ?? '');
  const [tractorId, setTractorId] = useState<string>(initialSelection?.tractorId ?? '');
  const [semiId, setSemiId] = useState<string>(initialSelection?.semiId ?? '');
  const [includeCoverPage, setIncludeCoverPage] = useState(true);
  const [excludedKeys, setExcludedKeys] = useState<Set<string>>(new Set());

  const [generating, setGenerating] = useState(false);
  const [progressText, setProgressText] = useState('');
  const [progressPct, setProgressPct] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<GeneratedPdfResult | null>(null);
  const [showInlinePreview, setShowInlinePreview] = useState(false);

  // Clean up object URL on unmount or regenerate
  useEffect(() => {
    return () => {
      if (result?.url) URL.revokeObjectURL(result.url);
    };
  }, [result]);

  const activeDrivers = useMemo(
    () => drivers.filter((d) => d.onboarding_status !== 'BAJA'),
    [drivers]
  );
  const activeTractorsAndChasis = useMemo(
    () => vehicles.filter((v) => v.status !== 'BAJA' && v.asset_type !== 'SEMI'),
    [vehicles]
  );
  const activeSemis = useMemo(
    () => vehicles.filter((v) => v.status !== 'BAJA' && v.asset_type === 'SEMI'),
    [vehicles]
  );
  const currentSets = useMemo(() => activeSets.filter((s) => !s.ended_at), [activeSets]);

  const selectedDriver = useMemo(
    () => drivers.find((d) => d.id === driverId) ?? null,
    [drivers, driverId]
  );
  const selectedTractor = useMemo(
    () => vehicles.find((v) => v.id === tractorId) ?? null,
    [vehicles, tractorId]
  );
  const selectedSemi = useMemo(
    () => vehicles.find((v) => v.id === semiId) ?? null,
    [vehicles, semiId]
  );

  // Build sections preview
  const previewSections = useMemo(() => {
    const list: {
      key: string;
      sectionTitle: string;
      entityTitle: string;
      entitySubtitle: string;
      aptitude: 'APTO' | 'POR_VENCER' | 'NO_APTO';
      items: EvaluatedItem[];
    }[] = [];

    if (selectedDriver) {
      const ev = evaluateDriver(selectedDriver, requirements, documents);
      list.push({
        key: `drv-${selectedDriver.id}`,
        sectionTitle: 'CHOFER',
        entityTitle: selectedDriver.full_name,
        entitySubtitle: `${companyLabel(selectedDriver.company)} · DNI ${selectedDriver.dni}${selectedDriver.cuil_cuit ? ` · CUIT/L ${selectedDriver.cuil_cuit}` : ''} · ${
          selectedDriver.employment_type === 'PROPIO' ? 'Propio (F.931)' : 'Tercero / Monotributista'
        }`,
        aptitude: ev.aptitude,
        items: ev.items,
      });
    }

    if (selectedTractor) {
      const ev = evaluateVehicle(selectedTractor, requirements, documents);
      list.push({
        key: `trc-${selectedTractor.id}`,
        sectionTitle: selectedTractor.asset_type === 'CHASIS' ? 'CHASIS / UTILITARIO' : 'TRACTOR',
        entityTitle: `${selectedTractor.plate}${selectedTractor.internal_code ? ` (${selectedTractor.internal_code})` : ''}`,
        entitySubtitle: [
          companyLabel(selectedTractor.company),
          [selectedTractor.brand, selectedTractor.model, selectedTractor.year].filter(Boolean).join(' '),
          selectedTractor.ownership === 'TERCERO' ? 'Tercero' : 'Propio',
          selectedTractor.has_senasa ? 'SENASA Carga Seca' : null,
        ]
          .filter(Boolean)
          .join(' · '),
        aptitude: ev.aptitude,
        items: ev.items,
      });
    }

    if (selectedSemi) {
      const ev = evaluateVehicle(selectedSemi, requirements, documents);
      list.push({
        key: `smi-${selectedSemi.id}`,
        sectionTitle: 'SEMIRREMOLQUE',
        entityTitle: `${selectedSemi.plate}${selectedSemi.internal_code ? ` (${selectedSemi.internal_code})` : ''}`,
        entitySubtitle: [
          companyLabel(selectedSemi.company),
          [selectedSemi.brand, selectedSemi.model, selectedSemi.year].filter(Boolean).join(' '),
          selectedSemi.has_senasa ? 'SENASA Carga Seca' : null,
        ]
          .filter(Boolean)
          .join(' · '),
        aptitude: ev.aptitude,
        items: ev.items,
      });
    }

    return list;
  }, [selectedDriver, selectedTractor, selectedSemi, requirements, documents]);

  // Reset generated result whenever selection changes
  function clearResult() {
    if (result?.url) URL.revokeObjectURL(result.url);
    setResult(null);
    setShowInlinePreview(false);
    setError(null);
  }

  function applySetPreset(s: ActiveSet) {
    clearResult();
    setDriverId(s.driver_id ?? '');
    setTractorId(s.tractor_id ?? '');
    setSemiId(s.semi_id ?? '');
    setExcludedKeys(new Set());
  }

  function toggleItem(itemKey: string) {
    clearResult();
    setExcludedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(itemKey)) next.delete(itemKey);
      else next.add(itemKey);
      return next;
    });
  }

  const stats = useMemo(() => {
    let selectedItems = 0;
    let attachedFiles = 0;
    for (const sec of previewSections) {
      for (const item of sec.items) {
        const k = `${sec.key}-${item.requirement.id}`;
        if (excludedKeys.has(k)) continue;
        selectedItems++;
        if (item.document?.file_path) attachedFiles++;
      }
    }
    return { selectedItems, attachedFiles };
  }, [previewSections, excludedKeys]);

  async function handleGenerate() {
    if (previewSections.length === 0) {
      setError('Seleccioná al menos un Chofer, un Tractor/Chasis o un Semirremolque.');
      return;
    }

    const filteredSections: BundleSectionInput[] = previewSections
      .map((sec) => ({
        sectionTitle: sec.sectionTitle,
        entityTitle: sec.entityTitle,
        entitySubtitle: sec.entitySubtitle,
        aptitude: sec.aptitude,
        items: sec.items.filter((item) => !excludedKeys.has(`${sec.key}-${item.requirement.id}`)),
      }))
      .filter((sec) => sec.items.length > 0);

    if (filteredSections.length === 0) {
      setError('Seleccioná al menos un documento para incluir.');
      return;
    }

    if (!includeCoverPage && stats.attachedFiles === 0) {
      setError(
        'Ninguno de los ítems seleccionados tiene un archivo (foto o PDF) subido todavía. Activá la carátula resumen o subí primero los archivos en cada legajo.'
      );
      return;
    }

    clearResult();
    setGenerating(true);
    setProgressPct(5);
    setProgressText('Preparando documentos...');

    try {
      const res = await generateUnifiedPdfBundle({
        driver: selectedDriver,
        tractor: selectedTractor,
        semi: selectedSemi,
        sections: filteredSections,
        includeCoverPage,
        onProgress: (label, current, total) => {
          setProgressText(label);
          setProgressPct(Math.min(98, Math.round(((current + 0.5) / Math.max(1, total)) * 100)));
        },
      });
      setProgressPct(100);
      setResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error generando el PDF unificado.');
    } finally {
      setGenerating(false);
    }
  }

  function handleDownload() {
    if (!result) return;
    const a = document.createElement('a');
    a.href = result.url;
    a.download = result.filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  }

  function handleOpenOnline() {
    if (!result) return;
    window.open(result.url, '_blank', 'noopener,noreferrer');
  }

  async function handleNativeShare() {
    if (!result) return;
    const pdfFile = new File([result.blob], result.filename, { type: 'application/pdf' });
    const nav = navigator as Navigator & {
      canShare?: (data?: ShareData) => boolean;
    };

    if (typeof nav.share === 'function' && (!nav.canShare || nav.canShare({ files: [pdfFile] }))) {
      try {
        await nav.share({
          title: result.filename,
          text: 'Carpeta digital de documentación — ProtoFlota',
          files: [pdfFile],
        });
        return;
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') return;
      }
    }

    // Fallback: download file if browser doesn't support native file sharing (e.g. desktop PC)
    handleDownload();
    setError(
      'Tu navegador en esta PC no soporta compartir archivos directo a WhatsApp (funciona directo desde el celular con HTTPS). Ya descargamos el PDF para que lo arrastres a WhatsApp Web.'
    );
  }

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="bg-white w-full sm:max-w-2xl rounded-t-3xl sm:rounded-2xl max-h-[94vh] flex flex-col shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="bg-slate-950 text-white px-5 py-4 flex items-start justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-sky-500/20 border border-sky-400/30 flex items-center justify-center shrink-0">
              <FileStack className="w-5 h-5 text-sky-400" />
            </div>
            <div>
              <h3 className="font-extrabold text-base leading-tight">
                Carpeta Digital — PDF Unificado
              </h3>
              <p className="text-xs text-slate-300 mt-0.5">
                Unifica fotos (DNI, carnet, cédula) + PDFs (F.931, seguro, VTV, SENASA) en un solo archivo.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl hover:bg-slate-800 text-slate-300"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Quick Presets from Active Sets */}
          {currentSets.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-[11px] font-bold text-slate-500 uppercase flex items-center gap-1">
                <Sparkles className="w-3.5 h-3.5 text-sky-600" />
                Atajo rápido: cargar desde un Conjunto Activo
              </p>
              <div className="flex gap-2 overflow-x-auto pb-1">
                {currentSets.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => applySetPreset(s)}
                    className="px-3 py-1.5 rounded-xl bg-sky-50 hover:bg-sky-100 border border-sky-200 text-sky-900 text-xs font-bold shrink-0 transition"
                  >
                    {s.name}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* 3 Entity Selectors */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                1. Chofer
              </label>
              <select
                value={driverId}
                onChange={(e) => {
                  clearResult();
                  setDriverId(e.target.value);
                }}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-xs font-semibold bg-white"
              >
                <option value="">— Sin chofer —</option>
                {activeDrivers.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.full_name} ({d.employment_type})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                2. Tractor / Chasis
              </label>
              <select
                value={tractorId}
                onChange={(e) => {
                  clearResult();
                  setTractorId(e.target.value);
                }}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-xs font-semibold bg-white"
              >
                <option value="">— Sin tractor/chasis —</option>
                {activeTractorsAndChasis.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.plate} {v.internal_code ? `(${v.internal_code})` : ''} · {v.asset_type}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                3. Semirremolque
              </label>
              <select
                value={semiId}
                onChange={(e) => {
                  clearResult();
                  setSemiId(e.target.value);
                }}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-xs font-semibold bg-white"
              >
                <option value="">— Sin semi —</option>
                {activeSemis.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.plate} {v.internal_code ? `(${v.internal_code})` : ''} {v.has_senasa ? '[SENASA]' : ''}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Cover page toggle + stats bar */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 rounded-xl bg-slate-50 border border-slate-200">
            <label className="flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={includeCoverPage}
                onChange={(e) => {
                  clearResult();
                  setIncludeCoverPage(e.target.checked);
                }}
                className="w-4 h-4 accent-slate-900"
              />
              Incluir carátula resumen e índice de vencimientos
            </label>
            <span className="text-xs font-bold text-sky-700">
              {stats.attachedFiles} archivo(s) listos para unir · {stats.selectedItems} ítems
            </span>
          </div>

          {/* Document selection list */}
          {previewSections.length === 0 ? (
            <div className="p-8 text-center rounded-2xl border border-dashed border-slate-300 text-sm text-slate-500">
              Elegí un <strong>Chofer</strong>, un <strong>Tractor/Chasis</strong>, un <strong>Semirremolque</strong> o los 3 juntos arriba para armar la carpeta PDF.
            </div>
          ) : (
            <div className="space-y-3">
              {previewSections.map((sec) => (
                <div
                  key={sec.key}
                  className="rounded-2xl border border-slate-200 overflow-hidden bg-white"
                >
                  <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-extrabold text-slate-900 truncate">
                        {sec.sectionTitle}: {sec.entityTitle}
                      </p>
                      <p className="text-[11px] text-slate-500 truncate">{sec.entitySubtitle}</p>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold border shrink-0 ${statusBadgeStyle(sec.aptitude)}`}
                    >
                      {statusLabel(sec.aptitude)}
                    </span>
                  </div>

                  <div className="divide-y divide-slate-100">
                    {sec.items.map((item) => {
                      const itemKey = `${sec.key}-${item.requirement.id}`;
                      const checked = !excludedKeys.has(itemKey);
                      const hasFile = Boolean(item.document?.file_path);

                      return (
                        <label
                          key={itemKey}
                          className={`px-4 py-2.5 flex items-center justify-between gap-3 cursor-pointer hover:bg-slate-50 transition ${
                            !checked ? 'opacity-45' : ''
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleItem(itemKey)}
                              className="w-4 h-4 accent-slate-900 shrink-0"
                            />
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-slate-800 truncate">
                                {item.requirement.name}
                              </p>
                              <p className="text-[11px] text-slate-500 truncate">{item.reason}</p>
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            {hasFile ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-sky-50 text-sky-800 border border-sky-200 text-[10px] font-bold">
                                <Paperclip className="w-3 h-3" />
                                Adjunto
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-500 text-[10px] font-semibold">
                                Sin archivo
                              </span>
                            )}
                          </div>
                        </label>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Error */}
          {error && (
            <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* Progress */}
          {generating && (
            <div className="p-4 rounded-2xl bg-sky-50 border border-sky-200 space-y-2">
              <div className="flex items-center gap-2 text-xs font-bold text-sky-900">
                <Loader2 className="w-4 h-4 animate-spin text-sky-600" />
                <span className="truncate">{progressText}</span>
              </div>
              <div className="h-2 w-full rounded-full bg-sky-200 overflow-hidden">
                <div
                  className="h-full bg-sky-600 rounded-full transition-all duration-200"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>
          )}

          {/* Generated Result Box */}
          {result && (
            <div className="p-4 rounded-2xl bg-emerald-50 border-2 border-emerald-300 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-start gap-2.5">
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-extrabold text-sm text-emerald-950">
                      ¡PDF Unificado Listo!
                    </p>
                    <p className="text-xs text-emerald-800 mt-0.5">
                      <strong>{result.pageCount} página{result.pageCount === 1 ? '' : 's'}</strong> ·{' '}
                      {result.mergedFilesCount} archivo(s) adjunto(s) unificado(s)
                      {result.skippedNoFileCount > 0
                        ? ` · ${result.skippedNoFileCount} ítem(s) sin archivo (listados en carátula)`
                        : ''}
                    </p>
                    <p className="text-[11px] font-mono text-emerald-700 mt-0.5 break-all">
                      {result.filename}
                    </p>
                  </div>
                </div>
              </div>

              {result.warnings.length > 0 && (
                <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-1">
                  <p className="font-bold">Advertencias al unir:</p>
                  {result.warnings.map((w, idx) => (
                    <p key={idx}>• {w}</p>
                  ))}
                </div>
              )}

              <div className="flex flex-col sm:flex-row gap-2">
                <button
                  type="button"
                  onClick={handleNativeShare}
                  className="flex-1 py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs flex items-center justify-center gap-2 transition"
                >
                  <Share2 className="w-4 h-4" />
                  Compartir (WhatsApp)
                </button>
                <button
                  type="button"
                  onClick={handleOpenOnline}
                  className="flex-1 py-2.5 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs flex items-center justify-center gap-2 transition"
                >
                  <ExternalLink className="w-4 h-4" />
                  Ver Online
                </button>
                <button
                  type="button"
                  onClick={handleDownload}
                  className="flex-1 py-2.5 px-4 rounded-xl bg-white hover:bg-emerald-100 border border-emerald-300 text-emerald-950 font-bold text-xs flex items-center justify-center gap-2 transition"
                >
                  <Download className="w-4 h-4" />
                  Descargar
                </button>
                <button
                  type="button"
                  onClick={() => setShowInlinePreview((v) => !v)}
                  className="hidden sm:inline-flex py-2.5 px-3 rounded-xl bg-white border border-emerald-300 text-emerald-900 font-bold text-xs items-center justify-center gap-1.5 hover:bg-emerald-100"
                >
                  <FileText className="w-4 h-4" />
                  {showInlinePreview ? 'Ocultar' : 'Acá'}
                </button>
              </div>

              {showInlinePreview && (
                <iframe
                  src={result.url}
                  title="Vista previa Carpeta PDF"
                  className="w-full h-[460px] rounded-xl border border-emerald-300 bg-white"
                />
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-3 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2.5 rounded-xl border border-slate-300 bg-white text-slate-700 text-xs font-bold hover:bg-slate-100"
          >
            Cerrar
          </button>
          <button
            type="button"
            disabled={generating || previewSections.length === 0}
            onClick={handleGenerate}
            className="px-5 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-extrabold flex items-center gap-2 disabled:opacity-50 transition"
          >
            {generating ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Unificando PDF...
              </>
            ) : (
              <>
                <FileStack className="w-4 h-4" />
                {result ? 'Volver a Generar PDF' : 'Generar PDF Unificado'}
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
