import type { Ten99BoxCode, Ten99FormType, Ten99RunStatus } from '@openbooks/shared-types';

import type { PillTone } from '../components';

/**
 * Plain-language labels for the 1099 wire enums (DS-D5, DS-X). A run only ever moves to
 * `submitted` when someone marks it filed by hand (D-228-6), so the pill says "Filed".
 */
export const RUN_STATUS_TONE: Readonly<Record<Ten99RunStatus, PillTone>> = {
  draft: 'neutral',
  generated: 'accent',
  submitted: 'accent',
  accepted: 'positive',
  rejected: 'negative',
};

export const RUN_STATUS_LABEL: Readonly<Record<Ten99RunStatus, string>> = {
  draft: 'Draft',
  generated: 'Ready to file',
  submitted: 'Filed',
  accepted: 'Accepted',
  rejected: 'Rejected',
};

/** `efileProvider` is a provider key; `manual` is "you filed it yourself". */
export const EFILE_PROVIDER_LABEL: Readonly<Record<string, string>> = {
  manual: 'by hand',
};

export const FORM_TYPE_LABEL: Readonly<Record<Ten99FormType, string>> = {
  '1099_nec': '1099-NEC',
  '1099_misc': '1099-MISC',
};

export const BOX_CODE_LABEL: Readonly<Record<Ten99BoxCode, string>> = {
  nec_1: 'Box 1 (nonemployee pay)',
  misc_1: 'Box 1 (rents)',
  misc_3: 'Box 3 (other income)',
};
