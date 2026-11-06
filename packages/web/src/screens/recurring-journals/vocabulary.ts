import type { TemplateFrequency, TemplateMaterializationMode } from './queries';

/**
 * The words this screen uses for a template's schedule and its materialization mode —
 * `recurring-invoices/vocabulary.ts`'s shape, sized to what a GL template actually has: no
 * `taxMode` (a GL line carries no tax of its own) and two materialization modes rather than
 * three (a GL journal has no separate approval step the way a sales document does).
 */

const FREQUENCY_UNIT: Readonly<Record<TemplateFrequency, string>> = {
  weekly: 'week',
  monthly: 'month',
  quarterly: 'quarter',
  yearly: 'year',
};

const FREQUENCY_LABEL: Readonly<Record<TemplateFrequency, string>> = {
  weekly: 'Weekly',
  monthly: 'Monthly',
  quarterly: 'Quarterly',
  yearly: 'Yearly',
};

/**
 * "Weekly", or "Every 3 months" — `intervalCount` combined with `frequency` the way
 * `RecurringJournalTemplate`'s own description puts it: `frequency: "monthly",
 * intervalCount: 3` is quarterly by another name, spelled the way the template's author
 * meant it, so a plain "Quarterly" would say something the author did not choose to say.
 */
export function cadenceLabel(frequency: TemplateFrequency, intervalCount: number): string {
  if (intervalCount === 1) return FREQUENCY_LABEL[frequency];
  return `Every ${String(intervalCount)} ${FREQUENCY_UNIT[frequency]}s`;
}

export const FREQUENCY_OPTIONS: ReadonlyArray<{ value: TemplateFrequency; label: string }> = [
  { value: 'weekly', label: 'Weekly' },
  { value: 'monthly', label: 'Monthly' },
  { value: 'quarterly', label: 'Quarterly' },
  { value: 'yearly', label: 'Yearly' },
];

export const MATERIALIZATION_MODE_LABELS: Readonly<Record<TemplateMaterializationMode, string>> = {
  draft: 'Create a draft each time (review before it posts)',
  posted: 'Post automatically each time',
};

export const MATERIALIZATION_MODE_OPTIONS: ReadonlyArray<{
  value: TemplateMaterializationMode;
  label: string;
}> = [
  { value: 'draft', label: MATERIALIZATION_MODE_LABELS.draft },
  { value: 'posted', label: MATERIALIZATION_MODE_LABELS.posted },
];

/**
 * What each mode does, said at the control. The surprising half — `posted` goes into the
 * books with nobody reviewing it first — is worth stating where the choice is made rather
 * than leaving the first cycle to demonstrate it.
 */
export const MATERIALIZATION_MODE_EXPLANATIONS: Readonly<
  Record<TemplateMaterializationMode, string>
> = {
  draft: 'Each time it runs, you get a draft to review. Nothing posts until you approve it.',
  posted: 'Each time it runs, the entry goes straight into the books with no review.',
};
