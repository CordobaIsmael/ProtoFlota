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
  'image/png',
  'image/webp',
]);

const ALLOWED_UPLOAD_EXTS = new Set(['.pdf', '.jpg', '.jpeg', '.png', '.webp']);

export function validateUploadFile(file: File, maxMb = 10): string | null {
  if (file.size <= 0) {
    return 'El archivo seleccionado está vacío.';
  }
  if (file.size > maxMb * 1024 * 1024) {
    return `El archivo supera el máximo permitido de ${maxMb} MB.`;
  }
  const dotIdx = file.name.lastIndexOf('.');
  const ext = dotIdx >= 0 ? file.name.slice(dotIdx).toLowerCase() : '';
  const mimeOk = file.type ? ALLOWED_UPLOAD_MIMES.has(file.type.toLowerCase()) : false;
  const extOk = ALLOWED_UPLOAD_EXTS.has(ext);

  if (!mimeOk && !(file.type === '' && extOk)) {
    return 'Formato no permitido. Solo se aceptan archivos PDF, JPG, PNG o WebP.';
  }
  return null;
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
