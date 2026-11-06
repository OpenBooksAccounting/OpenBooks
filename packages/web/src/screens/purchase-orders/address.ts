/**
 * A vendor's postal address as printed lines: street lines, then "City, ST 99201" on one line
 * (DS-D4), then the country only when it is not the home country — printing "United States" on
 * every domestic vendor is noise.
 */
interface AddressFields {
  readonly addressLine1?: string | null | undefined;
  readonly addressLine2?: string | null | undefined;
  readonly city?: string | null | undefined;
  readonly region?: string | null | undefined;
  readonly postalCode?: string | null | undefined;
  readonly country?: string | null | undefined;
}

const HOME_COUNTRIES: ReadonlySet<string> = new Set(['us', 'usa', 'united states']);

function present(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed === undefined || trimmed === '' ? null : trimmed;
}

export function formatAddress(address: AddressFields | undefined): string[] {
  if (address === undefined) return [];
  const city = present(address.city);
  const regionPostal = [present(address.region), present(address.postalCode)]
    .filter((part): part is string => part !== null)
    .join(' ');
  const cityLine = [city, regionPostal === '' ? null : regionPostal]
    .filter((part): part is string => part !== null)
    .join(', ');
  const country = present(address.country);

  return [
    present(address.addressLine1),
    present(address.addressLine2),
    cityLine === '' ? null : cityLine,
    country !== null && !HOME_COUNTRIES.has(country.toLowerCase()) ? country : null,
  ].filter((line): line is string => line !== null);
}
