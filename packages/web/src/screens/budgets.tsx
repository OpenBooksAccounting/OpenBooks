import type { ReactElement } from 'react';
import { useMemo, useState } from 'react';

import { Link } from 'react-router-dom';

import {
  Button,
  ConfirmDialog,
  EmptyState,
  ErrorBanner,
  Field,
  FieldLabel,
  FilterPanel,
  PageHeader,
  Select,
  useToast,
} from '../components';
import { BudgetGrid } from './budgets/grid';
import {
  budgetsForSlice,
  useBudgetList,
  useDimensionValues,
  useDimensions,
  useFiscalPeriods,
  useIntentKey,
  usePlAccounts,
  useSetBudgets,
} from './budgets/queries';
import type { SetBudgetsRequest } from './budgets/queries';
import { defaultPeriodId } from './reports/budget-vs-actual';

/**
 * Budgets (OB-180…184; ROADMAP D-N1…D-N6) — entering and editing the figures the
 * budget-vs-actual report (`reports/*`, owned by another author and not touched here)
 * compares actuals against.
 *
 * ## One period, one slice, one grid
 *
 * A budget slot is `(account, period, optional dimension value)` — `Budget`'s own words —
 * so this screen is organized the same way: pick the period, optionally narrow to one
 * dimension value, and the grid underneath is every P&L account's figure for exactly that
 * slot. Only revenue and expense accounts are budgeted in v1 (D-N2); asset, liability and
 * equity accounts never appear in the grid because `usePlAccounts` never fetches them into
 * it.
 *
 * ## Why the grid is a batch, not a row of independent saves
 *
 * `setBudgets` is a single batch upsert (D-N5) — enter a whole period's revenue and expense
 * targets in one sitting and send them together, the natural shape of building a budget
 * rather than committing to a ledger entry at a time. One idempotency key covers the whole
 * batch, minted once at the press of Save (`useIntentKey`), so a retry after a dropped
 * response replays the same batch rather than risking a second one with a fresh key.
 */

/**
 * Radix warns on an empty-string `Select` value (`components/select.tsx`'s own note), so
 * "no dimension chosen" needs a real sentinel rather than `''`.
 */
const NO_DIMENSION = 'none';

export function BudgetsScreen(): ReactElement {
  const periods = useFiscalPeriods();
  const accounts = usePlAccounts();
  const dimensions = useDimensions();

  const toast = useToast();
  const [selectedPeriodId, setPeriodId] = useState<string | null>(null);
  // B-18: open on the current fiscal period rather than an empty "choose one" screen.
  const periodId = selectedPeriodId ?? defaultPeriodId(periods.data?.periods ?? []);
  // B-18: a period/dimension switch with typed amounts waits here for the user's answer
  // instead of silently dropping them.
  const [switchTo, setSwitchTo] = useState<(() => void) | null>(null);
  const [dimensionId, setDimensionId] = useState<string | null>(null);
  const [dimensionValueId, setDimensionValueId] = useState<string | null>(null);
  const [saveVersion, setSaveVersion] = useState(0);
  const [pendingEntries, setPendingEntries] = useState<ReadonlyMap<string, string>>(new Map());

  const dimensionValues = useDimensionValues(dimensionId);
  const list = useBudgetList({ periodId });
  const setBudgets = useSetBudgets();
  const intentKey = useIntentKey();

  const slice = useMemo(
    () => budgetsForSlice(list.data?.items ?? [], dimensionValueId),
    [list.data, dimensionValueId],
  );

  const periodOptions = useMemo(
    () =>
      (periods.data?.periods ?? []).map((period) => ({
        value: period.id,
        label: period.status === 'closed' ? `${period.name} — closed` : period.name,
      })),
    [periods.data],
  );

  const dimensionOptions = useMemo(
    () => [
      { value: NO_DIMENSION, label: 'Whole company' },
      ...dimensions.map((dimension) => ({ value: dimension.id, label: dimension.name })),
    ],
    [dimensions],
  );

  const dimensionValueOptions = useMemo(
    () => dimensionValues.map((value) => ({ value: value.id, label: value.name })),
    [dimensionValues],
  );

  const gridReady = periodId !== null && (dimensionId === null || dimensionValueId !== null);
  const canSave = gridReady && pendingEntries.size > 0 && !setBudgets.isPending;

  function guardedSwitch(apply: () => void): void {
    if (pendingEntries.size === 0) {
      apply();
      return;
    }
    setSwitchTo(() => apply);
  }

  function submit(): void {
    if (!gridReady || periodId === null) return;

    const entries: SetBudgetsRequest['entries'] = [...pendingEntries].map(
      ([accountId, amount]) => ({
        accountId,
        periodId,
        amount,
        ...(dimensionValueId === null ? {} : { dimensionValueId }),
      }),
    );
    if (entries.length === 0) return;

    setBudgets.mutate(
      {
        entries,
        idempotencyKey: intentKey(
          `set-budgets:${periodId}:${dimensionValueId ?? 'total'}:${JSON.stringify(entries)}`,
        ),
      },
      {
        onSuccess: () => {
          toast.success(`Saved ${String(entries.length)} budget${entries.length === 1 ? '' : 's'}`);
          setPendingEntries(new Map());
          setSaveVersion((version) => version + 1);
        },
      },
    );
  }

  const noPeriods = periods.data !== undefined && periods.data.periods.length === 0;

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Budgets"
        subtitle="Set revenue and expense targets for a period. Compare them to actuals under Reports."
        actions={
          <Button
            variant="primary"
            loading={setBudgets.isPending}
            disabled={!canSave}
            onClick={submit}
          >
            Save budgets
          </Button>
        }
      />

      {periods.isError && (
        <ErrorBanner
          error={periods.error}
          onRetry={() => {
            void periods.refetch();
          }}
        />
      )}
      {accounts.error != null && <ErrorBanner error={accounts.error} onRetry={accounts.refetch} />}
      {list.isError && (
        <ErrorBanner
          error={list.error}
          onRetry={() => {
            void list.refetch();
          }}
        />
      )}
      {setBudgets.isError && <ErrorBanner error={setBudgets.error} />}

      {noPeriods ? (
        // B-19: say what is missing and where to fix it, instead of an empty select.
        <EmptyState
          title="Set up your fiscal year first"
          body="Budgets are set per fiscal period, and you don’t have any yet."
          action={
            <Link to="/settings#fiscal-periods" className="text-accent-text hover:underline">
              Go to fiscal periods
            </Link>
          }
        />
      ) : (
        <FilterPanel activeCount={dimensionId === null ? 0 : 1}>
          <Field required className="w-64">
            <FieldLabel>Fiscal period</FieldLabel>
            <Select
              value={periodId}
              options={periodOptions}
              placeholder="Choose a period…"
              onValueChange={(value) => {
                guardedSwitch(() => {
                  // `BudgetGrid`'s key includes `periodId`, so this alone remounts it with a
                  // fresh seed; `pendingEntries` is reset because it belongs to the screen.
                  setPeriodId(value);
                  setPendingEntries(new Map());
                });
              }}
            />
          </Field>

          <Field className="w-64">
            <FieldLabel>Break down by</FieldLabel>
            <Select
              value={dimensionId ?? NO_DIMENSION}
              options={dimensionOptions}
              onValueChange={(value) => {
                guardedSwitch(() => {
                  setDimensionId(value === NO_DIMENSION ? null : value);
                  setDimensionValueId(null);
                  setPendingEntries(new Map());
                });
              }}
            />
          </Field>

          {dimensionId !== null && (
            <Field required className="w-64">
              <FieldLabel>Value</FieldLabel>
              <Select
                value={dimensionValueId}
                options={dimensionValueOptions}
                placeholder="Choose a value…"
                onValueChange={(value) => {
                  guardedSwitch(() => {
                    setDimensionValueId(value);
                    setPendingEntries(new Map());
                  });
                }}
              />
            </Field>
          )}
        </FilterPanel>
      )}

      {!gridReady && periodId !== null && dimensionId !== null && (
        <p className="text-text-subtle">Choose a value to budget for that dimension.</p>
      )}

      {periodId === null && !noPeriods && !periods.isError && (
        <p className="text-text-subtle">Loading…</p>
      )}

      <ConfirmDialog
        open={switchTo !== null}
        onOpenChange={(open) => {
          if (!open) setSwitchTo(null);
        }}
        tone="danger"
        title="Discard unsaved amounts?"
        consequence={`You have ${String(pendingEntries.size)} unsaved budget amount${pendingEntries.size === 1 ? '' : 's'}. Switching now discards ${pendingEntries.size === 1 ? 'it' : 'them'}.`}
        confirmLabel="Discard and switch"
        onConfirm={() => {
          switchTo?.();
        }}
      />

      {gridReady && (accounts.data === null || list.data === undefined) && !list.isError && (
        <p className="text-text-subtle">Loading…</p>
      )}

      {gridReady && accounts.data !== null && list.data !== undefined && (
        <BudgetGrid
          // Remounted on the slice and on every successful save, both for the reason
          // `grid.tsx`'s own header gives: the amounts are draft state seeded once from
          // `budgets`, and a slice change or a completed save each need a fresh seed rather
          // than a diff against the previous one.
          key={`${periodId}:${dimensionValueId ?? 'total'}:${String(saveVersion)}`}
          accounts={accounts.data}
          budgets={slice}
          disabled={setBudgets.isPending}
          onDirtyChange={setPendingEntries}
        />
      )}
    </div>
  );
}
