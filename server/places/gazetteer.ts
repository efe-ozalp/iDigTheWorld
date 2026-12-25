import { distanceKm } from '../../shared/geo.js';
import type { LatLon } from '../../shared/types.js';

/** A populated place near a point, from the gazetteer table. */
export interface Town extends LatLon {
  id: number;
  name: string;
  cc: string;
  /** GeoNames' code for its region, such as "US.WI". */
  code: string;
  region: string;
  /** The region's outline, such as "land:US-WI", or ''. */
  area: string;
  tz: string;
  km: number;
}

type Row = Omit<Town, 'km'> & { population: number; feature: string };

const ROWS = 720;
const COLS = 1440;
/** Degrees of latitude and of longitude at the equator, in km. */
const DEGREE_KM = 111.2;

/** Quarter-degree squares, counted as data/gazetteer.py counts them. */
const rowOf = (lat: number) => Math.min(ROWS - 1, Math.floor((lat + 90) * 4));
const colOf = (lon: number) => Math.min(COLS - 1, Math.floor((lon + 180) * 4));

/** The runs of squares within `reach` squares of a point, wrapped round the date line. */
function runs({ lat, lon }: LatLon, reach: number): [number, number][] {
  const row = rowOf(lat);
  const col = colOf(lon);
  const out: [number, number][] = [];
  for (let r = Math.max(0, row - reach); r <= Math.min(ROWS - 1, row + reach); r++) {
    // Squares narrow towards the poles, so more of them are needed to cover the same ground.
    const edge = Math.max(Math.abs(r / 4 - 90), Math.abs((r + 1) / 4 - 90));
    const width = Math.ceil(reach / Math.max(0.004, Math.cos((Math.min(edge, 90) * Math.PI) / 180)));
    const start = r * COLS;
    if (width * 2 + 1 >= COLS) {
      out.push([start, start + COLS - 1]);
      continue;
    }
    const [from, to] = [col - width, col + width];
    if (from < 0) out.push([start, start + to], [start + COLS + from, start + COLS - 1]);
    else if (to >= COLS) out.push([start + from, start + COLS - 1], [start, start + to - COLS]);
    else out.push([start + from, start + to]);
  }
  return out;
}

/**
 * How far a place's pull reaches, in km: a click on the edge of a city means
 * the city, not the suburb whose dot is nearer. A capital wins at its own centre,
 * however large the city around it: Vatican City is in Rome.
 */
const MOST_PULL = 18;
const PULL = `CASE WHEN code = 'PPLC' AND dy * dy + dx * dx < 0.5 THEN 99 ELSE min(${MOST_PULL}, 1.1 * sqrt(population) / 50) END`;

/** Places that could be what a point means, best first. */
export function townsNear(db: D1Database, point: LatLon, reach: number): D1PreparedStatement {
  const squash = Math.cos((point.lat * Math.PI) / 180) * DEGREE_KM;
  return db
    .prepare(
      `SELECT g.id, g.name, g.lat, g.lon, g.cc, g.population, g.code AS feature, g.tz, g.cc || '.' || g.admin1 AS code,
              coalesce(r.name, '') AS region, coalesce(r.area, '') AS area
         FROM (SELECT *, sqrt(dy * dy + dx * dx) - ${PULL} AS score
                 FROM (SELECT t.*, (t.lat - ?1) * ${DEGREE_KM} AS dy,
                              min(abs(t.lon - ?2), 360 - abs(t.lon - ?2)) * ?3 AS dx
                         FROM json_each(?4) run
                        CROSS JOIN gazetteer t ON t.cell BETWEEN run.value ->> 0 AND run.value ->> 1)
                ORDER BY score LIMIT 8) g
         LEFT JOIN regions r ON r.code = g.cc || '.' || g.admin1
        ORDER BY g.score`,
    )
    .bind(point.lat, point.lon, squash, JSON.stringify(runs(point, reach)));
}

const pull = ({ population, feature }: Row, km: number) =>
  feature === 'PPLC' && km < 0.7 ? 99 : Math.min(MOST_PULL, (1.1 * Math.sqrt(population)) / 50);

/** A place across a border has to be this much nearer to be the one that was meant. */
const BORDER_KM = 8;

/** The place a point means, given which country the outlines say it is in. */
export function pickTown(rows: readonly Row[], point: LatLon, cc: string, maxKm: number): Town | null {
  let best: { town: Town; score: number } | null = null;
  for (const row of rows) {
    const km = distanceKm(point, row);
    if (km > maxKm) continue;
    const score = km - pull(row, km) + (cc && row.cc !== cc ? BORDER_KM : 0);
    if (!best || score < best.score) best = { town: { ...row, km }, score };
  }
  return best?.town ?? null;
}

export const townRows = (result: D1Result): Row[] => result.results as unknown as Row[];
