import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react';

import { cx } from '../lib/cx';
import { Button } from './button';

/**
 * Transient confirmation (DS-F1, DS-K). A toast reports that something already happened; it
 * never carries the only copy of information the user needs, which is why errors persist
 * until dismissed and why a destructive-but-reversible action offers Undo here instead of a
 * confirm dialog in front of it.
 *
 * Hand-rolled, no dependency: the surface is one list and one timer per item, and the part
 * that is genuinely fiddly (announcement semantics) is just two ARIA roles. Success is
 * `role="status"` (polite — it must not interrupt typing); error is `role="alert"`
 * (assertive — it is the consequence of something the user just did).
 */
export interface ToastOptions {
  readonly undo?: { readonly label?: string; readonly run: () => void | Promise<void> };
  readonly durationMs?: number;
}

export interface ToastApi {
  success(message: string, options?: ToastOptions): void;
  error(message: string): void;
}

type ToastKind = 'success' | 'error';

interface ToastEntry {
  readonly id: number;
  readonly kind: ToastKind;
  readonly message: string;
  readonly options: ToastOptions | undefined;
}

const DEFAULT_SUCCESS_MS = 5000;
const MAX_VISIBLE = 3;

interface ToastContextValue {
  readonly api: ToastApi;
  readonly toasts: readonly ToastEntry[];
  readonly dismiss: (id: number) => void;
}

/**
 * Outside a provider `useToast` returns this no-op rather than throwing, so a screen's
 * isolated component test does not have to mount the provider just to render a button that
 * happens to toast on success.
 */
const NOOP_API: ToastApi = {
  success: () => {},
  error: () => {},
};

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: ReactNode }): ReactElement {
  const [toasts, setToasts] = useState<readonly ToastEntry[]>([]);
  const nextId = useRef(1);

  const dismiss = useCallback((id: number) => {
    setToasts((current) => current.filter((t) => t.id !== id));
  }, []);

  const push = useCallback((kind: ToastKind, message: string, options?: ToastOptions) => {
    const entry: ToastEntry = { id: nextId.current++, kind, message, options };
    // Newest last; the oldest falls off once there are more than MAX_VISIBLE, so a burst
    // of saves cannot stack a wall of toasts over the page.
    setToasts((current) => [...current, entry].slice(-MAX_VISIBLE));
  }, []);

  const value = useMemo<ToastContextValue>(
    () => ({
      api: {
        success: (message, options) => {
          push('success', message, options);
        },
        error: (message) => {
          push('error', message);
        },
      },
      toasts,
      dismiss,
    }),
    [push, toasts, dismiss],
  );

  return <ToastContext.Provider value={value}>{children}</ToastContext.Provider>;
}

export function useToast(): ToastApi {
  const ctx = useContext(ToastContext);
  return ctx === null ? NOOP_API : ctx.api;
}

/** Mount once, near the root, inside `ToastProvider`. */
export function Toaster(): ReactElement {
  const ctx = useContext(ToastContext);
  const toasts = ctx?.toasts ?? [];
  return (
    <div
      data-testid="toaster"
      className={cx(
        'pointer-events-none fixed inset-x-0 bottom-0 z-[70] flex flex-col items-stretch gap-2',
        // Full width on compact, inset from the notch / home indicator (DS-K); a corner
        // stack from md up.
        'px-4 pb-[max(1rem,env(safe-area-inset-bottom))]',
        'md:inset-x-auto md:right-4 md:w-96 md:px-0 md:pb-4',
      )}
    >
      {ctx !== null && toasts.map((t) => <ToastItem key={t.id} entry={t} dismiss={ctx.dismiss} />)}
    </div>
  );
}

function ToastItem({
  entry,
  dismiss,
}: {
  entry: ToastEntry;
  dismiss: (id: number) => void;
}): ReactElement {
  const { id, kind, message, options } = entry;
  const [paused, setPaused] = useState(false);
  const duration = kind === 'error' ? null : (options?.durationMs ?? DEFAULT_SUCCESS_MS);
  const remaining = useRef<number | null>(duration);

  useEffect(() => {
    if (paused || remaining.current === null) return;
    const startedAt = Date.now();
    const timer = setTimeout(() => {
      dismiss(id);
    }, remaining.current);
    return () => {
      clearTimeout(timer);
      // Resume from where hover/focus interrupted, not from the full duration — otherwise
      // a cursor resting on the toast would restart its life on every flicker.
      if (remaining.current !== null) {
        remaining.current = Math.max(0, remaining.current - (Date.now() - startedAt));
      }
    };
  }, [paused, id, dismiss]);

  const undo = options?.undo;
  const onUndo = (): void => {
    if (undo === undefined) return;
    dismiss(id);
    void Promise.resolve()
      .then(() => undo.run())
      .catch(() => {
        // A failed undo is the caller's to report; swallowing here only prevents an
        // unhandled rejection from a fire-and-forget click handler.
      });
  };

  return (
    <div
      role={kind === 'error' ? 'alert' : 'status'}
      onMouseEnter={() => {
        setPaused(true);
      }}
      onMouseLeave={() => {
        setPaused(false);
      }}
      onFocus={() => {
        setPaused(true);
      }}
      onBlur={() => {
        setPaused(false);
      }}
      className={cx(
        'pointer-events-auto flex items-start gap-3 rounded-lg border bg-surface-overlay p-3',
        'shadow-overlay',
        kind === 'error' ? 'border-danger-border' : 'border-border',
        // No entrance animation at all: prefers-reduced-motion is honoured by not moving.
      )}
    >
      <p
        className={cx(
          'min-w-0 flex-1 text-base',
          kind === 'error' ? 'font-medium text-danger-text' : 'text-text',
        )}
      >
        {message}
      </p>
      {undo !== undefined && (
        <Button size="sm" onClick={onUndo}>
          {undo.label ?? 'Undo'}
        </Button>
      )}
      <Button
        size="sm"
        variant="ghost"
        aria-label="Dismiss notification"
        onClick={() => {
          dismiss(id);
        }}
      >
        <span aria-hidden="true">×</span>
      </Button>
    </div>
  );
}
