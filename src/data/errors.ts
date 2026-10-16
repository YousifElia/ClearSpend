/** An error whose message is safe and helpful to show to the person using the app. */
export class DataError extends Error {
  readonly fieldErrors: Record<string, string>;

  constructor(message: string, fieldErrors: Record<string, string> = {}) {
    super(message);
    this.name = 'DataError';
    this.fieldErrors = fieldErrors;
  }
}

/** Message for any thrown value, without leaking internals. */
export function userMessage(error: unknown, fallback = 'Something went wrong. Your data wasn’t changed.'): string {
  if (error instanceof DataError) return error.message;
  if (error instanceof Error && error.name === 'ConstraintError') return 'That would create a duplicate record, so nothing was saved.';
  if (error instanceof Error && error.name === 'QuotaExceededError') return 'Your browser is out of storage space for ClearSpend. Export a backup and free up space.';
  return fallback;
}
