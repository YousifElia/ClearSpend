/**
 * Which of the project's API keys an Edge Function uses. Hosted projects provide
 * SUPABASE_PUBLISHABLE_KEYS and SUPABASE_SECRET_KEYS, JSON objects of named keys whose first key is
 * named `default`; projects created since November 2025 have no legacy keys at all. The legacy
 * variables remain the fallback, for local stacks.
 *
 * Not finding a key is an error, never an empty key, and the error names only variables: a value (or
 * a JSON parser's message, which can quote part of one) must never reach a log.
 * Tested in src/sync/plaidKeys.test.ts.
 */
type Env = (name: string) => string | undefined;

function defaultKey(keySet: string | undefined): string {
  if (!keySet) return '';
  try {
    const value = (JSON.parse(keySet) as Record<string, unknown> | null)?.default;
    return typeof value === 'string' ? value.trim() : '';
  } catch {
    return '';
  }
}

function firstKey(env: Env, keySetName: string, legacyNames: string[]): string {
  const key = defaultKey(env(keySetName)) || legacyNames.map((name) => env(name)?.trim()).find(Boolean);
  if (!key) throw new Error(`no usable API key: set ${keySetName} (with a "default" key) or ${legacyNames.join(' or ')}`);
  return key;
}

export const publishableKey = (env: Env): string => firstKey(env, 'SUPABASE_PUBLISHABLE_KEYS', ['SUPABASE_ANON_KEY', 'SUPABASE_PUBLISHABLE_KEY']);
export const secretKey = (env: Env): string => firstKey(env, 'SUPABASE_SECRET_KEYS', ['SUPABASE_SERVICE_ROLE_KEY']);
