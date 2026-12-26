import { HttpError } from '../../../server/http.js';
import type { Ctx } from '../../../server/modules.js';
import type { LinkResponse } from '../../../shared/contracts.js';
import { readPlayer } from './book.js';

/**
 * Joining two passports into one, and deleting one for good.
 *
 * Every table that holds something about a player is named here or removed
 * together with the player (ON DELETE CASCADE). join.test.ts reads the tables
 * from the database itself and fails if a new one has been forgotten.
 */

/** Tables whose rows go with the player into the passport they join. A passport key is left behind, and so stops working. */
export const MOVED_TABLES = ['devices', 'digs', 'stamps', 'stickers', 'daily_players', 'card_reports'] as const;

/** Limits are counted under names like "digs:4503599627370497:12". The number is 16 random digits, so it can't be part of another. */
const forgetCounters = (playerId: number, ctx: Ctx) =>
  ctx.env.GAME.prepare('DELETE FROM counters WHERE instr(key, ?1) > 0').bind(String(playerId));

/** Which of the two passports' records of one day to keep: a claimed sticker first, then a found one, then the passport joined. */
const KEEP_OURS = `(daily_players.claimed_at IS NOT NULL
  OR (other.claimed_at IS NULL AND (daily_players.found_dig IS NOT NULL OR other.found_dig IS NULL)))`;

/**
 * Moves everything `from` has into `into`, then deletes `from`.
 *
 * It is one batch, so it happens completely or not at all: whatever fails, both
 * passports are as they were. Running it again afterwards changes nothing,
 * because by then `from` has no rows left. Where both have the same sticker or
 * stamp, the one in `into` stays, with the earlier date, and visits are added.
 */
export async function joinPlayers(from: number, into: number, ctx: Ctx): Promise<LinkResponse['added']> {
  const db = ctx.env.GAME;
  const both = (sql: string) => db.prepare(sql).bind(from, into);
  const [added] = await db.batch<{ stickers: number; stamps: number }>([
    both(
      `SELECT (SELECT COUNT(*) FROM stickers WHERE player_id = ?1
                AND sticker_id NOT IN (SELECT sticker_id FROM stickers WHERE player_id = ?2)) AS stickers,
              (SELECT COUNT(*) FROM stamps WHERE player_id = ?1
                AND place_id NOT IN (SELECT place_id FROM stamps WHERE player_id = ?2)) AS stamps`,
    ),
    both(
      `UPDATE players SET
         digs = players.digs + other.digs,
         created_day = MIN(players.created_day, other.created_day),
         seen_day = MAX(players.seen_day, other.seen_day)
       FROM players AS other WHERE players.player_id = ?2 AND other.player_id = ?1`,
    ),
    both(
      `UPDATE stickers SET found_at = MIN(stickers.found_at, other.found_at)
       FROM stickers AS other
       WHERE stickers.player_id = ?2 AND other.player_id = ?1 AND other.sticker_id = stickers.sticker_id`,
    ),
    both(
      `UPDATE stamps SET first_day = MIN(stamps.first_day, other.first_day), visits = stamps.visits + other.visits
       FROM stamps AS other
       WHERE stamps.player_id = ?2 AND other.player_id = ?1 AND other.place_id = stamps.place_id`,
    ),
    both(
      `UPDATE daily_players SET
         hints = daily_players.hints | other.hints,
         last_distance_km = COALESCE(daily_players.last_distance_km, other.last_distance_km),
         found_dig = CASE WHEN ${KEEP_OURS} THEN daily_players.found_dig ELSE other.found_dig END,
         found_at = CASE WHEN ${KEEP_OURS} THEN daily_players.found_at ELSE other.found_at END,
         claimed_at = COALESCE(daily_players.claimed_at, other.claimed_at)
       FROM daily_players AS other
       WHERE daily_players.player_id = ?2 AND other.player_id = ?1 AND other.day = daily_players.day`,
    ),
    // Rows that both had were combined above. OR IGNORE leaves the spare one behind, to go with the player.
    ...MOVED_TABLES.map((table) => both(`UPDATE OR IGNORE ${table} SET player_id = ?2 WHERE player_id = ?1`)),
    forgetCounters(from, ctx),
    db.prepare('DELETE FROM players WHERE player_id = ?1').bind(from),
  ]);
  return added.results[0];
}

/** Joins this device to the passport `into`, bringing along whatever passport it had. */
export async function joinDevice(
  device: { playerId: number } | { hash: Uint8Array; day: string },
  into: number,
  ctx: Ctx,
): Promise<LinkResponse> {
  try {
    let added = { stickers: 0, stamps: 0 };
    if ('hash' in device) {
      await ctx.env.GAME.prepare('INSERT INTO devices (token_hash, player_id, created_day) VALUES (?1, ?2, ?3)')
        .bind(device.hash, into, device.day)
        .run();
    } else if (device.playerId !== into) {
      added = await joinPlayers(device.playerId, into, ctx);
    }
    return { player: await readPlayer(into, ctx), added };
  } catch (err) {
    // The passport was deleted or joined to another in this very moment. Nothing was changed, and its key is no longer good.
    const still = await ctx.env.GAME.prepare('SELECT 1 FROM players WHERE player_id = ?1').bind(into).first();
    if (!still) throw new HttpError(404, 'not_found');
    throw err;
  }
}

/** Deletes every row about a player, on every device they had. */
export async function deletePlayer(playerId: number, ctx: Ctx): Promise<void> {
  await ctx.env.GAME.batch([
    forgetCounters(playerId, ctx),
    // Every other table goes with this row: each refers to it with ON DELETE CASCADE.
    ctx.env.GAME.prepare('DELETE FROM players WHERE player_id = ?1').bind(playerId),
  ]);
}
