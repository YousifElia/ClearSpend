/**
 * Which API keys the plaid function uses, on hosted projects and on local stacks
 * (supabase/functions/_shared/apiKeys.ts). All values are made up.
 */
import { describe, expect, it } from 'vitest';
import { publishableKey, secretKey } from '../../supabase/functions/_shared/apiKeys';

const envOf = (values: Record<string, string>) => (name: string) => values[name];

const messageFrom = (fn: () => unknown): string => {
  try {
    fn();
    return '';
  } catch (error) {
    return (error as Error).message;
  }
};

describe.each([
  { read: publishableKey, keySet: 'SUPABASE_PUBLISHABLE_KEYS', legacy: 'SUPABASE_ANON_KEY' },
  { read: secretKey, keySet: 'SUPABASE_SECRET_KEYS', legacy: 'SUPABASE_SERVICE_ROLE_KEY' },
])('$keySet', ({ read, keySet, legacy }) => {
  it('takes the key named default from the JSON object Supabase provides', () => {
    expect(read(envOf({ [keySet]: JSON.stringify({ other: 'made-up-other', default: 'made-up-default' }) }))).toBe('made-up-default');
  });

  it('wins over the legacy variable', () => {
    expect(read(envOf({ [keySet]: JSON.stringify({ default: 'made-up-modern' }), [legacy]: 'made-up-legacy' }))).toBe('made-up-modern');
  });

  it(`falls back to ${legacy} when unset, as on a local stack`, () => {
    expect(read(envOf({ [legacy]: 'made-up-legacy' }))).toBe('made-up-legacy');
  });

  it.each(['{"default":"made-up-cut-off', '{"other":"made-up-other"}', '{"default":42}', '{"default":"  "}', '["made-up"]', 'null', '""'])('falls back when it holds %s', (value) => {
    expect(read(envOf({ [keySet]: value, [legacy]: 'made-up-legacy' }))).toBe('made-up-legacy');
  });

  it('refuses when no key is usable, naming only the variables', () => {
    const malformed = messageFrom(() => read(envOf({ [keySet]: '{"default":"made-up-cut-off' })));
    expect(malformed).toContain(keySet);
    expect(malformed).toContain(legacy);
    expect(malformed).not.toContain('made-up');
    expect(messageFrom(() => read(envOf({})))).toContain(keySet);
    expect(messageFrom(() => read(envOf({ [legacy]: '   ' })))).toContain(keySet);
  });
});

describe('the two kinds of key', () => {
  it('are never taken for each other', () => {
    const env = envOf({ SUPABASE_PUBLISHABLE_KEYS: JSON.stringify({ default: 'made-up-publishable' }), SUPABASE_SECRET_KEYS: JSON.stringify({ default: 'made-up-secret' }) });
    expect(publishableKey(env)).toBe('made-up-publishable');
    expect(secretKey(env)).toBe('made-up-secret');
    expect(messageFrom(() => secretKey(envOf({ SUPABASE_PUBLISHABLE_KEYS: JSON.stringify({ default: 'made-up-publishable' }), SUPABASE_ANON_KEY: 'made-up-legacy' })))).toContain('SUPABASE_SECRET_KEYS');
  });
});
