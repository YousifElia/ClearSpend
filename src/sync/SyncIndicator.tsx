import { Link } from 'react-router';
import { cn } from '../lib/cn';
import { useSync, type SyncState } from './SyncProvider';

export function syncLabel(sync: Pick<SyncState, 'phase' | 'pending'>): { label: string; tone: 'ok' | 'busy' | 'muted' | 'warn' } {
  if (sync.phase === 'error') return { label: 'Sync issue', tone: 'warn' };
  if (sync.phase === 'offline') return { label: sync.pending > 0 ? `Offline · ${sync.pending} waiting` : 'Offline', tone: 'muted' };
  if (sync.pending > 0) return { label: 'Syncing…', tone: 'busy' };
  return { label: 'Synced', tone: 'ok' };
}

/** A small status link to Settings → Account. Renders nothing without an account. */
export function SyncIndicator({ onForest, className }: { onForest?: boolean; className?: string }) {
  const sync = useSync();
  if (!sync) return null;
  const { label, tone } = syncLabel(sync);
  const dot = {
    ok: onForest ? 'bg-lime' : 'bg-accent',
    busy: cn('animate-pulse', onForest ? 'bg-on-forest-2' : 'bg-ink-3'),
    muted: cn('border', onForest ? 'border-on-forest-2' : 'border-ink-3'),
    warn: 'bg-warn',
  }[tone];
  return (
    <Link
      to="/settings#account"
      className={cn(
        'inline-flex min-h-9 items-center gap-2 rounded-lg px-2 text-[12px] font-semibold transition-colors',
        onForest ? 'text-on-forest-2 hover:bg-forest-2 hover:text-on-forest' : 'text-ink-2 hover:bg-subtle hover:text-ink',
        className,
      )}
    >
      <span className={cn('size-2 shrink-0 rounded-full', dot)} aria-hidden="true" />
      <span aria-live="polite">{label}</span>
    </Link>
  );
}
