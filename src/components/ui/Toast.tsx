import { CircleCheck, Info, TriangleAlert, X } from 'lucide-react';
import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { cn } from '../../lib/cn';

type ToastTone = 'success' | 'error' | 'info';

interface ToastAction {
  label: string;
  onClick: () => void | Promise<void>;
}

interface ToastItem {
  id: number;
  message: string;
  tone: ToastTone;
  action?: ToastAction;
}

interface ToastApi {
  show: (message: string, options?: { tone?: ToastTone; action?: ToastAction }) => void;
  success: (message: string, action?: ToastAction) => void;
  error: (message: string) => void;
}

const ToastContext = createContext<ToastApi | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const nextId = useRef(1);

  const dismiss = useCallback((id: number) => setItems((list) => list.filter((t) => t.id !== id)), []);

  const show = useCallback<ToastApi['show']>(
    (message, options = {}) => {
      const id = nextId.current++;
      const item: ToastItem = { id, message, tone: options.tone ?? 'info', action: options.action };
      setItems((list) => [...list.slice(-2), item]);
      window.setTimeout(() => dismiss(id), options.action ? 8000 : item.tone === 'error' ? 7000 : 4500);
    },
    [dismiss],
  );

  const api = useMemo<ToastApi>(
    () => ({
      show,
      success: (message, action) => show(message, { tone: 'success', action }),
      error: (message) => show(message, { tone: 'error' }),
    }),
    [show],
  );

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-50 flex flex-col items-center gap-2 px-3 lg:bottom-6 lg:pl-64" aria-live="polite" aria-atomic="false">
        {items.map((t) => {
          const Icon = t.tone === 'success' ? CircleCheck : t.tone === 'error' ? TriangleAlert : Info;
          return (
            <div
              key={t.id}
              role={t.tone === 'error' ? 'alert' : 'status'}
              className="toast-in pointer-events-auto flex w-full max-w-md items-center gap-3 rounded-xl bg-forest px-4 py-3 text-sm text-on-forest shadow-pop ring-1 ring-forest-line"
            >
              <Icon className={cn('size-[18px] shrink-0', t.tone === 'error' ? 'text-danger-soft dark:text-danger' : 'saved-tick text-lime')} aria-hidden="true" />
              <span className="flex-1">{t.message}</span>
              {t.action && (
                <button
                  type="button"
                  className="press rounded-md px-2.5 py-1.5 font-semibold text-lime hover:bg-forest-2"
                  onClick={async () => {
                    dismiss(t.id);
                    try {
                      await t.action?.onClick();
                    } catch {
                      // e.g. Undo after the same bill payment was recorded again: the database
                      // refuses the duplicate, and the person needs to know it didn't happen.
                      show(`“${t.action?.label}” couldn’t be completed because your records changed since. Nothing else was modified.`, { tone: 'error' });
                    }
                  }}
                >
                  {t.action.label}
                </button>
              )}
              <button type="button" onClick={() => dismiss(t.id)} className="-mr-1 inline-flex size-8 items-center justify-center rounded-md text-on-forest-2 hover:bg-forest-2 hover:text-on-forest" aria-label="Dismiss notification">
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastApi {
  const api = useContext(ToastContext);
  if (!api) throw new Error('useToast must be used inside <ToastProvider>');
  return api;
}
