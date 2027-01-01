import { Route, Routes, useLocation } from 'react-router-dom';
import type { ReactElement } from 'react';

import { Toaster, ToastProvider } from '../../components';
import { installApiStub, renderWithQueryClient } from '../pay-bills/test-support';
import type { ApiStub, StubRoute } from '../pay-bills/test-support';
import type { CustomerStatement } from '../customer-statements/queries';
import type { CustomerAccount } from './queries';

export const EVERYTHING = [
  'contacts.read',
  'contacts.write',
  'invoices.read',
  'invoices.write',
  'invoices.send',
  'payments_received.read',
  'payments_received.write',
  'reports.read',
];

export function account(id: string, patch: Partial<CustomerAccount> = {}): CustomerAccount {
  return {
    id,
    name: id,
    email: `${id.toLowerCase()}@example.test`,
    phone: null,
    isActive: true,
    owed: '100000',
    overdue: '0',
    creditAvailable: '0',
    lastPaymentDate: null,
    ...patch,
  };
}

export function statement(patch: Partial<CustomerStatement> = {}): CustomerStatement {
  return {
    id: 'stmt-1',
    contactId: 'Acme',
    contactName: 'Acme',
    asOf: '2026-12-31',
    status: 'generated',
    recipientEmail: null,
    closingBalanceMinor: '62500',
    downloadUrl: 'https://files.example.test/stmt-1.pdf',
    publicUrl: null,
    generatedByUserId: 'user-1',
    generatedByName: 'Pat',
    createdAt: '2026-12-31T09:00:00.000Z',
    ...patch,
  };
}

export const get = (path: string, body: unknown, status = 200): StubRoute => ({
  method: 'GET',
  path,
  reply: () => ({ status, body }),
});

export const me = (permissions: readonly string[]): StubRoute =>
  get('/v1/auth/me', {
    user: { id: 'u', email: 'pat@example.test', displayName: 'Pat' },
    activeOrgId: 'o',
    permissions,
    memberships: [],
  });

function Location(): ReactElement {
  const { pathname, search } = useLocation();
  return <output data-testid="location">{pathname + search}</output>;
}

/** Renders `ui` at `url`, with the customers routes' own path so links can be followed. */
export function show(ui: ReactElement, url: string, routes: readonly StubRoute[]): ApiStub {
  const stub = installApiStub(routes);
  renderWithQueryClient(
    <ToastProvider>
      <Routes>
        <Route path="/customers/*" element={ui} />
        <Route path="*" element={null} />
      </Routes>
      <Location />
      <Toaster />
    </ToastProvider>,
    url,
  );
  return stub;
}
