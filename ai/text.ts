/** Comparing what a model wrote with what the sources say. */

/** One line, no invisible characters, composed accents. */
export const tidy = (text: string): string =>
  text
    .normalize('NFC')
    // Zero-width, direction-changing and "tag" characters can hide words from a reader.
    .replace(/[\u00AD\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]|[\u{E0000}-\u{E007F}]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();

const LETTERS: Record<string, string> = { ß: 'ss', æ: 'ae', œ: 'oe', ø: 'o', đ: 'd', ð: 'd', þ: 'th', ł: 'l', ı: 'i', ħ: 'h', ŋ: 'n', ə: 'a' };

/** Lower case, without accents: "Bogotá" and "BOGOTA" become the same. */
export const fold = (text: string): string =>
  text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[ßæœøđðþłıħŋə]/g, (letter) => LETTERS[letter]);

/** Folded, with everything but letters and digits turned into single spaces. */
export const words = (text: string): string => fold(text).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** For finding a quote: the same words and punctuation, whatever kind of quote marks, dashes and spaces were used. */
export const comparable = (text: string): string =>
  tidy(text)
    .normalize('NFKC')
    .replace(/[‘’‛′`´]/g, "'")
    .replace(/[“”„‟″«»]/g, '"')
    .replace(/[‐‑‒–—―−]/g, '-')
    .replace(/\s*-\s*/g, '-')
    .replace(/\s+/g, ' ')
    .toLowerCase();

/** Every number written in digits, without its thousands separators. */
export function numbersIn(text: string): string[] {
  return (text.match(/\d(?:[\d,.]*\d)?/g) ?? []).map((n) => n.replace(/,(?=\d{3})/g, ''));
}

/** Capitalized words that are not simply the start of a sentence. */
export function namesIn(text: string): string[] {
  const found: string[] = [];
  for (const match of tidy(text).matchAll(/\p{Lu}[\p{L}\p{M}'’-]*/gu)) {
    const before = tidy(text).slice(0, match.index);
    if (/(^|[.!?:]["'”’)]?\s+["'“‘(]?|^["'“‘(])$/.test(before)) continue;
    // A capital inside a word, such as the second one in "McDonald".
    if (/[\p{L}\p{N}]$/u.test(before)) continue;
    found.push(match[0].replace(/['’]s?$/, ''));
  }
  return found.filter((name) => name.length > 1);
}

/** Splits prose into sentences, leaving abbreviations such as "St." and "U.S." alone. */
export function sentencesOf(text: string): string[] {
  return tidy(text)
    .split(/(?<=[.!?]["”’)]?)(?<!\b(?:St|Mt|Mr|Mrs|Dr|Ft|No|vs|c|ca|approx|\p{Lu})\.)\s+(?=["“‘(]?[\p{Lu}\p{N}])/u)
    .filter(Boolean);
}
