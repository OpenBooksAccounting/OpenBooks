import type { ChangeEvent, ReactElement } from 'react';
import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';

import { newIdempotencyKey } from '../api';
import {
  Button,
  ConfirmDialog,
  ErrorBanner,
  Field,
  FieldLabel,
  FilterPanel,
  PageHeader,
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
  useCreateBillCapture,
  useDismissBillCapture,
  useInboundBillEmailAddress,
  useReferenceData,
} from './bill-captures/queries';
import type { Bill, CaptureStatus, DocumentCapture } from './bill-captures/queries';
import { ReviewDialog } from './bill-captures/review-dialog';
import {
  isCaptureContentType,
  readCaptureFileAsBase64,
  UnsupportedCaptureTypeError,
} from './bill-captures/upload';
import { Notice } from './settings/section';

/**
 * Bill capture review (OB-189) — the front end for the extraction backend built ahead of
 * it: upload a bill or forward one to the org's inbound address, let extraction read it,
 * then turn what it found into a draft bill in `purchases` (`POST .../draft`, "the same
 * shape as `CreateBillRequest`" per the schema's own description).
 *
 * ## What this screen is not
 *
 * It does not post anything to the ledger. `createDraftFromBillCapture` returns a `draft`
 * bill (D-38's status, unposted) exactly as `purchases`' own "New bill" does — this is a
 * faster way to start that same draft from a document instead of a blank form, and
 * everything after the draft exists (edit further, approve, void) is `purchases`' screen,
 * not this one's. `CaptureList`'s "View in Purchases" link and the notice after a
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
 * Its line table scrolls inside `ResponsiveTable`; a routed `/bill-captures/:id` page would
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

// `extracted` by default — the review queue, which is the reason this screen exists
// (the ticket's own framing: "the ones needing review").
const FILTER_DEFAULTS = { status: 'extracted' };

export function BillCapturesScreen(): ReactElement {
  const toast = useToast();
  const [params, setParams] = useUrlFilters(FILTER_DEFAULTS);
  const status = params.status === 'all' ? null : asCaptureStatus(params.status);
  const [reviewing, setReviewing] = useState<DocumentCapture | null>(null);
  const [dismissing, setDismissing] = useState<DocumentCapture | null>(null);
  const [justCreated, setJustCreated] = useState<Bill | null>(null);
  const [uploadError, setUploadError] = useState<unknown>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const captures = useBillCaptures(status);
  const reference = useReferenceData();
  const inboundAddress = useInboundBillEmailAddress();
  const uploadCapture = useCreateBillCapture();
  const dismissCapture = useDismissBillCapture();

  async function handleFile(event: ChangeEvent<HTMLInputElement>): Promise<void> {
    const file = event.target.files?.[0];
    // Cleared immediately so choosing the same file twice in a row still fires `onChange`.
    event.target.value = '';
    if (file === undefined) return;

    setUploadError(null);
    setJustCreated(null);

    const contentType = file.type;
    if (!isCaptureContentType(contentType)) {
      setUploadError(new UnsupportedCaptureTypeError(contentType));
      return;
    }

    try {
      const content = await readCaptureFileAsBase64(file);
      await uploadCapture.mutateAsync({
        filename: file.name,
        contentType,
        content,
        idempotencyKey: newIdempotencyKey(),
      });
      // The new item is `extracting`, which the default filter hides — show everything so
      // it is visible, and say what happens next (P-8).
      setParams({ status: 'all' });
      toast.success('Receipt uploaded — reading it now');
    } catch (error) {
      setUploadError(error);
    }
  }

  async function confirmDismiss(): Promise<void> {
    if (dismissing === null) return;
    await dismissCapture.mutateAsync({
      captureId: dismissing.id,
      idempotencyKey: newIdempotencyKey(),
    });
    toast.success('Capture dismissed');
  }

  function chooseFile(): void {
    fileInputRef.current?.click();
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Bill capture"
        subtitle="Upload or email bills and review what we read from them."
        actions={
          <>
            <span className="text-sm text-text-subtle">{UPLOAD_HINT}</span>
            <Button variant="primary" loading={uploadCapture.isPending} onClick={chooseFile}>
              Upload a bill
            </Button>
          </>
        }
      />
      <input
        ref={fileInputRef}
        type="file"
        aria-label="Bill file"
        accept="application/pdf,image/png,image/jpeg"
        className="hidden"
        onChange={(event) => {
          void handleFile(event);
        }}
      />

      {inboundAddress.data !== undefined && (
        <Notice tone="info">
          Bills can also be forwarded to{' '}
          <span className="font-mono text-text">{inboundAddress.data.address}</span> and they appear
          here once we have read them.
        </Notice>
      )}

      {uploadError !== null && (
        <ErrorBanner
          error={uploadError}
          onRetry={() => {
            setUploadError(null);
          }}
        />
      )}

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
          onUpload={chooseFile}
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
