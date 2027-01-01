import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { EVERYTHING, account, get, me, show, statement } from './test-support';
import type { ApiStub } from '../pay-bills/test-support';
import type { CustomerStatement } from '../customer-statements/queries';

// After the stub server has replaced `fetch`, which the API client captures on import.
const { CustomersScreen } = await import('../customers');

vi.mock('../../lib/use-viewport', () => ({ useIsCompact: () => false }));

function open(
  statements: readonly CustomerStatement[],
  url = '/customers?tab=statements',
): ApiStub {
  return show(<CustomersScreen />, url, [
    me(EVERYTHING),
    get('/v1/customer-statements', { statements, nextCursor: null, total: statements.length }),
    get('/v1/customers/:contactId', account('Acme', { creditAvailable: '2500' })),
  ]);
}

describe('the statements tab', () => {
  it('lists what was made, with its status, balance and links', async () => {
    open([
      statement(),
      statement({
        id: 'stmt-2',
        status: 'sent',
        recipientEmail: 'ap@acme.test',
        publicUrl: 'https://openbooks.test/s/stmt-2',
      }),
    ]);
    expect(await screen.findByText('Not emailed')).toBeInTheDocument();
    expect(screen.getByText('Emailed')).toBeInTheDocument();
    expect(screen.getByText('ap@acme.test')).toBeInTheDocument();
    expect(screen.getAllByText('$625.00')).toHaveLength(2);
    expect(screen.getAllByRole('link', { name: 'Acme' })[0]).toHaveAttribute(
      'href',
      '/customers/Acme',
    );
    expect(screen.getAllByRole('link', { name: 'Download PDF' })).toHaveLength(2);
    expect(screen.getByRole('link', { name: 'Customer link' })).toHaveAttribute(
      'href',
      'https://openbooks.test/s/stmt-2',
    );
  });

  it('filters by the customer a link named, and searches', async () => {
    const user = userEvent.setup();
    const stub = open([statement()], '/customers?tab=statements&customer=Acme');
    await screen.findByText('Not emailed');
    const last = (): URLSearchParams =>
      new URLSearchParams(
        stub.calls.filter((call) => call.path === '/v1/customer-statements').at(-1)?.query,
      );
    expect(last().get('contactId')).toBe('Acme');

    await user.click(screen.getByRole('button', { name: 'Show all customers' }));
    await user.type(screen.getByLabelText('Search'), 'Zen');
    await waitFor(() => {
      expect(last().get('q')).toBe('Zen');
    });
    expect(last().has('contactId')).toBe(false);
  });

  it('sends another to the address and balance the customer has now', async () => {
    const user = userEvent.setup();
    open([statement()]);
    await user.click(await screen.findByRole('button', { name: 'Send another statement to Acme' }));
    const panel = await screen.findByRole('dialog', { name: 'Send statements' });
    expect(panel).toHaveTextContent('$975.00');
    expect(screen.getByLabelText('Email to')).toHaveValue('acme@example.test');
  });

  it('says when there are none', async () => {
    open([]);
    expect(await screen.findByText('No statements yet')).toBeInTheDocument();
  });
});
