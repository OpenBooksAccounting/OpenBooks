/**
 * What to tell a person about a capture that failed to extract (P-10).
 *
 * `extractionError` is whatever the provider adapter threw, truncated to fit a column
 * (`failureReason` in the extraction job) — an operator's string, not copy. It is never
 * printed; a few families of it map to plain advice and everything else gets the generic line.
 */
const DISMISS_OR_RETRY = 'Dismiss it, or upload a clearer copy.';

const GENERIC = `Couldn’t read this file. ${DISMISS_OR_RETRY}`;

const KNOWN: readonly { readonly pattern: RegExp; readonly message: string }[] = [
  {
    pattern: /password|encrypt/i,
    message: `This file is password-protected. Upload an unlocked copy.`,
  },
  {
    pattern: /empty|blank|no text|nothing/i,
    message: `Couldn’t find a bill in this file. ${DISMISS_OR_RETRY}`,
  },
  {
    pattern: /too large|size|limit/i,
    message: 'This file is too large to read. Upload a smaller copy.',
  },
  {
    pattern: /timed? ?out|unavailable|rate|overload/i,
    message: 'Reading is busy right now. Dismiss this and upload it again in a few minutes.',
  },
];

export function captureFailureMessage(raw: string | null): string {
  if (raw === null) return GENERIC;
  return KNOWN.find((entry) => entry.pattern.test(raw))?.message ?? GENERIC;
}

/** The accepted formats and size, stated next to the upload control (P-10). */
export const UPLOAD_HINT = 'PDF, PNG or JPEG, up to 10 MB.';
