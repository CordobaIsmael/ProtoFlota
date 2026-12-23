import { createClient } from '@supabase/supabase-js';
import { metric } from '@vercel/functions';

export const maxDuration = 60;

type DocKind =
  | 'DRIVER_LICENSE'
  | 'DNI'
  | 'INSURANCE'
  | 'VTV_RTO'
  | 'SENASA'
  | 'F931_AFIP'
  | 'MEDICAL_CERT'
  | 'VEHICLE_CARD'
  | 'GENERIC';

interface ExtractRequestBody {
  fileBase64?: string;
  mimeType?: string;
  docKind?: DocKind;
  requirementName?: string;
  ownerLabel?: string;
}

const ALLOWED_MIMES = new Set(['application/pdf', 'image/jpeg', 'image/png', 'image/webp']);
const VALID_DOC_KINDS = new Set<DocKind>([
  'DRIVER_LICENSE',
  'DNI',
  'INSURANCE',
  'VTV_RTO',
  'SENASA',
  'F931_AFIP',
  'MEDICAL_CERT',
  'VEHICLE_CARD',
  'GENERIC',
]);

const RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    targetEntityHint: {
      type: 'STRING',
      enum: ['DRIVER', 'VEHICLE', 'UNKNOWN'],
      description: 'DRIVER si el documento pertenece a una persona/chofer (carnet, DNI, F.931, antecedentes, accidentes personales, constancia AFIP/monotributo). VEHICLE si pertenece a un camión, tractor, chasis o semirremolque (seguro automotor/vehículo, VTV/RTO, SENASA, tarjeta/cédula verde, autorización de manejo).',
    },
    suggestedCategory: {
      type: 'STRING',
      enum: [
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
        'SEGURO_VEHICULO',
        'VTV_RTO',
        'SATELITAL',
        'SENASA',
        'TARJETA_VERDE',
        'AUTORIZACION_MANEJO',
        'CERTIFICADO_MEDICO',
        'DESCONOCIDO',
      ],
      description: 'Categoría exacta del documento para archivarlo automáticamente en el legajo correspondiente.',
    },
    detectedDocType: {
      type: 'STRING',
      nullable: true,
      description: 'Tipo de documento detectado en español (ej. Licencia Nacional de Conducir, DNI, Póliza de Seguro, VTV/RTO, SENASA, Certificado Médico).',
    },
    fullName: {
      type: 'STRING',
      nullable: true,
      description: 'Nombre y apellido completo de la persona titular, en formato Nombre Apellido (no todo mayúsculas).',
    },
    dni: {
      type: 'STRING',
      nullable: true,
      description: 'Número de DNI argentino, solo dígitos (7 u 8 números, sin puntos).',
    },
    cuilCuit: {
      type: 'STRING',
      nullable: true,
      description: 'CUIL o CUIT argentino en formato XX-XXXXXXXX-X si figura en el documento.',
    },
    licenseCategories: {
      type: 'STRING',
      nullable: true,
      description: 'Clases/categorías de licencia de conducir argentina (ej. E1, C2, B1, D2). Si hay varias, separarlas con espacio o guion (ej. E1 / C2 / B1).',
    },
    plate: {
      type: 'STRING',
      nullable: true,
      description: 'Dominio / patente del vehículo sin espacios ni guiones en mayúsculas (ej. AF579SS o LRL256).',
    },
    documentNumber: {
      type: 'STRING',
      nullable: true,
      description: 'Número de póliza, certificado RTO/VTV, habilitación SENASA, N° de licencia o comprobante.',
    },
    issueDate: {
      type: 'STRING',
      nullable: true,
      description: 'Fecha de emisión / otorgamiento / inicio de vigencia en formato estricto YYYY-MM-DD.',
    },
    expirationDate: {
      type: 'STRING',
      nullable: true,
      description: 'Fecha de vencimiento / fin de vigencia en formato estricto YYYY-MM-DD.',
    },
    hasNoRepetitionClause: {
      type: 'BOOLEAN',
      nullable: true,
      description: 'true solo si el texto menciona explícitamente una cláusula de no repetición (o subrogación) a favor de un tercero/comitente (ej. Interprovincial / Otapeya).',
    },
    clauseEntityDetected: {
      type: 'STRING',
      nullable: true,
      description: 'Nombre de la empresa beneficiaria mencionada en la cláusula de no repetición, si existe.',
    },
    bloodType: {
      type: 'STRING',
      nullable: true,
      description: 'Grupo sanguíneo y factor RH si aparece en el carnet (ej. O+, A+, B-, AB+).',
    },
    medicalStartDate: {
      type: 'STRING',
      nullable: true,
      description: 'Solo para certificados médicos / ART: fecha de inicio de reposo en formato YYYY-MM-DD.',
    },
    medicalDays: {
      type: 'INTEGER',
      nullable: true,
      description: 'Solo para certificados médicos / ART: cantidad total de días de reposo indicados (convertir 48hs=2, 72hs=3).',
    },
    summaryNote: {
      type: 'STRING',
      nullable: true,
      description: 'Resumen breve en 1 línea en español de los datos clave encontrados.',
    },
    confidence: {
      type: 'STRING',
      enum: ['HIGH', 'MEDIUM', 'LOW'],
      description: 'Nivel de confianza según legibilidad de la imagen/PDF.',
    },
  },
  required: ['targetEntityHint', 'suggestedCategory', 'confidence'],
};

function buildPrompt(docKind: DocKind, requirementName?: string, ownerLabel?: string): string {
  const contextLine = [
    requirementName ? `Requisito esperado: "${requirementName}".` : null,
    ownerLabel ? `Legajo: ${ownerLabel}.` : null,
  ]
    .filter(Boolean)
    .join(' ');

  return `Sos un asistente de administración de flotas de transporte en Argentina (Expreso Interprovincial S.R.L. y Otapeya Logística S.A.).
Analizá cuidadosamente esta imagen o PDF de documentación real argentina y extraé los datos estructurados en JSON.
${contextLine}
Tipo esperado: ${docKind}.

Reglas ESTRICTAS:
1. Fechas SIEMPRE en formato YYYY-MM-DD. Recordá que en Argentina las fechas impresas están en formato DD/MM/AAAA (día primero, mes segundo). Ejemplo: "05/11/2027" es "2027-11-05".
2. Si un dato NO es legible o NO aparece en el documento, devolvé null (NUNCA inventes ni adivines fechas, DNI ni números de póliza).
3. En Licencia Nacional de Conducir argentina:
   - "Otorgamiento" / "Emisión" = issueDate.
   - "Vencimiento" = expirationDate.
   - "Clases" (ej. B1, C1, C2, E1, E2) = licenseCategories.
   - "Apellido" + "Nombre" = fullName (poner Nombre primero y Apellido después, en Title Case, ej. "Juan Carlos Pérez").
   - "N° Licencia" suele coincidir con el DNI (7 u 8 dígitos): devolver en dni (solo dígitos) y también en documentNumber.
   - Si en el dorso figura Grupo y Factor (ej. "0+" o "O RH+"), normalizar a "O+", "A+", etc. en bloodType.
4. En Pólizas de Seguro / Accidentes Personales:
   - Extraer N° de póliza en documentNumber, vigencia desde en issueDate, vigencia hasta en expirationDate, patente en plate.
   - Revisar si menciona "cláusula de no repetición" o "renuncia a derechos de repetición/subrogación": marcar hasNoRepetitionClause=true e indicar a favor de qué empresa en clauseEntityDetected.
5. En VTV / RTO / Revisión Técnica / SENASA:
   - Extraer patente en plate, N° de certificado/oblea en documentNumber, fecha de revisión en issueDate y fecha de vencimiento en expirationDate.
6. En Certificados Médicos o Denuncias ART:
   - Extraer fecha de inicio del reposo en medicalStartDate y cantidad de días en medicalDays (ej. "48 hs" => 2, "72 horas" => 3).
7. Clasificación obligatoria (targetEntityHint y suggestedCategory):
   - Licencia Nacional de Conducir / LiNTI => DRIVER + CARNET.
   - DNI argentino => DRIVER + DNI.
   - Constancia de Alta Temprana / Mi Simplificación ARCA/AFIP => DRIVER + ALTA_TEMPRANA.
   - Certificado de Cobertura de ART (Aseguradora de Riesgos del Trabajo, con o sin cláusula de no repetición) => DRIVER + ART_COBERTURA (y marcar hasNoRepetitionClause=true si incluye cláusula de no repetición).
   - Seguro de Accidentes Personales (autónomo/tercero) => DRIVER + ACCIDENTES_PERSONALES.
   - Formulario 931 Declaración Jurada (DDJJ SUSS) => DRIVER + F931.
   - Comprobante de Pago / VEP pagado / ticket bancario del F.931 => DRIVER + F931_PAGO_VEP.
   - Nómina de Empleados / listado de personal asegurado o declarado => DRIVER + NOMINA_EMPLEADOS.
   - Recibo de Sueldo / recibo de haberes mensual => DRIVER + RECIBO_SUELDO.
   - Comprobante de Pago de Sindicato de Camioneros / Federación / Obra Social OSCHOCA => DRIVER + SINDICATO_FEDERACION.
   - Certificado de Antecedentes Penales => DRIVER + ANTECEDENTES.
   - Constancia de Inscripción AFIP / Monotributo / Responsable Inscripto => DRIVER + AFIP_MONO_RI.
   - Póliza, libre deuda o recibo de Seguro de Vehículo / Automotor / Semirremolque => VEHICLE + SEGURO_VEHICULO.
   - VTV / RTO / Revisión Técnica Obligatoria => VEHICLE + VTV_RTO.
   - Constancia o certificado de Rastreo Satelital / GPS (Megatrans, GlobalGPS, LoJack, etc.) => VEHICLE + SATELITAL.
   - Habilitación SENASA de transporte de alimentos/carga => VEHICLE + SENASA.
   - Cédula / Tarjeta Verde / Título automotor => VEHICLE + TARJETA_VERDE.
   - Cédula Azul / Autorización para conducir vehículo no propio => VEHICLE + AUTORIZACION_MANEJO.
8. Si la imagen está borrosa, cortada o ilegible, devolvé confidence="LOW" y null en los campos dudosos.`;
}

function sanitizeIsoDate(val: unknown): string | null {
  if (typeof val !== 'string') return null;
  const trimmed = val.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return null;
  const dt = new Date(`${trimmed}T00:00:00Z`);
  if (Number.isNaN(dt.getTime())) return null;
  return trimmed;
}

function sanitizeString(val: unknown, maxLen = 160): string | null {
  if (typeof val !== 'string') return null;
  const trimmed = val.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, maxLen);
}

export async function POST(request: Request): Promise<Response> {
  const startedAt = performance.now();
  let docKind: DocKind = 'GENERIC';

  try {
    // 1. Verify authenticated authorized admin via Supabase JWT
    const authHeader = request.headers.get('authorization') || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!token) {
      metric('document_ai.extracted', 1, { outcome: 'unauthorized', doc_kind: docKind });
      return Response.json({ error: 'Sesión no autorizada.' }, { status: 401 });
    }

    const supabaseUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
    const supabaseAnonKey = process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY;
    if (!supabaseUrl || !supabaseAnonKey) {
      console.error('extract-document: missing Supabase env vars');
      metric('document_ai.extracted', 1, { outcome: 'config_error', doc_kind: docKind });
      return Response.json({ error: 'Configuración de Supabase incompleta en servidor.' }, { status: 500 });
    }

    const supabase = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data: userData, error: userErr } = await supabase.auth.getUser(token);
    if (userErr || !userData.user) {
      metric('document_ai.extracted', 1, { outcome: 'unauthorized', doc_kind: docKind });
      return Response.json({ error: 'Token de sesión inválido o vencido.' }, { status: 401 });
    }

    const { data: profile, error: profErr } = await supabase
      .from('profiles')
      .select('role, is_active')
      .eq('id', userData.user.id)
      .maybeSingle();

    if (
      profErr ||
      !profile ||
      !profile.is_active ||
      (profile.role !== 'owner' && profile.role !== 'admin')
    ) {
      metric('document_ai.extracted', 1, { outcome: 'forbidden', doc_kind: docKind });
      return Response.json({ error: 'No tenés permisos de administración.' }, { status: 403 });
    }

    // 2. Check Gemini API Key on server
    const geminiApiKey = process.env.GEMINI_API_KEY?.trim();
    if (!geminiApiKey) {
      metric('document_ai.extracted', 1, { outcome: 'missing_key', doc_kind: docKind });
      return Response.json(
        {
          code: 'MISSING_API_KEY',
          error:
            'Falta configurar la variable GEMINI_API_KEY en Vercel para activar la lectura automática con IA.',
        },
        { status: 503 }
      );
    }

    // 3. Parse and validate payload
    const body = (await request.json()) as ExtractRequestBody;
    const mimeType = typeof body.mimeType === 'string' ? body.mimeType.toLowerCase() : '';
    const fileBase64 = typeof body.fileBase64 === 'string' ? body.fileBase64.trim() : '';
    if (body.docKind && VALID_DOC_KINDS.has(body.docKind)) {
      docKind = body.docKind;
    }

    if (!ALLOWED_MIMES.has(mimeType)) {
      metric('document_ai.extracted', 1, { outcome: 'invalid_input', doc_kind: docKind });
      return Response.json(
        { error: 'Tipo de archivo no soportado para lectura automática.' },
        { status: 400 }
      );
    }

    // Base64 length ~4/3 of raw bytes; cap around 4.2 MB base64 (~3.1 MB raw)
    if (!fileBase64 || fileBase64.length > 4_400_000) {
      metric('document_ai.extracted', 1, { outcome: 'invalid_input', doc_kind: docKind });
      return Response.json(
        { error: 'El archivo enviado para lectura supera el tamaño máximo soportado.' },
        { status: 400 }
      );
    }

    // 4. Call Gemini REST API with strict JSON schema (gemini-3.5-flash-lite is the current model for new AI Studio keys)
    const primaryModel = process.env.GEMINI_MODEL?.trim() || 'gemini-3.5-flash-lite';
    const candidateModels = Array.from(
      new Set([primaryModel, 'gemini-3.5-flash-lite', 'gemini-3-flash'])
    );

    const prompt = buildPrompt(
      docKind,
      sanitizeString(body.requirementName, 120) ?? undefined,
      sanitizeString(body.ownerLabel, 120) ?? undefined
    );

    const requestBody = JSON.stringify({
      contents: [
        {
          role: 'user',
          parts: [
            { text: prompt },
            {
              inlineData: {
                mimeType,
                data: fileBase64,
              },
            },
          ],
        },
      ],
      generationConfig: {
        temperature: 0.1,
        responseMimeType: 'application/json',
        responseSchema: RESPONSE_SCHEMA,
      },
    });

    let geminiRes: Response | null = null;
    let lastErrBody = '';

    for (const model of candidateModels) {
      const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        model
      )}:generateContent?key=${encodeURIComponent(geminiApiKey)}`;
      const res = await fetch(geminiUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: requestBody,
      });
      if (res.ok) {
        geminiRes = res;
        break;
      }
      lastErrBody = await res.text().catch(() => '');
      console.error('extract-document: Gemini API error', model, res.status, lastErrBody.slice(0, 400));
      geminiRes = res;
      // Only fall back to next model when Google returns 404 (model retired / unavailable)
      if (res.status !== 404) {
        break;
      }
    }

    if (!geminiRes || !geminiRes.ok) {
      const status = geminiRes?.status ?? 502;
      metric('document_ai.extracted', 1, { outcome: 'provider_error', doc_kind: docKind });
      const userMsg =
        status === 429
          ? 'Se alcanzó temporalmente el límite de consultas gratuitas de IA. Podés completar los datos manualmente.'
          : status === 400 || status === 403
            ? 'La clave GEMINI_API_KEY de Vercel parece inválida o sin permisos. Revisala en Settings → Environment Variables.'
            : 'No se pudo analizar el documento con IA en este momento. Podés cargar los datos manualmente.';
      return Response.json({ error: userMsg }, { status: 502 });
    }

    const geminiJson = (await geminiRes.json()) as {
      candidates?: Array<{
        content?: { parts?: Array<{ text?: string }> };
      }>;
    };

    const rawText = geminiJson.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
    if (!rawText) {
      metric('document_ai.extracted', 1, { outcome: 'empty_response', doc_kind: docKind });
      return Response.json(
        { error: 'La IA no pudo leer texto legible en este archivo.' },
        { status: 422 }
      );
    }

    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(rawText) as Record<string, unknown>;
    } catch {
      console.error('extract-document: JSON parse failed', rawText.slice(0, 300));
      metric('document_ai.extracted', 1, { outcome: 'parse_error', doc_kind: docKind });
      return Response.json(
        { error: 'La respuesta de lectura no tuvo un formato válido.' },
        { status: 422 }
      );
    }

    const rawDni = sanitizeString(parsed.dni, 20);
    const cleanDni = rawDni ? rawDni.replace(/\D/g, '') : null;
    const rawPlate = sanitizeString(parsed.plate, 16);
    const cleanPlate = rawPlate ? rawPlate.replace(/[^a-zA-Z0-9]/g, '').toUpperCase() : null;
    const medDays =
      typeof parsed.medicalDays === 'number' &&
      Number.isFinite(parsed.medicalDays) &&
      parsed.medicalDays >= 1 &&
      parsed.medicalDays <= 365
        ? Math.round(parsed.medicalDays)
        : null;

    const validCategories = new Set([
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
      'SEGURO_VEHICULO',
      'VTV_RTO',
      'SATELITAL',
      'SENASA',
      'TARJETA_VERDE',
      'AUTORIZACION_MANEJO',
      'CERTIFICADO_MEDICO',
      'DESCONOCIDO',
    ]);

    const result = {
      targetEntityHint:
        parsed.targetEntityHint === 'DRIVER' || parsed.targetEntityHint === 'VEHICLE'
          ? parsed.targetEntityHint
          : 'UNKNOWN',
      suggestedCategory:
        typeof parsed.suggestedCategory === 'string' && validCategories.has(parsed.suggestedCategory)
          ? parsed.suggestedCategory
          : 'DESCONOCIDO',
      detectedDocType: sanitizeString(parsed.detectedDocType, 100),
      fullName: sanitizeString(parsed.fullName, 120),
      dni: cleanDni && cleanDni.length >= 7 && cleanDni.length <= 9 ? cleanDni : null,
      cuilCuit: sanitizeString(parsed.cuilCuit, 20),
      licenseCategories: sanitizeString(parsed.licenseCategories, 80),
      plate: cleanPlate && cleanPlate.length >= 6 && cleanPlate.length <= 8 ? cleanPlate : null,
      documentNumber: sanitizeString(parsed.documentNumber, 80),
      issueDate: sanitizeIsoDate(parsed.issueDate),
      expirationDate: sanitizeIsoDate(parsed.expirationDate),
      hasNoRepetitionClause:
        typeof parsed.hasNoRepetitionClause === 'boolean' ? parsed.hasNoRepetitionClause : null,
      clauseEntityDetected: sanitizeString(parsed.clauseEntityDetected, 120),
      bloodType: sanitizeString(parsed.bloodType, 10)?.toUpperCase() ?? null,
      medicalStartDate: sanitizeIsoDate(parsed.medicalStartDate),
      medicalDays: medDays,
      summaryNote: sanitizeString(parsed.summaryNote, 200),
      confidence:
        parsed.confidence === 'HIGH' ||
        parsed.confidence === 'MEDIUM' ||
        parsed.confidence === 'LOW'
          ? parsed.confidence
          : 'MEDIUM',
    };

    metric('document_ai.extracted', 1, { outcome: 'success', doc_kind: docKind });
    return Response.json({ ok: true, data: result });
  } catch (err) {
    console.error('extract-document: unexpected error', err);
    metric('document_ai.extracted', 1, { outcome: 'error', doc_kind: docKind });
    return Response.json(
      { error: 'Error interno al procesar la lectura automática del documento.' },
      { status: 500 }
    );
  } finally {
    metric('document_ai.duration_ms', Math.round(performance.now() - startedAt), {
      doc_kind: docKind,
    });
  }
}
