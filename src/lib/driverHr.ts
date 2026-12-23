import type { Driver, DriverLeave, LeaveStatus, LeaveType } from '../types/fleet';
import { todayLocalIso } from './compliance';

export interface LeaveTypeMeta {
  value: LeaveType;
  label: string;
  shortLabel: string;
  tone: 'ok' | 'warn' | 'danger' | 'info' | 'neutral';
  barColor: string;
}

export const LEAVE_TYPES: readonly LeaveTypeMeta[] = [
  {
    value: 'VACACIONES',
    label: 'Vacaciones (Lic. Anual)',
    shortLabel: 'Vacaciones',
    tone: 'ok',
    barColor: '#136b4b',
  },
  {
    value: 'LICENCIA_MEDICA',
    label: 'Licencia Médica / Carpeta',
    shortLabel: 'Lic. Médica',
    tone: 'danger',
    barColor: '#c23026',
  },
  {
    value: 'ART',
    label: 'Accidente / Baja ART',
    shortLabel: 'Baja ART',
    tone: 'danger',
    barColor: '#9f1d1d',
  },
  {
    value: 'FRANCO',
    label: 'Franco Compensatorio',
    shortLabel: 'Franco',
    tone: 'info',
    barColor: '#1f4e73',
  },
  {
    value: 'FALTA_CON_AVISO',
    label: 'Falta con Aviso',
    shortLabel: 'Falta c/ aviso',
    tone: 'warn',
    barColor: '#b56200',
  },
  {
    value: 'FALTA_SIN_AVISO',
    label: 'Falta sin Aviso',
    shortLabel: 'Falta s/ aviso',
    tone: 'danger',
    barColor: '#c23026',
  },
  {
    value: 'SUSPENSION',
    label: 'Suspensión Disciplinaria',
    shortLabel: 'Suspensión',
    tone: 'warn',
    barColor: '#7c4a03',
  },
  {
    value: 'OTRA',
    label: 'Otra Licencia (Estudio / Nac. / Matrim.)',
    shortLabel: 'Otra Lic.',
    tone: 'neutral',
    barColor: '#4e5d6c',
  },
];

export const JOB_ROLE_PRESETS = [
  'Conductor 1ª Cat. Larga Distancia',
  'Conductor Distribución Local',
  'Acompañante / Reparto',
  'Operador SAMPI / Depósito',
  'Fletero / Tercero',
] as const;

export function getLeaveTypeMeta(type: LeaveType): LeaveTypeMeta {
  return LEAVE_TYPES.find((t) => t.value === type) ?? LEAVE_TYPES[LEAVE_TYPES.length - 1];
}

export function getLeaveStatusLabel(status: LeaveStatus): string {
  switch (status) {
    case 'PROGRAMADA':
      return 'Programada';
    case 'EN_CURSO':
      return 'En curso';
    case 'FINALIZADA':
      return 'Finalizada';
    case 'CANCELADA':
      return 'Cancelada';
  }
}

/**
 * Computes effective live status based on today's date when not manually cancelled.
 */
export function resolveEffectiveLeaveStatus(leave: DriverLeave, todayIso = todayLocalIso()): LeaveStatus {
  if (leave.status === 'CANCELADA') return 'CANCELADA';
  if (leave.start_date <= todayIso && leave.end_date >= todayIso) return 'EN_CURSO';
  if (leave.end_date < todayIso) return 'FINALIZADA';
  return 'PROGRAMADA';
}

export function calcInclusiveDays(startIso: string, endIso: string): number {
  if (!startIso || !endIso) return 1;
  const start = new Date(`${startIso}T00:00:00`);
  const end = new Date(`${endIso}T00:00:00`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) return 1;
  return Math.round((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)) + 1;
}

export function addDaysIso(dateIso: string, days: number): string {
  const dt = new Date(`${dateIso}T00:00:00`);
  if (Number.isNaN(dt.getTime())) return dateIso;
  dt.setDate(dt.getDate() + days);
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export interface VacationEntitlement {
  hasHireDate: boolean;
  yearsAtPeriodEnd: number;
  seniorityLabel: string;
  entitledDays: number | null;
  ruleLabel: string;
  isProportional: boolean;
}

/**
 * Calculates Argentine LCT Art. 150 / CCT 40/89 annual vacation entitlement
 * computed as of December 31 of the requested vacation period year.
 */
export function computeVacationEntitlement(
  hireDateIso: string | null | undefined,
  periodYear: number,
  todayIso = todayLocalIso()
): VacationEntitlement {
  if (!hireDateIso) {
    return {
      hasHireDate: false,
      yearsAtPeriodEnd: 0,
      seniorityLabel: 'Sin fecha de ingreso',
      entitledDays: null,
      ruleLabel: 'Cargá la fecha de ingreso para calcular días por ley',
      isProportional: false,
    };
  }

  const hire = new Date(`${hireDateIso}T00:00:00`);
  const refToday = new Date(`${todayIso}T00:00:00`);
  const periodEnd = new Date(periodYear, 11, 31); // 31 de diciembre del período (Art. 150 LCT)

  if (Number.isNaN(hire.getTime())) {
    return {
      hasHireDate: false,
      yearsAtPeriodEnd: 0,
      seniorityLabel: 'Fecha inválida',
      entitledDays: null,
      ruleLabel: 'Revisar fecha de ingreso',
      isProportional: false,
    };
  }

  // Human-readable current seniority
  let totalMonthsNow =
    (refToday.getFullYear() - hire.getFullYear()) * 12 + (refToday.getMonth() - hire.getMonth());
  if (refToday.getDate() < hire.getDate()) totalMonthsNow -= 1;
  if (totalMonthsNow < 0) totalMonthsNow = 0;

  const yrsNow = Math.floor(totalMonthsNow / 12);
  const mosNow = totalMonthsNow % 12;
  const seniorityLabel =
    yrsNow === 0
      ? mosNow <= 1
        ? `${mosNow} mes`
        : `${mosNow} meses`
      : mosNow === 0
        ? `${yrsNow} ${yrsNow === 1 ? 'año' : 'años'}`
        : `${yrsNow}a ${mosNow}m`;

  // Seniority at Dec 31 of the period year (LCT Art. 150)
  if (hire > periodEnd) {
    return {
      hasHireDate: true,
      yearsAtPeriodEnd: 0,
      seniorityLabel,
      entitledDays: 0,
      ruleLabel: `Ingresó después del período ${periodYear}`,
      isProportional: true,
    };
  }

  const daysWorkedInPeriod =
    Math.floor((periodEnd.getTime() - hire.getTime()) / (1000 * 60 * 60 * 24)) + 1;

  // Less than half the working year (~182 days) -> 1 day per 20 days worked (Art. 153 LCT)
  if (daysWorkedInPeriod < 182) {
    const workingDaysApprox = Math.max(0, Math.round((daysWorkedInPeriod * 5) / 7));
    const proportional = Math.max(1, Math.floor(workingDaysApprox / 20));
    return {
      hasHireDate: true,
      yearsAtPeriodEnd: 0,
      seniorityLabel,
      entitledDays: proportional,
      ruleLabel: 'Art. 153 LCT · Proporcional (1 día c/ 20 trabajados)',
      isProportional: true,
    };
  }

  let yearsAtEnd = periodEnd.getFullYear() - hire.getFullYear();
  if (
    periodEnd.getMonth() < hire.getMonth() ||
    (periodEnd.getMonth() === hire.getMonth() && periodEnd.getDate() < hire.getDate())
  ) {
    yearsAtEnd -= 1;
  }

  if (yearsAtEnd > 20) {
    return {
      hasHireDate: true,
      yearsAtPeriodEnd: yearsAtEnd,
      seniorityLabel,
      entitledDays: 35,
      ruleLabel: 'Más de 20 años · 35 días corridos',
      isProportional: false,
    };
  }
  if (yearsAtEnd > 10) {
    return {
      hasHireDate: true,
      yearsAtPeriodEnd: yearsAtEnd,
      seniorityLabel,
      entitledDays: 28,
      ruleLabel: 'Más de 10 a 20 años · 28 días corridos',
      isProportional: false,
    };
  }
  if (yearsAtEnd > 5) {
    return {
      hasHireDate: true,
      yearsAtPeriodEnd: yearsAtEnd,
      seniorityLabel,
      entitledDays: 21,
      ruleLabel: 'Más de 5 a 10 años · 21 días corridos',
      isProportional: false,
    };
  }
  return {
    hasHireDate: true,
    yearsAtPeriodEnd: Math.max(0, yearsAtEnd),
    seniorityLabel,
    entitledDays: 14,
    ruleLabel: 'Hasta 5 años · 14 días corridos',
    isProportional: false,
  };
}

export interface DriverVacationBalance {
  driver: Driver;
  periodYear: number;
  entitlement: VacationEntitlement;
  takenOrScheduledDays: number;
  remainingDays: number | null;
  leavesInPeriod: DriverLeave[];
}

export function computeDriverVacationBalance(
  driver: Driver,
  leaves: DriverLeave[],
  periodYear: number,
  todayIso = todayLocalIso()
): DriverVacationBalance {
  const entitlement = computeVacationEntitlement(driver.hire_date, periodYear, todayIso);
  const leavesInPeriod = leaves.filter(
    (l) =>
      l.driver_id === driver.id &&
      l.leave_type === 'VACACIONES' &&
      l.status !== 'CANCELADA' &&
      (l.vacation_period === periodYear ||
        (l.vacation_period === null && Number(l.start_date.slice(0, 4)) === periodYear))
  );
  const takenOrScheduledDays = leavesInPeriod.reduce((acc, l) => acc + l.days_count, 0);
  const remainingDays =
    entitlement.entitledDays !== null ? entitlement.entitledDays - takenOrScheduledDays : null;

  return {
    driver,
    periodYear,
    entitlement,
    takenOrScheduledDays,
    remainingDays,
    leavesInPeriod,
  };
}

export function getActiveDriverLeave(
  driverId: string,
  leaves: DriverLeave[],
  todayIso = todayLocalIso()
): DriverLeave | null {
  return (
    leaves.find(
      (l) =>
        l.driver_id === driverId &&
        l.status !== 'CANCELADA' &&
        l.start_date <= todayIso &&
        l.end_date >= todayIso
    ) ?? null
  );
}

export function getUpcomingDriverLeave(
  driverId: string,
  leaves: DriverLeave[],
  todayIso = todayLocalIso(),
  withinDays = 45
): DriverLeave | null {
  const limitIso = addDaysIso(todayIso, withinDays);
  const matches = leaves
    .filter(
      (l) =>
        l.driver_id === driverId &&
        l.status !== 'CANCELADA' &&
        l.start_date > todayIso &&
        l.start_date <= limitIso
    )
    .sort((a, b) => a.start_date.localeCompare(b.start_date));
  return matches[0] ?? null;
}

export interface OverlappingLeaveAlert {
  leave: DriverLeave;
  driverName: string;
  operationScope: string;
}

export function findOverlappingLeaves(
  leaves: DriverLeave[],
  drivers: Driver[],
  startDate: string,
  endDate: string,
  excludeDriverId: string,
  excludeLeaveId?: string | null
): OverlappingLeaveAlert[] {
  if (!startDate || !endDate || endDate < startDate) return [];
  const driverMap = new Map(drivers.map((d) => [d.id, d]));

  return leaves
    .filter(
      (l) =>
        l.status !== 'CANCELADA' &&
        l.driver_id !== excludeDriverId &&
        l.id !== excludeLeaveId &&
        l.start_date <= endDate &&
        l.end_date >= startDate
    )
    .map((leave) => {
      const drv = driverMap.get(leave.driver_id);
      return {
        leave,
        driverName: drv?.full_name ?? 'Chofer',
        operationScope: drv?.operation_scope ?? '',
      };
    });
}
