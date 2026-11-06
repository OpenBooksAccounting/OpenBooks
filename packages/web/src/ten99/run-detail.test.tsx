import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';

import type { Ten99Form, Ten99Run } from '@openbooks/shared-types';

import { Toaster, ToastProvider } from '../components';
import { Ten99RunDetail } from './run-detail';

function renderDetail(): void {
  render(
    <MemoryRouter>
      <ToastProvider>
        <Ten99RunDetail runId="run-1" />
        <Toaster />
      </ToastProvider>
    </MemoryRouter>,
  );
}

/**
 * One run's detail (OB-228 Wave-1 Stream D). `./queries` mocked at the hook boundary.
 * Worth asserting: "Download Copy B" points at the on-demand render route
 * (`/v1/ten99/forms/{id}/pdf`) built from the form id, NOT the wire form's `downloadUrl` —
 * that field is a signed URL to a deterministic storage key nothing renders eagerly, so a
 * cold link 404s ("No such artifact"); the render route renders-stores-streams in one call.
 * The href is asserted to ignore `downloadUrl` so the fixed wiring cannot silently regress.
 * And e-file is only offered on a `generated` run — D-228-6's "nothing about this transmit
 * action bypasses server-side gating" made legible in the one client-side way that is safe
 * to assert, the enabled/disabled state.
 */

const mocks = vi.hoisted(() => ({
  useTen99Run: vi.fn(),
  useEfileTen99Run: vi.fn(),
}));

vi.mock('./queries', () => ({
  useTen99Run: mocks.useTen99Run,
  useEfileTen99Run: mocks.useEfileTen99Run,
}));

function form(partial: Partial<Ten99Form>): Ten99Form {
  return {
    id: 'form-1',
    runId: 'run-1',
    contactId: 'vendor-1',
    contactName: 'Acme Supplies',
    formType: '1099_nec',
    boxCode: 'nec_1',
    amountMinor: '75000',
    recipientLegalName: 'Acme Supplies LLC',
    recipientTinLast4: '1234',
    correctsFormId: null,
    downloadUrl: 'https://files.example.test/form-1.pdf',
    createdAt: '2026-01-15T00:00:00.000Z',
    ...partial,
  };
}

function run(partial: Partial<Ten99Run>): Ten99Run {
  return {
    id: 'run-1',
    taxYear: 2025,
    status: 'generated',
    efileProvider: null,
    efileRef: null,
    thresholdMinor: '60000',
    generatedByUserId: 'user-1',
    createdAt: '2026-01-15T00:00:00.000Z',
    forms: [form({})],
    ...partial,
  };
}

type EfileMutate = (variables: unknown, options?: { onSuccess?: (run: unknown) => void }) => void;

function stubEfile(mutate: EfileMutate = vi.fn()): void {
  mocks.useEfileTen99Run.mockReturnValue({
    mutate,
    isPending: false,
    isError: false,
    error: null,
  });
}

describe('Ten99RunDetail', () => {
  it('links Copy B to the on-demand render route built from the form id', () => {
    mocks.useTen99Run.mockReturnValue({
      isPending: false,
      isSuccess: true,
      data: run({}),
      error: null,
      refetch: () => {},
    });
    stubEfile();

    renderDetail();

    expect(screen.getByRole('link', { name: 'Download Copy B' })).toHaveAttribute(
      'href',
      '/v1/ten99/forms/form-1/pdf',
    );
  });

  it('ignores downloadUrl entirely — the Copy B href is the render route, never the storage key', () => {
    mocks.useTen99Run.mockReturnValue({
      isPending: false,
      isSuccess: true,
      data: run({
        forms: [form({ id: 'form-9', downloadUrl: 'https://files.example.test/stale.pdf' })],
      }),
      error: null,
      refetch: () => {},
    });
    stubEfile();

    renderDetail();

    expect(screen.getByRole('link', { name: 'Download Copy B' })).toHaveAttribute(
      'href',
      '/v1/ten99/forms/form-9/pdf',
    );
  });

  it('asks to confirm before marking a generated run as filed, then submits the manual provider', async () => {
    const mutate = vi.fn<EfileMutate>((_variables, options) => {
      options?.onSuccess?.({});
    });
    mocks.useTen99Run.mockReturnValue({
      isPending: false,
      isSuccess: true,
      data: run({ status: 'generated' }),
      error: null,
      refetch: () => {},
    });
    stubEfile(mutate);
    const user = userEvent.setup();

    renderDetail();

    expect(screen.queryByRole('button', { name: 'E-file (manual)' })).toBeNull();
    const button = screen.getByRole('button', { name: 'Mark as filed' });
    expect(button).toBeEnabled();
    await user.click(button);

    expect(mutate).not.toHaveBeenCalled();
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent("You can't mark them filed again");
    await user.click(within(dialog).getByRole('button', { name: 'Mark as filed' }));

    expect(mutate).toHaveBeenCalledTimes(1);
    const body = mutate.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(body['runId']).toBe('run-1');
    expect(body['provider']).toBe('manual');
    expect(await screen.findByText('Marked as filed')).toBeInTheDocument();
  });

  it('disables e-file once the run has already been submitted', () => {
    mocks.useTen99Run.mockReturnValue({
      isPending: false,
      isSuccess: true,
      data: run({ status: 'submitted', efileProvider: 'manual', efileRef: 'ref-9' }),
      error: null,
      refetch: () => {},
    });
    stubEfile();

    renderDetail();

    expect(screen.getByRole('button', { name: 'Mark as filed' })).toBeDisabled();
    // The reason is visible text, not a tooltip.
    expect(screen.getByText(/can't be marked as filed again/)).toBeInTheDocument();
    expect(screen.getByText(/Filed by hand — ref-9/)).toBeInTheDocument();
  });
});
