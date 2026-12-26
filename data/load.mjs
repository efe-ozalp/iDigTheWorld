/**
 * Fills the content database.
 *
 *   node data/load.mjs                      local: the world's outlines and a sample of towns, if it is empty
 *   node data/load.mjs --full <work folder> local: every populated place on Earth (about 6 million rows)
 *   node data/load.mjs --sql <folder> [--full <work folder>]
 *                                           writes numbered .sql files to send to a remote database
 *
 * Loading twice changes nothing: every row replaces the one before it. The local
 * database is written directly, which takes seconds where Wrangler takes an hour.
 */
import { createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const option = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const work = option('--full');
const sqlFolder = option('--sql');
const LOCAL = option('--state') ?? '.wrangler/state/v3/d1/miniflare-D1DatabaseObject';

process.removeAllListeners('warning');
process.on('warning', (w) => w.name !== 'ExperimentalWarning' && console.warn(w));
const { DatabaseSync } = await import('node:sqlite');

/** The rows of a .tsv file in data/world, numbers as numbers and empty cells as null where the column allows it. */
function* table(name, nullable = []) {
  const [head, ...lines] = readFileSync(join(here, 'world', `${name}.tsv`), 'utf8').trimEnd().split('\n');
  const columns = head.split('\t');
  for (const line of lines) {
    const cells = line.split('\t');
    yield Object.fromEntries(columns.map((c, i) => [c, cells[i] === '' && nullable.includes(c) ? null : cells[i]]));
  }
}

const number = (v) => (v === null ? null : Number(v));

/** Every table that is loaded: its columns, and its rows as lists in that order. */
const SMALL = [
  ['outlines', ['tile', 'body'], () => [...table('outlines')].map((r) => [number(r.tile), r.body])],
  ['regions', ['code', 'name', 'area'], () => [...table('regions')].map((r) => [r.code, r.name, r.area])],
  [
    'gazetteer',
    ['cell', 'id', 'name', 'lat', 'lon', 'code', 'cc', 'admin1', 'population', 'tz'],
    () =>
      [...table('towns')].map((r) => [
        number(r.cell), number(r.id), r.name, number(r.lat), number(r.lon), r.code, r.cc, r.admin1, number(r.population), r.tz,
      ]),
  ],
  ['articles', ['id', 'page', 'guide', 'wikidata'], () => [...table('articles', ['page', 'guide'])].map((r) => [number(r.id), number(r.page), number(r.guide), r.wikidata])],
];
/** The seas, regions and countries. Their words and pictures, once fetched, are left alone. */
const AREAS = [...table('areas', ['wikidata', 'page', 'guide'])].map((r) => [
  r.id, r.name, r.region, r.country, r.cc, number(r.ocean), number(r.lat), number(r.lon), r.tz, r.clock, r.wikidata, number(r.page), number(r.guide),
  r.cc && r.id !== `land:${r.cc}` ? `land:${r.cc}` : '',
]);
const AREA_COLUMNS = ['place_id', 'name', 'region', 'country', 'cc', 'is_ocean', 'lat', 'lon', 'tz', 'clock', 'wikidata', 'page', 'guide', 'area'];
/** The sticker candidates that are towns; the seas among them are areas already. */
const PLACES = [...table('candidates', ['guide'])];
AREAS.push(
  ...PLACES.filter((r) => r.ocean === '0').map((r) => [
    r.id, r.name, r.region, r.country, r.cc, 0, number(r.lat), number(r.lon), r.tz, 'own', r.wikidata, number(r.page), number(r.guide), r.area,
  ]),
);
SMALL.push(
  ['aliases', ['place_id', 'names'], () => [...table('aliases')].map((r) => [r.id, r.names])],
  [
    'candidates',
    ['place_id', 'continent', 'subregion', 'is_ocean', 'quality', 'photo_key', 'photo_url', 'photo_credit', 'photo_page_url', 'checked_at'],
    () =>
      PLACES.map((r) => [
        r.id, r.continent, r.subregion, number(r.ocean), number(r.quality), `photos/${r.id.replace(':', '-')}.jpg`, r.photo, r.credit, r.photo_page, Date.parse(r.checked),
      ]),
  ],
);
const KEEP = `ON CONFLICT (place_id) DO UPDATE SET ${AREA_COLUMNS.slice(1).map((c) => `${c} = excluded.${c}`).join(', ')}`;

const KNOWN = readFileSync(join(here, 'known.sql'), 'utf8');

const big = work ? new DatabaseSync(join(work, 'gazetteer.sqlite'), { readOnly: true }) : null;
const BIG = {
  gazetteer: 'SELECT cell, id, name, lat, lon, code, cc, admin1, population, tz FROM gazetteer ORDER BY cell, id',
  articles: 'SELECT id, page, guide, wikidata FROM articles ORDER BY id',
};

function loadLocal() {
  const file = existsSync(LOCAL)
    ? readdirSync(LOCAL)
        .filter((f) => f.endsWith('.sqlite'))
        .map((f) => join(LOCAL, f))
        .find((f) => {
          const db = new DatabaseSync(f, { readOnly: true });
          const found = db.prepare(`SELECT 1 FROM sqlite_master WHERE name = 'outlines'`).get();
          db.close();
          return found;
        })
    : undefined;
  if (!file) throw new Error('There is no local content database yet. Run "npm run db:local" first.');
  const db = new DatabaseSync(file);
  db.exec('PRAGMA busy_timeout = 10000');
  const has = db.prepare('SELECT (SELECT count(*) FROM outlines) AS outlines, (SELECT count(*) FROM (SELECT 1 FROM gazetteer LIMIT 1)) AS towns').get();
  if (!work && !args.includes('--force') && has.outlines > 0 && has.towns > 0) return console.log('The gazetteer is already loaded.');

  const began = Date.now();
  let written = 0;
  db.exec('BEGIN');
  const insert = (name, columns, rows, end = '') => {
    const verb = end ? 'INSERT' : 'INSERT OR REPLACE';
    const statement = db.prepare(`${verb} INTO ${name} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')}) ${end}`);
    for (const row of rows) {
      statement.run(...row);
      written++;
    }
  };
  // A place that is no longer a candidate, or an outline that is cut differently, must not stay behind.
  db.exec('DELETE FROM outlines; DELETE FROM candidates');
  for (const [name, columns, rows] of SMALL) {
    if (big && BIG[name]) insert(name, columns, (function* () { for (const row of big.prepare(BIG[name]).iterate()) yield Object.values(row); })());
    else insert(name, columns, rows());
  }
  insert('places', AREA_COLUMNS, AREAS, KEEP);
  db.exec(KNOWN);
  db.exec('COMMIT');
  db.close();
  console.log(`Loaded ${written.toLocaleString('en')} rows in ${((Date.now() - began) / 1000).toFixed(1)} s.`);
}

const quote = (v) => (v === null ? 'NULL' : typeof v === 'number' ? String(v) : `'${v.replaceAll("'", "''")}'`);

/** D1 takes statements of at most 100 KB, and files it can finish within its time limit. */
async function writeSql() {
  mkdirSync(sqlFolder, { recursive: true });
  const STATEMENT = 90_000;
  const FILE = 40_000_000;
  let part = 0;
  let size = Infinity;
  let out;
  let written = 0;
  const say = async (text) => {
    if (size > FILE) {
      if (out) await new Promise((done) => out.end(done));
      out = createWriteStream(join(sqlFolder, `${String(++part).padStart(3, '0')}.sql`));
      size = 0;
    }
    size += Buffer.byteLength(text);
    if (!out.write(text)) await new Promise((ready) => out.once('drain', ready));
  };
  const insert = async (name, columns, rows, end = '') => {
    const start = `${end ? 'INSERT' : 'INSERT OR REPLACE'} INTO ${name} (${columns.join(',')}) VALUES`;
    let values = [];
    let length = 0;
    const flush = async () => {
      if (values.length > 0) await say(`${start}\n${values.join(',\n')}${end ? `\n${end}` : ''};\n`);
      values = [];
      length = 0;
    };
    for (const row of rows) {
      const text = `(${row.map(quote).join(',')})`;
      if (length + text.length * 1.5 > STATEMENT) await flush();
      values.push(text);
      length += Buffer.byteLength(text) + 2;
      written++;
    }
    await flush();
  };
  await say('DELETE FROM outlines;\nDELETE FROM candidates;\n');
  for (const [name, columns, rows] of SMALL) {
    if (big && BIG[name]) await insert(name, columns, (function* () { for (const row of big.prepare(BIG[name]).iterate()) yield Object.values(row); })());
    else await insert(name, columns, rows());
  }
  await insert('places', AREA_COLUMNS, AREAS, KEEP);
  await say(KNOWN);
  await new Promise((done) => out.end(done));
  console.log(`Wrote ${written.toLocaleString('en')} rows to ${part} files in ${sqlFolder}. Send them in order:`);
  console.log(`  for f in ${sqlFolder}/*.sql; do npx wrangler d1 execute CONTENT --remote --env staging --yes --file "$f" || break; done`);
}

if (sqlFolder) await writeSql();
else loadLocal();
