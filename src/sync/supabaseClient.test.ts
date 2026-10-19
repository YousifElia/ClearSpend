/**
 * Which Supabase settings the app accepts (src/sync/supabaseClient.ts), and that a hosted build
 * never falls back to local-only mode or to a Supabase stack on this computer. Keys are made up.
 */
import { describe, expect, it } from 'vitest';
import { accountsRequired, readSupabaseConfig } from './supabaseClient';

const KEY = 'sb_publishable_made_up';

describe('Supabase settings', () => {
  it('reads the hosted project, and the local stack during development', () => {
    expect(readSupabaseConfig({ VITE_SUPABASE_URL: ' https://abcdefghijklmnop.supabase.co/ ', VITE_SUPABASE_PUBLISHABLE_KEY: KEY })).toEqual({
      url: 'https://abcdefghijklmnop.supabase.co',
      publishableKey: KEY,
    });
    expect(readSupabaseConfig({ VITE_SUPABASE_URL: 'http://127.0.0.1:54321', VITE_SUPABASE_PUBLISHABLE_KEY: KEY })).toEqual({ url: 'http://127.0.0.1:54321', publishableKey: KEY });
  });

  it('runs local-only without settings, unless accounts are required', () => {
    expect(readSupabaseConfig({})).toBeNull();
    expect(accountsRequired({})).toBe(false);
    expect(accountsRequired({ VITE_ACCOUNTS_REQUIRED: 'true' })).toBe(true);
    expect(accountsRequired({ VITE_ACCOUNTS_REQUIRED: '1' })).toBe(false);
  });

  it('never lets a hosted build use plain http or the local stack', () => {
    const hosted = { VITE_ACCOUNTS_REQUIRED: 'true', VITE_SUPABASE_PUBLISHABLE_KEY: KEY };
    expect(readSupabaseConfig({ ...hosted, VITE_SUPABASE_URL: 'http://127.0.0.1:54321' })).toBeNull();
    expect(readSupabaseConfig({ ...hosted, VITE_SUPABASE_URL: 'http://abcdefghijklmnop.supabase.co' })).toBeNull();
    expect(readSupabaseConfig({ ...hosted, VITE_SUPABASE_URL: 'https://abcdefghijklmnop.supabase.co' })).not.toBeNull();
  });
});
