import type { SourceText } from '../server/modules.js';
import type { Place } from '../shared/types.js';
import { COUNTRIES } from './countries.js';
import { tidy, words } from './text.js';

/**
 * Finds what a daily hint must not say: the place's name, its other names, its
 * region and country, that country's adjectives and capital, and coordinates.
 * This is decided here, in code, and never left to a model.
 */

/** Words that are part of many names. On their own they give nothing away. */
const PLAIN_WORDS = new Set(
  (
    'the and of de del della des der den la las le les los el al da do dos das di du van von zu im am an in on ' +
    'north south east west northern southern eastern western central upper lower middle inner outer great greater little new old ' +
    'city town village county district region province state department prefecture municipality territory governorate oblast parish canton capital metropolitan national autonomous republic federal ' +
    'island islands isle isles bay cape coast gulf lake mount mountain mountains port river valley beach hill hills point sea ocean strait channel basin rock ' +
    'saint sainte san santa santo sant sankt fort united states kingdom community area land country park forest desert plateau plain plains bridge spring springs falls ' +
    'white black red green blue grand high long royal holy first second third'
  ).split(' '),
);

/** Ways a first sentence introduces another name for its subject. */
const ALSO_CALLED =
  /(?:also (?:known|spelled|spelt|written|called|referred to)(?: as)?|formerly(?: known as| called)?|previously(?: known as)?|historically(?: known as)?|officially(?: known as| called)?|commonly(?: known as| called)?|known (?:as|locally as|in \w+ as)|locally(?: known as)?|abbreviated(?: as)?|nicknamed|nickname[sd]? (?:is|are|include)|dubbed|romani[sz]ed(?: as)?|meaning|or simply)[:,]?\s+["“'‘]?((?:the |de |la |el )?\p{Lu}[\p{L}\p{M}'’.-]*(?:\s+(?:(?:de|del|la|las|los|el|of|the|and|y|da|do|di|du)\s+)*\p{Lu}[\p{L}\p{M}'’.-]*){0,5})/gu;

/** Other names for the place that its own article gives near the top. */
export function namesInSources(place: Pick<Place, 'name'>, sources: readonly SourceText[]): string[] {
  const own = words(place.name);
  const found = new Set<string>();
  for (const source of sources) {
    // Only the article about the place itself; "Cuisine of Spain" calls other things by name.
    if (!words(source.title).startsWith(own) && !own.startsWith(words(source.title))) continue;
    const start = tidy(source.body).slice(0, 1200);
    for (const match of start.matchAll(ALSO_CALLED)) found.add(match[1].replace(/[.'’-]+$/, ''));
    // "Bogotá (Spanish: Santafé de Bogotá)", "Aotearoa (Māori: ...)": foreign names in the first brackets.
    const brackets = /\(([^)]{2,200})\)/.exec(start)?.[1] ?? '';
    for (const match of brackets.matchAll(/(?:^|[:;,]\s*)["“]?(\p{Lu}[\p{L}\p{M}'’ -]{2,40})(?=[;,"”[/]|$)/gu)) found.add(match[1].trim());
  }
  return [...found].filter((name) => words(name).length >= 3 && !COUNTRY_LANGUAGES.has(words(name)));
}

/** What stands before a colon in "(Spanish: ...)" is a language, but sometimes stands alone. */
const COUNTRY_LANGUAGES = new Set(['english', 'latin', 'arabic', 'pronunciation', 'local pronunciation']);

export interface Banned {
  /** Searched for anywhere, also inside other words. Folded, with single spaces. */
  anywhere: string[];
  /** Too short for that: these must stand as a word, or start one that is at most three letters longer. */
  asWord: string[];
  /** One or two letters, matched with their capitals: "US", "UK". */
  exact: string[];
}

export function bannedFor(place: Place, sources: readonly SourceText[]): Banned {
  const country = place.countryCode ? COUNTRIES.get(place.countryCode.toUpperCase()) : undefined;
  const phrases = [place.name, place.region ?? '', place.country, place.oceanName ?? '', ...namesInSources(place, sources)];
  if (country) phrases.push(...country.names, ...country.people, ...country.capitals);

  const anywhere = new Set<string>();
  const asWord = new Set<string>();
  const exact = new Set<string>();
  const add = (term: string) => {
    if (term.length >= 4) anywhere.add(term);
    else if (term.length === 3) asWord.add(term);
  };

  for (const phrase of phrases.filter(Boolean)) {
    const whole = words(phrase);
    const parts = whole.split(' ').filter(Boolean);
    if (/^\p{Lu}{1,2}$/u.test(phrase.replace(/\./g, ''))) exact.add(phrase.replace(/\./g, ''));
    // "Bay" or "Reading" is still the place's name when it is the whole of it.
    else if (whole) add(whole);
    if (parts.length > 1) for (const part of parts) if (!PLAIN_WORDS.has(part) && part.length >= 4) add(part);
  }

  // People and things of a town often change its ending: Madrid, Madrileño. So the start of a long name counts too.
  for (const name of [place.name, place.region ?? '']) {
    for (const part of words(name).split(' ')) {
      if (part.length >= 6 && !PLAIN_WORDS.has(part)) anywhere.add(part.slice(0, Math.max(5, Math.ceil(part.length * 0.7))));
    }
  }
  return { anywhere: [...anywhere], asWord: [...asWord], exact: [...exact] };
}

/** Anything that could be read as a position on the map. */
const COORDINATES = [
  /\d\s*°/,
  /°\s*[NSEW]\b/,
  /\d+\.\d{2,}/,
  /\b\d{1,3}(\.\d+)?\s*['′]?\s*[NSEW]\b/,
  /\bdegrees?\s+(\w+\s+)?(north|south|east|west|of latitude|of longitude|latitude|longitude)\b/i,
  /\b(latitude|longitude|meridian|coordinates?|gps)\b/i,
  /\b(\d+|\w+(st|nd|rd|th))\s+parallel\b/i,
];

/** The banned words a hint contains, as they should be named when it is sent back. Empty means it is safe. */
export function leaksIn(text: string, banned: Banned): string[] {
  const spaced = words(text);
  const solid = spaced.replace(/ /g, '');
  const tokens = spaced.split(' ');
  // "M a d r i d" and "M.a.d.r.i.d": runs of single letters read as one word.
  const spelled = spaced.replace(/\b(\p{L})(?: (?=\p{L}\b))/gu, '$1');

  const leaks = banned.anywhere.filter((term) => {
    if (spaced.includes(term) || spelled.includes(term)) return true;
    // Joined or hyphenated: "New-Zealand", "NewZealand", "Mad-rid". Short terms would turn up by chance.
    const joined = term.replace(/ /g, '');
    return joined.length >= 6 && solid.includes(joined);
  });
  leaks.push(...banned.asWord.filter((term) => tokens.some((token) => token.startsWith(term) && token.length <= term.length + 3)));
  leaks.push(...banned.exact.filter((term) => new RegExp(`(^|[^\\p{L}])${[...term].join('\\.?')}(?![\\p{L}])`, 'u').test(text)));
  if (COORDINATES.some((pattern) => pattern.test(text))) leaks.push('coordinates');
  return leaks;
}

/** Everyday words that some names hide in, such as Lima in "climate". The writer is told about them in advance. */
const EVERYDAY = (
  'climate climates animal animals woman women human humans female comparison compared irrigation aroma romantic german formal normal ' +
  'temperate tropical coast coastal mountain mountains island islands river desert forest winter summer autumn spring practical vertical ' +
  'chocolate tomato potato banana elephant panther pepper market festival harbour harbor cathedral fortress palace temple church'
).split(' ');

export const everydayWordsToAvoid = (banned: Banned): string[] => EVERYDAY.filter((word) => leaksIn(word, banned).length > 0);

/** Whether a guess names the place. Getting only its region or country right is what a first hint is for. */
export function guessIsRight(guess: string, place: Place): boolean {
  const said = ` ${words(guess)} `;
  return [place.name, place.oceanName ?? ''].map(words).some((name) => name !== '' && said.includes(` ${name} `));
}
