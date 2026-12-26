import tzLookup from 'tz-lookup';
import { distanceKm } from '../shared/geo.js';
import type { LatLon } from '../shared/types.js';
import type { Ctx, PlaceModule } from './modules.js';
import { shoresNear, townsById } from './places/coast.js';
import { ensureDetails } from './places/details.js';
import { pickTown, type Town, townRows, townsNear } from './places/gazetteer.js';
import { type DisputedArea, disputedAt, formerName, shortAreaName } from './places/naming.js';
import { areaIn, oceanAt, tileKeys } from './places/outlines.js';
import { keepDisputed, keepTown, nauticalZone, type PlaceRow, readDetails, readPlace, SELECT_PLACE, settled, toPlace, withoutCountry } from './places/rows.js';
import { sourcesFor } from './places/sources.js';

/**
 * What is at a point on Earth, and what has been written about it. Answers come
 * from our own copy of GeoNames and Natural Earth (see data/README.md); only the
 * words and pictures come from Wikimedia, once per place.
 */

/** The outlines are a little rough, so a town this close to a point in the water is a harbour. */
const HARBOUR_KM = 3;
const NEAR_KM = 27;
/** Beyond this, the region is a truer answer than its nearest village. */
const FAR_KM = 50;
const FAR_SQUARES = 3;

const wrap = (lon: number) => (lon >= -180 && lon < 180 ? lon : ((((lon + 180) % 360) + 360) % 360) - 180);

type Found = { town: Town } | { area: string } | { disputed: DisputedArea };

/** The town at a point, or failing that the sea, lake, region or country it is in. */
async function locate(point: LatLon, ctx: Ctx): Promise<Found> {
  const db = ctx.env.CONTENT;
  const keys = tileKeys(point);
  const [tiles, near] = await db.batch([
    db.prepare(`SELECT tile, body FROM outlines WHERE tile IN (${keys.map((_, i) => `?${i + 1}`).join(', ')})`).bind(...keys),
    townsNear(db, point, 1),
  ]);
  const tile = tiles.results[0] as { tile: number; body: string } | undefined;
  const area = (tile && areaIn(tile, point)) ?? oceanAt(point);
  const isLand = area.startsWith('land:');
  const disputed = isLand ? disputedAt(point) : null;
  if (disputed?.asOne) return { disputed };
  const cc = isLand ? area.slice(5, 7) : '';

  const town = pickTown(townRows(near), point, cc, isLand ? NEAR_KM : HARBOUR_KM);
  if (town) return { town };
  if (disputed) return { disputed };
  if (!isLand) return { area };
  const far = pickTown(townRows(await townsNear(db, point, FAR_SQUARES).all()), point, cc, FAR_KM);
  return far ? { town: far } : { area };
}

async function rowOf(found: Found, ctx: Ctx): Promise<PlaceRow> {
  const db = ctx.env.CONTENT;
  const disputed = 'disputed' in found ? found.disputed : 'town' in found ? disputedAt(found.town) : null;
  if (disputed && ('disputed' in found || disputed.asOne)) return (await readPlace(db, disputed.placeId)) ?? keepDisputed(db, disputed);
  if ('disputed' in found) throw new Error('Unreachable');
  if ('town' in found) return (await readPlace(db, `gn:${found.town.id}`)) ?? keepTown(db, found.town);
  // A region that has been renamed since the outlines were drawn still has its country.
  const row = (await readPlace(db, found.area)) ?? (await readPlace(db, found.area.replace(/^(land:..).*/, '$1')));
  if (!row) throw new Error(`No row for ${found.area}. Has the gazetteer been loaded? See data/README.md.`);
  return row;
}

const zoneAt = (row: PlaceRow, point: LatLon) =>
  ({ own: () => row.tz, map: () => tzLookup(point.lat, point.lon), ship: () => nauticalZone(point.lon) })[row.clock]();

/** A row as it is sent to the browser, with its words and picture fetched if this is the first visit. */
async function answer(row: PlaceRow, point: LatLon, ctx: Ctx, wait: boolean) {
  const complete = await ensureDetails(row, ctx, wait ? undefined : 0);
  // A city can lie on both sides of a line, as Jerusalem does: then it depends on the spot.
  const disputed = row.is_ocean ? null : disputedAt(point);
  return {
    place: toPlace(disputed ? withoutCountry(row, disputed) : row, { lat: point.lat, lon: point.lon, tz: zoneAt(row, point) }),
    facts: readDetails(row)?.facts ?? [],
    // The browser must not go and find for itself what has been taken down here.
    thin: !complete && !row.text_hidden && !row.has_ban,
  };
}

export const places: PlaceModule = {
  async at({ lat, lon }, ctx, { wait = true } = {}) {
    const point = { lat, lon: wrap(lon) };
    return answer(await rowOf(await locate(point, ctx), ctx), point, ctx, wait);
  },

  async byId(placeId, ctx) {
    const row = await readPlace(ctx.env.CONTENT, placeId);
    if (!row) return null;
    // Whoever asks by id can do without the picture, but the next visitor should have it.
    if (!row.fetched_at) await ensureDetails(row, ctx, 0);
    return toPlace(row);
  },

  async many(placeIds, ctx) {
    if (placeIds.length === 0) return new Map();
    const { results } = await ctx.env.CONTENT.prepare(`${SELECT_PLACE} WHERE p.place_id IN (SELECT value FROM json_each(?1))`)
      .bind(JSON.stringify(placeIds.slice(0, 100)))
      .all<PlaceRow>();
    return new Map(results.map((row) => [row.place_id, toPlace(settled(row))]));
  },

  async nearestCoast({ lat, lon }, ctx, { wait = true } = {}) {
    const point = { lat, lon: wrap(lon) };
    const here = await locate(point, ctx);
    if (!('area' in here) || here.area.startsWith('land:')) return null;

    const db = ctx.env.CONTENT;
    const shores = shoresNear(point);
    const [near, listed] = await db.batch([townsNear(db, point, 1), townsById(db, shores)]);
    const towns = new Map(townRows(listed).map((town) => [town.id, town]));
    // Close to a shore the full gazetteer knows more places than the list of landings does.
    const close = townRows(near)
      .map((town) => ({ ...town, km: distanceKm(point, town) }))
      .filter((town) => town.km <= NEAR_KM)
      .sort((a, b) => a.km - b.km)[0];
    for (const shore of shores) {
      if (close && close.km <= shore.km) break;
      const town = towns.get(shore.id);
      // Only the sample may be loaded, and then most towns are missing. The shore still has a region.
      const found = town ? { town: { ...town, km: shore.km } } : await locate(shore, ctx);
      if ('area' in found && !found.area.startsWith('land:')) continue;
      return { ...(await answer(await rowOf(found, ctx), shore, ctx, wait)), distanceKm: Math.round(shore.km) };
    }
    if (!close) return null;
    return { ...(await answer(await rowOf({ town: close }, ctx), close, ctx, wait)), distanceKm: Math.round(close.km) };
  },

  async sources(placeId, topicPath, ctx) {
    const row = await readPlace(ctx.env.CONTENT, placeId);
    return row ? sourcesFor(row, topicPath, ctx) : [];
  },

  async aliases(placeId, ctx) {
    const db = ctx.env.CONTENT;
    const row = await readPlace(db, placeId);
    if (!row) return [];
    const { results } = await db
      .prepare('SELECT names FROM aliases WHERE place_id IN (?1, ?2)')
      .bind(row.place_id, row.area)
      .all<{ names: string }>();
    return [...new Set([row.name, shortAreaName(row.name), formerName(row.place_id) ?? '', row.region, shortAreaName(row.region), ...results.flatMap((r) => JSON.parse(r.names) as string[])])].filter(Boolean);
  },
};
