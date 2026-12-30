/**
 * Runtime validation for user input, stored records and backup files.
 */
import { z } from 'zod';
import { isValidISODate, isValidMonthKey } from './dates';
import { MAX_AMOUNT_MINOR } from './money';

// Zod speeds itself up by building code from text, which the hosted site's security policy forbids
// (src/config/hostedBuild.ts). It would only try, log a warning and carry on; don't let it try.
z.config({ jitless: true });

export const isoDateSchema = z.string().refine((v) => isValidISODate(v), { error: 'Enter a valid date.' });
const monthKeySchema = z.string().refine((v) => isValidMonthKey(v), { error: 'Invalid month.' });
const amountSchema = z
  .number({ error: 'Enter an amount.' })
  .int({ error: 'Amounts must be whole minor units.' })
  .positive({ error: 'The amount must be greater than zero.' })
  .max(MAX_AMOUNT_MINOR, { error: 'That amount is too large.' });
const idSchema = z.string().min(1).max(100);
const nullableId = idSchema.nullable();
const timestamp = z.string().min(1);

export const transactionTypeSchema = z.enum(['income', 'expense', 'transfer', 'refund']);

export const transactionInputSchema = z
  .object({
    type: transactionTypeSchema,
    amountMinor: amountSchema,
    date: isoDateSchema,
    description: z.string().trim().min(1, { error: 'Add a description or merchant.' }).max(200, { error: 'Keep the description under 200 characters.' }),
    categoryId: nullableId,
    accountId: nullableId,
    toAccountId: nullableId,
    notes: z.string().max(2000, { error: 'Keep notes under 2,000 characters.' }),
    excluded: z.boolean(),
  })
  .superRefine((value, ctx) => {
    if (value.type === 'transfer') {
      if (!value.accountId) ctx.addIssue({ code: 'custom', path: ['accountId'], message: 'Choose the account the money left.' });
      if (!value.toAccountId) ctx.addIssue({ code: 'custom', path: ['toAccountId'], message: 'Choose the account the money went to.' });
      if (value.accountId && value.accountId === value.toAccountId) {
        ctx.addIssue({ code: 'custom', path: ['toAccountId'], message: 'Choose two different accounts.' });
      }
      if (value.categoryId) ctx.addIssue({ code: 'custom', path: ['categoryId'], message: 'Transfers don’t use categories.' });
    } else if (value.toAccountId) {
      ctx.addIssue({ code: 'custom', path: ['toAccountId'], message: 'Only transfers have a destination account.' });
    }
  });

export type TransactionInput = z.infer<typeof transactionInputSchema>;

export const transactionRecordSchema = z.object({
  id: idSchema,
  type: transactionTypeSchema,
  amountMinor: amountSchema,
  date: isoDateSchema,
  description: z.string().max(500),
  categoryId: nullableId,
  accountId: nullableId,
  toAccountId: nullableId,
  notes: z.string().max(5000),
  excluded: z.boolean(),
  isDemo: z.boolean(),
  source: z.enum(['manual', 'import', 'recurring', 'goal', 'demo', 'bank']),
  importBatchId: nullableId,
  importFingerprint: z.string().max(1000).nullable(),
  recurringId: nullableId,
  recurringDueDate: isoDateSchema.nullable(),
  goalEntryId: nullableId,
  createdAt: timestamp,
  updatedAt: timestamp,
});

export const categoryRecordSchema = z.object({
  id: idSchema,
  name: z.string().trim().min(1).max(60),
  kind: z.enum(['expense', 'income']),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  icon: z.string().max(40),
  archived: z.boolean(),
  isDefault: z.boolean(),
  sortOrder: z.number().int(),
  createdAt: timestamp,
  updatedAt: timestamp,
});

export const accountRecordSchema = z.object({
  id: idSchema,
  name: z.string().trim().min(1).max(60),
  type: z.enum(['checking', 'savings', 'credit', 'cash', 'other']),
  openingBalanceMinor: z.number().int().min(-MAX_AMOUNT_MINOR).max(MAX_AMOUNT_MINOR),
  archived: z.boolean(),
  isDemo: z.boolean(),
  createdAt: timestamp,
  updatedAt: timestamp,
});

export const budgetRecordSchema = z.object({
  id: idSchema,
  month: monthKeySchema,
  categoryId: idSchema,
  limitMinor: amountSchema,
  isDemo: z.boolean(),
  createdAt: timestamp,
  updatedAt: timestamp,
});

export const recurringRecordSchema = z.object({
  id: idSchema,
  name: z.string().trim().min(1).max(100),
  amountMinor: amountSchema,
  categoryId: nullableId,
  accountId: nullableId,
  interval: z.enum(['weekly', 'biweekly', 'monthly', 'quarterly', 'yearly']),
  anchorDate: isoDateSchema,
  nextDueDate: isoDateSchema,
  status: z.enum(['active', 'paused', 'cancelled']),
  isSubscription: z.boolean(),
  notes: z.string().max(2000),
  isDemo: z.boolean(),
  createdAt: timestamp,
  updatedAt: timestamp,
});

export const goalRecordSchema = z.object({
  id: idSchema,
  name: z.string().trim().min(1).max(100),
  targetMinor: amountSchema,
  targetDate: isoDateSchema.nullable(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  archived: z.boolean(),
  notes: z.string().max(2000),
  isDemo: z.boolean(),
  createdAt: timestamp,
  updatedAt: timestamp,
});

export const goalEntryRecordSchema = z.object({
  id: idSchema,
  goalId: idSchema,
  date: isoDateSchema,
  type: z.enum(['contribution', 'withdrawal']),
  amountMinor: amountSchema,
  note: z.string().max(500),
  transactionId: nullableId,
  isDemo: z.boolean(),
  createdAt: timestamp,
});

export const settingsRecordSchema = z.object({
  id: z.literal('settings'),
  currency: z.string().regex(/^[A-Z]{3}$/),
  locale: z.string().min(2).max(20),
  dateFormat: z.enum(['medium', 'iso', 'dmy', 'mdy']),
  theme: z.enum(['system', 'light', 'dark']),
  weekStartsOn: z.union([z.literal(0), z.literal(1)]),
  budgetWarningThreshold: z.number().int().min(50).max(100),
  pacingAlerts: z.boolean(),
  onboarded: z.boolean(),
  createdAt: timestamp,
  updatedAt: timestamp,
});

export const lessonProgressSchema = z.object({ lessonId: z.string().min(1).max(100), completedAt: timestamp });

export const challengeRecordSchema = z.object({
  id: idSchema,
  challengeId: z.string().min(1).max(100),
  periodKey: z.string().min(1).max(40),
  startedAt: timestamp,
  completedAt: timestamp.nullable(),
});

export const importBatchSchema = z.object({
  id: idSchema,
  fileName: z.string().max(300),
  fileHash: z.string().max(200),
  importedAt: timestamp,
  accountId: nullableId,
  totalRows: z.number().int().min(0),
  importedCount: z.number().int().min(0),
  skippedCount: z.number().int().min(0),
  rejectedCount: z.number().int().min(0),
  undoneAt: timestamp.nullable(),
});

export const checkInSchema = z.object({ weekStart: isoDateSchema, completedAt: timestamp });

/** First human-readable message for each field path. */
export function fieldErrors(error: z.ZodError): Record<string, string> {
  const result: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join('.') || '_';
    if (!(key in result)) result[key] = issue.message;
  }
  return result;
}
