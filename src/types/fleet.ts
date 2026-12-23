export type CompanyName = 'INTERPROVINCIAL' | 'OTAPEYA';
export type AssetType = 'TRACTOR' | 'SEMI' | 'CHASIS';
export type OperationScope = 'LARGA_DISTANCIA' | 'LOCAL' | 'AMBOS';
export type OwnershipType = 'PROPIO' | 'TERCERO';
export type EmploymentType = 'PROPIO' | 'TERCERO';
export type GpsProvider = 'MEGATRANS' | 'GLOBALGPS' | 'NINGUNO';
export type VehicleStatus = 'ACTIVO' | 'TALLER' | 'BAJA';
export type OnboardingStatus = 'EN_ALTA' | 'ACTIVO' | 'SUSPENDIDO' | 'BAJA';
export type EntityType = 'DRIVER' | 'TRACTOR' | 'SEMI' | 'CHASIS';
export type Responsibility = 'CHOFER' | 'ADMINISTRACION' | 'ESTUDIO_CONTABLE' | 'SEGURO';
export type DocStatus = 'PENDIENTE' | 'PRESENTADO' | 'RECHAZADO';

export interface Profile {
  id: string;
  email: string | null;
  full_name: string;
  role: 'owner' | 'admin' | 'pending';
  is_active: boolean;
  created_at: string;
}

export interface Vehicle {
  id: string;
  company: CompanyName;
  plate: string;
  internal_code: string | null;
  asset_type: AssetType;
  operation_scope: OperationScope;
  ownership: OwnershipType;
  owner_name: string | null;
  brand: string | null;
  model: string | null;
  year: number | null;
  has_senasa: boolean;
  senasa_category: string | null;
  gps_provider: GpsProvider;
  gps_device_id: string | null;
  odometer_km: number;
  last_lat: number | null;
  last_lng: number | null;
  last_speed_kmh: number | null;
  last_gps_at: string | null;
  status: VehicleStatus;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface Driver {
  id: string;
  company: CompanyName;
  full_name: string;
  dni: string;
  cuil_cuit: string | null;
  phone_whatsapp: string | null;
  employment_type: EmploymentType;
  operation_scope: OperationScope;
  license_category: string | null;
  onboarding_status: OnboardingStatus;
  notes: string | null;
  hire_date: string | null;
  job_role: string | null;
  emergency_contact_name: string | null;
  emergency_contact_phone: string | null;
  blood_type: string | null;
  health_insurance: string | null;
  shirt_size: string | null;
  pants_size: string | null;
  shoe_size: string | null;
  bank_alias_cbu: string | null;
  fuel_card_label: string | null;
  created_at: string;
  updated_at: string;
}

export type LeaveType =
  | 'VACACIONES'
  | 'LICENCIA_MEDICA'
  | 'ART'
  | 'FRANCO'
  | 'FALTA_CON_AVISO'
  | 'FALTA_SIN_AVISO'
  | 'SUSPENSION'
  | 'OTRA';

export type LeaveStatus = 'PROGRAMADA' | 'EN_CURSO' | 'FINALIZADA' | 'CANCELADA';

export interface DriverLeave {
  id: string;
  driver_id: string;
  company: CompanyName;
  leave_type: LeaveType;
  status: LeaveStatus;
  vacation_period: number | null;
  start_date: string;
  end_date: string;
  days_count: number;
  replacement_driver_id: string | null;
  replacement_driver_name: string | null;
  certificate_path: string | null;
  certificate_name: string | null;
  notes: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface ActiveSet {
  id: string;
  name: string;
  tractor_id: string;
  semi_id: string | null;
  driver_id: string | null;
  operation_scope: 'LARGA_DISTANCIA' | 'LOCAL';
  assigned_at: string;
  ended_at: string | null;
  notes: string | null;
  created_at: string;
}

export interface DocumentRequirement {
  id: string;
  code: string;
  name: string;
  description: string | null;
  entity_type: EntityType;
  applies_to_employment: 'ALL' | 'PROPIO' | 'TERCERO';
  applies_to_ownership: 'ALL' | 'PROPIO' | 'TERCERO';
  applies_to_scope: 'ALL' | 'LARGA_DISTANCIA' | 'LOCAL';
  requires_senasa_flag: boolean;
  has_expiration: boolean;
  warning_days: number;
  is_mandatory: boolean;
  is_active: boolean;
  responsibility: Responsibility;
  requires_clause_check: boolean;
  clause_label: string | null;
  sort_order: number;
  created_at: string;
}

export interface ComplianceDocument {
  id: string;
  requirement_id: string;
  driver_id: string | null;
  vehicle_id: string | null;
  status: DocStatus;
  issue_date: string | null;
  expiration_date: string | null;
  clause_verified: boolean;
  document_number: string | null;
  file_path: string | null;
  file_name: string | null;
  notes: string | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface WhatsAppLog {
  id: string;
  driver_id: string;
  message_text: string;
  missing_count: number;
  sent_by: string | null;
  sent_at: string;
}

export interface GpsIntegration {
  id: string;
  provider: 'MEGATRANS' | 'GLOBALGPS';
  display_name: string;
  api_base_url: string | null;
  auth_type: string;
  is_enabled: boolean;
  sync_interval_minutes: number;
  last_sync_at: string | null;
  last_sync_status: string;
  notes: string | null;
  updated_at: string;
}

export type ItemTrafficStatus = 'VIGENTE' | 'POR_VENCER' | 'VENCIDO' | 'FALTANTE' | 'SIN_CLAUSULA';
export type OverallAptitude = 'APTO' | 'POR_VENCER' | 'NO_APTO';

export interface EvaluatedItem {
  requirement: DocumentRequirement;
  document: ComplianceDocument | null;
  status: ItemTrafficStatus;
  daysLeft: number | null;
  reason: string;
}

export interface EntityEvaluation {
  aptitude: OverallAptitude;
  items: EvaluatedItem[];
  totalMandatory: number;
  completedMandatory: number;
  blockingCount: number;
  warningCount: number;
  progressPercent: number;
}

export type OtCategory =
  | 'COMBUSTIBLE'
  | 'GOMERIA'
  | 'TALLER'
  | 'REPUESTOS'
  | 'CONCESIONARIO'
  | 'LONERIA'
  | 'LAVADERO'
  | 'OTRO';

export type OtType = 'GENERAL' | 'GASOIL';
export type OtStatus = 'EMITIDA' | 'EN_CURSO' | 'FACTURADA' | 'ANULADA';

export interface OtProvider {
  id: string;
  name: string;
  category: OtCategory;
  phone: string | null;
  address: string | null;
  notes: string | null;
  is_active: boolean;
  created_at: string;
}

export interface WorkOrder {
  id: string;
  company: CompanyName;
  ot_type: OtType;
  ot_number: number;
  issue_date: string;
  category: OtCategory;
  provider_id: string | null;
  provider_name: string;
  driver_id: string | null;
  driver_name: string | null;
  vehicle_id: string | null;
  vehicle_plate: string | null;
  semi_id: string | null;
  semi_plate: string | null;
  tasks: string;
  fuel_liters: number | null;
  estimated_amount: number | null;
  final_amount: number | null;
  invoice_number: string | null;
  authorized_by: string;
  conditions_text: string | null;
  status: OtStatus;
  pdf_path: string | null;
  pdf_name: string | null;
  invoice_file_path: string | null;
  invoice_file_name: string | null;
  notes: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export type IncidentType =
  | 'MECANICO'
  | 'CHOQUE_SINIESTRO'
  | 'NEUMATICO'
  | 'LONA_CAJA'
  | 'ELECTRICO'
  | 'MULTA'
  | 'OTRO';

export type IncidentSeverity = 'CRITICO' | 'MEDIO' | 'LEVE';
export type IncidentStatus = 'PENDIENTE' | 'EN_TALLER' | 'RESUELTO' | 'DESCARTADO';

export interface FleetIncident {
  id: string;
  incident_number: number;
  company: CompanyName;
  incident_date: string;
  due_date: string | null;
  vehicle_id: string | null;
  vehicle_plate: string;
  semi_id: string | null;
  semi_plate: string | null;
  driver_id: string | null;
  driver_name: string | null;
  incident_type: IncidentType;
  severity: IncidentSeverity;
  title: string;
  description: string | null;
  odometer_km: number | null;
  reported_by: string;
  status: IncidentStatus;
  work_order_id: string | null;
  estimated_cost: number | null;
  photo_path: string | null;
  photo_name: string | null;
  resolution_notes: string | null;
  resolved_at: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface OtDraftFromIncident {
  incidentId: string;
  incidentNumber: number;
  company: CompanyName;
  vehicleId: string | null;
  vehiclePlate: string;
  semiId: string | null;
  driverId: string | null;
  category: OtCategory;
  tasks: string;
}


