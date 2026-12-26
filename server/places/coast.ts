import { distanceKm } from '../../shared/geo.js';
import type { LatLon } from '../../shared/types.js';
import SHORES from './coast.json';

/**
 * Where an explorer can swim ashore: towns on the sea or on a large lake, and
 * bare stretches of shore. Built by data/coast.py as one flat list of GeoNames
 * id (0 where nobody lives), latitude and longitude, in thousandths of a degree.
 */
export interface Shore extends LatLon {
  id: number;
  km: number;
}

const LIST = SHORES as number[];
const RADIANS = Math.PI / 180;

/** The nearest landings, nearest first. */
export function shoresNear(point: LatLon, count = 12): Shore[] {
  // Straight lines through the Earth sort the same way as arcs over it, and need no trigonometry per point.
  const x = Math.cos(point.lat * RADIANS);
  const best: { at: number; d: number }[] = [];
  for (let i = 0; i < LIST.length; i += 3) {
    const lat = (LIST[i + 1] / 1000) * RADIANS;
    const dy = lat - point.lat * RADIANS;
    // Nothing this far north or south can be nearer than what is already kept.
    if (best.length === count && Math.sin(Math.min(Math.abs(dy), Math.PI) / 2) ** 2 > best[count - 1].d) continue;
    const dx = Math.sin(((LIST[i + 2] / 1000 - point.lon) * RADIANS) / 2);
    const d = Math.sin(dy / 2) ** 2 + x * Math.cos(lat) * dx * dx;
    if (best.length === count && d >= best[count - 1].d) continue;
    best.push({ at: i, d });
    best.sort((a, b) => a.d - b.d);
    best.length = Math.min(best.length, count);
  }
  return best.map(({ at }) => {
    const spot = { lat: LIST[at + 1] / 1000, lon: LIST[at + 2] / 1000 };
    return { id: LIST[at], ...spot, km: distanceKm(point, spot) };
  });
}

/** The gazetteer's rows for the landings that are towns. */
export function townsById(db: D1Database, shores: readonly Shore[]): D1PreparedStatement {
  // The table is ordered by square, and rounding may have moved a town over the edge of its own.
  const wanted = shores.flatMap(({ id, lat, lon }) => {
    if (!id) return [];
    const squares = [-0.0006, 0.0006].flatMap((dy) =>
      [-0.0006, 0.0006].map((dx) => Math.floor((lat + dy + 90) * 4) * 1440 + (Math.floor((lon + dx + 180) * 4) % 1440)),
    );
    return [...new Set(squares)].map((cell) => [cell, id]);
  });
  return db
    .prepare(
      `SELECT t.id, t.name, t.lat, t.lon, t.cc, t.population, t.code AS feature, t.tz, t.cc || '.' || t.admin1 AS code, coalesce(r.name, '') AS region, coalesce(r.area, '') AS area
         FROM json_each(?1) want
        CROSS JOIN gazetteer t ON t.cell = want.value ->> 0 AND t.id = want.value ->> 1
         LEFT JOIN regions r ON r.code = t.cc || '.' || t.admin1`,
    )
    .bind(JSON.stringify(wanted));
}
