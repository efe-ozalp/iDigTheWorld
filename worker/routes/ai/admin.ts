import { locate, restore, retire, rewrite, type CardStatus } from '../../../ai/store.js';
import { requireAdmin } from '../../../server/admin.js';
import { HttpError, privateJson, readObject } from '../../../server/http.js';
import type { Handler } from '../../../server/modules.js';
import type { CardReport, Day, WrittenCard } from '../../../shared/contracts.js';

/** One reported card, as GET /api/admin/reports lists it. */
export interface ReportedCard {
  cardId: string;
  /** "gone" when the card itself no longer exists. */
  status: CardStatus | 'gone';
  reports: Partial<Record<CardReport['reason'], number>>;
  lastDay: Day;
  /** The card as it was, or null while it waits to be rewritten. */
  card: WrittenCard | null;
  /** The quotes it was written from, to check it against its sources. */
  evidence: unknown;
}

/** GET /api/admin/reports: the 100 cards reported most recently, newest first. Who reported them is not shown. */
export const listReports: Handler = async (request, ctx) => {
  await requireAdmin(request, ctx);
  const { results } = await ctx.env.GAME.prepare(
    `SELECT card_id, MAX(day) AS last_day, SUM(reason = 'wrong') AS wrong, SUM(reason = 'unkind') AS unkind,
            SUM(reason = 'broken') AS broken, SUM(reason = 'other') AS other
       FROM card_reports GROUP BY card_id ORDER BY last_day DESC, card_id LIMIT 100`,
  ).all<{ card_id: string; last_day: string } & Record<CardReport['reason'], number>>();
  if (results.length === 0) return privateJson({ reports: [] });

  const marks = results.map((_, i) => `?${i + 1}`).join(', ');
  const found = await ctx.env.CONTENT.prepare(`SELECT card_id, status, body, evidence FROM cards WHERE card_id IN (${marks})`)
    .bind(...results.map((row) => row.card_id))
    .all<{ card_id: string; status: CardStatus; body: string | null; evidence: string | null }>();
  const cards = new Map(found.results.map((row) => [row.card_id, row]));

  const reports = results.map(({ card_id, last_day, wrong, unkind, broken, other }): ReportedCard => {
    const row = cards.get(card_id);
    return {
      cardId: card_id,
      status: row?.status ?? 'gone',
      reports: Object.fromEntries(Object.entries({ wrong, unkind, broken, other }).filter(([, count]) => count > 0)),
      lastDay: last_day,
      card: row?.body ? (JSON.parse(row.body) as WrittenCard) : null,
      evidence: row?.evidence ? JSON.parse(row.evidence) : null,
    };
  });
  return privateJson({ reports });
};

/** POST /api/admin/cards/:id with { "action": "rewrite" | "restore" | "retire" }. */
export const manageCard: Handler = async (request, ctx) => {
  await requireAdmin(request, ctx);
  const { action } = await readObject(request);
  const { id } = ctx.params;
  const db = ctx.env.CONTENT;
  if (action !== 'rewrite' && action !== 'restore' && action !== 'retire') throw new HttpError(400, 'bad_request');
  if (!(await locate(db, id))) throw new HttpError(404, 'not_found');

  if (action === 'retire') {
    await retire(db, id);
  } else {
    if (action === 'rewrite') await rewrite(db, id);
    else if (!(await restore(db, id))) throw new HttpError(409, 'wrong_state');
    // The reports have been dealt with. Left in place, the next one would take the card down again.
    await ctx.env.GAME.prepare('DELETE FROM card_reports WHERE card_id = ?1').bind(id).run();
  }
  return privateJson({ cardId: id, status: (await locate(db, id))?.status ?? 'gone' });
};
