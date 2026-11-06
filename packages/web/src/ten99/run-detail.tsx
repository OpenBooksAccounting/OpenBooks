import type { ReactElement } from 'react';
import { useState } from 'react';
import { Link } from 'react-router-dom';

import type { Ten99Form, Ten99Run } from '@openbooks/shared-types';

import { newIdempotencyKey } from '../api';
import {
  Button,
  ConfirmDialog,
  EmptyState,
  ErrorBanner,
  PageHeader,
  Pill,
  ResponsiveTable,
  formatMoney,
  useToast,
} from '../components';
import { API_BASE_URL } from '../env';
import { cx } from '../lib/cx';
import { formatTimestamp } from '../lib/dates';
import { enumLabel } from '../lib/vocab';
import { TABLE_CLASSES, TD_CLASSES, TH_CLASSES } from '../screens/settings/section';
import { useEfileTen99Run, useTen99Run } from './queries';
import {
  BOX_CODE_LABEL,
  EFILE_PROVIDER_LABEL,
  FORM_TYPE_LABEL,
  RUN_STATUS_LABEL,
  RUN_STATUS_TONE,
} from './vocab';

/**
 * One filing run: its status, its "mark as filed" action, and its immutable forms (OB-228
 * Wave-1 Stream D, D-228-5/6).
 *
 * Every form here is a fait accompli — generated is a snapshot, and this screen offers no
 * way to edit or delete one, mirroring the sales screen's own "nothing is deleted" stance
 * (D-16) applied to a compliance document instead of a journal. The only action this run
 * can still take is recording that it was filed, and v1 offers the `manual` provider only
 * (D-228-6): OpenBooks does not transmit to the IRS, so the button says what it really does.
 */

const LINK_CLASSES = cx(
  'rounded-sm text-accent-text underline-offset-2 hover:underline',
  'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus',
);

export interface Ten99RunDetailProps {
  readonly runId: string;
}

function RunsCrumb(): ReactElement {
  return <Link to="/ten99">1099 Center</Link>;
}

export function Ten99RunDetail({ runId }: Ten99RunDetailProps): ReactElement {
  const run = useTen99Run(runId);
  const efile = useEfileTen99Run();
  const toast = useToast();

  /** Recording a run as filed can't be repeated (the run leaves "ready to file"), so it confirms. */
  function markFiled(): Promise<unknown> {
    return new Promise<Ten99Run>((resolve, reject) => {
      efile.mutate(
        { runId, provider: 'manual', idempotencyKey: newIdempotencyKey() },
        {
          onSuccess: (updated) => {
            toast.success('Marked as filed');
            resolve(updated);
          },
          onError: reject,
        },
      );
    });
  }

  return (
    <div className="flex flex-col gap-4">
      {!run.isSuccess && (
        <div className="text-sm">
          <RunsCrumb />
        </div>
      )}

      {run.error != null && <ErrorBanner error={run.error} onRetry={() => void run.refetch()} />}
      {run.isPending && <p className="text-text-subtle">Loading the run…</p>}

      {run.isSuccess && <RunBody run={run.data} onMarkFiled={markFiled} />}
    </div>
  );
}

function RunBody({
  run,
  onMarkFiled,
}: {
  readonly run: Ten99Run;
  readonly onMarkFiled: () => Promise<unknown>;
}): ReactElement {
  const [confirming, setConfirming] = useState(false);
  const canMarkFiled = run.status === 'generated';

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        breadcrumb={
          <>
            <RunsCrumb /> › Runs
          </>
        }
        title={`1099 run ${String(run.taxYear)}`}
        subtitle={`Reporting threshold ${formatMoney(run.thresholdMinor)}. Generated ${formatTimestamp(run.createdAt)}.`}
        aside={<Pill tone={RUN_STATUS_TONE[run.status]}>{RUN_STATUS_LABEL[run.status]}</Pill>}
      />

      <div className="flex flex-wrap items-center gap-3 rounded-lg border border-border bg-surface p-3">
        <div className="flex max-w-prose flex-col gap-1">
          <p className="text-base font-medium text-text">Filing</p>
          <p className="text-base text-text-muted">
            {run.efileProvider === null
              ? 'Not filed yet.'
              : `Filed ${enumLabel(EFILE_PROVIDER_LABEL, run.efileProvider)}` +
                `${run.efileRef !== null ? ` — ${run.efileRef}` : ''}.`}
          </p>
          <p className="text-sm text-text-muted">
            OpenBooks does not send 1099s to the IRS. File them yourself, then mark the run as filed
            to keep a record.
          </p>
          {!canMarkFiled && (
            <p className="text-sm text-text-muted">
              {`A run that is ${RUN_STATUS_LABEL[run.status].toLowerCase()} can't be marked as filed again.`}
            </p>
          )}
        </div>
        <div className="flex-1" />
        <Button
          variant="primary"
          disabled={!canMarkFiled}
          onClick={() => {
            setConfirming(true);
          }}
        >
          Mark as filed
        </Button>
      </div>

      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title="Mark as filed?"
        consequence={`Record that you filed the ${String(run.taxYear)} 1099s yourself? You can't mark them filed again.`}
        confirmLabel="Mark as filed"
        onConfirm={onMarkFiled}
      />

      {run.forms.length === 0 ? (
        <EmptyState title="No forms in this run" />
      ) : (
        <ResponsiveTable aria-label="Filed 1099 forms">
          <table className={TABLE_CLASSES}>
            <caption className="sr-only">The forms this run generated</caption>
            <thead>
              <tr>
                <th scope="col" className={TH_CLASSES}>
                  Vendor
                </th>
                <th scope="col" className={TH_CLASSES}>
                  Form
                </th>
                <th scope="col" className={TH_CLASSES}>
                  Box
                </th>
                <th scope="col" className={cx(TH_CLASSES, 'text-right')}>
                  Amount
                </th>
                <th scope="col" className={TH_CLASSES}>
                  TIN
                </th>
                <th scope="col" className={TH_CLASSES}>
                  <span className="sr-only">Download</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {run.forms.map((form) => (
                <FormRow key={form.id} form={form} />
              ))}
            </tbody>
          </table>
        </ResponsiveTable>
      )}
    </div>
  );
}

function FormRow({ form }: { readonly form: Ten99Form }): ReactElement {
  return (
    <tr>
      <td className={TD_CLASSES}>{form.recipientLegalName}</td>
      <td className={cx(TD_CLASSES, 'text-text-muted')}>
        {enumLabel(FORM_TYPE_LABEL, form.formType)}
      </td>
      <td className={cx(TD_CLASSES, 'text-text-muted')}>
        {enumLabel(BOX_CODE_LABEL, form.boxCode)}
      </td>
      <td className={cx(TD_CLASSES, 'text-right font-mono tabular-nums')}>
        {formatMoney(form.amountMinor)}
      </td>
      <td className={cx(TD_CLASSES, 'whitespace-nowrap tabular-nums text-text-muted')}>
        {form.recipientTinLast4 === null ? '—' : `••${form.recipientTinLast4}`}
      </td>
      <td className={cx(TD_CLASSES, 'text-right')}>
        {/*
         * The on-demand render route (`GET /v1/ten99/forms/{id}/pdf`), not the wire form's
         * `downloadUrl`. That field is a signed URL to a *deterministic storage key* that is
         * only populated the first time the form is rendered (`ten99.service.ts` assumption 1),
         * and nothing renders eagerly — so a cold link 404s ("No such artifact"). This route
         * renders, stores, and streams in one call, so it works from a never-rendered state and
         * always reflects current branding. Built from `API_BASE_URL` so a cross-origin
         * deployment reaches the api, not the static host; same-origin resolves to a plain path.
         */}
        <a
          href={`${API_BASE_URL}/v1/ten99/forms/${form.id}/pdf`}
          target="_blank"
          rel="noreferrer"
          className={LINK_CLASSES}
        >
          Download Copy B
        </a>
      </td>
    </tr>
  );
}
