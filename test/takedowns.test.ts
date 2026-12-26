import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { candidates } from '../server/candidates.js';
import { places } from '../server/places.js';
import { refreshCandidates } from '../server/places/candidatesJob.js';
import type { PlaceTakedown } from '../server/places/takedowns.js';
import { upstream } from '../server/upstream.js';
import { testCtx, testEnv, Visitor } from './helpers.js';

/** What an admin takes off a page stays off, whatever is fetched later, until the admin puts it back. */

const TROMSO = { lat: 69.6489, lon: 18.9551 };
const DAY_MS = 86_400_000;
const SENTENCES = 'Tromsø is a city in northern Norway. It lies on an island. The city is far north of the Arctic Circle. It is warmer than other places as far north. Its cathedral is made of wood.';
const article = (extract = SENTENCES) => ({
  pageid: 30895, title: 'Tromsø', extract, pageimage: 'Harbour.jpg', fullurl: 'https://en.wikipedia.org/wiki/Troms%C3%B8', lastrevid: 7,
  pageprops: { wikibase_item: 'Q26087' }, coordinates: [TROMSO],
});
const fileOf = (title: string) => `https://commons.wikimedia.org/wiki/File:${title}`;
const picture = (title: string) => ({
  title: `File:${title}`,
  imageinfo: [{
    url: `https://upload.wikimedia.org/${title}`, width: 3000, height: 2000, mime: 'image/jpeg', descriptionurl: fileOf(title),
    extmetadata: { LicenseShortName: { value: 'CC BY-SA 4.0' }, Artist: { value: 'A. Photographer' } },
  }],
});
/** Tromsø's page in the committed data. Its region has another, which gets no answer. */
let page = 0;
const pages = (...list: unknown[]) => ({ query: { pages: list } });

/** Answers for Wikimedia by words in the address. Anything else gets no answer. */
function wikimedia(answers: Record<string, unknown>): void {
  vi.spyOn(upstream, 'fetchJson').mockImplementation(async (address) => {
    const url = decodeURIComponent(address);
    return Object.entries(answers).find(([words]) => words.split(' ').every((word) => url.includes(word)))?.[1] ?? null;
  });
}
const allIsWell = () =>
  wikimedia({
    exintro: pages(article()),
    'generator=images': pages(picture('Harbour.jpg'), picture('Bridge.jpg')),
    'commons generator': pages(),
    [`exsectionformat pageids=${page}`]: pages(article(`Tromsø is a city.\n\n== History ==\n${'Traders came for cod. '.repeat(20)}`)),
    'en.wikivoyage.org': pages(),
    titles: pages(),
  });

/** The clock only moves when a test moves it. Work left for after the reply is waited for. */
let now = Date.parse('2026-12-24T10:00:00Z');
const work: Promise<unknown>[] = [];
const ctx = () => ({ ...testCtx(new Date(now)), waitUntil: (promise: Promise<unknown>) => void work.push(promise) });
const visit = async () => {
  const answer = await places.at(TROMSO, ctx());
  await Promise.all(work.splice(0));
  return answer;
};

const TOKEN = { Authorization: 'Bearer test-admin-token' };
const post = (id: string, body: unknown, headers: Record<string, string> = TOKEN) => new Visitor().send('POST', `/api/admin/places/${encodeURIComponent(id)}`, body, headers);
const act = async (id: string, body: unknown): Promise<PlaceTakedown> => {
  const response = await post(id, body);
  expect(response.status).toBe(200);
  return response.json();
};

let id = '';
beforeEach(async () => {
  now = Date.parse('2026-12-24T10:00:00Z');
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(now);
  const row = await testEnv.CONTENT.prepare("SELECT a.page FROM gazetteer g JOIN articles a USING (id) WHERE g.name = 'Tromsø'").first<{ page: number }>();
  page = row!.page;
  allIsWell();
  id = (await visit()).place.placeId!;
});
afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  await testEnv.CONTENT.batch(
    [
      'DELETE FROM hidden_texts', 'DELETE FROM banned_photos', 'DELETE FROM sources', 'DELETE FROM source_checks',
      `UPDATE places SET details = NULL, fetched_at = NULL, trying_until = NULL, rest_until = NULL WHERE name = 'Tromsø' OR place_id = 'land:NO'`,
    ].map((sql) => testEnv.CONTENT.prepare(sql)),
  );
});

describe('hiding a text', () => {
  it('holds through a refetch and keeps it from the card writer, until it is shown again', async () => {
    expect((await visit()).place.summary).toContain('northern Norway');
    expect((await places.sources(id, ['history'], ctx())).map((s) => s.body).join()).toContain('Traders came for cod');

    expect(await act(id, { action: 'hide-text' })).toMatchObject({ placeId: id, name: 'Tromsø', textHidden: true, summary: '', photo: { pageUrl: fileOf('Harbour.jpg') } });
    const blank = { thin: false, facts: [], place: { summary: '', photoPageUrl: fileOf('Harbour.jpg') } };
    expect(await visit()).toMatchObject(blank);
    expect(await places.sources(id, ['history'], ctx())).toEqual([]);

    now += 70 * DAY_MS;
    await visit();
    expect(await visit()).toMatchObject(blank);
    expect((await places.many([id], ctx())).get(id)).toMatchObject({ summary: '' });
    expect(await places.byId(id, ctx())).toMatchObject({ summary: '' });

    expect(await act(id, { action: 'show-text' })).toMatchObject({ textHidden: false, summary: expect.stringContaining('northern Norway') });
    expect((await places.sources(id, ['history'], ctx())).length).toBeGreaterThan(0);
  });

  it('also takes a region\'s words from the villages that borrowed them', async () => {
    const borrowed = JSON.stringify({ summary: 'Norway is a country.', summaryUrl: 'https://en.wikipedia.org/wiki/Norway', facts: [], photo: null });
    await testEnv.CONTENT.prepare(`UPDATE places SET details = ?1, fetched_at = ?2 WHERE place_id IN (?3, 'land:NO')`).bind(borrowed, now, id).run();
    await act('land:NO', { action: 'hide-text' });
    const row = await testEnv.CONTENT.prepare('SELECT details FROM places WHERE place_id = ?1').bind(id).first();
    expect(row).toEqual({ details: null });
  });

  it('never sends the browser to look for the text itself', async () => {
    await act(id, { action: 'hide-text' });
    await testEnv.CONTENT.prepare('UPDATE places SET details = NULL, fetched_at = NULL WHERE place_id = ?1').bind(id).run();
    wikimedia({});
    expect(await visit()).toMatchObject({ thin: false, place: { summary: '' } });
  });
});

describe('banning a photo', () => {
  it('shows the next one, now and after a refetch, until the ban is lifted', async () => {
    expect((await visit()).place.photoPageUrl).toBe(fileOf('Harbour.jpg'));
    expect(await act(id, { action: 'ban-photo' })).toMatchObject({ photo: { pageUrl: fileOf('Bridge.jpg') }, bannedPhotos: [fileOf('Harbour.jpg')] });
    now += 70 * DAY_MS;
    await visit();
    expect((await visit()).place.photoPageUrl).toBe(fileOf('Bridge.jpg'));

    // The second is banned as well, and then there is none.
    vi.setSystemTime((now += DAY_MS));
    expect(await act(id, { action: 'ban-photo' })).toMatchObject({ photo: null, bannedPhotos: [fileOf('Bridge.jpg'), fileOf('Harbour.jpg')] });
    expect((await post(id, { action: 'ban-photo' })).status).toBe(409);

    expect(await act(id, { action: 'allow-photo', photo: fileOf('Bridge.jpg') })).toMatchObject({ photo: { pageUrl: fileOf('Bridge.jpg') }, bannedPhotos: [fileOf('Harbour.jpg')] });
    expect(await act(id, { action: 'allow-photo' })).toMatchObject({ photo: { pageUrl: fileOf('Harbour.jpg') }, bannedPhotos: [] });
    expect((await post(id, { action: 'allow-photo' })).status).toBe(409);
  });

  it('holds while Wikimedia is out of reach', async () => {
    wikimedia({});
    expect(await act(id, { action: 'ban-photo' })).toMatchObject({ photo: null, summary: expect.stringContaining('northern Norway') });
    expect(await visit()).toMatchObject({ thin: false, place: { photoUrl: '' } });
  });

  it('reaches the sticker candidates and their weekly check', async () => {
    const listed = async () => (await candidates.list(ctx())).some((c) => c.placeId === id);
    const photo = async () => (await testEnv.CONTENT.prepare('SELECT photo_page_url AS url FROM candidates WHERE place_id = ?1').bind(id).first<{ url: string }>())?.url;
    await testEnv.CONTENT.prepare(
      `INSERT INTO candidates (place_id, continent, subregion, is_ocean, quality, photo_key, photo_url, photo_credit, photo_page_url, checked_at)
       VALUES (?1, 'EU', 'Northern Europe', 0, 80, '', '', '', ?2, 0)`,
    )
      .bind(id, fileOf('Harbour.jpg'))
      .run();
    try {
      expect(await listed()).toBe(true);
      wikimedia({});
      await act(id, { action: 'ban-photo' });
      expect(await listed()).toBe(false);
      // Commons still has the file and still calls it free, but the check does not take it back.
      vi.setSystemTime((now += DAY_MS));
      wikimedia({
        'titles=File': pages(picture('Harbour.jpg')), exintro: pages(article()), 'generator=images': pages(picture('Harbour.jpg'), picture('Bridge.jpg')), 'commons generator': pages(), titles: pages(),
      });
      await refreshCandidates(ctx());
      expect(await photo()).toBe(fileOf('Bridge.jpg'));
      expect(await listed()).toBe(true);
      await act(id, { action: 'hide-text' });
      expect(await listed()).toBe(false);
    } finally {
      await testEnv.CONTENT.prepare('DELETE FROM candidates WHERE place_id = ?1').bind(id).run();
    }
  });
});

describe('the route', () => {
  it('is for admins, and says what is wrong', async () => {
    expect((await post(id, { action: 'hide-text' }, {})).status).toBe(401);
    expect((await visit()).place.summary).not.toBe('');
    expect((await post('gn:1', { action: 'hide-text' })).status).toBe(404);
    for (const body of [{}, { action: 'delete' }, { action: 'hide-text', photo: 'x' }, { action: 'allow-photo', photo: 7 }]) expect((await post(id, body)).status).toBe(400);
    expect((await act(id, { action: 'look' })).textHidden).toBe(false);
  });
});

describe('a vandalised article', () => {
  it('loses the sentences that do not belong on a page for children', async () => {
    await testEnv.CONTENT.prepare('UPDATE places SET details = NULL, fetched_at = NULL WHERE place_id = ?1').bind(id).run();
    wikimedia({
      exintro: pages(article(`Tromsø is full of wankers. ${SENTENCES}`)),
      'generator=images': pages(picture('Harbour.jpg')),
      [`exsectionformat pageids=${page}`]: pages(article(`Tromsø is a city.\n\n== History ==\nThe mayor is a wanker. ${'Traders came for cod. '.repeat(20)}`)),
      'en.wikivoyage.org': pages(),
      titles: pages(),
      'commons generator': pages(),
    });
    const { place, facts } = await visit();
    expect(place.summary).toMatch(/^Tromsø is a city in northern Norway\./);
    const shown = [place.summary, ...facts, ...(await places.sources(id, ['history'], ctx())).map((s) => s.body)].join(' ');
    expect(shown).toContain('Traders came for cod');
    expect(shown).not.toMatch(/wank/i);
  });
});
