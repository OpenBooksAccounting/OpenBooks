import type { ReactElement, ReactNode } from 'react';
import { Link } from 'react-router-dom';

import { permissionSet } from '../auth/identity';
import type { CallerIdentity } from '../auth/identity';
import { EmptyState, PageHeader, formatMoney } from '../components';
import { cx } from '../lib/cx';
import {
  useBankAccountPresent,
  useBillsSummary,
  useChartPresent,
  useCompanyDetailsDone,
  useFiscalPeriodsPresent,
  useInvoicesSummary,
  useOpenPendingPayments,
  useProposalsToReview,
  useStatementLinesSummary,
} from './home/queries';

/**
 * Home (OB-268, D-UX-9): a task list with figures, not a dashboard. It answers "what do I do
 * next" — the cards are the things that are waiting on the person, each linking to the screen
 * that resolves it — and, for a new organization, "what is left to set up".
 *
 * **Permission-aware, and advisory like the nav (D-25).** A card is omitted when the caller
 * cannot read the thing it summarises; a query is not even issued for it. Nothing here gates
 * access — every linked screen still answers for itself.
 */
export interface HomeScreenProps {
  readonly identity: CallerIdentity;
}

type Tone = 'attention' | 'clear' | 'pending';

interface CardProps {
  readonly title: string;
  readonly figure: string | null;
  readonly detail: ReactNode;
  readonly tone: Tone;
  readonly to: string;
  readonly linkLabel: string;
}

function AttentionCard({ title, figure, detail, tone, to, linkLabel }: CardProps): ReactElement {
  return (
    <section
      aria-label={title}
      className={cx(
        'flex flex-col gap-1 rounded-lg border bg-surface p-4',
        tone === 'attention' ? 'border-warning-border' : 'border-border',
      )}
    >
      <h3 className="text-base font-medium text-text-muted">{title}</h3>
      <p className="text-2xl font-semibold text-text tabular-nums">{figure ?? '—'}</p>
      <p className="text-base text-text-muted">{detail}</p>
      <Link to={to} className="mt-1 text-base text-accent-text hover:underline">
        {linkLabel}
      </Link>
    </section>
  );
}

function plural(n: number, one: string, many: string): string {
  return `${String(n)} ${n === 1 ? one : many}`;
}

export function HomeScreen({ identity }: HomeScreenProps): ReactElement {
  const can = permissionSet(identity);

  const canInvoices = can.has('invoices.read');
  const canBills = can.has('bills.read');
  const canPayments = can.has('pending_payments.read');
  const canBanking = can.has('banking.read');
  const canProposals = can.has('agents.review');

  const invoices = useInvoicesSummary(canInvoices);
  const bills = useBillsSummary(canBills);
  const payments = useOpenPendingPayments(canPayments);
  const lines = useStatementLinesSummary(canBanking);
  const proposals = useProposalsToReview(canProposals);

  const cards: ReactElement[] = [];

  if (canInvoices) {
    const s = invoices.data;
    cards.push(
      <AttentionCard
        key="invoices"
        title="Overdue invoices"
        figure={s === undefined ? null : String(s.overdueCount)}
        tone={s === undefined ? 'pending' : s.overdueCount > 0 ? 'attention' : 'clear'}
        detail={
          invoices.isError
            ? 'Could not load this right now.'
            : s === undefined
              ? 'Loading…'
              : s.overdueCount > 0
                ? `${formatMoney(s.totalOverdue)} overdue, of ${formatMoney(s.totalUnpaid)} owed to you.`
                : `Nothing overdue. ${formatMoney(s.totalUnpaid)} owed to you.`
        }
        to="/sales"
        linkLabel="Review invoices"
      />,
    );
  }

  if (canBills) {
    const s = bills.data;
    cards.push(
      <AttentionCard
        key="bills"
        title="Bills to pay"
        figure={s === undefined ? null : String(s.openCount)}
        tone={s === undefined ? 'pending' : s.overdueCount > 0 ? 'attention' : 'clear'}
        detail={
          bills.isError
            ? 'Could not load this right now.'
            : s === undefined
              ? 'Loading…'
              : s.overdueCount > 0
                ? `${formatMoney(s.totalOverdue)} overdue, of ${formatMoney(s.totalUnpaid)} you owe.`
                : `None overdue. ${formatMoney(s.totalUnpaid)} you owe.`
        }
        to="/purchases"
        linkLabel="Review bills"
      />,
    );
  }

  if (canPayments) {
    const n = payments.data;
    cards.push(
      <AttentionCard
        key="payments"
        title="Payments waiting to be issued"
        figure={n === undefined ? null : String(n)}
        tone={n === undefined ? 'pending' : n > 0 ? 'attention' : 'clear'}
        detail={
          payments.isError
            ? 'Could not load this right now.'
            : n === undefined
              ? 'Loading…'
              : n > 0
                ? `${plural(n, 'payment', 'payments')} built and ready for someone to issue.`
                : 'Nothing waiting.'
        }
        to="/disbursements"
        linkLabel="Open payments made"
      />,
    );
  }

  if (canBanking) {
    const n = lines.data?.unmatchedCount;
    cards.push(
      <AttentionCard
        key="lines"
        title="Bank lines to match"
        figure={n === undefined ? null : String(n)}
        tone={n === undefined ? 'pending' : n > 0 ? 'attention' : 'clear'}
        detail={
          lines.isError
            ? 'Could not load this right now.'
            : n === undefined
              ? 'Loading…'
              : n > 0
                ? `${plural(n, 'line', 'lines')} from your bank still need matching.`
                : 'Every imported line is matched.'
        }
        to="/banking/match"
        linkLabel="Match transactions"
      />,
    );
  }

  if (canProposals) {
    const p = proposals.data;
    cards.push(
      <AttentionCard
        key="proposals"
        title="Agent proposals to review"
        figure={p === undefined ? null : `${String(p.count)}${p.more ? '+' : ''}`}
        tone={p === undefined ? 'pending' : p.count > 0 ? 'attention' : 'clear'}
        detail={
          proposals.isError
            ? 'Could not load this right now.'
            : p === undefined
              ? 'Loading…'
              : p.count > 0
                ? 'Journal entries proposed by an agent, waiting for your decision.'
                : 'Nothing to review.'
        }
        to="/agent-proposals"
        linkLabel="Review proposals"
      />,
    );
  }

  const quickActions: ReactElement[] = [];
  if (canInvoices && can.has('invoices.write')) {
    // The invoice list is where a draft is started (it needs a customer first), so this lands
    // there rather than on an editor route that does not exist.
    quickActions.push(
      <ActionLink key="invoice" to="/sales" primary>
        New invoice
      </ActionLink>,
    );
  }
  if (canBills && can.has('bills.write')) {
    quickActions.push(
      <ActionLink key="bill" to="/purchases/bills/new">
        New bill
      </ActionLink>,
    );
  }
  if (can.has('payments_received.read')) {
    quickActions.push(
      <ActionLink key="payment" to="/money">
        Record payment
      </ActionLink>,
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Home"
        subtitle="What needs you today, and what is left to set up."
        actions={quickActions.length > 0 ? quickActions : undefined}
      />
      <SetupChecklist can={can} />
      {cards.length === 0 ? (
        <EmptyState
          title="Nothing to show here yet"
          body="Use the menu to open the parts of OpenBooks your role can see."
        />
      ) : (
        <section aria-labelledby="needs-attention" className="flex flex-col gap-3">
          <h2 id="needs-attention" className="text-lg font-semibold text-text">
            Needs attention
          </h2>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{cards}</div>
        </section>
      )}
    </div>
  );
}

const ACTION_BASE =
  'inline-flex h-9 items-center justify-center rounded-md border px-3 text-base font-medium transition-colors';

function ActionLink({
  to,
  primary = false,
  children,
}: {
  readonly to: string;
  readonly primary?: boolean;
  readonly children: ReactNode;
}): ReactElement {
  return (
    <Link
      to={to}
      className={cx(
        ACTION_BASE,
        primary
          ? 'border-transparent bg-accent text-accent-on hover:bg-accent-hover'
          : 'border-control bg-surface text-text hover:bg-surface-hover',
      )}
    >
      {children}
    </Link>
  );
}

interface ChecklistItem {
  readonly key: string;
  readonly label: string;
  readonly hint: string;
  readonly to: string;
  /** `undefined` while loading; an item that never resolves does not block the card. */
  readonly done: boolean | undefined;
  /** An optional step is offered but never keeps the checklist on screen. */
  readonly optional?: boolean;
}

/**
 * The first-run checklist (G-21). State is read from the lists the screens already use, so it
 * cannot disagree with them, and it disappears by itself once the required steps are done —
 * there is no "dismiss" to remember. A step the caller cannot read is left out rather than
 * shown as undone, since they could not complete it anyway.
 */
function SetupChecklist({ can }: { readonly can: ReadonlySet<string> }): ReactElement | null {
  const company = useCompanyDetailsDone(can.has('branding.read'));
  const chart = useChartPresent(can.has('accounts.read'));
  const periods = useFiscalPeriodsPresent(can.has('periods.read'));
  const bank = useBankAccountPresent(can.has('banking.read'));

  const items: ChecklistItem[] = [];
  if (can.has('branding.read')) {
    items.push({
      key: 'company',
      label: 'Add your company details',
      hint: 'The name and address printed at the top of your invoices.',
      to: '/settings',
      done: company.data,
    });
  }
  if (can.has('accounts.read')) {
    items.push({
      key: 'chart',
      label: 'Set up your chart of accounts',
      hint: 'The accounts every entry is recorded against.',
      to: '/accounts',
      done: chart.data,
    });
  }
  if (can.has('periods.read')) {
    items.push({
      key: 'periods',
      label: 'Create your fiscal periods',
      hint: 'Entries can only be posted into a period that exists.',
      to: '/settings#fiscal-periods',
      done: periods.data,
    });
  }
  if (can.has('banking.read')) {
    items.push({
      key: 'bank',
      label: 'Add a bank account',
      hint: 'So you can import statements and match transactions.',
      to: '/banking/accounts',
      done: bank.data,
    });
  }
  if (can.has('accounts.write')) {
    items.push({
      key: 'quickbooks',
      label: 'Bring your books over from QuickBooks',
      hint: 'Already using QuickBooks? Import your accounts, contacts and opening balances.',
      to: '/quickbooks-import',
      done: undefined,
      optional: true,
    });
  }

  const required = items.filter((item) => item.optional !== true);
  // Hold the card back until the answers are in, so a finished organization never sees it flash.
  if (required.length === 0 || required.some((item) => item.done === undefined)) return null;
  if (required.every((item) => item.done === true)) return null;

  const doneCount = required.filter((item) => item.done === true).length;

  return (
    <section
      aria-labelledby="setup-checklist"
      className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-4"
    >
      <div>
        <h2 id="setup-checklist" className="text-lg font-semibold text-text">
          Finish setting up
        </h2>
        <p className="text-base text-text-muted">
          {doneCount} of {required.length} steps done.
        </p>
      </div>
      <ul className="flex flex-col gap-2">
        {items.map((item) => (
          <li key={item.key} className="flex items-start gap-3">
            <span aria-hidden className="mt-0.5 w-4 text-text-muted">
              {item.done === true ? '✓' : '○'}
            </span>
            <div className="min-w-0">
              {item.done === true ? (
                <span className="text-base text-text-muted line-through">{item.label}</span>
              ) : (
                <Link
                  to={item.to}
                  className="text-base font-medium text-accent-text hover:underline"
                >
                  {item.label}
                </Link>
              )}
              {item.done !== true && (
                <p className="text-base text-text-muted">
                  {item.hint}
                </p>
              )}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
