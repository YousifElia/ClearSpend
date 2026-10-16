import { Download, EyeOff, FileUp, Plus, Search, SlidersHorizontal, Trash2, X } from 'lucide-react';
import { useDeferredValue, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import { Button, ButtonLink } from '../../components/ui/Button';
import { ConfirmDialog } from '../../components/ui/Dialog';
import { Input, Select } from '../../components/ui/Field';
import { EmptyState, PageHeader, Panel } from '../../components/ui/Primitives';
import { useToast } from '../../components/ui/Toast';
import { exportTransactionsCsv } from '../../data/dataManagement';
import { userMessage } from '../../data/errors';
import { bulkSetCategory, deleteTransactions, restoreTransactions, setExcluded } from '../../data/transactions';
import { computeTotals } from '../../domain/summary';
import { categoryKindFor, type ID } from '../../domain/types';
import { useData } from '../../hooks/useData';
import { useFormat } from '../../hooks/useFormat';
import { useToday } from '../../hooks/useToday';
import { downloadText, timestampForFilename } from '../../lib/download';
import { cn } from '../../lib/cn';
import { useTransactionEditor } from './TransactionEditor';
import { TransactionRow } from './TransactionRow';
import { applyFilters, DEFAULT_FILTERS, detectPreset, filtersFromParams, filtersToParams, hasActiveFilters, presetRange, type PeriodPreset, type TransactionFilters } from './filters';

const PAGE_SIZE = 100;

export function TransactionsPage() {
  const data = useData();
  const fmt = useFormat();
  const today = useToday();
  const editor = useTransactionEditor();
  const toast = useToast();
  const id = useId();
  const [params, setParams] = useSearchParams();
  const filters = useMemo(() => filtersFromParams(params), [params]);
  const [search, setSearch] = useState(filters.q);
  const deferredSearch = useDeferredValue(search);
  const [visible, setVisible] = useState(PAGE_SIZE);
  const [selected, setSelected] = useState<Set<ID>>(new Set());
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  // On phones the filter selects fold away behind a button so the list starts on the first screen.
  const [showFilters, setShowFilters] = useState(false);

  const update = (patch: Partial<TransactionFilters>) => {
    setParams(filtersToParams({ ...filters, ...patch }), { replace: true });
    setVisible(PAGE_SIZE);
  };

  // Keep the URL's search term in sync with the input. Only copy the URL back into the box
  // when it changed from elsewhere (a link, Back, “Clear filters”), never while typing —
  // otherwise a late URL update could overwrite keystrokes typed in the meantime.
  const pushedQuery = useRef(filters.q);
  useEffect(() => {
    if (deferredSearch !== filters.q) {
      pushedQuery.current = deferredSearch;
      update({ q: deferredSearch });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deferredSearch]);

  useEffect(() => {
    if (filters.q !== pushedQuery.current) {
      pushedQuery.current = filters.q;
      setSearch(filters.q);
    }
  }, [filters.q]);

  const filtered = useMemo(() => applyFilters(data.transactions, filters, data.categoriesById), [data.transactions, filters, data.categoriesById]);
  const totals = useMemo(() => computeTotals(filtered, { start: '0000-01-01', end: '9999-12-31' }), [filtered]);
  const page = filtered.slice(0, visible);
  const preset = detectPreset(filters.from, filters.to, today);
  // How many filters besides the search text are applied (shown on the folded phone button).
  const refinements = [filters.type !== 'all', filters.category !== 'all', filters.account !== 'all', filters.from !== '' || filters.to !== '', filters.sort !== 'date-desc'].filter(Boolean).length;
  const groupByDay = filters.sort.startsWith('date');

  // Drop selections that are no longer visible after filtering or deletion.
  useEffect(() => {
    setSelected((prev) => {
      const ids = new Set(filtered.map((t) => t.id));
      const next = new Set([...prev].filter((x) => ids.has(x)));
      return next.size === prev.size ? prev : next;
    });
  }, [filtered]);

  const toggle = (txId: ID) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(txId)) next.delete(txId);
      else next.add(txId);
      return next;
    });

  const allOnPageSelected = page.length > 0 && page.every((t) => selected.has(t.id));
  const selectedList = [...selected];

  const exportFiltered = async () => {
    try {
      const csv = await exportTransactionsCsv(filtered);
      downloadText(`clearspend-transactions-${timestampForFilename()}.csv`, csv, 'text/csv;charset=utf-8');
      toast.success(`Exported ${filtered.length} transactions`);
    } catch (error) {
      toast.error(userMessage(error));
    }
  };

  const bulkCategory = async (value: string) => {
    if (!value) return;
    try {
      const result = await bulkSetCategory(selectedList, value === 'uncategorized' ? null : value);
      toast.success(`Updated ${result.updated} transaction${result.updated === 1 ? '' : 's'}${result.skipped ? ` · ${result.skipped} skipped (transfers or a different type)` : ''}`);
    } catch (error) {
      toast.error(userMessage(error));
    }
  };

  const bulkExclude = async (excluded: boolean) => {
    try {
      const count = await setExcluded(selectedList, excluded);
      toast.success(`${count} transaction${count === 1 ? '' : 's'} ${excluded ? 'excluded from' : 'included in'} reports`);
    } catch (error) {
      toast.error(userMessage(error));
    }
  };

  const bulkDelete = async () => {
    try {
      const deleted = await deleteTransactions(selectedList);
      setConfirmBulkDelete(false);
      setSelected(new Set());
      toast.success(`Deleted ${deleted.length} transaction${deleted.length === 1 ? '' : 's'}`, { label: 'Undo', onClick: () => restoreTransactions(deleted) });
    } catch (error) {
      toast.error(userMessage(error));
    }
  };

  const activeCategories = data.categories.filter((c) => !c.archived);
  const groups: Array<{ date: string; items: typeof page }> = [];
  if (groupByDay) {
    for (const t of page) {
      const last = groups[groups.length - 1];
      if (last && last.date === t.date) last.items.push(t);
      else groups.push({ date: t.date, items: [t] });
    }
  }

  const row = (t: (typeof page)[number], showDate: boolean) => (
    <TransactionRow
      key={t.id}
      transaction={t}
      onOpen={editor.openEdit}
      showDate={showDate}
      selected={selected.has(t.id)}
      leading={
        <input
          type="checkbox"
          className="size-4 shrink-0 cursor-pointer accent-[var(--cs-accent)]"
          checked={selected.has(t.id)}
          onChange={() => toggle(t.id)}
          aria-label={`Select ${t.description}, ${fmt.date(t.date)}`}
        />
      }
    />
  );

  return (
    <>
      <PageHeader
        title="Transactions"
        description="Every amount you’ve recorded or imported. Select a row to edit it."
        actions={
          <>
            <ButtonLink to="/import" icon={<FileUp className="size-4" aria-hidden="true" />}>
              Import CSV
            </ButtonLink>
            <Button icon={<Download className="size-4" aria-hidden="true" />} onClick={exportFiltered} disabled={filtered.length === 0}>
              Export{hasActiveFilters(filters) ? ' filtered' : ''}
            </Button>
            {/* Phones already have Add in the top bar. */}
            <Button variant="primary" className="max-sm:hidden" icon={<Plus className="size-4" aria-hidden="true" />} onClick={() => editor.openNew()}>
              Add transaction
            </Button>
          </>
        }
      />

      <Panel bodyClassName="p-3 sm:p-4" className="mb-4">
        <div className="grid gap-3">
          <div className="flex gap-2">
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-3" aria-hidden="true" />
              <label htmlFor={`${id}-q`} className="sr-only">
                Search transactions
              </label>
              <Input id={`${id}-q`} type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search merchant, description, notes or amount" className="pl-9" />
            </div>
            <Button
              className="shrink-0 sm:hidden"
              aria-expanded={showFilters}
              aria-controls={`${id}-filters`}
              icon={<SlidersHorizontal className="size-4" aria-hidden="true" />}
              onClick={() => setShowFilters((v) => !v)}
            >
              Filters{refinements > 0 ? ` · ${refinements}` : ''}
            </Button>
          </div>
          <div id={`${id}-filters`} className={cn('grid grid-cols-2 gap-2 md:grid-cols-5', !showFilters && 'max-sm:hidden')}>
            <FilterSelect label="Type" value={filters.type} onChange={(v) => update({ type: v as TransactionFilters['type'], category: 'all' })}>
              <option value="all">All types</option>
              <option value="expense">Expenses</option>
              <option value="income">Income</option>
              <option value="refund">Refunds</option>
              <option value="transfer">Transfers</option>
            </FilterSelect>
            <FilterSelect label="Category" value={filters.category} onChange={(v) => update({ category: v })}>
              <option value="all">All categories</option>
              <option value="uncategorized">Uncategorized</option>
              {(['expense', 'income'] as const).map((kind) => (
                <optgroup key={kind} label={kind === 'expense' ? 'Expense categories' : 'Income categories'}>
                  {data.categories
                    .filter((c) => c.kind === kind && (filters.type === 'all' || categoryKindFor(filters.type) === kind))
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                        {c.archived ? ' (archived)' : ''}
                      </option>
                    ))}
                </optgroup>
              ))}
            </FilterSelect>
            <FilterSelect label="Account" value={filters.account} onChange={(v) => update({ account: v })}>
              <option value="all">All accounts</option>
              <option value="none">No account</option>
              {data.accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </FilterSelect>
            <FilterSelect
              label="Period"
              value={preset}
              onChange={(v) => {
                if (v === 'custom') update({ from: filters.from || presetRange('this-month', today).from, to: filters.to || today });
                else update(presetRange(v as PeriodPreset, today));
              }}
            >
              <option value="all">All time</option>
              <option value="this-month">This month</option>
              <option value="last-month">Last month</option>
              <option value="last-90">Last 90 days</option>
              <option value="this-year">This year</option>
              <option value="custom">Custom range</option>
            </FilterSelect>
            <FilterSelect label="Sort" value={filters.sort} onChange={(v) => update({ sort: v as TransactionFilters['sort'] })}>
              <option value="date-desc">Newest first</option>
              <option value="date-asc">Oldest first</option>
              <option value="amount-desc">Largest amount</option>
              <option value="amount-asc">Smallest amount</option>
            </FilterSelect>
          </div>
          {preset === 'custom' && (
            <div className={cn('flex flex-wrap items-end gap-2', !showFilters && 'max-sm:hidden')}>
              <div className="flex flex-col gap-1">
                <label htmlFor={`${id}-from`} className="text-[12px] font-medium text-ink-2">
                  From
                </label>
                <Input id={`${id}-from`} type="date" value={filters.from} max={filters.to || undefined} onChange={(e) => update({ from: e.target.value })} className="w-44" />
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor={`${id}-to`} className="text-[12px] font-medium text-ink-2">
                  To
                </label>
                <Input id={`${id}-to`} type="date" value={filters.to} min={filters.from || undefined} onChange={(e) => update({ to: e.target.value })} className="w-44" />
              </div>
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2 text-[13px] text-ink-2" aria-live="polite">
            <p className="num">
              <strong className="font-semibold text-ink">{filtered.length.toLocaleString(fmt.locale)}</strong> transaction{filtered.length === 1 ? '' : 's'} · Income {fmt.money(totals.incomeMinor)} · Spending{' '}
              {fmt.money(totals.spendingMinor)}
              {totals.refundsMinor > 0 && <span className="text-ink-3"> (net of {fmt.money(totals.refundsMinor)} refunds)</span>} · Net <span className={totals.netMinor < 0 ? 'text-danger' : totals.netMinor > 0 ? 'text-accent' : ''}>{fmt.money(totals.netMinor, { signed: true })}</span>
            </p>
            {hasActiveFilters(filters) && (
              <button
                type="button"
                className="inline-flex items-center gap-1 font-medium text-accent hover:underline"
                onClick={() => {
                  setSearch('');
                  pushedQuery.current = '';
                  setParams(filtersToParams(DEFAULT_FILTERS), { replace: true });
                }}
              >
                <X className="size-3.5" aria-hidden="true" /> Clear filters
              </button>
            )}
          </div>
        </div>
      </Panel>

      {selected.size > 0 && (
        <div className="sticky top-14 z-20 mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-line bg-surface p-2.5 shadow-pop lg:top-3" role="region" aria-label="Bulk actions">
          <span className="px-1 text-sm font-semibold">{selected.size} selected</span>
          <label htmlFor={`${id}-bulk-cat`} className="sr-only">
            Change category for selected
          </label>
          <Select id={`${id}-bulk-cat`} value="" onChange={(e) => bulkCategory(e.target.value)} className="h-8 w-auto text-sm">
            <option value="">Change category…</option>
            <option value="uncategorized">Uncategorized</option>
            {activeCategories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} ({c.kind})
              </option>
            ))}
          </Select>
          <Button size="sm" icon={<EyeOff className="size-3.5" aria-hidden="true" />} onClick={() => bulkExclude(true)}>
            Exclude
          </Button>
          <Button size="sm" onClick={() => bulkExclude(false)}>
            Include
          </Button>
          <Button size="sm" variant="danger" icon={<Trash2 className="size-3.5" aria-hidden="true" />} onClick={() => setConfirmBulkDelete(true)}>
            Delete
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())} className="ml-auto">
            Clear selection
          </Button>
        </div>
      )}

      <Panel bodyClassName="p-0">
        {filtered.length === 0 ? (
          data.transactions.length === 0 ? (
            <EmptyState
              title="No transactions yet"
              actions={
                <>
                  <Button variant="primary" onClick={() => editor.openNew()}>
                    Add a transaction
                  </Button>
                  <ButtonLink to="/import">Import a CSV</ButtonLink>
                </>
              }
            >
              Record your first purchase or paycheque, or import a CSV export from your bank.
            </EmptyState>
          ) : (
            <EmptyState title="No transactions match these filters">Try a different search term, or clear the filters to see everything.</EmptyState>
          )
        ) : (
          <>
            <div className="flex items-center gap-3 border-b border-line px-2 py-2 sm:px-3">
              <input
                type="checkbox"
                className="size-4 cursor-pointer accent-[var(--cs-accent)]"
                checked={allOnPageSelected}
                onChange={() =>
                  setSelected((prev) => {
                    const next = new Set(prev);
                    if (allOnPageSelected) page.forEach((t) => next.delete(t.id));
                    else page.forEach((t) => next.add(t.id));
                    return next;
                  })
                }
                aria-label="Select all shown transactions"
              />
              <span className="text-[12px] font-medium text-ink-3">Select all shown</span>
            </div>
            {groupByDay ? (
              groups.map((group) => {
                const dayTotals = computeTotals(group.items, { start: group.date, end: group.date });
                return (
                  <section key={group.date} aria-label={fmt.dayHeading(group.date)}>
                    <div className="sticky top-14 z-10 flex items-center justify-between border-b border-line bg-subtle/95 px-3 py-1.5 text-[12px] font-semibold text-ink-2 backdrop-blur sm:px-4 lg:top-0">
                      <span>{fmt.dayHeading(group.date)}</span>
                      {dayTotals.spendingMinor > 0 && <span className="num font-medium">−{fmt.money(dayTotals.spendingMinor)}</span>}
                    </div>
                    <div className="divide-y divide-line">{group.items.map((t) => row(t, false))}</div>
                  </section>
                );
              })
            ) : (
              <div className="divide-y divide-line">{page.map((t) => row(t, true))}</div>
            )}
            {filtered.length > visible && (
              <div className="flex justify-center border-t border-line p-4">
                <Button onClick={() => setVisible((v) => v + PAGE_SIZE)}>
                  Show {Math.min(PAGE_SIZE, filtered.length - visible)} more of {(filtered.length - visible).toLocaleString(fmt.locale)} remaining
                </Button>
              </div>
            )}
          </>
        )}
      </Panel>

      <ConfirmDialog
        open={confirmBulkDelete}
        onClose={() => setConfirmBulkDelete(false)}
        onConfirm={bulkDelete}
        title={`Delete ${selected.size} transaction${selected.size === 1 ? '' : 's'}?`}
        confirmLabel="Delete"
        message={<p>They’ll be removed from your history and every total, budget and insight will update. You can undo right after.</p>}
      />
    </>
  );
}

function FilterSelect({ label, value, onChange, children }: { label: string; value: string; onChange: (value: string) => void; children: ReactNode }) {
  const id = useId();
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label htmlFor={id} className="text-[12px] font-medium text-ink-2">
        {label}
      </label>
      <Select id={id} value={value} onChange={(e) => onChange(e.target.value)} className="h-9 text-sm">
        {children}
      </Select>
    </div>
  );
}
