import type { ReactElement } from 'react';

import type { Ten99Run } from '@openbooks/shared-types';

import {
  Button,
  EmptyState,
  ErrorBanner,
  Pill,
  ROW_LINK_ROW_CLASSES,
  ResponsiveTable,
  RowLink,
} from '../components';
import { enumLabel } from '../lib/vocab';
import { useTen99Runs } from './queries';
import { EFILE_PROVIDER_LABEL, RUN_STATUS_LABEL, RUN_STATUS_TONE } from './vocab';
import { TABLE_CLASSES, TD_CLASSES, TH_CLASSES } from '../screens/settings/section';

/**
 * The Runs tab of the 1099 Center: every filing run this org has generated, newest first
 * (OB-228 Wave-1 Stream D). A row opens the run detail route, the same list→detail split
 * `screens/sales.tsx`'s header comment argues for — a run is a link someone can send and a
 * URL that survives a refresh, not a piece of local state.
 */
export function Ten99RunsList({
  onGoToWorksheet,
}: {
  readonly onGoToWorksheet?: (() => void) | undefined;
}): ReactElement {
  const runs = useTen99Runs();

  if (runs.error != null) {
    return <ErrorBanner error={runs.error} onRetry={() => void runs.refetch()} />;
  }

  if (runs.isPending) {
    return <p className="text-text-subtle">Loading runs…</p>;
  }

  if (runs.data.runs.length === 0) {
    return (
      <EmptyState
        title="No 1099s generated yet"
        body="Generate 1099s from the worksheet and they will be listed here."
        action={
          onGoToWorksheet === undefined ? undefined : (
            <Button onClick={onGoToWorksheet}>Go to the worksheet</Button>
          )
        }
      />
    );
  }

  return (
    <ResponsiveTable aria-label="1099 filing runs">
      <table className={TABLE_CLASSES}>
        <caption className="sr-only">1099 filing runs, newest first</caption>
        <thead>
          <tr>
            <th scope="col" className={TH_CLASSES}>
              Tax year
            </th>
            <th scope="col" className={TH_CLASSES}>
              Status
            </th>
            <th scope="col" className={TH_CLASSES}>
              Forms
            </th>
            <th scope="col" className={TH_CLASSES}>
              Filing
            </th>
          </tr>
        </thead>
        <tbody>
          {runs.data.runs.map((run) => (
            <RunRow key={run.id} run={run} />
          ))}
        </tbody>
      </table>
    </ResponsiveTable>
  );
}

function RunRow({ run }: { readonly run: Ten99Run }): ReactElement {
  return (
    <tr className={ROW_LINK_ROW_CLASSES}>
      <td className={TD_CLASSES}>
        <RowLink to={`/ten99/runs/${run.id}`}>{run.taxYear}</RowLink>
      </td>
      <td className={TD_CLASSES}>
        <Pill tone={RUN_STATUS_TONE[run.status]}>{RUN_STATUS_LABEL[run.status]}</Pill>
      </td>
      <td className={TD_CLASSES}>
        {run.forms.length} {run.forms.length === 1 ? 'form' : 'forms'}
      </td>
      <td className={`${TD_CLASSES} text-text-muted`}>
        {run.efileProvider === null
          ? 'Not filed'
          : `Filed ${enumLabel(EFILE_PROVIDER_LABEL, run.efileProvider)}${
              run.efileRef === null ? '' : ` — ${run.efileRef}`
            }`}
      </td>
    </tr>
  );
}
