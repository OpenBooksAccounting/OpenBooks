import { QueryClientProvider } from '@tanstack/react-query';
import type { ReactElement } from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The generated client is a module singleton that captures `globalThis.fetch` and its base
 * URL when `src/api/client.ts` is evaluated, so both stubs have to be in place *before*
 * the imports below run — hence `vi.hoisted`. The base URL is stubbed because jsdom leaves
 * Node's `fetch` in place and `new Request('/v1/contacts')` there is an invalid URL; the
 * application's own default of same-origin is right in a browser and unusable here.
 *
 * Nothing else is mocked. The screen, the query hooks, the generated client, and the
 * component layer are all the real ones — what is replaced is the network, at the one
 * boundary spec §12 says this package owns.
 */
const { fetchMock } = vi.hoisted(() => {
  vi.stubEnv('VITE_API_BASE_URL', 'http://openbooks.test');
  const fetchMock = vi.fn<(request: Request) => Promise<Response>>();
  vi.stubGlobal('fetch', fetchMock);
  return { fetchMock };
});

import { Toaster, ToastProvider } from '../../components';
import { createQueryClient } from '../../query/client';
import { ContactsScreen } from '../contacts';
import type { Contact } from './queries';

type Route = (request: Request, url: URL) => Response | Promise<Response>;

const routes = new Map<string, Route>();

function stub(method: string, pathname: string, route: Route): void {
  routes.set(`${method} ${pathname}`, route);
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

/** The envelope every non-2xx on this API carries (`errorResponseSchema`). */
function apiError(
  status: number,
  code: string,
  message: string,
  details?: Record<string, unknown>,
): Response {
  return json(status, {
    error: { code, message, ...(details === undefined ? {} : { details }) },
  });
}

function contact(overrides: Partial<Contact> = {}): Contact {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    code: null,
    displayName: 'Jordan Ellis',
    legalName: null,
    email: null,
    phone: null,
    isCustomer: false,
    isVendor: false,
    isEmployee: false,
    notes: null,
    addressLine1: null,
    addressLine2: null,
    city: null,
    region: null,
    postalCode: null,
    country: null,
    isActive: true,
    createdAt: '2026-01-05T09:00:00.000Z',
    updatedAt: '2026-01-05T09:00:00.000Z',
    ...overrides,
  };
}

function stubList(items: readonly Contact[], nextCursor: string | null = null): void {
  stub('GET', '/v1/contacts', () => json(200, { items, nextCursor }));
}

function Where(): ReactElement {
  const location = useLocation();
  return <div data-testid="where">{location.pathname + location.search}</div>;
}

function renderScreen(path = '/contacts'): void {
  render(
    <QueryClientProvider client={createQueryClient()}>
      <ToastProvider>
        <MemoryRouter initialEntries={[path]}>
          <ContactsScreen />
          <Where />
        </MemoryRouter>
        <Toaster />
      </ToastProvider>
    </QueryClientProvider>,
  );
}

async function pickRole(
  user: ReturnType<typeof userEvent.setup>,
  form: HTMLElement,
  ...names: string[]
): Promise<void> {
  for (const name of names) {
    await user.click(within(form).getByRole('checkbox', { name }));
  }
}

function requestsTo(method: string, pathname: string): Request[] {
  return fetchMock.mock.calls
    .map(([request]) => request)
    .filter((request) => request.method === method && new URL(request.url).pathname === pathname);
}

beforeEach(() => {
  routes.clear();
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (request) => {
    const url = new URL(request.url);
    const route = routes.get(`${request.method} ${url.pathname}`);
    if (route === undefined) {
      throw new Error(`The test stubbed no route for ${request.method} ${url.pathname}.`);
    }
    return route(request, url);
  });
});

describe('ContactsScreen', () => {
  /**
   * W-4: the role group leads the form, so a contact added from the plain Contacts page
   * cannot silently save with no role. Employee is a role, so it satisfies the choice.
   */
  it('puts Role first and asks for a deliberate choice from plain /contacts', async () => {
    const user = userEvent.setup();
    const created = contact({ displayName: 'Priya Raman', code: 'EMP-14', isEmployee: true });
    let listed: readonly Contact[] = [];

    stub('GET', '/v1/contacts', () => json(200, { items: listed, nextCursor: null }));
    stub('POST', '/v1/contacts', () => {
      listed = [created];
      return json(201, created);
    });

    renderScreen();
    expect(await screen.findByText('No contacts yet')).toBeInTheDocument();

    await user.click(screen.getAllByRole('button', { name: 'New contact' })[0] as HTMLElement);
    const form = await screen.findByRole('dialog', { name: 'New contact' });

    // Role is the first group in the form, and nothing is ticked yet.
    const groups = within(form).getAllByRole('group');
    expect(groups[0]).toHaveAccessibleName('Role');
    expect(within(form).getByRole('checkbox', { name: 'Customer' })).not.toBeChecked();
    expect(within(form).getByRole('checkbox', { name: 'Vendor' })).not.toBeChecked();

    await user.type(within(form).getByRole('textbox', { name: /Name/ }), 'Priya Raman');
    await user.click(within(form).getByRole('button', { name: 'Save' }));
    expect(await within(form).findByText('Choose at least one role.')).toBeInTheDocument();
    expect(requestsTo('POST', '/v1/contacts')).toHaveLength(0);

    await pickRole(user, form, 'Employee');
    await user.type(within(form).getByRole('textbox', { name: 'Code' }), 'EMP-14');
    await user.click(within(form).getByRole('button', { name: 'Save' }));

    const [posted] = requestsTo('POST', '/v1/contacts');
    expect(await posted?.clone().json()).toMatchObject({
      displayName: 'Priya Raman',
      code: 'EMP-14',
      isCustomer: false,
      isVendor: false,
      isEmployee: true,
    });
    expect(posted?.headers.get('idempotency-key')).toMatch(/^[0-9a-f-]{36}$/);

    const row = await screen.findByRole('row', { name: /Priya Raman/ });
    expect(within(row).getByText('Employee')).toBeInTheDocument();
    expect(await screen.findByText('Priya Raman added')).toBeInTheDocument();
  });

  it('shows a contact with no role as "No role" rather than a blank cell', async () => {
    stubList([contact({ displayName: 'Old Entry' })]);
    renderScreen();
    const row = await screen.findByRole('row', { name: /Old Entry/ });
    expect(within(row).getByText('No role')).toBeInTheDocument();
  });

  describe('entry points (?role=)', () => {
    it('/contacts?role=customer titles the page, filters, and presets Customer', async () => {
      const user = userEvent.setup();
      stubList([]);
      stub('POST', '/v1/contacts', () => json(201, contact({ isCustomer: true })));

      renderScreen('/contacts?role=customer');
      expect(
        await screen.findByRole('heading', { name: 'Customers', level: 1 }),
      ).toBeInTheDocument();
      expect(await screen.findByText('No customers yet')).toBeInTheDocument();
      expect(requestsTo('GET', '/v1/contacts').at(-1)?.url).toContain('isCustomer=true');

      await user.click(screen.getAllByRole('button', { name: 'New customer' })[0] as HTMLElement);
      const form = await screen.findByRole('dialog', { name: 'New contact' });
      expect(within(form).getByRole('checkbox', { name: 'Customer' })).toBeChecked();
      expect(within(form).getByRole('checkbox', { name: 'Vendor' })).not.toBeChecked();

      await user.type(within(form).getByRole('textbox', { name: /Name/ }), 'Acme Co');
      await user.click(within(form).getByRole('button', { name: 'Save' }));

      const [posted] = requestsTo('POST', '/v1/contacts');
      expect(await posted?.clone().json()).toMatchObject({ isCustomer: true, isVendor: false });
    });

    it('/contacts?role=vendor titles the page and presets Vendor', async () => {
      const user = userEvent.setup();
      stubList([]);

      renderScreen('/contacts?role=vendor');
      expect(await screen.findByRole('heading', { name: 'Vendors', level: 1 })).toBeInTheDocument();
      expect(await screen.findByText('No vendors yet')).toBeInTheDocument();

      await user.click(screen.getAllByRole('button', { name: 'New vendor' })[0] as HTMLElement);
      const form = await screen.findByRole('dialog', { name: 'New contact' });
      expect(within(form).getByRole('checkbox', { name: 'Vendor' })).toBeChecked();
      expect(within(form).getByRole('checkbox', { name: 'Customer' })).not.toBeChecked();
    });
  });

  it('sets both flags on one contact rather than making them alternatives', async () => {
    const user = userEvent.setup();
    stubList([]);
    stub('POST', '/v1/contacts', () => json(201, contact()));

    renderScreen();
    await user.click(
      (await screen.findAllByRole('button', { name: 'New contact' }))[0] as HTMLElement,
    );
    const form = await screen.findByRole('dialog', { name: 'New contact' });

    await user.type(within(form).getByRole('textbox', { name: /Name/ }), 'Acme Supplies');
    await user.click(within(form).getByRole('checkbox', { name: 'Customer' }));
    await user.click(within(form).getByRole('checkbox', { name: 'Vendor' }));
    await user.click(within(form).getByRole('button', { name: 'Save' }));

    const [posted] = requestsTo('POST', '/v1/contacts');
    expect(await posted?.clone().json()).toMatchObject({ isCustomer: true, isVendor: true });
  });

  /**
   * `code` is editable (D-28), and the patch carries only what changed —
   * `updateContactRequestSchema` refuses a body in which every field is absent.
   */
  it('edits a contact code and sends only the changed field', async () => {
    const user = userEvent.setup();
    const existing = contact({ displayName: 'Acme Supplies', code: 'C-100', isCustomer: true });
    stubList([existing]);
    stub('PATCH', `/v1/contacts/${existing.id}`, () => json(200, { ...existing, code: 'C-200' }));

    renderScreen();
    await user.click(await screen.findByRole('button', { name: 'Acme Supplies' }));
    const form = await screen.findByRole('dialog', { name: 'Edit contact' });

    await user.clear(within(form).getByRole('textbox', { name: 'Code' }));
    await user.type(within(form).getByRole('textbox', { name: 'Code' }), 'C-200');
    await user.click(within(form).getByRole('button', { name: 'Save' }));

    const [patched] = requestsTo('PATCH', `/v1/contacts/${existing.id}`);
    expect(await patched?.clone().json()).toEqual({ code: 'C-200' });
  });

  describe('deletion', () => {
    const acme = contact({ displayName: 'Acme Supplies', isVendor: true });

    async function openDeleteAndConfirm(): Promise<void> {
      const user = userEvent.setup();
      renderScreen();
      await user.click(
        await screen.findByRole('button', { name: 'More actions for Acme Supplies' }),
      );
      await user.click(await screen.findByRole('menuitem', { name: 'Delete' }));
      await user.click(
        within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete' }),
      );
    }

    it('deletes a contact nothing references', async () => {
      let listed: readonly Contact[] = [acme];
      stub('GET', '/v1/contacts', () => json(200, { items: listed, nextCursor: null }));
      stub('DELETE', `/v1/contacts/${acme.id}`, () => {
        listed = [];
        // 204, which `unwrap` refuses on purpose — the screen has to handle it itself.
        return new Response(null, { status: 204 });
      });

      await openDeleteAndConfirm();

      expect(await screen.findByText('No contacts yet')).toBeInTheDocument();
    });

    /**
     * The two refusals, side by side. They are one HTTP status and one error code and
     * differ only in `details.precondition`, which is exactly why the server bothered to
     * make them two tokens: a posted reference is permanent and deactivation is the whole
     * remedy, while a draft reference is one edit away from gone. A screen that rendered
     * both as one red box would throw that distinction away at the only layer where it is
     * actionable.
     */
    it('offers deactivation when a posted line names the contact', async () => {
      const user = userEvent.setup();
      stubList([acme]);
      stub('DELETE', `/v1/contacts/${acme.id}`, () =>
        apiError(412, 'precondition_failed', 'This contact is named by at least one posted line.', {
          precondition: 'contact_has_postings',
        }),
      );
      stub('POST', `/v1/contacts/${acme.id}/deactivate`, () =>
        json(200, { ...acme, isActive: false }),
      );

      await openDeleteAndConfirm();

      const refusal = await screen.findByRole('dialog', {
        name: 'This contact has transactions',
      });
      expect(within(refusal).getByText(/can't be deleted/)).toBeInTheDocument();
      expect(within(refusal).queryByRole('button', { name: 'Try delete again' })).toBeNull();

      await user.click(within(refusal).getByRole('button', { name: 'Deactivate instead' }));
      expect(requestsTo('POST', `/v1/contacts/${acme.id}/deactivate`)).toHaveLength(1);
    });

    it('points at the draft, and offers no deactivation, when a draft names the contact', async () => {
      stubList([acme]);
      stub('DELETE', `/v1/contacts/${acme.id}`, () =>
        apiError(412, 'precondition_failed', 'This contact is named by an unposted draft.', {
          precondition: 'contact_on_draft',
        }),
      );

      await openDeleteAndConfirm();

      const refusal = await screen.findByRole('dialog', {
        name: 'This contact is on an unposted draft',
      });
      expect(within(refusal).getByText(/discard the draft/)).toBeInTheDocument();
      expect(within(refusal).queryByRole('button', { name: 'Deactivate instead' })).toBeNull();
      expect(within(refusal).getByRole('button', { name: 'Try delete again' })).toBeInTheDocument();
    });

    it('retries a refused delete under the key the first attempt used', async () => {
      const user = userEvent.setup();
      stubList([acme]);
      stub('DELETE', `/v1/contacts/${acme.id}`, () =>
        apiError(412, 'precondition_failed', 'This contact is named by an unposted draft.', {
          precondition: 'contact_on_draft',
        }),
      );

      await openDeleteAndConfirm();
      await user.click(
        within(await screen.findByRole('dialog')).getByRole('button', { name: 'Try delete again' }),
      );

      const [first, second] = requestsTo('DELETE', `/v1/contacts/${acme.id}`);
      expect(second).toBeDefined();
      // One intent, one key: the body never changed, and a failed claim rolls back rather
      // than poisoning the key (`modules/idempotency/service.ts`).
      expect(second?.headers.get('idempotency-key')).toBe(first?.headers.get('idempotency-key'));
    });

    it('falls back to the shared error surface for a refusal it does not know', async () => {
      stubList([acme]);
      stub('DELETE', `/v1/contacts/${acme.id}`, () =>
        apiError(403, 'permission_denied', 'Permission denied: contacts.write.', {
          permission: 'contacts.write',
        }),
      );

      await openDeleteAndConfirm();

      expect(await screen.findByText('Not available to you')).toBeInTheDocument();
    });
  });

  describe('search, filters and ordering', () => {
    it('filters on customer without saying anything about vendor', async () => {
      const user = userEvent.setup();
      stubList([contact({ displayName: 'Acme Supplies', isCustomer: true, isVendor: true })]);

      renderScreen();
      await screen.findByRole('row', { name: /Acme Supplies/ });

      await user.click(screen.getByRole('combobox', { name: 'Show' }));
      await user.click(screen.getByRole('option', { name: 'Customers' }));

      await vi.waitFor(() => {
        const queries = requestsTo('GET', '/v1/contacts').map(
          (request) => new URL(request.url).search,
        );
        expect(queries.at(-1)).toContain('isCustomer=true');
        expect(queries.at(-1)).not.toContain('isVendor');
      });
      expect(screen.getByTestId('where')).toHaveTextContent('role=customer');
      expect(
        await screen.findByRole('heading', { name: 'Customers', level: 1 }),
      ).toBeInTheDocument();
    });

    /**
     * D-21/D-28: the server pages `(created_at, id)` and has no name order, so A to Z is
     * page-local. It is the default, and the screen says so when more pages exist.
     */
    it('lists A to Z by default', async () => {
      stubList([
        contact({ id: '11111111-1111-4111-8111-111111111111', displayName: 'Zenith Ltd' }),
        contact({ id: '22222222-2222-4222-8222-222222222222', displayName: 'Acme Supplies' }),
      ]);

      renderScreen();
      await screen.findByRole('row', { name: /Zenith Ltd/ });
      expect(screen.getAllByRole('row').slice(1).at(0)).toHaveTextContent('Acme Supplies');
      expect(screen.queryByText(/Oldest first/)).toBeNull();
    });

    it('searches loaded contacts by name or email, and offers to clear when nothing matches', async () => {
      const user = userEvent.setup();
      stubList([
        contact({ id: '11111111-1111-4111-8111-111111111111', displayName: 'Zenith Ltd' }),
        contact({
          id: '22222222-2222-4222-8222-222222222222',
          displayName: 'Acme Supplies',
          email: 'billing@acme.test',
        }),
      ]);

      renderScreen();
      await screen.findByRole('row', { name: /Zenith Ltd/ });

      await user.type(screen.getByRole('searchbox', { name: 'Search' }), 'acme.test');
      expect(screen.queryByRole('row', { name: /Zenith Ltd/ })).toBeNull();
      expect(screen.getByRole('row', { name: /Acme Supplies/ })).toBeInTheDocument();

      await user.clear(screen.getByRole('searchbox', { name: 'Search' }));
      await user.type(screen.getByRole('searchbox', { name: 'Search' }), 'nobody');
      expect(await screen.findByText('No matches for these filters')).toBeInTheDocument();
      expect(screen.queryByText('No contacts yet')).toBeNull();

      await user.click(screen.getByRole('button', { name: 'Clear filters' }));
      expect(await screen.findByRole('row', { name: /Zenith Ltd/ })).toBeInTheDocument();
    });

    it('says the search covers only what is loaded while more pages exist', async () => {
      const user = userEvent.setup();
      stubList([contact({ displayName: 'First' })], 'cursor-abc');

      renderScreen();
      await screen.findByRole('row', { name: /First/ });
      await user.type(screen.getByRole('searchbox', { name: 'Search' }), 'fir');
      expect(screen.getByText('Searching the 1 loaded so far.')).toBeInTheDocument();
    });

    /**
     * Presence of `nextCursor` is the only signal that another page exists — a full page
     * does not imply one — and the cursor goes back verbatim.
     */
    it('pages on the cursor it was given, and only when it was given one', async () => {
      const user = userEvent.setup();
      const first = contact({ id: '11111111-1111-4111-8111-111111111111', displayName: 'First' });
      const second = contact({ id: '22222222-2222-4222-8222-222222222222', displayName: 'Second' });

      stub('GET', '/v1/contacts', (_request, url) =>
        url.searchParams.get('cursor') === 'cursor-abc'
          ? json(200, { items: [second], nextCursor: null })
          : json(200, { items: [first], nextCursor: 'cursor-abc' }),
      );

      renderScreen();
      await user.click(await screen.findByRole('button', { name: 'Load more' }));

      await screen.findByRole('row', { name: /Second/ });
      expect(
        requestsTo('GET', '/v1/contacts').some(
          (request) => new URL(request.url).searchParams.get('cursor') === 'cursor-abc',
        ),
      ).toBe(true);
      expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull();
    });
  });

  it('deactivates from the row menu after confirming, with an Undo toast', async () => {
    const user = userEvent.setup();
    let listed = [contact({ displayName: 'Acme Supplies', isVendor: true })];
    const [first] = listed;

    stub('GET', '/v1/contacts', () => json(200, { items: listed, nextCursor: null }));
    stub('POST', `/v1/contacts/${first?.id ?? ''}/deactivate`, () => {
      listed = listed.map((row) => ({ ...row, isActive: false }));
      return json(200, listed[0]);
    });
    stub('POST', `/v1/contacts/${first?.id ?? ''}/reactivate`, () => {
      listed = listed.map((row) => ({ ...row, isActive: true }));
      return json(200, listed[0]);
    });

    renderScreen();
    await user.click(await screen.findByRole('button', { name: 'More actions for Acme Supplies' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Deactivate' }));

    // Nothing fires until the confirmation is accepted.
    expect(requestsTo('POST', `/v1/contacts/${first?.id ?? ''}/deactivate`)).toHaveLength(0);
    await user.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Deactivate' }),
    );

    expect(await screen.findByText('Acme Supplies deactivated')).toBeInTheDocument();
    expect(await screen.findByText('Inactive')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Undo' }));
    await vi.waitFor(() => {
      expect(requestsTo('POST', `/v1/contacts/${first?.id ?? ''}/reactivate`)).toHaveLength(1);
    });
  });

  it("opens the customer's invoices from the row menu", async () => {
    const user = userEvent.setup();
    const acme = contact({ displayName: 'Acme Supplies', isCustomer: true });
    stubList([acme]);

    renderScreen();
    await user.click(await screen.findByRole('button', { name: 'More actions for Acme Supplies' }));
    await user.click(await screen.findByRole('menuitem', { name: 'View invoices' }));

    expect(screen.getByTestId('where')).toHaveTextContent(`/sales?customer=${acme.id}`);
  });
});
