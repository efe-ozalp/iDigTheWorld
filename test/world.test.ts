import { describe, expect, it, vi, afterEach } from 'vitest';
import points from '../data/points.txt?raw';
import { candidates } from '../server/candidates.js';
import { places } from '../server/places.js';
import { refreshCandidates } from '../server/places/candidatesJob.js';
import { shoresNear } from '../server/places/coast.js';
import { compose, tokensIn } from '../server/places/sources.js';
import marine from '../src/data/marine.json';
import { MOCK_DIGS } from '../src/data/mock.js';
import { seaPlaceId } from '../src/lib/ocean.js';
import { upstream } from '../server/upstream.js';
import { testCtx, testEnv, Visitor } from './helpers.js';

const POINTS = points
  .split('\n')
  .filter((line) => line.trim() && !line.startsWith('#'))
  .map((line) => {
    const [point, name, country, zone] = line.split(' | ');
    const [lat, lon] = point.split(' ').map(Number);
    return { lat, lon, name, country: country === '-' ? '' : country, zone };
  });

const quick = { wait: false };

describe('every point on Earth has a name', () => {
  it.each(POINTS)('$lat $lon is $name', async ({ lat, lon, name, country, zone }) => {
    const { place } = await places.at({ lat, lon }, testCtx(), quick);
    expect(place.placeId!.startsWith('gn:') ? place.name : place.placeId).toBe(name);
    expect(place.country).toBe(country);
    expect(place.timeZone).toBe(zone);
    // Whatever the zone is called, a browser must be able to show its time.
    expect(() => new Intl.DateTimeFormat('en', { timeZone: place.timeZone })).not.toThrow();
  });

  it('answers a grid over the whole globe', async () => {
    const seen = new Set<string>();
    for (let lat = -90; lat <= 90; lat += 15) {
      for (let lon = -180; lon <= 180; lon += 20) {
        const { place } = await places.at({ lat, lon }, testCtx(), quick);
        expect(place.name, `${lat} ${lon}`).not.toBe('');
        seen.add(place.placeId!);
      }
    }
    expect(seen.size).toBeGreaterThan(60);
  });

  it('remembers a town, so that its id means something later', async () => {
    const { place } = await places.at({ lat: 48.8566, lon: 2.3522 }, testCtx(), quick);
    expect(await places.byId(place.placeId!, testCtx())).toMatchObject({ name: 'Paris', countryCode: 'FR' });
    const many = await places.many([place.placeId!, 'land:FR', 'gn:1'], testCtx());
    expect([...many.keys()].sort()).toEqual([place.placeId, 'land:FR'].sort());
    expect(await places.byId('gn:1', testCtx())).toBeNull();
    expect(await places.many([], testCtx())).toEqual(new Map());
  });

  it('puts a sea or a region where the explorer is, and a town where the town is', async () => {
    expect((await places.at({ lat: -30, lon: 80 }, testCtx(), quick)).place).toMatchObject({ lat: -30, lon: 80, isOcean: true });
    expect((await places.at({ lat: 40.45, lon: -3.65 }, testCtx(), quick)).place).toMatchObject({ lat: 40.4165 });
  });
});

describe('names that need care', () => {
  const at = async (lat: number, lon: number) => (await places.at({ lat, lon }, testCtx(), quick)).place;

  it.each([
    ['the Golan Heights', 33.0, 35.75],
    ['Majdal Shams', 33.27, 35.77],
    ['the Old City of Jerusalem', 31.7767, 35.2342],
    ['Aksai Chin in the west', 35.3, 78.5],
    ['Aksai Chin in the north', 35.8, 79.4],
    ['the Paracel Islands', 16.83, 112.33],
    ['the Spratly Islands', 10.73, 115.82],
  ])('%s has no country', async (_, lat, lon) => {
    const place = await at(lat, lon);
    expect(place).toMatchObject({ country: '', region: '' });
    expect(place.countryCode).toBeUndefined();
  });

  it('leaves their neighbours as they are', async () => {
    expect(await at(33.2073, 35.57)).toMatchObject({ country: 'Israel' });
    expect(await at(33.5138, 36.2765)).toMatchObject({ country: 'Syria' });
    expect(await at(31.769, 35.2163)).toMatchObject({ name: 'Jerusalem', country: 'Israel' });
    expect(await at(36.8, 79.5)).toMatchObject({ country: 'China' });
  });

  it('keeps a disputed town without its country when it is asked for by id', async () => {
    const { placeId } = await at(33.27, 35.77);
    expect(await places.byId(placeId!, testCtx())).toMatchObject({ name: 'Majdal Shams', country: '', region: '' });
    expect((await places.many([placeId!], testCtx())).get(placeId!)).toMatchObject({ country: '' });
  });

  it('says what an area is when its name alone means something else', async () => {
    expect(await at(22.2, 34.8)).toMatchObject({ name: 'Red Sea Governorate', country: 'Egypt' });
    const ids = ['land:SD-RS', 'land:SD-NB', 'land:KE-200', 'land:FJ-E', 'land:GH-CP', 'land:NZ-BOP', 'land:US-WI'];
    const found = await places.many(ids, testCtx());
    expect(ids.map((id) => found.get(id)?.name)).toEqual([
      'Red Sea State', 'Blue Nile State', 'Central Province', 'Eastern Division', 'Central Region', 'Bay of Plenty Region', 'Wisconsin',
    ]);
    // No area is left that goes by the name of a sea or of a mere direction.
    const { results } = await testEnv.CONTENT.prepare(
      `SELECT place_id FROM places WHERE place_id LIKE 'land:%-%' AND region = '' AND name <> country
          AND (name IN (SELECT name FROM places WHERE is_ocean = 1) OR name IN ('North', 'South', 'East', 'West', 'Northern', 'Southern', 'Eastern', 'Western', 'Central', 'Centre'))`,
    ).all<{ place_id: string }>();
    expect(results.length).toBeGreaterThan(20);
    for (const { place_id } of results) expect((await places.byId(place_id, testCtx()))!.name).toMatch(/ (Region|Province|State|District|Governorate|Division|Department)$/);
  });

  it('uses the names people there use, and still knows the old ones', async () => {
    await testEnv.CONTENT.prepare(
      "INSERT INTO places (place_id, name, region, country, cc, is_ocean, lat, lon, tz) VALUES ('gn:8640375', 'Ayers Rock', 'Northern Territory', 'Australia', 'AU', 0, -25.3569, 131.0608, 'Australia/Darwin')",
    ).run();
    expect(await places.byId('gn:8640375', testCtx())).toMatchObject({ name: 'Uluru', country: 'Australia' });
    expect(await places.aliases('gn:8640375', testCtx())).toEqual(expect.arrayContaining(['Uluru', 'Ayers Rock']));
  });
});

describe('the places bundled with the app', () => {
  const bundled = MOCK_DIGS.flatMap((dig) => [dig.origin, dig.destination]);

  it.each(bundled.map((place) => [place.name, place] as const))('%s has the id the server gives it', async (name, place) => {
    // Known from the start, without anybody having been there.
    expect(await places.byId(place.placeId!, testCtx())).toMatchObject({ name, isOcean: place.isOcean });
    expect((await places.at(place, testCtx(), quick)).place.placeId).toBe(place.placeId);
  });

  it('has a server id for every sea the browser can name by itself', async () => {
    const ids = [...new Set((marine as { name: string }[]).map((sea) => seaPlaceId(sea.name)))];
    const known = new Set<string>();
    for (let i = 0; i < ids.length; i += 100) for (const id of (await places.many(ids.slice(i, i + 100), testCtx())).keys()) known.add(id);
    expect(ids.filter((id) => !known.has(id))).toEqual([]);
  });
});

describe('the nearest coast', () => {
  it.each([
    // Its nearest land is Amsterdam Island, not Australia.
    ['the Indian Ocean', -30, 80, 800, 1000],
    ['the English Channel', 50.2, -0.5, 20, 90],
    ['the date line', -18, 180, 0, 120],
    ['Point Nemo', -48.876, -123.393, 2000, 3000],
    ['the North Pole', 90, 0, 500, 900],
    ['Lake Victoria', -1, 33, 20, 160],
  ])('from %s', async (_, lat, lon, least, most) => {
    const coast = await places.nearestCoast({ lat, lon }, testCtx(), { wait: false });
    expect(coast!.place.isOcean).toBe(false);
    expect(coast!.distanceKm).toBeGreaterThanOrEqual(least);
    expect(coast!.distanceKm).toBeLessThanOrEqual(most);
  });

  it('is nothing on dry land', async () => {
    expect(await places.nearestCoast({ lat: 40.4165, lon: -3.7026 }, testCtx())).toBeNull();
    expect(await places.nearestCoast({ lat: -24.5, lon: 125 }, testCtx())).toBeNull();
  });

  it('lists landings nearest first', () => {
    const shores = shoresNear({ lat: 0, lon: -30 });
    expect(shores).toHaveLength(12);
    expect(shores.map((s) => s.km)).toEqual(shores.map((s) => s.km).sort((a, b) => a - b));
  });
});

/** Answers for Wikimedia, by a word in the address. Anything else gets no answer, as in a real outage. */
function wikimedia(answers: Record<string, unknown>) {
  const asked: string[] = [];
  vi.spyOn(upstream, 'fetchJson').mockImplementation(async (address) => {
    const url = decodeURIComponent(address);
    asked.push(url);
    const hit = Object.entries(answers).find(([words]) => words.split(' ').every((word) => url.includes(word)));
    return hit ? hit[1] : null;
  });
  return asked;
}
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const TROMSO = { lat: 69.6489, lon: 18.9551 };
const article = {
  pageid: 30895,
  title: 'Tromsø',
  extract:
    'Tromsø is a city in northern Norway. It lies on an island. The city is far north of the Arctic Circle. It is warmer than other places as far north. Its cathedral is made of wood.',
  pageimage: 'Harbour.jpg',
  fullurl: 'https://en.wikipedia.org/wiki/Troms%C3%B8',
  lastrevid: 7,
  pageprops: { wikibase_item: 'Q26087' },
  coordinates: [TROMSO],
};
const picture = (title: string, licence: string) => ({
  title: `File:${title}`,
  // What Commons itself says of its own files.
  imagerepository: 'local',
  imageinfo: [
    {
      url: `https://upload.wikimedia.org/${title}`,
      thumburl: `https://upload.wikimedia.org/thumb/${title}`,
      width: 3000,
      height: 2000,
      mime: 'image/jpeg',
      descriptionurl: `https://commons.wikimedia.org/wiki/File:${title}`,
      extmetadata: { LicenseShortName: { value: licence }, License: { value: licence.toLowerCase().replaceAll(' ', '-') }, Artist: { value: 'A. Photographer' } },
    },
  ],
});
const pages = (...list: unknown[]) => ({ query: { pages: list } });

describe('words and pictures', () => {
  it('are fetched once, then kept', async () => {
    const asked = wikimedia({ exintro: pages(article), 'generator=images': pages(picture('Harbour.jpg', 'CC BY-SA 4.0')) });
    const first = await places.at(TROMSO, testCtx());
    expect(first.thin).toBe(false);
    expect(first.place).toMatchObject({ name: 'Tromsø', summaryUrl: article.fullurl, photoPageUrl: 'https://commons.wikimedia.org/wiki/File:Harbour.jpg' });
    expect(first.place.photoCredit).toContain('A. Photographer');
    expect(first.facts.length).toBeGreaterThan(0);
    const count = asked.length;
    expect(await places.at(TROMSO, testCtx())).toEqual(first);
    expect(asked).toHaveLength(count);
    // Sixty days later they are asked for again, while the visitor gets what is there.
    expect(await places.at(TROMSO, testCtx(new Date(Date.now() + 70 * 86_400_000)))).toEqual(first);
    await vi.waitFor(() => expect(asked.length).toBeGreaterThan(count));
  });

  it('never show a picture that is not free', async () => {
    const spot = { lat: 67.28, lon: 14.405 };
    wikimedia({
      exintro: pages({ ...article, title: 'Bodø', pageimage: 'Town.jpg', coordinates: [spot] }),
      'generator=images': pages(picture('Town.jpg', 'Fair use')),
      'commons generator': pages(picture('Bodø harbour.jpg', 'CC BY-NC 2.0')),
    });
    const { place } = await places.at(spot, testCtx());
    expect(place.summary).not.toBe('');
    expect(place.photoUrl).toBe('');
  });

  it('say so when Wikimedia does not answer, and are not kept', async () => {
    wikimedia({});
    const { place, thin } = await places.at({ lat: 59.9139, lon: 10.7522 }, testCtx());
    expect(thin).toBe(true);
    expect(place.name).toBe('Oslo');
    const row = await testEnv.CONTENT.prepare('SELECT details, fetched_at FROM places WHERE place_id = ?1').bind(place.placeId).first();
    expect(row).toEqual({ details: null, fetched_at: null });
  });

  it('are thin while the picture could not be asked for, and are looked for again soon', async () => {
    const spot = { lat: 69.6489, lon: 18.9551 };
    await testEnv.CONTENT.prepare("UPDATE places SET details = NULL, fetched_at = NULL, trying_until = NULL, rest_until = NULL WHERE name = 'Tromsø'").run();
    // The words come, and then the queue is full.
    // Work that earlier tests left running may still ask about other places.
    const aboutTromso = (asked: string[]) => asked.filter((url) => /30895|Troms/.test(url));
    const first = wikimedia({ exintro: pages(article) });
    const early = await places.at(spot, testCtx());
    expect(aboutTromso(first)).not.toEqual([]);
    expect(early).toMatchObject({ thin: true, place: { photoUrl: '' } });
    expect(early.place.summary).not.toBe('');
    // Still thin for whoever comes next, without another try.
    const asked = wikimedia({ exintro: pages(article), 'generator=images': pages(picture('Harbour.jpg', 'CC BY-SA 4.0')) });
    expect((await places.at(spot, testCtx())).thin).toBe(true);
    expect(aboutTromso(asked)).toEqual([]);
    // Eleven minutes later it is made good.
    const later = testCtx(new Date(Date.now() + 11 * 60_000));
    await places.at(spot, later);
    await vi.waitFor(async () => expect(await places.at(spot, later)).toMatchObject({ thin: false, place: { photoPageUrl: expect.stringContaining('Harbour') } }));
  });

  it('keep nobody waiting for an attempt that is over, even with the clock stopped', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const asked = vi.spyOn(upstream, 'fetchJson').mockResolvedValue(null);
    const spot = { lat: 63.4305, lon: 10.3951 };
    expect((await places.at(spot, testCtx())).thin).toBe(true);
    const count = asked.mock.calls.length;
    // Waiting for somebody else's attempt means looking every 400 ms. Nobody may start that.
    const timers = vi.spyOn(globalThis, 'setTimeout');
    for (let i = 0; i < 2; i++) expect(await places.at(spot, testCtx())).toMatchObject({ thin: true, place: { name: 'Trondheim' } });
    expect(timers.mock.calls.filter(([, ms]) => ms === 400)).toEqual([]);
    timers.mockRestore();
    expect(asked).toHaveBeenCalledTimes(count);
    // Two at once: the second stops waiting when the first gives up.
    vi.setSystemTime(Date.now() + 60_000);
    const both = await Promise.all([places.at(spot, testCtx()), places.at(spot, testCtx())]);
    expect(both.map((answer) => answer.thin)).toEqual([true, true]);
    expect(asked.mock.calls.length).toBeGreaterThan(count);
  });

  it('are cached for a minute while thin, and for a day when complete', async () => {
    const visitor = new Visitor();
    wikimedia({});
    expect((await visitor.get('/api/place?lat=60.39&lon=5.32')).headers.get('Cache-Control')).toBe('public, max-age=60');
    expect((await visitor.get('/api/place?lat=40.4&lon=-3.7')).headers.get('Cache-Control')).toBe('public, max-age=86400');
  });
});

describe('the weekly look at the sticker candidates', () => {
  const list = async () => (await candidates.list(testCtx())).map((c) => c.placeId).sort();
  const row = (id: string) => testEnv.CONTENT.prepare('SELECT photo_url, checked_at FROM candidates WHERE place_id = ?1').bind(id).first();
  const give = (id: string, title: string) =>
    testEnv.CONTENT.prepare('UPDATE candidates SET photo_page_url = ?2, checked_at = 0 WHERE place_id = ?1')
      .bind(id, `https://commons.wikimedia.org/wiki/File:${title}`)
      .run();

  it('knows its places', async () => {
    expect(await candidates.list(testCtx())).toContainEqual(
      expect.objectContaining({ placeId: 'gn:3117735', name: 'Madrid', country: 'Spain', subregion: 'Southern Europe', isOcean: false, quality: 80 }),
    );
  });

  it('changes nothing while Wikimedia is out of reach', async () => {
    const before = await list();
    wikimedia({});
    await refreshCandidates(testCtx());
    expect(await list()).toEqual(before);
    expect(await row('gn:3117735')).toMatchObject({ checked_at: 0 });
  });

  it('replaces a photo that has gone, and drops a place that has none left', async () => {
    for (const { placeId } of await candidates.list(testCtx())) await give(placeId, 'Good_town.jpg');
    await give('gn:3117735', 'Gone.jpg');
    await give('gn:1850147', 'Sold.jpg');
    wikimedia({
      'commons titles=File': pages(picture('Good town.jpg', 'CC BY 4.0'), { title: 'File:Gone.jpg', missing: true }, picture('Sold.jpg', 'CC BY-NC 4.0')),
      'exintro Madrid': pages({ ...article, title: 'Madrid', pageimage: 'New.jpg', coordinates: [{ lat: 40.4165, lon: -3.7026 }] }),
      'generator=images': pages(picture('New.jpg', 'CC0')),
      exintro: {},
      commons: {},
    });
    await refreshCandidates(testCtx('2027-01-03T03:00:00Z'));
    expect(await row('gn:3117735')).toEqual({ photo_url: 'https://upload.wikimedia.org/thumb/New.jpg', checked_at: Date.parse('2027-01-03T03:00:00Z') });
    expect(await list()).not.toContain('gn:1850147');
    expect(await list()).toHaveLength(6);
  });
});

describe('texts for a card', () => {
  const long = (words: string) => `${words} `.repeat(60).trim();
  const whole = {
    ...article,
    extract: `Tromsø is a city.\n\n== History ==\n${long('Traders came for cod.')}\n\n=== Second World War ===\nThe king came here.\n\n== Climate ==\n${long('Snow falls until May.')}\n\n== References ==\nA book.`,
  };

  it('are the parts of the articles that are about the topic', async () => {
    const asked = wikimedia({
      'exintro': pages(article),
      'generator=images': pages(),
      'commons generator': pages(),
      'en.wikipedia.org exsectionformat pageids': pages(whole),
      'titles=History of Norway': pages({ ...article, pageid: 5, title: 'History of Norway', fullurl: 'https://en.wikipedia.org/wiki/History_of_Norway', extract: `Norway is old.\n\n== Vikings ==\n${long('Ships sailed west.')}` }),
      'en.wikivoyage.org': pages(),
    });
    const { place } = await places.at(TROMSO, testCtx());
    const sources = await places.sources(place.placeId!, ['history'], testCtx());
    expect(sources[0]).toMatchObject({ title: 'Tromsø', site: 'wikipedia', lang: 'en', licence: 'CC BY-SA 4.0' });
    expect(sources[0].body).toContain('Traders came for cod.');
    expect(sources[0].body).toContain('Second World War');
    expect(sources[0].body).not.toContain('Snow falls');
    expect(sources[0].body).not.toContain('A book');
    expect(sources.map((s) => s.title)).toContain('History of Norway');
    expect(new Set(sources.map((s) => s.url)).size).toBe(sources.length);

    const count = asked.length;
    expect(await places.sources(place.placeId!, ['history'], testCtx())).toEqual(sources);
    expect(asked).toHaveLength(count);
  });

  it('are none for a place nobody knows', async () => {
    expect(await places.sources('gn:1', ['history'], testCtx())).toEqual([]);
  });

  it('stay within what the writer may be sent, in any alphabet', () => {
    const text = (n: number, body: string) => ({
      place_id: 'gn:1', topic: 'history', site: 'wikipedia' as const, lang: 'en', title: `T${n}`, url: `https://en.wikipedia.org/wiki/${n}`, body,
    });
    for (const words of ['The town grew by the river. ', 'Город вырос у реки. ', '町は川のそばで大きくなった。']) {
      const body = words.repeat(2000).slice(0, 20_000);
      const out = compose([text(1, body), text(2, body), text(3, body), text(4, body)], { place_id: 'gn:1' }, '', 'search/history');
      const spent = out.reduce((sum, s) => sum + tokensIn(s.body), 0);
      expect(spent).toBeLessThanOrEqual(3500);
      expect(spent).toBeGreaterThan(2000);
    }
  });
});
