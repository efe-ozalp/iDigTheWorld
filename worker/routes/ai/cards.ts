import { requestCard, type Wanted } from '../../../ai/cards.js';
import { openingCards } from '../../../ai/store.js';
import { tidy } from '../../../ai/text.js';
import { HttpError, noContent, privateJson, publicJson, readObject } from '../../../server/http.js';
import type { Handler } from '../../../server/modules.js';
import type { CardsResponse, Lang } from '../../../shared/contracts.js';
import { MAX_TOPIC_DEPTH, TOPICS } from '../../../shared/types.js';

const bad = (): never => {
  throw new HttpError(400, 'bad_request');
};

const readPlaceId = (value: unknown): string =>
  typeof value === 'string' && /^(gn|sea|land):[\w-]{1,64}$/.test(value) ? value : bad();

const readLang = (value: unknown): Lang => (value === undefined || value === null || value === 'en' ? 'en' : bad());

function readTopicPath(value: unknown): string[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > MAX_TOPIC_DEPTH) return bad();
  const path = value.map((step: unknown) => (typeof step === 'string' ? tidy(step) : ''));
  if (path.some((step) => step === '' || step.length > 80)) return bad();
  return (TOPICS as readonly string[]).includes(path[0]) ? path : bad();
}

/** GET /api/cards: the opening cards already stored for a place. Never writes one. */
export const getCards: Handler = async (request, ctx) => {
  const query = new URL(request.url).searchParams;
  const body: CardsResponse = {
    cards: await openingCards(ctx.env.CONTENT, readPlaceId(query.get('placeId')), readLang(query.get('lang'))),
  };
  return publicJson(body, 300);
};

/** POST /api/card: one card, written now if nobody has asked for it before. */
export const postCard: Handler = async (request, ctx) => {
  const body = await readObject(request);
  if (body.ahead !== undefined && typeof body.ahead !== 'boolean') bad();
  const wanted: Wanted = {
    placeId: readPlaceId(body.placeId),
    topicPath: readTopicPath(body.topicPath),
    lang: readLang(body.lang),
    ahead: body.ahead === true,
  };
  const answer = await requestCard(wanted, request, ctx);
  return answer ? privateJson(answer) : noContent();
};
