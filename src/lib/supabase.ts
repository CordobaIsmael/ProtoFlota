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
