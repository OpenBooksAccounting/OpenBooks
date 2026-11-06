import { describe, expect, it } from 'vitest';

import { activeNavItem, landingPath, visibleNavSections } from './nav';

const labels = (permissions: readonly string[]): string[] =>
  visibleNavSections(new Set(permissions)).flatMap((section) => [
    section.label,
    ...section.items.map((item) => item.label),
    ...(section.groups ?? []).flatMap((group) => [group.label, ...group.items.map((i) => i.label)]),
  ]);

describe('visibleNavSections', () => {
  it('always offers Home, and nothing else with no permissions', () => {
    expect(labels([])).toEqual(['Home']);
  });

  it('groups by domain with the D-UX-8 labels, and section titles are not links', () => {
    const sections = visibleNavSections(
      new Set(['invoices.read', 'bills.read', 'contacts.read', 'payments_received.read']),
    );
    const sales = sections.find((section) => section.label === 'Sales');
    expect(sales?.to).toBeUndefined();
    expect(sales?.items.map((item) => item.label)).toEqual([
      'Invoices',
      'Recurring invoices',
      'Payment reminders',
      'Customers',
      'Payments received',
    ]);
    expect(
      sections.find((section) => section.label === 'Purchases')?.items.map((i) => i.label),
    ).toEqual(['Bills', 'Bill capture', 'Vendors']);
  });

  it('keeps destinations at their old URLs', () => {
    const items = visibleNavSections(
      new Set(['invoices.read', 'pending_payments.read', 'journals.read', 'orgs.read']),
    ).flatMap((section) => section.items);
    const to = (label: string): string | undefined => items.find((i) => i.label === label)?.to;
    expect(to('Invoices')).toBe('/sales');
    expect(to('Payment reminders')).toBe('/dunning');
    expect(to('Payments made')).toBe('/disbursements');
    expect(to('Journal entries')).toBe('/journals');
    expect(to('Close')).toBe('/settings#fiscal-periods');
  });

  it('nests Integrations and Automation under Settings and filters them per leaf', () => {
    const settings = visibleNavSections(new Set(['api_keys.read', 'workflows.read'])).find(
      (section) => section.label === 'Settings',
    );
    expect(settings?.items).toEqual([]);
    expect(settings?.groups?.map((group) => group.label)).toEqual(['Integrations', 'Automation']);
    expect(settings?.groups?.[0]?.items.map((i) => i.label)).toEqual(['API keys']);
    expect(settings?.groups?.[1]?.items.map((i) => i.label)).toEqual(['Automations', 'Work queue']);
  });

  it('drops sections with no surviving item, keeping Customer statements in Sales', () => {
    expect(labels(['reports.read'])).toEqual([
      'Home',
      'Sales',
      'Customer statements',
      'Reports',
      'Reports',
      'Statement packages',
    ]);
  });
});

describe('landingPath', () => {
  it('is Home', () => {
    expect(landingPath()).toBe('/home');
  });
});

describe('activeNavItem', () => {
  const sections = visibleNavSections(
    new Set(['orgs.read', 'journals.read', 'contacts.read', 'invoices.read']),
  );
  const at = (pathname: string, search = '', hash = '') =>
    activeNavItem(sections, { pathname, search, hash });

  it('finds the section and item for a nested path', () => {
    expect(at('/journals/abc')).toEqual({ section: 'Accounting', to: '/journals' });
    expect(at('/journal-entry')).toEqual({ section: 'Accounting', to: '/journals' });
  });

  it('prefers the hash item over the bare path it shares', () => {
    expect(at('/settings', '', '#fiscal-periods')?.to).toBe('/settings#fiscal-periods');
    expect(at('/settings')?.to).toBe('/settings');
  });

  it('follows the Customers redirect by its role query', () => {
    expect(at('/contacts', '?role=customer')).toEqual({ section: 'Sales', to: '/customers' });
    expect(at('/contacts')).toBeUndefined();
  });
});
