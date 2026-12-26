import { describe } from '../../shared/describe.js';
import { IMAGE_FIELDS, isUsable, OCEAN_FALLBACK, type PicturePage } from '../../shared/pictures.js';
import type { Ctx } from '../modules.js';
import { bannedPhotos } from './details.js';
import { type PlaceRow, settled } from './rows.js';
import { wikimediaFor } from './wikimedia.js';

/**
 * Once a week, the candidates that were checked longest ago are checked again:
 * is the photo still there, and still free? One that has gone is replaced, and a
 * place with no free photo left stops being a candidate. Everything else about a
 * candidate changes slowly and is scored offline by data/candidates.mjs.
 */

/** Commons answers for this many files at once, and every candidate comes round about once a month. */
const BATCH = 50;
const BATCHES = 9;
/** Each of these takes two to five more requests. */
const MOST_REPLACED = 10;

type Row = PlaceRow & { photo_page_url: string };

const titleOf = (pageUrl: string) => decodeURIComponent(pageUrl.split('/wiki/')[1] ?? '').replace(/_/g, ' ');

export async function refreshCandidates(ctx: Ctx): Promise<void> {
  const db = ctx.env.CONTENT;
  const get = wikimediaFor(ctx);
  const banned = await bannedPhotos(ctx);
  const now = ctx.now().getTime();
  const { results } = await db
    .prepare('SELECT p.*, c.photo_page_url FROM candidates c JOIN places p USING (place_id) ORDER BY c.checked_at, c.place_id LIMIT ?1')
    .bind(BATCH * BATCHES)
    .all<Row>();

  const lost: Row[] = [];
  for (let i = 0; i < results.length; i += BATCH) {
    // The bundled photograph of open water is ours to keep.
    const rows = results.slice(i, i + BATCH);
    const asked = rows.filter((row) => row.photo_page_url !== OCEAN_FALLBACK.pageUrl);
    const titles = encodeURIComponent(asked.map((row) => titleOf(row.photo_page_url)).join('|'));
    const reply = (await get(
      `https://commons.wikimedia.org/w/api.php?action=query&format=json&formatversion=2&${IMAGE_FIELDS}&titles=${titles}`,
    )) as { query?: { pages?: PicturePage[] } } | null;
    // No answer says nothing about the photos: these stay first in line for next week.
    if (!reply?.query?.pages) return;
    const good = new Set(reply.query.pages.filter((page) => page.imageinfo?.[0] && !banned.has(page.imageinfo[0].descriptionurl) && isUsable(page, page.imageinfo[0])).map((page) => page.title));
    const fine = rows.filter((row) => !asked.includes(row) || good.has(titleOf(row.photo_page_url)));
    lost.push(...asked.filter((row) => !good.has(titleOf(row.photo_page_url))));
    await db
      .prepare('UPDATE candidates SET checked_at = ?1 WHERE place_id IN (SELECT value FROM json_each(?2))')
      .bind(now, JSON.stringify(fine.map((row) => row.place_id)))
      .run();
  }

  for (const row of lost.slice(0, MOST_REPLACED)) {
    const { photo, complete } = await describe({ ...settled(row), kind: row.is_ocean ? 'water' : 'town' }, get, banned);
    if (photo) {
      await db
        .prepare('UPDATE candidates SET photo_url = ?2, photo_credit = ?3, photo_page_url = ?4, checked_at = ?5 WHERE place_id = ?1')
        .bind(row.place_id, photo.url, photo.credit, photo.pageUrl, now)
        .run();
    } else if (complete) {
      await db.prepare('DELETE FROM candidates WHERE place_id = ?1').bind(row.place_id).run();
    }
  }
}
