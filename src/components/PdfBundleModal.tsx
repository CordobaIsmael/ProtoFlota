import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Download,
  ExternalLink,
  FileStack,
  FileText,
  Loader2,
  Paperclip,
  Share2,
  Sparkles,
} from 'lucide-react';
import {
  companyLabel,
  evaluateDriver,
  evaluateVehicle,
  statusLabel,
} from '../lib/compliance';
import type { BundleSectionInput, GeneratedPdfResult } from '../lib/pdfBundle';
import type {
  ActiveSet,
  ComplianceDocument,
  DocumentRequirement,
  Driver,
  EvaluatedItem,
  Vehicle,
} from '../types/fleet';
import {
  AlertBanner,
  Button,
  Field,
  MetaTag,
  Modal,
  ProgressBar,
  SelectInput,
  StatusBadge,
  complianceStatusToTone,
} from './ui';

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
  const [infoNotice, setInfoNotice] = useState<string | null>(null);
  const [result, setResult] = useState<GeneratedPdfResult | null>(null);
  const [showInlinePreview, setShowInlinePreview] = useState(false);
  const openedOnlineRef = useRef(false);

  // Clean up object URL on unmount or regenerate (delay if user just opened it in a new tab)
  useEffect(() => {
    const url = result?.url;
    return () => {
      if (!url) return;
      if (openedOnlineRef.current) {
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
      } else {
        URL.revokeObjectURL(url);
      }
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
    setResult(null);
    setShowInlinePreview(false);
    setError(null);
    setInfoNotice(null);
    openedOnlineRef.current = false;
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
      const { generateUnifiedPdfBundle } = await import('../lib/pdfBundle');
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
    openedOnlineRef.current = true;
    window.open(result.url, '_blank', 'noopener,noreferrer');
  }

  async function handleNativeShare() {
    if (!result) return;
    setInfoNotice(null);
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
    setInfoNotice(
      'Tu navegador en esta PC no soporta compartir archivos directo a WhatsApp (funciona directo desde el celular con HTTPS). Ya descargamos el PDF para que lo arrastres a WhatsApp Web.'
    );
  }

  return (
    <Modal
      eyebrow="Exportación de Legajo"
      title="Carpeta Digital — PDF Unificado"
      subtitle="Unifica fotos (DNI, carnet, cédula) y PDFs (F.931, seguro, VTV, SENASA) en un solo archivo."
      icon={<FileStack className="w-4 h-4 text-[#e69422]" />}
      size="xl"
      onClose={onClose}
    >
      {/* Scrollable body */}
      <div className="flex-1 overflow-y-auto p-5 space-y-5">
        {currentSets.length > 0 && (
          <div className="space-y-2">
            <p className="pf-eyebrow flex items-center gap-1.5">
              <Sparkles className="w-3 h-3 text-[var(--pf-accent)]" />
              Atajo rápido: cargar desde Conjunto Activo
            </p>
            <div className="flex gap-1.5 overflow-x-auto pb-1">
              {currentSets.map((s) => (
                <Button key={s.id} variant="secondary" size="sm" onClick={() => applySetPreset(s)}>
                  {s.name}
                </Button>
              ))}
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <Field label="1. Chofer">
            <SelectInput
              value={driverId}
              onChange={(e) => {
                clearResult();
                setDriverId(e.target.value);
              }}
            >
              <option value="">— Sin chofer —</option>
              {activeDrivers.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.full_name} ({d.employment_type})
                </option>
              ))}
            </SelectInput>
          </Field>

          <Field label="2. Tractor / Chasis">
            <SelectInput
              value={tractorId}
              onChange={(e) => {
                clearResult();
                setTractorId(e.target.value);
              }}
            >
              <option value="">— Sin tractor/chasis —</option>
              {activeTractorsAndChasis.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.plate} {v.internal_code ? `(${v.internal_code})` : ''} · {v.asset_type}
                </option>
              ))}
            </SelectInput>
          </Field>

          <Field label="3. Semirremolque">
            <SelectInput
              value={semiId}
              onChange={(e) => {
                clearResult();
                setSemiId(e.target.value);
              }}
            >
              <option value="">— Sin semi —</option>
              {activeSemis.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.plate} {v.internal_code ? `(${v.internal_code})` : ''} {v.has_senasa ? '[SENASA]' : ''}
                </option>
              ))}
            </SelectInput>
          </Field>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 rounded-[4px] bg-[var(--pf-inset-subtle)] border border-[var(--pf-border)]">
          <label className="flex items-center gap-2 text-xs font-semibold text-[var(--pf-ink)] cursor-pointer">
            <input
              type="checkbox"
              checked={includeCoverPage}
              onChange={(e) => {
                clearResult();
                setIncludeCoverPage(e.target.checked);
              }}
              className="w-4 h-4 accent-[var(--pf-ink)]"
            />
            Incluir carátula resumen e índice de vencimientos
          </label>
          <span className="font-mono-tech text-[11px] font-semibold text-[var(--pf-accent)]">
            {stats.attachedFiles} archivo(s) · {stats.selectedItems} ítems
          </span>
        </div>

        {previewSections.length === 0 ? (
          <div className="p-8 text-center rounded-[4px] border border-dashed border-[var(--pf-border-strong)] text-xs text-[var(--pf-ink-muted)]">
            Elegí un <strong className="text-[var(--pf-ink)]">Chofer</strong>, un{' '}
            <strong className="text-[var(--pf-ink)]">Tractor/Chasis</strong>, un{' '}
            <strong className="text-[var(--pf-ink)]">Semirremolque</strong> o los 3 juntos arriba para armar la carpeta PDF.
          </div>
        ) : (
          <div className="space-y-4">
            {previewSections.map((sec) => (
              <div
                key={sec.key}
                className="border border-[var(--pf-border)] overflow-hidden bg-[var(--pf-surface)]"
              >
                <div className="px-4 py-2.5 bg-[var(--pf-inset-subtle)] border-b border-[var(--pf-border)] flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-[var(--pf-ink)] truncate">
                      <span className="font-mono-tech text-[10px] uppercase tracking-wider text-[var(--pf-ink-muted)] mr-1.5">
                        {sec.sectionTitle}
                      </span>
                      {sec.entityTitle}
                    </p>
                    <p className="text-[11px] text-[var(--pf-ink-muted)] truncate">
                      {sec.entitySubtitle}
                    </p>
                  </div>
                  <StatusBadge tone={complianceStatusToTone(sec.aptitude)} showDot={false}>
                    {statusLabel(sec.aptitude)}
                  </StatusBadge>
                </div>

                <div className="divide-y divide-[var(--pf-divider)]">
                  {sec.items.map((item) => {
                    const itemKey = `${sec.key}-${item.requirement.id}`;
                    const checked = !excludedKeys.has(itemKey);
                    const hasFile = Boolean(item.document?.file_path);

                    return (
                      <label
                        key={itemKey}
                        className={`px-4 py-2.5 flex items-center justify-between gap-3 cursor-pointer hover:bg-[var(--pf-surface-hover)] transition ${
                          !checked ? 'opacity-45' : ''
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleItem(itemKey)}
                            className="w-4 h-4 accent-[var(--pf-ink)] shrink-0"
                          />
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-[var(--pf-ink)] truncate">
                              {item.requirement.name}
                            </p>
                            <p className="text-[11px] text-[var(--pf-ink-muted)] truncate">
                              {item.reason}
                            </p>
                          </div>
                        </div>

                        <div className="shrink-0">
                          {hasFile ? (
                            <MetaTag variant="outline">
                              <Paperclip className="w-3 h-3" />
                              Adjunto
                            </MetaTag>
                          ) : (
                            <span className="font-mono-tech text-[10px] text-[var(--pf-ink-faint)]">
                              SIN ARCHIVO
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

        {error && <AlertBanner tone="danger">{error}</AlertBanner>}

        {infoNotice && (
          <AlertBanner tone="info" onDismiss={() => setInfoNotice(null)}>
            {infoNotice}
          </AlertBanner>
        )}

        {generating && (
          <div className="p-4 rounded-[4px] bg-[var(--pf-inset-subtle)] border border-[var(--pf-border)] space-y-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-[var(--pf-ink)]">
              <Loader2 className="w-4 h-4 animate-spin text-[var(--pf-accent)]" />
              <span className="truncate">{progressText}</span>
            </div>
            <ProgressBar percent={progressPct} tone="accent" />
          </div>
        )}

        {result && (
          <AlertBanner
            tone="ok"
            title="PDF Unificado Listo"
            actions={
              <div className="flex flex-col sm:flex-row gap-2 w-full">
                <Button
                  variant="accent"
                  size="sm"
                  className="flex-1"
                  onClick={handleNativeShare}
                >
                  <Share2 className="w-3.5 h-3.5" />
                  Compartir (WhatsApp)
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  className="flex-1"
                  onClick={handleOpenOnline}
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Ver Online
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  className="flex-1"
                  onClick={handleDownload}
                >
                  <Download className="w-3.5 h-3.5" />
                  Descargar
                </Button>
                <Button
                  variant="tertiary"
                  size="sm"
                  className="hidden sm:inline-flex"
                  onClick={() => setShowInlinePreview((v) => !v)}
                >
                  <FileText className="w-3.5 h-3.5" />
                  {showInlinePreview ? 'Ocultar' : 'Acá'}
                </Button>
              </div>
            }
          >
            <p>
              <strong className="font-mono-tech text-[var(--pf-ink)]">
                {result.pageCount} página{result.pageCount === 1 ? '' : 's'}
              </strong>{' '}
              · {result.mergedFilesCount} archivo(s) adjunto(s) unificado(s)
              {result.skippedNoFileCount > 0
                ? ` · ${result.skippedNoFileCount} ítem(s) sin archivo (listados en carátula)`
                : ''}
            </p>
            <p className="font-mono-tech text-[11px] text-[var(--pf-ink-muted)] mt-0.5 break-all">
              {result.filename}
            </p>
            {result.warnings.length > 0 && (
              <div className="mt-2 p-2.5 rounded-[4px] bg-[var(--pf-warn-soft)] border border-[var(--pf-warn-border)] text-xs text-[var(--pf-warn)] space-y-1">
                <p className="font-bold">Advertencias al unir:</p>
                {result.warnings.map((w, idx) => (
                  <p key={idx}>• {w}</p>
                ))}
              </div>
            )}
            {showInlinePreview && (
              <iframe
                src={result.url}
                title="Vista previa Carpeta PDF"
                className="w-full h-[460px] mt-3 rounded-[4px] border border-[var(--pf-border-strong)] bg-white"
              />
            )}
          </AlertBanner>
        )}
      </div>

      {/* Footer */}
      <div className="px-5 py-3.5 bg-[var(--pf-inset-subtle)] border-t border-[var(--pf-border)] flex items-center justify-between gap-3 shrink-0">
        <Button variant="tertiary" onClick={onClose}>
          Cerrar
        </Button>
        <Button
          variant="primary"
          disabled={generating || previewSections.length === 0}
          onClick={handleGenerate}
        >
          {generating ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              Unificando PDF...
            </>
          ) : (
            <>
              <FileStack className="w-3.5 h-3.5" />
              {result ? 'Volver a Generar PDF' : 'Generar PDF Unificado'}
            </>
          )}
        </Button>
      </div>
    </Modal>
  );
}
