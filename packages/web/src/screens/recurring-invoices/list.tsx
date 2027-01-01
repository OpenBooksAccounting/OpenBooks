import type { ReactElement, ReactNode } from 'react';

import {
  ActionMenu,
  Button,
  Pill,
  ResponsiveTable,
  ROW_LINK_ROW_CLASSES,
  formatMoney,
} from '../../components';
import type { PillTone } from '../../components';
import { cx } from '../../lib/cx';
import { formatDate } from '../../lib/dates';
import { useIsCompact } from '../../lib/use-viewport';
import { TD_CLASSES, TH_CLASSES } from '../settings/section';
import type { RecurringInvoiceTemplate, TemplateReferenceData } from './queries';
import { cadenceLabel } from './vocabulary';

/**
 * One page of templates. `nextRunDate` and `isActive` are read, never derived: the engine
 * that advances them is the one place that decides what "next" means (D-75, D-76).
 * `total` is the server's too, priced the way the cycle will price it.
 */
export interface TemplateListProps {
  readonly templates: readonly RecurringInvoiceTemplate[];
  readonly reference: TemplateReferenceData;
  readonly mayWrite: boolean;
  /** Shown instead of the table when there are no templates. */
  readonly empty: ReactNode;
  /**
   * Templates the user stopped in this session. The API has one `isActive` flag for both
   * paused and stopped (OB-293), so this is the only place a stop is told apart from a
   * pause — and the only reason Resume is withheld from one.
   */
  readonly stoppedIds: ReadonlySet<string>;
  readonly togglePendingId: string | null;
  readonly onEdit: (template: RecurringInvoiceTemplate) => void;
  readonly onToggleActive: (template: RecurringInvoiceTemplate) => void;
  readonly onDeactivate: (template: RecurringInvoiceTemplate) => void;
}

interface Row {
  readonly template: RecurringInvoiceTemplate;
  readonly customer: string;
  readonly status: { readonly label: string; readonly tone: PillTone };
  /** Neither stopped nor run past its end date, so pausing and resuming still mean something. */
  readonly live: boolean;
}

function statusOf(template: RecurringInvoiceTemplate, stopped: boolean): Row['status'] {
  if (stopped) return { label: 'Stopped', tone: 'muted' };
  if (template.isActive) return { label: 'Active', tone: 'positive' };
  // The engine switches a template off once its next date falls past its end date.
  if (template.endDate !== null && template.nextRunDate > template.endDate) {
    return { label: 'Ended', tone: 'muted' };
  }
  return { label: 'Paused', tone: 'muted' };
}

const modeText = (template: RecurringInvoiceTemplate): string =>
  template.materializationMode === 'approved' ? 'Approved automatically' : 'Draft for review';

const nextText = (template: RecurringInvoiceTemplate): string =>
  template.isActive ? formatDate(template.nextRunDate) : '—';

export function TemplateList(props: TemplateListProps): ReactElement {
  const { templates, reference, empty, stoppedIds, mayWrite, onEdit } = props;
  const isCompact = useIsCompact();

  if (templates.length === 0) return <>{empty}</>;

  const rows: readonly Row[] = templates.map((template) => {
    const status = statusOf(template, stoppedIds.has(template.id));
    return {
      template,
      customer: reference.contactsById.get(template.contactId)?.displayName ?? 'Unknown customer',
      status,
      live: status.label === 'Active' || status.label === 'Paused',
    };
  });

  /* The customer is the row's one real control; its ::after stretches over the row so the
     whole row opens the editor (DS-P2). The buttons at the end sit above that overlay. */
  const opener = ({ template, customer }: Row): ReactNode =>
    mayWrite ? (
      <button
        type="button"
        onClick={() => {
          onEdit(template);
        }}
        className="rounded-sm text-left text-accent-text after:absolute after:inset-0 after:content-[''] hover:underline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
      >
        {customer}
      </button>
    ) : (
      customer
    );

  if (isCompact) {
    return (
      <ul className="flex flex-col gap-3" aria-label="Recurring invoices">
        {rows.map((row) => (
          <li
            key={row.template.id}
            className={cx(
              'flex flex-col gap-3 rounded-lg border border-border bg-surface p-4',
              ROW_LINK_ROW_CLASSES,
            )}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="truncate text-lg font-semibold text-text">{opener(row)}</p>
                <p className="truncate text-sm text-text-subtle">{row.template.name}</p>
              </div>
              <Pill tone={row.status.tone}>{row.status.label}</Pill>
            </div>
            <div className="flex items-end justify-between gap-3 border-t border-border pt-3">
              <div>
                <p className="text-sm font-medium text-text-muted">
                  {cadenceLabel(row.template.frequency, row.template.intervalCount)}
                </p>
                <p className="text-sm text-text">{modeText(row.template)}</p>
              </div>
              <div className="text-right">
                <p className="text-sm tabular-nums text-text-muted">
                  Next invoice {nextText(row.template)}
                </p>
                <p className="font-mono text-base font-semibold tabular-nums text-text">
                  {formatMoney(row.template.total)}
                </p>
              </div>
            </div>
            <Actions {...props} row={row} touch />
          </li>
        ))}
      </ul>
    );
  }

  return (
    <ResponsiveTable>
      <table className="w-full border-collapse text-left text-base">
        <caption className="sr-only">Recurring invoices</caption>
        <thead>
          <tr>
            <th scope="col" className={TH_CLASSES}>
              Customer
            </th>
            <th scope="col" className={TH_CLASSES}>
              Repeats
            </th>
            {/* Folds under "Repeats" when the window is narrow, so the buttons stay in view. */}
            <th scope="col" className={cx(TH_CLASSES, 'hidden lg:table-cell')}>
              Next invoice
            </th>
            <th scope="col" className={TH_CLASSES}>
              Status
            </th>
            <th scope="col" className={cx(TH_CLASSES, 'text-right')}>
              Amount
            </th>
            <th scope="col" className={TH_CLASSES}>
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.template.id} className={ROW_LINK_ROW_CLASSES}>
              <td className={TD_CLASSES}>
                <span className="font-medium">{opener(row)}</span>
                <span className="block text-sm text-text-subtle">{row.template.name}</span>
              </td>
              <td className={TD_CLASSES}>
                {cadenceLabel(row.template.frequency, row.template.intervalCount)}
                <span className="block text-sm text-text-subtle">{modeText(row.template)}</span>
                <span className="block text-sm text-text-subtle tabular-nums lg:hidden">
                  Next {nextText(row.template)}
                </span>
              </td>
              <td className={cx(TD_CLASSES, 'hidden whitespace-nowrap tabular-nums lg:table-cell')}>
                {nextText(row.template)}
              </td>
              <td className={TD_CLASSES}>
                <Pill tone={row.status.tone}>{row.status.label}</Pill>
              </td>
              <td className={cx(TD_CLASSES, 'text-right font-mono tabular-nums')}>
                {formatMoney(row.template.total)}
              </td>
              <td className={cx(TD_CLASSES, 'text-right')}>
                <Actions {...props} row={row} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </ResponsiveTable>
  );
}

function Actions({
  row,
  mayWrite,
  togglePendingId,
  onToggleActive,
  onDeactivate,
  touch = false,
}: TemplateListProps & { readonly row: Row; readonly touch?: boolean }): ReactElement | null {
  const { template, live } = row;
  if (!mayWrite || !live) return null;

  return (
    <div
      className={cx(
        'relative z-10 flex flex-wrap justify-end gap-1',
        touch && '[&>button]:min-h-[44px]',
      )}
    >
      <Button
        size="sm"
        loading={togglePendingId === template.id}
        aria-label={`${template.isActive ? 'Pause' : 'Resume'} ${template.name}`}
        onClick={() => {
          onToggleActive(template);
        }}
      >
        {template.isActive ? 'Pause' : 'Resume'}
      </Button>
      {/* Stopping for good is a menu item that opens a confirmation, not a red button in
          every row (DS-A3). */}
      <ActionMenu
        size="sm"
        aria-label={`More actions for ${template.name}`}
        items={[
          {
            label: 'Stop repeating…',
            tone: 'danger',
            onSelect: () => {
              onDeactivate(template);
            },
          },
        ]}
      />
    </div>
  );
}
