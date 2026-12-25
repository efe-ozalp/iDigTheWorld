import { bestPicture, OCEAN_FALLBACK, type Photo } from '../../shared/pictures.js';
import { openingOf } from '../../shared/text.js';
import type { Ctx } from '../modules.js';
import { type Details, type PlaceRow, readDetails, readPlace } from './rows.js';
import * as wikimedia from './wikimedia.js';

/**
 * The words and the picture for a place: fetched once from Wikipedia and
 * Commons, kept in the places table, and looked up again when they are old.
 */

const DAY_MS = 86_400_000;
/** Articles change, and so do licences. */
const KEEP_DAYS = 60;
/** With something missing because a source did not answer, try again sooner. */
const KEEP_DAYS_PARTIAL = 1;
/** How long a player waits for a place nobody has visited before. The reply is "thin" after that. */
const PATIENCE_MS = 3800;
/** How long one request may keep others from fetching the same place. */
const LEASE_MS = 25_000;
const POLL_MS = 400;

/** How far from a town the article that shares its name may place itself. */
const TOWN_KM = 40;

const LAKE_LIKE = /\b(lake|lago|lac|lagoon|reservoir|aral|dead|salton|caspian)\b/i;

interface Found {
  details: Details;
  /** False when a source did not answer, so that something better may still be found. */
  complete: boolean;
  /** True when the words are the place's own, not its region's or its country's. */
  ownWords: boolean;
  /** The article that is about the place itself, once it is known. */
  page?: number;
  wikidata?: string;
}

/** The place's wider region, then its country, for when nothing is written about the place itself. */
async function widerPlaces(row: PlaceRow, ctx: Ctx): Promise<PlaceRow[]> {
  const ids = [...new Set([row.area, row.cc ? `land:${row.cc}` : ''])].filter((id) => id && id !== row.place_id);
  const rows = await Promise.all(ids.map((id) => readPlace(ctx.env.CONTENT, id)));
  return rows.filter((r): r is PlaceRow => r !== null);
}

async function fetchDetails(row: PlaceRow, ctx: Ctx): Promise<Found> {
  const isTown = row.place_id.startsWith('gn:');
  const water = row.is_ocean === 1;
  let complete = true;
  /** Notes when a source did not answer, and carries on without it. */
  const got = <T>(value: T | undefined): T | null => {
    if (value === undefined) complete = false;
    return value ?? null;
  };

  // The place's own article: by its known page, by its name, or failing both the one about whatever is nearest.
  let own = row.page ? got(await wikimedia.openingById(row.page, ctx)) : null;
  if (!own && isTown) {
    const { name, region, country } = row;
    const titles = [region && region !== name ? `${name}, ${region}` : '', `${name}, ${country}`, name];
    own = got(await wikimedia.openingByName(titles, row, TOWN_KM, ctx));
  }
  const page = own?.pageId;
  const wikidata = own?.wikidata;
  if (!own && isTown) own = got(await wikimedia.openingNear(row, ctx));

  const wider = isTown || !row.place_id.startsWith(`land:${row.cc}`) ? await widerPlaces(row, ctx) : [];
  /** The details of a wider place, fetched and stored for all its towns the first time one needs them. */
  const borrowed = async (pick: (details: Details) => boolean): Promise<Details | null> => {
    for (const place of wider) {
      const details = readDetails(place) ?? (await refresh(place, ctx)).details;
      if (details && pick(details)) return details;
    }
    return null;
  };

  const text = own ? openingOf(own.text) : null;
  const words = text?.summary ? { ...text, summaryUrl: own!.url } : await borrowed((d) => !!d.summary);

  const photo = async (): Promise<Photo | null> => {
    const names = [row.name, row.region];
    if (own) {
      const pages = got(await wikimedia.picturesIn(own.pageId, ctx)) ?? [];
      const best = bestPicture(pages, names, { lead: own.lead, trusted: true, scenicOnly: !isTown });
      if (best) return best;
    }
    if (isTown) {
      const near = bestPicture(got(await wikimedia.picturesNear(row, ctx)) ?? [], names);
      if (near) return near;
    }
    const terms = `"${row.name}" ${isTown ? row.region || row.country : ''}`.trim();
    const named = bestPicture(got(await wikimedia.picturesNamed(terms, ctx)) ?? [], [row.name], { scenicOnly: !isTown });
    if (named) return named;
    if (water) return LAKE_LIKE.test(row.name) ? null : OCEAN_FALLBACK;
    return (await borrowed((d) => !!d.photo))?.photo ?? null;
  };

  return {
    details: { summary: words?.summary ?? '', summaryUrl: words?.summaryUrl ?? '', facts: words?.facts ?? [], photo: await photo() },
    complete,
    ownWords: !!text?.summary,
    page,
    wikidata,
  };
}

interface Answer {
  details: Details | null;
  /** True for something to show now that is not worth keeping. */
  thin: boolean;
}

/** Fetches and stores a place's details. */
async function refresh(row: PlaceRow, ctx: Ctx): Promise<Answer> {
  const { details, complete, ownWords, page, wikidata } = await fetchDetails(row, ctx);
  const before = readDetails(row);
  // A bad day at Wikimedia must not cost a place the words or the picture it already has.
  if (!complete && before) {
    details.photo ??= before.photo;
    if (!details.summary) Object.assign(details, { summary: before.summary, summaryUrl: before.summaryUrl, facts: before.facts });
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
      complete ? now : now - (KEEP_DAYS - KEEP_DAYS_PARTIAL) * DAY_MS,
      page ?? null,
      wikidata ?? null,
    )
    .run();
  return { details, thin: false };
}

/** True for the one request that gets to fetch a place; everyone else waits for what it finds. */
async function takeLease(row: PlaceRow, ctx: Ctx): Promise<boolean> {
  const now = ctx.now().getTime();
  const taken = await ctx.env.CONTENT.prepare(
    `UPDATE places SET trying_until = ?2 WHERE place_id = ?1 AND (trying_until IS NULL OR trying_until <= ?3) RETURNING place_id`,
  )
    .bind(row.place_id, now + LEASE_MS, now)
    .first();
  return taken !== null;
}

const pause = (ms: number) => new Promise<null>((resolve) => setTimeout(() => resolve(null), ms));

const NOTHING: Answer = { details: null, thin: true };

/** Waits for another request's answer to appear in the table. */
async function watch(row: PlaceRow, until: number, ctx: Ctx): Promise<Answer> {
  while (Date.now() < until) {
    await pause(POLL_MS);
    const now = await readPlace(ctx.env.CONTENT, row.place_id);
    if (now?.details) return { details: readDetails(now), thin: false };
  }
  return NOTHING;
}

/**
 * Fills in a row's details. Resolves with false when they are not there yet:
 * the work goes on after the reply, and the next visitor gets them.
 */
export async function ensureDetails(row: PlaceRow, ctx: Ctx, patienceMs = PATIENCE_MS): Promise<boolean> {
  const started = Date.now();
  const old = !row.fetched_at || row.fetched_at < ctx.now().getTime() - KEEP_DAYS * DAY_MS;
  if (row.details && !old) return true;

  let found: Promise<Answer>;
  if (await takeLease(row, ctx)) {
    found = refresh(row, ctx).catch(() => NOTHING);
    ctx.waitUntil(found);
  } else {
    found = row.details ? Promise.resolve(NOTHING) : watch(row, started + patienceMs, ctx);
  }
  // Something old is better than a wait.
  if (row.details) return true;
  if (patienceMs <= 0) return false;

  const { details, thin } = (await Promise.race([found, pause(patienceMs)])) ?? NOTHING;
  if (details) row.details = JSON.stringify(details);
  return !thin;
}
