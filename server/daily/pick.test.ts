import { describe, expect, it } from 'vitest';
import { sticker as config } from '../../config/sticker.js';
import { addDays } from '../http.js';
import type { Candidate } from '../modules.js';
import { COUNTRIES } from '../places/countries.js';
import { choosePlace, secureRandom, type Rules, type Used } from './pick.js';

const CONTINENTS: Record<Candidate['continent'], string[]> = {
  AF: ['Northern Africa', 'Western Africa', 'Middle Africa', 'Eastern Africa', 'Southern Africa'],
  AN: ['Antarctica'],
  AS: ['Eastern Asia', 'South-eastern Asia', 'Southern Asia', 'Central Asia', 'Western Asia'],
  EU: ['Northern Europe', 'Western Europe', 'Southern Europe', 'Eastern Europe'],
  NA: ['Northern America', 'Central America', 'Caribbean'],
  OC: ['Australia and New Zealand', 'Melanesia', 'Micronesia', 'Polynesia'],
  SA: ['South America'],
};

const place = (id: string, over: Partial<Candidate> = {}): Candidate => ({
  placeId: id,
  name: `Place ${id}`,
  country: 'Somewhere',
  continent: 'EU',
  subregion: 'Northern Europe',
  isOcean: false,
  quality: 80,
  lat: 0,
  lon: 0,
  ...over,
});

/** A pool of the size the real one should be, with far more good articles about Europe than anywhere else. */
function world(): Candidate[] {
  const pool: Candidate[] = [];
  for (const [continent, regions] of Object.entries(CONTINENTS)) {
    const each = continent === 'EU' ? 90 : continent === 'AN' ? 4 : 24;
    for (const subregion of regions) {
      for (let i = 0; i < each; i++) {
        pool.push(place(`${subregion}-${i}`, { continent: continent as Candidate['continent'], subregion, quality: 40 + ((i * 7) % 60) }));
      }
    }
  }
  for (let i = 0; i < 40; i++) pool.push(place(`sea-${i}`, { isOcean: true, subregion: `Ocean ${i % 8}`, quality: 60 + i }));
  return pool;
}

function simulate(days: number, pool: readonly Candidate[], rules?: Rules) {
  const picks: (Used & { place: Candidate; relaxed: string })[] = [];
  for (let i = 0; i < days; i++) {
    const day = addDays('2026-01-01', i);
    const choice = choosePlace(day, pool, picks, { rules });
    expect(choice, `day ${i} was left empty`).not.toBeNull();
    const { candidate, relaxed } = choice!;
    picks.push({ day, placeId: candidate.placeId, subregion: candidate.subregion, place: candidate, relaxed });
  }
  return picks;
}

describe('a simulated year', () => {
  const pool = world();
  const picks = simulate(365, pool);

  it('never repeats a place within the limit, and keeps regions apart', () => {
    picks.forEach((pick, i) => {
      expect(pick.relaxed).toBe('nothing');
      expect(pick.place.quality).toBeGreaterThanOrEqual(config.minQuality);
      const before = (days: number) => picks.slice(Math.max(0, i - days), i);
      expect(before(config.noRepeatDays).map((other) => other.placeId)).not.toContain(pick.placeId);
      expect(before(config.regionGapDays).map((other) => other.subregion)).not.toContain(pick.subregion);
    });
  });

  it('spreads over the continents, however many articles each has', () => {
    const share = (code: string) => picks.filter((pick) => !pick.place.isOcean && pick.place.continent === code).length / 365;
    // Europe holds nearly half the pool but gets no more than its weight allows.
    expect(share('EU')).toBeLessThan(0.3);
    for (const code of ['AF', 'AS', 'EU', 'NA', 'OC']) expect(share(code)).toBeGreaterThan(0.07);
    expect(share('AN')).toBeLessThan(0.08);
    expect(new Set(picks.map((pick) => pick.subregion)).size).toBeGreaterThan(20);
  });

  it('has about the planned share of ocean days', () => {
    const oceans = picks.filter((pick) => pick.place.isOcean).length / 365;
    // Five standard deviations either side, so this fails about once in a million runs.
    const slack = 5 * Math.sqrt((config.oceanShare * (1 - config.oceanShare)) / 365);
    expect(oceans).toBeGreaterThan(config.oceanShare - slack);
    expect(oceans).toBeLessThan(config.oceanShare + slack);
  });

  it('comes out differently every time', () => {
    expect(simulate(20, pool).map((pick) => pick.placeId)).not.toEqual(picks.slice(0, 20).map((pick) => pick.placeId));
  });
});

describe('a pool that is too small', () => {
  const day = '2026-06-15';
  const used = (placeId: string, daysAgo: number, subregion = 'Northern Europe'): Used => ({ day: addDays(day, -daysAgo), placeId, subregion });

  it('gives up its rules in order: region gap, then quality, then repeats', () => {
    const near = place('near');
    const poor = place('poor', { subregion: 'Polynesia', quality: 35 });
    const worst = place('worst', { subregion: 'Melanesia', quality: 5 });
    // Its region was used five days ago: too soon for the full gap, fine for half of it.
    expect(choosePlace(day, [near, poor], [used('x', 5)])).toMatchObject({ candidate: near, relaxed: 'half the gap between regions' });
    expect(choosePlace(day, [near, poor], [used('x', 1)])).toMatchObject({ candidate: near, relaxed: 'the gap between regions' });
    expect(choosePlace(day, [near, poor], [used('near', 30)])).toMatchObject({ candidate: poor, relaxed: 'half the quality mark' });
    expect(choosePlace(day, [near, worst], [used('near', 30)])).toMatchObject({ candidate: worst, relaxed: 'the quality mark' });
    expect(choosePlace(day, [near, poor], [used('near', 30), used('poor', 10)])).toMatchObject({ candidate: near, relaxed: 'repeats' });
  });

  it('looks at the days ahead as well as the days behind', () => {
    const [a, b] = [place('a'), place('b', { subregion: 'Polynesia' })];
    const ahead: Used = { day: addDays(day, 3), placeId: 'a', subregion: 'Northern Europe' };
    for (let i = 0; i < 20; i++) expect(choosePlace(day, [a, b], [ahead])!.candidate).toBe(b);
  });

  it('fills a year from the seven fixtures without ever leaving a day empty', () => {
    const seven = Array.from({ length: 7 }, (_, i) => place(String(i), { subregion: `Region ${i % 3}` }));
    const picks = simulate(365, seven);
    // With seven places the longest rest possible is six days, and it is always taken.
    picks.forEach((pick, i) => expect(picks.slice(Math.max(0, i - 6), i).map((other) => other.placeId)).not.toContain(pick.placeId));
  });

  it('falls back from sea to land and from land to sea', () => {
    const sea = place('sea', { isOcean: true });
    const land = place('land');
    expect(choosePlace(day, [land], [], { rules: { ...config, oceanShare: 1 } })!.candidate).toBe(land);
    expect(choosePlace(day, [sea], [], { rules: { ...config, oceanShare: 0 } })!.candidate).toBe(sea);
  });

  it('never gives up the exclusion lists, or offers a place skipped for that day', () => {
    const only = [place('a', { country: 'Nowhere' }), place('b'), place('c', { name: 'Avoid' })];
    const rules = { ...config, excludeCountries: ['Nowhere'], excludePlaces: ['b', 'Avoid'] };
    expect(choosePlace(day, only, [], { rules })).toBeNull();
    expect(choosePlace(day, [place('a')], [{ day, placeId: 'a', subregion: '' }])).toBeNull();
    expect(choosePlace(day, [place('a')], [], { tried: new Set(['a']) })).toBeNull();
    expect(choosePlace(day, [], [])).toBeNull();
  });
});

describe('places at war', () => {
  const listed = new Set(Object.values(COUNTRIES).map(([name]) => name));

  it('are spelled as the gazetteer spells them, or they would not be left out', () => {
    expect(config.excludeCountries.filter((name) => !listed.has(name))).toEqual([]);
  });

  it('are never picked, and neither is land that more than one country claims', () => {
    const day = '2026-12-28';
    for (const country of [...config.excludeCountries, '']) expect(choosePlace(day, [place('a', { country })], []), country).toBeNull();
    // Open water has no country either, and is fine.
    expect(choosePlace(day, [place('sea', { country: '', isOcean: true })], [])).not.toBeNull();
  });
});

describe('secureRandom', () => {
  it('stays between 0 and 1', () => {
    for (let i = 0; i < 1000; i++) {
      const n = secureRandom();
      expect(n).toBeGreaterThanOrEqual(0);
      expect(n).toBeLessThan(1);
    }
  });
});
