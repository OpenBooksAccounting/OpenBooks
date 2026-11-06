import { useQuery } from '@tanstack/react-query';
import type { ReactElement, ReactNode } from 'react';
import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';

import { api, unwrap } from '../../api';
import type { components } from '../../api';

/**
 * The banking section's shared bank-account selection (audit B-5, W-12, W-18).
 *
 * Accounts, Import, Match and Reconcile each used to keep a private account picker, so a
 * person who had just imported a statement into "Checking" had to find "Checking" again on
 * Match and again on Reconcile. The selection now lives once, in the `/banking` shell, and
 * every tab reads it through {@link useSelectedBankAccount}.
 *
 * ## API
 *
 * `useSelectedBankAccount()` returns a {@link BankAccountSelection}:
 *
 * - `selectedId` / `selected` - the chosen account's id and row, or `null` when none is chosen
 *   (or the accounts have not loaded yet and no `?account=` was given).
 * - `setSelectedId(id)` - choose an account (or `null` to clear). Writes `?account=` on the
 *   current URL (replace, other params preserved) and remembers it for the next visit.
 * - `accounts` - the org's active bank accounts, every page loaded. Pickers render these.
 * - `isLoading` - the account list is still loading.
 *
 * ## How the selection resolves
 *
 * In order: (1) a valid `?account=` search param, so a link such as the import hand-off
 * "Match 23 new lines" always lands on the account it names; (2) the last account the person
 * chose, remembered in `localStorage`; (3) the only active account, when there is exactly one
 * (nothing to ask); otherwise nothing. A param or remembered id that names no active account
 * is ignored rather than trusted - the account may have been deactivated since.
 *
 * Outside a {@link BankAccountSelectionProvider} the hook falls back to component-local
 * state with the same resolution rules (no URL), so a tab screen rendered on its own in a
 * test or story still works. The `/banking` shell always mounts the provider.
 */
export type BankAccount = components['schemas']['BankAccount'];

export interface BankAccountSelection {
  readonly selectedId: string | null;
  readonly selected: BankAccount | null;
  readonly setSelectedId: (id: string | null) => void;
  readonly accounts: readonly BankAccount[];
  readonly isLoading: boolean;
  /** The account list failed to load; `accounts` is then empty but not known to be empty. */
  readonly isError: boolean;
}

export const ACCOUNT_PARAM = 'account';
const STORAGE_KEY = 'openbooks.banking.selectedAccount';
const PAGE_LIMIT = 100;

/** Query-key prefix; invalidate it after registering or deactivating an account. */
export const BANKING_ACCOUNTS_KEY = ['banking', 'selection', 'accounts'] as const;

function useActiveBankAccounts(enabled: boolean): {
  accounts: readonly BankAccount[];
  isLoading: boolean;
  isError: boolean;
  loaded: boolean;
} {
  const query = useQuery({
    queryKey: BANKING_ACCOUNTS_KEY,
    enabled,
    queryFn: async (): Promise<readonly BankAccount[]> => {
      // A picker, not a view: follow nextCursor to the end so an account is never
      // silently missing from it.
      const items: BankAccount[] = [];
      let cursor: string | undefined;
      for (;;) {
        const page = unwrap(
          await api.GET('/v1/bank-accounts', {
            params: {
              query: {
                isActive: 'true',
                limit: PAGE_LIMIT,
                ...(cursor === undefined ? {} : { cursor }),
              },
            },
          }),
        );
        items.push(...page.items);
        if (page.nextCursor === null) return items;
        cursor = page.nextCursor;
      }
    },
  });
  return {
    accounts: query.data ?? [],
    isLoading: enabled && query.isPending,
    isError: query.isError,
    loaded: query.data !== undefined,
  };
}

function readRemembered(): string | null {
  try {
    return window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

function remember(id: string | null): void {
  try {
    if (id === null) window.localStorage.removeItem(STORAGE_KEY);
    else window.localStorage.setItem(STORAGE_KEY, id);
  } catch {
    // Private mode or blocked storage: the selection just is not remembered.
  }
}

/** The resolution order in the module comment, as a pure function. */
export function resolveSelectedId(
  accounts: readonly BankAccount[],
  loaded: boolean,
  paramId: string | null,
  remembered: string | null,
): string | null {
  // Until the list arrives nothing can be validated; trust an explicit link so the tab
  // can start fetching for that account straight away.
  if (!loaded) return paramId;
  const has = (id: string | null): id is string =>
    id !== null && accounts.some((account) => account.id === id);
  if (has(paramId)) return paramId;
  if (has(remembered)) return remembered;
  if (accounts.length === 1) return accounts[0]?.id ?? null;
  return null;
}

function build(
  accounts: readonly BankAccount[],
  isLoading: boolean,
  isError: boolean,
  selectedId: string | null,
  setSelectedId: (id: string | null) => void,
): BankAccountSelection {
  return {
    selectedId,
    selected: accounts.find((account) => account.id === selectedId) ?? null,
    setSelectedId,
    accounts,
    isLoading,
    isError,
  };
}

const SelectionContext = createContext<BankAccountSelection | null>(null);

/** Mounted by the `/banking` shell, inside the router. */
export function BankAccountSelectionProvider({
  children,
}: {
  readonly children: ReactNode;
}): ReactElement {
  const [params, setParams] = useSearchParams();
  const { accounts, isLoading, isError, loaded } = useActiveBankAccounts(true);

  const paramId = params.get(ACCOUNT_PARAM);
  const selectedId = resolveSelectedId(accounts, loaded, paramId, readRemembered());

  const setSelectedId = useCallback(
    (id: string | null): void => {
      remember(id);
      setParams(
        (current) => {
          const next = new URLSearchParams(current);
          if (id === null) next.delete(ACCOUNT_PARAM);
          else next.set(ACCOUNT_PARAM, id);
          return next;
        },
        { replace: true },
      );
    },
    [setParams],
  );

  const value = useMemo(
    () => build(accounts, isLoading, isError, selectedId, setSelectedId),
    [accounts, isLoading, isError, selectedId, setSelectedId],
  );

  return <SelectionContext.Provider value={value}>{children}</SelectionContext.Provider>;
}

export function useSelectedBankAccount(): BankAccountSelection {
  const shared = useContext(SelectionContext);

  // The standalone fallback; its query is disabled (and its state unused) under a provider.
  const standalone = useActiveBankAccounts(shared === null);
  const [chosen, setChosen] = useState<string | null>(null);
  const standaloneId = resolveSelectedId(
    standalone.accounts,
    standalone.loaded,
    chosen,
    readRemembered(),
  );
  const setStandalone = useCallback((id: string | null): void => {
    remember(id);
    setChosen(id);
  }, []);

  return useMemo(
    () =>
      shared ??
      build(
        standalone.accounts,
        standalone.isLoading,
        standalone.isError,
        standaloneId,
        setStandalone,
      ),
    [shared, standalone, standaloneId, setStandalone],
  );
}
