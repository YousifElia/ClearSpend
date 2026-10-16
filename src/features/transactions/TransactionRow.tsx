import { ArrowLeftRight, CalendarClock, EyeOff, FileUp } from 'lucide-react';
import type { ReactNode } from 'react';
import { CategoryIcon, UNCATEGORIZED_COLOR } from '../../components/ui/CategoryIcon';
import { Badge } from '../../components/ui/Primitives';
import type { Transaction } from '../../domain/types';
import { useData } from '../../hooks/useData';
import { useFormat } from '../../hooks/useFormat';
import { cn } from '../../lib/cn';

export function SignedAmount({ transaction, className }: { transaction: Transaction; className?: string }) {
  const fmt = useFormat();
  const { type, amountMinor, excluded } = transaction;
  return (
    <span
      className={cn(
        'num font-medium whitespace-nowrap',
        (type === 'income' || type === 'refund') && 'text-accent',
        type === 'expense' && 'text-ink',
        type === 'transfer' && 'text-info',
        excluded && 'text-ink-3 line-through decoration-ink-3/50',
        className,
      )}
    >
      {type === 'income' || type === 'refund' ? '+' : type === 'expense' ? '−' : ''}
      {fmt.money(amountMinor)}
    </span>
  );
}

interface RowProps {
  transaction: Transaction;
  onOpen: (t: Transaction) => void;
  showDate?: boolean;
  leading?: ReactNode;
  selected?: boolean;
}

export function TransactionRow({ transaction: t, onOpen, showDate, leading, selected }: RowProps) {
  const { categoriesById, accountsById } = useData();
  const fmt = useFormat();
  const category = t.categoryId ? categoriesById.get(t.categoryId) : undefined;
  const account = t.accountId ? accountsById.get(t.accountId) : undefined;
  const toAccount = t.toAccountId ? accountsById.get(t.toAccountId) : undefined;
  const meta: string[] = [];
  if (t.type === 'transfer') meta.push(`${account?.name ?? 'Unknown account'} → ${toAccount?.name ?? 'Unknown account'}`);
  else {
    meta.push(fmt.categoryName(t.categoryId));
    if (account) meta.push(account.name);
  }

  return (
    <div className={cn('group flex items-center gap-3 px-2 py-2.5 transition-colors sm:px-3', selected ? 'bg-accent-soft/70' : 'hover:bg-subtle/70')}>
      {leading}
      <button type="button" onClick={() => onOpen(t)} className="flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-lg text-left">
        {showDate && (
          <span className="num w-12 shrink-0 text-[13px] leading-tight font-medium text-ink-3 max-sm:hidden" aria-hidden="true">
            {fmt.shortDate(t.date)}
          </span>
        )}
        {t.type === 'transfer' ? (
          <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg bg-info-soft text-info" aria-hidden="true">
            <ArrowLeftRight className="size-4" />
          </span>
        ) : (
          <CategoryIcon icon={category?.icon ?? 'tag'} color={category?.color ?? UNCATEGORIZED_COLOR} />
        )}
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            <span className={cn('truncate text-[15px] font-semibold', t.excluded && 'text-ink-3')}>{t.description}</span>
            {t.type === 'refund' && <Badge tone="positive">Refund</Badge>}
            {t.isDemo && <Badge tone="sample">Sample</Badge>}
          </span>
          <span className="mt-0.5 flex items-center gap-1.5 truncate text-[13px] text-ink-3">
            {!t.categoryId && t.type !== 'transfer' && <span className="inline-block size-1.5 shrink-0 rounded-full bg-warn" aria-hidden="true" />}
            {showDate && (
              <span className="num shrink-0 sm:hidden" aria-hidden="true">
                {fmt.shortDate(t.date)} ·
              </span>
            )}
            <span className="sr-only">{showDate ? `${fmt.date(t.date)}, ` : ''}</span>
            <span className="truncate">{meta.join(' · ')}</span>
            {t.recurringId && <CalendarClock className="size-3.5 shrink-0" aria-label="Bill payment" />}
            {t.importBatchId && <FileUp className="size-3.5 shrink-0" aria-label="Imported" />}
            {t.excluded && (
              <span className="inline-flex items-center gap-1">
                <EyeOff className="size-3.5" aria-hidden="true" /> Excluded
              </span>
            )}
          </span>
        </span>
        <SignedAmount transaction={t} className="text-[15px]" />
      </button>
    </div>
  );
}
