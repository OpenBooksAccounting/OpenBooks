import type { ReactElement } from 'react';
import { useState } from 'react';
import { Link } from 'react-router-dom';

import { useCan } from '../../auth/use-can';
import {
  Button,
  EmptyState,
  ErrorBanner,
  Field,
  FieldLabel,
  Pager,
  Pill,
  ResponsiveTable,
  TextInput,
  formatMoney,
} from '../../components';
import { cx } from '../../lib/cx';
import { formatDate, formatTimestamp, todayLocal } from '../../lib/dates';
import { useCursorPages } from '../../lib/use-cursor-pages';
import { useDebouncedText } from '../../lib/use-debounced-text';
import { useUrlFilters } from '../../lib/use-url-filters';
import { useIsCompact } from '../../lib/use-viewport';
import { ContactFormDialog } from '../contacts/contact-form';
import { useCustomerStatements } from '../customer-statements/queries';
import type { CustomerStatement } from '../customer-statements/queries';
import { subtractMinorUnits } from '../pay-bills/amounts';
import { TD_CLASSES, TH_CLASSES } from '../settings/section';
import { CustomersPageHeader } from './page-header';
import { useCustomer } from './queries';
import { StatementPanel } from './statement-panel';
import { STATEMENT_LINK_CLASSES, STATEMENT_STATUS } from './statement-status';

/** Every statement made so far, newest first. */
const FILTER_DEFAULTS = { q: '', customer: '' };

export function StatementsTab(): ReactElement {
  const can = useCan();
  const isCompact = useIsCompact();
  const [params, setParams] = useUrlFilters(FILTER_DEFAULTS);
  const [pageSize, setPageSize] = useState(25);
  const [again, setAgain] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [search, setSearch] = useDebouncedText(params.q, (q) => {
    setParams({ q });
  });

  const q = params.q.trim();
  const filters = {
    ...(q === '' ? {} : { q }),
    ...(params.customer === '' ? {} : { contactId: params.customer }),
    limit: pageSize,
  };
  const pages = useCursorPages(JSON.stringify(filters));
  const list = useCustomerStatements({
    ...filters,
    ...(pages.cursor === undefined ? {} : { cursor: pages.cursor }),
  });
  const rows = list.data?.statements ?? [];
  const filtered = q !== '' || params.customer !== '';

  return (
    <div className="flex flex-col gap-6">
      <CustomersPageHeader
        tab="statements"
        {...(can('contacts.write')
          ? {
              actions: (
                <Button
                  variant="primary"
                  onClick={() => {
                    setCreating(true);
                  }}
                >
                  New customer
                </Button>
              ),
            }
          : {})}
      />

      <p className="max-w-prose text-base text-text-muted">
        Every statement you have made. To send more, tick customers on the Customers tab.
      </p>

      <div className="flex flex-wrap items-end gap-3">
        <Field className="w-64 flex-1">
          <FieldLabel>Search</FieldLabel>
          <TextInput
            type="search"
            placeholder="Search customer"
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
            }}
          />
        </Field>
        {params.customer !== '' && (
          <Button
            onClick={() => {
              setParams({ customer: '' });
            }}
          >
            Show all customers
          </Button>
        )}
      </div>

      {list.isError ? (
        <ErrorBanner
          error={list.error}
          onRetry={() => {
            void list.refetch();
          }}
        />
      ) : list.data === undefined ? (
        <p className="text-text-subtle">Loading statements…</p>
      ) : rows.length === 0 && pages.page === 0 ? (
        <EmptyState
          title="No statements yet"
          body="Tick customers on the Customers tab to send them what they owe."
          {...(filtered
            ? {
                filtered: {
                  onClear: () => {
                    setParams({ q: '', customer: '' });
                  },
                },
              }
            : {})}
        />
      ) : (
        <div className="flex flex-col gap-3">
          {isCompact ? (
            <ul className="flex flex-col gap-3" aria-label="Statements">
              {rows.map((statement) => (
                <StatementCard key={statement.id} statement={statement} onAgain={setAgain} />
              ))}
            </ul>
          ) : (
            <ResponsiveTable>
              <table className="w-full border-collapse text-left">
                <caption className="sr-only">Statements, newest first</caption>
                <thead>
                  <tr>
                    <th scope="col" className={TH_CLASSES}>
                      Customer
                    </th>
                    <th scope="col" className={TH_CLASSES}>
                      As of
                    </th>
                    <th scope="col" className={TH_CLASSES}>
                      Status
                    </th>
                    <th scope="col" className={cx(TH_CLASSES, 'text-right')}>
                      Balance
                    </th>
                    <th scope="col" className={TH_CLASSES}>
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((statement) => (
                    <tr key={statement.id} className="border-b border-border align-top">
                      <td className={TD_CLASSES}>
                        <CustomerLink statement={statement} />
                      </td>
                      <td className={cx(TD_CLASSES, 'whitespace-nowrap tabular-nums')}>
                        {formatDate(statement.asOf)}
                      </td>
                      <td className={TD_CLASSES}>
                        <Status statement={statement} />
                      </td>
                      <td className={cx(TD_CLASSES, 'text-right font-mono tabular-nums')}>
                        {formatMoney(statement.closingBalanceMinor)}
                      </td>
                      <td className={TD_CLASSES}>
                        <div className="flex flex-wrap items-center justify-end gap-3">
                          <Actions statement={statement} onAgain={setAgain} />
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </ResponsiveTable>
          )}
          <Pager
            page={pages.page}
            pageSize={pageSize}
            count={rows.length}
            total={list.data.total}
            hasNext={list.data.nextCursor !== null}
            busy={list.isPlaceholderData}
            onPrevious={pages.previous}
            onNext={() => {
              if (list.data.nextCursor !== null) pages.next(list.data.nextCursor);
            }}
            onPageSize={setPageSize}
          />
        </div>
      )}

      <ContactFormDialog
        contact={null}
        open={creating}
        initialIsCustomer
        onOpenChange={setCreating}
      />
      {again !== null && (
        <SendAgain
          key={again}
          contactId={again}
          onClose={() => {
            setAgain(null);
          }}
        />
      )}
    </div>
  );
}

/** The old row has the old address and balance, so the panel waits for today's. */
function SendAgain({
  contactId,
  onClose,
}: {
  readonly contactId: string;
  readonly onClose: () => void;
}): ReactElement | null {
  const customer = useCustomer(contactId, todayLocal());
  if (customer.isError) {
    return (
      <ErrorBanner
        error={customer.error}
        onRetry={() => {
          void customer.refetch();
        }}
      />
    );
  }
  if (customer.data === undefined) {
    return (
      <p className="text-sm text-text-subtle" role="status">
        Loading the customer…
      </p>
    );
  }
  const { id, name, email, owed, creditAvailable } = customer.data;
  return (
    <StatementPanel
      customers={[
        { contactId: id, name, email, balance: subtractMinorUnits(owed, creditAvailable) },
      ]}
      onClose={onClose}
      onDone={() => undefined}
    />
  );
}

function CustomerLink({ statement }: { readonly statement: CustomerStatement }): ReactElement {
  return (
    <Link
      to={`/customers/${statement.contactId}`}
      className="font-medium text-accent-text hover:underline"
    >
      {statement.contactName}
    </Link>
  );
}

function Status({ statement }: { readonly statement: CustomerStatement }): ReactElement {
  const status = STATEMENT_STATUS[statement.status];
  return (
    <>
      <Pill tone={status.tone}>{status.label}</Pill>
      {statement.recipientEmail !== null && (
        <span className="wrap-anywhere block text-sm break-words text-text-subtle">
          {statement.recipientEmail}
        </span>
      )}
      <span className="block text-sm text-text-subtle">
        {statement.generatedByName ?? 'A user no longer in this organization'},{' '}
        {formatTimestamp(statement.createdAt)}
      </span>
    </>
  );
}

function Actions({
  statement,
  onAgain,
}: {
  readonly statement: CustomerStatement;
  readonly onAgain: (contactId: string) => void;
}): ReactElement {
  return (
    <>
      <a
        href={statement.downloadUrl}
        target="_blank"
        rel="noreferrer"
        className={STATEMENT_LINK_CLASSES}
      >
        Download PDF
      </a>
      {statement.publicUrl !== null && (
        <a
          href={statement.publicUrl}
          target="_blank"
          rel="noreferrer"
          className={STATEMENT_LINK_CLASSES}
        >
          Customer link
        </a>
      )}
      <Button
        size="sm"
        className="min-h-[44px] md:min-h-0"
        aria-label={`Send another statement to ${statement.contactName}`}
        onClick={() => {
          onAgain(statement.contactId);
        }}
      >
        Send again
      </Button>
    </>
  );
}

function StatementCard({
  statement,
  onAgain,
}: {
  readonly statement: CustomerStatement;
  readonly onAgain: (contactId: string) => void;
}): ReactElement {
  return (
    <li className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <CustomerLink statement={statement} />
          <p className="text-sm tabular-nums text-text-subtle">
            As of {formatDate(statement.asOf)}
          </p>
        </div>
        <p className="font-mono text-base font-semibold tabular-nums text-text">
          {formatMoney(statement.closingBalanceMinor)}
        </p>
      </div>
      <div>
        <Status statement={statement} />
      </div>
      <div className="flex flex-wrap items-center gap-4 border-t border-border pt-3">
        <Actions statement={statement} onAgain={onAgain} />
      </div>
    </li>
  );
}
