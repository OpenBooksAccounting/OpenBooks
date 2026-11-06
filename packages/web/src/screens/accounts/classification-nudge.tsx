import type { ReactElement } from 'react';
import { useState } from 'react';

import { Button } from '../../components';
import type { Account } from './accounts-api';
import { needsCashBasisClassification } from './vocabulary';

/**
 * The setup nudge for per-account cash/accrual classification (D-87, OB-154).
 *
 * A cash-basis P&L reads `cash_basis_role` to tell a cash event from a pure-accrual
 * holding account, and a brand-new chart has neither set — every account is created
 * unclassified (`createAccountRequestSchema`'s commentary). Nothing forces
 * classification before the fact, because most orgs never touch cash-basis reporting
 * and a mandatory field on every account creation would tax the majority for the
 * minority's report. This is the alternative: surfaced where the chart is, naming
 * exactly which accounts still need a decision, and easy to act on or to set aside.
 *
 * ## What it counts, and what it does not
 *
 * `accounts` is whatever the screen has loaded so far — this list is keyset-paged
 * (D-21, D-27) — so a chart with more pages than have been fetched under-counts here
 * exactly as `buildAccountTree` under-nests a parent that has not arrived yet. That is
 * an acceptable trade for a nudge: it only ever *narrows* what is asked about, never
 * invents an account that is not there, and loading the rest of the chart (the "Load
 * more" control already on the screen) only ever adds to what it can find, never
 * removes an account that no longer needs asking about.
 *
 * Inactive accounts are excluded (see `needsCashBasisClassification`): one that can no
 * longer be posted to will not appear in a future report either way.
 *
 * ## Dismissal is per visit, not persisted
 *
 * There is no server-side "seen this" state for a setup nudge, and inventing one — a
 * user preference, a local-storage key — is more machinery than a banner that goes away
 * on request and returns if the screen is revisited with accounts still unclassified.
 * A user who classifies everything simply stops seeing it, which is the outcome that
 * matters.
 */
export interface CashBasisNudgeProps {
  readonly accounts: readonly Account[];
  /** Opens that account's edit dialog, where the classification control lives. */
  readonly onClassify: (account: Account) => void;
}

/**
 * Up to this many are listed straight away; a larger set (a freshly applied starter chart
 * leaves dozens) collapses to a count and a Review button so the banner stays one line (W-5).
 */
const NAMED_LIMIT = 10;

export function CashBasisNudge({ accounts, onClassify }: CashBasisNudgeProps): ReactElement | null {
  const [dismissed, setDismissed] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const unclassified = accounts.filter(needsCashBasisClassification);

  if (dismissed || unclassified.length === 0) return null;

  const collapsed = unclassified.length > NAMED_LIMIT && !reviewing;

  return (
    <div
      role="status"
      className="flex flex-col gap-3 rounded-lg border border-border bg-surface-sunken p-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col gap-0.5">
          <p className="text-sm font-medium text-text">
            {unclassified.length} account{unclassified.length === 1 ? '' : 's'} not yet marked for
            cash-basis reports
          </p>
          <p className="max-w-prose text-sm text-text-muted">
            Mark which accounts hold cash so cash-basis reports are right.
          </p>
        </div>
        <div className="flex gap-2">
          {collapsed && (
            <Button
              size="sm"
              onClick={() => {
                setReviewing(true);
              }}
            >
              Review
            </Button>
          )}
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              setDismissed(true);
            }}
          >
            Dismiss
          </Button>
        </div>
      </div>

      {!collapsed && (
        <ul className="flex flex-wrap gap-2">
          {unclassified.map((account) => (
            <li key={account.id}>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  onClassify(account);
                }}
              >
                {account.code} — {account.name}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
