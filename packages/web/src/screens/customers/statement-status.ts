import type { PillTone } from '../../components';
import type { CustomerStatement } from '../customer-statements/queries';

export const STATEMENT_STATUS: Readonly<
  Record<CustomerStatement['status'], { readonly label: string; readonly tone: PillTone }>
> = {
  generated: { label: 'Not emailed', tone: 'neutral' },
  sent: { label: 'Emailed', tone: 'positive' },
  failed: { label: 'Failed', tone: 'negative' },
};

export const STATEMENT_LINK_CLASSES =
  'inline-flex min-h-[44px] items-center text-sm text-accent-text hover:underline md:min-h-6';
