import { distanceKm } from '../shared/geo.js';
import type { LatLon, Place } from '../shared/types.js';
import { FIXTURE_LAND, FIXTURE_REACH_KM, fixtureOcean } from './fixtures.js';
import type { PlaceModule } from './modules.js';

/**
 * What is at a point on Earth, and what has been written about it.
 *
 * FOUNDATION VERSION: answers from a few fixtures. The data agent owns this
 * file and replaces it with the gazetteer.
 */

const nearestLand = (point: LatLon): { place: Place; km: number } =>
  FIXTURE_LAND.map((place) => ({ place, km: distanceKm(point, place) })).reduce((a, b) => (b.km < a.km ? b : a));

const known = (placeId: string): Place | null =>
  placeId === 'sea:indian-ocean' ? fixtureOcean(-30, 80) : (FIXTURE_LAND.find((p) => p.placeId === placeId) ?? null);

export const places: PlaceModule = {
  async at(point) {
    const { place, km } = nearestLand(point);
    const found = km <= FIXTURE_REACH_KM ? place : fixtureOcean(point.lat, point.lon);
    return { place: found, facts: [], thin: false };
  },
  async byId(placeId) {
    return known(placeId);
  },
  async many(placeIds) {
    return new Map(placeIds.flatMap((id) => (known(id) ? [[id, known(id)!] as const] : [])));
  },
  async nearestCoast(point) {
    const { place, km } = nearestLand(point);
    return km <= FIXTURE_REACH_KM ? null : { place, facts: [], thin: false, distanceKm: Math.round(km) };
  },
  async sources(placeId) {
    const place = known(placeId);
    if (!place) return [];
    return [
      {
        title: place.name,
        url: place.summaryUrl ?? '',
        site: 'wikipedia',
        lang: 'en',
        licence: 'CC BY-SA 4.0',
        body: place.summary,
      },
    ];
  },
};
