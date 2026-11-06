import { useQueryClient } from '@tanstack/react-query';
import type { ReactElement } from 'react';
import { useMemo, useState } from 'react';

import { presentApiError } from '../../api';
import {
  ActionMenu,
  Button,
  Combobox,
  ConfirmDialog,
  ErrorBanner,
  Field,
  FieldLabel,
  ResponsiveTable,
  TextInput,
  formatMoney,
  useToast,
} from '../../components';
import type { ComboboxOption } from '../../components';
import { cx } from '../../lib/cx';
import { useUnsavedChangesGuard } from '../../lib/use-unsaved-changes-guard';
import { useIsCompact } from '../../lib/use-viewport';
import { ContactFormDialog } from '../contacts/contact-form';
import { CatalogItemDialog } from '../settings/catalog-item-dialog';
import { useCatalogItemChoices } from '../settings/catalog-queries';
import { LineCard, LineRow, applyCatalogItem } from './line-row';
import { OrderHeader } from './order-header';
import {
  blankLine,
  isUntouched,
  lineProblem,
  blankFormState,
  stateFromOrder,
  toCreateRequest,
  toUpdateRequest,
} from './order-state';
import type { OrderFormState, OrderLineDraft } from './order-state';
import {
  VENDORS_QUERY_KEY,
  useApprovePurchaseOrder,
  useCreatePurchaseOrder,
  useDiscardPurchaseOrder,
  useIntentKey,
  useUpdatePurchaseOrder,
} from './queries';
import type { PurchaseOrder, PurchaseOrderReferenceData } from './queries';

/**
 * The draft editor, as a routed page rather than a dialog (the AP-side mirror of
 * `estimates/estimate-editor.tsx`).
 *
 * ## A new order is not a server record until it is saved (P-3)
 *
 * `/purchase-orders/new` mounts this with `order: null`: nothing exists on the server, the
 * vendor is unset, and nothing is written until the user saves or approves — so an abandoned
 * click leaves no orphan draft and no wrong vendor behind. The first save `POST`s the draft
 * with the vendor the user picked and hands it to `onCreated`, which moves to its own URL;
 * every later save is an update. Approve on an unsaved order creates it first.
 *
 * ## Approve and Discard are `ConfirmDialog`s
 *
 * Approve numbers the order and locks it (there is no path back to draft), so it confirms
 * (DS-F3) naming the vendor and, when the figure is current, the total. Discard deletes a saved
 * draft and is a danger confirm reached from the overflow menu (DS-A3); an unsaved order has
 * nothing to discard.
 *
 * ## Nothing here computes tax or offers a tax-rate picker
 *
 * A purchase-order line carries no tax rate and `taxMode` never varies (`order-state.ts`'s file
 * header) — so this page has no tax-mode selector and no tax-rate, net, or gross columns. And a
 * purchase order needs no line at all to be saved (D-M7's arity checks belong at approval).
 */
export interface PurchaseOrderEditorProps {
  /** The saved draft, or `null` for a new order that has not been saved yet. */
  readonly order: PurchaseOrder | null;
  readonly reference: PurchaseOrderReferenceData;
  /** The first save of a new order: move to the saved draft's own URL. */
  readonly onCreated: (order: PurchaseOrder) => void;
  readonly onApproved: (order: PurchaseOrder) => void;
  readonly onDiscarded: () => void;
}

export function PurchaseOrderEditor({
  order,
  reference,
  onCreated,
  onApproved,
  onDiscarded,
}: PurchaseOrderEditorProps): ReactElement {
  const queryClient = useQueryClient();
  const isCompact = useIsCompact();
  const toast = useToast();

  const [state, setState] = useState<OrderFormState>(() =>
    order === null ? blankFormState() : stateFromOrder(order),
  );
  const [saved, setSaved] = useState<PurchaseOrder | null>(order);
  const [dirty, setDirty] = useState(false);
  /** Set once the user has tried to save or approve, so "required" errors appear on demand. */
  const [attempted, setAttempted] = useState(false);
  const [confirming, setConfirming] = useState<'approve' | 'discard' | null>(null);
  const [newVendorName, setNewVendorName] = useState<string | null>(null);
  /**
   * The line that opened the inline "Create item" dialog, and the description it had typed —
   * held so the created item can be applied back to that line (D-CAT-2).
   */
  const [creatingItemFor, setCreatingItemFor] = useState<{ key: string; typed: string } | null>(
    null,
  );

  // A purchase order seeds from the purchase catalog; its picker suggests only active purchase items.
  const catalogItems = useCatalogItemChoices('purchase');

  const create = useCreatePurchaseOrder();
  const update = useUpdatePurchaseOrder();
  const approve = useApprovePurchaseOrder();
  const discard = useDiscardPurchaseOrder();
  const intentKey = useIntentKey();

  const saving = create.isPending || update.isPending;
  const busy = saving || approve.isPending || discard.isPending;

  useUnsavedChangesGuard(dirty);

  /**
   * The last refusal, held rather than derived from the three mutations: only the most recent
   * attempt is the one the user is looking at, and reading `update.error ?? approve.error` would
   * keep showing a stale failure a later successful save answered.
   */
  const [failure, setFailure] = useState<unknown>(null);
  const presented = failure === null ? null : presentApiError(failure);
  const fieldErrors = presented?.fieldErrors ?? {};
  const vendorMissing = attempted && state.contactId === null;
  const issueDateMissing = attempted && state.issueDate.trim() === '';

  function edit(next: OrderFormState): void {
    setState(next);
    setDirty(true);
  }

  function editLine(line: OrderLineDraft): void {
    edit({
      ...state,
      lines: state.lines.map((existing) => (existing.key === line.key ? line : existing)),
    });
  }

  const vendorOptions = useMemo<ComboboxOption[]>(
    () =>
      reference.vendors.map((vendor) => ({
        value: vendor.id,
        label: vendor.displayName,
        ...(vendor.code === null ? {} : { detail: vendor.code }),
        // Archived vendors are listed and disabled rather than omitted, so a draft that already
        // names one still shows which vendor it is for.
        disabled: !vendor.isActive && vendor.id !== state.contactId,
      })),
    [reference.vendors, state.contactId],
  );

  const accountOptions = useMemo<ComboboxOption[]>(
    () =>
      reference.accounts.map((account) => ({
        value: account.id,
        label: account.name,
        detail: account.code,
        disabled: !account.isActive,
      })),
    [reference.accounts],
  );

  // A started-but-unfinished line — the only line-level nag this screen makes, since an entirely
  // blank trailing row is dropped on save (`isUntouched`) rather than complained about.
  const hasIncompleteLine = state.lines.some(
    (line) => !isUntouched(line) && lineProblem(line) !== null,
  );

  /** Required fields the server would refuse anyway, caught first so the message sits on the field. */
  function requiredMissing(): boolean {
    setAttempted(true);
    return state.contactId === null || state.issueDate.trim() === '';
  }

  async function persist(): Promise<PurchaseOrder> {
    let result: PurchaseOrder;
    if (saved === null) {
      const body = toCreateRequest(state);
      result = await create.mutateAsync({
        ...body,
        // Held against the content, so a retry after a dropped response replays the original
        // create instead of minting a second draft.
        idempotencyKey: intentKey(`create:${JSON.stringify(body)}`),
      });
    } else {
      const patch = toUpdateRequest(state);
      result = await update.mutateAsync({
        purchaseOrderId: saved.id,
        patch,
        // Minted per save and never held against the order, so the *same* key with edited
        // content is an `idempotency_key_conflict` rather than a silent replay.
        idempotencyKey: intentKey(`update:${saved.id}:${JSON.stringify(patch)}`),
      });
    }
    // Re-read from the response rather than keeping the local copy — this is where the server's
    // own recompute of every line's figures arrives.
    setState(stateFromOrder(result));
    setSaved(result);
    setDirty(false);
    return result;
  }

  async function handleSave(): Promise<void> {
    setFailure(null);
    if (requiredMissing()) return;
    try {
      const wasNew = saved === null;
      const result = await persist();
      toast.success('Purchase order saved');
      if (wasNew) onCreated(result);
    } catch (error) {
      setFailure(error);
    }
  }

  function handleApproveClick(): void {
    setFailure(null);
    if (requiredMissing()) return;
    setConfirming('approve');
  }

  /** Throws on refusal so `ConfirmDialog` shows it inside the dialog (DS-F4). */
  async function approveConfirmed(): Promise<void> {
    // Approve saves first: it approves what the *server* holds, and an editor that let it run
    // against a stale stored draft would number a version the user cannot see.
    const current = dirty || saved === null ? await persist() : saved;
    const approved = await approve.mutateAsync({
      purchaseOrderId: current.id,
      idempotencyKey: intentKey(`approve:${current.id}`),
    });
    toast.success('Purchase order approved');
    onApproved(approved);
  }

  async function discardConfirmed(): Promise<void> {
    if (saved === null) return;
    await discard.mutateAsync({
      purchaseOrderId: saved.id,
      idempotencyKey: intentKey(`discard:${saved.id}`),
    });
    toast.success('Draft discarded');
    onDiscarded();
  }

  /**
   * Built once and handed to `OrderHeader`, which puts it in the header on desktop and the
   * fixed bottom bar on compact — one set of handlers either way. Approve is the one primary
   * (DS-A1); Discard is a danger confirm in the overflow menu (DS-A3), and an unsaved order has
   * nothing to discard.
   */
  const actions = (
    <>
      {saved !== null && (
        <ActionMenu
          items={[
            {
              label: 'Discard draft',
              tone: 'danger',
              onSelect: () => setConfirming('discard'),
            },
          ]}
        />
      )}
      <Button
        loading={saving}
        disabled={approve.isPending || (saved !== null && !dirty)}
        onClick={() => {
          void handleSave();
        }}
      >
        Save draft
      </Button>
      <Button variant="primary" disabled={busy} onClick={handleApproveClick}>
        Approve
      </Button>
    </>
  );

  const vendorName = vendorOptions.find((option) => option.value === state.contactId)?.label;

  const incompleteHint = hasIncompleteLine && (
    <span className="text-sm text-text-subtle">
      Every line started needs a description, an account and a unit price.
    </span>
  );

  const memoField = (
    <Field className="w-full" error={fieldErrors['memo']}>
      <FieldLabel>Memo</FieldLabel>
      <textarea
        className="min-h-24 w-full resize-y rounded-md border border-control bg-surface px-3 py-2 text-base text-text placeholder:text-text-subtle focus:outline-none focus:ring-2 focus:ring-accent"
        aria-label="Memo"
        value={state.memo}
        disabled={busy}
        onChange={(event) => {
          edit({ ...state, memo: event.target.value });
        }}
      />
    </Field>
  );

  const vendorField = (
    <Field
      required
      className="min-w-64 flex-1"
      error={vendorMissing ? 'Choose a vendor.' : fieldErrors['contactId']}
    >
      <FieldLabel>Vendor</FieldLabel>
      <Combobox
        options={vendorOptions}
        value={state.contactId}
        disabled={busy}
        placeholder="Search vendors…"
        emptyMessage="No vendors yet."
        onValueChange={(value) => {
          edit({ ...state, contactId: value });
        }}
        onCreate={{
          label: (q) => (q.trim() === '' ? 'New vendor' : `Create "${q.trim()}"`),
          onSelect: (q) => {
            setNewVendorName(q.trim());
          },
        }}
      />
    </Field>
  );

  const issueDateField = (
    <Field
      required
      className="w-44"
      error={issueDateMissing ? 'Enter an issue date.' : fieldErrors['issueDate']}
    >
      <FieldLabel>Issue date</FieldLabel>
      <TextInput
        type="date"
        value={state.issueDate}
        disabled={busy}
        onChange={(event) => {
          edit({ ...state, issueDate: event.target.value });
        }}
      />
    </Field>
  );

  const expectedDateField = (
    <Field
      className="w-44"
      error={fieldErrors['expectedDate']}
      hint="When the vendor is expected to deliver."
    >
      <FieldLabel>Expected date</FieldLabel>
      <TextInput
        type="date"
        value={state.expectedDate}
        disabled={busy}
        onChange={(event) => {
          edit({ ...state, expectedDate: event.target.value });
        }}
      />
    </Field>
  );

  const referenceField = (
    <Field className="w-56" error={fieldErrors['reference']}>
      <FieldLabel>Reference</FieldLabel>
      <TextInput
        value={state.reference}
        disabled={busy}
        onChange={(event) => {
          edit({ ...state, reference: event.target.value });
        }}
      />
    </Field>
  );

  return (
    <section className="flex flex-col gap-4" aria-label="Purchase order draft">
      <OrderHeader document={saved} vendorName={vendorName} actions={actions} />

      <p className="text-sm text-text-muted">
        {saved === null ? 'Not saved yet' : dirty ? 'Unsaved changes' : 'All changes saved'}
      </p>

      {presented !== null && <ErrorBanner error={failure} />}

      {isCompact ? (
        <>
          <div className="flex flex-col gap-4 rounded-lg border border-border bg-surface p-4">
            {vendorField}
            <div className="flex gap-3">
              {issueDateField}
              {expectedDateField}
            </div>
            {referenceField}
          </div>

          <ul aria-label="Purchase order lines" className="flex flex-col gap-3">
            {state.lines.map((line, index) => (
              <LineCard
                key={line.key}
                line={line}
                index={index}
                accountOptions={accountOptions}
                catalogItems={catalogItems.data ?? []}
                fieldErrors={fieldErrors}
                disabled={busy}
                onChange={editLine}
                onCreateItem={(typed) => {
                  setCreatingItemFor({ key: line.key, typed });
                }}
                onRemove={() => {
                  edit({ ...state, lines: state.lines.filter((it) => it.key !== line.key) });
                }}
              />
            ))}
          </ul>

          <div className="flex items-center gap-3">
            <Button
              disabled={busy}
              onClick={() => {
                edit({ ...state, lines: [...state.lines, blankLine()] });
              }}
            >
              Add line
            </Button>
            {incompleteHint}
          </div>

          {memoField}

          <OrderTotalsCard order={saved} dirty={dirty} />
        </>
      ) : (
        <>
          <div className="flex flex-wrap gap-4 rounded-lg border border-border bg-surface p-4">
            {vendorField}
            {issueDateField}
            {expectedDateField}
            {referenceField}
          </div>

          <ResponsiveTable>
            <table className="w-full border-collapse">
              <caption className="sr-only">Purchase order lines</caption>
              <thead>
                <tr className="text-left text-sm text-text-muted">
                  <th scope="col" className="p-1 font-medium">
                    Description
                  </th>
                  <th scope="col" className="p-1 text-right font-medium">
                    Qty
                  </th>
                  <th scope="col" className="p-1 text-right font-medium">
                    Unit price
                  </th>
                  <th scope="col" className="p-1 font-medium">
                    Account
                  </th>
                  <th scope="col" className="p-1 font-medium">
                    <span className="sr-only">Remove</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {state.lines.map((line, index) => (
                  <LineRow
                    key={line.key}
                    line={line}
                    index={index}
                    accountOptions={accountOptions}
                    catalogItems={catalogItems.data ?? []}
                    fieldErrors={fieldErrors}
                    disabled={busy}
                    onChange={editLine}
                    onCreateItem={(typed) => {
                      setCreatingItemFor({ key: line.key, typed });
                    }}
                    onRemove={() => {
                      edit({ ...state, lines: state.lines.filter((it) => it.key !== line.key) });
                    }}
                  />
                ))}
              </tbody>
            </table>
          </ResponsiveTable>

          <div className="flex items-center gap-3">
            <Button
              disabled={busy}
              onClick={() => {
                edit({ ...state, lines: [...state.lines, blankLine()] });
              }}
            >
              Add another line
            </Button>
            {incompleteHint}
          </div>

          {memoField}

          <div className="flex justify-end">
            <OrderTotalsCard order={saved} dirty={dirty} />
          </div>
        </>
      )}

      <ConfirmDialog
        open={confirming === 'approve'}
        onOpenChange={(next) => {
          if (!next) setConfirming(null);
        }}
        title="Approve this purchase order?"
        consequence={`This numbers the purchase order for ${vendorName ?? 'the vendor'}${
          saved !== null && !dirty ? ` (${formatMoney(saved.totals.gross)})` : ''
        } and locks it from editing. You can then send it to the vendor or convert it to a bill.`}
        confirmLabel="Approve"
        onConfirm={approveConfirmed}
      />

      <ConfirmDialog
        open={confirming === 'discard'}
        onOpenChange={(next) => {
          if (!next) setConfirming(null);
        }}
        title="Discard this draft?"
        tone="danger"
        consequence={`This deletes the draft purchase order${
          vendorName === undefined ? '' : ` for ${vendorName}`
        }. It can’t be undone.`}
        confirmLabel="Discard draft"
        onConfirm={discardConfirmed}
      />

      {/* Inline vendor creation: seeded with the typed name and pre-marked a vendor, and on
          success the vendors list is refetched (this screen's own query key) and the new vendor
          selected. */}
      <ContactFormDialog
        contact={null}
        open={newVendorName !== null}
        onOpenChange={(open) => {
          if (!open) setNewVendorName(null);
        }}
        initialDisplayName={newVendorName ?? ''}
        initialIsVendor
        onCreated={(created) => {
          void queryClient.invalidateQueries({ queryKey: VENDORS_QUERY_KEY });
          edit({ ...state, contactId: created.id });
        }}
      />

      {/* Inline item creation from a line's description picker: preset to the purchase side and
          seeded with the typed text. On success the new item is applied to the line that asked
          for it (D-CAT-2), and the create mutation's own invalidation refetches the picker's
          choices. */}
      <CatalogItemDialog
        open={creatingItemFor !== null}
        onOpenChange={(open) => {
          if (!open) setCreatingItemFor(null);
        }}
        presetDirection="purchase"
        initialName={creatingItemFor?.typed ?? ''}
        onSaved={(item) => {
          const key = creatingItemFor?.key;
          if (key === undefined) return;
          edit({
            ...state,
            lines: state.lines.map((existing) =>
              existing.key === key ? applyCatalogItem(existing, item) : existing,
            ),
          });
        }}
      />
    </section>
  );
}

/**
 * Subtotal / tax / total, read off `order.totals` rather than computed here — the same
 * server-is-the-only-arithmetic rule the estimate and sales totals follow. A purchase order
 * settles nothing, so there is no outstanding-balance line to subtract.
 */
function OrderTotalsCard({
  order,
  dirty,
}: {
  readonly order: PurchaseOrder | null;
  readonly dirty: boolean;
}): ReactElement {
  const totals = order?.totals ?? { net: '0', tax: '0', gross: '0' };
  const stale = cx('font-mono tabular-nums', dirty && 'text-text-subtle');

  return (
    <div className="flex w-full flex-col gap-2 rounded-lg border border-border bg-surface p-4 sm:w-72">
      <div className="flex justify-between text-sm text-text-muted">
        <span>Subtotal</span>
        <span className={stale}>{formatMoney(totals.net)}</span>
      </div>
      <div className="flex justify-between text-sm text-text-muted">
        <span>Tax</span>
        <span className={stale}>{formatMoney(totals.tax)}</span>
      </div>
      <div className="flex justify-between border-t border-border pt-2 text-base font-semibold text-text">
        <span>Total</span>
        <span className={cx('font-mono tabular-nums', dirty && 'text-text-subtle')}>
          {formatMoney(totals.gross)}
        </span>
      </div>
      {dirty && <p className="text-sm text-text-subtle">Recalculated when this draft is saved.</p>}
    </div>
  );
}
