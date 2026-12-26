import { vi } from 'vitest';
import { testEnv } from '../../test/helpers.js';
import type { Day, Hint } from '../../shared/contracts.js';
import type { LatLon } from '../../shared/types.js';
import { drawSticker } from './art/index.js';
import { secureRandom } from './pick.js';
import { upstream } from '../upstream.js';

/** Helpers for this folder's tests. Nothing in the app imports this. */

/**
 * Wikimedia with nothing to say, at once. Its queue tells the time by the
 * clock, so under a test's stopped clock a call would wait for ever.
 */
export function quietWikimedia(): void {
  vi.spyOn(upstream, 'fetchJson').mockResolvedValue(null);
}

export interface Planted extends LatLon {
  day: Day;
  placeId: string;
  place: string;
  country: string;
  subregion: string;
  isOcean: boolean;
  artId: string;
  hints: Hint[];
}

const HINTS: Hint[] = [
  { level: 1, kind: 'region', text: 'Hint one text.' },
  { level: 2, kind: 'culture', text: 'Hint two text.' },
  { level: 3, kind: 'giveaway', text: 'Hint three text.' },
  { level: 4, kind: 'antipode', text: 'Hint four text.' },
];

let count = 0;

/** Puts a finished pick, with its art, straight into the database. */
export async function plant(day: Day, over: Partial<Planted> = {}): Promise<Planted> {
  const pick: Planted = {
    day,
    placeId: 'gn:3117735',
    place: 'Madrid',
    country: 'Spain',
    subregion: `Region of ${day}`,
    isOcean: false,
    lat: 40.4165,
    lon: -3.7026,
    artId: `Art${String((count += 1)).padStart(19, '0')}`,
    hints: HINTS,
    ...over,
  };
  await testEnv.GAME.prepare(
    `INSERT INTO daily (day, status, place_id, place_name, country, subregion, is_ocean, lat, lon, radius_km, art_id, hints, created_at)
     VALUES (?, 'ready', ?, ?, ?, ?, ?, ?, ?, 250, ?, ?, 0)`,
  )
    .bind(day, pick.placeId, pick.place, pick.country, pick.subregion, pick.isOcean ? 1 : 0, pick.lat, pick.lon, pick.artId, JSON.stringify(pick.hints))
    .run();
  const svg = drawSticker({ place: pick.place, country: pick.country, day, scene: 'city', random: secureRandom });
  await testEnv.ART.put(`stickers/${pick.artId}.svg`, svg, { customMetadata: { day } });
  return pick;
}

export async function clearGame(): Promise<void> {
  const tables = ['daily', 'daily_skips', 'daily_players', 'digs', 'stamps', 'stickers', 'counters', 'players'];
  await testEnv.GAME.batch(tables.map((table) => testEnv.GAME.prepare(`DELETE FROM ${table}`)));
}
