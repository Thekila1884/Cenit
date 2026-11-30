import { StorageClient } from '@supabase/storage-js';

const url = import.meta.env.VITE_SUPABASE_URL?.trim();
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim();

export const supabaseStorageBucket = import.meta.env.VITE_SUPABASE_STORAGE_BUCKET?.trim();
export const supabaseStorage = url && anonKey
  ? new StorageClient(`${url.replace(/\/$/, '')}/storage/v1`, { apikey: anonKey })
  : null;
