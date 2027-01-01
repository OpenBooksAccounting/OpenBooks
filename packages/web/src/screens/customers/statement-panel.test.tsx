import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { apiError } from '../pay-bills/test-support';
import type { ApiStub, StubReply } from '../pay-bills/test-support';
import { get, me, show, statement, EVERYTHING } from './test-support';
import type { StatementTarget } from './statement-panel';

// After the stub server has replaced `fetch`, which the API client captures on import.
const { StatementPanel } = await import('./statement-panel');

interface Sent {
  readonly contactId: string;
  readonly delivery?: { readonly recipientEmail: string };
}

const target = (contactId: string, email: string | null): StatementTarget => ({
  contactId,
  name: contactId,
  email,
  balance: '62500',
});

const made = (body: Sent): StubReply => ({
  status: 201,
  body: statement({
    id: `stmt-${body.contactId}`,
    contactId: body.contactId,
    status: body.delivery === undefined ? 'generated' : 'sent',
    recipientEmail: body.delivery?.recipientEmail ?? null,
    downloadUrl: `https://files.example.test/${body.contactId}.pdf`,
  }),
});

function open(
  customers: readonly StatementTarget[],
  reply: (body: Sent) => StubReply = made,
): { stub: ApiStub; onClose: () => void; onDone: () => void } {
  const onClose = vi.fn();
  const onDone = vi.fn();
  const stub = show(
    <StatementPanel customers={customers} onClose={onClose} onDone={onDone} />,
    '/customers',
    [
      me(EVERYTHING),
      get('/v1/customer-statements', { statements: [], nextCursor: null, total: 0 }),
      {
        method: 'POST',
        path: '/v1/customer-statements',
        reply: ({ body }) => reply(body as Sent),
      },
    ],
  );
  return { stub, onClose, onDone };
}

const posts = (stub: ApiStub): Sent[] =>
  stub.calls.filter((call) => call.method === 'POST').map((call) => call.body as Sent);

describe('sending statements', () => {
  it('emails each customer and closes', async () => {
    const user = userEvent.setup();
    const { stub, onClose, onDone } = open([
      target('Acme', 'ap@acme.test'),
      target('Zen', 'ap@zen.test'),
    ]);
    await user.click(screen.getByRole('button', { name: 'Email 2 statements' }));

    expect(await screen.findByText('2 statements emailed')).toBeInTheDocument();
    expect(posts(stub).map((body) => body.delivery?.recipientEmail)).toEqual([
      'ap@acme.test',
      'ap@zen.test',
    ]);
    expect(onDone).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  it('offers a download for a customer with no email instead of sending', async () => {
    const user = userEvent.setup();
    const { stub, onClose } = open([target('Acme', 'ap@acme.test'), target('Zen', null)]);
    expect(screen.getByText(/1 customer without an email will be downloaded/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Email 1 statement' }));

    expect(await screen.findByRole('link', { name: 'Download PDF' })).toHaveAttribute(
      'href',
      'https://files.example.test/Zen.pdf',
    );
    expect(posts(stub)[1]).not.toHaveProperty('delivery');
    expect(onClose).not.toHaveBeenCalled();
  });

  it('downloads without emailing anyone', async () => {
    const user = userEvent.setup();
    const { stub } = open([target('Acme', 'ap@acme.test')]);
    await user.click(screen.getByRole('button', { name: 'Download only' }));

    expect(await screen.findByText('1 statement downloaded')).toBeInTheDocument();
    expect(posts(stub)[0]).not.toHaveProperty('delivery');
  });

  it('refuses a malformed address before sending anything', async () => {
    const user = userEvent.setup();
    const { stub } = open([target('Acme', 'not-an-address')]);
    await user.click(screen.getByRole('button', { name: 'Email 1 statement' }));

    expect(await screen.findByText('Enter a valid email address.')).toBeInTheDocument();
    expect(posts(stub)).toEqual([]);
  });

  it('says which failed and tries only those again, with a fresh key for a recorded failure', async () => {
    const user = userEvent.setup();
    let zen = 0;
    const { stub, onDone } = open(
      [target('Acme', 'ap@acme.test'), target('Zen', 'ap@zen.test')],
      (body) => {
        if (body.contactId !== 'Zen') return made(body);
        zen += 1;
        if (zen === 1) return { status: 201, body: statement({ status: 'failed' }) };
        return zen === 2 ? { status: 500, body: apiError('internal_error', 'Nope') } : made(body);
      },
    );
    await user.click(screen.getByRole('button', { name: 'Email 2 statements' }));

    const card = screen.getByRole('region', { name: 'Zen' });
    expect(await within(card).findByText('The email could not be sent.')).toBeInTheDocument();
    expect(onDone).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => {
      expect(posts(stub)).toHaveLength(3);
    });
    await user.click(await screen.findByRole('button', { name: 'Try again' }));
    await waitFor(() => {
      expect(onDone).toHaveBeenCalled();
    });

    expect(posts(stub).map((body) => body.contactId)).toEqual(['Acme', 'Zen', 'Zen', 'Zen']);
    const keys = stub.keysFor('POST', '/v1/customer-statements');
    // A recorded failure is sent afresh; an unanswered request is replayed.
    expect(keys[2]).not.toBe(keys[1]);
    expect(keys[3]).toBe(keys[2]);
  });
});
