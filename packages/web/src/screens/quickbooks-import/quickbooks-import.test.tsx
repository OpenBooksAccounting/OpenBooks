import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';

import { Toaster, ToastProvider } from '../../components';
import { installApiStub, renderWithQueryClient } from './test-support';

/**
 * QuickBooks import: Import creates accounts and contacts and posts an opening journal, so
 * it must state what it will create and wait for a yes (DS-F3) before anything is sent.
 */
const { QuickBooksImportScreen } = await import('./quickbooks-import');

const PREVIEW = {
  accounts: { toCreate: 3, conflicts: [], drafts: [] },
  contacts: { customers: 2, vendors: 1, conflicts: [], drafts: [] },
  issues: [],
  openingBalance: {
    balanced: true,
    lineCount: 2,
    totalDebits: '150000',
    totalCredits: '150000',
    unmatchedAccounts: [],
  },
};

describe('QuickBooksImportScreen', () => {
  it('previews, then asks before importing and only imports on confirm', async () => {
    const stub = installApiStub([
      {
        method: 'POST',
        path: '/v1/imports/quickbooks/preview',
        reply: () => ({ status: 200, body: PREVIEW }),
      },
      {
        method: 'POST',
        path: '/v1/imports/quickbooks',
        reply: () => ({
          status: 200,
          body: {
            accountsCreated: 3,
            customersCreated: 2,
            vendorsCreated: 1,
            openingJournalId: '11111111-1111-4111-8111-111111111111',
          },
        }),
      },
    ]);
    const user = userEvent.setup();
    renderWithQueryClient(
      <ToastProvider>
        <MemoryRouter>
          <QuickBooksImportScreen />
        </MemoryRouter>
        <Toaster />
      </ToastProvider>,
    );

    const file = new File(['Name,Type\nCash,Bank\n'], 'accounts.csv', { type: 'text/csv' });
    fireEvent.change(screen.getByLabelText('Chart of accounts'), { target: { files: [file] } });
    await screen.findByText('accounts.csv');

    expect(screen.getByRole('button', { name: 'Import' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Preview' }));
    await screen.findByRole('region', { name: 'Import preview' });

    await user.click(screen.getByRole('button', { name: 'Import' }));
    const confirm = await screen.findByRole('dialog', { name: 'Import from QuickBooks?' });
    expect(within(confirm).getByText(/3 accounts, 2 customers and 1 vendor/)).toBeInTheDocument();
    expect(within(confirm).getByText(/opening balance of \$1,500\.00/)).toBeInTheDocument();
    expect(stub.calls.some((call) => call.path === '/v1/imports/quickbooks')).toBe(false);

    await user.click(within(confirm).getByRole('button', { name: 'Import' }));
    await waitFor(() => {
      expect(stub.calls.some((call) => call.path === '/v1/imports/quickbooks')).toBe(true);
    });
    expect(await screen.findByText('Import complete')).toBeInTheDocument();
  });
});
