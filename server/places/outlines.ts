import type { LatLon } from '../../shared/types.js';

/**
 * Which sea, lake, region or country a point is in, read from one row of the
 * outlines table (built by data/outlines.py from Natural Earth).
 */

/** Rings are flat lists of x, y in thousandths of a degree from the tile's south-west corner. */
type Ring = number[];
type Entry = [placeId: string, ...rings: Ring[]];

const ROOT = 45;
const LEVELS = 8;
/** In thousandths of a degree. */
const SHORE_GAP = 25;

/** The one tile that holds a point is under one of these keys, whatever size it was cut to. */
export function tileKeys({ lat, lon }: LatLon): number[] {
  return Array.from({ length: LEVELS }, (_, level) => {
    const size = ROOT / 2 ** level;
    const row = Math.min(4 * 2 ** level - 1, Math.floor((lat + 90) / size));
    const col = Math.min(8 * 2 ** level - 1, Math.floor((lon + 180) / size));
    return level * 1_048_576 + row * 1024 + col;
  });
}

function isInside(x: number, y: number, rings: readonly Ring[]): boolean {
  let inside = false;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
      const yi = ring[i + 1];
      const yj = ring[j + 1];
      if (yi > y !== yj > y && x < ((ring[j] - ring[i]) * (y - yi)) / (yj - yi) + ring[i]) inside = !inside;
    }
  }
  return inside;
}

/** The squared distance from a point to the nearest edge of an area. */
function toEdge(x: number, y: number, squash: number, rings: readonly Ring[]): number {
  let best = Infinity;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
      const ax = (ring[j] - x) * squash;
      const ay = ring[j + 1] - y;
      const dx = (ring[i] - x) * squash - ax;
      const dy = ring[i + 1] - y - ay;
      const length = dx * dx + dy * dy;
      const t = length ? Math.min(1, Math.max(0, -(ax * dx + ay * dy) / length)) : 0;
      best = Math.min(best, (ax + t * dx) ** 2 + (ay + t * dy) ** 2);
    }
  }
  return best;
}

/**
 * The id of the area at a point. Neighbours are simplified separately, so there
 * are hairline gaps between them: a point in one goes to the nearest area.
 */
export function areaIn(tile: { tile: number; body: string }, { lat, lon }: LatLon): string | null {
  const level = Math.floor(tile.tile / 1_048_576);
  const size = ROOT / 2 ** level;
  const row = Math.floor((tile.tile % 1_048_576) / 1024);
  const x = (lon + 180 - (tile.tile % 1024) * size) * 1000;
  const y = (lat + 90 - row * size) * 1000;

  const entries = JSON.parse(tile.body) as Entry[];
  const hit = entries.find(([, ...rings]) => rings.length === 0 || isInside(x, y, rings));
  if (hit) return hit[0];

  const squash = Math.cos((lat * Math.PI) / 180);
  let nearest: string | null = null;
  let best = Infinity;
  for (const [placeId, ...rings] of entries) {
    // Shores are drawn finer on the water's side, so a gap beside one is land.
    const d = Math.sqrt(toEdge(x, y, squash, rings)) - (placeId.startsWith('land:') ? SHORE_GAP : 0);
    if (d < best) [best, nearest] = [d, placeId];
  }
  return nearest;
}

/** Where even that finds nothing: the ocean by its rough bounds, so that every point has a name. */
export function oceanAt({ lat, lon }: LatLon): string {
  if (lat > 66) return 'sea:arctic-ocean';
  if (lat < -60) return 'sea:southern-ocean';
  const half = lat < 0 ? 'south' : 'north';
  if (lon > 20 && lon < (lat < 0 ? 147 : 100)) return 'sea:indian-ocean';
  if (lon >= 100 || lon < (lat < 9 ? -70 : -100)) return `sea:${half}-pacific-ocean`;
  return `sea:${half}-atlantic-ocean`;
}
