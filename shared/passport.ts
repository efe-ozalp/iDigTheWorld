/**
 * What the passport's two sides, browser and server, have to agree on. Pure
 * data and arithmetic: nothing here knows about the page or the database.
 */

/** How close to the passport's edge a sticker's centre may go, as fractions of the open passport. */
export const STICKER_BOUNDS = { minX: 0.1, maxX: 0.9, minY: 0.16, maxY: 0.84 } as const;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** The nearest spot on the two pages where a sticker may lie. */
export const onThePages = (x: number, y: number) => ({
  x: clamp(x, STICKER_BOUNDS.minX, STICKER_BOUNDS.maxX),
  y: clamp(y, STICKER_BOUNDS.minY, STICKER_BOUNDS.maxY),
});

/** A sticker is never tilted further than this, in degrees. */
export const MAX_TILT = 30;

/**
 * Where a new sticker lies until it is moved, given how many are there already.
 * The first goes in the middle of the right-hand page, the next few beside it,
 * and later ones all over both pages, spread so that they rarely hide each other.
 */
export function restingSpot(count: number): { x: number; y: number; tilt: number } {
  if (count === 0) return { x: 0.75, y: 0.5, tilt: -6 };
  // Two steps that never fall into a pattern (Roberts' R2 sequence).
  const across = (0.75 + count * 0.7548776662) % 1;
  const down = (0.5 + count * 0.5698402909) % 1;
  const { x, y } = onThePages(count < 6 ? 0.6 + across * 0.28 : 0.12 + across * 0.76, 0.2 + down * 0.6);
  return { x: round(x), y: round(y), tilt: Math.round(((count * 7) % 21) - 10) };
}
const round = (n: number) => Math.round(n * 10_000) / 10_000;

/**
 * Stickers that are always there to be found, by id. Each day's hidden sticker
 * is not one of these: its id is "daily:" and the day.
 */
export const COLLECTIBLES: Readonly<Record<string, { place: string; image: string }>> = {
  madison: { place: 'Madison', image: '/stickers/madison.png' },
};
export const isCollectible = (id: string): boolean => Object.hasOwn(COLLECTIBLES, id);

/** How many words a passport key has. Each is one of 2,048, so a key is one of 2 to the power 66. */
export const KEY_WORDS = 6;

/**
 * A passport key as its letters alone, so that capitals, spaces, hyphens,
 * numbering and accents typed by an eager keyboard make no difference.
 */
export const keyLetters = (typed: string): string =>
  typed
    .normalize('NFKD')
    .toLowerCase()
    .replace(/ı/g, 'i')
    .replace(/[^a-z]/g, '');

/** How many letters have to change to turn one word into another. */
function lettersApart(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    row = next;
  }
  return row[b.length];
}

export type KeyCheck = { ok: true } | { ok: false; count: number } | { ok: false; word: string; meant: string | null };

/**
 * Looks for slips in a typed key before it is sent, because only a few tries an
 * hour are allowed. It compares with the public word list, so it can say that a
 * word is misspelt but never whether a key is anybody's.
 */
export function checkKey(typed: string, words: readonly string[]): KeyCheck {
  const known = new Set(words);
  let parts = typed.normalize('NFKC').split(/[\s\d.,;:_/|–—-]+/).map(keyLetters).filter(Boolean);
  if (parts.length === 1 && parts[0].length > 9) {
    // Typed without spaces. No word begins another, so there is only one way to take it apart.
    let rest = parts[0];
    const found: string[] = [];
    while (rest) {
      const word = [3, 4, 5, 6, 7, 8, 9].map((length) => rest.slice(0, length)).find((start) => known.has(start));
      if (!word) break;
      found.push(word);
      rest = rest.slice(word.length);
    }
    parts = rest ? [...found, rest] : found;
  }
  const wrong = parts.find((word) => !known.has(word));
  if (wrong) {
    const near = words.map((word) => ({ word, apart: lettersApart(wrong, word) })).sort((a, b) => a.apart - b.apart)[0];
    return { ok: false, word: wrong, meant: near.apart <= 2 ? near.word : null };
  }
  return parts.length === KEY_WORDS ? { ok: true } : { ok: false, count: parts.length };
}
