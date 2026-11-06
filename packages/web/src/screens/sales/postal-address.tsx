import type { ReactElement } from 'react';

import type { Contact } from './queries';

/**
 * A contact's address as a postal block (DS-D4): street lines, then "City, ST 99201", then
 * the country only when it is not the home country. One shared definition so the desktop
 * card and the compact receipt cannot disagree about which lines exist.
 *
 * The home country is assumed to be the United States (the product's v1 locale); an org
 * setting for it does not exist yet, so the country line is dropped for the common spellings
 * of it rather than guessed at for others.
 */
const HOME_COUNTRY = /^(us|usa|u\.s\.a?\.?|united states( of america)?)$/i;

export function postalLines(contact: Contact | undefined): readonly string[] {
  if (contact === undefined) return [];
  const present = (value: string | null | undefined): value is string =>
    value !== null && value !== undefined && value.trim() !== '';

  const locality = [[contact.city, contact.region].filter(present).join(', '), contact.postalCode]
    .filter(present)
    .join(' ');

  return [
    contact.addressLine1,
    contact.addressLine2,
    locality,
    present(contact.country) && !HOME_COUNTRY.test(contact.country.trim()) ? contact.country : null,
  ].filter(present);
}

export function PostalAddress({
  contact,
}: {
  readonly contact: Contact | undefined;
}): ReactElement | null {
  const lines = postalLines(contact);
  if (lines.length === 0) return null;
  return (
    <address className="flex flex-col text-base not-italic text-text-muted">
      {lines.map((line) => (
        <span key={line}>{line}</span>
      ))}
    </address>
  );
}
