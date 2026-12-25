import { distanceKm } from '../../shared/geo.js';
import { IMAGE_FIELDS, type PicturePage } from '../../shared/pictures.js';
import type { LatLon } from '../../shared/types.js';
import type { Ctx } from '../modules.js';
import { upstream } from '../upstream.js';

/** The questions the server asks Wikimedia. Every one goes through server/upstream.ts, which paces them. */

/** Generous, because the player is never kept waiting this long: see details.ts. */
const TIMEOUT_MS = 9000;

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

const ask = async <P>(host: string, query: string, ctx: Ctx) =>
  ((await upstream.fetchJson(api(host, query), TIMEOUT_MS, ctx)) as Reply<P> | null)?.query ?? null;

const EN = 'en.wikipedia.org';

/** The opening of one article. Undefined when Wikimedia did not answer, null when there is no such article. */
export async function openingById(pageId: number, ctx: Ctx): Promise<Article | null | undefined> {
  const query = await ask<Page>(EN, `${OPENINGS}&pageids=${pageId}`, ctx);
  return query ? toArticle(query.pages?.[0], EN) : undefined;
}

/**
 * The article about a place, by trying its name in the ways Wikipedia titles
 * places, best first. An article about somewhere far away, or about a band or a
 * film that shares the name (it has no coordinates), is passed over.
 */
export async function openingByName(titles: readonly string[], near: LatLon, maxKm: number, ctx: Ctx, host = EN): Promise<Article | null | undefined> {
  const wanted = [...new Set(titles.filter(Boolean))];
  const query = await ask<Page>(host, `${OPENINGS}&titles=${list(wanted)}`, ctx);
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
export async function openingNear({ lat, lon }: LatLon, ctx: Ctx): Promise<Article | null | undefined> {
  const query = await ask<Page>(
    EN,
    `${OPENINGS}&generator=geosearch&ggscoord=${lat.toFixed(4)}%7C${lon.toFixed(4)}&ggsradius=10000&ggslimit=10`,
    ctx,
  );
  if (!query) return undefined;
  const found = (query.pages ?? []).map((page) => toArticle(page, EN)).filter((a): a is Article => !!a?.coordinates && a.text.length > 120);
  const km = (a: Article) => distanceKm({ lat, lon }, a.coordinates!);
  return found.sort((a, b) => km(a) - km(b))[0] ?? null;
}

/** A whole article as plain text, with "== Heading ==" lines between its sections. */
export async function wholeArticle(host: string, which: { pageId: number } | { title: string }, ctx: Ctx): Promise<Article | null | undefined> {
  const query = await ask<Page>(host, `${ABOUT}&${'pageId' in which ? `pageids=${which.pageId}` : `titles=${list([which.title])}`}`, ctx);
  return query ? toArticle(query.pages?.[0], host) : undefined;
}

/** The openings of the articles that best match a search, best first. */
export async function searchArticles(terms: string, ctx: Ctx, limit = 4): Promise<Article[] | undefined> {
  const query = await ask<Page>(EN, `${OPENINGS}&generator=search&gsrlimit=${limit}&gsrsearch=${encodeURIComponent(terms)}`, ctx);
  if (!query) return undefined;
  return (query.pages ?? [])
    .sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
    .map((page) => toArticle(page, EN))
    .filter((a): a is Article => a !== null);
}

/** The title of a Wikidata item's article in another language's Wikipedia. */
export async function titleIn(edition: string, wikidata: string, ctx: Ctx): Promise<string | null> {
  const reply = (await upstream.fetchJson(
    `https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&formatversion=2&props=sitelinks&sitefilter=${edition}wiki&ids=${wikidata}`,
    TIMEOUT_MS,
    ctx,
  )) as { entities?: Record<string, { sitelinks?: Record<string, { title?: string }> }> } | null;
  return Object.values(reply?.entities ?? {})[0]?.sitelinks?.[`${edition}wiki`]?.title ?? null;
}

/** Every picture in an article, with licences: one request instead of one per picture. */
export const picturesIn = async (pageId: number, ctx: Ctx): Promise<PicturePage[] | undefined> =>
  (await ask<PicturePage>(EN, `${IMAGE_FIELDS}&generator=images&gimlimit=50&pageids=${pageId}`, ctx))?.pages;

const COMMONS = 'commons.wikimedia.org';

/** Pictures on Commons taken within 10 km of a point. */
export const picturesNear = async ({ lat, lon }: LatLon, ctx: Ctx): Promise<PicturePage[] | undefined> =>
  (
    await ask<PicturePage>(
      COMMONS,
      `${IMAGE_FIELDS}&generator=geosearch&ggsnamespace=6&ggsradius=10000&ggslimit=40&ggscoord=${lat.toFixed(4)}%7C${lon.toFixed(4)}`,
      ctx,
    )
  )?.pages;

/** Pictures on Commons found by name. */
export const picturesNamed = async (terms: string, ctx: Ctx): Promise<PicturePage[] | undefined> =>
  (
    await ask<PicturePage>(
      COMMONS,
      `${IMAGE_FIELDS}&generator=search&gsrnamespace=6&gsrlimit=30&gsrsearch=${encodeURIComponent(`${terms} filetype:bitmap`)}`,
      ctx,
    )
  )?.pages;
