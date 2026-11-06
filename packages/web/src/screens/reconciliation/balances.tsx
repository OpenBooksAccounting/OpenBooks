import type { ReactElement } from 'react';

import { formatMoney } from '../../components';
import { cx } from '../../lib/cx';
import type { ReconciliationBalances } from './queries';

/**
 * The balances object, shown plainly and in the frame D-46 and D-50 put it in.
 *
 * ## Two questions, kept apart, because they are not the same question
 *
 * A reconciliation asks one thing to finalise and reports another alongside it, and merging
 * them is the misreading this panel exists to prevent:
 *
 * 1. **The test (E5, D-50).** Does what the bank has *actually processed* — the cleared
 *    balance — equal what the bank *says* it processed — the statement's closing balance?
 *    Their gap is the **difference**, and it is what must reach zero to finalise. A non-zero
 *    difference means the books and the bank disagree: a clearing is missing or wrong. It is
 *    shown in the warning role, never the danger one — it is "not done yet", not "broken".
 *
 * 2. **The explanation (D-50).** The **book balance** is the ledger's own figure, and it
 *    differs from the cleared balance by exactly the entries the bank has not caught up with
 *    — a cheque written and not presented, a deposit in transit. That gap is the **uncleared
 *    amount**, and it is an *expected* reconciling difference, not a fault: it can be
 *    non-zero on a perfectly reconciled account. So it is shown in the neutral money role,
 *    under a heading that says it explains the gap rather than being one.
 *
 * The case that makes the distinction concrete: an unpresented cheque leaves the difference
 * at zero — the account reconciles and can be finalised — while the uncleared amount is the
 * cheque's value. A panel that ran the two figures together would either block a good
 * reconciliation or hide a real disagreement.
 *
 * Every figure here except `statementClosingBalance` is computed on read (D-46). This panel
 * formats what the server sent and does no arithmetic on it — not even the two subtractions
 * the schema documents, which the server has already done.
 */

function isZero(wireAmount: string): boolean {
  return wireAmount === '0' || wireAmount === '-0';
}

/**
 * A signed figure: the minus sign carries the direction, and colour does not (DS-C3) - money
 * the bank has not caught up with is not good or bad news.
 */
export function SignedAmount({
  value,
  className,
}: {
  readonly value: string;
  readonly className?: string | undefined;
}): ReactElement {
  return (
    <span className={cx('font-mono tabular-nums text-text', className)}>{formatMoney(value)}</span>
  );
}

function Figure({
  label,
  hint,
  children,
}: {
  readonly label: string;
  readonly hint: string;
  readonly children: ReactElement;
}): ReactElement {
  return (
    <div className="flex items-baseline justify-between gap-4 py-1.5">
      <div className="flex min-w-0 flex-col">
        <span className="text-base text-text">{label}</span>
        <span className="text-sm text-text-muted">{hint}</span>
      </div>
      <div className="shrink-0 text-right">{children}</div>
    </div>
  );
}

export function BalancesPanel({
  balances,
  unclearedLineCount,
  isCreditNormal = false,
}: {
  readonly balances: ReconciliationBalances;
  readonly unclearedLineCount: number;
  /**
   * Whether the reconciled account is credit-normal - a credit card over a liability
   * (OB-227b). The server sends these balances in the account's normal frame, so on such an
   * account a positive figure is the amount *owed*, not money held. The panel does no
   * arithmetic on that (D-46); it only says which way the sign reads.
   */
  readonly isCreditNormal?: boolean;
}): ReactElement {
  const balanced = isZero(balances.difference);

  return (
    <div className="flex flex-col gap-4">
      <p className="max-w-prose text-base text-text-muted">
        Your books and your statement should end at the same balance. Here is how close they are.
      </p>
      {isCreditNormal && (
        <p className="max-w-prose rounded-md border border-border bg-surface-sunken px-3 py-2 text-sm text-text-muted">
          For credit cards, a positive number means you owe this amount.
        </p>
      )}
      <section
        aria-label="The reconciliation"
        className="flex flex-col rounded-lg border border-border bg-surface p-4"
      >
        <h3 className="pb-1 text-sm font-medium text-text-muted">Must match to finalize</h3>
        <Figure
          label="Cleared balance"
          hint="Opening balance plus the transactions matched so far."
        >
          <span className="font-mono tabular-nums text-text">
            {formatMoney(balances.clearedBalance)}
          </span>
        </Figure>
        <Figure
          label="Statement ending balance"
          hint="The ending balance printed on your statement."
        >
          <span className="font-mono tabular-nums text-text">
            {formatMoney(balances.statementClosingBalance)}
          </span>
        </Figure>

        <div className="mt-1 border-t border-border pt-2">
          <div className="flex items-baseline justify-between gap-4">
            <div className="flex min-w-0 flex-col">
              <span className="text-base font-medium text-text">Difference</span>
              <span className="text-sm text-text-muted">
                Statement balance minus cleared. Must be zero.
              </span>
            </div>
            <div className="shrink-0 text-right">
              {balanced ? (
                <span className="font-mono text-base font-semibold tabular-nums text-success-text">
                  {formatMoney('0')}
                </span>
              ) : (
                <span className="font-mono text-base font-semibold tabular-nums text-warning-text">
                  {formatMoney(balances.difference)}
                </span>
              )}
              <span
                className={cx(
                  'block text-sm',
                  balanced ? 'text-success-text' : 'text-warning-text',
                )}
              >
                {balanced ? 'Balanced' : 'Not reconciled yet'}
              </span>
            </div>
          </div>
        </div>
      </section>

      <section
        aria-label="Timing differences"
        className="flex flex-col rounded-lg border border-border bg-surface p-4"
      >
        <h3 className="text-sm font-medium text-text-muted">Not yet on the statement</h3>
        <p className="max-w-prose pb-1 text-sm text-text-muted">
          Normal timing gaps, like a check you wrote that has not cleared. They do not block
          finalizing.
        </p>
        <Figure label="Book balance" hint="Your ledger balance at the statement end date.">
          <span className="font-mono tabular-nums text-text">
            {formatMoney(balances.bookBalance)}
          </span>
        </Figure>
        <Figure label="Not yet cleared" hint="Book balance minus cleared balance.">
          <span className="flex flex-col items-end">
            <SignedAmount value={balances.unclearedAmount} />
            <span className="text-sm text-text-muted">
              {unclearedLineCount === 1
                ? '1 uncleared line'
                : `${String(unclearedLineCount)} uncleared lines`}
            </span>
          </span>
        </Figure>
      </section>
    </div>
  );
}
