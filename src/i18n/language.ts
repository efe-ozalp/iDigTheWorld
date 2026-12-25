/**
 * The language the app is written in, and how this visitor writes numbers and
 * times. A visitor from Germany reads English here, but still sees 12.742 km
 * and a 24-hour clock.
 */
export const LANGUAGE = 'en';
export const DIRECTION: 'ltr' | 'rtl' = 'ltr';

export function localeFor(wanted: readonly string[]): string {
  for (const tag of wanted) {
    try {
      const locale = new Intl.Locale(tag);
      if (locale.language === LANGUAGE) return tag;
      const { region } = locale.maximize();
      if (region) return `${LANGUAGE}-${region}`;
    } catch {
      // Not a language tag this browser understands.
    }
  }
  return LANGUAGE;
}

/** Always in the app's own language, so that no German weekday turns up in an English sentence. */
export const LOCALE = localeFor(typeof navigator === 'undefined' ? [] : (navigator.languages ?? [navigator.language]));

const numbers = new Map<number, Intl.NumberFormat>();

/** A number as this visitor writes it, with a fixed count of decimals. */
export function formatNumber(value: number, digits = 0): string {
  let format = numbers.get(digits);
  if (!format) {
    format = new Intl.NumberFormat(LOCALE, { minimumFractionDigits: digits, maximumFractionDigits: digits });
    numbers.set(digits, format);
  }
  return format.format(value);
}
