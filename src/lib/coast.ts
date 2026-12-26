import type { CoastResponse } from '../../shared/contracts';
import type { LatLon } from '../../shared/types';
import { api } from './api';
import { distanceKm } from './geo';
import { rememberPlace } from './place';

/**
 * Finds the coast nearest a point at sea. The server answers with a named
 * place. Without it, the answer comes from Natural Earth's 1:50m coastline
 * bundled in src/data/coast.json: a flat list of longitude, latitude pairs,
 * thinned to about one point every 10 km.
 */

export interface CoastPoint {
  point: LatLon;
  /** How far it is from where the search started. */
  km: number;
}

let loading: Promise<number[]> | undefined;

function coastline(): Promise<number[]> {
  loading ??= import('../data/coast.json').then((m) => m.default as number[]);
  return loading;
}

const TIMEOUT_MS = 7000;

/** Candidates are kept this far apart, so each is a different stretch of shore. */
const SPREAD_KM = 40;

/**
 * The nearest stretches of coast, closest first. More than one is returned
 * because the very nearest may be a rock with no name; the caller can try the
 * next; the server has already done so, and gives one. Resolves with an empty list if the coastline cannot be loaded.
 */
export async function nearestCoasts(from: LatLon, count = 3): Promise<CoastPoint[]> {
  const answer = await api.get<CoastResponse>(`/api/coast?lat=${from.lat.toFixed(4)}&lon=${from.lon.toFixed(4)}`, TIMEOUT_MS);
  if (answer.ok) {
    const { place, distanceKm: km } = answer.data;
    const point = { lat: place.lat, lon: place.lon };
    rememberPlace(point, answer.data);
    return [{ point, km }];
  }

  let flat: number[];
  try {
    flat = await coastline();
  } catch {
    return [];
  }

  const all: CoastPoint[] = [];
  for (let i = 0; i < flat.length; i += 2) {
    const point = { lat: flat[i + 1], lon: flat[i] };
    all.push({ point, km: distanceKm(from, point) });
  }
  all.sort((a, b) => a.km - b.km);

  const picked: CoastPoint[] = [];
  for (const candidate of all) {
    if (picked.every((p) => distanceKm(p.point, candidate.point) >= SPREAD_KM)) picked.push(candidate);
    if (picked.length === count) break;
  }
  return picked;
}
