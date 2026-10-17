import '@fontsource-variable/hanken-grotesk';
import '@fontsource-variable/literata/opsz.css';
import './styles/index.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { createSupabaseAccount } from './auth/supabaseAccount';
import { db } from './data/db';
import { ensureDefaults } from './data/setup';
import { readSupabaseConfig } from './sync/supabaseClient';
import { registerSW } from 'virtual:pwa-register';
import { announceUpdate } from './pwa';

const container = document.getElementById('root')!;
const root = createRoot(container);

function StorageError() {
  return (
    <main className="mx-auto max-w-lg px-6 py-20">
      <h1 className="display text-2xl font-semibold">ClearSpend can’t open its storage</h1>
      <p className="mt-3 text-ink-2">
        Your browser blocked access to local storage (IndexedDB). This can happen in some private-browsing modes or when site data is disabled. ClearSpend keeps
        your records in this browser’s storage, so it needs this permission to work.
      </p>
      <p className="mt-3 text-ink-2">Try a regular browser window, or allow site data for this page, then reload.</p>
    </main>
  );
}

const supabase = readSupabaseConfig();
const account = supabase ? createSupabaseAccount(supabase) : null;

// Local-only: create the default categories and settings now. With an account they arrive with
// the first sync instead; creating them here would overwrite the account's own.
(account ? db.open().then(() => undefined) : ensureDefaults())
  .then(() => {
    root.render(
      <StrictMode>
        <App account={account} />
      </StrictMode>,
    );
  })
  .catch((error: unknown) => {
    console.error('ClearSpend storage unavailable', error instanceof Error ? error.name : 'unknown');
    root.render(<StorageError />);
  });

// Installed app: keep the app itself available offline, and offer a reload when a new version is ready.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  const update = registerSW({
    immediate: true,
    onNeedRefresh() {
      announceUpdate(() => void update(true));
    },
  });
}
