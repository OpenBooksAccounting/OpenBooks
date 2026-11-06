import type { WorkItemStatus } from './queries';

/** Plain-English status words (DS-D5); the filter dropdown and the row pills share them so a
 * filter choice and the pills it selects read the same. */
export const WORK_ITEM_STATUS_LABELS: Readonly<Record<WorkItemStatus, string>> = {
  queued: 'Queued',
  leased: 'In progress',
  proposed: 'Proposed',
  failed: 'Failed',
  cancelled: 'Cancelled',
};

/** Where a task came from. Anything not listed is left off the row rather than shown as a
 * code (G-10). */
export const WORK_ITEM_SOURCE_LABELS: Readonly<Record<string, string>> = {
  automation: 'From an automation',
};
