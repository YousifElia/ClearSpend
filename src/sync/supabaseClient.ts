/**
 * Supabase connection settings come from `.env.local` (see `.env.example`). Without them the app
 * runs exactly as before: local-only, no account, nothing sent anywhere. The Supabase library is
 * loaded on demand, so local-only builds never download it.
 */
import type { SupabaseClient } from '@supabase/supabase-js';

export interface SupabaseConfig {
  url: string;
  /** The project's publishable (anon) key. Public by design; row level security protects the data. */
  publishableKey: string;
}

/**
 * Set in hosted builds (.env.hosted): the site must have an account server. Without valid settings it
 * shows an error instead of quietly running local-only, where nothing would sync.
 */
export function accountsRequired(env: Record<string, unknown> = import.meta.env): boolean {
  return env.VITE_ACCOUNTS_REQUIRED === 'true';
}

export function readSupabaseConfig(env: Record<string, unknown> = import.meta.env): SupabaseConfig | null {
  const url = typeof env.VITE_SUPABASE_URL === 'string' ? env.VITE_SUPABASE_URL.trim() : '';
  const publishableKey = typeof env.VITE_SUPABASE_PUBLISHABLE_KEY === 'string' ? env.VITE_SUPABASE_PUBLISHABLE_KEY.trim() : '';
  if (!url || !publishableKey) return null;
  // Only HTTPS, except a Supabase instance running on this computer (never in a hosted build).
  const local = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(url);
  if (!/^https:\/\//.test(url) && !(local && !accountsRequired(env))) return null;
  return { url: url.replace(/\/+$/, ''), publishableKey };
}

let client: Promise<SupabaseClient> | null = null;

export function loadSupabase(config: SupabaseConfig): Promise<SupabaseClient> {
  client ??= import('@supabase/supabase-js').then(({ createClient }) =>
    createClient(config.url, config.publishableKey, {
      // Implicit flow: an email link works even when opened on a different device than the one
      // that requested it.
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'implicit' },
    }),
  );
  return client;
}
