import { createDuplicateMatcher, type ImportRow } from '../domain/csvImport';
import { newId, nowISO } from '../domain/ids';
import { categoryKindFor, type ID, type ImportBatch, type Transaction } from '../domain/types';
import { db } from './db';
import { DataError } from './errors';
import { deleteTransactions } from './transactions';

/** SHA-256 of the file contents, used to warn when the exact same file is imported again. */
export async function hashText(text: string): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    // Non-secure origins lack SubtleCrypto; fall back to a cheap, non-cryptographic hash.
    let h = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
    return `fnv1a-${h.toString(16)}-${text.length}`;
  }
  const digest = await subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function findPreviousImport(fileHash: string): Promise<ImportBatch | undefined> {
  const batches = await db.importBatches.where('fileHash').equals(fileHash).toArray();
  return batches.filter((b) => !b.undoneAt).sort((a, b) => b.importedAt.localeCompare(a.importedAt))[0];
}

export interface CommitImportInput {
  fileName: string;
  fileHash: string;
  accountId: ID | null;
  rows: readonly ImportRow[];
}

export interface CommitImportResult {
  batch: ImportBatch;
  imported: number;
  skipped: number;
  rejected: number;
  /** Rows that became duplicates between preview and commit (e.g. imported in another tab). */
  lateDuplicates: number;
}

/**
 * Write the reviewed rows in one database transaction. Duplicates are re-checked inside the
 * transaction so a second tab can't sneak the same rows in twice.
 */
export async function commitImport(input: CommitImportInput): Promise<CommitImportResult> {
  return db.transaction('rw', db.transactions, db.importBatches, db.accounts, db.categories, async () => {
    if (input.accountId && !(await db.accounts.get(input.accountId))) throw new DataError('The selected account no longer exists.');
    const categoryKinds = new Map((await db.categories.toArray()).map((c) => [c.id, c.kind]));
    const now = nowISO();
    const batchId = newId();
    const selected = input.rows.filter((r) => r.include && r.status !== 'error' && r.date && r.type && r.amountMinor);

    // Re-check duplicates against the database as it is now, with the same matcher the preview
    // used. Rows the person explicitly ticked despite being duplicates are respected.
    const matcher = createDuplicateMatcher(await db.transactions.toArray(), input.accountId);
    const toAdd: Transaction[] = [];
    let skippedAsDuplicate = 0;
    for (const row of selected) {
      const candidate = { date: row.date!, type: row.type!, amountMinor: row.amountMinor!, description: row.description };
      const match = matcher.claim(candidate, row.fingerprint ?? '');
      if (match && row.status !== 'duplicate') {
        skippedAsDuplicate += 1;
        continue;
      }
      const categoryId = row.categoryId && categoryKinds.get(row.categoryId) === categoryKindFor(row.type!) ? row.categoryId : null;
      toAdd.push({
        id: newId(),
        type: row.type!,
        amountMinor: row.amountMinor!,
        date: row.date!,
        description: row.description,
        categoryId,
        accountId: input.accountId,
        toAccountId: null,
        notes: row.notes,
        excluded: false,
        isDemo: false,
        source: 'import',
        importBatchId: batchId,
        importFingerprint: row.fingerprint,
        recurringId: null,
        recurringDueDate: null,
        goalEntryId: null,
        createdAt: now,
        updatedAt: now,
      });
    }
    const rejected = input.rows.filter((r) => r.status === 'error').length;
    const batch: ImportBatch = {
      id: batchId,
      fileName: input.fileName.slice(0, 300),
      fileHash: input.fileHash,
      importedAt: now,
      accountId: input.accountId,
      totalRows: input.rows.length,
      importedCount: toAdd.length,
      skippedCount: input.rows.length - rejected - toAdd.length,
      rejectedCount: rejected,
      undoneAt: null,
    };
    await db.transactions.bulkAdd(toAdd);
    await db.importBatches.add(batch);
    return { batch, imported: toAdd.length, skipped: batch.skippedCount, rejected, lateDuplicates: skippedAsDuplicate };
  });
}

/**
 * Remove every transaction created by an import (edited ones too — they came from the file).
 * Uses the same side effects as deleting transactions by hand: a bill payment that relied on
 * an imported row re-opens that occurrence, and goal entries are unlinked.
 */
export async function undoImport(batchId: ID): Promise<number> {
  return db.transaction('rw', [db.transactions, db.importBatches, db.goalEntries, db.recurring], async () => {
    const batch = await db.importBatches.get(batchId);
    if (!batch) throw new DataError('That import no longer exists.');
    if (batch.undoneAt) throw new DataError('That import was already undone.');
    const ids = (await db.transactions.where('importBatchId').equals(batchId).primaryKeys()) as ID[];
    const removed = await deleteTransactions(ids);
    await db.importBatches.update(batchId, { undoneAt: nowISO() });
    return removed.length;
  });
}
