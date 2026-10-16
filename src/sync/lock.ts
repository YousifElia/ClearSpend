/**
 * Runs sync work (linking, syncing, clearing this device's copy) one task at a time. Where the
 * browser supports Web Locks this also holds across tabs, which share the same IndexedDB.
 * Never call `exclusive` from inside another `exclusive` task: it would wait for itself.
 */
let chain: Promise<unknown> = Promise.resolve();

export function exclusive<T>(task: () => Promise<T>): Promise<T> {
  const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined;
  const run = chain.then(() => (locks ? (locks.request('clearspend-sync', task) as Promise<T>) : task()));
  chain = run.catch(() => undefined);
  return run;
}
