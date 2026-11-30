import { StorageClient } from '@supabase/storage-js';

export function getSupabaseStorage() {
  const url = process.env.VITE_SUPABASE_URL?.trim();
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  const bucket = process.env.VITE_SUPABASE_STORAGE_BUCKET?.trim();
  if (!url || !serviceRoleKey || !bucket) {
    throw new Error('Configura Supabase URL, bucket y clave de servicio en el servidor.');
  }

  const client = new StorageClient(`${url.replace(/\/$/, '')}/storage/v1`, {
    apikey: serviceRoleKey,
    Authorization: `Bearer ${serviceRoleKey}`,
  });
  return { bucket, storage: client.from(bucket) };
}
