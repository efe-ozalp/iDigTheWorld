import { locate, retire, retireAtOnce } from '../../../ai/store.js';
import { limits as limit } from '../../../config/limits.js';
import { dayOf, HttpError, noContent, readObject } from '../../../server/http.js';
import { limits } from '../../../server/limits.js';
import { log } from '../../../server/log.js';
import type { Handler } from '../../../server/modules.js';
import { players } from '../../../server/players.js';
import type { CardReport } from '../../../shared/contracts.js';

const REASONS: readonly CardReport['reason'][] = ['wrong', 'unkind', 'broken', 'other'];

/** This many different players take a card out of service. One is enough if it was unkind, for the first few cards of a day. */
const REPORTS_TO_RETIRE = 3;

/** Reports can hide a card from everyone, so nobody may send them by the hundred. */
const PER_PLAYER_HOUR = 10;
const PER_NETWORK_HOUR = 60;
const HOUR = 3600;

/** POST /api/card/report. Saying the same thing twice changes nothing. */
export const reportCard: Handler = async (request, ctx) => {
  const { cardId, reason } = await readObject(request);
  if (typeof cardId !== 'string' || !/^[0-9a-f]{32}$/.test(cardId)) throw new HttpError(400, 'bad_request');
  if (!(REASONS as readonly unknown[]).includes(reason)) throw new HttpError(400, 'bad_request');

  const player = await players.current(request, ctx);
  if (!player) throw new HttpError(401, 'no_player');
  if (!(await locate(ctx.env.CONTENT, cardId))) throw new HttpError(404, 'not_found');

  const allowed =
    (await limits.take('report', `player:${player.playerId}`, PER_PLAYER_HOUR, HOUR, ctx)) &&
    (await limits.take('report', `network:${await limits.network(request, ctx)}`, PER_NETWORK_HOUR, HOUR, ctx));
  if (!allowed) throw new HttpError(429, 'rate_limited', { retryAfter: 600 });

  const [, counted] = await ctx.env.GAME.batch<{ total: number; unkind: number }>([
    ctx.env.GAME.prepare('INSERT INTO card_reports (card_id, player_id, reason, day) VALUES (?1, ?2, ?3, ?4) ON CONFLICT DO NOTHING').bind(
      cardId,
      player.playerId,
      reason,
      dayOf(ctx.now()),
    ),
    ctx.env.GAME.prepare(`SELECT COUNT(*) AS total, SUM(reason = 'unkind') AS unkind FROM card_reports WHERE card_id = ?1`).bind(cardId),
  ]);
  const { total, unkind } = counted.results[0];
  if (total >= REPORTS_TO_RETIRE) {
    await retire(ctx.env.CONTENT, cardId);
    log.info('ai.card_retired', { count: total });
  } else if (reason === 'unkind' && unkind > 0) {
    const gone = await retireAtOnce(ctx.env.CONTENT, cardId, dayOf(ctx.now()), limit.cardsDownByOneReportPerDay);
    if (gone) log.info('ai.card_retired', { count: total });
    // Unless it was gone already, somebody may be emptying the library.
    else if ((await locate(ctx.env.CONTENT, cardId))?.status === 'live') log.error('ai.takedown_limit', { count: limit.cardsDownByOneReportPerDay });
  }
  return noContent();
};
