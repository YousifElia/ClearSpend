import { cleanup } from '@testing-library/react';

const nextImmediate = () => new Promise<void>((resolve) => setImmediate(resolve));

/**
 * Unmount everything a test rendered, then let React finish the work that unmounting itself
 * schedules. An unmount is a commit too: React runs its effect cleanups (which unsubscribe the
 * live database queries) from a scheduler callback on a later tick, and that callback reads
 * `window.event`. Draining it here keeps it inside the test, while the jsdom globals still exist.
 *
 * React's scheduler runs on `setImmediate` in Node, so two turns of the check phase cover the
 * callback it queued and any follow-up it queues while running.
 */
export async function unmountAll(): Promise<void> {
  cleanup();
  await nextImmediate();
  await nextImmediate();
}
