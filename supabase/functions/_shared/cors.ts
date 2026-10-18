/**
 * Which web pages may call the `plaid` function from a browser (CORS). Pure and dependency-free,
 * like plaidMapping.ts, so the app's test suite checks it (src/sync/plaidCors.test.ts).
 *
 * CORS is not authentication. It only decides which sites' pages a browser lets call the function
 * and read its answers. Every request still needs a valid signed-in session (index.ts), and a request
 * without an Origin header (not from a browser) is judged on that alone. A browser request from a
 * site that isn't allowed is refused before any work is done.
 *
 * ALLOWED_ORIGINS (function secret): comma-separated origins, e.g.
 * "https://clearspend.example.com,https://www.clearspend.example.com". Exact matches only; "*" and
 * anything that isn't an http(s) origin are ignored. When it's unset:
 *  - with Sandbox keys, only local development pages (http://localhost, 127.0.0.1 or [::1], any port),
 *    so the local stack works without configuration;
 *  - with production keys, no site at all, so a hosted deployment must name its own address.
 */

export interface OriginPolicy {
  /** Exact origins allowed (normalized, e.g. "https://app.example.com"). */
  origins: ReadonlySet<string>;
  /** Local development pages are allowed (nothing configured, Sandbox keys). */
  localDevelopment: boolean;
}

const LOCAL_DEVELOPMENT = /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d{1,5})?$/;

/** "https://App.Example.com/" → "https://app.example.com"; null if it isn't an http(s) origin. */
function normalize(entry: string): string | null {
  const value = entry.trim();
  if (!value || value === '*' || value === 'null') return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    if (url.username || url.password) return null;
    return url.origin;
  } catch {
    return null;
  }
}

export function originPolicy(allowedOrigins: string | undefined, plaidEnv: string): OriginPolicy {
  const configured = (allowedOrigins ?? '').trim() !== '';
  const origins = new Set(
    (allowedOrigins ?? '')
      .split(',')
      .map(normalize)
      .filter((o): o is string => o !== null),
  );
  return { origins, localDevelopment: !configured && plaidEnv !== 'production' };
}

export function originAllowed(origin: string, policy: OriginPolicy): boolean {
  if (policy.origins.has(origin)) return true;
  return policy.localDevelopment && LOCAL_DEVELOPMENT.test(origin);
}

/** Headers for a response to `origin` (null: not a browser request). */
export function corsHeaders(origin: string | null, policy: OriginPolicy): Record<string, string> {
  const headers: Record<string, string> = { Vary: 'Origin' };
  if (origin !== null && originAllowed(origin, policy)) {
    headers['Access-Control-Allow-Origin'] = origin;
    headers['Access-Control-Allow-Headers'] = 'authorization, x-client-info, apikey, content-type';
    headers['Access-Control-Allow-Methods'] = 'POST, OPTIONS';
    headers['Access-Control-Max-Age'] = '600';
  }
  return headers;
}
