import { mkdir, writeFile } from 'node:fs/promises';
import { PLACES } from './places.js';

/**
 * Saves the source texts of the evaluation from English Wikipedia, politely:
 * one request every few seconds, and only for the places named on the command line, or
 * all of them. The texts are under CC BY-SA 4.0, and each file keeps the
 * title, address and revision of the page it is from.
 *
 *   node eval/fetch-sources.js [slug ...]
 *
 * The saved answers quote these texts word for word, so after fetching a place
 * again its answer usually has to be written again too.
 */

const HEADERS = { 'User-Agent': 'iDigTheWorld/1.0' };
/** About what places.sources() hands to the writer. */
const MAX_CHARS = 6000;
const PAUSE_MS = 4000;
const wanted = process.argv.slice(2);
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function article(title) {
  const query = new URLSearchParams({
    action: 'query',
    format: 'json',
    formatversion: '2',
    redirects: '1',
    prop: 'extracts|info|revisions',
    explaintext: '1',
    inprop: 'url',
    rvprop: 'ids|timestamp',
    titles: title,
  });
  const get = () => fetch(`https://en.wikipedia.org/w/api.php?${query}`, { headers: HEADERS, signal: AbortSignal.timeout(15_000) });
  let response = await get();
  if (response.status === 429) {
    // Asked too often: wait as long as we are told to, and try once more.
    await pause(Math.max(60, Number(response.headers.get('Retry-After')) || 0) * 1000);
    response = await get();
  }
  if (!response.ok) throw new Error(`${title}: HTTP ${response.status}`);
  const [page] = (await response.json()).query.pages;
  if (!page?.extract) throw new Error(`${title}: no such article`);
  return page;
}

/** The introduction, then the sections that fit, until there is enough. */
function excerpt(text, sections, room) {
  const [intro, ...rest] = text.split(/\n+(?=== [^=])/);
  let body = intro.trim();
  for (const section of rest) {
    const heading = /^== (.+?) ==/.exec(section)?.[1] ?? '';
    const holds = sections.test(heading) || [...section.matchAll(/^=== (.+?) ===/gm)].some((match) => sections.test(match[1]));
    if (holds && !/^(see also|references|notes|external links|further reading|sources|bibliography|gallery)/i.test(heading)) {
      body += `\n${section.trim()}`;
    }
  }
  body = body.replace(/\n{2,}/g, '\n');
  return body.length <= room ? body : body.slice(0, room).replace(/[^.]*$/, '');
}

await mkdir(new URL('cases/', import.meta.url), { recursive: true });
for (const { slug, place, topicPath, articles, sections } of PLACES) {
  if (wanted.length > 0 && !wanted.includes(slug)) continue;
  const sources = [];
  let room = MAX_CHARS;
  for (const title of articles) {
    if (room < 400) break;
    await pause(PAUSE_MS);
    const page = await article(title);
    const body = excerpt(page.extract, sections, articles.length > 1 && sources.length === 0 ? Math.min(room, 4000) : room);
    room -= body.length;
    sources.push({
      title: page.title,
      url: page.fullurl,
      site: 'wikipedia',
      lang: 'en',
      licence: 'CC BY-SA 4.0',
      revision: page.revisions?.[0]?.revid,
      body,
    });
  }
  const file = new URL(`cases/${slug}.json`, import.meta.url);
  await writeFile(file, `${JSON.stringify({ place: { ...place, summary: '', photoUrl: '', photoCredit: '' }, topicPath, sources }, null, 2)}\n`);
  console.log(slug, sources.map((source) => `${source.title} (${source.body.length})`).join(', '));
}
