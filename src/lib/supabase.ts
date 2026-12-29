import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../types/database';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL?.trim() ?? '';
const publishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim() ?? '';

// Defensive guard: never allow a Supabase secret key to be bundled into client code.
export const isSecretKeyMisconfigured = publishableKey.startsWith('sb_secret_');

export const isSupabaseConfigured =
  Boolean(supabaseUrl) && Boolean(publishableKey) && !isSecretKeyMisconfigured;

export const supabase: SupabaseClient<Database> | null = isSupabaseConfigured
  ? createClient<Database>(supabaseUrl, publishableKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null;

export function requireSupabase(): SupabaseClient<Database> {
  if (!supabase) {
    throw new Error(
      isSecretKeyMisconfigured
        ? 'Refusing to initialize client with a secret key. Use VITE_SUPABASE_PUBLISHABLE_KEY (sb_publishable_...).'
        : 'Supabase environment variables are missing. Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY.',
    );
  }
  return supabase;
}
