import type { ReactElement, ReactNode } from 'react';
import { useLocation } from 'react-router-dom';

import { permissionSet, useIdentity } from '../auth/identity';
import { PageHeader } from '../components';
import { BrandingSection } from './settings/branding';
import { CatalogSection } from './settings/catalog';
import { DimensionsSection } from './settings/dimensions';
import { DiscountAccountsSection } from './settings/discount-accounts';
import { MembersSection } from './settings/members';
import { PaymentTermsSection } from './settings/payment-terms';
import { FiscalPeriodsSection } from './settings/periods';
import { SectionNav, useScrollToHash } from './settings/section-nav';
import type { SectionNavItem } from './settings/section-nav';

/**
 * Organization settings (OB-050, OB-131, OB-140): the accounting calendar, the reporting
 * dimensions, the people, the letterhead invoices are sent under, the payment-terms catalog
 * (D-79), and the early-pay discount account nominations (D-106, D-107).
 *
 * ## Why the sections are stacked and not tabbed
 *
 * Fiscal periods are a prerequisite to using the product at all — `journals.period_id` is
 * `NOT NULL` and nothing creates a period as a side effect of posting into it (D-17), so
 * an org with no periods can record nothing. Behind a tab, that fact is one click away
 * from a user who does not know it exists, and the failure they meet instead is a refused
 * journal entry on a different screen. Stacked, with periods first, the prerequisite is
 * the first thing on the page. The page is long, so `SectionNav` supplies the navigation
 * tabs would have (DS-P4).
 *
 * Each section owns its own queries and mutations rather than being fed from here. That
 * keeps this file a composition and means a section is testable on its own, which is what
 * the tests next to them do.
 */

/**
 * Sections that do not yet take an `id` of their own are wrapped here so every one of them
 * is addressable. `tabIndex={-1}` lets the anchor move keyboard position onto the wrapper.
 */
function Anchor({
  id,
  children,
}: {
  readonly id: string;
  readonly children: ReactNode;
}): ReactElement {
  return (
    <div id={id} tabIndex={-1} className="scroll-mt-4 focus:outline-none">
      {children}
    </div>
  );
}

export function SettingsScreen(): ReactElement {
  // Advisory, exactly as the nav filter is (D-25): the catalog section is hidden from a
  // caller without `catalog.read` so the page does not offer a list that would only refuse to
  // load, but the service is the gate — every `/v1/catalog-items` call enforces it regardless.
  const identity = useIdentity();
  const permissions = permissionSet(identity.data ?? null);
  const showCatalog = permissions.has('catalog.read');

  const { hash } = useLocation();
  useScrollToHash(hash);

  const sections: readonly SectionNavItem[] = [
    { id: 'fiscal-periods', label: 'Fiscal periods', group: 'Accounting' },
    { id: 'dimensions', label: 'Dimensions', group: 'Accounting' },
    { id: 'discount-accounts', label: 'Discount accounts', group: 'Accounting' },
    { id: 'payment-terms', label: 'Payment terms', group: 'Sales and purchases' },
    ...(showCatalog
      ? [{ id: 'items', label: 'Items', group: 'Sales and purchases' } satisfies SectionNavItem]
      : []),
    { id: 'branding', label: 'Branding', group: 'Sales and purchases' },
    { id: 'people', label: 'People', group: 'Team' },
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Settings"
        subtitle="Your accounting calendar, dimensions, people and document defaults."
      />

      <div className="flex flex-col gap-6 md:flex-row md:items-start">
        <div className="md:sticky md:top-4 md:w-48 md:shrink-0">
          <SectionNav sections={sections} />
        </div>

        <div className="flex min-w-0 flex-1 flex-col gap-6">
          <FiscalPeriodsSection />
          <DimensionsSection />
          <Anchor id="discount-accounts">
            <DiscountAccountsSection />
          </Anchor>
          <Anchor id="payment-terms">
            <PaymentTermsSection />
          </Anchor>
          {showCatalog && (
            <Anchor id="items">
              <CatalogSection />
            </Anchor>
          )}
          <Anchor id="branding">
            <BrandingSection />
          </Anchor>
          <Anchor id="people">
            <MembersSection />
          </Anchor>
        </div>
      </div>
    </div>
  );
}
