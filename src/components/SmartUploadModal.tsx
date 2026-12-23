import { useState, type ChangeEvent, type DragEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  FileText,
  Loader2,
  ShieldAlert,
  Sparkles,
  Trash2,
  Truck,
  Upload,
  User,
  UserPlus,
} from 'lucide-react';
import { companyLabel, formatDateAr } from '../lib/compliance';
import {
  extractDocumentWithAi,
  type ExtractedDocumentData,
  type SuggestedDocCategory,
} from '../lib/documentAi';
import {
  formatFileSize,
  prepareUploadFile,
  removeUnreferencedComplianceFiles,
  supabase,
} from '../lib/supabase';
import type {
  CompanyName,
  ComplianceDocument,
  DocumentRequirement,
  Driver,
  EmploymentType,
  Vehicle,
} from '../types/fleet';
import {
  AlertBanner,
  Button,
  MetaTag,
  Modal,
  ModalFooter,
  SelectInput,
  StatusBadge,
  TextInput,
} from './ui';

interface SmartUploadModalProps {
  drivers: Driver[];
  vehicles: Vehicle[];
  requirements: DocumentRequirement[];
  documents: ComplianceDocument[];
  defaultCompany: CompanyName;
  userId: string;
  onClose: () => void;
  onSaved: () => Promise<void>;
  onNavigateDriver?: (driverId: string) => void;
  onNavigateVehicle?: (vehicleId: string) => void;
}

type QueueItemStatus = 'reading' | 'analyzing' | 'ready' | 'saving' | 'saved' | 'error';

interface SmartQueueItem {
  localId: string;
  originalName: string;
  file: File | null;
  status: QueueItemStatus;
  errorMsg: string | null;
  ai: ExtractedDocumentData | null;
  matchNote: string | null;

  // Editable target routing
  targetType: 'driver' | 'vehicle';
  driverId: string; // '' if unmatched or creating new
  vehicleId: string;
  createNewDriver: boolean;
  newDriverName: string;
  newDriverDni: string;
  newDriverCompany: CompanyName;
  newDriverEmployment: EmploymentType;

  requirementId: string;
  expirationDate: string;
  issueDate: string;
  documentNumber: string;
  clauseVerified: boolean;
  syncDriverProfile: boolean;
  notes: string;

  // Result after archive
  savedOwnerId?: string;
}

function normalizeStr(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizePlate(p: string): string {
  return p.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
}

function matchVehicle(
  plate: string | null,
  vehicles: Vehicle[]
): { vehicle: Vehicle; exact: boolean } | null {
  if (!plate) return null;
  const target = normalizePlate(plate);
  if (target.length < 6) return null;

  const active = vehicles.filter((v) => v.status !== 'BAJA');
  const exact = active.find((v) => normalizePlate(v.plate) === target);
  if (exact) return { vehicle: exact, exact: true };

  // 1-char OCR tolerance (e.g. O/0, I/1, Q/G) on same-length plates
  let best: Vehicle | null = null;
  let bestDiff = 99;
  for (const v of active) {
    const vp = normalizePlate(v.plate);
    if (vp.length !== target.length) continue;
    let diff = 0;
    for (let i = 0; i < vp.length; i++) {
      if (vp[i] !== target[i]) diff++;
    }
    if (diff === 1 && diff < bestDiff) {
      bestDiff = diff;
      best = v;
    }
  }
  return best ? { vehicle: best, exact: false } : null;
}

function matchDriver(
  dni: string | null,
  cuil: string | null,
  fullName: string | null,
  drivers: Driver[]
): { driver: Driver; reason: string } | null {
  const active = drivers.filter((d) => d.onboarding_status !== 'BAJA');
  const cleanDni = dni ? dni.replace(/\D/g, '') : '';
  const cleanCuil = cuil ? cuil.replace(/\D/g, '') : '';

  // 1. Exact DNI match
  if (cleanDni.length >= 7) {
    const byDni = active.find((d) => d.dni.replace(/\D/g, '') === cleanDni);
    if (byDni) return { driver: byDni, reason: `Coincidencia exacta por DNI ${cleanDni}` };
  }

  // 2. CUIL match (middle 8 digits often equal DNI)
  if (cleanCuil.length >= 10) {
    const byCuil = active.find(
      (d) =>
        (d.cuil_cuit && d.cuil_cuit.replace(/\D/g, '') === cleanCuil) ||
        (d.dni.length >= 7 && cleanCuil.includes(d.dni.replace(/\D/g, '')))
    );
    if (byCuil) return { driver: byCuil, reason: `Coincidencia exacta por CUIL` };
  }

  // 3. Fuzzy name token match
  if (fullName) {
    const targetTokens = normalizeStr(fullName)
      .split(' ')
      .filter((t) => t.length >= 3);
    if (targetTokens.length > 0) {
      let bestDriver: Driver | null = null;
      let bestScore = 0;
      for (const d of active) {
        const drvTokens = normalizeStr(d.full_name)
          .split(' ')
          .filter((t) => t.length >= 3);
        if (drvTokens.length === 0) continue;
        let matches = 0;
        for (const t of targetTokens) {
          if (drvTokens.some((dt) => dt === t || (t.length >= 4 && dt.startsWith(t)) || (dt.length >= 4 && t.startsWith(dt)))) {
            matches++;
          }
        }
        const denom = Math.min(targetTokens.length, drvTokens.length);
        const ratio = denom > 0 ? matches / denom : 0;
        const score = matches * 10 + ratio * 5;
        if ((matches >= 2 || (matches === 1 && denom === 1 && ratio >= 0.8)) && ratio >= 0.6 && score > bestScore) {
          bestScore = score;
          bestDriver = d;
        }
      }
      if (bestDriver) {
        return { driver: bestDriver, reason: `Coincidencia por nombre ("${fullName}")` };
      }
    }
  }

  return null;
}

function pickRequirementId(
  category: SuggestedDocCategory,
  targetType: 'driver' | 'vehicle',
  vehicleAssetType: Vehicle['asset_type'] | null,
  requirements: DocumentRequirement[]
): string {
  const active = requirements.filter((r) => r.is_active);
  const entityFilter = targetType === 'driver' ? 'DRIVER' : (vehicleAssetType ?? 'TRACTOR');
  const pool = active.filter((r) => r.entity_type === entityFilter);
  if (pool.length === 0) return '';

  const findByCode = (substr: string) =>
    pool.find((r) => r.code.toUpperCase().includes(substr))?.id ?? '';

  if (targetType === 'driver') {
    switch (category) {
      case 'CARNET':
        return findByCode('CARNET') || findByCode('LICENCIA');
      case 'DNI':
        return findByCode('DNI');
      case 'ALTA_TEMPRANA':
        return findByCode('ALTA_TEMPRANA');
      case 'ART_COBERTURA':
        return findByCode('DRV_ART') || findByCode('ART');
      case 'ACCIDENTES_PERSONALES':
        return findByCode('ACC_PERSONALES') || findByCode('ACC');
      case 'F931_PAGO_VEP':
        return findByCode('F931_PAGO') || findByCode('F931');
      case 'F931':
        return pool.find((r) => r.code === 'DRV_F931')?.id || findByCode('F931');
      case 'NOMINA_EMPLEADOS':
        return findByCode('NOMINA');
      case 'RECIBO_SUELDO':
        return findByCode('RECIBO_SUELDO');
      case 'SINDICATO_FEDERACION':
        return findByCode('SINDICATO');
      case 'ANTECEDENTES':
        return findByCode('ANTECEDENTES');
      case 'AFIP_MONO_RI':
        return findByCode('COND_FISCAL') || findByCode('MONO');
      case 'CUIT_FACTURA':
        return findByCode('CUIT_FACTURA') || findByCode('CUIT');
      default:
        return pool[0]?.id ?? '';
    }
  } else {
    switch (category) {
      case 'SEGURO_VEHICULO':
        return findByCode('SEGURO');
      case 'VTV_RTO':
        return findByCode('VTV') || findByCode('RTO');
      case 'SATELITAL':
        return findByCode('SATELITAL') || pool[0]?.id || '';
      case 'SENASA':
        return findByCode('SENASA') || pool[0]?.id || '';
      case 'TARJETA_VERDE':
        return findByCode('TARJETA_VERDE') || findByCode('PAPELES');
      case 'AUTORIZACION_MANEJO':
        return findByCode('AUT_NO_PROPIO') || findByCode('TARJETA_VERDE');
      default:
        return pool[0]?.id ?? '';
    }
  }
}

export function SmartUploadModal({
  drivers,
  vehicles,
  requirements,
  documents,
  defaultCompany,
  userId,
  onClose,
  onSaved,
  onNavigateDriver,
  onNavigateVehicle,
}: SmartUploadModalProps) {
  const [items, setItems] = useState<SmartQueueItem[]>([]);
  const [dragging, setDragging] = useState(false);
  const [archivingAll, setArchivingAll] = useState(false);
  const [globalBanner, setGlobalBanner] = useState<{ tone: 'ok' | 'danger' | 'warn'; text: string } | null>(null);

  const activeDrivers = drivers
    .filter((d) => d.onboarding_status !== 'BAJA')
    .sort((a, b) => a.full_name.localeCompare(b.full_name));
  const activeVehicles = vehicles
    .filter((v) => v.status !== 'BAJA')
    .sort((a, b) => a.plate.localeCompare(b.plate));

  function updateItem(localId: string, patch: Partial<SmartQueueItem>) {
    setItems((prev) => prev.map((it) => (it.localId === localId ? { ...it, ...patch } : it)));
  }

  function removeItem(localId: string) {
    setItems((prev) => prev.filter((it) => it.localId !== localId));
  }

  async function processSingleFile(localId: string, rawFile: File) {
    const prepared = await prepareUploadFile(rawFile, 10);
    if (!prepared.ok) {
      updateItem(localId, { status: 'error', errorMsg: prepared.error });
      return;
    }

    updateItem(localId, {
      file: prepared.file,
      originalName: prepared.file.name,
      status: 'analyzing',
      errorMsg: null,
    });

    const aiRes = await extractDocumentWithAi(prepared.file, {
      docKind: 'GENERIC',
      requirementName: 'Clasificación automática de documento de flota o chofer',
    });

    if (!aiRes.ok) {
      // File is still valid & ready — user can assign destination manually!
      const fallbackReq = pickRequirementId('CARNET', 'driver', null, requirements);
      updateItem(localId, {
        status: 'ready',
        errorMsg: aiRes.error,
        targetType: 'driver',
        requirementId: fallbackReq,
      });
      return;
    }

    const ai = aiRes.data;
    const isVehicleCategory = [
      'SEGURO_VEHICULO',
      'VTV_RTO',
      'SATELITAL',
      'SENASA',
      'TARJETA_VERDE',
      'AUTORIZACION_MANEJO',
    ].includes(ai.suggestedCategory);
    const isDriverCategory = [
      'CARNET',
      'DNI',
      'ALTA_TEMPRANA',
      'ART_COBERTURA',
      'ACCIDENTES_PERSONALES',
      'F931',
      'F931_PAGO_VEP',
      'NOMINA_EMPLEADOS',
      'RECIBO_SUELDO',
      'SINDICATO_FEDERACION',
      'ANTECEDENTES',
      'AFIP_MONO_RI',
      'CUIT_FACTURA',
    ].includes(ai.suggestedCategory);

    const vehMatch = matchVehicle(ai.plate, vehicles);
    const drvMatch = matchDriver(ai.dni, ai.cuilCuit, ai.fullName, drivers);

    let targetType: 'driver' | 'vehicle';
    if (isVehicleCategory) {
      targetType = 'vehicle';
    } else if (isDriverCategory) {
      targetType = 'driver';
    } else if (ai.targetEntityHint === 'VEHICLE' || (vehMatch && !drvMatch)) {
      targetType = 'vehicle';
    } else {
      targetType = 'driver';
    }

    let matchNote: string | null = null;
    let driverId = '';
    let vehicleId = '';
    let createNewDriver = false;
    let vehicleAssetType: Vehicle['asset_type'] | null = null;

    if (targetType === 'vehicle') {
      if (vehMatch) {
        vehicleId = vehMatch.vehicle.id;
        vehicleAssetType = vehMatch.vehicle.asset_type;
        matchNote = vehMatch.exact
          ? `Patente detectada: ${vehMatch.vehicle.plate} (${vehMatch.vehicle.asset_type})`
          : `Coincidencia aproximada por patente: ${vehMatch.vehicle.plate} (revisar)`;
      } else if (ai.plate) {
        matchNote = `Se leyó la patente "${ai.plate}" pero no figura cargada en Flota. Elegí la unidad abajo.`;
      } else {
        matchNote = 'No se detectó la patente automáticamente. Elegí la unidad abajo.';
      }
    } else {
      if (drvMatch) {
        driverId = drvMatch.driver.id;
        matchNote = drvMatch.reason;
      } else if (ai.fullName || ai.dni) {
        matchNote = `No existe en Choferes (${[ai.fullName, ai.dni ? `DNI ${ai.dni}` : null].filter(Boolean).join(' · ')}). Podés crearlo al archivar o elegir uno existente.`;
        if (ai.fullName && ai.dni && ai.dni.length >= 7) {
          createNewDriver = true;
        }
      } else {
        matchNote = 'No se pudo identificar al chofer automáticamente. Elegilo abajo.';
      }
    }

    const reqId = pickRequirementId(ai.suggestedCategory, targetType, vehicleAssetType, requirements);

    updateItem(localId, {
      status: 'ready',
      ai,
      matchNote,
      targetType,
      driverId,
      vehicleId,
      createNewDriver,
      newDriverName: ai.fullName ?? '',
      newDriverDni: ai.dni ?? '',
      requirementId: reqId,
      expirationDate: ai.expirationDate ?? '',
      issueDate: ai.issueDate ?? '',
      documentNumber: ai.documentNumber ?? '',
      clauseVerified: ai.hasNoRepetitionClause === true,
      syncDriverProfile: Boolean(ai.licenseCategories || ai.cuilCuit || ai.bloodType),
      notes: '',
    });
  }

  async function enqueueFiles(fileList: FileList | File[]) {
    setGlobalBanner(null);
    const incoming = Array.from(fileList).slice(0, 10);
    if (incoming.length === 0) return;

    const newEntries: Array<{ localId: string; rawFile: File }> = incoming.map((rawFile, idx) => ({
      localId: `${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 7)}`,
      rawFile,
    }));

    setItems((prev) => [
      ...prev,
      ...newEntries.map(({ localId, rawFile }) => ({
        localId,
        originalName: rawFile.name,
        file: null,
        status: 'reading' as const,
        errorMsg: null,
        ai: null,
        matchNote: null,
        targetType: 'driver' as const,
        driverId: '',
        vehicleId: '',
        createNewDriver: false,
        newDriverName: '',
        newDriverDni: '',
        newDriverCompany: defaultCompany,
        newDriverEmployment: 'TERCERO' as const,
        requirementId: '',
        expirationDate: '',
        issueDate: '',
        documentNumber: '',
        clauseVerified: false,
        syncDriverProfile: true,
        notes: '',
      })),
    ]);

    // Process 2 at a time for smooth mobile performance and safe API concurrency
    for (let i = 0; i < newEntries.length; i += 2) {
      const batch = newEntries.slice(i, i + 2);
      await Promise.all(batch.map((b) => processSingleFile(b.localId, b.rawFile)));
    }
  }

  function handleFileInput(e: ChangeEvent<HTMLInputElement>) {
    if (e.target.files && e.target.files.length > 0) {
      void enqueueFiles(e.target.files);
    }
  }

  function handleDrop(e: DragEvent<HTMLLabelElement>) {
    e.preventDefault();
    e.stopPropagation();
    setDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      void enqueueFiles(e.dataTransfer.files);
    }
  }

  function getItemValidationError(it: SmartQueueItem): string | null {
    if (!it.file) return 'Archivo no disponible.';
    if (it.targetType === 'driver') {
      if (it.createNewDriver) {
        if (!it.newDriverName.trim()) return 'Ingresá el nombre del nuevo chofer.';
        if (it.newDriverDni.replace(/\D/g, '').length < 7) return 'Ingresá un DNI válido (7+ dígitos).';
      } else if (!it.driverId) {
        return 'Seleccioná a qué chofer pertenece.';
      }
    } else if (!it.vehicleId) {
      return 'Seleccioná a qué vehículo/patente pertenece.';
    }
    const req = requirements.find((r) => r.id === it.requirementId);
    if (!req) return 'Seleccioná qué tipo de documento es.';
    if (req.has_expiration && !it.expirationDate) {
      return `Falta la fecha de vencimiento de "${req.name}".`;
    }
    return null;
  }

  function getAvailableRequirementsForItem(it: SmartQueueItem): DocumentRequirement[] {
    const active = requirements.filter((r) => r.is_active);
    if (it.targetType === 'driver') {
      return active
        .filter((r) => r.entity_type === 'DRIVER')
        .sort((a, b) => a.sort_order - b.sort_order);
    }
    const veh = activeVehicles.find((v) => v.id === it.vehicleId);
    const entity = veh?.asset_type ?? 'TRACTOR';
    return active
      .filter((r) => r.entity_type === entity)
      .sort((a, b) => a.sort_order - b.sort_order);
  }

  async function archiveItem(it: SmartQueueItem): Promise<boolean> {
    const valErr = getItemValidationError(it);
    if (valErr || !it.file) {
      updateItem(it.localId, { errorMsg: valErr || 'Faltan datos.' });
      return false;
    }

    updateItem(it.localId, { status: 'saving', errorMsg: null });
    let uploadedPath: string | null = null;
    try {
      let ownerId = it.targetType === 'driver' ? it.driverId : it.vehicleId;

      // Create new driver on the fly if requested
      if (it.targetType === 'driver' && it.createNewDriver) {
        const cleanDni = it.newDriverDni.replace(/\D/g, '');
        const { data: createdDriver, error: createErr } = await supabase
          .from('drivers')
          .insert({
            company: it.newDriverCompany,
            full_name: it.newDriverName.trim(),
            dni: cleanDni,
            cuil_cuit: it.ai?.cuilCuit || null,
            employment_type: it.newDriverEmployment,
            operation_scope: 'LARGA_DISTANCIA',
            license_category: it.ai?.licenseCategories || null,
            blood_type: it.ai?.bloodType || null,
            onboarding_status: 'EN_ALTA',
          })
          .select('id')
          .single();
        if (createErr || !createdDriver) {
          throw createErr ?? new Error('No se pudo crear el chofer nuevo.');
        }
        ownerId = createdDriver.id;
      }

      const req = requirements.find((r) => r.id === it.requirementId)!;
      const safeName = it.file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
      const uploadPath = `${it.targetType}s/${ownerId}/${req.code}_${Date.now()}_${safeName}`;

      const { error: upErr } = await supabase.storage
        .from('documentos')
        .upload(uploadPath, it.file, {
          upsert: true,
          contentType: it.file.type,
        });
      if (upErr) throw upErr;
      uploadedPath = uploadPath;

      // Check existing compliance_documents row for this owner + requirement
      const existingRow = documents.find((d) =>
        it.targetType === 'driver'
          ? d.driver_id === ownerId && d.requirement_id === req.id
          : d.vehicle_id === ownerId && d.requirement_id === req.id
      );

      const docPayload = {
        requirement_id: req.id,
        driver_id: it.targetType === 'driver' ? ownerId : null,
        vehicle_id: it.targetType === 'vehicle' ? ownerId : null,
        status: 'PRESENTADO' as const,
        issue_date: it.issueDate || null,
        expiration_date: req.has_expiration ? it.expirationDate || null : null,
        clause_verified: req.requires_clause_check ? it.clauseVerified : false,
        document_number: it.documentNumber.trim() || null,
        file_path: uploadPath,
        file_name: it.file.name,
        notes: it.notes.trim() || null,
        updated_by: userId,
      };

      if (existingRow) {
        const { error: updErr } = await supabase
          .from('compliance_documents')
          .update(docPayload)
          .eq('id', existingRow.id);
        if (updErr) throw updErr;
        if (existingRow.file_path && existingRow.file_path !== uploadPath) {
          await removeUnreferencedComplianceFiles([existingRow.file_path]);
        }
      } else {
        const { error: insErr } = await supabase.from('compliance_documents').insert(docPayload);
        if (insErr) throw insErr;
      }

      // Sync Carnet category / CUIL / blood type to existing driver profile when opted in
      if (it.targetType === 'driver' && !it.createNewDriver && it.syncDriverProfile && it.ai) {
        const driverPatch: Record<string, string> = {};
        if (it.ai.licenseCategories) driverPatch.license_category = it.ai.licenseCategories;
        if (it.ai.cuilCuit) driverPatch.cuil_cuit = it.ai.cuilCuit;
        if (it.ai.bloodType) driverPatch.blood_type = it.ai.bloodType;
        if (Object.keys(driverPatch).length > 0) {
          await supabase.from('drivers').update(driverPatch).eq('id', ownerId);
        }
      }

      updateItem(it.localId, {
        status: 'saved',
        savedOwnerId: ownerId,
        errorMsg: null,
      });
      return true;
    } catch (err) {
      if (uploadedPath) {
        await supabase.storage.from('documentos').remove([uploadedPath]).catch(() => {});
      }
      updateItem(it.localId, {
        status: 'ready',
        errorMsg: err instanceof Error ? err.message : 'No se pudo archivar el documento.',
      });
      return false;
    }
  }

  const readyItems = items.filter((it) => it.status === 'ready');
  const archivableItems = readyItems.filter((it) => getItemValidationError(it) === null);
  const busyReading = items.some((it) => it.status === 'reading' || it.status === 'analyzing');
  const savedCount = items.filter((it) => it.status === 'saved').length;

  async function handleArchiveAll() {
    if (archivableItems.length === 0) return;
    setGlobalBanner(null);
    setArchivingAll(true);
    let okCount = 0;
    try {
      for (const it of archivableItems) {
        const ok = await archiveItem(it);
        if (ok) okCount++;
      }
      if (okCount > 0) {
        await onSaved();
        setGlobalBanner({
          tone: 'ok',
          text: `¡Listo! Se archivaron ${okCount} documento(s) automáticamente en sus legajos.`,
        });
      }
    } finally {
      setArchivingAll(false);
    }
  }

  return (
    <Modal
      eyebrow="Clasificación Automática · Gemini IA"
      title="Subida Inteligente IA"
      subtitle="Subí 1 o varios archivos sueltos (carnets, DNIs, VTVs, pólizas, SENASA). La IA detecta de quién es, qué documento es y su vencimiento."
      icon={<Sparkles className="w-4 h-4 text-[#e69422]" />}
      size="xl"
      onClose={onClose}
    >
      <div className="flex-1 overflow-y-auto p-5 space-y-4">
        {globalBanner && (
          <AlertBanner tone={globalBanner.tone}>{globalBanner.text}</AlertBanner>
        )}

        {/* Multi-file Dropzone */}
        <label
          onDragOver={(e) => {
            e.preventDefault();
            e.stopPropagation();
            if (!dragging) setDragging(true);
          }}
          onDragLeave={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setDragging(false);
          }}
          onDrop={handleDrop}
          className={`relative flex flex-col items-center justify-center gap-1.5 p-5 border border-dashed rounded-[4px] cursor-pointer transition ${
            dragging
              ? 'border-[var(--pf-brand)] bg-[var(--pf-brand-soft)]'
              : 'border-[var(--pf-border-strong)] bg-[var(--pf-inset-subtle)] hover:border-[var(--pf-ink)] hover:bg-[var(--pf-inset)]/60'
          }`}
        >
          <div className="w-9 h-9 rounded-[4px] bg-[var(--pf-surface)] border border-[var(--pf-border)] flex items-center justify-center">
            {busyReading ? (
              <Loader2 className="w-4 h-4 text-[var(--pf-brand)] animate-spin" />
            ) : (
              <Upload className="w-4 h-4 text-[var(--pf-brand)]" />
            )}
          </div>
          <p className="text-[13.5px] font-semibold text-[var(--pf-ink)] text-center">
            {busyReading
              ? 'Analizando documentos con IA...'
              : 'Tocá o arrastrá fotos / PDFs acá (podés elegir varios a la vez)'}
          </p>
          <p className="text-xs text-[var(--pf-ink-muted)] text-center">
            Compatible con Google Drive, cámara y PC · Carnet, DNI, Seguro, VTV/RTO, SENASA, F.931 (máx. 10 MB c/u)
          </p>
          <input
            type="file"
            multiple
            accept="application/pdf,image/*,.pdf,.jpg,.jpeg,.png,.webp"
            onClick={(e) => {
              e.currentTarget.value = '';
            }}
            onChange={handleFileInput}
            className="sr-only"
          />
        </label>

        {/* Queue of detected items */}
        {items.length > 0 && (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-[var(--pf-ink)]">
                Documentos en bandeja ({items.length})
              </span>
              {savedCount > 0 && (
                <span className="font-mono-tech text-[var(--pf-ok)] font-semibold">
                  {savedCount} archivado(s)
                </span>
              )}
            </div>

            {items.map((it) => {
              const reqOptions = getAvailableRequirementsForItem(it);
              const selectedReq = requirements.find((r) => r.id === it.requirementId) ?? null;
              const valError = it.status === 'ready' ? getItemValidationError(it) : null;

              return (
                <div
                  key={it.localId}
                  className={`p-3.5 rounded-[4px] border bg-[var(--pf-surface)] space-y-3 ${
                    it.status === 'saved'
                      ? 'border-[var(--pf-ok-border)] bg-[var(--pf-ok-soft)]/30'
                      : it.status === 'error'
                        ? 'border-[var(--pf-danger-border)]'
                        : 'border-[var(--pf-border-strong)]'
                  }`}
                >
                  {/* Item Header */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2 min-w-0">
                      <FileText className="w-4 h-4 text-[var(--pf-ink-muted)] shrink-0 mt-0.5" />
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-[var(--pf-ink)] break-all">
                          {it.originalName}
                          {it.file && (
                            <span className="font-mono-tech font-normal text-[var(--pf-ink-muted)] ml-1.5">
                              ({formatFileSize(it.file.size)})
                            </span>
                          )}
                        </p>
                        {it.ai?.summaryNote && (
                          <p className="text-[11px] text-[var(--pf-ink-secondary)] mt-0.5">
                            {it.ai.summaryNote}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {it.status === 'reading' && <StatusBadge tone="info">Leyendo...</StatusBadge>}
                      {it.status === 'analyzing' && (
                        <StatusBadge tone="info">Analizando IA...</StatusBadge>
                      )}
                      {it.status === 'saving' && <StatusBadge tone="info">Archivando...</StatusBadge>}
                      {it.status === 'saved' && (
                        <StatusBadge tone="ok">Archivado</StatusBadge>
                      )}
                      {it.status === 'ready' && !valError && (
                        <StatusBadge tone="ok">Listo</StatusBadge>
                      )}
                      {it.status === 'ready' && valError && (
                        <StatusBadge tone="warn">Revisar</StatusBadge>
                      )}
                      {it.status === 'error' && <StatusBadge tone="danger">Error</StatusBadge>}

                      {it.status !== 'saving' && (
                        <button
                          type="button"
                          onClick={() => removeItem(it.localId)}
                          aria-label="Quitar de la bandeja"
                          className="p-1 rounded-[3px] text-[var(--pf-ink-faint)] hover:text-[var(--pf-danger)] hover:bg-[var(--pf-danger-soft)] transition cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Loading indicator */}
                  {(it.status === 'reading' || it.status === 'analyzing') && (
                    <div className="flex items-center gap-2 text-xs text-[var(--pf-ink-muted)] py-1">
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--pf-brand)]" />
                      <span>
                        {it.status === 'reading'
                          ? 'Descargando archivo a memoria...'
                          : 'Detectando titular, patente, tipo de documento y vencimiento con IA...'}
                      </span>
                    </div>
                  )}

                  {/* Saved confirmation with jump button */}
                  {it.status === 'saved' && (
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--pf-ok)]">
                      <span className="inline-flex items-center gap-1.5 font-medium">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Archivado en {selectedReq?.name ?? 'el legajo'}
                        {it.expirationDate ? ` · Vence ${formatDateAr(it.expirationDate)}` : ''}
                      </span>
                      {it.savedOwnerId && (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => {
                            if (it.targetType === 'driver') {
                              onNavigateDriver?.(it.savedOwnerId!);
                            } else {
                              onNavigateVehicle?.(it.savedOwnerId!);
                            }
                            onClose();
                          }}
                        >
                          <ExternalLink className="w-3 h-3" />
                          Abrir legajo
                        </Button>
                      )}
                    </div>
                  )}

                  {/* Error notice */}
                  {it.errorMsg && it.status !== 'saved' && (
                    <div className="flex items-start gap-1.5 text-xs text-[var(--pf-danger)] bg-[var(--pf-danger-soft)] border border-[var(--pf-danger-border)] rounded-[3px] px-2.5 py-1.5">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span>{it.errorMsg}</span>
                    </div>
                  )}

                  {/* Editable confirmation form when ready */}
                  {it.status === 'ready' && (
                    <div className="space-y-3 pt-1 border-t border-[var(--pf-divider)]">
                      {it.matchNote && (
                        <div className="flex items-center gap-1.5 flex-wrap text-[11px] text-[var(--pf-ink-secondary)]">
                          <Sparkles className="w-3 h-3 text-[var(--pf-brand)] shrink-0" />
                          <span>{it.matchNote}</span>
                          {it.ai?.detectedDocType && (
                            <MetaTag variant="outline">{it.ai.detectedDocType}</MetaTag>
                          )}
                        </div>
                      )}

                      {/* Target Entity Type + Driver/Vehicle Selector + Requirement Selector */}
                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                        <div className="sm:col-span-3 space-y-1">
                          <label className="block text-[11px] font-medium text-[var(--pf-ink-muted)]">
                            Destino
                          </label>
                          <div className="grid grid-cols-2 gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                const nextReq = pickRequirementId(
                                  it.ai?.suggestedCategory ?? 'CARNET',
                                  'driver',
                                  null,
                                  requirements
                                );
                                updateItem(it.localId, {
                                  targetType: 'driver',
                                  requirementId: nextReq,
                                });
                              }}
                              className={`h-9 rounded-[4px] text-xs font-semibold border inline-flex items-center justify-center gap-1 cursor-pointer ${
                                it.targetType === 'driver'
                                  ? 'bg-[var(--pf-ink)] text-[var(--pf-surface)] border-[var(--pf-ink)]'
                                  : 'bg-[var(--pf-surface)] text-[var(--pf-ink-secondary)] border-[var(--pf-border-strong)]'
                              }`}
                            >
                              <User className="w-3 h-3" />
                              Chofer
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const veh = activeVehicles.find((v) => v.id === it.vehicleId);
                                const nextReq = pickRequirementId(
                                  it.ai?.suggestedCategory ?? 'SEGURO_VEHICULO',
                                  'vehicle',
                                  veh?.asset_type ?? 'TRACTOR',
                                  requirements
                                );
                                updateItem(it.localId, {
                                  targetType: 'vehicle',
                                  createNewDriver: false,
                                  requirementId: nextReq,
                                });
                              }}
                              className={`h-9 rounded-[4px] text-xs font-semibold border inline-flex items-center justify-center gap-1 cursor-pointer ${
                                it.targetType === 'vehicle'
                                  ? 'bg-[var(--pf-ink)] text-[var(--pf-surface)] border-[var(--pf-ink)]'
                                  : 'bg-[var(--pf-surface)] text-[var(--pf-ink-secondary)] border-[var(--pf-border-strong)]'
                              }`}
                            >
                              <Truck className="w-3 h-3" />
                              Unidad
                            </button>
                          </div>
                        </div>

                        <div className="sm:col-span-5 space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <label className="block text-[11px] font-medium text-[var(--pf-ink-muted)]">
                              {it.targetType === 'driver' ? 'Chofer' : 'Patente / Vehículo'}
                            </label>
                            {it.targetType === 'driver' && (
                              <button
                                type="button"
                                onClick={() =>
                                  updateItem(it.localId, {
                                    createNewDriver: !it.createNewDriver,
                                    driverId: !it.createNewDriver ? '' : it.driverId,
                                  })
                                }
                                className="text-[11px] font-semibold text-[var(--pf-brand)] hover:underline inline-flex items-center gap-1 cursor-pointer"
                              >
                                <UserPlus className="w-3 h-3" />
                                {it.createNewDriver ? 'Elegir existente' : 'Crear nuevo'}
                              </button>
                            )}
                          </div>

                          {it.targetType === 'driver' ? (
                            it.createNewDriver ? (
                              <div className="grid grid-cols-2 gap-1.5">
                                <TextInput
                                  type="text"
                                  value={it.newDriverName}
                                  onChange={(e) =>
                                    updateItem(it.localId, { newDriverName: e.target.value })
                                  }
                                  placeholder="Nombre y Apellido"
                                />
                                <TextInput
                                  type="text"
                                  mono
                                  value={it.newDriverDni}
                                  onChange={(e) =>
                                    updateItem(it.localId, { newDriverDni: e.target.value })
                                  }
                                  placeholder="DNI"
                                />
                              </div>
                            ) : (
                              <SelectInput
                                value={it.driverId}
                                onChange={(e) =>
                                  updateItem(it.localId, { driverId: e.target.value })
                                }
                              >
                                <option value="">— Seleccionar chofer —</option>
                                {activeDrivers.map((d) => (
                                  <option key={d.id} value={d.id}>
                                    {d.full_name} (DNI {d.dni} · {companyLabel(d.company)})
                                  </option>
                                ))}
                              </SelectInput>
                            )
                          ) : (
                            <SelectInput
                              value={it.vehicleId}
                              onChange={(e) => {
                                const nextVehId = e.target.value;
                                const veh = activeVehicles.find((v) => v.id === nextVehId);
                                const nextReq = pickRequirementId(
                                  it.ai?.suggestedCategory ?? 'SEGURO_VEHICULO',
                                  'vehicle',
                                  veh?.asset_type ?? 'TRACTOR',
                                  requirements
                                );
                                updateItem(it.localId, {
                                  vehicleId: nextVehId,
                                  requirementId: nextReq,
                                });
                              }}
                            >
                              <option value="">— Seleccionar patente —</option>
                              {activeVehicles.map((v) => (
                                <option key={v.id} value={v.id}>
                                  {v.plate} · {v.asset_type} ({companyLabel(v.company)})
                                </option>
                              ))}
                            </SelectInput>
                          )}
                        </div>

                        <div className="sm:col-span-4 space-y-1">
                          <label className="block text-[11px] font-medium text-[var(--pf-ink-muted)]">
                            Tipo de Documento
                          </label>
                          <SelectInput
                            value={it.requirementId}
                            onChange={(e) =>
                              updateItem(it.localId, { requirementId: e.target.value })
                            }
                          >
                            <option value="">— Elegir requisito —</option>
                            {reqOptions.map((r) => (
                              <option key={r.id} value={r.id}>
                                {r.name}
                              </option>
                            ))}
                          </SelectInput>
                        </div>
                      </div>

                      {/* New Driver Company & Employment mini-row */}
                      {it.targetType === 'driver' && it.createNewDriver && (
                        <div className="grid grid-cols-2 gap-2.5 p-2.5 rounded-[4px] bg-[var(--pf-inset-subtle)] border border-[var(--pf-border)]">
                          <div className="space-y-1">
                            <label className="block text-[11px] font-medium text-[var(--pf-ink-muted)]">
                              Empresa del chofer nuevo
                            </label>
                            <SelectInput
                              value={it.newDriverCompany}
                              onChange={(e) =>
                                updateItem(it.localId, {
                                  newDriverCompany: e.target.value as CompanyName,
                                })
                              }
                            >
                              <option value="INTERPROVINCIAL">Interprovincial</option>
                              <option value="OTAPEYA">Otapeya</option>
                            </SelectInput>
                          </div>
                          <div className="space-y-1">
                            <label className="block text-[11px] font-medium text-[var(--pf-ink-muted)]">
                              Modalidad
                            </label>
                            <SelectInput
                              value={it.newDriverEmployment}
                              onChange={(e) =>
                                updateItem(it.localId, {
                                  newDriverEmployment: e.target.value as EmploymentType,
                                })
                              }
                            >
                              <option value="PROPIO">Propio (Nómina · F.931)</option>
                              <option value="TERCERO">Tercero / Fletero</option>
                            </SelectInput>
                          </div>
                        </div>
                      )}

                      {/* Extracted Dates & Document Number */}
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        {selectedReq?.has_expiration && (
                          <div className="space-y-1">
                            <label className="block text-[11px] font-medium text-[var(--pf-ink-muted)]">
                              Vencimiento *
                            </label>
                            <TextInput
                              type="date"
                              mono
                              value={it.expirationDate}
                              onChange={(e) =>
                                updateItem(it.localId, { expirationDate: e.target.value })
                              }
                            />
                          </div>
                        )}
                        <div className="space-y-1">
                          <label className="block text-[11px] font-medium text-[var(--pf-ink-muted)]">
                            Fecha Emisión (opcional)
                          </label>
                          <TextInput
                            type="date"
                            mono
                            value={it.issueDate}
                            onChange={(e) =>
                              updateItem(it.localId, { issueDate: e.target.value })
                            }
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="block text-[11px] font-medium text-[var(--pf-ink-muted)]">
                            N° Comprobante / Póliza
                          </label>
                          <TextInput
                            type="text"
                            mono
                            value={it.documentNumber}
                            onChange={(e) =>
                              updateItem(it.localId, { documentNumber: e.target.value })
                            }
                            placeholder="Opcional"
                          />
                        </div>
                      </div>

                      {/* Clause Verification Checkbox if required */}
                      {selectedReq?.requires_clause_check && (
                        <label
                          className={`flex items-start gap-2 p-2.5 rounded-[4px] border text-xs cursor-pointer ${
                            it.clauseVerified
                              ? 'bg-[var(--pf-ok-soft)] border-[var(--pf-ok-border)] text-[var(--pf-ok)]'
                              : 'bg-[var(--pf-warn-soft)] border-[var(--pf-warn-border)] text-[var(--pf-warn)]'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={it.clauseVerified}
                            onChange={(e) =>
                              updateItem(it.localId, { clauseVerified: e.target.checked })
                            }
                            className="mt-0.5 w-3.5 h-3.5 accent-[var(--pf-ok)] shrink-0"
                          />
                          <span className="font-medium leading-snug flex items-center gap-1.5 flex-wrap">
                            <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                            {selectedReq.clause_label ||
                              'Cláusula de no repetición a favor de Interprovincial verificada'}
                            {it.ai?.clauseEntityDetected && (
                              <span className="text-[var(--pf-ink-secondary)] font-normal">
                                (IA detectó: {it.ai.clauseEntityDetected})
                              </span>
                            )}
                          </span>
                        </label>
                      )}

                      {/* Sync Carnet Category / CUIL / Blood Type to driver */}
                      {it.targetType === 'driver' &&
                        !it.createNewDriver &&
                        it.ai &&
                        (it.ai.licenseCategories || it.ai.cuilCuit || it.ai.bloodType) && (
                          <label className="flex items-start gap-2 p-2 rounded-[4px] bg-[var(--pf-inset-subtle)] border border-[var(--pf-border)] text-[11px] text-[var(--pf-ink)] cursor-pointer">
                            <input
                              type="checkbox"
                              checked={it.syncDriverProfile}
                              onChange={(e) =>
                                updateItem(it.localId, { syncDriverProfile: e.target.checked })
                              }
                              className="mt-0.5 w-3.5 h-3.5 accent-[var(--pf-ok)] shrink-0"
                            />
                            <span>
                              Actualizar ficha del chofer con:{' '}
                              <strong>
                                {[
                                  it.ai.licenseCategories
                                    ? `Categoría "${it.ai.licenseCategories}"`
                                    : null,
                                  it.ai.cuilCuit ? `CUIL ${it.ai.cuilCuit}` : null,
                                  it.ai.bloodType ? `Grupo ${it.ai.bloodType}` : null,
                                ]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </strong>
                            </span>
                          </label>
                        )}

                      {/* Inline validation hint if still missing something */}
                      {valError && (
                        <p className="text-[11px] font-medium text-[var(--pf-warn)]">
                          ⚠ {valError}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        <ModalFooter>
          <Button variant="tertiary" onClick={onClose}>
            {savedCount > 0 && readyItems.length === 0 ? 'Cerrar' : 'Cancelar'}
          </Button>
          <Button
            type="button"
            variant="primary"
            disabled={archivingAll || busyReading || archivableItems.length === 0}
            onClick={handleArchiveAll}
          >
            {archivingAll ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                Archivando...
              </>
            ) : (
              <>
                <Sparkles className="w-3.5 h-3.5" />
                Confirmar y archivar ({archivableItems.length})
              </>
            )}
          </Button>
        </ModalFooter>
      </div>
    </Modal>
  );
}
