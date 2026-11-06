import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { PageHeader } from './page-header';

describe('PageHeader', () => {
  it('renders title as h1 with subtitle, breadcrumb, actions and aside', () => {
    render(
      <PageHeader
        title="Invoices"
        subtitle="All sales invoices"
        breadcrumb={<a href="/sales">Sales</a>}
        actions={<button type="button">New invoice</button>}
        aside={<span>Aside note</span>}
      />,
    );
    expect(screen.getByRole('heading', { level: 1, name: 'Invoices' })).toBeTruthy();
    expect(screen.getByText('All sales invoices').className).toContain('max-w-prose');
    expect(screen.getByRole('link', { name: 'Sales' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'New invoice' })).toBeTruthy();
    expect(screen.getByText('Aside note')).toBeTruthy();
  });

  it('omits optional regions when not given', () => {
    const { container } = render(<PageHeader title="Reports" />);
    expect(container.querySelectorAll('p')).toHaveLength(0);
    expect(screen.queryByRole('button')).toBeNull();
  });
});
