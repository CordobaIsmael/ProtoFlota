import { useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Download,
  Edit3,
  ExternalLink,
  FileDown,
  FileText,
  HeartPulse,
  Loader2,
  Palmtree,
  Plus,
  Sparkles,
  Trash2,
  UserCheck,
  Users,
} from 'lucide-react';
import { companyLabel, formatDateAr, friendlyDbError, todayLocalIso } from '../lib/compliance';
import { downloadExcelCsv } from '../lib/csvExport';
import {
  addDaysIso,
  calcInclusiveDays,
  computeDriverVacationBalance,
  findOverlappingLeaves,
  getLeaveStatusLabel,
  getLeaveTypeMeta,
  LEAVE_TYPES,
  resolveEffectiveLeaveStatus,
} from '../lib/driverHr';
import { extractDocumentWithAi } from '../lib/documentAi';
import {
  formatFileSize,
  getSignedLeaveUrl,
  prepareUploadFile,
  supabase,
} from '../lib/supabase';
import type {
  ActiveSet,
  Driver,
  DriverLeave,
  LeaveStatus,
  LeaveType,
  Vehicle,
} from '../types/fleet';
import {
  AlertBanner,
  Button,
  CompanyMarker,
  ConfirmDialog,
  EmptyState,
  Field,
  FileDropzone,
  IconButton,
  MetaTag,
  MetricCell,
  MetricStrip,
  Modal,
  ModalFooter,
  SearchInput,
  SectionHeader,
  SegmentedFilter,
  SelectInput,
  StatusBadge,
  TextArea,
  TextInput,
} from './ui';

const MONTH_NAMES_ES = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
];

function getMonthBounds(year: number, monthIndex: number) {
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  const mm = String(monthIndex + 1).padStart(2, '0');
  return {
    daysInMonth,
    firstIso: `${year}-${mm}-01`,
    lastIso: `${year}-${mm}-${String(daysInMonth).padStart(2, '0')}`,
  };
}

export interface DriverLeaveModalProps {
  drivers: Driver[];
  allDrivers: Driver[];
  leaves: DriverLeave[];
  userId: string;
  editingLeave: DriverLeave | null;
  lockedDriver?: Driver | null;
  defaultLeaveType?: LeaveType;
  defaultPeriodYear?: number;
  onClose: () => void;
  onSaved: () => Promise<void>;
}

export function DriverLeaveModal({
  drivers,
  allDrivers,
  leaves,
  userId,
  editingLeave,
  lockedDriver = null,
  defaultLeaveType = 'VACACIONES',
  defaultPeriodYear,
  onClose,
  onSaved,
}: DriverLeaveModalProps) {
  const today = todayLocalIso();
  const currentYear = Number(today.slice(0, 4));
  const activeDriverList = useMemo(
    () =>
      (lockedDriver ? [lockedDriver] : drivers)
        .filter((d) => d.onboarding_status !== 'BAJA')
        .sort((a, b) => a.full_name.localeCompare(b.full_name)),
    [drivers, lockedDriver]
  );

  const [driverId, setDriverId] = useState<string>(
    editingLeave?.driver_id ?? lockedDriver?.id ?? activeDriverList[0]?.id ?? ''
  );
  const [leaveType, setLeaveType] = useState<LeaveType>(
    editingLeave?.leave_type ?? defaultLeaveType
  );
  const [status, setStatus] = useState<LeaveStatus>(editingLeave?.status ?? 'PROGRAMADA');
  const [vacationPeriod, setVacationPeriod] = useState<number>(
    editingLeave?.vacation_period ?? defaultPeriodYear ?? currentYear
  );
  const [startDate, setStartDate] = useState<string>(editingLeave?.start_date ?? today);
  const [endDate, setEndDate] = useState<string>(
    editingLeave?.end_date ??
      (defaultLeaveType === 'VACACIONES' && !editingLeave ? addDaysIso(today, 13) : today)
  );
  const [daysCount, setDaysCount] = useState<number>(
    editingLeave?.days_count ??
      calcInclusiveDays(
        editingLeave?.start_date ?? today,
        editingLeave?.end_date ??
          (defaultLeaveType === 'VACACIONES' && !editingLeave ? addDaysIso(today, 13) : today)
      )
  );
  const [replacementDriverId, setReplacementDriverId] = useState<string>(
    editingLeave?.replacement_driver_id ?? ''
  );
  const [replacementFreeText, setReplacementFreeText] = useState<string>(
    editingLeave && !editingLeave.replacement_driver_id
      ? (editingLeave.replacement_driver_name ?? '')
      : ''
  );
  const [notes, setNotes] = useState<string>(editingLeave?.notes ?? '');

  const [certFile, setCertFile] = useState<File | null>(null);
  const [readingFile, setReadingFile] = useState(false);
  const [scanningCert, setScanningCert] = useState(false);
  const [certAiSummary, setCertAiSummary] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const selectedDriver = useMemo(
    () => allDrivers.find((d) => d.id === driverId) ?? null,
    [allDrivers, driverId]
  );

  const replacementOptions = useMemo(
    () =>
      allDrivers
        .filter((d) => d.onboarding_status !== 'BAJA' && d.id !== driverId)
        .sort((a, b) => a.full_name.localeCompare(b.full_name)),
    [allDrivers, driverId]
  );

  // Live vacation balance for chosen driver + period (excluding currently edited record)
  const vacationBalance = useMemo(() => {
    if (!selectedDriver || leaveType !== 'VACACIONES') return null;
    const otherLeaves = editingLeave ? leaves.filter((l) => l.id !== editingLeave.id) : leaves;
    return computeDriverVacationBalance(selectedDriver, otherLeaves, vacationPeriod, today);
  }, [selectedDriver, leaveType, leaves, editingLeave, vacationPeriod, today]);

  // Live overlap check against ALL other active drivers
  const overlaps = useMemo(
    () =>
      findOverlappingLeaves(
        leaves,
        allDrivers,
        startDate,
        endDate,
        driverId,
        editingLeave?.id ?? null
      ),
    [leaves, allDrivers, startDate, endDate, driverId, editingLeave]
  );

  function handleStartChange(nextStart: string) {
    setStartDate(nextStart);
    if (nextStart && (!endDate || endDate < nextStart)) {
      const nextEnd = leaveType === 'VACACIONES' ? addDaysIso(nextStart, Math.max(daysCount - 1, 0)) : nextStart;
      setEndDate(nextEnd);
      setDaysCount(calcInclusiveDays(nextStart, nextEnd));
    } else if (nextStart && endDate) {
      setDaysCount(calcInclusiveDays(nextStart, endDate));
    }
  }

  function handleEndChange(nextEnd: string) {
    setEndDate(nextEnd);
    if (startDate && nextEnd && nextEnd >= startDate) {
      setDaysCount(calcInclusiveDays(startDate, nextEnd));
    }
  }

  function applyQuickDays(days: number) {
    if (!startDate) return;
    const nextEnd = addDaysIso(startDate, days - 1);
    setEndDate(nextEnd);
    setDaysCount(days);
  }

  async function handleFileSelected(picked: File) {
    setFileError(null);
    setFormError(null);
    setCertAiSummary(null);
    setReadingFile(true);
    let preparedFile: File;
    try {
      const prepared = await prepareUploadFile(picked, 10);
      if (!prepared.ok) {
        setCertFile(null);
        setFileError(prepared.error);
        return;
      }
      preparedFile = prepared.file;
      setCertFile(preparedFile);
    } finally {
      setReadingFile(false);
    }

    // Auto-read medical certificates / ART notices with AI to prefill start date and rest days
    if (leaveType === 'LICENCIA_MEDICA' || leaveType === 'ART') {
      setScanningCert(true);
      try {
        const aiRes = await extractDocumentWithAi(preparedFile, {
          docKind: 'MEDICAL_CERT',
          requirementName: leaveType === 'ART' ? 'Denuncia o Certificado ART' : 'Certificado Médico',
          ownerLabel: selectedDriver?.full_name,
        });
        if (aiRes.ok) {
          const d = aiRes.data;
          const nextStart = d.medicalStartDate || d.issueDate || startDate;
          if (d.medicalStartDate || d.issueDate) {
            setStartDate(nextStart);
          }
          if (d.medicalDays && d.medicalDays >= 1) {
            setDaysCount(d.medicalDays);
            setEndDate(addDaysIso(nextStart, d.medicalDays - 1));
          } else if (d.expirationDate && d.expirationDate >= nextStart) {
            setEndDate(d.expirationDate);
            setDaysCount(calcInclusiveDays(nextStart, d.expirationDate));
          }
          if (d.summaryNote && !notes.trim()) {
            setNotes(d.summaryNote);
          }
          if (d.summaryNote || d.medicalDays || d.medicalStartDate) {
            setCertAiSummary(
              d.summaryNote ||
                `IA detectó reposo desde ${formatDateAr(nextStart)}${d.medicalDays ? ` (${d.medicalDays} días)` : ''}. Revisá las fechas arriba.`
            );
          }
        }
      } finally {
        setScanningCert(false);
      }
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);

    if (!driverId || !selectedDriver) {
      setFormError('Seleccioná un chofer.');
      return;
    }
    if (!startDate || !endDate) {
      setFormError('Ingresá fecha de inicio y finalización.');
      return;
    }
    if (endDate < startDate) {
      setFormError('La fecha de fin no puede ser anterior a la fecha de inicio.');
      return;
    }
    if (!Number.isFinite(daysCount) || daysCount < 1) {
      setFormError('La cantidad de días debe ser al menos 1.');
      return;
    }

    setSaving(true);
    let newlyUploadedPath: string | null = null;
    try {
      const oldCertPath = editingLeave?.certificate_path ?? null;
      let certPath = oldCertPath;
      let certName = editingLeave?.certificate_name ?? null;

      if (certFile) {
        const safe = certFile.name.replace(/[^a-zA-Z0-9._-]/g, '_');
        certPath = `${selectedDriver.company}/${selectedDriver.id}/${leaveType}_${Date.now()}_${safe}`;
        certName = certFile.name;
        const { error: upErr } = await supabase.storage
          .from('licencias')
          .upload(certPath, certFile, {
            upsert: true,
            contentType: certFile.type,
          });
        if (upErr) throw upErr;
        newlyUploadedPath = certPath;
      }

      const repDriver = replacementDriverId
        ? allDrivers.find((d) => d.id === replacementDriverId) ?? null
        : null;
      const finalRepName = repDriver
        ? repDriver.full_name
        : replacementFreeText.trim() || null;

      // Auto-resolve status unless cancelled
      let computedStatus: LeaveStatus = status;
      if (status !== 'CANCELADA') {
        if (startDate <= today && endDate >= today) computedStatus = 'EN_CURSO';
        else if (endDate < today) computedStatus = 'FINALIZADA';
        else computedStatus = 'PROGRAMADA';
      }

      const payload = {
        driver_id: selectedDriver.id,
        company: selectedDriver.company,
        leave_type: leaveType,
        status: computedStatus,
        vacation_period: leaveType === 'VACACIONES' ? vacationPeriod : null,
        start_date: startDate,
        end_date: endDate,
        days_count: Math.round(daysCount),
        replacement_driver_id: repDriver?.id ?? null,
        replacement_driver_name: finalRepName,
        certificate_path: certPath,
        certificate_name: certName,
        notes: notes.trim() || null,
        created_by: editingLeave ? editingLeave.created_by : userId,
      };

      if (editingLeave) {
        const { error } = await supabase
          .from('driver_leaves')
          .update(payload)
          .eq('id', editingLeave.id);
        if (error) throw error;
        if (certFile && oldCertPath && oldCertPath !== certPath) {
          await supabase.storage.from('licencias').remove([oldCertPath]).catch(() => {});
        }
      } else {
        const { error } = await supabase.from('driver_leaves').insert(payload);
        if (error) throw error;
      }

      await onSaved();
      onClose();
    } catch (err) {
      if (newlyUploadedPath) {
        await supabase.storage.from('licencias').remove([newlyUploadedPath]).catch(() => {});
      }
      setFormError(friendlyDbError(err, 'No se pudo guardar el registro de ausencia.'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      eyebrow="Personal · Vacaciones y Licencias"
      title={editingLeave ? 'Editar Ausencia / Licencia' : 'Registrar Vacaciones o Licencia'}
      subtitle="Control de días por antigüedad, superposiciones en flota y respaldo documental."
      icon={<CalendarDays className="w-4 h-4 text-[#e69422]" />}
      size="lg"
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-5 space-y-4">
        {formError && <AlertBanner tone="danger">{formError}</AlertBanner>}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="Chofer *">
            <SelectInput
              value={driverId}
              disabled={Boolean(lockedDriver) || Boolean(editingLeave)}
              onChange={(e) => setDriverId(e.target.value)}
            >
              {activeDriverList.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.full_name} ({companyLabel(d.company)})
                </option>
              ))}
            </SelectInput>
          </Field>

          <Field label="Tipo de Licencia / Ausencia *">
            <SelectInput
              value={leaveType}
              onChange={(e) => setLeaveType(e.target.value as LeaveType)}
            >
              {LEAVE_TYPES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </SelectInput>
          </Field>
        </div>

        {/* Vacation Balance Helper Box */}
        {leaveType === 'VACACIONES' && selectedDriver && vacationBalance && (
          <div className="p-3.5 rounded-[4px] bg-[var(--pf-inset-subtle)] border border-[var(--pf-border)] space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Palmtree className="w-4 h-4 text-[var(--pf-ok)]" />
                <span className="text-xs font-semibold text-[var(--pf-ink)]">
                  Saldo de Vacaciones · Período
                </span>
                <select
                  value={vacationPeriod}
                  onChange={(e) => setVacationPeriod(Number(e.target.value))}
                  className="pf-input h-7 w-20 px-2 font-mono-tech text-xs font-semibold"
                >
                  {[currentYear - 1, currentYear, currentYear + 1].map((yr) => (
                    <option key={yr} value={yr}>
                      {yr}
                    </option>
                  ))}
                </select>
              </div>
              <span className="font-mono-tech text-[11px] text-[var(--pf-ink-muted)]">
                {vacationBalance.entitlement.ruleLabel}
              </span>
            </div>

            {vacationBalance.entitlement.hasHireDate &&
            vacationBalance.entitlement.entitledDays !== null ? (
              <div className="grid grid-cols-3 gap-2 text-center pt-1">
                <div className="p-2 rounded-[3px] bg-[var(--pf-surface)] border border-[var(--pf-border)]">
                  <p className="text-[11px] text-[var(--pf-ink-muted)]">Corresponden</p>
                  <p className="font-mono-tech text-base font-bold text-[var(--pf-ink)]">
                    {vacationBalance.entitlement.entitledDays} d
                  </p>
                </div>
                <div className="p-2 rounded-[3px] bg-[var(--pf-surface)] border border-[var(--pf-border)]">
                  <p className="text-[11px] text-[var(--pf-ink-muted)]">Ya tomados</p>
                  <p className="font-mono-tech text-base font-bold text-[var(--pf-ink-secondary)]">
                    {vacationBalance.takenOrScheduledDays} d
                  </p>
                </div>
                <div className="p-2 rounded-[3px] bg-[var(--pf-surface)] border border-[var(--pf-border)]">
                  <p className="text-[11px] text-[var(--pf-ink-muted)]">Quedarían</p>
                  <p
                    className={`font-mono-tech text-base font-bold ${
                      vacationBalance.entitlement.entitledDays -
                        vacationBalance.takenOrScheduledDays -
                        daysCount <
                      0
                        ? 'text-[var(--pf-danger)]'
                        : 'text-[var(--pf-ok)]'
                    }`}
                  >
                    {vacationBalance.entitlement.entitledDays -
                      vacationBalance.takenOrScheduledDays -
                      daysCount}{' '}
                    d
                  </p>
                </div>
              </div>
            ) : (
              <p className="text-xs text-[var(--pf-warn)]">
                Este chofer todavía no tiene <strong>Fecha de ingreso</strong> cargada en su ficha laboral. Podés cargar las vacaciones igual y completar su ingreso luego.
              </p>
            )}

            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
              <span className="text-[11px] text-[var(--pf-ink-muted)] mr-1">Atajo rápido:</span>
              {[7, 14, 21, 28, 35].map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => applyQuickDays(d)}
                  className={`px-2 py-0.5 rounded-[3px] font-mono-tech text-[11px] border transition cursor-pointer ${
                    daysCount === d
                      ? 'bg-[var(--pf-ink)] text-[var(--pf-surface)] border-[var(--pf-ink)] font-semibold'
                      : 'bg-[var(--pf-surface)] text-[var(--pf-ink-secondary)] border-[var(--pf-border-strong)] hover:border-[var(--pf-ink)]'
                  }`}
                >
                  {d} días
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <Field label="Desde (inicio) *">
            <TextInput
              type="date"
              mono
              required
              value={startDate}
              onChange={(e) => handleStartChange(e.target.value)}
            />
          </Field>
          <Field label="Hasta (último día) *">
            <TextInput
              type="date"
              mono
              required
              min={startDate}
              value={endDate}
              onChange={(e) => handleEndChange(e.target.value)}
            />
          </Field>
          <Field
            label="Días corridos *"
            hint={endDate ? `Reincorpora: ${formatDateAr(addDaysIso(endDate, 1))}` : undefined}
          >
            <TextInput
              type="number"
              min={1}
              max={365}
              mono
              required
              value={daysCount}
              onChange={(e) => setDaysCount(Number(e.target.value) || 1)}
            />
          </Field>
        </div>

        {/* Live Overlap Alert */}
        {overlaps.length > 0 && (
          <AlertBanner
            tone="warn"
            title={`Atención: se superpone con ${overlaps.length} otro(s) chofer(es) en esas fechas`}
          >
            <ul className="list-disc pl-4 space-y-0.5 text-xs">
              {overlaps.slice(0, 5).map((ov) => (
                <li key={ov.leave.id}>
                  <strong>{ov.driverName}</strong> ({companyLabel(ov.leave.company)}) —{' '}
                  {getLeaveTypeMeta(ov.leave.leave_type).shortLabel} del{' '}
                  <span className="font-mono-tech">
                    {formatDateAr(ov.leave.start_date)} al {formatDateAr(ov.leave.end_date)}
                  </span>
                </li>
              ))}
            </ul>
          </AlertBanner>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="¿Quién cubre la unidad / reemplazo? (opcional)">
            <SelectInput
              value={replacementDriverId}
              onChange={(e) => {
                setReplacementDriverId(e.target.value);
                if (e.target.value) setReplacementFreeText('');
              }}
            >
              <option value="">— Sin reemplazo asignado / Escribir otro —</option>
              {replacementOptions.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.full_name} ({companyLabel(d.company)})
                </option>
              ))}
            </SelectInput>
          </Field>

          {!replacementDriverId ? (
            <Field label="O nombre de reemplazo externo / relevo">
              <TextInput
                type="text"
                value={replacementFreeText}
                onChange={(e) => setReplacementFreeText(e.target.value)}
                placeholder="Ej. Relevo externo / Equipo detenido"
              />
            </Field>
          ) : (
            <Field label="Estado">
              <SelectInput
                value={status}
                onChange={(e) => setStatus(e.target.value as LeaveStatus)}
              >
                <option value="PROGRAMADA">Automático según fechas</option>
                <option value="CANCELADA">Cancelada / Anulada</option>
              </SelectInput>
            </Field>
          )}
        </div>

        {!replacementDriverId && editingLeave && (
          <Field label="Estado">
            <SelectInput
              value={status}
              onChange={(e) => setStatus(e.target.value as LeaveStatus)}
            >
              <option value="PROGRAMADA">Activo / Automático según fechas</option>
              <option value="CANCELADA">Cancelada / Anulada</option>
            </SelectInput>
          </Field>
        )}

        <Field
          label={
            <span className="inline-flex items-center gap-1.5">
              {(leaveType === 'LICENCIA_MEDICA' || leaveType === 'ART') && (
                <Sparkles className="w-3.5 h-3.5 text-[var(--pf-brand)]" />
              )}
              Adjuntar Certificado Médico / Denuncia ART / Notificación Firmada (opcional)
            </span>
          }
        >
          <FileDropzone
            accept="application/pdf,image/*,.pdf,.jpg,.jpeg,.png,.webp"
            onFileSelect={handleFileSelected}
            loading={readingFile || scanningCert}
            ready={Boolean(certFile) && !scanningCert}
            error={fileError}
            title={
              scanningCert
                ? 'Leyendo certificado médico con IA (fechas y días de reposo)...'
                : certFile
                  ? `Archivo listo: ${certFile.name} (${formatFileSize(certFile.size)})`
                  : editingLeave?.certificate_name
                    ? `Reemplazar adjunto (${editingLeave.certificate_name})`
                    : 'Tocá para subir foto del certificado o PDF firmado (máx. 10 MB)'
            }
            subtitle={
              leaveType === 'LICENCIA_MEDICA' || leaveType === 'ART'
                ? 'Compatible con Google Drive · IA sugiere automáticamente fecha de inicio y días de reposo'
                : 'Compatible con Google Drive, cámara y archivos del equipo'
            }
          />
          {certAiSummary && (
            <AlertBanner tone="ok" title="Certificado leído con IA" className="mt-2">
              {certAiSummary}
            </AlertBanner>
          )}
        </Field>

        <Field label="Observaciones (opcional)">
          <TextArea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Ej. Certificado Dra. Gómez 72 hs / Fraccionada en 2 quincenas / Notificado por escrito"
          />
        </Field>

        <ModalFooter>
          <Button variant="tertiary" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" variant="primary" disabled={saving || readingFile || scanningCert}>
            {saving ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                Guardando...
              </>
            ) : scanningCert ? (
              'Analizando certificado...'
            ) : readingFile ? (
              'Leyendo archivo...'
            ) : editingLeave ? (
              'Guardar Cambios'
            ) : (
              'Guardar Registro'
            )}
          </Button>
        </ModalFooter>
      </form>
    </Modal>
  );
}

export interface DriverLeavesSectionProps {
  drivers: Driver[];
  allDrivers: Driver[];
  leaves: DriverLeave[];
  activeSets: ActiveSet[];
  vehicles: Vehicle[];
  userId: string;
  onSelectDriver: (id: string) => void;
  onEditDriver: (driver: Driver) => void;
  onReload: () => Promise<void>;
}

export function DriverLeavesSection({
  drivers,
  allDrivers,
  leaves,
  activeSets,
  vehicles,
  userId,
  onSelectDriver,
  onEditDriver,
  onReload,
}: DriverLeavesSectionProps) {
  const today = todayLocalIso();
  const currentYear = Number(today.slice(0, 4));
  const currentMonthIdx = Number(today.slice(5, 7)) - 1;

  const [periodYear, setPeriodYear] = useState<number>(currentYear);
  const [calYear, setCalYear] = useState<number>(currentYear);
  const [calMonth, setCalMonth] = useState<number>(currentMonthIdx);
  const [typeFilter, setTypeFilter] = useState<'ALL' | 'VACACIONES' | 'MEDICA_ART' | 'OTRAS'>('ALL');
  const [search, setSearch] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [generatingPdfId, setGeneratingPdfId] = useState<string | null>(null);

  const [leaveModalState, setLeaveModalState] = useState<{
    editing: DriverLeave | null;
    lockedDriver: Driver | null;
    defaultType: LeaveType;
  } | null>(null);

  const [confirmDelete, setConfirmDelete] = useState<DriverLeave | null>(null);
  const [deleting, setDeleting] = useState(false);

  const activeDrivers = useMemo(
    () =>
      drivers
        .filter((d) => d.onboarding_status !== 'BAJA')
        .sort((a, b) => a.full_name.localeCompare(b.full_name)),
    [drivers]
  );

  const driverIdSet = useMemo(() => new Set(drivers.map((d) => d.id)), [drivers]);
  const driverMap = useMemo(() => new Map(allDrivers.map((d) => [d.id, d])), [allDrivers]);
  const vehicleMap = useMemo(() => new Map(vehicles.map((v) => [v.id, v])), [vehicles]);

  const driverPlateMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of activeSets) {
      if (s.ended_at || !s.driver_id) continue;
      const trc = vehicleMap.get(s.tractor_id);
      if (trc) map.set(s.driver_id, trc.plate);
    }
    return map;
  }, [activeSets, vehicleMap]);

  // Leaves scoped to currently visible drivers (company filter)
  const scopedLeaves = useMemo(
    () => leaves.filter((l) => driverIdSet.has(l.driver_id)),
    [leaves, driverIdSet]
  );

  // Live Metrics
  const absentTodayLeaves = useMemo(
    () =>
      scopedLeaves.filter(
        (l) => resolveEffectiveLeaveStatus(l, today) === 'EN_CURSO'
      ),
    [scopedLeaves, today]
  );

  const upcoming60dVacations = useMemo(() => {
    const limit = addDaysIso(today, 60);
    return scopedLeaves.filter(
      (l) =>
        l.leave_type === 'VACACIONES' &&
        l.status !== 'CANCELADA' &&
        l.start_date > today &&
        l.start_date <= limit
    );
  }, [scopedLeaves, today]);

  const activeMedicalLeaves = useMemo(
    () =>
      absentTodayLeaves.filter(
        (l) => l.leave_type === 'LICENCIA_MEDICA' || l.leave_type === 'ART'
      ),
    [absentTodayLeaves]
  );

  // Vacation balances per active driver
  const balances = useMemo(
    () =>
      activeDrivers.map((d) =>
        computeDriverVacationBalance(d, leaves, periodYear, today)
      ),
    [activeDrivers, leaves, periodYear, today]
  );

  const totalPendingVacDays = useMemo(
    () =>
      balances.reduce(
        (acc, b) => acc + (b.remainingDays !== null && b.remainingDays > 0 ? b.remainingDays : 0),
        0
      ),
    [balances]
  );

  const missingHireDateCount = useMemo(
    () => balances.filter((b) => !b.entitlement.hasHireDate).length,
    [balances]
  );

  // Monthly Calendar Timeline data
  const { daysInMonth, firstIso, lastIso } = getMonthBounds(calYear, calMonth);
  const monthLeaves = useMemo(
    () =>
      scopedLeaves
        .filter(
          (l) =>
            l.status !== 'CANCELADA' &&
            l.start_date <= lastIso &&
            l.end_date >= firstIso
        )
        .sort((a, b) => a.start_date.localeCompare(b.start_date)),
    [scopedLeaves, firstIso, lastIso]
  );

  // Max simultaneous absences in selected month (overlap peak!)
  const maxOverlapInMonth = useMemo(() => {
    let peak = 0;
    for (let day = 1; day <= daysInMonth; day++) {
      const iso = `${calYear}-${String(calMonth + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const count = monthLeaves.filter((l) => l.start_date <= iso && l.end_date >= iso).length;
      if (count > peak) peak = count;
    }
    return peak;
  }, [monthLeaves, daysInMonth, calYear, calMonth]);

  // Filtered history list
  const filteredLeaves = useMemo(() => {
    const q = search.trim().toLowerCase();
    return scopedLeaves
      .filter((l) => {
        if (typeFilter === 'VACACIONES' && l.leave_type !== 'VACACIONES') return false;
        if (
          typeFilter === 'MEDICA_ART' &&
          l.leave_type !== 'LICENCIA_MEDICA' &&
          l.leave_type !== 'ART'
        )
          return false;
        if (
          typeFilter === 'OTRAS' &&
          (l.leave_type === 'VACACIONES' ||
            l.leave_type === 'LICENCIA_MEDICA' ||
            l.leave_type === 'ART')
        )
          return false;
        if (q) {
          const drv = driverMap.get(l.driver_id);
          const hay = `${drv?.full_name ?? ''} ${drv?.dni ?? ''} ${l.replacement_driver_name ?? ''} ${l.notes ?? ''} ${getLeaveTypeMeta(l.leave_type).label}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => b.start_date.localeCompare(a.start_date));
  }, [scopedLeaves, typeFilter, search, driverMap]);

  const filteredBalances = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return balances;
    return balances.filter((b) =>
      `${b.driver.full_name} ${b.driver.dni} ${b.driver.job_role ?? ''}`
        .toLowerCase()
        .includes(q)
    );
  }, [balances, search]);

  function shiftMonth(delta: number) {
    const next = new Date(calYear, calMonth + delta, 1);
    setCalYear(next.getFullYear());
    setCalMonth(next.getMonth());
  }

  async function handleDownloadVacationPdf(leave: DriverLeave) {
    const drv = driverMap.get(leave.driver_id);
    if (!drv) return;
    setActionError(null);
    setGeneratingPdfId(leave.id);
    try {
      const { generateVacationNoticePdf } = await import('../lib/vacationPdf');
      const { blob, filename } = await generateVacationNoticePdf(drv, leave);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 15_000);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'No se pudo generar el PDF de notificación.');
    } finally {
      setGeneratingPdfId(null);
    }
  }

  async function handleOpenCertificate(path: string) {
    setActionError(null);
    const url = await getSignedLeaveUrl(path);
    if (url) {
      window.open(url, '_blank', 'noopener,noreferrer');
    } else {
      setActionError('No se pudo abrir el archivo adjunto.');
    }
  }

  async function handleConfirmDelete() {
    if (!confirmDelete) return;
    setDeleting(true);
    setActionError(null);
    try {
      const oldCert = confirmDelete.certificate_path;
      const { error } = await supabase
        .from('driver_leaves')
        .delete()
        .eq('id', confirmDelete.id);
      if (error) throw error;
      if (oldCert) {
        await supabase.storage.from('licencias').remove([oldCert]).catch(() => {});
      }
      setConfirmDelete(null);
      await onReload();
    } catch (err) {
      setActionError(friendlyDbError(err, 'No se pudo eliminar el registro.'));
    } finally {
      setDeleting(false);
    }
  }

  function handleExportCsv() {
    downloadExcelCsv(
      `ProtoFlota_Vacaciones_${periodYear}_${today}.csv`,
      [
        'Empresa',
        'Chofer',
        'DNI',
        'Modalidad',
        'Puesto',
        'Fecha Ingreso',
        'Antigüedad',
        `Días Ley ${periodYear}`,
        `Gozados / Prog. ${periodYear}`,
        `Saldo Pendiente ${periodYear}`,
        'Patente Asignada',
      ],
      balances.map((b) => [
        companyLabel(b.driver.company),
        b.driver.full_name,
        b.driver.dni,
        b.driver.employment_type,
        b.driver.job_role ?? '',
        b.driver.hire_date ? formatDateAr(b.driver.hire_date) : 'Sin cargar',
        b.entitlement.seniorityLabel,
        b.entitlement.entitledDays ?? 'Sin ingreso',
        b.takenOrScheduledDays,
        b.remainingDays ?? 'Sin ingreso',
        driverPlateMap.get(b.driver.id) ?? '',
      ])
    );
  }

  return (
    <div className="space-y-5">
      {actionError && (
        <AlertBanner tone="danger" onDismiss={() => setActionError(null)}>
          {actionError}
        </AlertBanner>
      )}

      {/* 4-Column HR Telemetry Strip */}
      <MetricStrip columns={4}>
        <MetricCell
          label="Ausentes hoy"
          value={absentTodayLeaves.length}
          caption={
            absentTodayLeaves.length === 0
              ? 'Dotación completa en servicio'
              : 'En vacaciones o licencia hoy'
          }
          tone={absentTodayLeaves.length > 0 ? 'warn' : 'ok'}
          icon={<Users className="w-4 h-4" />}
        />
        <MetricCell
          label="Vacaciones (próx. 60 d)"
          value={upcoming60dVacations.length}
          caption="Programadas próximamente"
          tone="info"
          icon={<Palmtree className="w-4 h-4" />}
        />
        <MetricCell
          label="Lic. médica / ART activas"
          value={activeMedicalLeaves.length}
          caption="Bajas médicas en curso"
          tone={activeMedicalLeaves.length > 0 ? 'danger' : 'default'}
          icon={<HeartPulse className="w-4 h-4" />}
        />
        <MetricCell
          label={`Días pend. (${periodYear})`}
          value={`${totalPendingVacDays} d`}
          caption={
            missingHireDateCount > 0
              ? `${missingHireDateCount} chofer(es) sin fecha de ingreso`
              : 'Todos con antigüedad calculada'
          }
          tone="ok"
          icon={<CalendarDays className="w-4 h-4" />}
        />
      </MetricStrip>

      {/* Top Action & Filter Row */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 flex-1">
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="Buscar chofer, DNI, reemplazo o nota..."
            className="flex-1 min-w-[200px] max-w-md"
          />
          <div className="flex items-center gap-1.5">
            <span className="text-xs font-medium text-[var(--pf-ink-muted)]">Período:</span>
            <select
              value={periodYear}
              onChange={(e) => setPeriodYear(Number(e.target.value))}
              className="pf-input h-9 w-24 px-2.5 font-mono-tech text-xs font-semibold"
            >
              {[currentYear - 1, currentYear, currentYear + 1].map((yr) => (
                <option key={yr} value={yr}>
                  {yr}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" size="md" onClick={handleExportCsv}>
            <Download className="w-3.5 h-3.5" />
            Exportar Excel
          </Button>
          <Button
            variant="primary"
            size="md"
            onClick={() =>
              setLeaveModalState({
                editing: null,
                lockedDriver: null,
                defaultType: 'VACACIONES',
              })
            }
          >
            <Plus className="w-3.5 h-3.5" />
            Cargar Vacaciones / Licencia
          </Button>
        </div>
      </div>

      {/* Visual Monthly Overlap Timeline */}
      <section className="bg-[var(--pf-surface)] border border-[var(--pf-border)] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--pf-divider)] pb-3">
          <div>
            <p className="pf-eyebrow">Calendario de Superposiciones</p>
            <h3 className="text-sm font-semibold text-[var(--pf-ink)] mt-0.5 flex items-center gap-2">
              {MONTH_NAMES_ES[calMonth]} {calYear}
              {maxOverlapInMonth >= 2 && (
                <MetaTag variant="outline">
                  <AlertTriangle className="w-3 h-3 text-[var(--pf-warn)]" />
                  Hasta {maxOverlapInMonth} ausentes en simultáneo
                </MetaTag>
              )}
            </h3>
          </div>
          <div className="flex items-center gap-1.5">
            <Button variant="secondary" size="sm" onClick={() => shiftMonth(-1)}>
              <ChevronLeft className="w-3.5 h-3.5" />
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setCalYear(currentYear);
                setCalMonth(currentMonthIdx);
              }}
            >
              Hoy
            </Button>
            <Button variant="secondary" size="sm" onClick={() => shiftMonth(1)}>
              <ChevronRight className="w-3.5 h-3.5" />
            </Button>
          </div>
        </div>

        {monthLeaves.length === 0 ? (
          <p className="text-xs text-[var(--pf-ink-muted)] py-4 text-center">
            No hay vacaciones ni licencias registradas en {MONTH_NAMES_ES[calMonth]} {calYear}.
          </p>
        ) : (
          <div className="overflow-x-auto pb-1">
            <div className="min-w-[640px] space-y-2">
              {/* Day header strip */}
              <div className="grid grid-cols-[175px_1fr] gap-2 items-center">
                <span className="pf-col-header">Chofer / Tipo</span>
                <div
                  className="grid text-center font-mono-tech text-[10px] text-[var(--pf-ink-muted)]"
                  style={{ gridTemplateColumns: `repeat(${daysInMonth}, minmax(0, 1fr))` }}
                >
                  {Array.from({ length: daysInMonth }, (_, i) => {
                    const dayNum = i + 1;
                    const iso = `${calYear}-${String(calMonth + 1).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;
                    const isToday = iso === today;
                    const dow = new Date(calYear, calMonth, dayNum).getDay();
                    const isWeekend = dow === 0 || dow === 6;
                    return (
                      <div
                        key={dayNum}
                        className={`py-0.5 rounded-[2px] ${
                          isToday
                            ? 'bg-[var(--pf-brand)] text-white font-bold'
                            : isWeekend
                              ? 'text-[var(--pf-ink-faint)] bg-[var(--pf-inset-subtle)]'
                              : ''
                        }`}
                      >
                        {dayNum}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Leave Bars */}
              <div className="divide-y divide-[var(--pf-divider)] border-t border-[var(--pf-divider)]">
                {monthLeaves.map((leave) => {
                  const drv = driverMap.get(leave.driver_id);
                  const meta = getLeaveTypeMeta(leave.leave_type);
                  const clampedStart = leave.start_date < firstIso ? firstIso : leave.start_date;
                  const clampedEnd = leave.end_date > lastIso ? lastIso : leave.end_date;
                  const startDay = Number(clampedStart.slice(8, 10));
                  const endDay = Number(clampedEnd.slice(8, 10));
                  const spanDays = Math.max(1, endDay - startDay + 1);
                  const leftPct = ((startDay - 1) / daysInMonth) * 100;
                  const widthPct = (spanDays / daysInMonth) * 100;

                  return (
                    <div
                      key={leave.id}
                      className="grid grid-cols-[175px_1fr] gap-2 items-center py-1.5"
                    >
                      <button
                        type="button"
                        onClick={() =>
                          setLeaveModalState({
                            editing: leave,
                            lockedDriver: drv ?? null,
                            defaultType: leave.leave_type,
                          })
                        }
                        className="text-left min-w-0 hover:text-[var(--pf-brand)] transition cursor-pointer"
                      >
                        <p className="text-xs font-semibold text-[var(--pf-ink)] truncate">
                          {drv?.full_name ?? 'Chofer'}
                        </p>
                        <p className="text-[10px] text-[var(--pf-ink-muted)] truncate">
                          {meta.shortLabel}
                          {leave.replacement_driver_name
                            ? ` · Cubre: ${leave.replacement_driver_name}`
                            : ''}
                        </p>
                      </button>

                      <div className="relative h-6 bg-[var(--pf-inset-subtle)] rounded-[3px] overflow-hidden">
                        <button
                          type="button"
                          onClick={() =>
                            setLeaveModalState({
                              editing: leave,
                              lockedDriver: drv ?? null,
                              defaultType: leave.leave_type,
                            })
                          }
                          title={`${drv?.full_name ?? ''} · ${meta.label} (${formatDateAr(leave.start_date)} al ${formatDateAr(leave.end_date)} · ${leave.days_count}d)`}
                          style={{
                            left: `${leftPct}%`,
                            width: `${widthPct}%`,
                            backgroundColor: meta.barColor,
                          }}
                          className="absolute top-0.5 bottom-0.5 rounded-[2px] px-1.5 text-[10px] font-mono-tech font-semibold text-white truncate flex items-center hover:opacity-90 transition cursor-pointer"
                        >
                          {leave.days_count}d · {formatDateAr(leave.start_date).slice(0, 5)}–
                          {formatDateAr(leave.end_date).slice(0, 5)}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Vacation Balances Ledger per Driver */}
      <section className="space-y-3">
        <SectionHeader
          eyebrow={`Ley 20.744 · CCT 40/89 · Período ${periodYear}`}
          title="Saldos de Vacaciones por Chofer"
          meta={`${filteredBalances.length} chofer(es)`}
        />

        <div className="bg-[var(--pf-surface)] border border-[var(--pf-border)] overflow-hidden">
          <div className="hidden lg:grid lg:grid-cols-12 gap-3 px-4 py-2.5 bg-[var(--pf-inset-subtle)] border-b border-[var(--pf-border)] pf-col-header">
            <div className="col-span-3">Chofer / Empresa</div>
            <div className="col-span-2">Fecha Ingreso</div>
            <div className="col-span-2">Antigüedad / Escala</div>
            <div className="col-span-1 text-center">Ley</div>
            <div className="col-span-1 text-center">Gozados</div>
            <div className="col-span-1 text-center">Saldo</div>
            <div className="col-span-2 text-right">Acciones</div>
          </div>

          <div className="divide-y divide-[var(--pf-divider)]">
            {filteredBalances.map((b) => {
              const plate = driverPlateMap.get(b.driver.id);
              return (
                <div
                  key={b.driver.id}
                  className="pf-ledger-row px-4 py-2.5 grid grid-cols-1 lg:grid-cols-12 gap-2 lg:gap-3 items-center text-xs"
                >
                  <div className="lg:col-span-3 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <button
                        type="button"
                        onClick={() => onSelectDriver(b.driver.id)}
                        className="font-semibold text-sm text-[var(--pf-ink)] hover:text-[var(--pf-brand)] truncate cursor-pointer"
                      >
                        {b.driver.full_name}
                      </button>
                      {plate && <MetaTag>{plate}</MetaTag>}
                    </div>
                    <div className="flex items-center gap-2 mt-0.5">
                      <CompanyMarker company={b.driver.company} />
                      {b.driver.job_role && (
                        <span className="text-[11px] text-[var(--pf-ink-muted)] truncate">
                          {b.driver.job_role}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="lg:col-span-2">
                    {b.driver.hire_date ? (
                      <span className="font-mono-tech text-[var(--pf-ink)] font-medium">
                        {formatDateAr(b.driver.hire_date)}
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onEditDriver(b.driver)}
                        className="text-xs font-semibold text-[var(--pf-brand)] hover:underline cursor-pointer"
                      >
                        + Cargar fecha ingreso
                      </button>
                    )}
                  </div>

                  <div className="lg:col-span-2 text-[var(--pf-ink-secondary)]">
                    <span className="font-medium">{b.entitlement.seniorityLabel}</span>
                    {b.entitlement.isProportional && b.entitlement.hasHireDate && (
                      <p className="text-[10px] text-[var(--pf-ink-muted)]">Proporcional LCT</p>
                    )}
                  </div>

                  <div className="lg:col-span-3 grid grid-cols-3 gap-2 text-center bg-[var(--pf-inset-subtle)] lg:bg-transparent p-2 lg:p-0 rounded-[4px]">
                    <div>
                      <span className="block lg:hidden text-[10px] text-[var(--pf-ink-muted)]">Ley</span>
                      <span className="font-mono-tech font-semibold text-[var(--pf-ink)]">
                        {b.entitlement.entitledDays !== null ? `${b.entitlement.entitledDays} d` : '—'}
                      </span>
                    </div>
                    <div>
                      <span className="block lg:hidden text-[10px] text-[var(--pf-ink-muted)]">Gozados</span>
                      <span className="font-mono-tech font-semibold text-[var(--pf-ink-secondary)]">
                        {b.takenOrScheduledDays} d
                      </span>
                    </div>
                    <div>
                      <span className="block lg:hidden text-[10px] text-[var(--pf-ink-muted)]">Saldo</span>
                      <span
                        className={`font-mono-tech font-bold ${
                          b.remainingDays === null
                            ? 'text-[var(--pf-ink-faint)]'
                            : b.remainingDays < 0
                              ? 'text-[var(--pf-danger)]'
                              : b.remainingDays === 0
                                ? 'text-[var(--pf-ink-muted)]'
                                : 'text-[var(--pf-ok)]'
                        }`}
                      >
                        {b.remainingDays !== null ? `${b.remainingDays} d` : '—'}
                      </span>
                    </div>
                  </div>

                  <div className="lg:col-span-2 flex items-center justify-end gap-1.5">
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() =>
                        setLeaveModalState({
                          editing: null,
                          lockedDriver: b.driver,
                          defaultType: 'VACACIONES',
                        })
                      }
                    >
                      <Plus className="w-3 h-3" />
                      Vacaciones
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Full History of Vacations, Medical Leaves, ART, Francos */}
      <section className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <SectionHeader
            eyebrow="Historial y Certificados"
            title="Vacaciones, Licencias y Ausencias"
            meta={filteredLeaves.length}
          />
          <SegmentedFilter
            value={typeFilter}
            onChange={setTypeFilter}
            options={[
              { value: 'ALL', label: 'Todas' },
              { value: 'VACACIONES', label: 'Vacaciones' },
              { value: 'MEDICA_ART', label: 'Médica / ART' },
              { value: 'OTRAS', label: 'Francos / Faltas' },
            ]}
          />
        </div>

        {filteredLeaves.length === 0 ? (
          <EmptyState
            icon={<CalendarDays className="w-7 h-7" />}
            title="Sin vacaciones ni licencias registradas"
            description="Cargá las vacaciones programadas, licencias médicas o bajas ART de los choferes de Interprovincial y Otapeya."
            action={
              <Button
                variant="primary"
                size="sm"
                onClick={() =>
                  setLeaveModalState({
                    editing: null,
                    lockedDriver: null,
                    defaultType: 'VACACIONES',
                  })
                }
              >
                <Plus className="w-3.5 h-3.5" />
                Registrar primera ausencia
              </Button>
            }
          />
        ) : (
          <div className="bg-[var(--pf-surface)] border border-[var(--pf-border)] divide-y divide-[var(--pf-divider)]">
            {filteredLeaves.map((leave) => {
              const drv = driverMap.get(leave.driver_id);
              const meta = getLeaveTypeMeta(leave.leave_type);
              const effStatus = resolveEffectiveLeaveStatus(leave, today);
              const statusTone =
                effStatus === 'EN_CURSO'
                  ? 'warn'
                  : effStatus === 'PROGRAMADA'
                    ? 'info'
                    : effStatus === 'CANCELADA'
                      ? 'neutral'
                      : 'ok';

              return (
                <div
                  key={leave.id}
                  className="p-3.5 sm:px-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 text-xs hover:bg-[var(--pf-surface-hover)] transition"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <StatusBadge tone={meta.tone}>{meta.shortLabel}</StatusBadge>
                      <StatusBadge tone={statusTone} showDot={effStatus === 'EN_CURSO'}>
                        {getLeaveStatusLabel(effStatus)}
                      </StatusBadge>
                      {leave.vacation_period && (
                        <MetaTag variant="outline">Período {leave.vacation_period}</MetaTag>
                      )}
                      <CompanyMarker company={leave.company} />
                    </div>

                    <div className="flex items-center gap-2 flex-wrap">
                      <button
                        type="button"
                        onClick={() => drv && onSelectDriver(drv.id)}
                        className="font-semibold text-sm text-[var(--pf-ink)] hover:text-[var(--pf-brand)] cursor-pointer"
                      >
                        {drv?.full_name ?? 'Chofer'}
                      </button>
                      <span className="font-mono-tech text-[var(--pf-ink-secondary)]">
                        {formatDateAr(leave.start_date)} → {formatDateAr(leave.end_date)} (
                        <strong>{leave.days_count}d</strong>)
                      </span>
                      <span className="text-[var(--pf-ink-muted)]">
                        · Reincorpora {formatDateAr(addDaysIso(leave.end_date, 1))}
                      </span>
                    </div>

                    <div className="flex items-center gap-3 flex-wrap text-[var(--pf-ink-muted)]">
                      {leave.replacement_driver_name && (
                        <span className="inline-flex items-center gap-1 text-[var(--pf-ink-secondary)] font-medium">
                          <UserCheck className="w-3.5 h-3.5 text-[var(--pf-accent)]" />
                          Cubre: {leave.replacement_driver_name}
                        </span>
                      )}
                      {leave.notes && <span className="truncate max-w-md">{leave.notes}</span>}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 flex-wrap shrink-0">
                    {leave.leave_type === 'VACACIONES' && drv && (
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={generatingPdfId === leave.id}
                        onClick={() => handleDownloadVacationPdf(leave)}
                        title="Descargar Notificación de Vacaciones en PDF lista para firmar"
                      >
                        {generatingPdfId === leave.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <FileDown className="w-3.5 h-3.5 text-[var(--pf-brand)]" />
                        )}
                        Notificación PDF
                      </Button>
                    )}

                    {leave.certificate_path && (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => handleOpenCertificate(leave.certificate_path!)}
                      >
                        <ExternalLink className="w-3 h-3" />
                        Adjunto
                      </Button>
                    )}

                    <IconButton
                      variant="tertiary"
                      size="sm"
                      title="Editar"
                      onClick={() =>
                        setLeaveModalState({
                          editing: leave,
                          lockedDriver: drv ?? null,
                          defaultType: leave.leave_type,
                        })
                      }
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </IconButton>

                    <IconButton
                      variant="danger-ghost"
                      size="sm"
                      title="Eliminar"
                      onClick={() => setConfirmDelete(leave)}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </IconButton>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {leaveModalState && (
        <DriverLeaveModal
          drivers={drivers}
          allDrivers={allDrivers}
          leaves={leaves}
          userId={userId}
          editingLeave={leaveModalState.editing}
          lockedDriver={leaveModalState.lockedDriver}
          defaultLeaveType={leaveModalState.defaultType}
          defaultPeriodYear={periodYear}
          onClose={() => setLeaveModalState(null)}
          onSaved={onReload}
        />
      )}

      {confirmDelete && (
        <ConfirmDialog
          tone="danger"
          title="Eliminar registro de licencia / vacaciones"
          description={
            <>
              Se eliminará el registro de{' '}
              <strong>{getLeaveTypeMeta(confirmDelete.leave_type).label}</strong> (
              <span className="font-mono-tech">
                {formatDateAr(confirmDelete.start_date)} al {formatDateAr(confirmDelete.end_date)}
              </span>
              ).
            </>
          }
          consequence="Si tenía un certificado o PDF adjunto, también se borrará de la nube."
          confirmLabel="Eliminar registro"
          busy={deleting}
          onConfirm={handleConfirmDelete}
          onCancel={() => setConfirmDelete(null)}
        />
      )}
    </div>
  );
}

/**
 * Compact Vacaciones & Licencias panel embedded inside a single Driver's Dossier.
 */
export function DriverDossierLeavesCard({
  driver,
  allDrivers,
  leaves,
  userId,
  onEditDriver,
  onReload,
}: {
  driver: Driver;
  allDrivers: Driver[];
  leaves: DriverLeave[];
  userId: string;
  onEditDriver: () => void;
  onReload: () => Promise<void>;
}) {
  const today = todayLocalIso();
  const currentYear = Number(today.slice(0, 4));
  const [modalState, setModalState] = useState<{
    editing: DriverLeave | null;
    defaultType: LeaveType;
  } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<DriverLeave | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [generatingPdfId, setGeneratingPdfId] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const driverLeaves = useMemo(
    () =>
      leaves
        .filter((l) => l.driver_id === driver.id)
        .sort((a, b) => b.start_date.localeCompare(a.start_date)),
    [leaves, driver.id]
  );

  const balance = useMemo(
    () => computeDriverVacationBalance(driver, leaves, currentYear, today),
    [driver, leaves, currentYear, today]
  );

  async function handlePdf(leave: DriverLeave) {
    setErrMsg(null);
    setGeneratingPdfId(leave.id);
    try {
      const { generateVacationNoticePdf } = await import('../lib/vacationPdf');
      const { blob, filename } = await generateVacationNoticePdf(driver, leave);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 15_000);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'No se pudo generar el PDF.');
    } finally {
      setGeneratingPdfId(null);
    }
  }

  async function handleDelete() {
    if (!confirmDelete) return;
    setDeleting(true);
    setErrMsg(null);
    try {
      const oldCert = confirmDelete.certificate_path;
      const { error } = await supabase.from('driver_leaves').delete().eq('id', confirmDelete.id);
      if (error) throw error;
      if (oldCert) {
        await supabase.storage.from('licencias').remove([oldCert]).catch(() => {});
      }
      setConfirmDelete(null);
      await onReload();
    } catch (err) {
      setErrMsg(friendlyDbError(err, 'No se pudo eliminar.'));
    } finally {
      setDeleting(false);
    }
  }

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <SectionHeader
          eyebrow={`Personal · Período ${currentYear}`}
          title="Vacaciones y Licencias del Chofer"
          meta={driverLeaves.length}
        />
        <Button
          variant="secondary"
          size="sm"
          onClick={() => setModalState({ editing: null, defaultType: 'VACACIONES' })}
        >
          <Plus className="w-3.5 h-3.5" />
          Cargar vacaciones / licencia
        </Button>
      </div>

      {errMsg && (
        <AlertBanner tone="danger" onDismiss={() => setErrMsg(null)}>
          {errMsg}
        </AlertBanner>
      )}

      {/* Vacation Entitlement Strip */}
      <div className="p-3.5 rounded-[4px] bg-[var(--pf-surface)] border border-[var(--pf-border)] flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
        {balance.entitlement.hasHireDate && balance.entitlement.entitledDays !== null ? (
          <>
            <div>
              <p className="font-semibold text-[var(--pf-ink)] flex items-center gap-1.5">
                <Palmtree className="w-3.5 h-3.5 text-[var(--pf-ok)]" />
                Vacaciones {currentYear} · Antigüedad: {balance.entitlement.seniorityLabel}
              </p>
              <p className="text-[var(--pf-ink-muted)] mt-0.5">{balance.entitlement.ruleLabel}</p>
            </div>
            <div className="flex items-center gap-4 font-mono-tech shrink-0">
              <div>
                <span className="text-[10px] text-[var(--pf-ink-muted)] block">Corresponden</span>
                <strong className="text-sm text-[var(--pf-ink)]">
                  {balance.entitlement.entitledDays} d
                </strong>
              </div>
              <div>
                <span className="text-[10px] text-[var(--pf-ink-muted)] block">Gozados/Prog.</span>
                <strong className="text-sm text-[var(--pf-ink-secondary)]">
                  {balance.takenOrScheduledDays} d
                </strong>
              </div>
              <div>
                <span className="text-[10px] text-[var(--pf-ink-muted)] block">Pendientes</span>
                <strong
                  className={`text-sm ${
                    (balance.remainingDays ?? 0) < 0
                      ? 'text-[var(--pf-danger)]'
                      : 'text-[var(--pf-ok)]'
                  }`}
                >
                  {balance.remainingDays} d
                </strong>
              </div>
            </div>
          </>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-2 w-full">
            <span className="text-[var(--pf-ink-secondary)]">
              Cargá la <strong>Fecha de ingreso</strong> en la ficha laboral para calcular automáticamente los días de vacaciones por ley (14 / 21 / 28 / 35 días).
            </span>
            <Button variant="secondary" size="sm" onClick={onEditDriver}>
              Completar ficha laboral
            </Button>
          </div>
        )}
      </div>

      {driverLeaves.length === 0 ? (
        <p className="text-xs text-[var(--pf-ink-muted)] py-2">
          Sin vacaciones, licencias médicas ni faltas registradas para este chofer todavía.
        </p>
      ) : (
        <div className="divide-y divide-[var(--pf-border)] border-b border-[var(--pf-border)]">
          {driverLeaves.map((leave) => {
            const meta = getLeaveTypeMeta(leave.leave_type);
            const effStatus = resolveEffectiveLeaveStatus(leave, today);
            return (
              <div
                key={leave.id}
                className="py-2.5 px-1 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-2 flex-wrap">
                    <StatusBadge tone={meta.tone}>{meta.shortLabel}</StatusBadge>
                    <span className="font-mono-tech font-semibold text-[var(--pf-ink)]">
                      {formatDateAr(leave.start_date)} → {formatDateAr(leave.end_date)} ({leave.days_count}d)
                    </span>
                    <MetaTag variant="outline">{getLeaveStatusLabel(effStatus)}</MetaTag>
                  </div>
                  <p className="text-[var(--pf-ink-muted)]">
                    {leave.vacation_period ? `Período ${leave.vacation_period}` : ''}
                    {leave.replacement_driver_name
                      ? `${leave.vacation_period ? ' · ' : ''}Cubre: ${leave.replacement_driver_name}`
                      : ''}
                    {leave.notes ? ` · ${leave.notes}` : ''}
                  </p>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {leave.leave_type === 'VACACIONES' && (
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={generatingPdfId === leave.id}
                      onClick={() => handlePdf(leave)}
                    >
                      {generatingPdfId === leave.id ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <FileDown className="w-3 h-3 text-[var(--pf-brand)]" />
                      )}
                      PDF
                    </Button>
                  )}
                  {leave.certificate_path && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={async () => {
                        const url = await getSignedLeaveUrl(leave.certificate_path!);
                        if (url) window.open(url, '_blank', 'noopener,noreferrer');
                      }}
                    >
                      <FileText className="w-3 h-3" />
                      Certif.
                    </Button>
                  )}
                  <IconButton
                    variant="tertiary"
                    size="sm"
                    title="Editar"
                    onClick={() =>
                      setModalState({ editing: leave, defaultType: leave.leave_type })
                    }
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                  </IconButton>
                  <IconButton
                    variant="danger-ghost"
                    size="sm"
                    title="Eliminar"
                    onClick={() => setConfirmDelete(leave)}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </IconButton>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {modalState && (
        <DriverLeaveModal
          drivers={[driver]}
          allDrivers={allDrivers}
          leaves={leaves}
          userId={userId}
          editingLeave={modalState.editing}
          lockedDriver={driver}
          defaultLeaveType={modalState.defaultType}
          onClose={() => setModalState(null)}
          onSaved={onReload}
        />
      )}

      {confirmDelete && (
        <ConfirmDialog
          tone="danger"
          title="Eliminar licencia / vacaciones"
          description={`Se eliminará el registro del ${formatDateAr(confirmDelete.start_date)} al ${formatDateAr(confirmDelete.end_date)}.`}
          consequence="Esta acción es irreversible."
          confirmLabel="Eliminar"
          busy={deleting}
          onConfirm={handleDelete}
          onCancel={() => setConfirmDelete(null)}
        />
      )}
    </section>
  );
}
