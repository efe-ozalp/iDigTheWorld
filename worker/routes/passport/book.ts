import { HttpError } from '../../../server/http.js';
import type { Ctx } from '../../../server/modules.js';
import { places } from '../../../server/places.js';
import { toSticker, type StickerRow } from '../../../server/players.js';
import type { PassportResponse, PassportSticker, Player, PlayerExport, Stamp } from '../../../shared/contracts.js';

/** Reading a passport: who it belongs to, its stickers and its stamps. */

const PAGE = 60;
/** How many stamps are read at a time when saving a copy of all of them. */
const EXPORT_PAGE = 500;

interface PlayerRow {
  created_day: string;
  digs: number;
  has_key: number;
}
interface StampRow {
  place_id: string;
  first_day: string;
  visits: number;
  name: string;
  country: string;
  is_ocean: number;
}

const playerQuery = (playerId: number, ctx: Ctx) =>
  ctx.env.GAME.prepare(
    `SELECT created_day, digs, EXISTS (SELECT 1 FROM passport_keys k WHERE k.player_id = p.player_id) AS has_key
       FROM players p WHERE player_id = ?1`,
  ).bind(playerId);

const stickersQuery = (playerId: number, ctx: Ctx) =>
  ctx.env.GAME.prepare('SELECT * FROM stickers WHERE player_id = ?1 ORDER BY found_at, sticker_id').bind(playerId);

/** Newest first. `after` is where the last page ended. */
const stampsQuery = (playerId: number, after: { day: string; placeId: string } | null, count: number, ctx: Ctx) =>
  ctx.env.GAME.prepare(
    `SELECT place_id, first_day, visits, name, country, is_ocean FROM stamps
      WHERE player_id = ?1 AND (?2 IS NULL OR (first_day, place_id) < (?2, ?3))
      ORDER BY first_day DESC, place_id DESC LIMIT ?4`,
  ).bind(playerId, after?.day ?? null, after?.placeId ?? null, count);

/** The passport was deleted between finding out whose it is and reading it. */
function player(row: PlayerRow | undefined): Player {
  if (!row) throw new HttpError(401, 'no_player');
  return { since: row.created_day, hasKey: row.has_key === 1, digs: row.digs };
}

/** "sea:indian-ocean" as "Indian Ocean", for a stamp whose place has no name anywhere. */
const nameFromId = (id: string): string =>
  id.startsWith('sea:')
    ? id.slice(4).replace(/-/g, ' ').replace(/\b[a-z]/g, (letter) => letter.toUpperCase())
    : 'A place on Earth';

/** Stamps carry their own names. Any that don't are looked up, a hundred at a time. */
async function toStamps(rows: StampRow[], ctx: Ctx): Promise<Stamp[]> {
  const nameless = rows.filter((row) => !row.name).map((row) => row.place_id);
  const found = new Map<string, { name: string; country: string; isOcean: boolean }>();
  for (let i = 0; i < nameless.length; i += 100) {
    // A passport without a few names is better than no passport.
    const some = await places.many(nameless.slice(i, i + 100), ctx).catch(() => null);
    some?.forEach((place, id) => found.set(id, place));
  }
  return rows.map((row) => {
    const place = found.get(row.place_id);
    return {
      placeId: row.place_id,
      name: row.name || place?.name || nameFromId(row.place_id),
      country: row.country || place?.country || '',
      isOcean: row.is_ocean === 1 || (place?.isOcean ?? row.place_id.startsWith('sea:')),
      firstVisit: row.first_day,
      visits: row.visits,
    };
  });
}

/** Where a page of stamps ended, as the text the browser sends back to get the next one. */
const cursorOf = (row: StampRow) => `${row.first_day}~${row.place_id}`;
function readCursor(text: string | null) {
  if (text === null) return null;
  const parts = /^(\d{4}-\d\d-\d\d)~(.{1,120})$/.exec(text);
  if (!parts) throw new HttpError(400, 'bad_request');
  return { day: parts[1], placeId: parts[2] };
}

export async function readPlayer(playerId: number, ctx: Ctx): Promise<Player> {
  return player((await playerQuery(playerId, ctx).first<PlayerRow>()) ?? undefined);
}

export async function readPassport(playerId: number, cursor: string | null, ctx: Ctx): Promise<PassportResponse> {
  const after = readCursor(cursor);
  const [who, stickers, stamps, count] = await ctx.env.GAME.batch([
    playerQuery(playerId, ctx),
    stickersQuery(playerId, ctx),
    stampsQuery(playerId, after, PAGE + 1, ctx),
    ctx.env.GAME.prepare('SELECT COUNT(*) AS n FROM stamps WHERE player_id = ?1').bind(playerId),
  ]);
  const rows = stamps.results as unknown as StampRow[];
  const page = rows.slice(0, PAGE);
  return {
    player: player(who.results[0] as unknown as PlayerRow | undefined),
    stickers: (stickers.results as unknown as StickerRow[]).map(toSticker),
    stamps: await toStamps(page, ctx),
    stampCount: (count.results[0] as { n: number }).n,
    nextStamps: rows.length > PAGE ? cursorOf(page[PAGE - 1]) : null,
  };
}

/** Everything in the passport, for the player to keep. */
export async function exportPlayer(playerId: number, ctx: Ctx): Promise<PlayerExport> {
  const who = await readPlayer(playerId, ctx);
  const stickers: PassportSticker[] = (await stickersQuery(playerId, ctx).all<StickerRow>()).results.map(toSticker);
  const stamps: Stamp[] = [];
  let after: ReturnType<typeof readCursor> = null;
  for (;;) {
    const { results }: { results: StampRow[] } = await stampsQuery(playerId, after, EXPORT_PAGE, ctx).all<StampRow>();
    stamps.push(...(await toStamps(results, ctx)));
    const last = results.at(-1);
    if (!last || results.length < EXPORT_PAGE) break;
    after = { day: last.first_day, placeId: last.place_id };
  }
  return { exportedAt: ctx.now().toISOString(), player: who, stickers, stamps };
}
