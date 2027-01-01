import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { ToastProvider, Toaster } from '../../components';
import { apiError, installApiStub, renderWithQueryClient } from '../pay-bills/test-support';
import type { ApiStub, StubReply } from '../pay-bills/test-support';
import { RemindDialog } from './remind-dialog';
import type { RemindTarget } from './remind-dialog';

/**
 * Sending reminders from the list. Each is an email to a customer, so what is held here is
 * that nothing goes before it is confirmed, that nobody is emailed twice, and that a partial
 * failure says which ones failed.
 */
function target(id: string, patch: Partial<RemindTarget> = {}): RemindTarget {
  return {
    invoiceId: id,
    documentNumber: id,
    customerName: `Customer ${id}`,
    customerEmail: `${id}@example.test`,
    ...patch,
  };
}

const sent: StubReply = { status: 200, body: { status: 'sent' } };

function open(
  invoices: readonly RemindTarget[],
  reply: (invoiceId: string) => StubReply = () => sent,
): { stub: ApiStub; onClose: () => void; onSent: () => void } {
  const stub = installApiStub([
    {
      method: 'POST',
      path: '/v1/invoices/:invoiceId/send',
      reply: ({ params }) => reply(params['invoiceId'] ?? ''),
    },
  ]);
  const onClose = vi.fn();
  const onSent = vi.fn();
  renderWithQueryClient(
    <ToastProvider>
      <RemindDialog invoices={invoices} onClose={onClose} onSent={onSent} />
      <Toaster />
    </ToastProvider>,
  );
  return { stub, onClose, onSent };
}

const paths = (stub: ApiStub): string[] => stub.calls.map((call) => call.path);

describe('RemindDialog', () => {
  it('asks first, and sends one email per invoice with its own key', async () => {
    const user = userEvent.setup();
    const ids = ['A', 'B', 'C', 'D', 'E'];
    const { stub, onClose, onSent } = open(ids.map((id) => target(id)));

    expect(screen.getByRole('dialog', { name: 'Send 5 reminders?' })).toHaveTextContent(
      '5 customers will be emailed. Each overdue invoice is emailed with a link and a PDF.',
    );
    expect(stub.calls).toHaveLength(0);

    await user.click(screen.getByRole('button', { name: 'Send reminders' }));

    expect(await screen.findByText('5 reminders sent')).toBeInTheDocument();
    expect(paths(stub).sort()).toEqual(ids.map((id) => `/v1/invoices/${id}/send`));
    const keys = stub.calls.map((call) => call.idempotencyKey);
    expect(new Set(keys).size).toBe(5);
    // No override address: the customer's own is the server's default.
    expect(stub.calls[0]?.body).toEqual({});
    expect(onSent).toHaveBeenCalledOnce();
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('names those with no address and leaves them out', async () => {
    const user = userEvent.setup();
    const { stub } = open([target('A'), target('B', { customerEmail: null })]);

    expect(screen.getByRole('dialog')).toHaveTextContent(
      'B · Customer B: can’t be emailed: no address on file',
    );
    await user.click(screen.getByRole('button', { name: 'Send reminder' }));

    await screen.findByText('1 reminder sent');
    expect(paths(stub)).toEqual(['/v1/invoices/A/send']);
  });

  it('offers no send when nobody can be emailed', () => {
    open([target('A', { customerEmail: null })]);

    expect(screen.getByRole('dialog', { name: 'No reminders can be sent' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Send/ })).toBeNull();
  });

  it('says which failed and why, and resends only those', async () => {
    const user = userEvent.setup();
    let healthy = false;
    const { stub, onSent, onClose } = open([target('A'), target('B'), target('C')], (id) => {
      if (healthy || id === 'A') return sent;
      return id === 'B'
        ? { status: 200, body: { status: 'failed' } }
        : { status: 500, body: apiError('internal_error', 'The mail server is down.') };
    });

    await user.click(screen.getByRole('button', { name: 'Send reminders' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('2 reminders not sent');
    expect(alert).toHaveTextContent('B · Customer B: the email could not be delivered');
    expect(alert).toHaveTextContent('C · Customer C: The mail server is down.');
    expect(onSent).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();

    healthy = true;
    await user.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByText('3 reminders sent')).toBeInTheDocument();
    const attempts = (id: string): string[] =>
      stub.keysFor('POST', `/v1/invoices/${id}/send`).slice();
    expect(attempts('A')).toHaveLength(1);
    // Answered `failed`: a new send, since the old key would only replay the answer.
    expect(attempts('B')[1]).not.toBe(attempts('B')[0]);
    // No answer to go on: the same send again.
    expect(attempts('C')[1]).toBe(attempts('C')[0]);
  });

  it('cannot be closed while sending', async () => {
    const user = userEvent.setup();
    let release = (): void => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { onClose } = open([target('A')]);
    const stubbed = globalThis.fetch;
    const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      await held;
      return stubbed(input, init);
    });

    await user.click(screen.getByRole('button', { name: 'Send reminder' }));

    expect(await screen.findByRole('status')).toHaveTextContent('Sending 1 of 1…');
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
    await user.keyboard('{Escape}');
    await user.click(screen.getByRole('button', { name: 'Close dialog' }));
    expect(onClose).not.toHaveBeenCalled();

    release();
    await waitFor(() => {
      expect(onClose).toHaveBeenCalledOnce();
    });
    spy.mockRestore();
  });
});
