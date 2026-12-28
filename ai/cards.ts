import { ai } from '../config/ai.js';
import { limits as limit } from '../config/limits.js';
import { dayOf, HttpError } from '../server/http.js';
import { limits } from '../server/limits.js';
import { log } from '../server/log.js';
import type { Ctx, SourceText } from '../server/modules.js';
import { places } from '../server/places.js';
import { players } from '../server/players.js';
import type { CardResponse, CardSource, EncyclopediaCard, Lang, PlaceId, WrittenCard } from '../shared/contracts.js';
import type { Place } from '../shared/types.js';
import { AiError, aiReady, getProvider } from './provider.js';
import { unsafeReason } from './safety.js';
import { BudgetError, committedMicrousd, capMicrousd, paidModels, SHARES } from './spend.js';
import { cardKey, offeredPath, publish, reject, release, stored, takeLease, type CardKey, type Lease } from './store.js';
import { encyclopediaPassage, writeCard } from './write.js';

/**
 * One card per place and path, for everyone, for good. The first visitor to ask
 * has it written; whoever asks at the same moment waits for that one.
 */

export interface Wanted {
  placeId: PlaceId;
  topicPath: string[];
  lang: Lang;
  /** Asked for before anyone clicked. May be declined to save budget. */
  ahead: boolean;
}

/** How long a second visitor waits for the first one's card. */
const WAIT_MS = 20_000;
const POLL_MS = 400;
/** Two calls to write and two to check, if it comes to that. */
const CARD_MS = 2 * ai.modelTimeoutMs;
const HOUR = 3600;

type Reason = Extract<CardResponse, { reason: unknown }>['reason'];

/** The answer to POST /api/card, or null when a request made ahead of a click is declined. */
export async function requestCard(wanted: Wanted, request: Request, ctx: Ctx): Promise<CardResponse | null> {
  const db = ctx.env.CONTENT;
  const place = await places.byId(wanted.placeId, ctx);
  if (!place) throw new HttpError(404, 'not_found');
  if (place.isOcean && wanted.topicPath[0] !== 'biosphere') throw new HttpError(409, 'not_offered');

  const key = await cardKey(wanted.placeId, wanted.topicPath, wanted.lang);
  const found = await stored(db, key);
  if (found.card) {
    if (!found.isCurrent && found.status === null) refresh(found.card.topicPath, place, key, ctx);
    return { card: found.card };
  }

  // Spelled the way the card above spells it, because this text is stored for everyone.
  const topicPath = wanted.topicPath.length === 1 ? wanted.topicPath : await offeredPath(db, wanted.placeId, wanted.topicPath, wanted.lang);
  if (!topicPath) throw new HttpError(409, 'not_offered');

  const instead = async (reason: Reason) => ({ encyclopedia: await encyclopedia(place, topicPath, ctx), reason }) as CardResponse;
  if (found.status === 'rejected' || found.status === 'retired') return instead('unsupported');
  if (!aiReady(ctx.env, 'card') || !aiReady(ctx.env, 'check')) return instead('failed');

  const share = wanted.ahead ? SHARES.ahead : SHARES.cards;
  if ((await committedMicrousd(ctx)) >= capMicrousd(ctx) * share) return wanted.ahead ? null : instead('budget');

  const giveUpAt = Date.now() + WAIT_MS;
  for (;;) {
    const lease = await takeLease(db, key, getProvider(ctx.env, 'card').model, Date.now());
    if (lease) {
      const writing = countNewCard(request, ctx, lease).then(() => writeAndStore(place, topicPath, lease, share, ctx));
      // Finished even if the visitor leaves, so what has been paid for is kept.
      ctx.waitUntil(writing.catch(() => {}));
      const outcome = await writing;
      if (outcome === 'budget' && wanted.ahead) return null;
      if (typeof outcome === 'string') return instead(outcome);
      return { card: outcome };
    }
    // Somebody else is on it. When they give up, or their lease runs out, the next turn of the loop takes over.
    const now = await stored(db, key);
    if (now.card) return { card: now.card };
    if (now.status === 'rejected' || now.status === 'retired') return instead('unsupported');
    if (Date.now() + POLL_MS > giveUpAt) throw new HttpError(503, 'busy', { retryAfter: 5 });
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
}

/** Counts a card about to be written against its player and network. Gives the lease back if that is one too many. */
async function countNewCard(request: Request, ctx: Ctx, lease: Lease): Promise<void> {
  const [player, network] = await Promise.all([players.current(request, ctx), limits.network(request, ctx)]);
  const allowed =
    (!player || (await limits.take('card', `player:${player.playerId}`, limit.newCardsPerHour, HOUR, ctx))) &&
    (await limits.take('card', `network:${network}`, limit.newCardsPerHourPerNetwork, HOUR, ctx));
  if (allowed) return;
  await release(ctx.env.CONTENT, lease);
  throw new HttpError(429, 'rate_limited', { retryAfter: 600 });
}

/** Rewrites a card from an older prompt after the old one has been sent, from the part of the budget for work done ahead. */
function refresh(topicPath: string[], place: Place, key: CardKey, ctx: Ctx): void {
  const work = async () => {
    if (!aiReady(ctx.env, 'card') || !aiReady(ctx.env, 'check')) return;
    if ((await committedMicrousd(ctx)) >= capMicrousd(ctx) * SHARES.ahead) return;
    const lease = await takeLease(ctx.env.CONTENT, key, getProvider(ctx.env, 'card').model, Date.now());
    if (lease) await writeAndStore(place, topicPath, lease, SHARES.ahead, ctx);
  };
  ctx.waitUntil(work().catch((error) => log.error('ai.refresh_failed', { error })));
}

/** Writes the card this lease is for. Always ends the lease: with a card, a rejection, or by giving it back. */
async function writeAndStore(place: Place, topicPath: string[], lease: Lease, share: number, ctx: Ctx): Promise<WrittenCard | Reason> {
  const db = ctx.env.CONTENT;
  try {
    const texts = await sourcesFor(place, topicPath, ctx);
    const written = await writeCard({ ...subjectOf(place), topicPath }, texts, {
      ask: paidModels(ctx, share),
      timeoutMs: ai.modelTimeoutMs,
      deadline: Date.now() + CARD_MS,
    });
    if (!written.ok) {
      // Without sources the card can still be written another day, when there are some.
      if (written.reason === 'no_source') await release(db, lease);
      else await reject(db, lease);
      log.info('ai.card_turned_down', { code: written.reason });
      return written.reason;
    }
    const card: WrittenCard = {
      id: lease.key.id,
      placeId: lease.key.placeId,
      placeName: place.name,
      topicPath,
      ...written.body,
      sources: written.sources.map(({ title, url, site, lang, licence }): CardSource => ({ title, url, site, lang, licence })),
      writtenOn: dayOf(ctx.now()),
    };
    if (await publish(db, lease, card, written.evidence)) return card;
    // Too slow: somebody else took over. Theirs is the one everyone gets.
    return (await stored(db, lease.key)).card ?? 'failed';
  } catch (error) {
    await release(db, lease);
    if (error instanceof BudgetError) return 'budget';
    log.warn('ai.card_failed', error instanceof AiError ? { code: error.kind } : { error });
    return 'failed';
  }
}

const subjectOf = (place: Place) => ({
  placeName: place.name,
  region: place.region ?? '',
  country: place.country,
  isOcean: place.isOcean,
});

async function sourcesFor(place: Place, topicPath: string[], ctx: Ctx): Promise<SourceText[]> {
  try {
    return await places.sources(place.placeId!, topicPath, ctx);
  } catch (error) {
    log.warn('ai.sources_failed', { error });
    return [];
  }
}

/** What the encyclopedia itself says, word for word, for when there is no card. Null when we have none of its words. */
async function encyclopedia(place: Place, topicPath: string[], ctx: Ctx): Promise<EncyclopediaCard | null> {
  const passage = encyclopediaPassage(topicPath, await sourcesFor(place, topicPath, ctx));
  if (passage) {
    const { title, url, site, lang, licence } = passage.source;
    return { placeId: place.placeId!, topicPath, title, text: passage.text, source: { title, url, site, lang, licence } };
  }
  // The summary is the encyclopedia's words too, and nobody has read them first either.
  if (!place.summary || unsafeReason(place.summary)) return null;
  return {
    placeId: place.placeId!,
    topicPath,
    title: place.name,
    text: place.summary,
    source: {
      title: place.name,
      url: place.summaryUrl || `https://en.wikipedia.org/wiki/Special:Search?search=${encodeURIComponent(place.name)}`,
      site: 'wikipedia',
      lang: 'en',
      licence: 'CC BY-SA 4.0',
    },
  };
}
