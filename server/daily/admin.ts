import type { Day, Hint } from '../../shared/contracts.js';
import { antipode } from '../../shared/geo.js';
import type { LatLon } from '../../shared/types.js';
import { candidates } from '../candidates.js';
import { hints as writtenHints } from '../../ai/hints.js';
import { addDays, dayOf, HttpError, readPoint } from '../http.js';
import type { Ctx } from '../modules.js';
import { places } from '../places.js';
import { randomId } from '../secrets.js';
import { artUrl, deleteArt, drawArt, readArt } from './artwork.js';
import { readyPick, replaceDay, type Pick } from './picks.js';
import { prepare, type Suppliers } from './reserve.js';

/** Everything about a pick. For the admin routes only. */
export interface DailyPreview {
  day: Day;
  /** "over", "live" or "upcoming". */
  state: 'over' | 'live' | 'upcoming';
  placeId: string;
  place: string;
  country: string;
  isOcean: boolean;
  at: LatLon;
  /** Where to dig from to come up exactly there. */
  digFrom: LatLon;
  radiusKm: number;
  hints: Hint[];
  /** The address answers 404 until the day begins, so the drawing itself is here too. */
  art: { url: string; svg: string | null };
  /** Which rules were relaxed, how many places there were to choose from, and so on. */
  why: unknown;
  pickedAt: string;
}

const isDay = (value: unknown): value is Day =>
  typeof value === 'string' && /^\d{4}-\d\d-\d\d$/.test(value) && !Number.isNaN(Date.parse(value)) && dayOf(new Date(value)) === value;

async function describe(pick: Pick, ctx: Ctx): Promise<DailyPreview> {
  const today = dayOf(ctx.now());
  const far = antipode(pick);
  return {
    day: pick.day,
    state: pick.day < today ? 'over' : pick.day === today ? 'live' : 'upcoming',
    placeId: pick.placeId,
    place: pick.place,
    country: pick.country,
    isOcean: pick.isOcean,
    at: { lat: pick.lat, lon: pick.lon },
    digFrom: readPoint(far.lat, far.lon),
    radiusKm: pick.radiusKm,
    hints: pick.hints,
    art: { url: artUrl(pick.artId), svg: await readArt(pick.artId, ctx) },
    why: pick.why,
    pickedAt: new Date(pick.createdAt).toISOString(),
  };
}

/** What is planned for a day. Tomorrow, unless asked otherwise. */
export async function preview(day: string | null, ctx: Ctx): Promise<DailyPreview> {
  const wanted = day ?? addDays(dayOf(ctx.now()), 1);
  if (!isDay(wanted)) throw new HttpError(400, 'bad_request');
  const pick = await readyPick(wanted, ctx);
  if (!pick) throw new HttpError(404, 'not_found');
  return describe(pick, ctx);
}

/** How long an admin is kept waiting for hints before no further place is tried. */
const PATIENCE_MS = 60_000;

/**
 * Drops a pick and puts another in its place in one step, so the day is never
 * without a sticker in between. Once the day has begun this needs `force`, and
 * players who already found the old sticker keep it.
 */
export async function skip(
  body: Record<string, unknown>,
  ctx: Ctx,
  from: Suppliers = { candidates, places, hints: writtenHints },
): Promise<DailyPreview> {
  const { day, reason, force } = body;
  if (!isDay(day) || typeof reason !== 'string' || !reason.trim() || (force !== undefined && typeof force !== 'boolean')) {
    throw new HttpError(400, 'bad_request');
  }
  const today = dayOf(ctx.now());
  if (day < today || (day === today && !force)) throw new HttpError(409, 'wrong_state');
  const old = await readyPick(day, ctx);
  if (!old) throw new HttpError(404, 'not_found');

  const others = (await from.candidates.list(ctx)).filter((place) => place.placeId !== old.placeId);
  const next = await prepare(day, others, day === today ? 'always' : 'never', from, ctx, Date.now() + PATIENCE_MS);
  // Nothing else to choose, or no hints could be written. The old pick stays.
  if (!next) throw new HttpError(503, 'unavailable', { message: 'No other place could be prepared. The pick has not changed.' });

  const artId = randomId(16);
  await drawArt(artId, day, next.choice.candidate, from.places, ctx);
  if (!(await replaceDay(old, reason.trim().slice(0, 200), next, artId, ctx))) {
    await deleteArt(artId, ctx);
    throw new HttpError(409, 'wrong_state', { message: 'Somebody else changed that day just now. Look again.' });
  }
  // Art nobody can have been shown is removed. Once a day is live, someone's passport may hold it.
  if (day > today) await deleteArt(old.artId, ctx);
  return preview(day, ctx);
}
