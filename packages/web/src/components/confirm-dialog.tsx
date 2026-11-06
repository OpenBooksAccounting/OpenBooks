import { useEffect, useRef, useState, type ReactElement, type ReactNode } from 'react';

import { Button } from './button';
import { Dialog, DialogContent } from './dialog';
import { ErrorBanner } from './error-banner';

/**
 * The one sanctioned home of a danger button (DS-A3) and the only confirmation pattern
 * (DS-F3): a title that names the action, one sentence naming the object and amount, a
 * verb-labelled confirm (DS-A4), and Cancel.
 *
 * Failure stays in the dialog (DS-F4). Closing on rejection would trade the error for a
 * toast the user may miss and strand them with no idea whether the void happened.
 */
export interface ConfirmDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly title: string;
  readonly consequence: ReactNode;
  readonly confirmLabel: string;
  readonly tone?: 'danger' | 'primary';
  readonly onConfirm: () => Promise<unknown> | void;
}

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  consequence,
  confirmLabel,
  tone = 'primary',
  onConfirm,
}: ConfirmDialogProps): ReactElement {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);
  // State updates are async; a ref is what actually stops a double-click landing between
  // the first click and the re-render that disables the button.
  const inFlight = useRef(false);

  useEffect(() => {
    if (open) setError(null);
  }, [open]);

  const confirm = async (): Promise<void> => {
    if (inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    setError(null);
    try {
      await onConfirm();
      onOpenChange(false);
    } catch (e) {
      setError(e);
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  };

  const danger = tone === 'danger';

  return (
    <Dialog
      open={open}
      // Escape, overlay click and the close button all arrive here; none may abandon a
      // request that is already in flight.
      onOpenChange={(next) => {
        if (pending) return;
        onOpenChange(next);
      }}
    >
      <DialogContent
        title={title}
        footer={
          <>
            {/* Safe default for a destructive prompt: focus lands on Cancel, so a reflexive
                Enter does not destroy anything. */}
            <Button
              variant="secondary"
              disabled={pending}
              autoFocus={danger}
              onClick={() => {
                onOpenChange(false);
              }}
            >
              Cancel
            </Button>
            {/* TODO(OB-262): switch to <Button loading={pending}> once Button has it. */}
            <Button
              variant={danger ? 'danger' : 'primary'}
              disabled={pending}
              aria-busy={pending}
              autoFocus={!danger}
              onClick={() => {
                void confirm();
              }}
            >
              {confirmLabel}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <p className="text-base text-text">{consequence}</p>
          {error !== null && <ErrorBanner error={error} />}
        </div>
      </DialogContent>
    </Dialog>
  );
}
