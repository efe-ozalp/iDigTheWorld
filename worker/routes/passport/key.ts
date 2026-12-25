import { dayOf } from '../../../server/http.js';
import type { Ctx } from '../../../server/modules.js';
import { hmac, secret } from '../../../server/secrets.js';
import { KEY_WORDS, keyLetters } from '../../../shared/passport.js';
import { PASSPORT_WORDS } from '../../../shared/passportWords.js';

/** Six words that open a passport on another device. Only a keyed hash of them is stored. */

/** 2,048 words is exactly 11 bits, so the low 11 bits of a random number pick each word equally often. */
export const newKey = (): string =>
  Array.from(crypto.getRandomValues(new Uint16Array(KEY_WORDS)), (n) => PASSPORT_WORDS[n & 2047]).join(' ');

/** Named "passport-key:" so that a key and a device's token can never have the same hash. */
const hashOf = (key: string, ctx: Ctx) => hmac(secret(ctx.env, 'COOKIE_SECRET'), `passport-key:${keyLetters(key)}`);

/** Makes a key for a player. Any earlier one stops working. */
export async function makeKey(playerId: number, ctx: Ctx): Promise<string> {
  const key = newKey();
  await ctx.env.GAME.prepare(
    `INSERT INTO passport_keys (player_id, key_hash, created_day) VALUES (?1, ?2, ?3)
     ON CONFLICT (player_id) DO UPDATE SET key_hash = excluded.key_hash, created_day = excluded.created_day`,
  )
    .bind(playerId, await hashOf(key, ctx), dayOf(ctx.now()))
    .run();
  return key;
}

/** Whose key this is. A misspelt key, a made-up one and one that has been replaced all take the same path to null. */
export async function playerWithKey(key: string, ctx: Ctx): Promise<number | null> {
  const row = await ctx.env.GAME.prepare('SELECT player_id FROM passport_keys WHERE key_hash = ?1')
    .bind(await hashOf(key, ctx))
    .first<{ player_id: number }>();
  return row?.player_id ?? null;
}
