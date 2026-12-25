import { describe, expect, it } from 'vitest';
import { checkKey, KEY_WORDS, keyLetters, onThePages, restingSpot } from './passport';
import { PASSPORT_WORDS } from './passportWords';

describe('passport words', () => {
  it('are 2,048 short, plain words that open differently', () => {
    expect(PASSPORT_WORDS).toHaveLength(2048);
    for (const word of PASSPORT_WORDS) expect(word).toMatch(/^[a-z]{3,9}$/);
    expect(new Set(PASSPORT_WORDS.map((word) => word.slice(0, 4))).size).toBe(2048);
    expect(PASSPORT_WORDS.length ** KEY_WORDS).toBe(2 ** 66);
  });

  it('never begin another word, so a key reads the same without spaces', () => {
    const words = new Set(PASSPORT_WORDS);
    for (const word of PASSPORT_WORDS) {
      for (let end = 3; end < word.length; end++) expect(words.has(word.slice(0, end)), word).toBe(false);
    }
  });

  it('never differ by a single changed or missing letter', () => {
    const seen = new Map<string, string>();
    for (const word of PASSPORT_WORDS) {
      for (let i = 0; i < word.length; i++) {
        for (const shape of [`${word.slice(0, i)}_${word.slice(i + 1)}`, `-${word.slice(0, i)}${word.slice(i + 1)}`]) {
          const other = seen.get(shape);
          // Two words that both lost a letter may meet in the middle; they are still two letters apart.
          if (shape.includes('_')) expect(other === undefined || other === word, `${word} and ${other}`).toBe(true);
          seen.set(shape, word);
        }
        expect(PASSPORT_WORDS.includes(word.slice(0, i) + word.slice(i + 1)), word).toBe(false);
      }
    }
  });
});

describe('the passport', () => {
  it('reads a key however it was typed', () => {
    for (const typed of ['Badger-Quartz-Lantern', ' badger  quartz lantern ', '1. BADGER 2. quartz 3. Lantern', 'badgerquartzlantern', 'bádger quartz lantern']) {
      expect(keyLetters(typed)).toBe('badgerquartzlantern');
    }
    expect(keyLetters('PİNK pınk')).toBe('pinkpink');
  });

  it('spots a slip in a key before it is sent', () => {
    const check = (typed: string) => checkKey(typed, PASSPORT_WORDS);
    for (const good of ['walrus quarry lantern pebble otter comet', '1. Walrus 2. Quarry 3. Lantern 4. Pebble 5. Otter 6. Comet', 'WalrusQuarryLanternPebbleOtterComet']) {
      expect(check(good), good).toEqual({ ok: true });
    }
    expect(check('walrus quary lantern pebble otter comet')).toEqual({ ok: false, word: 'quary', meant: 'quarry' });
    expect(check('walrus qwxyz lantern pebble otter comet')).toEqual({ ok: false, word: 'qwxyz', meant: null });
    expect(check('walrus quarry')).toEqual({ ok: false, count: 2 });
    expect(check('')).toEqual({ ok: false, count: 0 });
  });

  it('keeps every sticker on the pages', () => {
    expect(restingSpot(0)).toEqual({ x: 0.75, y: 0.5, tilt: -6 });
    for (let i = 0; i < 400; i++) {
      const spot = restingSpot(i);
      expect(onThePages(spot.x, spot.y)).toEqual({ x: spot.x, y: spot.y });
      expect(Math.abs(spot.tilt)).toBeLessThanOrEqual(10);
    }
    expect(onThePages(-5, 99)).toEqual({ x: 0.1, y: 0.84 });
  });
});
