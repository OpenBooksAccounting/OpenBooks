import * as DialogPrimitive from '@radix-ui/react-dialog';
import type { ReactElement, ReactNode } from 'react';

import { cx } from '../lib/cx';
import { ErrorBanner } from './error-banner';

/**
 * Radix Dialog, styled from tokens (D-24).
 *
 * The wrapper is thin on purpose. What Radix supplies here is the part that is genuinely
 * hard and genuinely not this product — the focus trap, the return of focus to the
 * trigger, `aria-modal` and the labelling relationships, inert background content, and
 * scroll locking. What it supplies no opinion about is appearance, which is why it is the
 * right base for a token layer: there is no vendor theme to override.
 */
export const Dialog = DialogPrimitive.Root;
export const DialogTrigger = DialogPrimitive.Trigger;
export const DialogClose = DialogPrimitive.Close;

export interface DialogContentProps {
  /**
   * Required, and not optional-with-a-fallback. Radix warns at runtime when a dialog has
   * no accessible name; making it a prop means the compiler asks instead.
   */
  readonly title: ReactNode;
  readonly description?: ReactNode;
  readonly children: ReactNode;
  readonly footer?: ReactNode;
  /**
   * A failure raised by the dialog's own action (DS-F4). Rendered by the dialog, at the top
   * of the scrolling body, because an error shown on the page behind a modal is inert and
   * hidden by the scrim. A prop rather than a convention: the one robust place is fixed here,
   * so a caller cannot put it below the fold of a long form. `null`/`undefined` renders nothing.
   */
  readonly error?: unknown;
  readonly className?: string | undefined;
  /**
   * `side` opens as a full-height panel on the right, for a task worked through while the
   * list it came from stays in view — paying the bills just ticked. Everything else about it
   * is the same dialog, and below `md` both are the same full-width sheet.
   */
  readonly placement?: 'center' | 'side';
}

export function DialogContent({
  title,
  description,
  children,
  footer,
  error,
  className,
  placement = 'center',
}: DialogContentProps): ReactElement {
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="fixed inset-0 z-40 bg-scrim" />
      <DialogPrimitive.Content
        className={cx(
          // Compact (< md), D-124: a full-width sheet anchored to the *top* of the screen.
          // A centred modal leaves a cramped strip down each side on a phone; a full-width
          // sheet fixes that, and the top edge (not the bottom) is where a form's first field
          // and its title should sit — the header owns the top of the screen, the form drops
          // in beneath it rather than floating up from the bottom.
          'fixed inset-x-0 top-0 z-50 max-h-[90dvh] w-full rounded-b-xl',
          // md and up: the centred dialog, unchanged from D-24 — restore the anchor, width
          // cap, centring translate, full rounding and the tighter height cap.
          placement === 'center'
            ? [
                'md:inset-x-auto md:top-1/2 md:left-1/2 md:max-h-[90dvh] md:w-[calc(100vw-2rem)]',
                'md:max-w-dialog md:-translate-x-1/2 md:-translate-y-1/2 md:rounded-t-xl',
              ].join(' ')
            : 'max-h-dvh md:inset-y-0 md:right-0 md:left-auto md:h-dvh md:max-w-form md:rounded-none',
          'border border-border bg-surface-overlay p-5 shadow-overlay',
          'flex flex-col gap-4',
          className,
        )}
      >
        {/* Visible close (DS-C2). Named "Close dialog", not "Close": footers commonly carry a
            "Close" button of their own and the two must stay distinguishable by name. Escape
            and the scrim still close it; this is for people who look for an X. */}
        <DialogPrimitive.Close
          aria-label="Close dialog"
          className="absolute top-3 right-3 inline-flex size-8 items-center justify-center rounded-md text-text-muted transition-colors hover:bg-surface-hover"
        >
          <span aria-hidden className="text-lg leading-none">
            ×
          </span>
        </DialogPrimitive.Close>

        <div className="flex flex-col gap-1 pr-8">
          <DialogPrimitive.Title className="text-lg font-semibold text-text">
            {title}
          </DialogPrimitive.Title>
          {description !== undefined && (
            <DialogPrimitive.Description className="text-sm text-text-muted">
              {description}
            </DialogPrimitive.Description>
          )}
        </div>

        {/* The body scrolls vertically, not the dialog: a long chart-of-accounts form must
            not push its own confirm button off the bottom of the viewport. `overflow-x-hidden`
            pins the horizontal axis (Initiative R): a form's fields stack and its wide tables
            carry their own `ResponsiveTable` scroller, so nothing here should ever scroll
            sideways — and a native control a hair too wide on a phone is clipped invisibly
            rather than scrolling the whole sheet. */}
        <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto">
          {error !== undefined && error !== null && <ErrorBanner error={error} className="mb-3" />}
          {children}
        </div>

        {footer !== undefined && <div className="flex justify-end gap-2">{footer}</div>}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}
