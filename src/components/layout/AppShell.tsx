import { Ellipsis, Lock, Plus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router';
import { BRAND } from '../../config/brand';
import { removeDemoData } from '../../data/dataManagement';
import { userMessage } from '../../data/errors';
import { useTransactionEditor } from '../../features/transactions/TransactionEditor';
import { useData } from '../../hooks/useData';
import { cn } from '../../lib/cn';
import { SyncIndicator } from '../../sync/SyncIndicator';
import { useSync } from '../../sync/SyncProvider';
import { Button } from '../ui/Button';
import { ConfirmDialog, Dialog } from '../ui/Dialog';
import { useToast } from '../ui/Toast';
import { NAV_ITEMS } from './navigation';

/**
 * The mark: an open "C" closed by a ledger rule, the line a total sits on.
 * `onForest` swaps to the citrus tile used inside the dark rail.
 */
export function BrandMark({ className, onForest }: { className?: string; onForest?: boolean }) {
  const stroke = onForest ? 'stroke-forest' : 'stroke-lime dark:stroke-forest';
  return (
    <svg viewBox="0 0 32 32" className={cn('size-8', className)} aria-hidden="true">
      <rect width="32" height="32" rx="9" className={onForest ? 'fill-lime' : 'fill-forest dark:fill-lime'} />
      <path d="M21.5 10.6A7.6 7.6 0 1 0 21.5 21.4" fill="none" className={stroke} strokeWidth="2.8" strokeLinecap="round" />
      <path d="M14 16h10" fill="none" className={stroke} strokeWidth="2.8" strokeLinecap="round" />
    </svg>
  );
}

function DemoBanner() {
  const { hasDemo } = useData();
  const synced = useSync() !== null;
  const toast = useToast();
  const [confirm, setConfirm] = useState(false);
  if (!hasDemo) return null;
  return (
    <div className="border-b border-dashed border-info/40 bg-info-soft px-4 py-2 text-[13px] text-info sm:px-6 lg:px-10">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-x-4">
        <p className="min-w-0">
          <strong className="font-semibold">You’re exploring sample data.</strong>
          <span className="max-sm:hidden">
            {' '}
            Records marked “Sample” are made up and aren’t yours{synced ? '; they stay on this device and never sync' : ''}. Anything you add yourself is kept separately.
          </span>
        </p>
        <button type="button" onClick={() => setConfirm(true)} className="-my-1 min-h-9 shrink-0 rounded-md px-2 font-semibold underline underline-offset-2 hover:no-underline">
          <span className="sm:hidden">Remove</span>
          <span className="max-sm:hidden">Remove sample data</span>
        </button>
      </div>
      <ConfirmDialog
        open={confirm}
        onClose={() => setConfirm(false)}
        title="Remove sample data?"
        confirmLabel="Remove sample data"
        message={<p>All sample transactions, accounts, budgets, bills and goals will be deleted. Records you created yourself stay exactly as they are.</p>}
        onConfirm={async () => {
          try {
            const { removed } = await removeDemoData();
            setConfirm(false);
            toast.success(`Sample data removed (${removed} records).`);
          } catch (error) {
            toast.error(userMessage(error));
          }
        }}
      />
    </div>
  );
}

function Sidebar() {
  const editor = useTransactionEditor();
  const synced = useSync() !== null;
  return (
    <aside className="fixed inset-y-0 left-0 hidden w-64 flex-col bg-forest text-on-forest lg:flex dark:border-r dark:border-forest-line">
      <Link to="/" className="mx-3 mt-4 mb-5 flex items-center gap-2.5 rounded-lg px-3 py-2">
        <BrandMark onForest />
        <span className="display text-[20px] font-semibold tracking-tight">{BRAND.name}</span>
      </Link>
      <div className="px-4">
        <Button variant="highlight" className="w-full" icon={<Plus className="size-4" aria-hidden="true" />} onClick={() => editor.openNew()}>
          Add transaction
        </Button>
      </div>
      <nav aria-label="Main" className="mt-6 flex-1 overflow-y-auto px-4">
        <ul className="space-y-0.5">
          {NAV_ITEMS.map((item) => (
            <li key={item.to}>
              <NavLink
                to={item.to}
                end={item.to === '/'}
                className={({ isActive }) =>
                  cn(
                    'group flex items-center gap-3 rounded-lg px-3 py-2.5 text-[14px] transition-colors duration-150',
                    isActive ? 'bg-forest-2 font-semibold text-on-forest' : 'font-medium text-on-forest-2 hover:bg-forest-2/70 hover:text-on-forest',
                  )
                }
              >
                {({ isActive }) => (
                  <>
                    <item.icon className={cn('size-[18px] transition-colors', isActive ? 'text-lime' : 'text-on-forest-2 group-hover:text-on-forest')} aria-hidden="true" />
                    {item.label}
                  </>
                )}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
      <div className="m-4 space-y-1.5">
        <SyncIndicator onForest className="-mx-1" />
        <Link
          to="/settings#privacy"
          className="flex items-start gap-2.5 rounded-lg border border-forest-line p-3 text-[12px] leading-snug text-on-forest-2 transition-colors hover:bg-forest-2 hover:text-on-forest"
        >
          <Lock className="mt-0.5 size-3.5 shrink-0 text-lime" aria-hidden="true" />
          {synced ? 'Synced to your account. Not end-to-end encrypted. No bank connection, no tracking.' : 'Your data is stored only in this browser. No bank connection, no tracking.'}
        </Link>
      </div>
    </aside>
  );
}

function MobileNav() {
  const [moreOpen, setMoreOpen] = useState(false);
  const location = useLocation();
  useEffect(() => setMoreOpen(false), [location.pathname]);
  const primary = NAV_ITEMS.filter((i) => i.primaryOnMobile);
  const secondary = NAV_ITEMS.filter((i) => !i.primaryOnMobile);
  const moreActive = secondary.some((i) => location.pathname.startsWith(i.to));
  const pill = (active: boolean) => cn('flex h-7 w-12 items-center justify-center rounded-full transition-colors duration-200', active && 'bg-sage-strong text-forest dark:text-lime');
  return (
    <>
      <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] lg:hidden">
        <ul className="mx-auto grid max-w-lg grid-cols-5">
          {primary.map((item) => (
            <li key={item.to}>
              <NavLink
                to={item.to}
                end={item.to === '/'}
                className={({ isActive }) =>
                  cn('flex min-h-14 flex-col items-center justify-center gap-1 pt-1.5 pb-1 text-[11px] tracking-tight', isActive ? 'font-semibold text-ink' : 'font-medium text-ink-3')
                }
              >
                {({ isActive }) => (
                  <>
                    <span className={pill(isActive)}>
                      <item.icon className="size-5" aria-hidden="true" />
                    </span>
                    {item.label}
                  </>
                )}
              </NavLink>
            </li>
          ))}
          <li>
            <button
              type="button"
              onClick={() => setMoreOpen(true)}
              className={cn('flex min-h-14 w-full flex-col items-center justify-center gap-1 pt-1.5 pb-1 text-[11px]', moreActive ? 'font-semibold text-ink' : 'font-medium text-ink-3')}
              aria-haspopup="dialog"
            >
              <span className={pill(moreActive)}>
                <Ellipsis className="size-5" aria-hidden="true" />
              </span>
              More
            </button>
          </li>
        </ul>
      </nav>
      <Dialog open={moreOpen} onClose={() => setMoreOpen(false)} title="More" size="sm">
        <ul className="-mx-2 space-y-0.5">
          {secondary.map((item) => (
            <li key={item.to}>
              <NavLink
                to={item.to}
                className={({ isActive }) =>
                  cn('flex min-h-12 items-center gap-3 rounded-lg px-3 py-3 text-[15px]', isActive ? 'bg-sage font-semibold text-ink' : 'font-medium text-ink hover:bg-subtle')
                }
              >
                <item.icon className="size-5 text-ink-2" aria-hidden="true" />
                {item.label}
              </NavLink>
            </li>
          ))}
        </ul>
      </Dialog>
    </>
  );
}

export function AppShell() {
  const editor = useTransactionEditor();
  const location = useLocation();

  // On navigation: jump to the linked section (#hash) or move focus to the page heading so
  // screen-reader users hear the new page. Pages load on demand, so wait for the content.
  useEffect(() => {
    let cancelled = false;
    let attempts = 0;
    if (!location.hash) window.scrollTo({ top: 0 });
    const settle = () => {
      if (cancelled) return;
      const target = location.hash ? document.getElementById(decodeURIComponent(location.hash.slice(1))) : null;
      const heading = document.querySelector<HTMLElement>('main h1');
      if (target) {
        target.scrollIntoView({ block: 'start' });
        return;
      }
      if (heading && !location.hash) {
        heading.setAttribute('tabindex', '-1');
        heading.focus({ preventScroll: true });
        return;
      }
      if (attempts++ < 40) window.setTimeout(settle, 50);
    };
    settle();
    return () => {
      cancelled = true;
    };
  }, [location.pathname, location.hash]);

  // Keyboard shortcut: "n" opens the new-transaction form (ignored while typing).
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'n' || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))) return;
      if (document.querySelector('dialog[open]')) return;
      event.preventDefault();
      editor.openNew();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [editor]);

  return (
    <div className="min-h-dvh">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-lg focus:bg-surface focus:px-3 focus:py-2 focus:shadow-pop">
        Skip to content
      </a>
      <Sidebar />
      <div className="lg:pl-64">
        <header className="sticky top-0 z-30 flex items-center justify-between border-b border-line bg-canvas px-4 py-2 lg:hidden">
          <Link to="/" className="-ml-1 flex min-h-11 items-center gap-2 rounded-lg px-1">
            <BrandMark className="size-7" />
            <span className="display text-[18px] font-semibold">{BRAND.name}</span>
          </Link>
          <div className="flex items-center gap-1">
            <SyncIndicator />
            <Button variant="primary" size="sm" icon={<Plus className="size-4" aria-hidden="true" />} onClick={() => editor.openNew()}>
              Add
            </Button>
          </div>
        </header>
        <DemoBanner />
        <main id="main" className="mx-auto w-full max-w-6xl px-4 pt-5 pb-28 sm:px-6 lg:px-10 lg:pt-9 lg:pb-16">
          {/* Keyed by path: each section arrives with a short rise; same-page changes (month, filters) don't replay it. */}
          <div key={location.pathname} className="animate-in">
            <Outlet />
          </div>
        </main>
      </div>
      <MobileNav />
    </div>
  );
}
