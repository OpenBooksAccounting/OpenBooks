import type { ReactElement } from 'react';

import {
  Button,
  EmptyState,
  Pill,
  ROW_LINK_ROW_CLASSES,
  ResponsiveTable,
  RowLink,
  formatMoney,
} from '../../components';
import type { PillTone } from '../../components';
import { cx } from '../../lib/cx';
import { formatTimestamp } from '../../lib/dates';
import { documentRoute } from '../../lib/routes';
import { TABLE_CLASSES, TD_CLASSES, TH_CLASSES } from '../settings/section';
import { captureFailureMessage } from './capture-errors';
import type { CaptureStatus, DocumentCapture, ReferenceData } from './queries';

/**
 * A page of captures — the review queue and the settled ones alike, depending on the
 * status filter the screen above holds.
 *
 * The whole row opens the thing the capture is for (DS-P2): an extracted capture opens its
 * review, a drafted one opens the draft bill. Extracting, failed and dismissed rows have
 * nowhere to go, so they are plain rows — a failed one explains itself and offers Dismiss.
 *
 * The table class strings come from `settings/section.tsx` rather than being redrawn here:
 * presentational atoms with no settings-specific behaviour, cheaper to import than a fourth
 * copy of the same table chrome.
 */
export interface CaptureListProps {
  readonly items: readonly DocumentCapture[];
  readonly isPending: boolean;
  readonly reference: ReferenceData;
  /** Set while a status filter is narrowing the list, so the empty state can offer to clear it. */
  readonly filtered?: { readonly onClear: () => void } | undefined;
  readonly onUpload: () => void;
  readonly onReview: (capture: DocumentCapture) => void;
  readonly onDismiss: (capture: DocumentCapture) => void;
}

const STATUS_LABELS: Readonly<Record<CaptureStatus, string>> = {
  extracting: 'Reading…',
  extracted: 'Needs review',
  failed: 'Failed',
  drafted: 'Drafted',
  dismissed: 'Dismissed',
};

const STATUS_TONES: Readonly<Record<CaptureStatus, PillTone>> = {
  extracting: 'neutral',
  extracted: 'positive',
  failed: 'negative',
  drafted: 'muted',
  dismissed: 'muted',
};

const SOURCE_LABELS: Readonly<Record<DocumentCapture['source'], string>> = {
  upload: 'Upload',
  email: 'Email',
};

const OPEN_BUTTON_CLASSES =
  'rounded-sm text-left text-accent-text hover:underline after:absolute after:inset-0 ' +
  "after:content-[''] focus-visible:outline-2 focus-visible:outline-offset-1 " +
  'focus-visible:outline-focus';

function vendorNameOf(capture: DocumentCapture, reference: ReferenceData): string {
  if (capture.matchedContactId !== null) {
    const matched = reference.vendorsById.get(capture.matchedContactId);
    if (matched !== undefined) return matched.displayName;
  }
  return capture.extractedVendorName ?? '—';
}

export function CaptureList({
  items,
  isPending,
  reference,
  filtered,
  onUpload,
  onReview,
  onDismiss,
}: CaptureListProps): ReactElement {
  if (isPending) return <p className="text-text-subtle">Loading bill captures…</p>;

  if (items.length === 0) {
    return (
      <EmptyState
        title="No bills to review"
        body="Upload a bill, or forward one to the address above, and it will show up here."
        action={
          <Button variant="primary" onClick={onUpload}>
            Upload a bill
          </Button>
        }
        {...(filtered === undefined ? {} : { filtered })}
      />
    );
  }

  return (
    <ResponsiveTable>
      <table className={TABLE_CLASSES}>
        <caption className="sr-only">Bill capture</caption>
        <thead>
          <tr>
            <th scope="col" className={TH_CLASSES}>
              File
            </th>
            <th scope="col" className={TH_CLASSES}>
              Source
            </th>
            <th scope="col" className={TH_CLASSES}>
              Status
            </th>
            <th scope="col" className={TH_CLASSES}>
              Vendor
            </th>
            <th scope="col" className={cx(TH_CLASSES, 'text-right')}>
              Total
            </th>
            <th scope="col" className={TH_CLASSES}>
              Received
            </th>
            <th scope="col" className={cx(TH_CLASSES, 'text-right')}>
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {items.map((capture) => {
            const opensReview = capture.status === 'extracted';
            const draftId = capture.status === 'drafted' ? capture.draftedBillId : null;
            const linked = opensReview || draftId !== null;

            return (
              <tr key={capture.id} className={cx(linked && ROW_LINK_ROW_CLASSES)}>
                <td className={TD_CLASSES}>
                  {opensReview ? (
                    <button
                      type="button"
                      className={OPEN_BUTTON_CLASSES}
                      onClick={() => {
                        onReview(capture);
                      }}
                    >
                      {capture.filename}
                    </button>
                  ) : draftId !== null ? (
                    <RowLink to={documentRoute('bill', draftId)}>{capture.filename}</RowLink>
                  ) : (
                    <span className="text-text">{capture.filename}</span>
                  )}
                </td>
                <td className={TD_CLASSES}>{SOURCE_LABELS[capture.source]}</td>
                <td className={TD_CLASSES}>
                  <Pill tone={STATUS_TONES[capture.status]}>{STATUS_LABELS[capture.status]}</Pill>
                  {capture.status === 'failed' && (
                    <span className="mt-1 block max-w-64 text-sm text-text-subtle">
                      {captureFailureMessage(capture.extractionError)}
                    </span>
                  )}
                </td>
                <td className={TD_CLASSES}>{vendorNameOf(capture, reference)}</td>
                <td className={cx(TD_CLASSES, 'text-right font-mono tabular-nums')}>
                  {capture.extractedTotalMinor === null
                    ? '—'
                    : formatMoney(capture.extractedTotalMinor)}
                </td>
                <td className={cx(TD_CLASSES, 'tabular-nums text-text-muted')}>
                  {formatTimestamp(capture.createdAt)}
                </td>
                <td className={cx(TD_CLASSES, 'text-right')}>
                  <div className="relative z-10 flex items-center justify-end gap-1">
                    {opensReview && (
                      <Button
                        size="sm"
                        variant="primary"
                        onClick={() => {
                          onReview(capture);
                        }}
                      >
                        Review
                      </Button>
                    )}
                    {(capture.status === 'extracted' || capture.status === 'failed') && (
                      <Button
                        size="sm"
                        onClick={() => {
                          onDismiss(capture);
                        }}
                      >
                        Dismiss
                      </Button>
                    )}
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </ResponsiveTable>
  );
}
