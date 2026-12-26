import areas from '../data/world/areas.tsv?raw';
import articles from '../data/world/articles.tsv?raw';
import known from '../data/known.sql?raw';
import outlines from '../data/world/outlines.tsv?raw';
import regions from '../data/world/regions.tsv?raw';
import towns from '../data/world/towns.tsv?raw';
import { FIXTURE_LAND, fixtureOcean } from '../server/fixtures.js';

/**
 * The committed sample of the gazetteer, for tests that ask about real points.
 * The few places in server/fixtures.ts have words as well, so a test can use
 * them as if they had been visited before; any other place comes back "thin",
 * because no test reaches Wikipedia.
 */

/** The seven land fixtures are the sticker candidates, so that a test can use any of them. */
const REGIONS: Record<string, [continent: string, subregion: string]> = {
  ES: ['EU', 'Southern Europe'],
  US: ['NA', 'Northern America'],
  NZ: ['OC', 'Australia and New Zealand'],
  CO: ['SA', 'South America'],
  JP: ['AS', 'Eastern Asia'],
  AR: ['SA', 'South America'],
  KE: ['AF', 'Eastern Africa'],
};

const NUMBERS = new Set(['cell', 'id', 'lat', 'lon', 'population', 'page', 'guide', 'tile', 'is_ocean']);

/** Sends a .tsv file to a table in lists of rows, which is far quicker than a statement each. */
async function load(db: D1Database, table: string, tsv: string, columns: Record<string, string> = {}) {
  const [head, ...lines] = tsv.trimEnd().split('\n');
  const names = head.split('\t').map((name) => columns[name] ?? name);
  const cells = names.map((name, i) => (NUMBERS.has(name) ? `CAST(nullif(value ->> ${i}, '') AS NUMERIC)` : `value ->> ${i}`));
  const insert = `INSERT OR REPLACE INTO ${table} (${names.join(', ')}) SELECT ${cells.join(', ')} FROM json_each(?1)`;
  const SIZE = table === 'outlines' ? 500 : 4000;
  const statements: D1PreparedStatement[] = [];
  for (let i = 0; i < lines.length; i += SIZE) {
    statements.push(db.prepare(insert).bind(JSON.stringify(lines.slice(i, i + SIZE).map((line) => line.split('\t')))));
  }
  await db.batch(statements);
}

export async function loadWorld(db: D1Database): Promise<void> {
  await load(db, 'outlines', outlines);
  await load(db, 'regions', regions);
  await load(db, 'gazetteer', towns);
  await load(db, 'articles', articles);
  await load(db, 'places', areas, { id: 'place_id', ocean: 'is_ocean' });
  const insert = db.prepare(
    `INSERT INTO candidates (place_id, continent, subregion, is_ocean, quality, photo_key, photo_credit, photo_page_url, checked_at)
     VALUES (?1, ?2, ?3, 0, 80, '', '', '', 0)`,
  );
  const visited = [...FIXTURE_LAND, fixtureOcean(-30, 80)];
  await db.batch([
    db.prepare(`UPDATE places SET area = 'land:' || cc WHERE cc <> '' AND place_id <> 'land:' || cc`),
    db.prepare(known),
    ...visited.map((p) =>
      db
        .prepare(
          `INSERT INTO places (place_id, name, region, country, cc, is_ocean, lat, lon, tz, area, details, fetched_at)
           VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, 4102444800000)
           ON CONFLICT (place_id) DO UPDATE SET details = excluded.details, fetched_at = excluded.fetched_at`,
        )
        .bind(
          p.placeId!,
          p.name,
          p.region,
          p.country,
          p.countryCode ?? '',
          p.isOcean ? 1 : 0,
          p.lat,
          p.lon,
          p.timeZone,
          p.countryCode ? `land:${p.countryCode}` : '',
          JSON.stringify({ summary: p.summary, summaryUrl: p.summaryUrl, facts: [], photo: null }),
        ),
    ),
    ...FIXTURE_LAND.map((p) => insert.bind(p.placeId!, ...REGIONS[p.countryCode!])),
  ]);
}
