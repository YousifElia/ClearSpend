/**
 * Plaid Link: Plaid's window where people pick their bank and sign in to it. ClearSpend never sees
 * the bank password. Plaid requires the script to be loaded from its own site, so it needs a
 * connection and isn't part of the installed app's offline files.
 *
 * Some banks sign people in on their own website (OAuth) and send them back to ClearSpend's
 * registered redirect address with `?oauth_state_id=…`; Link then resumes with the same token.
 */
const SCRIPT_URL = 'https://cdn.plaid.com/link/v2/stable/link-initialize.js';
const TOKEN_KEY = 'clearspend.plaid.linkToken';

interface LinkHandler {
  open(): void;
  destroy(): void;
}

interface PlaidLinkFactory {
  create(config: { token: string; receivedRedirectUri?: string; onSuccess: (publicToken: string) => void; onExit: (error: unknown) => void }): LinkHandler;
}

declare global {
  interface Window {
    Plaid?: PlaidLinkFactory;
  }
}

let loading: Promise<PlaidLinkFactory> | null = null;

function loadLink(): Promise<PlaidLinkFactory> {
  if (window.Plaid) return Promise.resolve(window.Plaid);
  loading ??= new Promise<PlaidLinkFactory>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = SCRIPT_URL;
    script.async = true;
    script.onload = () => (window.Plaid ? resolve(window.Plaid) : reject(new Error('Plaid Link did not start.')));
    script.onerror = () => {
      loading = null;
      script.remove();
      reject(new Error('Plaid Link could not load. Check your connection and try again.'));
    };
    document.head.appendChild(script);
  });
  return loading;
}

/** Opens Plaid Link. Resolves with the public token when the person finishes, or null if they close it. */
export async function openPlaidLink(token: string, receivedRedirectUri?: string): Promise<string | null> {
  const Plaid = await loadLink();
  try {
    sessionStorage.setItem(TOKEN_KEY, token);
  } catch {
    // Without session storage, banks that use OAuth can't resume; others still work.
  }
  return new Promise((resolve) => {
    const finish = (publicToken: string | null) => {
      try {
        sessionStorage.removeItem(TOKEN_KEY);
      } catch {
        // Nothing to clean up.
      }
      handler.destroy();
      resolve(publicToken);
    };
    const handler = Plaid.create({ token, receivedRedirectUri, onSuccess: (publicToken) => finish(publicToken), onExit: () => finish(null) });
    handler.open();
  });
}

/** Back from a bank's own sign-in page: the Link token to resume with, if one is waiting. */
export function pendingOAuthReturn(): { token: string; receivedRedirectUri: string } | null {
  if (!new URLSearchParams(window.location.search).has('oauth_state_id')) return null;
  try {
    const token = sessionStorage.getItem(TOKEN_KEY);
    return token ? { token, receivedRedirectUri: window.location.href } : null;
  } catch {
    return null;
  }
}
