import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * `<JournalsList>` in isolation (OB-236). The generated client is a module singleton
 * that captures `globalThis.fetch` when `src/api/client.ts` is evaluated, so the stub has
 * to be in place before the imports below run — `journal-entry.test.tsx`'s reason for
 * `vi.hoisted`.
 */
const { fetchMock } = vi.hoisted(() => {
  vi.stubEnv('VITE_API_BASE_URL', 'http://openbooks.test');
  const fetchMock = vi.fn<(request: Request) => Promise<Response>>();
  vi.stubGlobal('fetch', fetchMock);
  return { fetchMock };
});

import { JournalsList } from './journals-list';
import type { JournalSummary } from './queries';

// A non-retrying client so the failed-load case settles to an error in one attempt —
// the app client retries 5xx twice with backoff (`query/client.ts`), which would time
// out `findByRole('alert')`.
function testQueryClient(): QueryClient {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}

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

function apiError(status: number, code: string, message: string): Response {
  return json(status, { error: { code, message } });
}

const JOURNAL_ID = '11111111-1111-4111-8111-111111111111';
const REVERSAL_JOURNAL_ID = '22222222-2222-4222-8222-222222222222';

function journal(overrides: Partial<JournalSummary> = {}): JournalSummary {
  return {
    journalId: JOURNAL_ID,
    sequenceNumber: '42',
    date: '2026-07-01',
    memo: 'Cash sale',
    source: 'manual',
    postedAt: '2026-07-01T12:00:00.000Z',
    actorType: 'user',
    actorId: 'user-1',
    reversesJournalId: null,
    reversedByJournalId: null,
    totalMinor: '150000',
    ...overrides,
  };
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

function renderList(onOpen: (journalId: string) => void = () => {}): void {
  render(
    <QueryClientProvider client={testQueryClient()}>
      <JournalsList onOpen={onOpen} />
    </QueryClientProvider>,
  );
}

describe('JournalsList', () => {
  it('lists posted journals by their entry number and opens the one clicked', async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn();
    stub('GET', '/v1/journals', () => json(200, { items: [journal()], nextCursor: null }));

    renderList(onOpen);

    const row = await screen.findByRole('button', { name: '42' });
    await user.click(row);

    expect(onOpen).toHaveBeenCalledWith(JOURNAL_ID);
  });

  it('shows a reversal distinctly from a manual entry', async () => {
    const reversal = journal({
      journalId: REVERSAL_JOURNAL_ID,
      source: 'reversal',
      reversesJournalId: JOURNAL_ID,
    });
    stub('GET', '/v1/journals', () => json(200, { items: [reversal], nextCursor: null }));

    renderList();

    expect(await screen.findByText('Reversal')).toBeInTheDocument();
  });

  it('flags an entry that has since been reversed', async () => {
    const reversed = journal({ reversedByJournalId: REVERSAL_JOURNAL_ID });
    stub('GET', '/v1/journals', () => json(200, { items: [reversed], nextCursor: null }));

    renderList();

    expect(await screen.findByText('Reversed')).toBeInTheDocument();
  });

  it('says so when nothing has posted yet', async () => {
    stub('GET', '/v1/journals', () => json(200, { items: [], nextCursor: null }));

    renderList();

    expect(await screen.findByText('No journals have been posted yet.')).toBeInTheDocument();
  });

  it('shows the amount right-aligned in money format', async () => {
    stub('GET', '/v1/journals', () => json(200, { items: [journal()], nextCursor: null }));

    renderList();

    const amount = await screen.findByText('$1,500.00');
    expect(amount).toHaveClass('font-mono', 'text-right');
  });

  it('requests newest first and loads further pages with the cursor', async () => {
    const user = userEvent.setup();
    const seen: URL[] = [];
    stub('GET', '/v1/journals', (_request, url) => {
      seen.push(url);
      return url.searchParams.get('cursor') === 'cursor-2'
        ? json(200, {
            items: [journal({ journalId: REVERSAL_JOURNAL_ID, sequenceNumber: '41' })],
            nextCursor: null,
          })
        : json(200, { items: [journal()], nextCursor: 'cursor-2' });
    });

    renderList();

    await screen.findByRole('button', { name: '42' });
    expect(seen[0]?.searchParams.get('order')).toBe('desc');
    expect(screen.queryByText(/Showing the first page/)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Load more' }));

    expect(await screen.findByRole('button', { name: '41' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '42' })).toBeInTheDocument();
    expect(seen[1]?.searchParams.get('cursor')).toBe('cursor-2');
    expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument();
  });

  it('sends date-range and search filters to the server and can clear them', async () => {
    const user = userEvent.setup();
    const seen: URL[] = [];
    stub('GET', '/v1/journals', (_request, url) => {
      seen.push(url);
      return json(200, {
        items: url.searchParams.has('q') ? [] : [journal()],
        nextCursor: null,
      });
    });

    renderList();
    await screen.findByRole('button', { name: '42' });

    await user.type(screen.getByLabelText('Search memo or reference'), 'rent');
    expect(await screen.findByText('No matches for these filters')).toBeInTheDocument();
    const filtered = seen.at(-1);
    expect(filtered?.searchParams.get('q')).toBe('rent');

    await user.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(await screen.findByRole('button', { name: '42' })).toBeInTheDocument();
    expect(seen.at(-1)?.searchParams.has('q')).toBe(false);

    await user.type(screen.getByLabelText('From'), '2026-07-01');
    await screen.findByRole('button', { name: '42' });
    expect(seen.at(-1)?.searchParams.get('from')).toBe('2026-07-01');
  });

  it('surfaces a failed load with a retry', async () => {
    stub('GET', '/v1/journals', () => apiError(500, 'internal_error', 'Something broke.'));

    renderList();

    expect(await screen.findByRole('alert')).toBeInTheDocument();
  });
});
