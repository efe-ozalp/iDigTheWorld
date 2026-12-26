import { LOCALE } from '../i18n';

/**
 * Wall-clock time in an IANA time zone, e.g. "Saturday 9:41 PM", on a 12 or 24
 * hour clock as the visitor's own country has it.
 * Returns null if this browser doesn't know the zone, so callers can fall back.
 */
export function localTimeIn(timeZone: string, at: Date = new Date()): string | null {
  try {
    return new Intl.DateTimeFormat(LOCALE, {
      weekday: 'long',
      hour: 'numeric',
      minute: '2-digit',
      timeZone,
    }).format(at);
  } catch {
    return null;
  }
}
