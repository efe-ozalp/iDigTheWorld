import { sticker as defaults } from '../../config/sticker.js';
import type { Day } from '../../shared/contracts.js';
import type { Candidate } from '../modules.js';

/**
 * Choosing where a day's sticker hides. Nothing here is ever worked out from
 * the date: every choice comes from the platform's cryptographic random
 * numbers, so knowing this code does not help anyone guess tomorrow's place.
 */

export type Rules = {
  noRepeatDays: number;
  regionGapDays: number;
  oceanShare: number;
  continentWeights: Readonly<Record<Candidate['continent'], number>>;
  minQuality: number;
  excludeCountries: readonly string[];
  excludePlaces: readonly string[];
};

/** A day that already has a place, before or after the one being filled. */
export interface Used {
  day: Day;
  placeId: string;
  /** Empty for a pick that was skipped: its place is spent, its region is not. */
  subregion: string;
}

/** The rules as they stood when a place was found. */
export interface Applied {
  /** What had to give, in words, for the admin preview. */
  relaxed: string;
  /** No other pick in the same subregion this many days either side. */
  regionGapDays: number;
  /** The same place is not used again this many days either side. */
  noRepeatDays: number;
  minQuality: number;
}

export interface Choice extends Applied {
  candidate: Candidate;
  /** How many places were allowed under these rules. */
  pool: number;
}

/** A random number from 0 up to, but not including, 1. */
export type Random = () => number;

export const secureRandom: Random = () => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;

const DAY_MS = 86_400_000;
const daysApart = (a: Day, b: Day) => Math.abs(Date.parse(a) - Date.parse(b)) / DAY_MS;

/**
 * What gives first when the pool is too small. Each step keeps everything the
 * step before it gave up:
 *
 *   1. every rule holds
 *   2. the gap between two stickers in one region is halved
 *   3. regions may follow each other
 *   4. places with thinner articles are allowed, down to half the usual mark
 *   5. any quality
 *   6. a place may come back, the one unused for longest first
 *
 * Variety goes before quality, because a thin article makes poor hints and a
 * dull page. Repeats go last: a second sticker of the same place is the one
 * thing a collector would mind. The two exclusion lists never give. The share
 * of ocean days is a chance, not a rule, so it is not a step: when the kind of
 * place that was drawn has nothing to offer, the other kind is used.
 */
function ladder(rules: Rules): Applied[] {
  const steps: Applied[] = [
    {
      relaxed: 'nothing',
      regionGapDays: rules.regionGapDays,
      noRepeatDays: rules.noRepeatDays,
      minQuality: rules.minQuality,
    },
  ];
  const give = (relaxed: string, change: Partial<Applied>) => steps.push({ ...steps.at(-1)!, relaxed, ...change });
  give('half the gap between regions', { regionGapDays: Math.floor(rules.regionGapDays / 2) });
  give('the gap between regions', { regionGapDays: 0 });
  give('half the quality mark', { minQuality: rules.minQuality / 2 });
  give('the quality mark', { minQuality: 0 });
  return steps;
}

/** Draws one entry, each with a chance in proportion to its weight. */
function draw<T>(entries: readonly T[], weightOf: (entry: T) => number, random: Random): T {
  const weights = entries.map((entry) => Math.max(0, weightOf(entry)));
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  // Every weight zero: they are all equally (un)likely.
  if (total === 0) return entries[Math.floor(random() * entries.length)];
  let left = random() * total;
  for (let i = 0; i < entries.length; i++) {
    left -= weights[i];
    if (left < 0) return entries[i];
  }
  return entries.findLast((_, i) => weights[i] > 0)!;
}

/** Continents first, by their weights, so a continent with many good articles does not win every day. Then quality. */
function drawPlace(pool: readonly Candidate[], ocean: boolean, rules: Rules, random: Random): Candidate {
  // The sea belongs to no continent.
  if (ocean) return draw(pool, (place) => place.quality, random);
  const continents = [...new Set(pool.map((place) => place.continent))].sort();
  const continent = draw(continents, (code) => rules.continentWeights[code] ?? 0, random);
  return draw(
    pool.filter((place) => place.continent === continent),
    (place) => place.quality,
    random,
  );
}

/**
 * Chooses a place for one day, or null when there is nothing left to choose
 * from. `tried` are places that turned out not to work for this day, such as
 * one no safe hints could be written for.
 */
export function choosePlace(
  day: Day,
  candidates: readonly Candidate[],
  used: readonly Used[],
  options: { rules?: Rules; random?: Random; tried?: ReadonlySet<string> } = {},
): Choice | null {
  const { rules = defaults, random = secureRandom, tried = new Set() } = options;

  /** Days from this one to the nearest use of each place and region. */
  const placeGap = new Map<string, number>();
  const regionGap = new Map<string, number>();
  for (const other of used) {
    const gap = daysApart(day, other.day);
    placeGap.set(other.placeId, Math.min(gap, placeGap.get(other.placeId) ?? Infinity));
    if (other.subregion) regionGap.set(other.subregion, Math.min(gap, regionGap.get(other.subregion) ?? Infinity));
  }
  const gapOf = (place: Candidate) => placeGap.get(place.placeId) ?? Infinity;

  const allowed = candidates.filter(
    (place) =>
      !tried.has(place.placeId) &&
      // Skipped by an admin for this very day.
      gapOf(place) > 0 &&
      // Land without a country is land that more than one claims.
      (place.isOcean || place.country !== '') &&
      !rules.excludePlaces.includes(place.placeId) &&
      !rules.excludePlaces.includes(place.name) &&
      !rules.excludeCountries.includes(place.country),
  );
  if (allowed.length === 0) return null;

  const wantOcean = random() < rules.oceanShare;
  const steps = ladder(rules);
  for (const step of steps) {
    const pool = allowed.filter(
      (place) =>
        place.quality >= step.minQuality &&
        gapOf(place) > step.noRepeatDays &&
        (regionGap.get(place.subregion) ?? Infinity) > step.regionGapDays,
    );
    const kinds = [pool.filter((place) => place.isOcean === wantOcean), pool.filter((place) => place.isOcean !== wantOcean)];
    const kind = kinds.find((places) => places.length > 0);
    if (kind) return { ...step, candidate: drawPlace(kind, kind[0].isOcean, rules, random), pool: kind.length };
  }

  // Everything has been used lately. Bring back the place that has rested longest.
  const longest = Math.max(...allowed.map(gapOf));
  const rested = allowed.filter((place) => gapOf(place) === longest);
  return {
    ...steps.at(-1)!,
    relaxed: 'repeats',
    noRepeatDays: Math.min(longest - 1, rules.noRepeatDays),
    candidate: draw(rested, (place) => place.quality, random),
    pool: rested.length,
  };
}
