import { Database, Download, FileJson, Undo2, Upload } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { Button, buttonClasses } from '../../components/ui/Button';
import { ConfirmDialog, Dialog } from '../../components/ui/Dialog';
import { SegmentedControl } from '../../components/ui/Field';
import { Panel } from '../../components/ui/Primitives';
import { useToast } from '../../components/ui/Toast';
import { buildBackup, exportTransactionsCsv, restoreBackup, type RestoreMode } from '../../data/dataManagement';
import { userMessage } from '../../data/errors';
import { undoImport } from '../../data/imports';
import { countRecords, parseBackup, type BackupFile } from '../../domain/backup';
import { localDateOf } from '../../domain/dates';
import type { ImportBatch } from '../../domain/types';
import { useData } from '../../hooks/useData';
import { useFormat } from '../../hooks/useFormat';
import { useSync } from '../../sync/SyncProvider';
import { downloadText, readFileAsText, timestampForFilename } from '../../lib/download';

export function DataSection() {
  const data = useData();
  const fmt = useFormat();
  const synced = useSync() !== null;
  const toast = useToast();
  const id = useId();
  const fileRef = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<{ backup: BackupFile; warnings: string[]; fileName: string } | null>(null);
  const [restoreErrors, setRestoreErrors] = useState<string[] | null>(null);
  const [mode, setMode] = useState<RestoreMode>('merge');
  const [replaceConfirmed, setReplaceConfirmed] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [undoing, setUndoing] = useState<ImportBatch | null>(null);

  const exportCsv = async () => {
    try {
      const csv = await exportTransactionsCsv();
      downloadText(`clearspend-transactions-${timestampForFilename()}.csv`, csv, 'text/csv;charset=utf-8');
      toast.success(`Exported ${data.transactions.length} transactions`);
    } catch (error) {
      toast.error(userMessage(error));
    }
  };

  const downloadBackup = async () => {
    try {
      const backup = await buildBackup();
      downloadText(`clearspend-backup-${timestampForFilename()}.json`, JSON.stringify(backup, null, 2), 'application/json');
      toast.success('Backup downloaded. Keep it somewhere safe — it contains all your financial records.');
    } catch (error) {
      toast.error(userMessage(error));
    }
  };

  const pickBackup = async (file: File) => {
    setRestoreErrors(null);
    if (file.size > 50 * 1024 * 1024) {
      setRestoreErrors(['That file is too large to be a ClearSpend backup.']);
      return;
    }
    try {
      const text = await readFileAsText(file);
      const result = parseBackup(text);
      if (!result.ok) setRestoreErrors(result.errors);
      else {
        setPending({ backup: result.backup, warnings: result.warnings, fileName: file.name });
        setMode('merge');
        setReplaceConfirmed(false);
      }
    } catch {
      setRestoreErrors(['ClearSpend couldn’t read that file.']);
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const restore = async () => {
    if (!pending) return;
    setRestoring(true);
    try {
      const result = await restoreBackup(pending.backup, mode);
      const added = Object.values(result.added).reduce((a, b) => a + b, 0);
      const skipped = Object.values(result.skipped).reduce((a, b) => a + b, 0);
      toast.success(mode === 'replace' ? `Backup restored (${added} records).` : `Merged ${added} new records${skipped ? `; ${skipped} already existed and were kept as they are` : ''}.`);
      setPending(null);
    } catch (error) {
      toast.error(userMessage(error, 'The restore failed and your existing data was left unchanged.'));
    } finally {
      setRestoring(false);
    }
  };

  const batches = [...data.importBatches].sort((a, b) => b.importedAt.localeCompare(a.importedAt));

  return (
    <Panel id="data" className="scroll-mt-20" title="Export, backup and restore" description="Your data is yours. Export it as a spreadsheet, or keep a full JSON backup you can restore later — on this device or another one.">
      {/* One ruled list of actions, not boxes inside the section's own box. */}
      <ul className="divide-y divide-line border-y border-line">
        <li className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
          <div className="flex min-w-0 gap-3">
            <Download className="mt-0.5 size-5 shrink-0 text-ink-3" aria-hidden="true" />
            <div>
              <h3 className="text-sm font-semibold">Export transactions</h3>
              <p className="mt-0.5 text-[13px] text-ink-2">CSV for spreadsheets. ClearSpend can import it back.</p>
            </div>
          </div>
          <Button size="sm" className="shrink-0 max-sm:ml-8 max-sm:self-start" onClick={exportCsv} disabled={data.transactions.length === 0}>
            Download CSV
          </Button>
        </li>
        <li className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
          <div className="flex min-w-0 gap-3">
            <FileJson className="mt-0.5 size-5 shrink-0 text-ink-3" aria-hidden="true" />
            <div>
              <h3 className="text-sm font-semibold">Full backup</h3>
              <p className="mt-0.5 text-[13px] text-ink-2">Everything — transactions, budgets, bills, goals, settings and progress — as JSON.</p>
            </div>
          </div>
          <Button size="sm" className="shrink-0 max-sm:ml-8 max-sm:self-start" onClick={downloadBackup}>
            Download backup
          </Button>
        </li>
        <li className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
          <div className="flex min-w-0 gap-3">
            <Upload className="mt-0.5 size-5 shrink-0 text-ink-3" aria-hidden="true" />
            <div>
              <h3 className="text-sm font-semibold">Restore a backup</h3>
              <p className="mt-0.5 text-[13px] text-ink-2">Checked in full before anything changes.</p>
            </div>
          </div>
          <div className="shrink-0 max-sm:ml-8">
            <input ref={fileRef} id={`${id}-restore`} type="file" accept=".json,application/json" className="peer sr-only" onChange={(e) => e.target.files?.[0] && void pickBackup(e.target.files[0])} />
            <label htmlFor={`${id}-restore`} className={buttonClasses('secondary', 'sm', 'cursor-pointer peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-focus')}>
              Choose backup file
            </label>
          </div>
        </li>
      </ul>
      {restoreErrors && (
        <div className="mt-4 rounded-lg bg-danger-soft px-4 py-3 text-sm text-danger" role="alert">
          <p className="font-semibold">That backup can’t be restored. Nothing was changed.</p>
          <ul className="mt-1 list-disc pl-5">
            {restoreErrors.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        </div>
      )}
      <p className="mt-4 text-[12px] text-ink-3">
        Backups are plain JSON and are <strong className="font-semibold">not encrypted</strong>. The format is documented in <code>docs/BACKUP_FORMAT.md</code>.
      </p>

      <h3 className="mt-6 flex items-center gap-2 text-sm font-semibold">
        <Database className="size-4 text-ink-3" aria-hidden="true" /> Import history
      </h3>
      {batches.length === 0 ? (
        <p className="mt-1 text-sm text-ink-2">No CSV imports yet.</p>
      ) : (
        <ul className="mt-2 divide-y divide-line">
          {batches.map((b) => (
            <li key={b.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
              <span className="min-w-0">
                <span className="font-medium">{b.fileName}</span>
                <span className="block text-[12px] text-ink-3">
                  {fmt.date(localDateOf(b.importedAt))} · {b.importedCount} imported · {b.skippedCount} skipped · {b.rejectedCount} rejected
                  {b.undoneAt ? ` · undone ${fmt.date(localDateOf(b.undoneAt))}` : ''}
                </span>
              </span>
              {!b.undoneAt && b.importedCount > 0 && (
                <Button size="sm" variant="ghost" icon={<Undo2 className="size-3.5" aria-hidden="true" />} onClick={() => setUndoing(b)}>
                  Undo import
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}

      {pending && (
        <Dialog
          open
          onClose={() => setPending(null)}
          title="Restore backup"
          description={`${pending.fileName} · exported ${fmt.date(localDateOf(pending.backup.exportedAt))}`}
          footer={
            <>
              <Button onClick={() => setPending(null)}>Cancel</Button>
              <Button variant={mode === 'replace' ? 'danger-solid' : 'primary'} loading={restoring} onClick={restore} disabled={mode === 'replace' && !replaceConfirmed}>
                {mode === 'replace' ? 'Replace all data' : 'Merge into my data'}
              </Button>
            </>
          }
        >
          <div className="grid gap-4 text-sm">
            <div>
              <p className="font-medium">This backup contains:</p>
              <ul className="num mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-ink-2">
                {countRecords(pending.backup.data).map((c) => (
                  <li key={c.key} className="flex justify-between gap-2">
                    <span>{c.label}</span>
                    <span className="font-medium text-ink">{c.count}</span>
                  </li>
                ))}
              </ul>
            </div>
            {pending.warnings.length > 0 && (
              <ul className="list-disc rounded-lg bg-warn-soft py-2 pr-3 pl-7 text-[13px] text-ink">
                {pending.warnings.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            )}
            <SegmentedControl<RestoreMode>
              label="Restore mode"
              value={mode}
              onChange={setMode}
              options={[
                { value: 'merge', label: 'Merge' },
                { value: 'replace', label: 'Replace' },
              ]}
              className="w-full"
            />
            {mode === 'merge' ? (
              <p className="text-ink-2">Adds records from the backup that you don’t already have. Nothing you have now is changed or removed.</p>
            ) : (
              <div className="rounded-lg border border-danger/40 bg-danger-soft px-3 py-2 text-ink">
                <p>
                  <strong className="font-semibold">Everything currently in ClearSpend will be deleted</strong>
                  {synced ? ', in your account and on every device signed in to it,' : ''} and replaced with this backup ({data.transactions.length} current transactions would be removed).
                </p>
                <button type="button" onClick={downloadBackup} className="mt-1 font-medium text-danger underline underline-offset-2">
                  Download a backup of your current data first
                </button>
                <label className="mt-2 flex items-start gap-2 text-[13px]">
                  <input type="checkbox" className="mt-0.5 size-4 accent-[var(--cs-danger)]" checked={replaceConfirmed} onChange={(e) => setReplaceConfirmed(e.target.checked)} />
                  I understand my current data will be permanently replaced.
                </label>
              </div>
            )}
          </div>
        </Dialog>
      )}
      <ConfirmDialog
        open={undoing !== null}
        onClose={() => setUndoing(null)}
        title={`Undo import of ${undoing?.fileName}?`}
        confirmLabel="Undo import"
        message={<p>The {undoing?.importedCount} transactions created by this import will be removed, including any edits you’ve made to them.</p>}
        onConfirm={async () => {
          if (!undoing) return;
          try {
            const removed = await undoImport(undoing.id);
            toast.success(`Import undone — ${removed} transactions removed`);
            setUndoing(null);
          } catch (error) {
            toast.error(userMessage(error));
          }
        }}
      />
    </Panel>
  );
}
