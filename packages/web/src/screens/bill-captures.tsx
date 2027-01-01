import type { ReactElement } from 'react';
import { useState } from 'react';
import { Link } from 'react-router-dom';

import { newIdempotencyKey } from '../api';
import {
  Button,
  ConfirmDialog,
  ErrorBanner,
  Field,
  FieldLabel,
  FilterPanel,
  Select,
  useToast,
} from '../components';
import type { SelectOption } from '../components';
import { documentRoute } from '../lib/routes';
import { useUrlFilters } from '../lib/use-url-filters';
import { UPLOAD_HINT } from './bill-captures/capture-errors';
import { CaptureList } from './bill-captures/capture-list';
import {
  useBillCaptures,
  useDismissBillCapture,
  useInboundBillEmailAddress,
  useReferenceData,
} from './bill-captures/queries';
import type { Bill, CaptureStatus, DocumentCapture } from './bill-captures/queries';
import { ReviewDialog } from './bill-captures/review-dialog';
import { useCaptureUpload } from './bill-captures/use-capture-upload';
import { BillsPageHeader } from './purchases/page-header';
import { Notice } from './settings/section';

/**
 * The Bills page's Bill capture tab (OB-189) — the front end for the extraction backend built ahead of
 * it: upload a bill or forward one to the org's inbound address, let extraction read it,
 * then turn what it found into a draft bill in `purchases` (`POST .../draft`, "the same
 * shape as `CreateBillRequest`" per the schema's own description).
 *
 * ## What this tab is not
 *
 * It does not post anything to the ledger. `createDraftFromBillCapture` returns a `draft`
 * bill (D-38's status, unposted) exactly as `purchases`' own "New bill" does — this is a
 * faster way to start that same draft from a document instead of a blank form, and
 * everything after the draft exists (edit further, approve, void) is the bill's own screen,
 * not this tab's. `CaptureList`'s "View in Purchases" link and the notice after a
 * successful review both point at the draft rather than duplicating any of it here.
 *
 * ## An upload gives a visible result (P-8)
 *
 * Extraction is asynchronous, so a new upload is `extracting` and would be invisible under
 * the default "Needs review" filter. Uploading therefore toasts, widens the filter to All,
 * and `useBillCaptures` polls while anything is still extracting.
 *
 * ## The review stays a dialog (DS-L2)
 *
 * Its line table scrolls inside `ResponsiveTable`; a routed page per capture would
 * be the cleaner home if review grows, but costs a route and a reload of the capture.
 *
 * ## Write controls are not hidden by permission (D-25)
 *
 * Matching `dunning.tsx` and `sales.tsx`: nothing here hides Upload, Review or Dismiss
 * because a role lacks the permission. `requirePermission` is enforced service-side, and a
 * caller who lacks it meets the refusal as a `permission_denied` `ErrorBanner`.
 */
const CAPTURE_STATUSES: readonly CaptureStatus[] = [
  'extracting',
  'extracted',
  'failed',
  'drafted',
  'dismissed',
];

function asCaptureStatus(value: string): CaptureStatus | null {
  return CAPTURE_STATUSES.find((status) => status === value) ?? null;
}

const STATUS_FILTER_OPTIONS: readonly SelectOption[] = [
  { value: 'extracted', label: 'Needs review' },
  { value: 'extracting', label: 'Reading' },
  { value: 'failed', label: 'Failed' },
  { value: 'drafted', label: 'Drafted' },
  { value: 'dismissed', label: 'Dismissed' },
  { value: 'all', label: 'All statuses' },
];

// `extracted` by default — the review queue, which is the reason this tab exists
// (the ticket's own framing: "the ones needing review").
const FILTER_DEFAULTS = { status: 'extracted' };

export function BillCaptureTab(): ReactElement {
  const toast = useToast();
  const [params, setParams] = useUrlFilters(FILTER_DEFAULTS);
  const status = params.status === 'all' ? null : asCaptureStatus(params.status);
  const [reviewing, setReviewing] = useState<DocumentCapture | null>(null);
  const [dismissing, setDismissing] = useState<DocumentCapture | null>(null);
  const [justCreated, setJustCreated] = useState<Bill | null>(null);

  const captures = useBillCaptures(status);
  const reference = useReferenceData();
  const inboundAddress = useInboundBillEmailAddress();
  const dismissCapture = useDismissBillCapture();

  const upload = useCaptureUpload({
    onUploaded: () => {
      setJustCreated(null);
      // The new item is `extracting`, which the default filter hides — show everything so
      // it is visible (P-8).
      setParams({ status: 'all' });
    },
  });

  async function confirmDismiss(): Promise<void> {
    if (dismissing === null) return;
    await dismissCapture.mutateAsync({
      captureId: dismissing.id,
      idempotencyKey: newIdempotencyKey(),
    });
    toast.success('Capture dismissed');
  }

  const address = inboundAddress.data?.address;

  return (
    <div className="flex flex-col gap-6">
      <BillsPageHeader
        tab="capture"
        actions={
          <>
            <span className="text-sm text-text-subtle">{UPLOAD_HINT}</span>
            <Button variant="primary" loading={upload.isPending} onClick={upload.choose}>
              Upload a bill
            </Button>
          </>
        }
      />
      {upload.input}

      <Notice tone="info">
        Upload a bill
        {address !== undefined && (
          <>
            , or forward it to <span className="font-mono text-text">{address}</span>
          </>
        )}
        . We read it, you check it, and it becomes a draft bill.
      </Notice>

      {upload.error !== null && <ErrorBanner error={upload.error} onRetry={upload.clearError} />}

      {justCreated !== null && (
        <Notice
          tone="success"
          title="Draft bill created"
          actions={
            <Link
              to={documentRoute('bill', justCreated.id)}
              className="text-sm font-medium underline-offset-2 hover:underline"
            >
              Open draft bill
            </Link>
          }
        >
          {justCreated.reference !== null &&
            justCreated.reference !== '' &&
            `Vendor’s number ${justCreated.reference}. `}
          Review and approve it when you’re ready.
        </Notice>
      )}

      {captures.error !== null && <ErrorBanner error={captures.error} onRetry={captures.refetch} />}
      {reference.error !== null && (
        <ErrorBanner error={reference.error} onRetry={reference.refetch} />
      )}

      <FilterPanel activeCount={status === null ? 0 : 1}>
        <Field className="w-56 max-w-full">
          <FieldLabel>Status</FieldLabel>
          <Select
            value={status ?? 'all'}
            options={STATUS_FILTER_OPTIONS}
            onValueChange={(value) => {
              setParams({ status: value });
            }}
          />
        </Field>
      </FilterPanel>

      {reference.data === null ? (
        <p className="text-text-subtle">Loading vendors, accounts and tax rates…</p>
      ) : (
        <CaptureList
          items={captures.items}
          isPending={captures.isPending}
          reference={reference.data}
          filtered={status === null ? undefined : { onClear: () => setParams({ status: 'all' }) }}
          onUpload={upload.choose}
          onReview={(capture) => {
            setJustCreated(null);
            setReviewing(capture);
          }}
          onDismiss={setDismissing}
        />
      )}

      {captures.truncated && (
        <p className="text-sm text-text-subtle">
          Showing the first page. Narrow the status filter to reach the rest.
        </p>
      )}

      {reference.data !== null && (
        <ReviewDialog
          capture={reviewing}
          reference={reference.data}
          onClose={() => setReviewing(null)}
          onCreated={(bill) => {
            setReviewing(null);
            setJustCreated(bill);
          }}
        />
      )}

      <ConfirmDialog
        open={dismissing !== null}
        onOpenChange={(open) => {
          if (!open) setDismissing(null);
        }}
        title="Dismiss this capture?"
        tone="danger"
        consequence={
          `${dismissing?.filename ?? 'This file'} drops out of the review queue and no draft ` +
          'bill is created from it. You can only get it back by uploading the file again.'
        }
        confirmLabel="Dismiss capture"
        onConfirm={confirmDismiss}
      />
    </div>
  );
}
