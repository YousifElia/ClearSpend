import { Landmark, Link2, RefreshCw, Unlink } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BankError, type BankConnection, type BankService, type BankStatus } from '../../auth/account';
import { useOptionalAccount } from '../../auth/AccountProvider';
import { Button } from '../../components/ui/Button';
import { ConfirmDialog } from '../../components/ui/Dialog';
import { Badge, Panel } from '../../components/ui/Primitives';
import { useToast } from '../../components/ui/Toast';
import { BRAND } from '../../config/brand';
import { useData } from '../../hooks/useData';
import { relativeTime } from '../../lib/relativeTime';
import { useSync } from '../../sync/SyncProvider';
import { openPlaidLink, pendingOAuthReturn } from './plaidLink';

/** After connecting, how often and how long to wait for Plaid to prepare the transactions (up to ~30 s). */
export const READY_ATTEMPTS = 10;
export const READY_DELAY_MS = 3000;

const bankMessage = (error: unknown) => (error instanceof BankError || error instanceof Error ? error.message : 'Something went wrong. Try again in a moment.');

const title = (
  <span className="flex items-center gap-2">
    <Landmark className="size-4 text-ink-3" aria-hidden="true" /> Bank connections
  </span>
);

/** Settings → Bank connections. With an account: connect banks through Plaid. Without: CSV import only. */
export function BankSection() {
  const account = useOptionalAccount();
  const sync = useSync();
  const service = account?.service;
  const bank = useMemo(() => service?.bank() ?? null, [service]);
  if (!bank || !sync) {
    return (
      <Panel id="bank" className="scroll-mt-20" title={title}>
        <div className="grid gap-2 text-sm text-ink-2">
          <p>
            <strong className="font-semibold text-ink">Needs a {BRAND.name} account.</strong> Bank connections run through {BRAND.name}’s server, so they’re only available when accounts are turned
            on. {BRAND.name} never asks for your bank password.
          </p>
          <p>To bring in bank activity now, export a CSV from your online banking and use Import.</p>
        </div>
      </Panel>
    );
  }
  return <ConnectedBanks bank={bank} syncNow={sync.syncNow} />;
}

function ConnectedBanks({ bank, syncNow }: { bank: BankService; syncNow: () => Promise<boolean> }) {
  const toast = useToast();
  const { settings } = useData();
  const [status, setStatus] = useState<BankStatus | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<BankConnection | null>(null);
  const resumed = useRef(false);

  const load = useCallback(async () => {
    try {
      setStatus(await bank.status());
      setLoadError(null);
    } catch (error) {
      setLoadError(bankMessage(error));
    }
  }, [bank]);

  const act = useCallback(
    async (key: string, task: () => Promise<void>) => {
      setBusy(key);
      try {
        await task();
      } catch (error) {
        toast.error(bankMessage(error));
      } finally {
        setBusy(null);
        await load();
      }
    },
    [load, toast],
  );

  const connect = useCallback(
    (resume?: { token: string; receivedRedirectUri: string }) =>
      act('connect', async () => {
        const publicToken = await openPlaidLink(resume?.token ?? (await bank.linkToken()), resume?.receivedRedirectUri);
        if (!publicToken) return;
        const result = await bank.exchange(publicToken);
        // Plaid needs a few seconds to prepare a new connection's transactions: check back briefly.
        let transactions = result.transactions;
        let ready = result.ready;
        for (let attempt = 0; !ready && attempt < READY_ATTEMPTS; attempt++) {
          await new Promise((resolve) => setTimeout(resolve, READY_DELAY_MS));
          const refreshed = await bank.refresh(result.itemId);
          transactions += refreshed.transactions;
          ready = refreshed.ready;
        }
        await syncNow();
        const name = result.institutionName ?? 'your bank';
        if (ready) toast.success(`Connected ${name}: ${transactions} ${transactions === 1 ? 'transaction' : 'transactions'} brought in.`);
        else toast.success(`Connected ${name}. Its transactions are still being prepared and will arrive with the next refresh.`);
      }),
    [act, bank, syncNow, toast],
  );

  useEffect(() => {
    void load();
  }, [load]);

  // Back from a bank's own sign-in page: carry on in Plaid Link.
  useEffect(() => {
    if (resumed.current) return;
    resumed.current = true;
    const pending = pendingOAuthReturn();
    if (!pending) return;
    window.history.replaceState(null, '', window.location.pathname + window.location.hash);
    void connect(pending);
  }, [connect]);

  const refresh = (item: BankConnection) =>
    act(`refresh:${item.itemId}`, async () => {
      const result = await bank.refresh(item.itemId);
      await syncNow();
      if (result.loginRequired) toast.error(`${item.institutionName ?? 'Your bank'} needs you to sign in again. Choose Reconnect.`);
      else toast.success(result.transactions > 0 ? `${result.transactions} new or updated ${result.transactions === 1 ? 'transaction' : 'transactions'}.` : 'Up to date.');
    });

  const reconnect = (item: BankConnection) =>
    act(`reconnect:${item.itemId}`, async () => {
      const done = await openPlaidLink(await bank.linkToken(item.itemId));
      if (!done) return;
      await bank.refresh(item.itemId);
      await syncNow();
      toast.success(`${item.institutionName ?? 'Your bank'} is connected again.`);
    });

  if (loadError && !status) {
    return (
      <Panel id="bank" className="scroll-mt-20" title={title}>
        <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-ink-2">
          <p>{loadError}</p>
          <Button size="sm" onClick={() => void load()}>
            Try again
          </Button>
        </div>
      </Panel>
    );
  }

  if (!status) {
    return (
      <Panel id="bank" className="scroll-mt-20" title={title}>
        <p className="text-sm text-ink-3" role="status">
          Checking your bank connections…
        </p>
      </Panel>
    );
  }

  if (!status.configured) {
    return (
      <Panel id="bank" className="scroll-mt-20" title={title}>
        <div className="grid gap-2 text-sm text-ink-2">
          <p>
            <strong className="font-semibold text-ink">Not set up on this server yet.</strong> Bank connections need Plaid keys on {BRAND.name}’s server (see the README, “Bank
            connections”). {BRAND.name} never asks for your bank password.
          </p>
          <p>Meanwhile, export a CSV from your online banking and use Import.</p>
        </div>
      </Panel>
    );
  }

  return (
    <Panel
      id="bank"
      className="scroll-mt-20"
      title={title}
      description="Bring in your bank transactions automatically. They arrive as regular records you can recategorize, exclude or delete."
    >
      <div className="grid gap-4 text-sm">
        {status.environment === 'sandbox' && (
          <p className="rounded-lg bg-info-soft px-3 py-2.5 text-info">
            <strong className="font-semibold">Test mode (Plaid Sandbox).</strong> Only Plaid’s made-up test banks are available, with no real bank data. In Plaid’s window, sign in with
            user_good and password pass_good.
          </p>
        )}

        {status.items.length > 0 && (
          <ul className="divide-y divide-line rounded-xl border border-line" aria-label="Connected banks">
            {status.items.map((item) => (
              <li key={item.itemId} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 font-semibold text-ink">
                    {item.institutionName ?? 'Bank'}
                    {item.status === 'login_required' && <Badge tone="attention">Sign-in expired</Badge>}
                    {item.status === 'error' && <Badge tone="danger">Needs attention</Badge>}
                  </p>
                  <p className="text-[13px] text-ink-3">
                    {item.lastRefreshedAt ? `Last refreshed ${relativeTime(item.lastRefreshedAt, settings.locale)}` : 'Not refreshed yet'}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {item.status === 'login_required' ? (
                    <Button size="sm" variant="primary" icon={<Link2 className="size-3.5" aria-hidden="true" />} loading={busy === `reconnect:${item.itemId}`} disabled={busy !== null} onClick={() => void reconnect(item)}>
                      Reconnect
                    </Button>
                  ) : (
                    <Button size="sm" icon={<RefreshCw className="size-3.5" aria-hidden="true" />} loading={busy === `refresh:${item.itemId}`} disabled={busy !== null} onClick={() => void refresh(item)}>
                      Refresh
                    </Button>
                  )}
                  <Button size="sm" variant="ghost" icon={<Unlink className="size-3.5" aria-hidden="true" />} disabled={busy !== null} onClick={() => setConfirm(item)}>
                    Disconnect
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <Button variant="primary" icon={<Landmark className="size-4" aria-hidden="true" />} loading={busy === 'connect'} disabled={busy !== null} onClick={() => void connect()}>
            {status.items.length > 0 ? 'Connect another bank' : 'Connect a bank'}
          </Button>
        </div>

        <p className="text-[13px] text-ink-3">
          {BRAND.name} uses Plaid to read your transactions. You sign in to your bank in Plaid’s window, so {BRAND.name} never sees your bank password. The bank’s access token is stored
          encrypted on {BRAND.name}’s server and only used to read transactions; disconnecting revokes it. Connections refresh when you open {BRAND.name} (at most every few hours) and
          when you choose Refresh.
        </p>
      </div>

      <ConfirmDialog
        open={confirm !== null}
        onClose={() => setConfirm(null)}
        title={`Disconnect ${confirm?.institutionName ?? 'this bank'}?`}
        confirmLabel="Disconnect"
        message={
          <>
            <p>{BRAND.name} stops receiving new transactions from this bank, and Plaid’s access is revoked.</p>
            <p>Transactions already brought in stay in your records. Delete them yourself if you don’t want them.</p>
          </>
        }
        onConfirm={async () => {
          const item = confirm;
          if (!item) return;
          await act(`disconnect:${item.itemId}`, async () => {
            await bank.disconnect(item.itemId);
            toast.success(`${item.institutionName ?? 'The bank'} is disconnected.`);
          });
          setConfirm(null);
        }}
      />
    </Panel>
  );
}
