import type { ReactElement, ReactNode } from 'react';
import { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';

import { ApiError } from '../../api';
import { useCan } from '../../auth/use-can';
import {
  ActionMenu,
  Button,
  ConfirmDialog,
  Dialog,
  DialogContent,
  ErrorBanner,
  PageHeader,
  Pill,
  ResponsiveTable,
  formatMoney,
  useToast,
} from '../../components';
import type { ActionMenuItem } from '../../components';
import { cx } from '../../lib/cx';
import { daysBetween, formatDate, todayLocal } from '../../lib/dates';
import { documentRoute } from '../../lib/routes';
import { useIsCompact } from '../../lib/use-viewport';
import { DOCUMENT_STATUS } from '../../lib/vocab';
import { ContactFormDialog } from '../contacts/contact-form';
import { DeleteContactDialog } from '../contacts/delete-contact-dialog';
import { useIntentKey, useSetContactActive } from '../contacts/queries';
import type { Contact } from '../contacts/queries';
import { useCustomerStatements } from '../customer-statements/queries';
import { subtractMinorUnits } from '../pay-bills/amounts';
import { ReceivePanel } from '../receive/receive-panel';
import type { ReceiveStart } from '../receive/receive-panel';
import { numberLabel } from '../sales/document-header';
import { NewDocumentDialog } from '../sales/new-document-dialog';
import { useCustomerPayments } from '../sales/payments-queries';
import type { CustomerPayment } from '../sales/payments-queries';
import { useSalesReferenceData } from '../sales/queries';
import { useInvoiceRegister } from '../sales/register-queries';
import type { InvoiceRegisterRow } from '../sales/register-queries';
import { RemindDialog } from '../sales/remind-dialog';
import type { RemindTarget } from '../sales/remind-dialog';
import { TD_CLASSES, TH_CLASSES } from '../settings/section';
import { useContact, useCustomer } from './queries';
import type { CustomerAccount } from './queries';
import { StatementPanel } from './statement-panel';
import { STATEMENT_LINK_CLASSES, STATEMENT_STATUS } from './statement-status';

/** One customer: where they stand, and what has passed between you. */
export function CustomerPage({ contactId }: { readonly contactId: string }): ReactElement {
  const customer = useCustomer(contactId, todayLocal());
  const contact = useContact(contactId);
  const [deleteAsked, setDeleteAsked] = useState(false);

  // An id that is not one is refused as invalid, and means the same to the reader.
  const gone = [customer.error, contact.error].some(
    (error) => error instanceof ApiError && (error.status === 404 || error.status === 400),
  );
  if (gone) {
    if (deleteAsked) return <Navigate to="/customers" replace />;
    return (
      <div className="flex flex-col items-center gap-2 py-10 text-center">
        <h1 className="text-md font-semibold text-text">We couldn’t find that customer</h1>
        <Link to="/customers" className="text-accent-text hover:underline">
          Back to Customers
        </Link>
      </div>
    );
  }
  if (customer.data === undefined) {
    return customer.isError ? (
      <ErrorBanner
        error={customer.error}
        onRetry={() => {
          void customer.refetch();
        }}
      />
    ) : (
      <p className="text-text-subtle">Loading the customer…</p>
    );
  }
  return (
    <Loaded
      customer={customer.data}
      contact={contact.data ?? null}
      contactError={contact.error}
      onDeleteAsked={() => {
        setDeleteAsked(true);
      }}
    />
  );
}

function Loaded({
  customer,
  contact,
  contactError,
  onDeleteAsked,
}: {
  readonly customer: CustomerAccount;
  readonly contact: Contact | null;
  readonly contactError: Error | null;
  readonly onDeleteAsked: () => void;
}): ReactElement {
  const can = useCan();
  const toast = useToast();
  const setActive = useSetContactActive();
  const intentKey = useIntentKey();
  const [editing, setEditing] = useState(false);
  const [creating, setCreating] = useState(false);
  const [sending, setSending] = useState(false);
  const [receiving, setReceiving] = useState<ReceiveStart | null>(null);
  const [reminding, setReminding] = useState<RemindTarget | null>(null);
  const [deactivating, setDeactivating] = useState(false);
  const [deleting, setDeleting] = useState<Contact | null>(null);

  const owing = customer.owed !== '0';
  const mayEdit = can('contacts.write');
  const mayReceive = can('payments_received.write');
  // A deactivated contact cannot be used on anything new.
  const mayInvoice = can('invoices.write') && customer.isActive;
  const receiveFirst = owing && mayReceive;

  const menu: ActionMenuItem[] = [];
  if (receiveFirst && mayInvoice) {
    menu.push({
      label: 'New invoice',
      onSelect: () => {
        setCreating(true);
      },
    });
  }
  if (mayEdit && contact !== null) {
    menu.push(
      contact.isActive
        ? {
            label: 'Deactivate',
            tone: 'danger',
            onSelect: () => {
              setDeactivating(true);
            },
          }
        : {
            label: 'Reactivate',
            onSelect: () => {
              setActive.mutate(
                {
                  contactId: contact.id,
                  active: true,
                  idempotencyKey: intentKey(`reactivate:${contact.id}`),
                },
                { onSuccess: () => toast.success(`${contact.displayName} reactivated`) },
              );
            },
          },
      {
        label: 'Delete',
        tone: 'danger',
        onSelect: () => {
          setDeleting(contact);
          // If the customer then goes missing, it is because they were deleted here.
          onDeleteAsked();
        },
      },
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        breadcrumb={<Link to="/customers">Customers</Link>}
        title={
          <span className="inline-flex flex-wrap items-center gap-2">
            {customer.name}
            {!customer.isActive && <Pill tone="muted">Inactive</Pill>}
          </span>
        }
        subtitle={[customer.email ?? 'No email on file', customer.phone]
          .filter((part) => part !== null && part !== '')
          .join(' · ')}
        actions={
          <>
            {mayEdit && (
              <Button
                disabled={contact === null}
                onClick={() => {
                  setEditing(true);
                }}
              >
                Edit
              </Button>
            )}
            {can('reports.read') && (
              <Button
                onClick={() => {
                  setSending(true);
                }}
              >
                Send statement
              </Button>
            )}
            {receiveFirst ? (
              <Button
                variant="primary"
                onClick={() => {
                  setReceiving({ kind: 'customer', contactId: customer.id, name: customer.name });
                }}
              >
                Receive payment
              </Button>
            ) : (
              mayInvoice && (
                <Button
                  variant="primary"
                  onClick={() => {
                    setCreating(true);
                  }}
                >
                  New invoice
                </Button>
              )
            )}
            {menu.length > 0 && (
              <ActionMenu aria-label={`More actions for ${customer.name}`} items={menu} />
            )}
          </>
        }
      />

      {contactError !== null && <ErrorBanner error={contactError} />}
      {setActive.isError && <ErrorBanner error={setActive.error} />}

      <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Fact label="Owes you" money>
          {formatMoney(customer.owed)}
        </Fact>
        <Fact label="Overdue" money late={customer.overdue !== '0'}>
          {formatMoney(customer.overdue)}
        </Fact>
        <Fact label="Credit to use" money>
          {formatMoney(customer.creditAvailable)}
        </Fact>
        <Fact label="Last payment">{formatDate(customer.lastPaymentDate, 'None yet')}</Fact>
      </dl>

      {contact !== null && <AddressAndNotes contact={contact} />}

      <Invoices
        customer={customer}
        mayReceive={mayReceive}
        onReceive={(row) => {
          setReceiving({
            kind: 'invoices',
            invoices: [
              {
                invoiceId: row.id,
                contactId: row.contactId,
                customerName: row.customerName,
                documentNumber: row.documentNumber,
                dueDate: row.dueDate,
                outstanding: row.outstanding,
              },
            ],
          });
        }}
        onRemind={(row) => {
          setReminding({
            invoiceId: row.id,
            documentNumber: row.documentNumber,
            customerName: row.customerName,
            customerEmail: row.customerEmail,
          });
        }}
      />
      {can('payments_received.read') && <Payments contactId={customer.id} />}
      {can('reports.read') && <Statements contactId={customer.id} />}

      <ContactFormDialog contact={contact} open={editing} onOpenChange={setEditing} />
      {creating && (
        <NewInvoice
          contactId={customer.id}
          onClose={() => {
            setCreating(false);
          }}
        />
      )}
      {sending && (
        <StatementPanel
          customers={[
            {
              contactId: customer.id,
              name: customer.name,
              email: customer.email,
              balance: subtractMinorUnits(customer.owed, customer.creditAvailable),
            },
          ]}
          onClose={() => {
            setSending(false);
          }}
          onDone={() => undefined}
        />
      )}
      {receiving !== null && (
        <ReceivePanel
          start={receiving}
          onClose={() => {
            setReceiving(null);
          }}
          onReceived={() => undefined}
        />
      )}
      {reminding !== null && (
        <RemindDialog
          invoices={[reminding]}
          onClose={() => {
            setReminding(null);
          }}
          onSent={() => undefined}
        />
      )}
      <ConfirmDialog
        open={deactivating}
        onOpenChange={setDeactivating}
        title="Deactivate customer"
        tone="danger"
        confirmLabel="Deactivate"
        consequence={`${customer.name} keeps its history but drops out of the pickers, so it can't be used on anything new.`}
        onConfirm={async () => {
          await setActive.mutateAsync({
            contactId: customer.id,
            active: false,
            idempotencyKey: intentKey(`deactivate:${customer.id}`),
          });
          toast.success(`${customer.name} deactivated`);
        }}
      />
      <DeleteContactDialog
        contact={deleting}
        onOpenChange={(open) => {
          if (!open) setDeleting(null);
        }}
      />
    </div>
  );
}

function Fact({
  label,
  money = false,
  late = false,
  children,
}: {
  readonly label: string;
  readonly money?: boolean;
  readonly late?: boolean;
  readonly children: ReactNode;
}): ReactElement {
  return (
    <div className="rounded-lg border border-border bg-surface p-3">
      <dt className="text-sm font-medium text-text-muted">{label}</dt>
      <dd
        className={cx(
          'text-lg font-semibold tabular-nums',
          money && 'font-mono',
          late ? 'text-danger-text' : 'text-text',
        )}
      >
        {children}
      </dd>
    </div>
  );
}

function AddressAndNotes({ contact }: { readonly contact: Contact }): ReactElement | null {
  const cityLine = [
    [contact.city, contact.region].filter((part) => part !== null && part !== '').join(', '),
    contact.postalCode ?? '',
  ]
    .filter((part) => part !== '')
    .join(' ');
  const address = [contact.addressLine1, contact.addressLine2, cityLine, contact.country].filter(
    (line): line is string => line !== null && line !== '',
  );
  const notes = contact.notes ?? '';
  if (address.length === 0 && notes === '') return null;
  return (
    <div className="flex flex-wrap gap-x-10 gap-y-3 text-sm text-text-muted">
      {address.length > 0 && (
        <address className="not-italic">
          {address.map((line, index) => (
            <span key={index} className="block">
              {line}
            </span>
          ))}
        </address>
      )}
      {notes !== '' && <p className="max-w-prose whitespace-pre-wrap">{notes}</p>}
    </div>
  );
}

/** Mounted on request, so that the pickers' data is only read when an invoice is started. */
function NewInvoice({
  contactId,
  onClose,
}: {
  readonly contactId: string;
  readonly onClose: () => void;
}): ReactElement {
  const navigate = useNavigate();
  const reference = useSalesReferenceData();

  if (reference.data === null) {
    return (
      <Dialog
        open
        onOpenChange={(open) => {
          if (!open) onClose();
        }}
      >
        <DialogContent title="New invoice">
          {reference.error != null ? (
            <ErrorBanner error={reference.error} onRetry={reference.refetch} />
          ) : (
            <p className="text-text-muted">Loading…</p>
          )}
        </DialogContent>
      </Dialog>
    );
  }
  return (
    <NewDocumentDialog
      kind="invoice"
      open
      reference={reference.data}
      initialContactId={contactId}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      onCreated={(created) => {
        void navigate(documentRoute('invoice', created.id));
      }}
    />
  );
}

interface SectionQuery {
  readonly isError: boolean;
  readonly error: Error | null;
  readonly refetch: () => unknown;
}

function Section({
  title,
  query,
  count,
  total,
  empty,
  seeAll,
  children,
}: {
  readonly title: string;
  readonly query: SectionQuery;
  /** Rows shown; `undefined` while loading. */
  readonly count: number | undefined;
  readonly total: number | undefined;
  readonly empty: string;
  readonly seeAll: string;
  readonly children: ReactNode;
}): ReactElement {
  return (
    <section aria-label={title} className="flex flex-col gap-2">
      <h2 className="text-lg font-semibold text-text">{title}</h2>
      {query.isError ? (
        <ErrorBanner
          error={query.error}
          onRetry={() => {
            void query.refetch();
          }}
        />
      ) : count === undefined ? (
        <p className="text-sm text-text-subtle">Loading…</p>
      ) : count === 0 ? (
        <p className="text-sm text-text-muted">{empty}</p>
      ) : (
        children
      )}
      {total !== undefined && count !== undefined && total > count && (
        <Link
          to={seeAll}
          aria-label={`See all ${title.toLowerCase()}`}
          className="inline-flex min-h-[44px] items-center self-start text-sm text-accent-text hover:underline md:min-h-6"
        >
          See all {total}
        </Link>
      )}
    </section>
  );
}

const LIST_CLASSES = 'flex flex-col divide-y divide-border rounded-lg border border-border';

function Invoices({
  customer,
  mayReceive,
  onReceive,
  onRemind,
}: {
  readonly customer: CustomerAccount;
  readonly mayReceive: boolean;
  readonly onReceive: (row: InvoiceRegisterRow) => void;
  readonly onRemind: (row: InvoiceRegisterRow) => void;
}): ReactElement {
  const can = useCan();
  const isCompact = useIsCompact();
  const today = todayLocal();
  const register = useInvoiceRegister({ contactId: customer.id, asOf: today, limit: 10 });
  const rows = register.data?.items;

  const number = (row: InvoiceRegisterRow): ReactElement => (
    <Link
      to={documentRoute('invoice', row.id)}
      className="font-medium text-accent-text hover:underline"
    >
      {row.documentNumber === null ? 'Draft invoice' : numberLabel(row.documentNumber)}
    </Link>
  );
  const due = (row: InvoiceRegisterRow): ReactElement => {
    const days =
      row.state === 'overdue' && row.dueDate !== null ? daysBetween(row.dueDate, today) : 0;
    return (
      <>
        {formatDate(row.dueDate)}
        {days > 0 && (
          <span className="block text-sm text-danger-text">
            {days} {days === 1 ? 'day' : 'days'} overdue
          </span>
        )}
      </>
    );
  };
  const status = (row: InvoiceRegisterRow): ReactElement => {
    const entry = DOCUMENT_STATUS[row.state === 'part_paid' ? 'partly_paid' : row.state];
    return <Pill tone={entry.tone}>{entry.label}</Pill>;
  };
  const owed = (row: InvoiceRegisterRow): string =>
    formatMoney(row.state === 'draft' ? row.gross : row.outstanding);
  const actions = (row: InvoiceRegisterRow): ReactElement => {
    const label =
      row.documentNumber === null ? 'the draft invoice' : numberLabel(row.documentNumber);
    return (
      <div className="flex justify-end gap-2">
        {can('invoices.send') && row.state === 'overdue' && (
          <Button
            size="sm"
            variant="ghost"
            className="min-h-[44px] md:min-h-0"
            aria-label={`Send a reminder for ${label}`}
            onClick={() => {
              onRemind(row);
            }}
          >
            Remind
          </Button>
        )}
        {mayReceive && row.outstanding !== '0' && (
          <Button
            size="sm"
            className="min-h-[44px] md:min-h-0"
            aria-label={`Receive payment for ${label}`}
            onClick={() => {
              onReceive(row);
            }}
          >
            Receive
          </Button>
        )}
      </div>
    );
  };

  return (
    <Section
      title="Invoices"
      query={register}
      count={rows?.length}
      total={register.data?.total}
      empty="No invoices yet."
      seeAll={`/sales?customer=${customer.id}`}
    >
      {isCompact ? (
        <ul className={LIST_CLASSES}>
          {rows?.map((row) => (
            <li key={row.id} className="flex flex-col gap-2 p-3">
              <div className="flex items-center justify-between gap-3">
                {number(row)}
                {status(row)}
              </div>
              <div className="flex items-start justify-between gap-3">
                <div className="text-sm tabular-nums text-text">Due {due(row)}</div>
                <p className="font-mono text-base tabular-nums text-text">{owed(row)}</p>
              </div>
              {actions(row)}
            </li>
          ))}
        </ul>
      ) : (
        <ResponsiveTable>
          <table className="w-full border-collapse text-left">
            <caption className="sr-only">Invoices</caption>
            <thead>
              <tr>
                <th scope="col" className={TH_CLASSES}>
                  Invoice
                </th>
                <th scope="col" className={TH_CLASSES}>
                  Due
                </th>
                <th scope="col" className={TH_CLASSES}>
                  Status
                </th>
                <th scope="col" className={cx(TH_CLASSES, 'text-right')}>
                  Still owed
                </th>
                <th scope="col" className={TH_CLASSES}>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows?.map((row) => (
                <tr key={row.id} className="border-b border-border">
                  <td className={TD_CLASSES}>{number(row)}</td>
                  <td className={cx(TD_CLASSES, 'whitespace-nowrap tabular-nums')}>{due(row)}</td>
                  <td className={TD_CLASSES}>{status(row)}</td>
                  <td className={cx(TD_CLASSES, 'text-right font-mono tabular-nums')}>
                    {owed(row)}
                  </td>
                  <td className={TD_CLASSES}>{actions(row)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </ResponsiveTable>
      )}
    </Section>
  );
}

const PAYMENT_STATUS: Readonly<
  Record<
    CustomerPayment['state'],
    { readonly label: string; readonly tone: 'positive' | 'muted' | 'accent' }
  >
> = {
  applied: { label: 'Applied', tone: 'positive' },
  to_apply: { label: 'To apply', tone: 'accent' },
  void: { label: 'Void', tone: 'muted' },
};

function Payments({ contactId }: { readonly contactId: string }): ReactElement {
  const payments = useCustomerPayments({ contactId, limit: 5 });
  const rows = payments.data?.items;
  return (
    <Section
      title="Payments"
      query={payments}
      count={rows?.length}
      total={payments.data?.total}
      empty="No payments yet."
      seeAll={`/sales?tab=payments&customer=${contactId}`}
    >
      <ul className={LIST_CLASSES}>
        {rows?.map((payment) => (
          <li key={payment.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 p-3">
            <span className="w-28 text-base tabular-nums text-text">
              {formatDate(payment.date)}
            </span>
            <span className="min-w-24 flex-1 text-sm break-words text-text-muted">
              {payment.reference ?? '—'}
            </span>
            <Pill tone={PAYMENT_STATUS[payment.state].tone}>
              {PAYMENT_STATUS[payment.state].label}
            </Pill>
            <span className="ml-auto font-mono text-base tabular-nums text-text">
              {formatMoney(payment.amount)}
            </span>
          </li>
        ))}
      </ul>
    </Section>
  );
}

function Statements({ contactId }: { readonly contactId: string }): ReactElement {
  const statements = useCustomerStatements({ contactId, limit: 5 });
  const rows = statements.data?.statements;
  return (
    <Section
      title="Statements"
      query={statements}
      count={rows?.length}
      total={statements.data?.total}
      empty="No statements yet."
      seeAll={`/customers?tab=statements&customer=${contactId}`}
    >
      <ul className={LIST_CLASSES}>
        {rows?.map((statement) => (
          <li key={statement.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 p-3">
            <span className="w-28 text-base tabular-nums text-text">
              {formatDate(statement.asOf)}
            </span>
            <span className="flex-1">
              <Pill tone={STATEMENT_STATUS[statement.status].tone}>
                {STATEMENT_STATUS[statement.status].label}
              </Pill>
            </span>
            <span className="font-mono text-base tabular-nums text-text">
              {formatMoney(statement.closingBalanceMinor)}
            </span>
            <a
              href={statement.downloadUrl}
              target="_blank"
              rel="noreferrer"
              aria-label={`Download the statement as of ${formatDate(statement.asOf)}`}
              className={STATEMENT_LINK_CLASSES}
            >
              Download
            </a>
          </li>
        ))}
      </ul>
    </Section>
  );
}
