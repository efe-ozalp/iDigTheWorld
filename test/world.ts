import areas from '../data/world/areas.tsv?raw';
import articles from '../data/world/articles.tsv?raw';
import outlines from '../data/world/outlines.tsv?raw';
import regions from '../data/world/regions.tsv?raw';
import towns from '../data/world/towns.tsv?raw';

/** The committed sample of the gazetteer, for tests that ask about real points. */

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
  await db.prepare(`UPDATE places SET area = 'land:' || cc WHERE cc <> '' AND place_id <> 'land:' || cc`).run();
}
