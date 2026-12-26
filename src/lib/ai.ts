import type {
  CardReport,
  CardRequest,
  CardResponse,
  CardSource,
  CardsResponse,
  EncyclopediaCard,
  WrittenCard,
} from '../../shared/contracts';
import type { Place, TopicCard } from '../../shared/types';
import { api, type ApiResult } from './api';
import { sentences } from './wiki';

/**
 * Topic cards for the browser. The server writes each card once and keeps it
 * for everyone, so all this has to do is ask, and always have something to show.
 *
 * Cards are held in memory only. A card that somebody reports can be taken out
 * of service, and a copy kept in this browser would outlive it.
 */
export type CardResult =
  | { kind: 'card'; card: TopicCard | WrittenCard }
  /** The encyclopedia's own words, sent by the server because no card could be written. */
  | { kind: 'encyclopedia'; card: EncyclopediaCard }
  /** The same, put together here because the server could not be reached. */
  | { kind: 'summary'; text: string; url?: string };

/** A little over the longest the server takes to write a card and check it. */
const CARD_TIMEOUT_MS = 50_000;
/** The longest anybody looks at the waiting page, however many requests are behind it. */
const READER_WAIT_MS = 25_000;
/** The longest wait before asking again when somebody else's card is still being written. */
const MAX_RETRY_WAIT_MS = 10_000;

const answers = new Map<string, CardResult>();
/** Requests made because somebody is waiting for the card. */
const asked = new Map<string, Promise<CardResult>>();
/** Requests made ahead of a click. The server may decline these, which gives null. */
const askedAhead = new Map<string, Promise<CardResult | null>>();
/** One request per place for the opening cards that are already stored. */
const openings = new Map<string, Promise<void>>();

const keyFor = (placeId: string, topicPath: readonly string[]) =>
  [placeId, ...topicPath].map((part) => part.trim().toLowerCase()).join('/');

const isText = (value: unknown): value is string => typeof value === 'string' && value.trim() !== '';

function isSource(value: unknown): value is CardSource {
  const s = value as CardSource | null;
  return !!s && isText(s.title) && typeof s.url === 'string' && s.url.startsWith('https://') && isText(s.site);
}

function isWrittenCard(value: unknown): value is WrittenCard {
  const c = value as WrittenCard | null;
  return (
    !!c &&
    isText(c.id) &&
    isText(c.title) &&
    isText(c.hook) &&
    Array.isArray(c.topicPath) &&
    Array.isArray(c.facts) &&
    c.facts.length === 3 &&
    c.facts.every(isText) &&
    Array.isArray(c.subtopics) &&
    c.subtopics.every(isText) &&
    Array.isArray(c.sources) &&
    c.sources.length > 0 &&
    c.sources.every(isSource)
  );
}

function isEncyclopediaCard(value: unknown): value is EncyclopediaCard {
  const c = value as EncyclopediaCard | null;
  return !!c && isText(c.title) && isText(c.text) && isSource(c.source);
}

/** What the server said, or null when it had nothing for us. */
function resultOf(answer: ApiResult<CardResponse | null>): CardResult | null {
  if (!answer.ok || !answer.data) return null;
  if ('card' in answer.data) return isWrittenCard(answer.data.card) ? { kind: 'card', card: answer.data.card } : null;
  return isEncyclopediaCard(answer.data.encyclopedia) ? { kind: 'encyclopedia', card: answer.data.encyclopedia } : null;
}

/** Only written cards are remembered, so anything else is asked for again the next time. */
function remember(key: string, result: CardResult): CardResult {
  if (result.kind === 'card') answers.set(key, result);
  return result;
}

const post = (body: CardRequest) => api.post<CardResponse | null>('/api/card', body, CARD_TIMEOUT_MS);

/** An answer, or the stand-in when the reader has waited long enough. The answer is still kept for the next time. */
function inTime(answer: Promise<CardResult>, standIn: () => CardResult): Promise<CardResult> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(standIn()), READER_WAIT_MS);
    void answer.then((result) => {
      clearTimeout(timer);
      resolve(result);
    });
  });
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** The stand-in when the server cannot help: the opening of the encyclopedia text. */
function summaryOf(place: Place, grounding: string): CardResult {
  const text = sentences(grounding || place.summary).slice(0, 3).join(' ');
  return text
    ? { kind: 'summary', text, url: place.summaryUrl }
    : { kind: 'summary', text: `Nothing more has been written about ${place.name} yet.` };
}

const openingsPath = (placeId: string) => `/api/cards?placeId=${encodeURIComponent(placeId)}`;

/** Fetches the opening cards already stored for a place, once. */
function loadOpenings(placeId: string): Promise<void> {
  let loading = openings.get(placeId);
  if (!loading) {
    loading = api.get<CardsResponse>(openingsPath(placeId)).then((answer) => {
      // Not kept when it failed, so the next visit tries again.
      if (!answer.ok) openings.delete(placeId);
      else if (Array.isArray(answer.data?.cards)) {
        for (const card of answer.data.cards) if (isWrittenCard(card)) remember(keyFor(placeId, card.topicPath), { kind: 'card', card });
      }
    });
    openings.set(placeId, loading);
  }
  return loading;
}

async function ask(place: Place, placeId: string, topicPath: readonly string[], grounding: string, key: string): Promise<CardResult> {
  // An opening card may be on its way already: stored, or asked for when the page opened.
  await openings.get(placeId);
  const early = answers.get(key) ?? (await askedAhead.get(key));
  if (early) return early;

  const body: CardRequest = { placeId, topicPath: [...topicPath] };
  let answer = await post(body);
  if (!answer.ok && answer.status === 503 && answer.retryAfterMs) {
    // Somebody else asked first and theirs is nearly done.
    await pause(Math.min(answer.retryAfterMs, MAX_RETRY_WAIT_MS));
    answer = await post(body);
  }
  return remember(key, resultOf(answer) ?? summaryOf(place, grounding));
}

/**
 * The card for a place and a trail of topics. Never rejects: when no card can
 * be had, or none has come after 25 seconds, it resolves with the
 * encyclopedia's own words instead.
 */
export function getCard(place: Place, topicPath: readonly string[], grounding: string): Promise<CardResult> {
  const { placeId } = place;
  // Without an id the server was already out of reach when the place was looked up.
  if (!placeId) return Promise.resolve(summaryOf(place, grounding));
  const key = keyFor(placeId, topicPath);
  const held = answers.get(key);
  if (held) return Promise.resolve(held);

  let pending = asked.get(key);
  if (!pending) {
    pending = ask(place, placeId, topicPath, grounding, key)
      .catch(() => summaryOf(place, grounding))
      .finally(() => asked.delete(key));
    asked.set(key, pending);
  }
  return inTime(pending, () => summaryOf(place, grounding));
}

/** Gets the opening card of each topic ready, so it is there when its object is clicked. */
export function prefetchCards(place: Place, topics: readonly string[], _grounding: string): void {
  const { placeId } = place;
  if (!placeId) return;
  void loadOpenings(placeId).then(() => {
    for (const topic of topics) {
      const key = keyFor(placeId, [topic]);
      if (answers.has(key) || asked.has(key) || askedAhead.has(key)) continue;
      const request = post({ placeId, topicPath: [topic], ahead: true })
        .then((answer) => {
          const result = resultOf(answer);
          return result && remember(key, result);
        })
        .catch(() => null)
        .finally(() => askedAhead.delete(key));
      askedAhead.set(key, request);
    }
  });
}

export type ReportOutcome = 'sent' | 'no_player' | 'failed';

/** Tells us something is wrong with a card, and forgets it, so the next visit gets whatever replaced it. */
export async function reportCard(card: WrittenCard, reason: CardReport['reason']): Promise<ReportOutcome> {
  const body: CardReport = { cardId: card.id, reason };
  const answer = await api.post<null>('/api/card/report', body);
  if (!answer.ok) return answer.status === 401 ? 'no_player' : 'failed';
  answers.delete(keyFor(card.placeId, card.topicPath));
  // The browser may keep the list this card came in for five minutes. Asking past that copy replaces it.
  const fresh = fetch(openingsPath(card.placeId), { cache: 'reload', signal: AbortSignal.timeout(8000) })
    .then(() => {}, () => {})
    .finally(() => openings.delete(card.placeId));
  openings.set(card.placeId, fresh);
  return 'sent';
}

/** Cards used to be kept in this browser. Clears out what is left of them. */
function clearOldCards(): void {
  try {
    const old = Object.keys(localStorage).filter((key) => key.startsWith('idig:card:'));
    for (const key of old) localStorage.removeItem(key);
  } catch {
    // Storage is blocked, so there is nothing in it.
  }
}
clearOldCards();
