import type { LatLon } from './types.js';

/** Mean diameter of the Earth: the length of a tunnel dug straight through the centre. */
export const EARTH_DIAMETER_KM = 12_742;

/** Wraps a longitude in degrees into the range -180 to 180. */
export function wrapLon(lon: number): number {
  return ((((lon + 180) % 360) + 360) % 360) - 180;
}

/** The point on the exact opposite side of the Earth. */
export function antipode({ lat, lon }: LatLon): LatLon {
  // `|| 0` turns the -0 produced on the equator back into a plain 0.
  return { lat: -lat || 0, lon: wrapLon(lon + 180) };
}

/** Great-circle distance between two points, in km. */
export function distanceKm(a: LatLon, b: LatLon): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return (EARTH_DIAMETER_KM / 2) * 2 * Math.asin(Math.min(1, Math.sqrt(h)));
}
