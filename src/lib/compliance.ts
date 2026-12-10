import type {
  ActiveSet,
  ComplianceDocument,
  DocumentRequirement,
  Driver,
  EntityEvaluation,
  EvaluatedItem,
  ItemTrafficStatus,
  OverallAptitude,
  Vehicle,
} from '../types/fleet';

export function todayLocalIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to legacy fallback (e.g. non-HTTPS local LAN origin)
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export function friendlyDbError(err: unknown, fallback = 'Ocurrió un error al guardar los datos.'): string {
  const msg = err instanceof Error ? err.message : typeof err === 'object' && err && 'message' in err ? String((err as { message: unknown }).message) : '';
  if (!msg) return fallback;
  if (msg.includes('vehicles_plate_key')) return 'Ya existe otra unidad registrada con esa patente.';
  if (msg.includes('drivers_dni_key')) return 'Ya existe otro chofer registrado con ese DNI.';
  if (msg.includes('ot_providers_name_key')) return 'Ya existe un proveedor registrado con ese nombre.';
  if (msg.includes('document_requirements_code_key')) return 'Ya existe un requisito con ese código interno. Intentá nuevamente.';
  if (msg.includes('gps_integrations_https_url_check')) return 'La URL del proveedor GPS no es válida. Debe usar HTTPS y un dominio público válido.';
  if (msg.includes('work_orders_non_negative_amounts_check')) return 'Los montos y litros deben ser mayores o iguales a 0.';
  return msg;
}

export function daysUntilDate(dateStr: string | null): number | null {
  if (!dateStr) return null;
  const datePart = dateStr.includes('T') ? dateStr.slice(0, 10) : dateStr;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const [y, m, d] = datePart.split('-').map(Number);
  if (!y || !m || !d) return null;
  const target = new Date(y, m - 1, d);
  target.setHours(0, 0, 0, 0);
  const diffMs = target.getTime() - today.getTime();
  return Math.round(diffMs / (1000 * 60 * 60 * 24));
}

export function formatDateAr(dateStr: string | null): string {
  if (!dateStr) return 'Sin fecha';
  const datePart = dateStr.includes('T') ? dateStr.slice(0, 10) : dateStr;
  const [y, m, d] = datePart.split('-');
  if (!y || !m || !d) return dateStr;
  return `${d}/${m}/${y}`;
}

export function getApplicableRequirementsForDriver(
  driver: Driver,
  requirements: DocumentRequirement[]
): DocumentRequirement[] {
  return requirements
    .filter((req) => {
      if (!req.is_active || req.entity_type !== 'DRIVER') return false;
      if (req.applies_to_employment !== 'ALL' && req.applies_to_employment !== driver.employment_type) {
        return false;
      }
      if (
        req.applies_to_scope !== 'ALL' &&
        driver.operation_scope !== 'AMBOS' &&
        req.applies_to_scope !== driver.operation_scope
      ) {
        return false;
      }
      return true;
    })
    .sort((a, b) => a.sort_order - b.sort_order);
}

export function getApplicableRequirementsForVehicle(
  vehicle: Vehicle,
  requirements: DocumentRequirement[]
): DocumentRequirement[] {
  return requirements
    .filter((req) => {
      if (!req.is_active || req.entity_type !== vehicle.asset_type) return false;
      if (req.applies_to_ownership !== 'ALL' && req.applies_to_ownership !== vehicle.ownership) {
        return false;
      }
      if (
        req.applies_to_scope !== 'ALL' &&
        vehicle.operation_scope !== 'AMBOS' &&
        req.applies_to_scope !== vehicle.operation_scope
      ) {
        return false;
      }
      if (req.requires_senasa_flag && !vehicle.has_senasa) {
        return false;
      }
      return true;
    })
    .sort((a, b) => a.sort_order - b.sort_order);
}

export function evaluateSingleRequirement(
  req: DocumentRequirement,
  doc: ComplianceDocument | null
): EvaluatedItem {
  if (!doc || doc.status === 'PENDIENTE') {
    return {
      requirement: req,
      document: doc,
      status: 'FALTANTE',
      daysLeft: null,
      reason: 'Falta presentar',
    };
  }

  if (doc.status === 'RECHAZADO') {
    return {
      requirement: req,
      document: doc,
      status: 'FALTANTE',
      daysLeft: null,
      reason: doc.notes ? `Rechazado: ${doc.notes}` : 'Documento rechazado — presentar nuevamente',
    };
  }

  // Presentado: verificar vencimiento si aplica
  const daysLeft = req.has_expiration ? daysUntilDate(doc.expiration_date) : null;

  if (req.has_expiration) {
    if (daysLeft === null) {
      return {
        requirement: req,
        document: doc,
        status: 'FALTANTE',
        daysLeft: null,
        reason: 'Falta cargar fecha de vencimiento',
      };
    }
    if (daysLeft < 0) {
      return {
        requirement: req,
        document: doc,
        status: 'VENCIDO',
        daysLeft,
        reason: `Vencido hace ${Math.abs(daysLeft)} día${Math.abs(daysLeft) === 1 ? '' : 's'} (${formatDateAr(doc.expiration_date)})`,
      };
    }
  }

  // Verificar cláusula obligatoria (ej. No repetición a favor de Interprovincial)
  if (req.requires_clause_check && !doc.clause_verified) {
    return {
      requirement: req,
      document: doc,
      status: 'SIN_CLAUSULA',
      daysLeft,
      reason: req.clause_label || 'Falta verificar cláusula de no repetición a favor de Interprovincial',
    };
  }

  if (req.has_expiration && daysLeft !== null && daysLeft <= req.warning_days) {
    return {
      requirement: req,
      document: doc,
      status: 'POR_VENCER',
      daysLeft,
      reason:
        daysLeft === 0
          ? 'Vence HOY'
          : `Vence en ${daysLeft} día${daysLeft === 1 ? '' : 's'} (${formatDateAr(doc.expiration_date)})`,
    };
  }

  return {
    requirement: req,
    document: doc,
    status: 'VIGENTE',
    daysLeft,
    reason: req.has_expiration && doc.expiration_date ? `Vigente hasta ${formatDateAr(doc.expiration_date)}` : 'Presentado y vigente',
  };
}

function summarizeItems(items: EvaluatedItem[]): EntityEvaluation {
  const mandatory = items.filter((i) => i.requirement.is_mandatory);
  const blocking = mandatory.filter(
    (i) => i.status === 'FALTANTE' || i.status === 'VENCIDO' || i.status === 'SIN_CLAUSULA'
  );
  const warnings = mandatory.filter((i) => i.status === 'POR_VENCER');
  const completedMandatory = mandatory.length - blocking.length;

  let aptitude: OverallAptitude = 'APTO';
  if (blocking.length > 0) aptitude = 'NO_APTO';
  else if (warnings.length > 0) aptitude = 'POR_VENCER';

  const progressPercent =
    mandatory.length === 0 ? 100 : Math.round((completedMandatory / mandatory.length) * 100);

  return {
    aptitude,
    items,
    totalMandatory: mandatory.length,
    completedMandatory,
    blockingCount: blocking.length,
    warningCount: warnings.length,
    progressPercent,
  };
}

export function evaluateDriver(
  driver: Driver,
  requirements: DocumentRequirement[],
  documents: ComplianceDocument[]
): EntityEvaluation {
  const applicable = getApplicableRequirementsForDriver(driver, requirements);
  const docMap = new Map<string, ComplianceDocument>();
  for (const d of documents) {
    if (d.driver_id === driver.id) docMap.set(d.requirement_id, d);
  }
  const items = applicable.map((req) => evaluateSingleRequirement(req, docMap.get(req.id) ?? null));
  return summarizeItems(items);
}

export function evaluateVehicle(
  vehicle: Vehicle,
  requirements: DocumentRequirement[],
  documents: ComplianceDocument[]
): EntityEvaluation {
  const applicable = getApplicableRequirementsForVehicle(vehicle, requirements);
  const docMap = new Map<string, ComplianceDocument>();
  for (const d of documents) {
    if (d.vehicle_id === vehicle.id) docMap.set(d.requirement_id, d);
  }
  const items = applicable.map((req) => evaluateSingleRequirement(req, docMap.get(req.id) ?? null));
  return summarizeItems(items);
}

export interface ActiveSetEvaluation {
  set: ActiveSet;
  tractor: Vehicle | undefined;
  semi: Vehicle | undefined;
  driver: Driver | undefined;
  tractorEval: EntityEvaluation | null;
  semiEval: EntityEvaluation | null;
  driverEval: EntityEvaluation | null;
  overall: OverallAptitude;
  blockers: string[];
  warnings: string[];
}

export function evaluateActiveSet(
  set: ActiveSet,
  vehicles: Vehicle[],
  drivers: Driver[],
  requirements: DocumentRequirement[],
  documents: ComplianceDocument[]
): ActiveSetEvaluation {
  const tractor = vehicles.find((v) => v.id === set.tractor_id);
  const semi = set.semi_id ? vehicles.find((v) => v.id === set.semi_id) : undefined;
  const driver = set.driver_id ? drivers.find((d) => d.id === set.driver_id) : undefined;

  const tractorEval = tractor ? evaluateVehicle(tractor, requirements, documents) : null;
  const semiEval = semi ? evaluateVehicle(semi, requirements, documents) : null;
  const driverEval = driver ? evaluateDriver(driver, requirements, documents) : null;

  const blockers: string[] = [];
  const warnings: string[] = [];

  if (!tractor) {
    blockers.push('Falta asignar unidad motriz');
  } else {
    if (tractor.status !== 'ACTIVO') blockers.push(`Tractor ${tractor.plate} está en ${tractor.status}`);
    tractorEval?.items.forEach((it) => {
      if (!it.requirement.is_mandatory) return;
      if (it.status === 'FALTANTE' || it.status === 'VENCIDO' || it.status === 'SIN_CLAUSULA') {
        blockers.push(`Tractor ${tractor.plate}: ${it.requirement.name} (${it.reason})`);
      } else if (it.status === 'POR_VENCER') {
        warnings.push(`Tractor ${tractor.plate}: ${it.requirement.name} (${it.reason})`);
      }
    });
  }

  if (semi) {
    if (semi.status !== 'ACTIVO') blockers.push(`Semi ${semi.plate} está en ${semi.status}`);
    semiEval?.items.forEach((it) => {
      if (!it.requirement.is_mandatory) return;
      if (it.status === 'FALTANTE' || it.status === 'VENCIDO' || it.status === 'SIN_CLAUSULA') {
        blockers.push(`Semi ${semi.plate}: ${it.requirement.name} (${it.reason})`);
      } else if (it.status === 'POR_VENCER') {
        warnings.push(`Semi ${semi.plate}: ${it.requirement.name} (${it.reason})`);
      }
    });
  }

  if (!driver) {
    warnings.push('Sin chofer asignado todavía');
  } else {
    if (driver.onboarding_status === 'SUSPENDIDO' || driver.onboarding_status === 'BAJA') {
      blockers.push(`Chofer ${driver.full_name} figura como ${driver.onboarding_status}`);
    }
    driverEval?.items.forEach((it) => {
      if (!it.requirement.is_mandatory) return;
      if (it.status === 'FALTANTE' || it.status === 'VENCIDO' || it.status === 'SIN_CLAUSULA') {
        blockers.push(`Chofer ${driver.full_name}: ${it.requirement.name} (${it.reason})`);
      } else if (it.status === 'POR_VENCER') {
        warnings.push(`Chofer ${driver.full_name}: ${it.requirement.name} (${it.reason})`);
      }
    });
  }

  let overall: OverallAptitude = 'APTO';
  if (blockers.length > 0) overall = 'NO_APTO';
  else if (warnings.length > 0) overall = 'POR_VENCER';

  return {
    set,
    tractor,
    semi,
    driver,
    tractorEval,
    semiEval,
    driverEval,
    overall,
    blockers,
    warnings,
  };
}

export function cleanWhatsAppPhone(phone: string | null): string {
  if (!phone) return '';
  let digits = phone.replace(/[^\d]/g, '');
  if (!digits) return '';

  // Remove leading international 00 if present
  if (digits.startsWith('00')) digits = digits.slice(2);

  // Already has Argentina country code 54
  if (digits.startsWith('54')) {
    let rest = digits.slice(2);
    if (rest.startsWith('9')) {
      rest = rest.slice(1);
    }
    // Strip leading 0 on area code if user typed 540291...
    if (rest.startsWith('0')) rest = rest.slice(1);
    // Remove local "15" after area code (2, 3 or 4 digit area code) if 12 digits total
    if (rest.length === 12) {
      if (rest.startsWith('1115')) rest = '11' + rest.slice(4);
      else if (rest.slice(3, 5) === '15') rest = rest.slice(0, 3) + rest.slice(5);
      else if (rest.slice(4, 6) === '15') rest = rest.slice(0, 4) + rest.slice(6);
    }
    return `549${rest}`;
  }

  // Local Argentine format: strip leading 0 (e.g. 0291...)
  if (digits.startsWith('0')) digits = digits.slice(1);

  // Strip "15" after area code (e.g. 291155161388 -> 2915161388, 111555551234 -> 1155551234)
  if (digits.length === 12) {
    if (digits.startsWith('1115')) digits = '11' + digits.slice(4);
    else if (digits.slice(3, 5) === '15') digits = digits.slice(0, 3) + digits.slice(5);
    else if (digits.slice(4, 6) === '15') digits = digits.slice(0, 4) + digits.slice(6);
  }

  // Standard 10-digit Argentine mobile (area code + subscriber, e.g. 2915161388 or 1155551234)
  if (digits.length === 10) {
    return `549${digits}`;
  }

  return digits;
}

export function buildDriverWhatsAppMessage(
  driver: Driver,
  evaluation: EntityEvaluation,
  includeWarnings = true
): { text: string; pendingCount: number } {
  const firstName = driver.full_name.trim().split(' ')[0] || driver.full_name;
  const companyText = companyLabel(driver.company);
  const mandatoryItems = evaluation.items.filter((i) => i.requirement.is_mandatory);
  const blocking = mandatoryItems.filter(
    (i) => i.status === 'FALTANTE' || i.status === 'VENCIDO' || i.status === 'SIN_CLAUSULA'
  );
  const warnings = includeWarnings
    ? mandatoryItems.filter((i) => i.status === 'POR_VENCER')
    : [];

  const totalPending = blocking.length + warnings.length;

  if (totalPending === 0) {
    return {
      text: `Hola ${firstName}, te confirmamos desde Administración que tu documentación está 100% al día y ya figurás APTO para operar. ¡Gracias!`,
      pendingCount: 0,
    };
  }

  const lines: string[] = [];
  if (driver.onboarding_status === 'EN_ALTA') {
    lines.push(
      `Hola ${firstName}, para completar tu alta y quedar APTO para salir a ruta con ${companyText} necesitamos que nos envíes/acerques a Administración:`
    );
  } else {
    lines.push(
      `Hola ${firstName}, desde Administración te avisamos que para mantenerte APTO para operar necesitás actualizar:`
    );
  }

  lines.push('');
  let idx = 1;
  for (const item of blocking) {
    const extra =
      item.status === 'SIN_CLAUSULA'
        ? ` — ⚠️ ${item.requirement.clause_label || `Debe incluir cláusula de no repetición a favor de ${companyText}`}`
        : item.status === 'VENCIDO'
          ? ` — ❌ ${item.reason}`
          : ' — ❌ Falta presentar';
    lines.push(`${idx}) *${item.requirement.name}*${extra}`);
    idx++;
  }

  for (const item of warnings) {
    lines.push(`${idx}) *${item.requirement.name}* — ⏳ ${item.reason}`);
    idx++;
  }

  lines.push('');
  lines.push('Apenas lo tengas envianos la foto o PDF por este medio. ¡Muchas gracias!');

  return {
    text: lines.join('\n'),
    pendingCount: totalPending,
  };
}

export function getWhatsAppUrl(phone: string | null, message: string): string {
  const cleaned = cleanWhatsAppPhone(phone);
  const encoded = encodeURIComponent(message);
  return cleaned ? `https://wa.me/${cleaned}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
}

export function statusBadgeStyle(status: ItemTrafficStatus | OverallAptitude): string {
  switch (status) {
    case 'APTO':
    case 'VIGENTE':
      return 'bg-[var(--pf-ok-soft)] text-[var(--pf-ok)] border-[var(--pf-ok-border)]';
    case 'POR_VENCER':
      return 'bg-[var(--pf-warn-soft)] text-[var(--pf-warn)] border-[var(--pf-warn-border)]';
    case 'NO_APTO':
    case 'VENCIDO':
    case 'FALTANTE':
    case 'SIN_CLAUSULA':
      return 'bg-[var(--pf-danger-soft)] text-[var(--pf-danger)] border-[var(--pf-danger-border)]';
  }
}

export function companyLabel(company: 'INTERPROVINCIAL' | 'OTAPEYA'): string {
  return company === 'OTAPEYA' ? 'Otapeya' : 'Interprovincial';
}

export function companyBadgeStyle(company: 'INTERPROVINCIAL' | 'OTAPEYA'): string {
  return company === 'OTAPEYA'
    ? 'bg-[var(--pf-info-soft)] text-[var(--pf-info)] border-[var(--pf-info-border)]'
    : 'bg-[var(--pf-accent-soft)] text-[var(--pf-accent)] border-[var(--pf-accent-border)]';
}

export function statusLabel(status: ItemTrafficStatus | OverallAptitude): string {
  switch (status) {
    case 'APTO':
      return 'APTO';
    case 'VIGENTE':
      return 'VIGENTE';
    case 'POR_VENCER':
      return 'POR VENCER';
    case 'NO_APTO':
      return 'NO APTO';
    case 'VENCIDO':
      return 'VENCIDO';
    case 'FALTANTE':
      return 'FALTANTE';
    case 'SIN_CLAUSULA':
      return 'FALTA CLÁUSULA';
  }
}
