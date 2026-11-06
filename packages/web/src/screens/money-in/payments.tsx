import type { ReactElement } from 'react';
import { useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';

import {
  Button,
  Combobox,
  EmptyState,
  ErrorBanner,
  Field,
  FieldLabel,
  FilterPanel,
  Pill,
  ROW_LINK_ROW_CLASSES,
  ResponsiveTable,
  RowLink,
  Select,
} from '../../components';
import { formatDate } from '../../lib/dates';
import { useUrlFilters } from '../../lib/use-url-filters';
import { useIsCompact } from '../../lib/use-viewport';
import { Amount } from './amounts';
import { CheckboxField, DateField } from './controls';
import { PaymentDetail } from './payment-detail';
import type { PaymentDirection, PaymentFilters, PaymentStatus, PaymentSummary } from './queries';
import { useContactNames, useContactOptions, usePaymentList } from './queries';

/**
 * The payments list, in both directions (OB-070, OB-270; ROADMAP D-21, D-37).
 *
 * One list with a direction filter rather than a receipts screen and a disbursements screen,
 * because everything about the two is identical (allocation, void, credit on the contact) and
 * two screens would duplicate all of it to express one bit.
 *
 * Direction defaults to Received: this screen lives under "Payments received" in the nav and
 * most visits are about money in. "Received and made" is one choice away and the URL carries
 * it, so a shared link keeps its meaning.
 *
 * The column that earns its place is **Unapplied**: `settlement.outstanding`, which on a
 * payment reads as credit still available (D-37). Putting it in the list makes "who is holding
 * money we have not applied" a question the screen answers by being looked at.
 */

const DIRECTION_OPTIONS = [
  { value: 'received', label: 'Received' },
  { value: 'made', label: 'Made' },
  { value: 'any', label: 'Received and made' },
];

const STATUS_OPTIONS = [
  { value: 'any', label: 'Recorded and voided' },
  { value: 'recorded', label: 'Recorded' },
  { value: 'void', label: 'Voided' },
];

const ANY = 'any';

const FILTER_DEFAULTS = {
  direction: 'received',
  status: ANY,
  contact: '',
  from: '',
  to: '',
  unapplied: 'false',
};

/** Narrowed rather than cast: a relabelled option must not reach the querystring as a value
 * the server rejects with nothing on screen to explain it. */
function toDirection(value: string): PaymentDirection | null {
  if (value === 'received') return 'received';
  return value === 'made' ? 'made' : null;
}

function toStatus(value: string): PaymentStatus | null {
  if (value === 'recorded') return 'recorded';
  return value === 'void' ? 'void' : null;
}

export function PaymentsView({ onRecord }: { readonly onRecord: () => void }): ReactElement {
  const isCompact = useIsCompact();
  const [filters, setFilters, clearFilters] = useUrlFilters(FILTER_DEFAULTS);
  const [params, setParams] = useSearchParams();

  const contacts = useContactOptions();
  const contactNames = useContactNames();

  const wireFilters: PaymentFilters = useMemo(
    () => ({
      direction: toDirection(filters.direction),
      status: toStatus(filters.status),
      contactId: filters.contact === '' ? null : filters.contact,
      unallocatedOnly: filters.unapplied === 'true',
      from: filters.from,
      to: filters.to,
    }),
    [filters],
  );
  const list = usePaymentList(wireFilters);
  const rows = useMemo(() => list.data?.pages.flatMap((page) => page.items) ?? [], [list.data]);

  const activeCount = (Object.keys(FILTER_DEFAULTS) as (keyof typeof FILTER_DEFAULTS)[]).filter(
    (key) => filters[key] !== FILTER_DEFAULTS[key],
  ).length;

  const selected = params.get('payment');

  /** A link to this same list with the payment open, keeping the filters in the URL. */
  function paymentLink(paymentId: string): string {
    const next = new URLSearchParams(params);
    next.set('payment', paymentId);
    return `?${next.toString()}`;
  }

  function nameOf(contactId: string): string {
    return contactNames.get(contactId) ?? 'Unknown contact';
  }

  return (
    <div className="flex flex-col gap-4">
      <FilterPanel activeCount={activeCount}>
        <Field className="w-52">
          <FieldLabel>Direction</FieldLabel>
          <Select
            value={filters.direction}
            options={DIRECTION_OPTIONS}
            onValueChange={(value) => {
              setFilters({ direction: value });
            }}
          />
        </Field>

        <Field className="w-48">
          <FieldLabel>Status</FieldLabel>
          <Select
            value={filters.status}
            options={STATUS_OPTIONS}
            onValueChange={(value) => {
              setFilters({ status: value });
            }}
          />
        </Field>

        <Field className="w-56">
          <FieldLabel>Contact</FieldLabel>
          <Combobox
            value={filters.contact === '' ? null : filters.contact}
            options={[
              { value: ANY, label: 'Every contact' },
              ...contacts.map((contact) => ({ value: contact.id, label: contact.displayName })),
            ]}
            placeholder="Every contact"
            onValueChange={(value) => {
              setFilters({ contact: value === ANY || value === null ? '' : value });
            }}
          />
        </Field>

        <DateField
          label="From"
          className="w-40"
          value={filters.from}
          onChange={(from) => {
            setFilters({ from });
          }}
        />
        <DateField
          label="To"
          className="w-40"
          value={filters.to}
          onChange={(to) => {
            setFilters({ to });
          }}
        />

        <CheckboxField
          label="Only payments with unapplied money"
          checked={filters.unapplied === 'true'}
          onCheckedChange={(checked) => {
            setFilters({ unapplied: checked ? 'true' : 'false' });
          }}
        />
      </FilterPanel>

      {selected !== null && (
        <PaymentDetail
          /* Keyed on the payment, so opening a second one starts from that payment's own
             state rather than from the previous dialog's half-filled allocation form. */
          key={selected}
          paymentId={selected}
          onClose={() => {
            setParams(
              (previous) => {
                const next = new URLSearchParams(previous);
                next.delete('payment');
                return next;
              },
              { replace: true },
            );
          }}
        />
      )}

      {list.isPending && <p className="text-text-muted">Loading…</p>}

      {list.isError && (
        <ErrorBanner
          error={list.error}
          onRetry={() => {
            void list.refetch();
          }}
        />
      )}

      {list.isSuccess && rows.length === 0 && (
        <EmptyState
          title="No payments yet"
          body="Payments you record show up here, with what each one was applied to."
          action={
            <Button variant="primary" onClick={onRecord}>
              Record payment
            </Button>
          }
          {...(activeCount > 0 ? { filtered: { onClear: clearFilters } } : {})}
        />
      )}

      {rows.length > 0 &&
        (isCompact ? (
          <PaymentCards payments={rows} nameOf={nameOf} linkTo={paymentLink} />
        ) : (
          <ResponsiveTable>
            <table className="w-full border-collapse text-base">
              <caption className="sr-only">Payments, newest recorded first</caption>
              <thead>
                <tr className="border-b border-border text-left text-sm text-text-muted">
                  <th scope="col" className="py-2 pr-3 font-medium">
                    Date
                  </th>
                  <th scope="col" className="py-2 pr-3 font-medium">
                    Contact
                  </th>
                  <th scope="col" className="py-2 pr-3 font-medium">
                    Reference
                  </th>
                  <th scope="col" className="py-2 pr-3 text-right font-medium">
                    Amount
                  </th>
                  <th scope="col" className="py-2 pr-3 text-right font-medium">
                    Applied
                  </th>
                  <th scope="col" className="py-2 text-right font-medium">
                    Unapplied
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((payment) => (
                  <PaymentRow
                    key={payment.id}
                    payment={payment}
                    contactName={nameOf(payment.contactId)}
                    to={paymentLink(payment.id)}
                  />
                ))}
              </tbody>
            </table>
          </ResponsiveTable>
        ))}

      {/* The button exists only when the server handed back a cursor. Presence is the only
          signal that more exists — a full page does not imply another (D-21). */}
      {list.hasNextPage && (
        <div>
          <Button
            loading={list.isFetchingNextPage}
            onClick={() => {
              void list.fetchNextPage();
            }}
          >
            Load more
          </Button>
        </div>
      )}
    </div>
  );
}

function rowLabel(payment: PaymentSummary, contactName: string): string {
  return `Payment ${payment.direction === 'received' ? 'from' : 'to'} ${contactName}, ${formatDate(payment.date)}`;
}

function PaymentRow({
  payment,
  contactName,
  to,
}: {
  readonly payment: PaymentSummary;
  readonly contactName: string;
  readonly to: string;
}): ReactElement {
  return (
    <tr className={`${ROW_LINK_ROW_CLASSES} border-b border-border align-top`}>
      <td className="py-2 pr-3 text-sm tabular-nums">
        <RowLink to={to} aria-label={rowLabel(payment, contactName)}>
          {formatDate(payment.date)}
        </RowLink>
      </td>
      <td className="py-2 pr-3">
        <span className="text-text">{contactName}</span>
        <span className="mt-0.5 flex items-center gap-2 text-sm text-text-subtle">
          {payment.direction === 'received' ? 'Received' : 'Made'}
          {payment.status === 'void' && <Pill tone="muted">Voided</Pill>}
        </span>
      </td>
      <td className="py-2 pr-3 text-sm text-text-muted">{payment.reference ?? '—'}</td>
      <td className="py-2 pr-3 text-right">
        <Amount value={payment.amount} />
      </td>
      <td className="py-2 pr-3 text-right">
        <Amount value={payment.settlement.allocated} />
      </td>
      <td className="py-2 text-right">
        <Amount value={payment.settlement.outstanding} />
      </td>
    </tr>
  );
}

/** The card presentation of the same rows `PaymentRow` draws (D-123's polish tier). */
function PaymentCards({
  payments,
  nameOf,
  linkTo,
}: {
  readonly payments: readonly PaymentSummary[];
  readonly nameOf: (contactId: string) => string;
  readonly linkTo: (paymentId: string) => string;
}): ReactElement {
  return (
    <ul className="flex flex-col gap-3" aria-label="Payments, newest recorded first">
      {payments.map((payment) => {
        const contactName = nameOf(payment.contactId);
        return (
          <li
            key={payment.id}
            className={`${ROW_LINK_ROW_CLASSES} flex flex-col gap-3 rounded-lg border border-border bg-surface p-3`}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <RowLink to={linkTo(payment.id)} aria-label={rowLabel(payment, contactName)}>
                  {contactName}
                </RowLink>
                <p className="flex items-center gap-2 text-sm text-text-subtle">
                  {payment.direction === 'received' ? 'Received' : 'Made'}
                  {payment.status === 'void' && <Pill tone="muted">Voided</Pill>}
                </p>
              </div>
              <span className="text-sm tabular-nums text-text-muted">
                {formatDate(payment.date)}
              </span>
            </div>

            <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-sm">
              <div>
                <dt className="text-text-subtle">Reference</dt>
                <dd className="text-text-muted">{payment.reference ?? '—'}</dd>
              </div>
              <div>
                <dt className="text-text-subtle">Amount</dt>
                <dd>
                  <Amount value={payment.amount} />
                </dd>
              </div>
              <div>
                <dt className="text-text-subtle">Applied</dt>
                <dd>
                  <Amount value={payment.settlement.allocated} />
                </dd>
              </div>
              <div>
                <dt className="text-text-subtle">Unapplied</dt>
                <dd>
                  <Amount value={payment.settlement.outstanding} />
                </dd>
              </div>
            </dl>
          </li>
        );
      })}
    </ul>
  );
}
