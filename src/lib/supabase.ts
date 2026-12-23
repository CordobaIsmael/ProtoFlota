import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string;

if (!supabaseUrl || !supabaseAnonKey) {
  console.error('Faltan variables VITE_SUPABASE_URL o VITE_SUPABASE_ANON_KEY en .env.local');
}

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
});

const ALLOWED_UPLOAD_MIMES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'application/x-pdf',
]);

const ALLOWED_UPLOAD_EXTS = new Set(['.pdf', '.jpg', '.jpeg', '.png', '.webp']);

const GOOGLE_SHORTCUT_EXTS = new Set(['.gdoc', '.gsheet', '.gslides', '.gdraw', '.gform']);

const CONVERTIBLE_IMAGE_EXTS = new Set(['.heic', '.heif', '.gif', '.bmp', '.tif', '.tiff', '.avif']);

export type PreparedUploadResult =
  | { ok: true; file: File }
  | { ok: false; error: string };

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function getFileExtension(name: string): string {
  const trimmed = name.trim();
  const dotIdx = trimmed.lastIndexOf('.');
  if (dotIdx <= 0 || dotIdx === trimmed.length - 1) return '';
  const candidate = trimmed.slice(dotIdx).toLowerCase();
  // Ignore things like "F.931 Dic" where text after dot has spaces or is > 8 chars
  if (/\s/.test(candidate) || candidate.length > 8) return '';
  return candidate;
}

function detectMimeFromMagicBytes(bytes: Uint8Array): 'application/pdf' | 'image/jpeg' | 'image/png' | 'image/webp' | null {
  if (bytes.length >= 4) {
    // JPEG: FF D8 FF
    if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
      return 'image/jpeg';
    }
    // PNG: 89 50 4E 47 0D 0A 1A 0A
    if (
      bytes.length >= 8 &&
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47 &&
      bytes[4] === 0x0d &&
      bytes[5] === 0x0a &&
      bytes[6] === 0x1a &&
      bytes[7] === 0x0a
    ) {
      return 'image/png';
    }
    // WebP: RIFF....WEBP
    if (
      bytes.length >= 12 &&
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46 &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50
    ) {
      return 'image/webp';
    }
  }

  // PDF: "%PDF-" anywhere in the first 1024 bytes (handles BOM / leading bytes)
  const limit = Math.min(bytes.length - 4, 1024);
  for (let i = 0; i <= limit; i++) {
    if (
      bytes[i] === 0x25 && // %
      bytes[i + 1] === 0x50 && // P
      bytes[i + 2] === 0x44 && // D
      bytes[i + 3] === 0x46 && // F
      bytes[i + 4] === 0x2d // -
    ) {
      return 'application/pdf';
    }
  }

  return null;
}

function isGoogleDriveShortcutBytes(bytes: Uint8Array): boolean {
  if (bytes.length === 0 || bytes.length > 4096) return false;
  // Google Drive for Desktop .gdoc/.gsheet files are small JSON objects with doc_id / url
  const sample = new TextDecoder('utf-8', { fatal: false }).decode(bytes.subarray(0, 512)).trim();
  return (
    sample.startsWith('{') &&
    (sample.includes('docs.google.com') || sample.includes('"doc_id"') || sample.includes('"resource_key"'))
  );
}

function isHeicMagicBytes(bytes: Uint8Array): boolean {
  if (bytes.length < 12) return false;
  const ftyp = String.fromCharCode(bytes[4], bytes[5], bytes[6], bytes[7]);
  if (ftyp !== 'ftyp') return false;
  const brand = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]).toLowerCase();
  return ['heic', 'heix', 'hevc', 'hevx', 'mif1', 'msf1'].includes(brand);
}

function ensureNormalizedFileName(
  originalName: string,
  mime: 'application/pdf' | 'image/jpeg' | 'image/png' | 'image/webp'
): string {
  const base = (originalName || 'archivo').trim() || 'archivo';
  const ext = getFileExtension(base);
  const canonicalExt =
    mime === 'application/pdf'
      ? '.pdf'
      : mime === 'image/jpeg'
        ? '.jpg'
        : mime === 'image/png'
          ? '.png'
          : '.webp';

  if (mime === 'application/pdf' && ext === '.pdf') return base;
  if (mime === 'image/jpeg' && (ext === '.jpg' || ext === '.jpeg')) return base;
  if (mime === 'image/png' && ext === '.png') return base;
  if (mime === 'image/webp' && ext === '.webp') return base;

  // Replace known mismatched extension (e.g. converted .heic/.gif) or append canonical extension
  if (ext && (ALLOWED_UPLOAD_EXTS.has(ext) || CONVERTIBLE_IMAGE_EXTS.has(ext))) {
    return `${base.slice(0, -ext.length)}${canonicalExt}`;
  }
  return `${base}${canonicalExt}`;
}

async function tryConvertImageToJpeg(buffer: ArrayBuffer, mimeHint: string): Promise<Blob | null> {
  if (typeof document === 'undefined' || typeof createImageBitmap === 'undefined') return null;
  try {
    const srcBlob = new Blob([buffer], { type: mimeHint || 'image/*' });
    const bitmap = await createImageBitmap(srcBlob);
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      bitmap.close();
      return null;
    }
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close();
    return await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((blob) => resolve(blob), 'image/jpeg', 0.92)
    );
  } catch {
    return null;
  }
}

/**
 * Reads a user-selected File (including Google Drive / Android SAF / cloud-streamed handles)
 * into memory immediately, inspects magic bytes so files without extensions or with dots in
 * their names (e.g. "F.931 Dic") are accepted reliably, and returns a normalized File with
 * exact MIME type matching Supabase Storage bucket policies.
 */
export async function prepareUploadFile(file: File, maxMb = 10): Promise<PreparedUploadResult> {
  const ext = getFileExtension(file.name);
  const lowerMime = (file.type || '').toLowerCase();

  if (GOOGLE_SHORTCUT_EXTS.has(ext) || lowerMime.startsWith('application/vnd.google-apps.')) {
    return {
      ok: false,
      error:
        'Ese archivo es un documento online de Google Docs/Sheets. En Google Drive tocá "Descargar" o "Exportar como PDF" y subí ese PDF.',
    };
  }

  let buffer: ArrayBuffer;
  try {
    buffer = await file.arrayBuffer();
  } catch {
    return {
      ok: false,
      error:
        'No se pudo leer el archivo desde Google Drive. Descargalo primero al dispositivo o revisá tu conexión e intentá de nuevo.',
    };
  }

  if (buffer.byteLength <= 0) {
    return {
      ok: false,
      error:
        'El archivo llegó vacío (0 bytes). Si está en Google Drive, asegurate de que esté descargado y no sea un acceso directo.',
    };
  }

  if (buffer.byteLength > maxMb * 1024 * 1024) {
    return {
      ok: false,
      error: `El archivo (${formatFileSize(buffer.byteLength)}) supera el máximo permitido de ${maxMb} MB.`,
    };
  }

  const bytes = new Uint8Array(buffer);

  if (isGoogleDriveShortcutBytes(bytes)) {
    return {
      ok: false,
      error:
        'Ese archivo es un acceso directo de Google Drive. Abrilo en Drive → Descargar como PDF y subí ese archivo.',
    };
  }

  const detectedMime = detectMimeFromMagicBytes(bytes);
  if (detectedMime) {
    const normalizedName = ensureNormalizedFileName(file.name, detectedMime);
    const normalizedFile = new File([buffer], normalizedName, {
      type: detectedMime,
      lastModified: file.lastModified || Date.now(),
    });
    return { ok: true, file: normalizedFile };
  }

  // Try converting other image formats (e.g. HEIC/GIF/BMP/AVIF) to JPEG if the browser can decode them
  const looksLikeOtherImage =
    lowerMime.startsWith('image/') || CONVERTIBLE_IMAGE_EXTS.has(ext) || isHeicMagicBytes(bytes);

  if (looksLikeOtherImage) {
    const converted = await tryConvertImageToJpeg(buffer, lowerMime);
    if (converted && converted.size > 0) {
      if (converted.size > maxMb * 1024 * 1024) {
        return {
          ok: false,
          error: `La imagen convertida (${formatFileSize(converted.size)}) supera el máximo permitido de ${maxMb} MB.`,
        };
      }
      const normalizedName = ensureNormalizedFileName(file.name, 'image/jpeg');
      const normalizedFile = new File([converted], normalizedName, {
        type: 'image/jpeg',
        lastModified: file.lastModified || Date.now(),
      });
      return { ok: true, file: normalizedFile };
    }
    return {
      ok: false,
      error:
        'Ese formato de imagen (ej. HEIC de iPhone) no se puede convertir en este navegador. Guardalo como JPG o PDF desde Drive/Galería y volvé a subirlo.',
    };
  }

  return {
    ok: false,
    error: 'Formato no permitido. Solo se aceptan archivos PDF, JPG, PNG o WebP.',
  };
}

export function validateUploadFile(file: File, maxMb = 10): string | null {
  if (file.size <= 0) {
    return 'El archivo seleccionado está vacío.';
  }
  if (file.size > maxMb * 1024 * 1024) {
    return `El archivo supera el máximo permitido de ${maxMb} MB.`;
  }
  const ext = getFileExtension(file.name);
  const lowerMime = file.type ? file.type.toLowerCase() : '';
  const mimeOk = ALLOWED_UPLOAD_MIMES.has(lowerMime);
  const extOk = ALLOWED_UPLOAD_EXTS.has(ext);
  const genericOrEmptyMime = lowerMime === '' || lowerMime === 'application/octet-stream';

  if (ext && !extOk && !mimeOk) {
    return 'Extensión no permitida. Solo se aceptan archivos PDF, JPG, PNG o WebP.';
  }
  if (!mimeOk && !(genericOrEmptyMime && extOk)) {
    return 'Formato no permitido. Solo se aceptan archivos PDF, JPG, PNG o WebP.';
  }
  return null;
}

/**
 * Fetches all rows from a Supabase table in 1000-row pages so PostgREST's default
 * 1000-row limit never silently truncates fleet/compliance data.
 */
export async function fetchAllRows<T>(
  buildQuery: () => {
    range: (from: number, to: number) => PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>;
  },
  pageSize = 1000
): Promise<{ data: T[]; error: { message: string } | null }> {
  const all: T[] = [];
  let from = 0;

  while (true) {
    const { data, error } = await buildQuery().range(from, from + pageSize - 1);
    if (error) {
      return { data: all, error };
    }
    const batch = (data ?? []) as T[];
    all.push(...batch);
    if (batch.length < pageSize) {
      break;
    }
    from += pageSize;
  }

  return { data: all, error: null };
}

/**
 * Deletes compliance document files from Storage only when no remaining
 * row in compliance_documents still references the same path (protects shared bulk/ uploads).
 */
export async function removeUnreferencedComplianceFiles(paths: Array<string | null | undefined>): Promise<void> {
  const uniquePaths = Array.from(new Set(paths.filter((p): p is string => Boolean(p))));
  if (uniquePaths.length === 0) return;

  try {
    const { data: stillUsed } = await supabase
      .from('compliance_documents')
      .select('file_path')
      .in('file_path', uniquePaths);

    const usedSet = new Set((stillUsed ?? []).map((r) => r.file_path).filter(Boolean));
    const orphans = uniquePaths.filter((p) => !usedSet.has(p));
    if (orphans.length > 0) {
      await supabase.storage.from('documentos').remove(orphans);
    }
  } catch {
    // Non-blocking cleanup
  }
}

export async function getSignedDocumentUrl(filePath: string): Promise<string | null> {
  const { data, error } = await supabase.storage
    .from('documentos')
    .createSignedUrl(filePath, 60 * 15);
  if (error || !data) {
    console.error('Error generando URL firmada:', error);
    return null;
  }
  return data.signedUrl;
}

export async function getSignedWorkOrderUrl(filePath: string): Promise<string | null> {
  const { data, error } = await supabase.storage
    .from('ordenes-trabajo')
    .createSignedUrl(filePath, 60 * 15);
  if (error || !data) {
    console.error('Error generando URL firmada de OT:', error);
    return null;
  }
  return data.signedUrl;
}

export async function getSignedIncidentUrl(filePath: string): Promise<string | null> {
  const { data, error } = await supabase.storage
    .from('incidentes')
    .createSignedUrl(filePath, 60 * 30);
  if (error || !data) {
    console.error('Error generando URL firmada de incidente:', error);
    return null;
  }
  return data.signedUrl;
}

export async function getSignedLeaveUrl(filePath: string): Promise<string | null> {
  const { data, error } = await supabase.storage
    .from('licencias')
    .createSignedUrl(filePath, 60 * 30);
  if (error || !data) {
    console.error('Error generando URL firmada de licencia:', error);
    return null;
  }
  return data.signedUrl;
}
