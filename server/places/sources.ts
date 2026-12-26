import { unsuitableWord } from '../../shared/suitable.js';
import type { Topic } from '../../shared/types.js';
import * as wikipedia from '../../shared/wikipedia.js';
import type { Ctx, SourceText } from '../modules.js';
import { COUNTRIES } from './countries.js';
import { ensureDetails } from './details.js';
import { type PlaceRow, readPlace } from './rows.js';
import { wikimediaFor } from './wikimedia.js';

/**
 * The text a card is written from: the parts of Wikipedia and Wikivoyage that
 * are about the card's own subject. Fetched once, kept in the sources table,
 * then cut to size for each card.
 */

const DAY_MS = 86_400_000;
const KEEP_DAYS = 90;
/** How long a card waits for its texts. What arrives later is stored for the next one. */
const PATIENCE_MS = 6500;
const LEASE_MS = 25_000;
const POLL_MS = 400;

const MAX_TOKENS = 3400;
/** No single text may crowd out the others. */
const MAX_TOKENS_EACH = 1500;
const OVERVIEW_TOKENS = 350;
/** The table's limit is 24 KB. */
const MAX_BODY_BYTES = 24_000;
/** Below this many characters, a place's own article says too little about a topic. */
const THIN_CHARS = 900;

const TOPICS: readonly Topic[] = ['cuisine', 'culture', 'history', 'biosphere'];

interface TopicWords {
  /** Headings in a Wikipedia article. The roots cover the larger European languages too. */
  sections: RegExp;
  /** Headings in a Wikivoyage guide. */
  guide: RegExp;
  /** The country's article on the topic, such as "Cuisine of Peru". */
  national: string;
  search: string;
}
const WORDS: Record<Topic, TopicWords> = {
  cuisine: {
    sections: /cuisine|food|gastronom|dish|culinar|agricult|econom|fishing|farming|cocina|cucina|küche|landwirtschaft|wirtschaft/i,
    guide: /^(eat|drink|buy)\b|food|cuisine|wine|beer|market/i,
    national: 'Cuisine',
    search: 'cuisine',
  },
  culture: {
    sections: /[ck]ultur|\barts?\b|musi[ckq]|festival|religi|tradi[tç]|demogra|language|ethnic|people|society|sport|archite[ck]t|fiestas|sehenswürdig|patrimoi?n|monument/i,
    guide: /^(do|see|learn|respect|talk)\b|culture|festival|music|event/i,
    national: 'Culture',
    search: 'culture',
  },
  history: {
    sections: /histor|histoire|geschicht|storia|etymolog|toponym|coloni|kingdom|sultanate|independen|\bwar\b|founding|origins?\b/i,
    guide: /^understand\b|histor/i,
    national: 'History',
    search: 'history',
  },
  biosphere: {
    sections: /geogra|climat?|klima|flora|fauna|wildlife|ecolog|environment|biodivers|natur|marine|geolog|conservation|physiogra|hydro/i,
    guide: /climate|wildlife|flora|fauna|nature|landscape|national park/i,
    national: 'Wildlife',
    search: 'wildlife',
  },
};

/** Country names that take "the" in a title: "Cuisine of the Philippines". */
const TAKES_THE = /^(United|Philippines|Netherlands|Bahamas|Maldives|Gambia|Seychelles|Comoros|Democratic|Dominican|Central|Republic|Czech|British|U\.?S\.? )|Islands?$/;
const named = (country: string) => {
  const name = country.replace(/^The /, '');
  return TAKES_THE.test(name) ? `the ${name}` : name;
};

// Cutting text to size.

/** A rough count that errs high. Alphabets other than Latin cost more, and scripts without spaces the most. */
export function tokensIn(text: string): number {
  const dense = text.match(/[\u0E00-\u109F\u1780-\u17FF\u3040-\u30FF\u3400-\u9FFF\uAC00-\uD7AF]/g)?.length ?? 0;
  const other = (text.match(/[^\u0000-\u024F\u2000-\u206F]/g)?.length ?? 0) - dense;
  return Math.ceil(dense * 1.3 + other / 1.9 + (text.length - dense - other) / 3.7);
}

/** The text up to so many tokens, ending at the end of a sentence where there is one. */
function cut(text: string, tokens: number): string {
  const all = tokensIn(text);
  if (all <= tokens) return text;
  const rough = text.slice(0, Math.floor((text.length * tokens) / all));
  const end = Math.max(rough.lastIndexOf('. '), rough.lastIndexOf('.\n'), rough.lastIndexOf('。'));
  return end > rough.length * 0.6 ? rough.slice(0, end + 1) : rough;
}

function cutBytes(text: string, bytes: number): string {
  const encoded = new TextEncoder().encode(text);
  return encoded.length <= bytes ? text : new TextDecoder().decode(encoded.subarray(0, bytes)).replace(/\uFFFD+$/, '');
}

const tidy = (text: string) => text.replace(/\n{2,}/g, '\n').trim();
/** Lists of links and references are of no use to a writer. */
const USELESS = /^==+ ?(see also|references|notes|external links|further reading|bibliography|sources|gallery|citations|go next|get in|get around|sleep|connect|stay safe)\b/i;

interface Section {
  heading: string;
  text: string;
}
/** An article's sections. One below another heading keeps that heading's name too: "Culture / Cuisine". */
function sectionsOf(article: string): Section[] {
  const parents: string[] = [];
  let skipping = 0;
  return article.split(/\n(?===+ ?[^=\n]+ ?==+)/).flatMap((text) => {
    const [, marks, title] = text.match(/^(==+) ?(.*?) ?==+/) ?? [];
    if (!marks) return [{ heading: '', text: tidy(text) }];
    const depth = marks.length - 2;
    if (skipping && marks.length > skipping) return [];
    skipping = USELESS.test(text) ? marks.length : 0;
    if (skipping) return [];
    parents.length = depth;
    parents[depth] = title;
    const body = tidy(text.replace(/^==+.*?==+\s*/, ''));
    return body ? [{ heading: parents.filter(Boolean).join(' / '), text: body }] : [];
  });
}
const asText = (sections: readonly Section[]) => sections.map((s) => (s.heading ? `${s.heading}: ${s.text}` : s.text)).join('\n');

/** The sections whose own heading, or a heading above it, is about a topic. Own headings come first. */
function sectionsOn(sections: readonly Section[], heading: RegExp): string {
  const own = (s: Section) => heading.test(s.heading.split(' / ').at(-1)!);
  const found = sections.filter((s) => s.heading && heading.test(s.heading));
  return asText([...found.filter(own), ...found.filter((s) => !own(s))]);
}

const wordsOf = (subject: string) =>
  (subject.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? []).filter((w) => !/^(with|from|that|this|their|the|and|about|into|over)$/.test(w));

/** The paragraphs of a text that mention a subject, best first by how often. Empty when none does. */
function partsAbout(text: string, subject: string, tokens: number): string {
  const words = wordsOf(subject);
  const scored = text
    .split('\n')
    .map((paragraph, index) => {
      const lower = paragraph.toLowerCase();
      const heading = lower.slice(0, Math.max(0, lower.indexOf(': ')));
      const hits = words.filter((w) => lower.includes(w));
      return { paragraph, index, score: hits.length * 4 + hits.filter((w) => heading.includes(w)).length * 6 };
    })
    .filter((p) => p.score >= Math.min(8, words.length * 4) && p.score > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index);
  const kept: typeof scored = [];
  let spent = 0;
  for (const part of scored) {
    if (spent >= tokens) break;
    kept.push({ ...part, paragraph: cut(part.paragraph, tokens - spent) });
    spent += tokensIn(part.paragraph);
  }
  return kept.sort((a, b) => a.index - b.index).map((p) => p.paragraph).join('\n');
}

// What is stored.

const LICENCE = 'CC BY-SA 4.0';

interface Text {
  topic: string;
  site: 'wikipedia' | 'wikivoyage';
  lang: string;
  title: string;
  url: string;
  revision?: number;
  body: string;
}

/** The text without the sentences that have no place on a page for children. Anyone can edit an article. */
const suitable = (text: string) =>
  unsuitableWord(text)
    ? text
        .split('\n')
        .map((paragraph) => paragraph.split(/(?<=[.!?。])\s+/).filter((sentence) => !unsuitableWord(sentence)).join(' '))
        .filter(Boolean)
        .join('\n')
    : text;

async function store(placeId: string, texts: readonly Text[], ctx: Ctx): Promise<void> {
  const db = ctx.env.CONTENT;
  const full = texts.map((t) => ({ ...t, body: suitable(t.body) })).filter((t) => t.body.length > 60);
  if (full.length === 0) return;
  const now = ctx.now().getTime();
  await db.batch(
    full.map((t) =>
      db
        .prepare(
          `INSERT INTO sources (place_id, topic, site, lang, title, url, revision, body, fetched_at)
           VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
           ON CONFLICT (place_id, topic, url) DO UPDATE SET
             title = excluded.title, revision = excluded.revision, body = excluded.body, fetched_at = excluded.fetched_at`,
        )
        .bind(placeId, t.topic, t.site, t.lang, t.title, t.url, t.revision ?? null, cutBytes(t.body, MAX_BODY_BYTES), now),
    ),
  );
}

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Runs a lookup unless it has been done, and remembers that it was, so that
 * "nothing is written about this" is asked only once. While one request is
 * looking, others wait for it. A lookup returns false when a source did not
 * answer; it is then tried again next time.
 */
async function once(placeId: string, topic: string, ctx: Ctx, until: number, look: () => Promise<boolean>): Promise<void> {
  const db = ctx.env.CONTENT;
  const now = ctx.now().getTime();
  // While a lookup runs, checked_at holds minus the time its lease ends.
  const mine = await db
    .prepare(
      `INSERT INTO source_checks (place_id, topic, checked_at) VALUES (?1, ?2, ?3)
       ON CONFLICT (place_id, topic) DO UPDATE SET checked_at = excluded.checked_at
        WHERE (checked_at > 0 AND checked_at < ?4) OR (checked_at < 0 AND -checked_at < ?5)
       RETURNING topic`,
    )
    .bind(placeId, topic, -(now + LEASE_MS), now - KEEP_DAYS * DAY_MS, now)
    .first();
  if (mine) {
    const done = await look().catch(() => false);
    await (done
      ? db.prepare('UPDATE source_checks SET checked_at = ?3 WHERE place_id = ?1 AND topic = ?2').bind(placeId, topic, now)
      : db.prepare('DELETE FROM source_checks WHERE place_id = ?1 AND topic = ?2').bind(placeId, topic)
    ).run();
    return;
  }
  const busy = db.prepare('SELECT 1 FROM source_checks WHERE place_id = ?1 AND topic = ?2 AND checked_at < 0').bind(placeId, topic);
  while ((await busy.first()) && Date.now() < until) await pause(POLL_MS);
}

// Where to look.

const EN = 'en.wikipedia.org';
const GUIDE = 'en.wikivoyage.org';

/** One article gives all four topics their sections, so all four are stored at once. */
function split(article: wikipedia.Article, site: Text['site'], lang: string): Text[] {
  const sections = sectionsOf(article.text);
  const base = { site, lang, title: article.title, url: article.url, revision: article.revision };
  return [
    { ...base, topic: 'overview', body: sections.find((s) => !s.heading)?.text ?? '' },
    ...TOPICS.map((topic) => ({ ...base, topic, body: sectionsOn(sections, site === 'wikivoyage' ? WORDS[topic].guide : WORDS[topic].sections) })),
  ];
}

/** The place's own articles: English Wikipedia, Wikivoyage, and the local Wikipedia when English says little. */
const lookAtPlace = (row: PlaceRow, ctx: Ctx) => async (): Promise<boolean> => {
  let { page, wikidata } = row;
  if (!page && !row.fetched_at) {
    // Which article is about this place is found out along with its photo.
    await ensureDetails(row, ctx);
    ({ page, wikidata } = (await readPlace(ctx.env.CONTENT, row.place_id)) ?? row);
  }
  const [english, guide] = await Promise.all([
    page ? wikipedia.wholeArticle(EN, { pageId: page }, wikimediaFor(ctx)) : null,
    row.guide ? wikipedia.wholeArticle(GUIDE, { pageId: row.guide }, wikimediaFor(ctx)) : null,
  ]);
  const texts = [...(english ? split(english, 'wikipedia', 'en') : []), ...(guide ? split(guide, 'wikivoyage', 'en') : [])];
  await store(row.place_id, texts, ctx);

  const edition = COUNTRIES[row.cc]?.[1];
  const item = english?.wikidata ?? wikidata;
  const said = texts.filter((t) => t.topic !== 'overview').reduce((sum, t) => sum + t.body.length, 0);
  if (edition && item && said < THIN_CHARS * 4) {
    const title = await wikipedia.titleIn(edition, item, wikimediaFor(ctx));
    const local = title ? await wikipedia.wholeArticle(`${edition}.wikipedia.org`, { title }, wikimediaFor(ctx)) : null;
    if (local) await store(row.place_id, split(local, 'wikipedia', edition), ctx);
  }
  return english !== undefined && guide !== undefined;
};

/** The country's own article on a topic, shared by every place in it. */
const lookAtCountry = (row: PlaceRow, topic: Topic, ctx: Ctx) => async (): Promise<boolean> => {
  const article = await wikipedia.wholeArticle(EN, { title: `${WORDS[topic].national} of ${named(row.country)}` }, wikimediaFor(ctx));
  if (article) {
    const { title, url, revision } = article;
    const body = asText(sectionsOf(article.text));
    await store(`land:${row.cc}`, [{ topic: `national/${topic}`, site: 'wikipedia', lang: 'en', title, url, revision, body }], ctx);
  }
  return article !== undefined;
};

/** Articles about the thing being dug into, wherever Wikipedia writes about it. */
const search = (row: PlaceRow, path: readonly string[], key: string, ctx: Ctx) => async (): Promise<boolean> => {
  const topic = path[0] as Topic;
  const subject = path.length > 1 ? path.at(-1)! : '';
  const wider = row.is_ocean ? row.name : row.country || row.name;
  const terms = subject ? [`${subject} ${wider}`, `${subject} ${WORDS[topic].search}`] : [`${WORDS[topic].search} ${row.name} ${row.is_ocean ? '' : row.region || row.country}`];
  // Something that shares a word with the subject but has nothing to do with the place would mislead the writer.
  const around = [row.name, row.region, row.country].filter(Boolean).map((n) => n.toLowerCase());
  const words = wordsOf(subject);
  const fits = (a: wikipedia.Article) => {
    const text = `${a.title}\n${a.text}`.toLowerCase();
    return !/^(list|index|outline) of/i.test(a.title) && (words.some((w) => a.title.toLowerCase().includes(w)) || around.some((n) => text.includes(n)));
  };
  for (const query of terms) {
    const found = await wikipedia.searchArticles(query, wikimediaFor(ctx));
    if (!found) return false;
    const good = found.filter(fits);
    if (good.length === 0) continue;
    await store(row.place_id, good.map((a) => ({ topic: key, site: 'wikipedia', lang: 'en', title: a.title, url: a.url, revision: a.revision, body: tidy(a.text) })), ctx);
    break;
  }
  return true;
};

// Putting a card's texts together.

type Stored = Text & { place_id: string };

async function read(wanted: readonly [placeId: string, topic: string][], ctx: Ctx): Promise<Stored[]> {
  const { results } = await ctx.env.CONTENT.prepare(
    `SELECT s.* FROM json_each(?1) want
       JOIN sources s ON s.place_id = want.value ->> 0 AND s.topic = want.value ->> 1
      WHERE s.place_id NOT IN (SELECT place_id FROM hidden_texts)
      ORDER BY want.key, s.site, s.lang <> 'en', s.source_id`,
  )
    .bind(JSON.stringify(wanted))
    .all<Stored>();
  return results;
}

export async function sourcesFor(row: PlaceRow, topicPath: readonly string[], ctx: Ctx): Promise<SourceText[]> {
  const topic = (TOPICS as readonly string[]).includes(topicPath[0]) ? (topicPath[0] as Topic) : 'history';
  const path = [topic, ...topicPath.slice(1)];
  const subject = path.length > 1 ? path.at(-1)! : '';
  /** Deeper cards are stored under their whole trail. */
  const key = path.length > 1 ? path.join('/').toLowerCase().slice(0, 400) : `search/${topic}`;
  const country = row.cc && !row.is_ocean ? `land:${row.cc}` : '';
  const until = Date.now() + PATIENCE_MS;

  const nearby = async () => {
    await once(row.place_id, 'overview', ctx, until, lookAtPlace(row, ctx));
    if (subject) return;
    // A village of which little is written: read about its region, and search for its name.
    const said = (await read([[row.place_id, topic]], ctx)).reduce((sum, t) => sum + t.body.length, 0);
    if (said >= THIN_CHARS) return;
    const region = row.area && row.area !== row.place_id && row.area !== country ? await readPlace(ctx.env.CONTENT, row.area) : null;
    await Promise.all([
      region && once(region.place_id, 'overview', ctx, until, lookAtPlace(region, ctx)),
      once(row.place_id, key, ctx, until, search(row, path, key, ctx)),
    ]);
  };
  const work = Promise.all([
    nearby(),
    country && once(country, `national/${topic}`, ctx, until, lookAtCountry(row, topic, ctx)),
    subject && once(row.place_id, key, ctx, until, search(row, path, key, ctx)),
  ]).catch(() => undefined);
  ctx.waitUntil(work);
  await Promise.race([work, pause(PATIENCE_MS)]);

  const wanted: [string, string][] = [
    ...(subject ? [[row.place_id, key] as [string, string]] : []),
    [row.place_id, topic],
    ...(row.area && row.area !== country && row.area !== row.place_id ? [[row.area, topic] as [string, string]] : []),
    ...(country ? [[country, `national/${topic}`] as [string, string], ...(country !== row.place_id ? [[country, topic] as [string, string]] : [])] : []),
    ...(subject ? [] : [[row.place_id, key] as [string, string]]),
    [row.place_id, 'overview'],
    ...(row.area && row.area !== row.place_id ? [[row.area, 'overview'] as [string, string]] : []),
  ];
  return compose(await read(wanted, ctx), row, subject, key);
}

/** Cuts the stored texts to the parts this card needs, best first, one entry per article. */
export function compose(stored: readonly Stored[], row: Pick<PlaceRow, 'place_id'>, subject: string, key: string): SourceText[] {
  const out = new Map<string, SourceText>();
  // The place's own opening keeps the writer true to where it is, so room is kept for it.
  let left = MAX_TOKENS - OVERVIEW_TOKENS;
  const seen = new Set<string>();
  for (const text of stored) {
    const overview = text.topic === 'overview';
    const own = text.place_id === row.place_id;
    // A wider place's opening is only for when there is nothing closer.
    if (overview && !own && out.size > 0) continue;
    if (seen.has(`${text.topic} ${text.url}`)) continue;
    seen.add(`${text.topic} ${text.url}`);
    if (overview && own) left += OVERVIEW_TOKENS;
    const room = Math.min(left, overview ? OVERVIEW_TOKENS : MAX_TOKENS_EACH);
    if (room < 60) continue;
    const about = subject && text.topic !== key && !overview;
    const body = about ? partsAbout(text.body, subject, Math.min(room, 900)) : cut(text.body, room);
    if (!body) continue;
    left -= tokensIn(body);
    const before = out.get(text.url);
    if (before) before.body += `\n${body}`;
    else out.set(text.url, { title: text.title, url: text.url, site: text.site, lang: text.lang, licence: LICENCE, body });
  }
  return [...out.values()];
}
