import { ai } from '../config/ai.js';
import type { Day, Lang, PlaceId, WrittenCard } from '../shared/contracts.js';
import type { Supported } from './prompts/card-v1.js';
import { fold, tidy } from './text.js';

/**
 * The `cards` table: one row per place, path, language and prompt version.
 *
 *   writing   someone holds the lease and is writing it (or was, if it has run out)
 *   live      shown to everyone
 *   rejected  written twice and turned down; the place shows encyclopedia text
 *   retired   taken out of service by reports or an admin
 */

export type CardStatus = 'writing' | 'live' | 'rejected' | 'retired';

/** Long enough for a card to be written and checked twice. After it, another request may take over. */
export const LEASE_MS = 60_000;

/** How a path is stored and compared: "biosphere > waihi falls". */
export const pathKey = (path: readonly string[]): string =>
  path.map((step) => fold(tidy(step)).replace(/>/g, ' ').replace(/\s+/g, ' ').trim()).join(' > ');

/** Stable and opaque, so it can be sent to browsers and used to report a card. */
export async function cardId(placeId: PlaceId, key: string, lang: Lang, version: number): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify([placeId, key, lang, version])));
  return Array.from(new Uint8Array(digest).slice(0, 16), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** A card as it can be asked for: one place, one trail, one language. */
export interface CardKey {
  id: string;
  placeId: PlaceId;
  path: string;
  depth: number;
  lang: Lang;
}

export async function cardKey(placeId: PlaceId, topicPath: readonly string[], lang: Lang): Promise<CardKey> {
  const path = pathKey(topicPath);
  return { id: await cardId(placeId, path, lang, ai.cardPromptVersion), placeId, path, depth: topicPath.length, lang };
}

const parse = (body: string | null): WrittenCard | null => (body ? (JSON.parse(body) as WrittenCard) : null);

/** What is stored for a key: the row of the version in use, and the newest card that can be shown. */
export async function stored(db: D1Database, key: CardKey): Promise<{ status: CardStatus | null; card: WrittenCard | null; isCurrent: boolean }> {
  const { results } = await db
    .prepare(
      `SELECT card_id, status, body FROM cards
        WHERE place_id = ?1 AND lang = ?2 AND depth = ?3 AND path = ?4 ORDER BY prompt_version DESC`,
    )
    .bind(key.placeId, key.lang, key.depth, key.path)
    .all<{ card_id: string; status: CardStatus; body: string | null }>();
  const live = results.find((row) => row.status === 'live' && row.body);
  return {
    status: results.find((row) => row.card_id === key.id)?.status ?? null,
    card: live ? parse(live.body) : null,
    isCurrent: live?.card_id === key.id,
  };
}

/** The opening cards written with the prompt in use. An older one is left out, so that asking for it gets it rewritten. */
export async function openingCards(db: D1Database, placeId: PlaceId, lang: Lang): Promise<WrittenCard[]> {
  const { results } = await db
    .prepare(
      `SELECT body FROM cards
        WHERE place_id = ?1 AND lang = ?2 AND depth = 1 AND status = 'live' AND prompt_version = ?3 ORDER BY path`,
    )
    .bind(placeId, lang, ai.cardPromptVersion)
    .all<{ body: string }>();
  return results.map((row) => parse(row.body)!);
}

/**
 * The trail as the stored cards spell it, if the card above offers its last
 * step. Cards of any prompt version count, so a rewritten parent never strands
 * somebody who is already further down. Null when nothing offers it.
 */
export async function offeredPath(db: D1Database, placeId: PlaceId, topicPath: readonly string[], lang: Lang): Promise<string[] | null> {
  const wanted = pathKey(topicPath.slice(-1));
  const { results } = await db
    .prepare(
      `SELECT body FROM cards
        WHERE place_id = ?1 AND lang = ?2 AND depth = ?3 AND path = ?4 AND status = 'live' ORDER BY prompt_version DESC`,
    )
    .bind(placeId, lang, topicPath.length - 1, pathKey(topicPath.slice(0, -1)))
    .all<{ body: string }>();
  for (const { body } of results) {
    const parent = parse(body)!;
    const step = parent.subtopics.find((subtopic) => pathKey([subtopic]) === wanted);
    if (step) return [...parent.topicPath, step];
  }
  return null;
}

/** The right to write one card, held until a moment in time. */
export interface Lease {
  key: CardKey;
  until: number;
}

/**
 * Takes the right to write a card. Null when somebody else holds it, or it is
 * already settled. A lease can only be taken over once it has run out, so the
 * moment it ends also tells one lease on a card from the next.
 */
export async function takeLease(db: D1Database, key: CardKey, model: string, now: number): Promise<Lease | null> {
  const until = now + LEASE_MS;
  const row = await db
    .prepare(
      `INSERT INTO cards (card_id, place_id, path, depth, lang, prompt_version, model, status, lease_until, created_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 'writing', ?8, ?9)
       ON CONFLICT (card_id) DO UPDATE SET lease_until = excluded.lease_until, model = excluded.model, created_at = excluded.created_at
         WHERE cards.status = 'writing' AND cards.lease_until <= ?9
       RETURNING card_id`,
    )
    .bind(key.id, key.placeId, key.path, key.depth, key.lang, ai.cardPromptVersion, model, until, now)
    .first();
  return row ? { key, until } : null;
}

const HELD = `card_id = ?1 AND status = 'writing' AND lease_until = ?2`;

/** Stores a finished card. False when the lease had run out and somebody else took over. */
export async function publish(db: D1Database, lease: Lease, card: WrittenCard, evidence: readonly Supported[]): Promise<boolean> {
  const row = await db
    .prepare(`UPDATE cards SET status = 'live', lease_until = NULL, body = ?3, evidence = ?4 WHERE ${HELD} RETURNING card_id`)
    .bind(lease.key.id, lease.until, JSON.stringify(card), JSON.stringify(evidence))
    .first();
  return row !== null;
}

/** Records that no card could be written, so nobody pays for the same failure twice. */
export async function reject(db: D1Database, lease: Lease): Promise<void> {
  await db.prepare(`UPDATE cards SET status = 'rejected', lease_until = NULL WHERE ${HELD}`).bind(lease.key.id, lease.until).run();
}

/** Gives the lease back unused, so the next request can try. */
export async function release(db: D1Database, lease: Lease): Promise<void> {
  await db.prepare(`DELETE FROM cards WHERE ${HELD}`).bind(lease.key.id, lease.until).run();
}

/** Where a card sits, for the admin and for reports. Null for an unknown id. */
export async function locate(db: D1Database, id: string): Promise<{ status: CardStatus; card: WrittenCard | null } | null> {
  const row = await db.prepare('SELECT status, body FROM cards WHERE card_id = ?1').bind(id).first<{ status: CardStatus; body: string | null }>();
  return row ? { status: row.status, card: parse(row.body) } : null;
}

/** The same place, path and language as a card: itself and its other prompt versions. */
const SIBLINGS = `(place_id, lang, depth, path) IN (SELECT place_id, lang, depth, path FROM cards WHERE card_id = ?1)`;

/** Takes a card out of service, with its older versions, which would otherwise be shown in its place. A newer one stays. */
export async function retire(db: D1Database, id: string): Promise<void> {
  await db
    .prepare(
      `UPDATE cards SET status = 'retired'
        WHERE status = 'live' AND ${SIBLINGS} AND prompt_version <= (SELECT prompt_version FROM cards WHERE card_id = ?1)`,
    )
    .bind(id)
    .run();
}

/**
 * The same, on the word of one player. Only so many cards may go that way in a
 * day, counted in the statement itself, so many reports at once cannot pass
 * the limit. False when the limit is reached, or the card was already gone.
 */
export async function retireAtOnce(db: D1Database, id: string, day: Day, limit: number): Promise<boolean> {
  const { results } = await db
    .prepare(
      `UPDATE cards SET status = 'retired', taken_down_on = CASE WHEN card_id = ?1 THEN ?2 ELSE taken_down_on END
        WHERE status = 'live' AND ${SIBLINGS} AND prompt_version <= (SELECT prompt_version FROM cards WHERE card_id = ?1)
          AND (SELECT status FROM cards WHERE card_id = ?1) = 'live'
          AND (SELECT COUNT(*) FROM cards WHERE taken_down_on = ?2) < ?3
       RETURNING card_id`,
    )
    .bind(id, day, limit)
    .all();
  return results.length > 0;
}

/** How many cards one report each has taken down on a day. */
export async function takenDownAtOnce(db: D1Database, day: Day): Promise<number> {
  const row = await db.prepare('SELECT COUNT(*) AS total FROM cards WHERE taken_down_on = ?1').bind(day).first<{ total: number }>();
  return row?.total ?? 0;
}

/** Puts retired cards back, and says which. One without a text cannot be put back. */
export async function restore(db: D1Database, ids: readonly string[]): Promise<string[]> {
  const { results } = await db
    .prepare(
      `UPDATE cards SET status = 'live'
        WHERE card_id IN (SELECT value FROM json_each(?1)) AND body IS NOT NULL AND status IN ('live', 'retired')
       RETURNING card_id`,
    )
    .bind(JSON.stringify(ids))
    .all<{ card_id: string }>();
  return results.map((row) => row.card_id);
}

/** Clears a card away, so that it is written afresh the next time somebody asks for it. */
export async function rewrite(db: D1Database, id: string): Promise<void> {
  await db.batch([
    db.prepare(`UPDATE cards SET status = 'retired' WHERE status = 'live' AND ${SIBLINGS}`).bind(id),
    // Only the version in use can be written again. An older one simply stays retired.
    db
      .prepare(
        `UPDATE cards SET status = 'writing', lease_until = 0, body = NULL, evidence = NULL
          WHERE prompt_version = ?2 AND status IN ('retired', 'rejected') AND ${SIBLINGS}`,
      )
      .bind(id, ai.cardPromptVersion),
  ]);
}
