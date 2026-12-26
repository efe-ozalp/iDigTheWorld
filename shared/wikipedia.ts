import { distanceKm } from './geo.js';
import { IMAGE_FIELDS, type PicturePage } from './pictures.js';
import type { LatLon } from './types.js';

/**
 * The questions asked of Wikimedia, and how its answers are read. The server
 * asks them, paced by server/upstream.ts, and keeps what it learns. A browser
 * asks them itself only when the server has nothing.
 */

/** Fetches an address as JSON. Resolves with null when there was no answer, and never rejects. */
export type Get = (url: string) => Promise<unknown | null>;

export interface Article {
  pageId: number;
  title: string;
  url: string;
  /** Plain text. The opening only, unless the whole article was asked for. */
  text: string;
  /** File name of its lead picture, when that is free. */
  lead?: string;
  wikidata?: string;
  coordinates?: LatLon;
  revision?: number;
}

interface Page {
  pageid?: number;
  title: string;
  index?: number;
  missing?: boolean;
  extract?: string;
  pageimage?: string;
  pageprops?: { wikibase_item?: string; disambiguation?: string };
  coordinates?: { lat: number; lon: number }[];
  fullurl?: string;
  lastrevid?: number;
}

interface Reply<P> {
  query?: {
    pages?: P[];
    normalized?: { from: string; to: string }[];
    redirects?: { from: string; to: string }[];
  };
}

const api = (host: string, query: string) => `https://${host}/w/api.php?action=query&format=json&formatversion=2&${query}`;
const list = (values: readonly (string | number)[]) => values.map((v) => encodeURIComponent(String(v).replace(/\|/g, ' '))).join('%7C');

const ABOUT =
  'redirects=1&prop=extracts%7Cpageimages%7Cpageprops%7Ccoordinates%7Cinfo&explaintext=1&exsectionformat=wiki&piprop=name&ppprop=wikibase_item%7Cdisambiguation&inprop=url';
const OPENINGS = `${ABOUT}&exintro=1&exlimit=max&colimit=max&pilimit=max`;

function toArticle(page: Page | undefined, host: string): Article | null {
  if (!page?.pageid || page.missing || page.pageprops?.disambiguation !== undefined || !page.extract?.trim()) return null;
  const at = page.coordinates?.[0];
  return {
    pageId: page.pageid,
    title: page.title,
    url: page.fullurl ?? `https://${host}/wiki/${encodeURIComponent(page.title.replace(/ /g, '_'))}`,
    text: page.extract,
    lead: page.pageimage,
    wikidata: page.pageprops?.wikibase_item,
    coordinates: at && { lat: at.lat, lon: at.lon },
    revision: page.lastrevid,
  };
}

/** Nothing found comes back without a "query" at all, which is an answer too. */
async function ask<P>(host: string, query: string, get: Get): Promise<NonNullable<Reply<P>['query']> | null> {
  const reply = (await get(api(host, query))) as Reply<P> | null;
  return reply && !('error' in reply) ? (reply.query ?? {}) : null;
}

const EN = 'en.wikipedia.org';

/** The opening of one article. Undefined when Wikimedia did not answer, null when there is no such article. */
export async function openingById(pageId: number, get: Get): Promise<Article | null | undefined> {
  const query = await ask<Page>(EN, `${OPENINGS}&pageids=${pageId}`, get);
  return query ? toArticle(query.pages?.[0], EN) : undefined;
}

/**
 * The article about a place, by trying its name in the ways Wikipedia titles
 * places, best first. An article about somewhere far away, or about a band or a
 * film that shares the name (it has no coordinates), is passed over.
 */
export async function openingByName(titles: readonly string[], near: LatLon, maxKm: number, get: Get, host = EN): Promise<Article | null | undefined> {
  const wanted = [...new Set(titles.filter(Boolean))];
  const query = await ask<Page>(host, `${OPENINGS}&titles=${list(wanted)}`, get);
  if (!query) return undefined;
  const follow = (title: string) => {
    const normal = query.normalized?.find((n) => n.from === title)?.to ?? title;
    return query.redirects?.find((r) => r.from === normal)?.to ?? normal;
  };
  for (const title of wanted) {
    const article = toArticle(query.pages?.find((page) => page.title === follow(title)), host);
    if (article?.coordinates && distanceKm(near, article.coordinates) <= maxKm) return article;
  }
  return null;
}

/** The article about whatever lies nearest a point, within 10 km. */
export async function openingNear({ lat, lon }: LatLon, get: Get): Promise<Article | null | undefined> {
  const query = await ask<Page>(
    EN,
    `${OPENINGS}&generator=geosearch&ggscoord=${lat.toFixed(4)}%7C${lon.toFixed(4)}&ggsradius=10000&ggslimit=10`,
    get,
  );
  if (!query) return undefined;
  const found = (query.pages ?? []).map((page) => toArticle(page, EN)).filter((a): a is Article => !!a?.coordinates && a.text.length > 120);
  const km = (a: Article) => distanceKm({ lat, lon }, a.coordinates!);
  return found.sort((a, b) => km(a) - km(b))[0] ?? null;
}

/** A whole article as plain text, with "== Heading ==" lines between its sections. */
export async function wholeArticle(host: string, which: { pageId: number } | { title: string }, get: Get): Promise<Article | null | undefined> {
  const query = await ask<Page>(host, `${ABOUT}&${'pageId' in which ? `pageids=${which.pageId}` : `titles=${list([which.title])}`}`, get);
  return query ? toArticle(query.pages?.[0], host) : undefined;
}

/** The openings of the articles that best match a search, best first. */
export async function searchArticles(terms: string, get: Get, limit = 4): Promise<Article[] | undefined> {
  const query = await ask<Page>(EN, `${OPENINGS}&generator=search&gsrlimit=${limit}&gsrsearch=${encodeURIComponent(terms)}`, get);
  if (!query) return undefined;
  return (query.pages ?? [])
    .sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
    .map((page) => toArticle(page, EN))
    .filter((a): a is Article => a !== null);
}

/** The title of a Wikidata item's article in another language's Wikipedia. */
export async function titleIn(edition: string, wikidata: string, get: Get): Promise<string | null> {
  const reply = (await get(
    `https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&formatversion=2&props=sitelinks&sitefilter=${edition}wiki&ids=${wikidata}`,
  )) as { entities?: Record<string, { sitelinks?: Record<string, { title?: string }> }> } | null;
  return Object.values(reply?.entities ?? {})[0]?.sitelinks?.[`${edition}wiki`]?.title ?? null;
}

async function pictures(host: string, query: string, get: Get): Promise<PicturePage[] | undefined> {
  const reply = await ask<PicturePage>(host, `${IMAGE_FIELDS}&${query}`, get);
  return reply ? (reply.pages ?? []) : undefined;
}

/** Every picture in an article, with licences: one request instead of one per picture. */
export const picturesIn = (pageId: number, get: Get) => pictures(EN, `generator=images&gimlimit=50&pageids=${pageId}`, get);

const COMMONS = 'commons.wikimedia.org';

/** Pictures on Commons taken within 10 km of a point. */
export const picturesNear = ({ lat, lon }: LatLon, get: Get) =>
  pictures(COMMONS, `generator=geosearch&ggsnamespace=6&ggsradius=10000&ggslimit=40&ggscoord=${lat.toFixed(4)}%7C${lon.toFixed(4)}`, get);

/** Pictures on Commons found by name. */
export const picturesNamed = (terms: string, get: Get) =>
  pictures(COMMONS, `generator=search&gsrnamespace=6&gsrlimit=30&gsrsearch=${encodeURIComponent(`${terms} filetype:bitmap`)}`, get);
