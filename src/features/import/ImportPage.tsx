import { ArrowLeft, ArrowRight, Check, CircleCheck, FileUp, TriangleAlert, Undo2, Upload } from 'lucide-react';
import { useId, useMemo, useRef, useState, type DragEvent } from 'react';
import { Link } from 'react-router';
import { Button, ButtonLink } from '../../components/ui/Button';
import { ConfirmDialog } from '../../components/ui/Dialog';
import { Checkbox, Field, Select } from '../../components/ui/Field';
import { Badge, PageHeader, Panel } from '../../components/ui/Primitives';
import { useToast } from '../../components/ui/Toast';
import { createCategory } from '../../data/categories';
import { userMessage } from '../../data/errors';
import { commitImport, findPreviousImport, hashText, undoImport, type CommitImportResult } from '../../data/imports';
import {
  AMOUNT_CONVENTION_LABELS,
  autoMatchCategories,
  buildImportRows,
  categoryLabelKey,
  DATE_FORMAT_LABELS,
  detectDateFormat,
  distinctCategoryLabels,
  guessConvention,
  guessMapping,
  looksLikeHeader,
  parseCsv,
  summarizeRows,
  validateMapping,
  type AmountConvention,
  type ColumnMapping,
  type CsvDateFormat,
  type DateFormatGuess,
  type DecimalSeparator,
  type ImportRow,
  type MappableField,
} from '../../domain/csvImport';
import { localDateOf, todayISO } from '../../domain/dates';
import { transactionsLink } from '../../domain/links';
import { categoryKindFor, type ID, type ImportBatch } from '../../domain/types';
import { useData } from '../../hooks/useData';
import { useFormat } from '../../hooks/useFormat';
import { readFileAsText } from '../../lib/download';
import { cn } from '../../lib/cn';

const MAX_FILE_BYTES = 10 * 1024 * 1024;
type Step = 'select' | 'map' | 'categories' | 'review' | 'done';

interface LoadedFile {
  name: string;
  text: string;
  hash: string;
  rows: string[][];
  parseErrors: string[];
  previous: ImportBatch | undefined;
}

const FIELD_LABELS: Record<MappableField, string> = {
  date: 'Date',
  description: 'Description / merchant',
  amount: 'Amount',
  debit: 'Debit (money out)',
  credit: 'Credit (money in)',
  type: 'Type (income/expense)',
  category: 'Category',
  notes: 'Notes / memo',
};

export function ImportPage() {
  const data = useData();
  const fmt = useFormat();
  const toast = useToast();
  const id = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [step, setStep] = useState<Step>('select');
  const [file, setFile] = useState<LoadedFile | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [hasHeader, setHasHeader] = useState(true);
  const [mapping, setMapping] = useState<ColumnMapping | null>(null);
  const [dateFormat, setDateFormat] = useState<CsvDateFormat>('ymd');
  const [dateGuess, setDateGuess] = useState<DateFormatGuess | null>(null);
  const [convention, setConvention] = useState<AmountConvention>('negative-is-expense');
  const [decimal, setDecimal] = useState<DecimalSeparator>('.');
  const [accountId, setAccountId] = useState<ID | ''>('');
  const [useHistory, setUseHistory] = useState(true);
  const [categoryMap, setCategoryMap] = useState<Record<string, ID | null>>({});
  const [includeOverrides, setIncludeOverrides] = useState<Record<number, boolean>>({});
  const [categoryOverrides, setCategoryOverrides] = useState<Record<number, ID | null>>({});
  const [reviewFilter, setReviewFilter] = useState<'all' | 'ready' | 'duplicate' | 'error' | 'warning'>('all');
  const [reviewLimit, setReviewLimit] = useState(100);
  const [committing, setCommitting] = useState(false);
  const [result, setResult] = useState<CommitImportResult | null>(null);
  const [importedRange, setImportedRange] = useState<{ from: string; to: string } | null>(null);
  const [confirmUndo, setConfirmUndo] = useState(false);

  const preferDayFirst = !data.settings.locale.endsWith('US');

  const loadFile = async (picked: File) => {
    setFileError(null);
    if (picked.size > MAX_FILE_BYTES) {
      setFileError('That file is larger than 10 MB. Split it into smaller date ranges and import each part.');
      return;
    }
    if (!/\.(csv|txt)$/i.test(picked.name) && picked.type && !/csv|text|excel/.test(picked.type)) {
      setFileError('Choose a CSV file. Most banks offer “Download transactions” as CSV.');
      return;
    }
    try {
      const text = await readFileAsText(picked);
      const parsed = parseCsv(text);
      if (parsed.rows.length === 0) {
        setFileError('This file doesn’t contain any rows.');
        return;
      }
      const hash = await hashText(text);
      const previous = await findPreviousImport(hash);
      const header = looksLikeHeader(parsed.rows[0] ?? []);
      const guessed = header ? guessMapping(parsed.rows[0]!) : { date: null, description: null, amount: null, debit: null, credit: null, type: null, category: null, notes: null };
      setFile({ name: picked.name, text, hash, rows: parsed.rows, parseErrors: parsed.errors, previous });
      setHasHeader(header);
      setMapping(guessed);
      setConvention(guessConvention(guessed));
      setCategoryMap({});
      setIncludeOverrides({});
      setCategoryOverrides({});
      updateDateGuess(parsed.rows, header, guessed);
      setStep('map');
    } catch {
      setFileError('ClearSpend couldn’t read that file. Make sure it’s a plain-text CSV.');
    }
  };

  const updateDateGuess = (rows: string[][], header: boolean, m: ColumnMapping) => {
    if (m.date === null) {
      setDateGuess(null);
      return;
    }
    const samples = (header ? rows.slice(1) : rows).map((r) => r[m.date!] ?? '');
    const guess = detectDateFormat(samples, preferDayFirst);
    setDateGuess(guess);
    if (guess.format) setDateFormat(guess.format);
  };

  const columnCount = file ? Math.max(...file.rows.slice(0, 50).map((r) => r.length)) : 0;
  const headers = file ? (hasHeader ? (file.rows[0] ?? []) : []) : [];
  const columnName = (i: number) => (hasHeader && headers[i] ? headers[i]! : `Column ${i + 1}`);
  const mappingProblems = mapping ? validateMapping({ mapping, convention }) : ['Choose a file first.'];
  const labels = useMemo(() => (file && mapping ? distinctCategoryLabels(file.rows, { hasHeader, mapping }) : []), [file, mapping, hasHeader]);

  const rows: ImportRow[] = useMemo(() => {
    if (!file || !mapping || mappingProblems.length > 0) return [];
    const built = buildImportRows(
      file.rows,
      {
        hasHeader,
        mapping,
        dateFormat,
        convention,
        decimalSeparator: decimal,
        categoryMap,
        useHistoryForCategories: useHistory,
        accountId: accountId || null,
        accountType: accountId ? (data.accountsById.get(accountId)?.type ?? null) : null,
      },
      { existing: data.transactions, categories: data.categories, today: todayISO() },
    );
    return built.map((r) => {
      const include = r.status === 'error' ? false : (includeOverrides[r.line] ?? r.include);
      const categoryId = r.line in categoryOverrides ? (categoryOverrides[r.line] ?? null) : r.categoryId;
      return { ...r, include, categoryId };
    });
    // mappingProblems is derived from mapping + convention
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file, mapping, hasHeader, dateFormat, convention, decimal, categoryMap, useHistory, accountId, data.accountsById, data.transactions, data.categories, includeOverrides, categoryOverrides]);
  const summary = summarizeRows(rows);

  const setField = (field: MappableField, value: string) => {
    if (!mapping || !file) return;
    const next = { ...mapping, [field]: value === '' ? null : Number(value) };
    setMapping(next);
    if (field === 'date') updateDateGuess(file.rows, hasHeader, next);
    if (field === 'category') setCategoryMap(autoMatchCategories(distinctCategoryLabels(file.rows, { hasHeader, mapping: next }), data.categories));
  };

  const goToCategoriesOrReview = () => {
    if (!mapping || !file) return;
    if (mapping.category !== null && labels.length > 0) {
      setCategoryMap((current) => ({ ...autoMatchCategories(labels, data.categories), ...current }));
      setStep('categories');
    } else setStep('review');
  };

  const commit = async () => {
    if (!file) return;
    setCommitting(true);
    try {
      // Capture the date range now: after the commit, the preview recalculates and every row reads as a duplicate.
      const dates = rows.filter((r) => r.include && r.status !== 'error' && r.date).map((r) => r.date!);
      const res = await commitImport({ fileName: file.name, fileHash: file.hash, accountId: accountId || null, rows });
      setImportedRange(dates.length ? { from: dates.reduce((a, b) => (a < b ? a : b)), to: dates.reduce((a, b) => (a > b ? a : b)) } : null);
      setResult(res);
      setStep('done');
      toast.success(`Imported ${res.imported} transaction${res.imported === 1 ? '' : 's'}`);
    } catch (error) {
      toast.error(userMessage(error));
    } finally {
      setCommitting(false);
    }
  };

  const reset = () => {
    setStep('select');
    setFile(null);
    setMapping(null);
    setResult(null);
    setReviewFilter('all');
    setReviewLimit(100);
    if (inputRef.current) inputRef.current.value = '';
  };

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    const picked = event.dataTransfer.files[0];
    if (picked) void loadFile(picked);
  };

  const steps: Array<{ key: Step; label: string }> = [
    { key: 'select', label: 'Choose file' },
    { key: 'map', label: 'Map columns' },
    { key: 'categories', label: 'Categories' },
    { key: 'review', label: 'Review' },
    { key: 'done', label: 'Done' },
  ];
  const stepIndex = steps.findIndex((s) => s.key === step);

  const filteredRows = rows.filter((r) =>
    reviewFilter === 'all' ? true : reviewFilter === 'warning' ? r.warnings.length > 0 : r.status === reviewFilter,
  );

  return (
    <>
      <PageHeader
        title="Import transactions"
        description="Bring in a CSV file exported from your bank or card. Nothing is saved until you review and confirm, and every import can be undone."
        actions={
          <ButtonLink to="/transactions" variant="ghost" icon={<ArrowLeft className="size-4" aria-hidden="true" />}>
            Back to transactions
          </ButtonLink>
        }
      />

      <ol className="mb-6 flex flex-wrap gap-x-5 gap-y-2 text-[13px]" aria-label="Import steps">
        {steps.map((s, i) => (
          <li key={s.key} className={cn('flex items-center gap-2', i === stepIndex ? 'font-semibold text-ink' : i < stepIndex ? 'text-accent' : 'text-ink-3')} aria-current={i === stepIndex ? 'step' : undefined}>
            <span className={cn('flex size-5 items-center justify-center rounded-full text-[11px]', i === stepIndex ? 'bg-forest text-on-forest dark:bg-lime dark:text-on-lime' : i < stepIndex ? 'bg-accent text-on-accent' : 'bg-sunken')}>
              {i < stepIndex ? <Check className="size-3" strokeWidth={3} aria-label="Done" /> : i + 1}
            </span>
            {s.label}
          </li>
        ))}
      </ol>

      {step === 'select' && (
        <Panel>
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
            className={cn('flex flex-col items-center rounded-xl border-2 border-dashed px-6 py-12 text-center transition-colors', dragging ? 'border-accent bg-accent-soft/40' : 'border-line-strong')}
          >
            <Upload className="size-8 text-ink-3" aria-hidden="true" />
            <p className="mt-3 text-[15px] font-semibold">Drop a CSV file here</p>
            <p className="mt-1 text-sm text-ink-2">or</p>
            <input
              ref={inputRef}
              id={`${id}-file`}
              type="file"
              accept=".csv,text/csv,.txt"
              className="sr-only"
              onChange={(e) => {
                const picked = e.target.files?.[0];
                if (picked) void loadFile(picked);
              }}
            />
            <label htmlFor={`${id}-file`} className="mt-2 inline-flex h-10 cursor-pointer items-center gap-2 rounded-lg bg-accent px-4 text-sm font-medium text-on-accent shadow-card hover:bg-accent-strong focus-within:outline-2">
              <FileUp className="size-4" aria-hidden="true" /> Choose a file
            </label>
            <p className="mt-4 max-w-md text-[13px] text-ink-3">Up to 10 MB. The file is read in your browser and never uploaded anywhere.</p>
            {fileError && (
              <p className="mt-4 rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger" role="alert">
                {fileError}
              </p>
            )}
          </div>
          <div className="mt-5 grid gap-3 text-sm text-ink-2 sm:grid-cols-3">
            <p>
              <strong className="font-semibold text-ink">Where to find it:</strong> in online banking, look for “Download transactions” or “Export” and choose CSV.
            </p>
            <p>
              <strong className="font-semibold text-ink">Any layout works:</strong> you’ll match the columns to dates, descriptions and amounts in the next step.
            </p>
            <p>
              <strong className="font-semibold text-ink">No duplicates:</strong> rows you’ve already imported are detected and skipped.
            </p>
          </div>
        </Panel>
      )}

      {step === 'map' && file && mapping && (
        <div className="space-y-5">
          {file.previous && (
            <div className="flex gap-3 rounded-xl border border-warn/40 bg-warn-soft p-4 text-sm text-ink" role="alert">
              <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warn" aria-hidden="true" />
              <p>
                You imported this exact file on {fmt.date(localDateOf(file.previous.importedAt))} ({file.previous.importedCount} transactions). Rows already in your records will be marked as duplicates and
                skipped unless you include them.
              </p>
            </div>
          )}
          <Panel title={`Preview of ${file.name}`} description={`${(hasHeader ? file.rows.length - 1 : file.rows.length).toLocaleString(fmt.locale)} data rows · ${columnCount} columns`}>
            <div className="-mx-2 overflow-x-auto">
              <table className="w-full min-w-[520px] text-[13px]">
                <thead>
                  <tr className="border-b border-line text-left">
                    {Array.from({ length: columnCount }, (_, i) => (
                      <th key={i} scope="col" className="px-2 py-2 font-semibold whitespace-nowrap">
                        {columnName(i)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {(hasHeader ? file.rows.slice(1, 6) : file.rows.slice(0, 5)).map((r, ri) => (
                    <tr key={ri}>
                      {Array.from({ length: columnCount }, (_, i) => (
                        <td key={i} className="max-w-48 truncate px-2 py-1.5 text-ink-2">
                          {r[i] ?? ''}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {file.parseErrors.length > 0 && <p className="mt-3 text-[13px] text-warn">The file has formatting issues on some lines; they’ll show up as errors in the review step.</p>}
            <div className="mt-4">
              <Checkbox
                checked={hasHeader}
                onChange={(e) => {
                  setHasHeader(e.target.checked);
                  updateDateGuess(file.rows, e.target.checked, mapping);
                }}
                label="The first row contains column names"
              />
            </div>
          </Panel>

          <Panel title="Match the columns" description="Tell ClearSpend which column holds what. Required: date, description and amount.">
            <div className="grid gap-4 md:grid-cols-2">
              <Field label="Amount format" htmlFor={`${id}-conv`} className="md:col-span-2">
                <Select id={`${id}-conv`} value={convention} onChange={(e) => setConvention(e.target.value as AmountConvention)}>
                  {(Object.keys(AMOUNT_CONVENTION_LABELS) as AmountConvention[]).map((k) => (
                    <option key={k} value={k}>
                      {AMOUNT_CONVENTION_LABELS[k]}
                    </option>
                  ))}
                </Select>
              </Field>
              {(['date', 'description', ...(convention === 'debit-credit' ? (['debit', 'credit'] as const) : (['amount'] as const)), ...(convention === 'type-column' ? (['type'] as const) : []), 'category', 'notes'] as MappableField[]).map(
                (field) => (
                  <Field key={field} label={FIELD_LABELS[field]} htmlFor={`${id}-${field}`} optional={field === 'category' || field === 'notes'}>
                    <Select id={`${id}-${field}`} value={mapping[field] ?? ''} onChange={(e) => setField(field, e.target.value)}>
                      <option value="">{field === 'category' || field === 'notes' ? 'Not in this file' : 'Choose a column…'}</option>
                      {Array.from({ length: columnCount }, (_, i) => (
                        <option key={i} value={i}>
                          {columnName(i)}
                          {file.rows[hasHeader ? 1 : 0]?.[i] ? ` — e.g. “${file.rows[hasHeader ? 1 : 0]![i]!.slice(0, 24)}”` : ''}
                        </option>
                      ))}
                    </Select>
                  </Field>
                ),
              )}
              <Field
                label="Date format"
                htmlFor={`${id}-datefmt`}
                hint={
                  dateGuess?.ambiguous
                    ? 'Both month/day and day/month fit these dates. Check a date you recognise in the review step.'
                    : dateGuess?.format
                      ? 'Detected from the file.'
                      : mapping.date !== null
                        ? 'No format matched the sample dates — choose one and check the review.'
                        : undefined
                }
              >
                <Select id={`${id}-datefmt`} value={dateFormat} onChange={(e) => setDateFormat(e.target.value as CsvDateFormat)}>
                  {(Object.keys(DATE_FORMAT_LABELS) as CsvDateFormat[]).map((k) => (
                    <option key={k} value={k}>
                      {DATE_FORMAT_LABELS[k]}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Decimal separator" htmlFor={`${id}-dec`}>
                <Select id={`${id}-dec`} value={decimal} onChange={(e) => setDecimal(e.target.value as DecimalSeparator)}>
                  <option value=".">Period (1,234.56)</option>
                  <option value=",">Comma (1.234,56)</option>
                </Select>
              </Field>
              <Field label="Add to account" htmlFor={`${id}-account`} optional>
                <Select id={`${id}-account`} value={accountId} onChange={(e) => setAccountId(e.target.value)}>
                  <option value="">No account</option>
                  {data.accounts
                    .filter((a) => !a.archived)
                    .map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                </Select>
              </Field>
              <div className="flex items-end">
                <Checkbox checked={useHistory} onChange={(e) => setUseHistory(e.target.checked)} label="Suggest categories from past transactions" description="Uses the category you most often gave the same merchant." />
              </div>
            </div>
            {mappingProblems.length > 0 && (
              <ul className="mt-4 space-y-1 rounded-lg bg-subtle px-4 py-3 text-sm text-ink-2" aria-live="polite">
                {mappingProblems.map((p) => (
                  <li key={p}>• {p}</li>
                ))}
              </ul>
            )}
          </Panel>
          <div className="flex justify-between">
            <Button variant="ghost" icon={<ArrowLeft className="size-4" aria-hidden="true" />} onClick={reset}>
              Choose another file
            </Button>
            <Button variant="primary" onClick={goToCategoriesOrReview} disabled={mappingProblems.length > 0}>
              Continue <ArrowRight className="size-4" aria-hidden="true" />
            </Button>
          </div>
        </div>
      )}

      {step === 'categories' && file && (
        <div className="space-y-5">
          <Panel title="Match categories" description={`Your file uses ${labels.length} category name${labels.length === 1 ? '' : 's'}. Match each to a ClearSpend category, create a new one, or leave it uncategorized.`}>
            <ul className="divide-y divide-line">
              {labels.map((label) => {
                const key = categoryLabelKey(label);
                return (
                  <li key={key} className="flex flex-wrap items-center gap-3 py-2.5">
                    <span className="min-w-40 flex-1 text-sm font-medium">“{label}”</span>
                    <label htmlFor={`${id}-cat-${key}`} className="sr-only">
                      Category for {label}
                    </label>
                    <Select
                      id={`${id}-cat-${key}`}
                      value={categoryMap[key] ?? ''}
                      onChange={(e) => setCategoryMap((m) => ({ ...m, [key]: e.target.value || null }))}
                      className="h-9 w-full text-sm sm:w-64"
                    >
                      <option value="">Leave uncategorized</option>
                      {(['expense', 'income'] as const).map((kind) => (
                        <optgroup key={kind} label={kind === 'expense' ? 'Expense' : 'Income'}>
                          {data.categories
                            .filter((c) => c.kind === kind && !c.archived)
                            .map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.name}
                              </option>
                            ))}
                        </optgroup>
                      ))}
                    </Select>
                    {!categoryMap[key] && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={async () => {
                          try {
                            const created = await createCategory({ name: label, kind: 'expense' });
                            setCategoryMap((m) => ({ ...m, [key]: created.id }));
                            toast.success(`Created “${created.name}”`);
                          } catch (error) {
                            toast.error(userMessage(error));
                          }
                        }}
                      >
                        Create as expense category
                      </Button>
                    )}
                  </li>
                );
              })}
            </ul>
            <p className="mt-3 text-[13px] text-ink-3">A category only applies to rows of the matching type: an expense category won’t be applied to income rows.</p>
          </Panel>
          <div className="flex justify-between">
            <Button variant="ghost" icon={<ArrowLeft className="size-4" aria-hidden="true" />} onClick={() => setStep('map')}>
              Back
            </Button>
            <Button variant="primary" onClick={() => setStep('review')}>
              Review rows <ArrowRight className="size-4" aria-hidden="true" />
            </Button>
          </div>
        </div>
      )}

      {step === 'review' && file && (
        <div className="space-y-5">
          <section aria-label="Import summary" className="grid gap-px overflow-hidden rounded-xl border border-line bg-line shadow-card sm:grid-cols-4">
            {[
              { label: 'Ready to import', value: summary.ready, tone: 'text-accent' },
              { label: 'Already recorded', value: summary.duplicates, tone: summary.duplicates ? 'text-warn' : '' },
              { label: 'Rows with errors', value: summary.errors, tone: summary.errors ? 'text-danger' : '' },
              { label: 'Will be imported', value: summary.willImport, tone: 'text-ink' },
            ].map((s) => (
              <div key={s.label} className="bg-surface px-5 py-4">
                <p className="text-[13px] font-medium text-ink-2">{s.label}</p>
                <p className={cn('display num mt-1 text-2xl font-semibold', s.tone)}>{s.value}</p>
              </div>
            ))}
          </section>

          <div className="rounded-xl border border-line bg-subtle p-4 text-sm text-ink-2">
            <strong className="font-semibold text-ink">What happens next:</strong> {summary.willImport} new transaction{summary.willImport === 1 ? '' : 's'} will be added
            {accountId ? ` to ${data.accountsById.get(accountId)?.name}` : ''}. Existing records aren’t changed. Duplicates are skipped unless you tick them, and rows with errors are never imported. You can undo the whole
            import afterwards.
          </div>

          <Panel bodyClassName="p-0">
            <div className="flex flex-wrap gap-1 border-b border-line p-3" role="group" aria-label="Filter rows">
              {(
                [
                  ['all', `All (${rows.length})`],
                  ['ready', `Ready (${summary.ready})`],
                  ['duplicate', `Duplicates (${summary.duplicates})`],
                  ['error', `Errors (${summary.errors})`],
                  ['warning', `Warnings (${rows.filter((r) => r.warnings.length).length})`],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={reviewFilter === key}
                  onClick={() => {
                    setReviewFilter(key);
                    setReviewLimit(100);
                  }}
                  className={cn('rounded-md px-2.5 py-1 text-[13px] font-medium', reviewFilter === key ? 'bg-ink text-canvas' : 'text-ink-2 hover:bg-subtle')}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-[13px]">
                <thead>
                  <tr className="border-b border-line text-left text-ink-3">
                    <th scope="col" className="w-10 px-3 py-2 font-medium">
                      <span className="sr-only">Include</span>
                    </th>
                    <th scope="col" className="px-2 py-2 font-medium">
                      Line
                    </th>
                    <th scope="col" className="px-2 py-2 font-medium">
                      Date
                    </th>
                    <th scope="col" className="px-2 py-2 font-medium">
                      Description
                    </th>
                    <th scope="col" className="px-2 py-2 text-right font-medium">
                      Amount
                    </th>
                    <th scope="col" className="px-2 py-2 font-medium">
                      Category
                    </th>
                    <th scope="col" className="px-2 py-2 font-medium">
                      Status
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {filteredRows.slice(0, reviewLimit).map((r) => (
                    <tr key={r.line} className={cn(r.status === 'error' && 'bg-danger-soft/40', !r.include && r.status !== 'error' && 'text-ink-3')}>
                      <td className="px-3 py-2">
                        <input
                          type="checkbox"
                          className="size-4 accent-[var(--cs-accent)]"
                          checked={r.include}
                          disabled={r.status === 'error'}
                          onChange={(e) => setIncludeOverrides((o) => ({ ...o, [r.line]: e.target.checked }))}
                          aria-label={`Include line ${r.line}`}
                        />
                      </td>
                      <td className="num px-2 py-2 text-ink-3">{r.line}</td>
                      <td className="num px-2 py-2 whitespace-nowrap">{r.date ? fmt.date(r.date) : <span className="text-danger">—</span>}</td>
                      <td className="max-w-56 truncate px-2 py-2" title={r.description}>
                        {r.description}
                      </td>
                      <td className={cn('num px-2 py-2 text-right font-medium whitespace-nowrap', (r.type === 'income' || r.type === 'refund') && 'text-accent')}>
                        {r.amountMinor !== null ? `${r.type === 'income' || r.type === 'refund' ? '+' : '−'}${fmt.money(r.amountMinor)}` : '—'}
                        {r.type === 'refund' && <span className="block text-[11px] font-normal text-ink-3">refund</span>}
                      </td>
                      <td className="px-2 py-1.5">
                        {r.type && r.status !== 'error' ? (
                          <>
                            <label htmlFor={`${id}-rc-${r.line}`} className="sr-only">
                              Category for line {r.line}
                            </label>
                            <select
                              id={`${id}-rc-${r.line}`}
                              value={r.categoryId ?? ''}
                              onChange={(e) => setCategoryOverrides((o) => ({ ...o, [r.line]: e.target.value || null }))}
                              className="h-8 max-w-44 rounded-md border border-line bg-surface px-1.5 text-[13px]"
                            >
                              <option value="">Uncategorized</option>
                              {data.categories
                                .filter((c) => c.kind === categoryKindFor(r.type!) && !c.archived)
                                .map((c) => (
                                  <option key={c.id} value={c.id}>
                                    {c.name}
                                  </option>
                                ))}
                            </select>
                            {r.categorySource === 'history' && !(r.line in categoryOverrides) && <span className="ml-1 text-[11px] text-ink-3">from history</span>}
                          </>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="px-2 py-2">
                        {r.status === 'error' ? (
                          <span className="text-danger">{r.errors.join(' ')}</span>
                        ) : r.status === 'duplicate' ? (
                          <span>
                            <Badge tone="attention">Duplicate</Badge>
                            <span className="ml-1 text-ink-3">Already in your records</span>
                          </span>
                        ) : r.warnings.length > 0 ? (
                          <span className="text-warn">{r.warnings.join(' ')}</span>
                        ) : (
                          <Badge tone="positive">Ready</Badge>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {filteredRows.length > reviewLimit && (
              <div className="border-t border-line p-3 text-center">
                <Button size="sm" onClick={() => setReviewLimit((l) => l + 200)}>
                  Show more rows ({filteredRows.length - reviewLimit} hidden)
                </Button>
              </div>
            )}
            {filteredRows.length === 0 && <p className="p-6 text-center text-sm text-ink-3">No rows in this view.</p>}
          </Panel>

          <div className="flex flex-wrap justify-between gap-3">
            <Button variant="ghost" icon={<ArrowLeft className="size-4" aria-hidden="true" />} onClick={() => setStep(mapping?.category !== null && labels.length > 0 ? 'categories' : 'map')}>
              Back
            </Button>
            <Button variant="primary" onClick={commit} loading={committing} disabled={summary.willImport === 0}>
              Import {summary.willImport} transaction{summary.willImport === 1 ? '' : 's'}
            </Button>
          </div>
        </div>
      )}

      {step === 'done' && result && (
        <Panel>
          <div className="flex flex-col items-center py-6 text-center">
            <CircleCheck className="size-10 text-accent" aria-hidden="true" />
            <h2 className="display mt-3 text-2xl font-semibold">Import complete</h2>
            <dl className="num mt-5 grid grid-cols-3 gap-6 text-center">
              <div>
                <dt className="text-[13px] text-ink-2">Imported</dt>
                <dd className="text-2xl font-semibold text-accent">{result.imported}</dd>
              </div>
              <div>
                <dt className="text-[13px] text-ink-2">Skipped</dt>
                <dd className="text-2xl font-semibold">{result.skipped}</dd>
              </div>
              <div>
                <dt className="text-[13px] text-ink-2">Rejected</dt>
                <dd className="text-2xl font-semibold">{result.rejected}</dd>
              </div>
            </dl>
            <p className="mt-4 max-w-md text-sm text-ink-2">
              Skipped rows were duplicates or rows you unticked. Rejected rows had errors and weren’t imported.
              {result.lateDuplicates > 0 && ` ${result.lateDuplicates} row(s) became duplicates while you were reviewing and were skipped.`}
            </p>
            <div className="mt-6 flex flex-wrap justify-center gap-2">
              {importedRange && result.imported > 0 && (
                <ButtonLink to={transactionsLink({ from: importedRange.from, to: importedRange.to })} variant="primary">
                  View transactions
                </ButtonLink>
              )}
              <Button onClick={reset}>Import another file</Button>
              <Button variant="danger" icon={<Undo2 className="size-4" aria-hidden="true" />} onClick={() => setConfirmUndo(true)}>
                Undo this import
              </Button>
            </div>
            <p className="mt-4 text-[13px] text-ink-3">
              You can also undo it later from{' '}
              <Link to="/settings#data" className="font-medium text-accent hover:underline">
                Settings → Data
              </Link>
              .
            </p>
          </div>
          <ConfirmDialog
            open={confirmUndo}
            onClose={() => setConfirmUndo(false)}
            title="Undo this import?"
            confirmLabel="Undo import"
            message={<p>All {result.imported} transactions from this file will be removed, including any edits you’ve made to them since.</p>}
            onConfirm={async () => {
              try {
                const removed = await undoImport(result.batch.id);
                toast.success(`Import undone — ${removed} transactions removed`);
                setConfirmUndo(false);
                reset();
              } catch (error) {
                toast.error(userMessage(error));
              }
            }}
          />
        </Panel>
      )}
    </>
  );
}
