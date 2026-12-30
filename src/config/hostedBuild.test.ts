/**
 * The hosted build refuses settings that would publish a site running without accounts, pointing at
 * a local Supabase stack, or carrying a secret key (src/config/hostedBuild.ts). All keys here are
 * made up.
 */
import { describe, expect, it } from 'vitest';
import { hostedBuildProblems, hostedHeaders, hostedSupabaseUrl, inlineScripts } from './hostedBuild';

const fakeJwt = (role: string) => `eyJhbGciOiJIUzI1NiJ9.${btoa(JSON.stringify({ role, iss: 'supabase' })).replace(/=+$/, '')}.signature`;
const good = { VITE_ACCOUNTS_REQUIRED: 'true', VITE_SUPABASE_URL: 'https://abcdefghijklmnop.supabase.co', VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_made_up' };

describe('hosted build settings', () => {
  it('accepts the hosted project URL with a publishable key', () => {
    expect(hostedBuildProblems(good)).toEqual([]);
    expect(hostedBuildProblems({ ...good, VITE_SUPABASE_URL: 'https://abcdefghijklmnop.supabase.co/', VITE_SUPABASE_PUBLISHABLE_KEY: fakeJwt('anon') })).toEqual([]);
  });

  it('refuses a build that could run without accounts, or with nothing configured', () => {
    expect(hostedBuildProblems({ ...good, VITE_ACCOUNTS_REQUIRED: undefined })).toHaveLength(1);
    expect(hostedBuildProblems({})).toHaveLength(3);
  });

  it('refuses a local or private-network Supabase address, and plain http', () => {
    for (const url of ['http://127.0.0.1:54321', 'https://localhost:54321', 'https://192.168.1.20:54321', 'https://10.0.0.5', 'http://abcdefghijklmnop.supabase.co', 'https://abcdefghijklmnop.supabase.co/rest/v1', 'not a url']) {
      expect(hostedBuildProblems({ ...good, VITE_SUPABASE_URL: url }), url).toHaveLength(1);
    }
  });

  it('refuses a secret key in the site, without repeating it', () => {
    for (const key of ['sb_secret_made_up_value', fakeJwt('service_role')]) {
      const problems = hostedBuildProblems({ ...good, VITE_SUPABASE_PUBLISHABLE_KEY: key });
      expect(problems).toHaveLength(1);
      expect(problems[0]).toMatch(/secret/);
      expect(problems.join(' ')).not.toContain(key);
    }
  });
});

describe('hosted response headers', () => {
  it('lets the app reach only its own Supabase project and Plaid, and is never framed', () => {
    const headers = hostedHeaders('https://abcdefghijklmnop.supabase.co/', ['dGhlbWU=']);
    expect(headers).toContain("connect-src 'self' https://abcdefghijklmnop.supabase.co wss://abcdefghijklmnop.supabase.co https://*.plaid.com");
    expect(headers).toContain("frame-ancestors 'none'");
    expect(headers).toContain('X-Frame-Options: DENY');
    // Enforced, not only reported; no inline script runs except the page's own.
    expect(headers).toMatch(/^ {2}Content-Security-Policy: default-src 'self'; script-src 'self' 'sha256-dGhlbWU=' https:\/\/cdn\.plaid\.com; /m);
    expect(headers).not.toMatch(/script-src[^;]*unsafe/);
    expect(headers).toMatch(/\/sw\.js\n {2}Cache-Control: no-cache/);
    expect(hostedSupabaseUrl('http://127.0.0.1:54321')).toBeNull();
    expect(() => hostedHeaders('http://127.0.0.1:54321', [])).toThrow();
  });

  it('finds the page’s inline scripts, with the line endings browsers hash', () => {
    const html = '<script>\r\n  one();\r\n</script><script type="module" crossorigin src="/assets/index.js"></script><SCRIPT type="module">two()</SCRIPT>';
    expect(inlineScripts(html)).toEqual(['\n  one();\n', 'two()']);
  });
});
