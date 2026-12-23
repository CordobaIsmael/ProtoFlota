import { supabase } from './supabase';

export type AiDocKind =
  | 'DRIVER_LICENSE'
  | 'DNI'
  | 'INSURANCE'
  | 'VTV_RTO'
  | 'SENASA'
  | 'F931_AFIP'
  | 'MEDICAL_CERT'
  | 'VEHICLE_CARD'
  | 'GENERIC';

export type SuggestedDocCategory =
  | 'CARNET'
  | 'DNI'
  | 'ALTA_TEMPRANA'
  | 'ART_COBERTURA'
  | 'ACCIDENTES_PERSONALES'
  | 'F931'
  | 'F931_PAGO_VEP'
  | 'NOMINA_EMPLEADOS'
  | 'RECIBO_SUELDO'
  | 'SINDICATO_FEDERACION'
  | 'ANTECEDENTES'
  | 'AFIP_MONO_RI'
  | 'CUIT_FACTURA'
  | 'SEGURO_VEHICULO'
  | 'VTV_RTO'
  | 'SATELITAL'
  | 'SENASA'
  | 'TARJETA_VERDE'
  | 'AUTORIZACION_MANEJO'
  | 'CERTIFICADO_MEDICO'
  | 'DESCONOCIDO';

export interface ExtractedDocumentData {
  targetEntityHint: 'DRIVER' | 'VEHICLE' | 'UNKNOWN';
  suggestedCategory: SuggestedDocCategory;
  detectedDocType: string | null;
  fullName: string | null;
  dni: string | null;
  cuilCuit: string | null;
  licenseCategories: string | null;
  plate: string | null;
  documentNumber: string | null;
  issueDate: string | null;
  expirationDate: string | null;
  hasNoRepetitionClause: boolean | null;
  clauseEntityDetected: string | null;
  bloodType: string | null;
  medicalStartDate: string | null;
  medicalDays: number | null;
  summaryNote: string | null;
  confidence: 'HIGH' | 'MEDIUM' | 'LOW';
}

export type ExtractDocumentResult =
  | { ok: true; data: ExtractedDocumentData }
  | { ok: false; error: string; code?: string };

export function inferDocKindFromRequirement(code: string, name?: string): AiDocKind {
  const hay = `${code} ${name ?? ''}`.toUpperCase();
  if (hay.includes('CARNET') || hay.includes('LICENCIA') || hay.includes('LINTI')) {
    return 'DRIVER_LICENSE';
  }
  if (hay.includes('DNI')) return 'DNI';
  if (hay.includes('SEGURO') || hay.includes('ACC_PERS') || hay.includes('POLIZA') || hay.includes('ART')) {
    return 'INSURANCE';
  }
  if (hay.includes('VTV') || hay.includes('RTO')) return 'VTV_RTO';
  if (hay.includes('SENASA')) return 'SENASA';
  if (
    hay.includes('931') ||
    hay.includes('MONO') ||
    hay.includes('CUIT') ||
    hay.includes('AFIP') ||
    hay.includes('ALTA_TEMPRANA') ||
    hay.includes('NOMINA') ||
    hay.includes('SINDICATO') ||
    hay.includes('RECIBO')
  ) {
    return 'F931_AFIP';
  }
  if (hay.includes('CEDULA') || hay.includes('TARJETA')) return 'VEHICLE_CARD';
  return 'GENERIC';
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  const chunks: string[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    chunks.push(String.fromCharCode(...bytes.subarray(i, i + chunkSize)));
  }
  return btoa(chunks.join(''));
}

async function compressImageForAi(file: File): Promise<{ base64: string; mimeType: string }> {
  // Small images (< 450 KB) can be sent directly without re-encoding
  if (file.size <= 450 * 1024 && (file.type === 'image/jpeg' || file.type === 'image/png' || file.type === 'image/webp')) {
    const buf = await file.arrayBuffer();
    return { base64: arrayBufferToBase64(buf), mimeType: file.type };
  }

  try {
    const bitmap = await createImageBitmap(file);
    const maxDim = 1600;
    const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      bitmap.close();
      const buf = await file.arrayBuffer();
      return { base64: arrayBufferToBase64(buf), mimeType: file.type || 'image/jpeg' };
    }
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(bitmap, 0, 0, width, height);
    bitmap.close();

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.85)
    );
    if (!blob) {
      const buf = await file.arrayBuffer();
      return { base64: arrayBufferToBase64(buf), mimeType: file.type || 'image/jpeg' };
    }
    return { base64: arrayBufferToBase64(await blob.arrayBuffer()), mimeType: 'image/jpeg' };
  } catch {
    const buf = await file.arrayBuffer();
    return { base64: arrayBufferToBase64(buf), mimeType: file.type || 'image/jpeg' };
  }
}

async function preparePdfForAi(file: File): Promise<{ base64: string; mimeType: string }> {
  // Gemini 2.5 Flash reads multi-page PDFs natively; keep under Vercel's 4.5 MB body limit (~2.8 MB raw => ~3.7 MB base64)
  if (file.size <= 2.8 * 1024 * 1024) {
    const buf = await file.arrayBuffer();
    return { base64: arrayBufferToBase64(buf), mimeType: 'application/pdf' };
  }

  // For larger PDFs, render page 1 cleanly to JPEG so it stays fast and well below 4.5 MB
  const [pdfjsLib, workerMod] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ]);
  pdfjsLib.GlobalWorkerOptions.workerSrc = workerMod.default;

  const data = new Uint8Array(await file.arrayBuffer());
  const loadingTask = pdfjsLib.getDocument({ data });
  try {
    const pdf = await loadingTask.promise;
    const page = await pdf.getPage(1);
    const viewport = page.getViewport({ scale: 1.8 });
    const canvas = document.createElement('canvas');
    canvas.width = Math.min(1800, Math.round(viewport.width));
    canvas.height = Math.round((canvas.width / viewport.width) * viewport.height);
    const scaleFactor = canvas.width / viewport.width;
    const scaledViewport = page.getViewport({ scale: 1.8 * scaleFactor });
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('No se pudo renderizar el PDF.');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport: scaledViewport, canvas }).promise;

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.85)
    );
    if (!blob) throw new Error('No se pudo convertir la primera página del PDF.');
    return { base64: arrayBufferToBase64(await blob.arrayBuffer()), mimeType: 'image/jpeg' };
  } finally {
    await loadingTask.destroy();
  }
}

/**
 * Sends a prepared File (image or PDF) to our authenticated `/api/extract-document`
 * Vercel Function powered by Gemini 2.5 Flash to extract structured Argentine fleet metadata.
 */
export async function extractDocumentWithAi(
  file: File,
  options: {
    docKind: AiDocKind;
    requirementName?: string;
    ownerLabel?: string;
  }
): Promise<ExtractDocumentResult> {
  try {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    const token = session?.access_token;
    if (!token) {
      return { ok: false, error: 'Sesión expirada. Volvé a iniciar sesión.' };
    }

    const encoded =
      file.type === 'application/pdf'
        ? await preparePdfForAi(file)
        : await compressImageForAi(file);

    const res = await fetch('/api/extract-document', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        fileBase64: encoded.base64,
        mimeType: encoded.mimeType,
        docKind: options.docKind,
        requirementName: options.requirementName,
        ownerLabel: options.ownerLabel,
      }),
    });

    const json = (await res.json().catch(() => null)) as
      | { ok?: boolean; data?: ExtractedDocumentData; error?: string; code?: string }
      | null;

    if (!res.ok || !json?.ok || !json.data) {
      return {
        ok: false,
        code: json?.code,
        error:
          json?.error ||
          'No se pudo leer automáticamente este archivo. Podés completar los datos manualmente.',
      };
    }

    return { ok: true, data: json.data };
  } catch {
    return {
      ok: false,
      error:
        'Sin respuesta del lector automático IA. El archivo igual quedó listo para subir manualmente.',
    };
  }
}
