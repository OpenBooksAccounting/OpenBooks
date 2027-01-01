import type { ReactElement } from 'react';
import { Navigate, Route, Routes, useParams, useSearchParams } from 'react-router-dom';

import { useCan } from '../auth/use-can';
import { CustomerPage } from './customers/customer-page';
import { CustomersTab } from './customers/customers-tab';
import { StatementsTab } from './customers/statements-tab';

/**
 * Customers: who owes what, the statements sent to them, and a page for each one (D-UX-17).
 *
 * Every figure here is about invoices, so someone who cannot read them gets the plain
 * contact list instead, which needs no balances.
 */
export function CustomersScreen(): ReactElement {
  const can = useCan();
  if (!can('invoices.read')) return <Navigate to="/contacts?role=customer" replace />;

  return (
    <Routes>
      <Route index element={<CustomerLists />} />
      <Route path=":contactId" element={<CustomerRoute />} />
      <Route path="*" element={<Navigate to="/customers" replace />} />
    </Routes>
  );
}

function CustomerLists(): ReactElement {
  const can = useCan();
  const [params] = useSearchParams();
  return params.get('tab') === 'statements' && can('reports.read') ? (
    <StatementsTab />
  ) : (
    <CustomersTab />
  );
}

function CustomerRoute(): ReactElement {
  const { contactId = '' } = useParams();
  // Keyed so that nothing open for one customer carries over to the next.
  return <CustomerPage key={contactId} contactId={contactId} />;
}
