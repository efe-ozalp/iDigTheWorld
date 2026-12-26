import { cards } from './en/cards';
import { common } from './en/common';
import { daily } from './en/daily';
import { dig } from './en/dig';
import { pages } from './en/pages';
import { passport } from './en/passport';
import { places } from './en/places';
import { platform } from './en/platform';

export { inSentence } from './en/places';
export { DIRECTION, formatNumber, LANGUAGE, LOCALE } from './language';

/**
 * The app's words, by key. English only for now; another language is another
 * folder next to en/ with the same keys. Each area has its own file.
 */
const messages = { ...common, ...pages, ...places, ...dig, ...daily, ...passport, ...cards, ...platform };

export type MessageKey = keyof typeof messages;

/** The text for a key, with {name} style gaps filled in. */
export function t(key: MessageKey, values: Record<string, string | number> = {}): string {
  const text: string = messages[key];
  return text.replace(/\{(\w+)\}/g, (gap, name: string) => (name in values ? String(values[name]) : gap));
}
