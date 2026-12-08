const SHORT_DATE_FORMATTER = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

const DATE_TIME_FORMATTER = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: true,
  timeZone: "UTC",
});

/**
 * Deterministic UTC date formatting so SSR and client hydration always match.
 */
export function formatShortDate(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return isoString;
  return SHORT_DATE_FORMATTER.format(date);
}

/**
 * Deterministic UTC date-time formatting so SSR and client hydration always match.
 */
export function formatDateTimeUtc(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return isoString;
  return `${DATE_TIME_FORMATTER.format(date)} UTC`;
}
