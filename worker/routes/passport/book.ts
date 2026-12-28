import { HttpError } from '../../../server/http.js';
import type { Ctx } from '../../../server/modules.js';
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
  stamp_id: string;
  name: string;
  is_ocean: number;
  first_day: string;
  visits: number;
}

const playerQuery = (playerId: number, ctx: Ctx) =>
  ctx.env.GAME.prepare(
    `SELECT created_day, digs, EXISTS (SELECT 1 FROM passport_keys k WHERE k.player_id = p.player_id) AS has_key
       FROM players p WHERE player_id = ?1`,
  ).bind(playerId);

const stickersQuery = (playerId: number, ctx: Ctx) =>
  ctx.env.GAME.prepare('SELECT * FROM stickers WHERE player_id = ?1 ORDER BY found_at, sticker_id').bind(playerId);

/** Newest first. `after` is where the last page ended. */
const stampsQuery = (playerId: number, after: { day: string; id: string } | null, count: number, ctx: Ctx) =>
  ctx.env.GAME.prepare(
    `SELECT stamp_id, name, is_ocean, first_day, visits FROM stamps
      WHERE player_id = ?1 AND (?2 IS NULL OR (first_day, stamp_id) < (?2, ?3))
      ORDER BY first_day DESC, stamp_id DESC LIMIT ?4`,
  ).bind(playerId, after?.day ?? null, after?.id ?? null, count);

/** The passport was deleted between finding out whose it is and reading it. */
function player(row: PlayerRow | undefined): Player {
  if (!row) throw new HttpError(401, 'no_player');
  return { since: row.created_day, hasKey: row.has_key === 1, digs: row.digs };
}

const toStamp = (row: StampRow): Stamp => ({
  id: row.stamp_id,
  name: row.name,
  isOcean: row.is_ocean === 1,
  firstVisit: row.first_day,
  visits: row.visits,
});

/** Where a page of stamps ended, as the text the browser sends back to get the next one. */
const cursorOf = (row: StampRow) => `${row.first_day}~${row.stamp_id}`;
function readCursor(text: string | null) {
  if (text === null) return null;
  const parts = /^(\d{4}-\d\d-\d\d)~(.{1,120})$/.exec(text);
  if (!parts) throw new HttpError(400, 'bad_request');
  return { day: parts[1], id: parts[2] };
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
    stamps: page.map(toStamp),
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
    stamps.push(...results.map(toStamp));
    const last = results.at(-1);
    if (!last || results.length < EXPORT_PAGE) break;
    after = { day: last.first_day, id: last.stamp_id };
  }
  return { exportedAt: ctx.now().toISOString(), player: who, stickers, stamps };
}
