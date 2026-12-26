import { describe, type Description } from '../../shared/describe.js';
import { OCEAN_FALLBACK } from '../../shared/pictures.js';
import type { Ctx } from '../modules.js';
import { type Details, type PlaceRow, readDetails, readPlace, storedDetails } from './rows.js';
import { wikimediaFor } from './wikimedia.js';

/**
 * The words and the picture for a place: fetched once from Wikipedia and
 * Commons, kept in the places table, and looked up again when they are old.
 */

const DAY_MS = 86_400_000;
/** Articles change, and so do licences. */
const KEEP_DAYS = 60;
/** With something missing because a source did not answer, the next visitor after this many minutes tries again. */
const KEEP_PARTIAL_MS = 10 * 60_000;
/** How long a player waits for a place nobody has visited before. The reply is "thin" after that. */
const PATIENCE_MS = 3800;
/** How long one request may keep others from fetching the same place. */
const LEASE_MS = 25_000;
/** How long a place is left alone after an attempt that found nothing because nobody answered. */
const REST_MS = 25_000;
const POLL_MS = 400;
/** An admin waits longer than a player. */
const LOOK_AGAIN_MS = 10_000;

/** An ocean's article shows its ports, islands and birds. The bundled view of open water shows an ocean. */
const OCEAN = /\bocean$/i;
const LAKE_LIKE = /\b(lake|lago|lac|lagoon|reservoir|aral|dead|salton|caspian)\b/i;

/** The place's wider region, then its country, for when nothing is written about the place itself. */
async function widerPlaces(row: PlaceRow, ctx: Ctx): Promise<PlaceRow[]> {
  const ids = [...new Set([row.area, row.cc ? `land:${row.cc}` : ''])].filter((id) => id && id !== row.place_id);
  const rows = await Promise.all(ids.map((id) => readPlace(ctx.env.CONTENT, id)));
  return rows.filter((r): r is PlaceRow => r !== null);
}

type Found = Description & {
  /** True when the words are the place's own, not its region's or its country's. */
  ownWords: boolean;
};

/** The file pages of every photo an admin has banned. A short list. */
export async function bannedPhotos(ctx: Ctx): Promise<Set<string>> {
  const { results } = await ctx.env.CONTENT.prepare('SELECT page_url FROM banned_photos').all<{ page_url: string }>();
  return new Set(results.map((row) => row.page_url));
}

async function fetchDetails(row: PlaceRow, ctx: Ctx): Promise<Found> {
  const kind = row.is_ocean ? 'water' : row.place_id.startsWith('gn:') ? 'town' : 'area';
  const found = await describe({ ...row, kind }, wikimediaFor(ctx), await bannedPhotos(ctx));
  const wider = await widerPlaces(row, ctx);
  /** The details of a wider place, fetched and stored for all its towns the first time one needs them. */
  let complete = found.complete;
  const borrowed = async (pick: (details: Details) => boolean): Promise<Details | null> => {
    for (const place of wider) {
      const details = readDetails(place) ?? (await refresh(place, ctx)).details;
      if (!details || details.partial) complete = false;
      if (details && pick(details)) return details;
    }
    return null;
  };

  const ownWords = !!found.summary;
  const words = ownWords ? found : ((await borrowed((d) => !!d.summary)) ?? found);
  let photo = OCEAN.test(row.name) ? OCEAN_FALLBACK : found.photo;
  if (!photo && kind === 'water') photo = LAKE_LIKE.test(row.name) ? null : OCEAN_FALLBACK;
  if (!photo) photo = (await borrowed((d) => !!d.photo))?.photo ?? null;
  const { summary, summaryUrl, facts } = words;
  return { ...found, summary, summaryUrl, facts, photo, ownWords, complete };
}

interface Answer {
  details: Details | null;
  /** True when something may be missing: the browser looks for it itself, and the reply is not kept for long. */
  thin: boolean;
}

/** Fetches and stores a place's details. */
async function refresh(row: PlaceRow, ctx: Ctx): Promise<Answer> {
  const { complete, ownWords, page, wikidata, ...found } = await fetchDetails(row, ctx);
  // Hidden words are kept, so that they can be shown again. A banned photo is not.
  const before = storedDetails(row);
  if (before && row.photo_banned) before.photo = null;
  let details: Details = found;
  if (!complete) {
    // A bad day at Wikimedia must not cost a place the words or the picture it already has.
    if (before && !before.partial) details = before;
    else {
      const words = found.summary && (ownWords || !before?.summary) ? found : (before ?? found);
      details = { summary: words.summary, summaryUrl: words.summaryUrl, facts: words.facts, photo: found.photo ?? before?.photo ?? null, partial: true };
    }
  }
  // While Wikimedia is out of reach, the country's words will do for this visitor but not for the next.
  if (!complete && !before && !ownWords) return { details: details.summary || details.photo ? details : null, thin: true };
  const now = ctx.now().getTime();
  await ctx.env.CONTENT.prepare(
    `UPDATE places SET details = ?2, fetched_at = ?3, trying_until = NULL, page = coalesce(page, ?4), wikidata = coalesce(wikidata, ?5)
      WHERE place_id = ?1`,
  )
    .bind(
      row.place_id,
      JSON.stringify(details),
      complete ? now : now - KEEP_DAYS * DAY_MS + KEEP_PARTIAL_MS,
      page ?? null,
      wikidata ?? null,
    )
    .run();
  return { details, thin: !!details.partial };
}

/** True for the one request that gets to fetch a place; everyone else waits for what it finds. */
async function takeLease(row: PlaceRow, ctx: Ctx): Promise<boolean> {
  const now = ctx.now().getTime();
  const taken = await ctx.env.CONTENT.prepare(
    `UPDATE places SET trying_until = ?2 WHERE place_id = ?1 AND coalesce(trying_until, 0) <= ?3 AND coalesce(rest_until, 0) <= ?3 RETURNING place_id`,
  )
    .bind(row.place_id, now + LEASE_MS, now)
    .first();
  return taken !== null;
}

const pause = (ms: number) => new Promise<null>((resolve) => setTimeout(() => resolve(null), ms));

const NOTHING: Answer = { details: null, thin: true };

/** Fetches a place under the lease. Whatever happens, the lease ends with it, so that nobody waits for longer. */
async function attempt(row: PlaceRow, ctx: Ctx): Promise<Answer> {
  const answer = await refresh(row, ctx).catch(() => NOTHING);
  // Does nothing after a success, which has ended the lease already.
  await ctx.env.CONTENT.prepare('UPDATE places SET trying_until = NULL, rest_until = ?2 WHERE place_id = ?1 AND trying_until IS NOT NULL')
    .bind(row.place_id, ctx.now().getTime() + REST_MS)
    .run()
    .catch(() => undefined);
  return answer;
}

/** Waits for another request's answer to appear in the table, or for that request to give up. */
async function watch(row: PlaceRow, patienceMs: number, ctx: Ctx): Promise<Answer> {
  // Counted in looks, not read from a clock, so that it ends whatever the clock does.
  for (let look = 0; look < patienceMs / POLL_MS; look++) {
    await pause(POLL_MS);
    const now = await readPlace(ctx.env.CONTENT, row.place_id);
    const details = now && readDetails(now);
    if (details) return { details, thin: !!details.partial };
    if (!now?.trying_until) break;
  }
  return NOTHING;
}

/**
 * Fills in a row's details. Resolves with false when they are not there yet:
 * the work goes on after the reply, and the next visitor gets them.
 */
export async function ensureDetails(row: PlaceRow, ctx: Ctx, patienceMs = PATIENCE_MS): Promise<boolean> {
  const old = !row.fetched_at || row.fetched_at < ctx.now().getTime() - KEEP_DAYS * DAY_MS;
  const kept = readDetails(row);
  if (kept && !old) return !kept.partial;

  const resting = (row.rest_until ?? 0) > ctx.now().getTime();
  let found: Promise<Answer>;
  if (!resting && (await takeLease(row, ctx))) {
    found = attempt(row, ctx);
    ctx.waitUntil(found);
  } else {
    found = row.details || resting ? Promise.resolve(NOTHING) : watch(row, patienceMs, ctx);
  }
  // Something old is better than a wait.
  if (kept) return !kept.partial;
  if (patienceMs <= 0) return false;

  const { details, thin } = (await Promise.race([found, pause(patienceMs)])) ?? NOTHING;
  if (details) Object.assign(row, { details: JSON.stringify(details), photo_banned: 0 });
  return !thin;
}

/** Fetches a place again now, whatever is stored, and waits a while for it. */
export async function lookAgain(placeId: string, ctx: Ctx): Promise<void> {
  const row = await readPlace(ctx.env.CONTENT, placeId);
  if (!row || !(await takeLease(row, ctx))) return;
  const work = attempt(row, ctx);
  ctx.waitUntil(work);
  await Promise.race([work, pause(LOOK_AGAIN_MS)]);
}
