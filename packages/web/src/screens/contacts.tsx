import type { ReactElement } from 'react';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import {
  ActionMenu,
  Button,
  ConfirmDialog,
  EmptyState,
  ErrorBanner,
  Field,
  FieldLabel,
  FilterPanel,
  PageHeader,
  Pill,
  ResponsiveTable,
  ROW_LINK_ROW_CLASSES,
  Select,
  TextInput,
  useToast,
} from '../components';
import { useUrlFilters } from '../lib/use-url-filters';
import type { ActionMenuItem } from '../components';
import { ContactFormDialog } from './contacts/contact-form';
import { DeleteContactDialog } from './contacts/delete-contact-dialog';
import type { Contact, ContactFilters } from './contacts/queries';
import {
  NO_CONTACT_FILTERS,
  useContactList,
  useIntentKey,
  useSetContactActive,
} from './contacts/queries';

/**
 * Contacts (OB-049) — the org's directory of the parties its entries name, and the page
 * behind the Customers and Vendors nav entries (`/customers` and `/vendors` redirect here
 * with `?role=`; D-UX-1).
 *
 * Rules from the server that shape this screen:
 *
 * 1. **One contact is both customer and vendor, not two records.** The flags are
 *    independent, so `role` is a view onto the same list rather than a different list, and
 *    the form's role group is a set of checkboxes (see `contacts/contact-form.tsx`).
 * 2. **A contact the ledger names cannot be deleted, only deactivated**, and the server
 *    distinguishes a posted reference from a draft one because the remedies differ — that is
 *    `contacts/delete-contact-dialog.tsx`.
 * 3. **The list is keyset-paged over `(created_at, id)` (D-21), and the API has no name
 *    search or name ordering (D-UX-14).** `displayName` is the most-edited field, and a
 *    keyset cursor over a mutable column drops rows that move behind it (D-28). So search
 *    and the A→Z order below run over the pages loaded so far, and the screen says so
 *    whenever a further page exists, rather than letting a missing name read as a
 *    nonexistent contact.
 */

type RoleView = '' | 'customer' | 'vendor';
type StatusView = '' | 'active' | 'inactive';

const FILTER_DEFAULTS = { role: '', status: '', q: '' };

const ROLE_OPTIONS = [
  { value: 'all', label: 'Everyone' },
  { value: 'customer', label: 'Customers' },
  { value: 'vendor', label: 'Vendors' },
];

const STATUS_OPTIONS = [
  { value: 'all', label: 'Active and inactive' },
  { value: 'active', label: 'Active only' },
  { value: 'inactive', label: 'Inactive only' },
];

const COPY: Readonly<
  Record<
    RoleView,
    { title: string; newLabel: string; emptyTitle: string; emptyBody: string; plural: string }
  >
> = {
  '': {
    title: 'Contacts',
    newLabel: 'New contact',
    emptyTitle: 'No contacts yet',
    emptyBody: 'Contacts are the customers, vendors and people you do business with.',
    plural: 'contacts',
  },
  customer: {
    title: 'Customers',
    newLabel: 'New customer',
    emptyTitle: 'No customers yet',
    emptyBody: 'Add the people and companies you sell to, then invoice them.',
    plural: 'customers',
  },
  vendor: {
    title: 'Vendors',
    newLabel: 'New vendor',
    emptyTitle: 'No vendors yet',
    emptyBody: 'Add the people and companies you buy from, then enter their bills.',
    plural: 'vendors',
  },
};

function roleOf(value: string): RoleView {
  return value === 'customer' || value === 'vendor' ? value : '';
}

function statusOf(value: string): StatusView {
  return value === 'active' || value === 'inactive' ? value : '';
}

function toFilters(role: RoleView, status: StatusView): ContactFilters {
  return {
    ...NO_CONTACT_FILTERS,
    isCustomer: role === 'customer' ? true : null,
    isVendor: role === 'vendor' ? true : null,
    isActive: status === '' ? null : status === 'active',
  };
}

function matchesSearch(contact: Contact, term: string): boolean {
  return [contact.displayName, contact.legalName, contact.email, contact.phone, contact.code].some(
    (field) => field !== null && field.toLowerCase().includes(term),
  );
}

export function ContactsScreen(): ReactElement {
  const [params, setParams] = useUrlFilters(FILTER_DEFAULTS);
  const role = roleOf(params.role);
  const status = statusOf(params.status);
  const search = params.q.trim().toLowerCase();
  const copy = COPY[role];

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Contact | null>(null);
  const [deleting, setDeleting] = useState<Contact | null>(null);
  const [deactivating, setDeactivating] = useState<Contact | null>(null);

  const navigate = useNavigate();
  const toast = useToast();
  const list = useContactList(useMemo(() => toFilters(role, status), [role, status]));
  const setActive = useSetContactActive();
  const intentKey = useIntentKey();

  const loaded = useMemo(() => list.data?.pages.flatMap((page) => page.items) ?? [], [list.data]);

  const rows = useMemo(() => {
    const matching = search === '' ? loaded : loaded.filter((c) => matchesSearch(c, search));
    // A copy, and `localeCompare`: the user's own names in their own locale, without
    // mutating the array TanStack handed back. Page-local, as the header comment says.
    return [...matching].sort((left, right) => left.displayName.localeCompare(right.displayName));
  }, [loaded, search]);

  const filtered = status !== '' || search !== '';
  const moreToLoad = list.hasNextPage;

  function openForm(contact: Contact | null): void {
    setEditing(contact);
    setFormOpen(true);
  }

  function reactivate(contact: Contact): void {
    setActive.mutate(
      {
        contactId: contact.id,
        active: true,
        idempotencyKey: intentKey(`reactivate:${contact.id}`),
      },
      { onSuccess: () => toast.success(`${contact.displayName} reactivated`) },
    );
  }

  function menuItems(contact: Contact): ActionMenuItem[] {
    const items: ActionMenuItem[] = [];
    // `customer` / `vendor` are the query names the invoice and bill lists read.
    if (contact.isCustomer) {
      items.push({
        label: 'View invoices',
        onSelect: () => void navigate(`/sales?customer=${contact.id}`),
      });
    }
    if (contact.isVendor) {
      items.push({
        label: 'View bills',
        onSelect: () => void navigate(`/purchases?vendor=${contact.id}`),
      });
    }
    items.push(
      contact.isActive
        ? { label: 'Deactivate', tone: 'danger', onSelect: () => setDeactivating(contact) }
        : { label: 'Reactivate', onSelect: () => reactivate(contact) },
      { label: 'Delete', tone: 'danger', onSelect: () => setDeleting(contact) },
    );
    return items;
  }

  const newButton = (
    <Button
      variant="primary"
      onClick={() => {
        openForm(null);
      }}
    >
      {copy.newLabel}
    </Button>
  );

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title={copy.title}
        subtitle="People and companies you buy from or sell to."
        actions={newButton}
      />

      <FilterPanel activeCount={(status !== '' ? 1 : 0) + (search !== '' ? 1 : 0)}>
        <Field
          className="w-64"
          {...(moreToLoad && search !== ''
            ? { hint: `Searching the ${String(loaded.length)} loaded so far.` }
            : {})}
        >
          <FieldLabel>Search</FieldLabel>
          <TextInput
            type="search"
            value={params.q}
            placeholder="Name, email or phone"
            autoComplete="off"
            onChange={(event) => {
              setParams({ q: event.target.value });
            }}
          />
        </Field>

        <Field className="w-44">
          <FieldLabel>Show</FieldLabel>
          <Select
            value={role === '' ? 'all' : role}
            options={ROLE_OPTIONS}
            onValueChange={(value) => {
              setParams({ role: value === 'all' ? '' : value });
            }}
          />
        </Field>

        <Field className="w-52">
          <FieldLabel>Status</FieldLabel>
          <Select
            value={status === '' ? 'all' : status}
            options={STATUS_OPTIONS}
            onValueChange={(value) => {
              setParams({ status: value === 'all' ? '' : value });
            }}
          />
        </Field>
      </FilterPanel>

      {list.isPending && <p className="text-text-muted">Loading {copy.plural}…</p>}

      {list.isError && (
        <ErrorBanner
          error={list.error}
          onRetry={() => {
            void list.refetch();
          }}
        />
      )}

      {list.isSuccess && rows.length === 0 && !filtered && !moreToLoad && (
        <EmptyState title={copy.emptyTitle} body={copy.emptyBody} action={newButton} />
      )}

      {list.isSuccess && rows.length === 0 && (filtered || moreToLoad) && (
        <EmptyState
          title={copy.emptyTitle}
          filtered={{
            onClear: () => {
              setParams({ status: '', q: '' });
            },
          }}
          {...(moreToLoad
            ? { body: 'Not every contact is loaded yet. Load more to keep looking.' }
            : {})}
        />
      )}

      {rows.length > 0 && (
        <ResponsiveTable>
          <table className="w-full border-collapse text-base">
            <caption className="sr-only">{copy.title}, sorted by name</caption>
            <thead>
              <tr className="border-b border-border text-left text-sm text-text-muted">
                <th scope="col" className="py-2 pr-3 font-medium">
                  Name
                </th>
                <th scope="col" className="py-2 pr-3 font-medium">
                  Role
                </th>
                <th scope="col" className="py-2 pr-3 font-medium">
                  Email / phone
                </th>
                <th scope="col" className="py-2 pr-3 font-medium">
                  Address
                </th>
                <th scope="col" className="py-2 pr-3 font-medium">
                  Status
                </th>
                <th scope="col" className="py-2 font-medium">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((contact) => (
                <tr
                  key={contact.id}
                  className={`border-b border-border align-top ${ROW_LINK_ROW_CLASSES}`}
                >
                  <td className="py-2 pr-3">
                    {/* No contact page yet, so the whole row opens the edit dialog (DS-P2). */}
                    <button
                      type="button"
                      className="text-left text-accent-text after:absolute after:inset-0 after:content-[''] hover:underline"
                      onClick={() => {
                        openForm(contact);
                      }}
                    >
                      {contact.displayName}
                    </button>
                    {contact.legalName !== null && (
                      <span className="block text-sm text-text-subtle">{contact.legalName}</span>
                    )}
                    {contact.code !== null && (
                      <span className="block text-sm text-text-subtle tabular-nums">
                        {contact.code}
                      </span>
                    )}
                  </td>
                  <td className="py-2 pr-3">
                    <Roles contact={contact} />
                  </td>
                  <td className="py-2 pr-3 text-sm text-text-muted">
                    {contact.email ?? contact.phone ?? '—'}
                  </td>
                  <td className="py-2 pr-3 text-sm text-text-muted">
                    <PostalBlock contact={contact} />
                  </td>
                  <td className="py-2 pr-3 text-sm">
                    <Pill tone={contact.isActive ? 'neutral' : 'muted'}>
                      {contact.isActive ? 'Active' : 'Inactive'}
                    </Pill>
                  </td>
                  <td className="relative py-2">
                    <div className="flex justify-end">
                      <ActionMenu
                        size="sm"
                        aria-label={`More actions for ${contact.displayName}`}
                        items={menuItems(contact)}
                      />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </ResponsiveTable>
      )}

      {setActive.isError && (
        <ErrorBanner
          error={setActive.error}
          onRetry={() => {
            setActive.reset();
          }}
        />
      )}

      {/* The button exists only when the server handed back a cursor. Presence is the only
          signal that more exists — a full page does not imply another. */}
      {moreToLoad && (
        <div className="flex flex-wrap items-center gap-3">
          <Button
            loading={list.isFetchingNextPage}
            onClick={() => {
              void list.fetchNextPage();
            }}
          >
            Load more
          </Button>
          <span className="text-sm text-text-subtle">
            Sorted A to Z across the {String(loaded.length)} loaded so far.
          </span>
        </div>
      )}

      <ContactFormDialog
        contact={editing}
        open={formOpen}
        initialIsCustomer={role === 'customer'}
        initialIsVendor={role === 'vendor'}
        requireRole={role === ''}
        onOpenChange={(open) => {
          setFormOpen(open);
          if (!open) setEditing(null);
        }}
      />

      <ConfirmDialog
        open={deactivating !== null}
        onOpenChange={(open) => {
          if (!open) setDeactivating(null);
        }}
        title="Deactivate contact"
        tone="danger"
        confirmLabel="Deactivate"
        consequence={`${deactivating?.displayName ?? 'This contact'} keeps its history but drops out of the pickers, so it can't be used on anything new.`}
        onConfirm={async () => {
          if (deactivating === null) return;
          const target = deactivating;
          await setActive.mutateAsync({
            contactId: target.id,
            active: false,
            idempotencyKey: intentKey(`deactivate:${target.id}`),
          });
          toast.success(`${target.displayName} deactivated`, {
            undo: {
              run: async () => {
                await setActive.mutateAsync({
                  contactId: target.id,
                  active: true,
                  idempotencyKey: intentKey(`reactivate:${target.id}`),
                });
              },
            },
          });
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

/**
 * Pills for the roles held; a contact with none says so rather than leaving a blank cell
 * that reads as missing data (W-4 — it is how a mis-saved contact becomes noticeable).
 */
function Roles({ contact }: { readonly contact: Contact }): ReactElement {
  if (!contact.isCustomer && !contact.isVendor && !contact.isEmployee) {
    return (
      <span title="Employees and others who aren't customers or vendors.">
        <Pill tone="muted">No role</Pill>
      </span>
    );
  }

  return (
    <span className="flex flex-wrap gap-1">
      {contact.isCustomer && <Pill tone="neutral">Customer</Pill>}
      {contact.isVendor && <Pill tone="neutral">Vendor</Pill>}
      {contact.isEmployee && <Pill tone="neutral">Employee</Pill>}
    </span>
  );
}

/** Postal order, one part per line (DS-D4); empty parts are skipped, nothing shows as a dash. */
function PostalBlock({ contact }: { readonly contact: Contact }): ReactElement {
  const cityLine = [
    [contact.city, contact.region].filter((p) => p !== null && p !== '').join(', '),
    contact.postalCode ?? '',
  ]
    .filter((p) => p !== '')
    .join(' ');
  const lines = [contact.addressLine1, contact.addressLine2, cityLine, contact.country].filter(
    (line): line is string => line !== null && line !== '',
  );
  if (lines.length === 0) return <span>—</span>;
  return (
    <address className="not-italic">
      {lines.map((line, index) => (
        <span key={index} className="block">
          {line}
        </span>
      ))}
    </address>
  );
}
