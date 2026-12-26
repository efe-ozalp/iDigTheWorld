/**
 * Chooses the places good enough to hide a daily sticker in, and writes
 * data/world/candidates.tsv and aliases.tsv.
 *
 *   node data/candidates.mjs <work folder>
 *
 * First offline: the best known places of every UN subregion, spread over its
 * countries, from what data/build.sh has downloaded. Then about 200 requests to
 * Wikimedia for their articles and pictures, one at a time. A client that names
 * no contact may ask 10 times a minute, which takes 25 minutes; with CONTACT set
 * to a shared address it takes 5. Answers are kept in the work folder, so a run
 * that was stopped carries on where it was. The scores are worked out here, not
 * on the server.
 */
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { bestPicture, IMAGE_FIELDS, isPossible, OCEAN_FALLBACK } from '../shared/pictures.ts';

const here = dirname(fileURLToPath(import.meta.url));
const work = process.argv[2];
if (!work) throw new Error('Usage: node data/candidates.mjs <work folder>');

/** How many places to look into for each subregion. About nine in ten are good enough to keep. */
const PER_SUBREGION = 115;
/** In the first round, so that one country does not fill its subregion. */
const PER_COUNTRY = 0.3;
const PER_REGION = 4;
const APART_KM = 40;
/** The farthest swim an ocean place may ask for. */
const SWIM_KM = 600;

/** The United Nations' geoscheme (M49). Taiwan and Kosovo are not in it and are placed with their neighbours. */
const SUBREGIONS = {
  AF: {
    'Northern Africa': 'DZ EG LY MA SD TN EH',
    'Western Africa': 'BJ BF CV CI GM GH GN GW LR ML MR NE NG SH SN SL TG',
    'Middle Africa': 'AO CM CF TD CG CD GQ GA ST',
    'Eastern Africa': 'BI KM DJ ER ET KE MG MW MU YT MZ RE RW SC SO SS UG TZ ZM ZW TF IO',
    'Southern Africa': 'BW SZ LS NA ZA',
  },
  AN: { Antarctica: 'AQ' },
  AS: {
    'Eastern Asia': 'CN HK MO KP JP MN KR TW',
    'South-eastern Asia': 'BN KH ID LA MY MM PH SG TH TL VN',
    'Southern Asia': 'AF BD BT IN IR MV NP PK LK',
    'Central Asia': 'KZ KG TJ TM UZ',
    'Western Asia': 'AM AZ BH CY GE IQ IL JO KW LB OM QA SA PS SY TR AE YE',
  },
  EU: {
    'Northern Europe': 'AX DK EE FO FI GG IS IE IM JE LV LT NO SJ SE GB',
    'Western Europe': 'AT BE FR DE LI LU MC NL CH',
    'Southern Europe': 'AL AD BA HR GI GR VA IT MT ME MK PT SM RS SI ES XK',
    'Eastern Europe': 'BY BG CZ HU PL MD RO RU SK UA',
  },
  NA: {
    'Northern America': 'BM CA GL PM US',
    'Central America': 'BZ CR SV GT HN MX NI PA',
    Caribbean: 'AI AG AW BS BB BQ VG KY CU CW DM DO GD GP HT JM MQ MS PR BL KN LC MF VC SX TT TC VI',
  },
  OC: {
    'Australia and New Zealand': 'AU NZ CX CC NF HM',
    Melanesia: 'FJ NC PG SB VU',
    Micronesia: 'GU KI MH FM NR MP PW UM',
    Polynesia: 'AS CK PF NU PN WS TK TO TV WF',
  },
  SA: { 'South America': 'AR BO BR CL CO EC FK GF GY PY PE SR UY VE GS BV' },
};
const WHERE = {};
for (const [continent, list] of Object.entries(SUBREGIONS)) {
  for (const [subregion, codes] of Object.entries(list)) for (const cc of codes.split(' ')) WHERE[cc] = { continent, subregion };
}

// Reading what is already on disk.

const tsv = (path) => {
  const [head, ...lines] = readFileSync(path, 'utf8').trimEnd().split('\n').filter((l) => !l.startsWith('#'));
  const columns = head.split('\t');
  return lines.map((line) => Object.fromEntries(line.split('\t').map((cell, i) => [columns[i], cell])));
};
const leftOut = { country: new Set(), region: new Set(), place: new Set(), sea: new Set(), words: new Set() };
for (const { kind, value } of tsv(join(here, 'left-out.tsv'))) leftOut[kind].add(value);
const WORDS = [...leftOut.words].join('|').replaceAll(' ', '[ -]');

const areas = tsv(join(here, 'world/areas.tsv'));
const regions = new Map(tsv(join(here, 'world/regions.tsv')).map((r) => [r.code, r]));
const countries = new Map();
const countryIds = new Map();
for (const line of readFileSync(join(work, 'geonames/countryInfo.txt'), 'utf8').split('\n')) {
  const a = line.split('\t');
  if (!line.startsWith('#') && a.length > 16) countries.set(a[0], a[4]), countryIds.set(a[16], a[0]);
}
const lines = (path) => createInterface({ input: createReadStream(path), crlfDelay: Infinity });

function km(a, b) {
  const r = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * r) / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lon - a.lon) * r) / 2) ** 2;
  return 12742 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Every place with an article, and the picture that leads it. */
async function known() {
  const db = new DatabaseSync(join(work, 'gazetteer.sqlite'), { readOnly: true });
  const rows = db
    .prepare('SELECT g.id, name, lat, lon, code, cc, admin1, population, tz, page, guide, wikidata FROM articles a JOIN gazetteer g ON g.id = a.id WHERE page IS NOT NULL')
    .all();
  db.close();
  const byItem = new Map(rows.map((r) => [r.wikidata, r]));
  for (const area of areas) if (area.clock === 'ship' && area.page) byItem.set(area.wikidata, area);
  for await (const line of lines(join(work, 'pages.tsv'))) {
    const at = line.indexOf('\t');
    const row = byItem.get(line.slice(0, at));
    if (row) row.lead = line.slice(line.lastIndexOf('\t') + 1);
  }
  // In how many languages a place has a name says how widely it is known.
  const byId = new Map(rows.map((r) => [String(r.id), r]));
  for (const r of rows) r.names = new Map();
  const NOT_A_LANGUAGE = new Set(['', 'link', 'wkdt', 'post', 'iata', 'icao', 'faac', 'tcid', 'unlc', 'abbr', 'piny', 'phon', 'fr_1793']);
  const regionNames = new Map();
  const regionIds = new Map();
  for (const line of readFileSync(join(work, 'geonames/admin1CodesASCII.txt'), 'utf8').split('\n')) {
    const [code, , , id] = line.split('\t');
    if (id) regionIds.set(id, code);
  }
  for await (const line of lines(join(work, 'geonames/alternateNamesV2.txt'))) {
    const a = line.split('\t', 4);
    const row = byId.get(a[1]);
    if (row && !(NOT_A_LANGUAGE.has(a[2]) && a[2] !== '')) row.names.set(a[3], a[2]);
    const code = regionIds.get(a[1]);
    if (code && !(NOT_A_LANGUAGE.has(a[2]) && a[2] !== '')) (regionNames.get(code) ?? regionNames.set(code, new Set()).get(code)).add(a[3]);
  }
  for (const r of rows) r.languages = new Set([...r.names.values()].filter(Boolean)).size;
  return { rows, regionNames };
}

const allowed = (r) => !leftOut.country.has(r.cc) && !leftOut.region.has(`${r.cc}.${r.admin1}`) && !leftOut.place.has(String(r.id));

/** The best known places of each subregion, spread over its countries, their regions and the map. */
function choose(rows) {
  const fame = (r) =>
    Math.min(r.languages, 60) + (r.guide ? 25 : 0) + Math.min(15, Math.log2((r.population || 1) / 500)) + (r.lead && isPossible(r.lead) ? 20 : 0);
  const groups = new Map();
  for (const row of rows) {
    if (!WHERE[row.cc] || !allowed(row)) continue;
    const { subregion } = WHERE[row.cc];
    (groups.get(subregion) ?? groups.set(subregion, []).get(subregion)).push({ ...row, fame: fame(row) });
  }
  const chosen = [];
  for (const group of groups.values()) {
    group.sort((a, b) => b.fame - a.fame);
    const taken = [];
    const count = {};
    for (const strict of [true, false]) {
      for (const row of group) {
        if (taken.length >= PER_SUBREGION) break;
        const region = `${row.cc}.${row.admin1}`;
        if (taken.includes(row) || taken.some((t) => km(t, row) < APART_KM)) continue;
        if (strict && ((count[row.cc] ?? 0) >= PER_SUBREGION * PER_COUNTRY || (count[region] ?? 0) >= PER_REGION)) continue;
        count[row.cc] = (count[row.cc] ?? 0) + 1;
        count[region] = (count[region] ?? 0) + 1;
        taken.push(row);
      }
    }
    chosen.push(...taken);
  }
  return chosen;
}

/** Seas, gulfs and straits with somewhere to swim ashore. */
function chooseSeas(byId) {
  const flat = JSON.parse(readFileSync(join(here, '../server/places/coast.json'), 'utf8'));
  const shores = [];
  for (let i = 0; i < flat.length; i += 3) if (flat[i]) shores.push({ id: flat[i], lat: flat[i + 1] / 1000, lon: flat[i + 2] / 1000 });
  return areas.flatMap((area) => {
    if (area.clock !== 'ship' || !area.page || leftOut.sea.has(area.name)) return [];
    const at = { lat: Number(area.lat), lon: Number(area.lon) };
    const [nearest] = shores.map((s) => ({ ...s, km: km(at, s) })).sort((a, b) => a.km - b.km);
    const ashore = byId.get(nearest.id);
    if (nearest.km < 15 || nearest.km > SWIM_KM || !ashore || !WHERE[ashore.cc] || !allowed(ashore)) return [];
    return [{ ...area, ...at, cc: ashore.cc, sea: true }];
  });
}

// Asking Wikimedia.

const CONTACT = process.env.CONTACT?.trim();
const GAP_MS = CONTACT ? 1050 : 6500;
const AGENT = `iDigTheWorld/1.0${CONTACT ? ` (${CONTACT})` : ''}`;
const pause = (ms) => new Promise((done) => setTimeout(done, ms));
let last = 0;
let asked = 0;

/** One answer, from the work folder or the network. POST, because the lists of titles are long. */
async function ask(host, params) {
  const body = new URLSearchParams({ action: 'query', format: 'json', formatversion: '2', ...params }).toString();
  const folder = join(work, 'wikimedia');
  mkdirSync(folder, { recursive: true });
  const path = join(folder, `${createHash('sha1').update(host + body).digest('hex')}.json`);
  if (existsSync(path)) return JSON.parse(readFileSync(path, 'utf8'));
  for (let attempt = 1; attempt <= 6; attempt++) {
    await pause(Math.max(0, last + GAP_MS - Date.now()));
    last = Date.now();
    asked++;
    try {
      const reply = await fetch(`https://${host}/w/api.php`, {
        method: 'POST',
        headers: { 'User-Agent': AGENT, 'Content-Type': 'application/x-www-form-urlencoded', 'Accept-Encoding': 'gzip' },
        body,
        signal: AbortSignal.timeout(70_000),
      });
      if (reply.ok) {
        const answer = await reply.json();
        if (!answer.error) {
          writeFileSync(`${path}.part`, JSON.stringify(answer));
          renameSync(`${path}.part`, path);
          return answer;
        }
      }
      const wait = Math.max(Number(reply.headers.get('Retry-After')) || 0, 10 * attempt);
      console.log(`  HTTP ${reply.status}, waiting ${wait} s`);
      await pause(wait * 1000);
    } catch (error) {
      console.log(`  ${error.name}, trying again`);
      await pause(5000 * attempt);
    }
  }
  throw new Error(`${host} did not answer`);
}

/** The same question about many pages, 50 at a time, following "continue". */
async function* batches(host, key, values, params) {
  for (let i = 0; i < values.length; i += 50) {
    let more = {};
    do {
      const answer = await ask(host, { [key]: values.slice(i, i + 50).join('|'), ...params, ...more });
      yield* answer.query?.pages ?? [];
      more = answer.continue;
    } while (more);
  }
}

const HEADINGS = {
  cuisine: /cuisine|food|gastronom|agricult|econom|fishing/i,
  culture: /cultur|\barts?\b|music|festival|religi|demogra|people|sport|architect|landmark|sights|tourism/i,
  history: /histor|etymolog|toponym/i,
  biosphere: /geogra|climate|flora|fauna|wildlife|ecolog|environment|natur|geolog/i,
};

/** What an article offers a card writer, from its wikitext. */
function measure(wikitext) {
  const [intro] = wikitext.split(/\n==[^=]/, 1);
  const headings = [...wikitext.matchAll(/^={2,3}\s*([^=\n]+?)\s*={2,3}\s*$/gm)].map((m) => m[1]).filter((h) => !/references|external|see also|notes|further|bibliography|gallery|sources/i.test(h));
  const plain = (t) => t.replace(/<ref[^>]*\/>|<ref.*?<\/ref>|<!--.*?-->/gs, '').replace(/\{\{[^{}]*\}\}/g, '').replace(/\{\|.*?\|\}/gs, '');
  const grim = new RegExp(`\\b(${WORDS})`, 'gi');
  const categories = (wikitext.match(/\[\[Category:[^\]]+/g) ?? []).join('\n');
  return {
    characters: plain(plain(wikitext)).length,
    headings: headings.length,
    topics: Object.values(HEADINGS).filter((words) => headings.some((h) => words.test(h))).length,
    files: [...new Set([...wikitext.matchAll(/(?:File:|Image:|=\s*)([^|\]\n={}<>[]+?\.jpe?g)/gi)].map((m) => m[1].trim().replace(/_/g, ' ')))],
    grim: grim.test(plain(intro)) || grim.test(categories) || (plain(wikitext).match(grim) ?? []).length >= 6,
  };
}

/** 0 to 100: how much there is to find out, how well known the place is, and whether there is a picture of it. */
function quality(row, article) {
  const share = (value, from, to) => Math.max(0, Math.min(1, Math.log(value / from) / Math.log(to / from)));
  const known = row.sea ? 0.6 : share(row.languages + 1, 3, 45);
  return Math.round(40 * share(article.characters, 1200, 30_000) + 15 * Math.min(1, article.headings / 14) + 15 * (article.topics / (row.sea ? 2 : 4)) ** 0.7 + 20 * known + 10);
}

const LATIN = /^[\p{Script=Latin}\p{N}\p{P}\p{Zs}]+$/u;
const useful = (names) => [...new Set(names)].filter((n) => n.length > 2 && LATIN.test(n)).slice(0, 60);

const { rows, regionNames } = await known();
console.log(`${rows.length} places have an article`);
const byId = new Map(rows.map((r) => [r.id, r]));
const chosen = [...choose(rows), ...chooseSeas(byId)];
console.log(`${chosen.length} to look into, ${chosen.filter((r) => r.sea).length} of them at sea`);
if (process.argv.includes('--count')) process.exit();

const articles = new Map();
for await (const page of batches('en.wikipedia.org', 'pageids', chosen.map((r) => r.page), { prop: 'revisions', rvprop: 'content', rvslots: 'main' })) {
  const text = page.revisions?.[0]?.slots?.main?.content;
  if (text) articles.set(page.pageid, measure(text));
}
console.log(`${articles.size} articles read`);

/** The lead picture, then the next few in the article. */
const filesOf = (row) =>
  [...new Set([row.lead ?? '', ...(articles.get(Number(row.page))?.files ?? [])].map((f) => f.replace(/_/g, ' ')))].filter((f) => f && isPossible(f)).slice(0, 4);
const wanted = [...new Set(chosen.flatMap(filesOf))].map((f) => `File:${f}`);
const pictures = new Map();
const imageParams = Object.fromEntries(new URLSearchParams(IMAGE_FIELDS));
for await (const page of batches('commons.wikimedia.org', 'titles', wanted, imageParams)) if (page.imageinfo) pictures.set(page.title.slice(5).toLowerCase(), page);
console.log(`${pictures.size} of ${wanted.length} pictures found, ${asked} requests`);

const today = new Date().toISOString().slice(0, 10);
const out = [];
const grim = [];
for (const row of chosen) {
  const article = articles.get(Number(row.page));
  if (!article) continue;
  if (article.grim) {
    grim.push(row.name);
    continue;
  }
  const pages = filesOf(row).flatMap((f) => pictures.get(f.toLowerCase()) ?? []);
  const region = regions.get(`${row.cc}.${row.admin1}`);
  const photo = bestPicture(pages, [row.name], { lead: row.lead, trusted: true, of: row.sea ? 'water' : 'town' }) ?? (row.sea ? OCEAN_FALLBACK : null);
  if (!photo) continue;
  out.push({
    id: row.sea ? row.id : `gn:${row.id}`,
    name: row.name,
    region: row.sea ? '' : (region?.name ?? ''),
    country: row.sea ? '' : countries.get(row.cc),
    cc: row.sea ? '' : row.cc,
    lat: row.lat,
    lon: row.lon,
    tz: row.tz,
    area: row.sea ? '' : region?.area || `land:${row.cc}`,
    wikidata: row.wikidata,
    page: row.page,
    guide: row.guide ?? '',
    ...WHERE[row.cc],
    ocean: row.sea ? 1 : 0,
    quality: quality(row, article),
    photo: photo.url,
    credit: photo.credit,
    photo_page: photo.pageUrl,
    checked: today,
  });
}
out.sort((a, b) => (a.id < b.id ? -1 : 1));
const write = (name, list) => {
  const columns = Object.keys(list[0]);
  writeFileSync(join(here, 'world', name), `${[columns, ...list.map((r) => columns.map((c) => String(r[c] ?? '').replace(/\s+/g, ' ')))].map((r) => r.join('\t')).join('\n')}\n`);
};
write('candidates.tsv', out);

const aliases = [];
const used = new Set(out.map((r) => r.area));
for (const r of out) if (r.id.startsWith('gn:')) aliases.push({ id: r.id, names: useful(byId.get(Number(r.id.slice(3))).names.keys()) });
for (const [code, names] of regionNames) {
  const area = regions.get(code)?.area;
  if (area && used.has(area)) aliases.push({ id: area, names: useful(names) });
}
write('aliases.tsv', aliases.filter((a) => a.names.length > 0).map((a) => ({ id: a.id, names: JSON.stringify(a.names) })));

console.log(`Left out for what the article is about: ${grim.join(', ')}`);
const tally = {};
for (const r of out) {
  const t = (tally[r.ocean ? 'at sea' : r.subregion] ??= { places: 0, good: 0 });
  t.places++;
  if (r.quality >= 60) t.good++;
}
console.table(tally);
console.log(`${out.length} candidates, ${out.filter((r) => r.quality >= 60).length} of quality 60 or more`);
