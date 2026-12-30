/**
 * The hosted build (`npm run build:hosted`, Vite mode "hosted") is the site friends open, so it must
 * require an account and talk to the hosted Supabase project. These checks stop the build instead of
 * producing a site that quietly runs local-only (no sign-in, nothing synced) or points at a Supabase
 * stack on someone's computer. Used by vite.config.ts at build time; tested in hostedBuild.test.ts.
 * No browser APIs: this runs in Node during the build.
 */

/** Hosts that can't be the hosted project: this computer, or a private network. */
const LOCAL_HOST = /^(localhost|0\.0\.0\.0|\[::1\]|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)$/;

/** A Supabase secret key: a new-style sb_secret_… key, or a legacy JWT with the service_role role. */
function isSecretKey(key: string): boolean {
  if (key.startsWith('sb_secret_')) return true;
  const parts = key.split('.');
  if (parts.length !== 3) return false;
  try {
    const payload = JSON.parse(atob(parts[1]!.replace(/-/g, '+').replace(/_/g, '/'))) as { role?: unknown };
    return payload.role === 'service_role';
  } catch {
    return false;
  }
}

/** The normalized hosted project URL, or null if it isn't usable for a hosted build. */
export function hostedSupabaseUrl(value: string | undefined): string | null {
  const url = (value ?? '').trim().replace(/\/+$/, '');
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' || LOCAL_HOST.test(parsed.hostname) || parsed.pathname !== '/' || parsed.username || parsed.password) return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

/** Why a hosted build can't go ahead (empty: it can). Never repeats a key. */
export function hostedBuildProblems(env: Record<string, string | undefined>): string[] {
  const problems: string[] = [];
  if (env.VITE_ACCOUNTS_REQUIRED !== 'true') {
    problems.push('VITE_ACCOUNTS_REQUIRED must be "true" (it is set in .env.hosted), so the site never runs without accounts.');
  }
  const url = (env.VITE_SUPABASE_URL ?? '').trim();
  if (!url) problems.push('VITE_SUPABASE_URL is missing: the hosted project URL, https://<project-ref>.supabase.co.');
  else if (!hostedSupabaseUrl(url)) problems.push('VITE_SUPABASE_URL must be the hosted project’s https address, not a local or private-network one.');
  const key = (env.VITE_SUPABASE_PUBLISHABLE_KEY ?? '').trim();
  if (!key) problems.push('VITE_SUPABASE_PUBLISHABLE_KEY is missing: the project’s publishable key.');
  else if (isSecretKey(key)) {
    problems.push('VITE_SUPABASE_PUBLISHABLE_KEY holds a secret (service-role) key, which must never be in the site. Use the publishable key, and rotate the secret key if a build with it was ever published.');
  }
  return problems;
}

/**
 * The page's inline scripts, for allowing exactly these in the content security policy. Browsers
 * read Windows line endings as plain ones, so the text is hashed that way too.
 */
export function inlineScripts(html: string): string[] {
  return [...html.matchAll(/<script(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/gi)].map((match) => match[1]!.replace(/\r\n?/g, '\n'));
}

/**
 * Response headers for Cloudflare Pages (written to dist/_headers). The content security policy
 * names everything the site may load or reach; browsers block the rest. `scriptHashes` are the
 * SHA-256 hashes (base64) of the page's own inline scripts. After changing the policy, open Plaid's
 * window on the published site: `npm run test:hosted:e2e` does.
 */
export function hostedHeaders(supabaseUrl: string, scriptHashes: string[]): string {
  const supabase = hostedSupabaseUrl(supabaseUrl);
  if (!supabase) throw new Error('hostedHeaders needs the hosted project URL');
  const realtime = supabase.replace(/^https:/, 'wss:');
  const policy = [
    "default-src 'self'",
    ["script-src 'self'", ...scriptHashes.map((hash) => `'sha256-${hash}'`), 'https://cdn.plaid.com'].join(' '),
    'frame-src https://cdn.plaid.com',
    `connect-src 'self' ${supabase} ${realtime} https://*.plaid.com`,
    "img-src 'self' data: blob: https:",
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self' data:",
    "worker-src 'self'",
    "manifest-src 'self'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "object-src 'none'",
  ].join('; ');
  return [
    '/*',
    '  Strict-Transport-Security: max-age=31536000; includeSubDomains',
    '  X-Content-Type-Options: nosniff',
    '  X-Frame-Options: DENY',
    '  Referrer-Policy: strict-origin-when-cross-origin',
    '  Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()',
    `  Content-Security-Policy: ${policy}`,
    '/sw.js',
    '  Cache-Control: no-cache',
    '/manifest.webmanifest',
    '  Cache-Control: no-cache',
    '',
  ].join('\n');
}
