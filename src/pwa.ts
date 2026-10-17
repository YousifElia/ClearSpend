/**
 * The installed app updates itself in the background: when a new version has downloaded, the
 * service worker (registered in main.tsx) announces it here and the UI offers a reload, rather
 * than reloading in the middle of whatever the person is doing. Unsynced changes are safe either
 * way: they live in IndexedDB.
 */
type ApplyUpdate = () => void;

let pending: ApplyUpdate | null = null;
const listeners = new Set<(apply: ApplyUpdate | null) => void>();

export function announceUpdate(apply: ApplyUpdate): void {
  pending = apply;
  for (const listener of listeners) listener(apply);
}

export function onUpdateReady(listener: (apply: ApplyUpdate | null) => void): () => void {
  listeners.add(listener);
  listener(pending);
  return () => {
    listeners.delete(listener);
  };
}
