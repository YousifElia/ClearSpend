/**
 * Refreshes connected banks in the background when ClearSpend opens or regains focus, at most every
 * few hours, then syncs so the new transactions arrive. Failures (offline, banks not set up) are left
 * for the next opportunity; Settings → Bank connections shows the details.
 */
import { useEffect } from 'react';
import { useOptionalAccount } from '../auth/AccountProvider';
import { useSync } from './SyncProvider';

export const BANK_REFRESH_INTERVAL_MS = 6 * 60 * 60 * 1000;

let lastCheck = 0;

export function BankAutoRefresh() {
  const service = useOptionalAccount()?.service;
  const syncNow = useSync()?.syncNow;

  useEffect(() => {
    if (!service || !syncNow) return;
    const bank = service.bank();
    const check = async () => {
      if (Date.now() - lastCheck < BANK_REFRESH_INTERVAL_MS) return;
      lastCheck = Date.now();
      try {
        const status = await bank.status();
        if (!status.configured) return;
        const stale = status.items.some((item) => item.status === 'ok' && (!item.lastRefreshedAt || Date.now() - Date.parse(item.lastRefreshedAt) > BANK_REFRESH_INTERVAL_MS));
        if (!stale) return;
        const result = await bank.refresh();
        if (result.transactions > 0) await syncNow();
      } catch {
        lastCheck = 0;
      }
    };
    const timer = window.setTimeout(() => void check(), 3000);
    const onFocus = () => void check();
    window.addEventListener('focus', onFocus);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('focus', onFocus);
    };
  }, [service, syncNow]);

  return null;
}
