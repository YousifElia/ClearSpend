import 'fake-indexeddb/auto';
import '@testing-library/jest-dom/vitest';
import { afterEach } from 'vitest';

// jsdom doesn't implement <dialog> modality; give it the minimum the app relies on.
if (typeof HTMLDialogElement !== 'undefined' && !HTMLDialogElement.prototype.showModal) {
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
}

// jsdom has no layout engine: provide the browser APIs the UI touches.
if (typeof window !== 'undefined') {
  window.scrollTo = () => undefined;
  Element.prototype.scrollIntoView = function scrollIntoView() {};

  // Unmount everything a test rendered (Testing Library only does this automatically when Vitest
  // globals are on; they're off here). A tree left mounted keeps its live database queries: a
  // change that lands as the file finishes makes React commit, and React's scheduled
  // passive-effect flush reads `window.event` after Vitest has removed the jsdom globals. That was
  // the intermittent "ReferenceError: window is not defined" after passing runs.
  const { unmountAll } = await import('./unmount');
  afterEach(unmountAll);
}
