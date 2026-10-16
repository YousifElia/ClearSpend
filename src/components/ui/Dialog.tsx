import { X } from 'lucide-react';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { cn } from '../../lib/cn';
import { Button } from './Button';
import { Input } from './Field';

interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  size?: 'sm' | 'md' | 'lg';
}

const EXIT_MS = 150;

function prefersMotion(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: no-preference)').matches;
}

/**
 * Modal built on the native <dialog> element: focus is trapped and restored by the browser,
 * Escape closes it, and the rest of the page is inert while it's open. On phones it opens as a
 * bottom sheet. Closing plays a short exit (skipped with reduced motion) while the last content
 * stays on screen, so the panel never collapses mid-fade.
 */
export function Dialog({ open, onClose, title, description, children, footer, size = 'md' }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descriptionId = useId();
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const [prevOpen, setPrevOpen] = useState(open);
  const [closing, setClosing] = useState(false);
  if (prevOpen !== open) {
    setPrevOpen(open);
    setClosing(!open && prefersMotion());
  }
  const lastView = useRef({ title, description, children, footer });
  if (open) lastView.current = { title, description, children, footer };
  const view = open ? { title, description, children, footer } : lastView.current;

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open) {
      dialog.removeAttribute('data-closing');
      if (!dialog.open) {
        dialog.showModal();
        // React's autoFocus runs before the dialog is shown, and showModal() then focuses the
        // first button (the close icon). Put focus on the first form field instead, so typing
        // starts where people expect. Dialogs without fields keep the browser's default.
        const firstField = dialog.querySelector<HTMLElement>(
          'input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([disabled]):not(.sr-only), select:not([disabled]), textarea:not([disabled])',
        );
        firstField?.focus();
      }
      return;
    }
    if (!dialog.open) return;
    if (!closing) {
      dialog.close();
      return;
    }
    dialog.setAttribute('data-closing', '');
    const timer = window.setTimeout(() => {
      dialog.removeAttribute('data-closing');
      dialog.close();
      setClosing(false);
    }, EXIT_MS);
    return () => window.clearTimeout(timer);
  }, [open, closing]);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const handleCancel = (event: Event) => {
      event.preventDefault();
      onCloseRef.current();
    };
    dialog.addEventListener('cancel', handleCancel);
    return () => dialog.removeEventListener('cancel', handleCancel);
  }, []);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      onMouseDown={(event) => {
        if (event.target === ref.current) onClose();
      }}
      className={cn(
        'sheet m-auto max-h-[min(92dvh,900px)] w-[calc(100%-1.5rem)] overflow-hidden rounded-2xl border border-line bg-surface p-0 text-ink shadow-pop',
        'max-sm:mb-0 max-sm:max-h-[94dvh] max-sm:w-full max-sm:max-w-none max-sm:rounded-b-none max-sm:border-x-0 max-sm:border-b-0',
        size === 'sm' && 'max-w-md',
        size === 'md' && 'max-w-xl',
        size === 'lg' && 'max-w-3xl',
      )}
    >
      {(open || closing) && (
        <div className="flex max-h-[min(92dvh,900px)] flex-col max-sm:max-h-[94dvh]">
          <header className="flex items-start justify-between gap-4 border-b border-line px-5 pt-4 pb-3.5">
            <div className="min-w-0">
              <h2 id={titleId} className="display text-[21px] leading-tight font-semibold">
                {view.title}
              </h2>
              {view.description && (
                <p id={descriptionId} className="mt-1 text-sm text-ink-2">
                  {view.description}
                </p>
              )}
            </div>
            <button type="button" onClick={onClose} className="press -mt-1 -mr-2 inline-flex size-10 shrink-0 items-center justify-center rounded-lg text-ink-3 hover:bg-subtle hover:text-ink" aria-label="Close dialog">
              <X className="size-5" aria-hidden="true" />
            </button>
          </header>
          <div className="scrollbar-thin overflow-y-auto px-5 py-4">{view.children}</div>
          {view.footer && (
            <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-line bg-canvas/70 px-5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">{view.footer}</footer>
          )}
        </div>
      )}
    </dialog>
  );
}

interface ConfirmDialogProps {
  open: boolean;
  onClose: () => void;
  onConfirm: () => Promise<void> | void;
  title: string;
  message: ReactNode;
  confirmLabel: string;
  tone?: 'danger' | 'default';
  /** Require typing this word to enable the confirm button (for irreversible actions). */
  confirmText?: string;
}

export function ConfirmDialog({ open, onClose, onConfirm, title, message, confirmLabel, tone = 'danger', confirmText }: ConfirmDialogProps) {
  const [busy, setBusy] = useState(false);
  const [typed, setTyped] = useState('');
  const inputId = useId();

  useEffect(() => {
    if (!open) {
      setTyped('');
      setBusy(false);
    }
  }, [open]);

  const blocked = confirmText !== undefined && typed.trim() !== confirmText;

  return (
    <Dialog
      open={open}
      onClose={busy ? () => undefined : onClose}
      title={title}
      size="sm"
      footer={
        <>
          <Button onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button
            variant={tone === 'danger' ? 'danger-solid' : 'primary'}
            loading={busy}
            disabled={blocked}
            onClick={async () => {
              setBusy(true);
              try {
                await onConfirm();
              } finally {
                setBusy(false);
              }
            }}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="space-y-3 text-sm text-ink-2">{message}</div>
      {confirmText !== undefined && (
        <div className="mt-4 flex flex-col gap-1.5">
          <label htmlFor={inputId} className="text-[13px] font-medium text-ink">
            Type <span className="font-semibold">{confirmText}</span> to confirm
          </label>
          <Input id={inputId} value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" autoFocus />
        </div>
      )}
    </Dialog>
  );
}
