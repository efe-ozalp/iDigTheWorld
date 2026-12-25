import type { LatLon } from '../../shared/types';

// The arithmetic is shared with the server, so both ends agree on every antipode.
export { antipode, distanceKm, EARTH_DIAMETER_KM, wrapLon } from '../../shared/geo';

/** Formats a position the way an atlas would: "40.42° N, 3.70° W". */
export function formatCoords({ lat, lon }: LatLon, digits = 2): string {
  const northSouth = lat >= 0 ? 'N' : 'S';
  const eastWest = lon >= 0 ? 'E' : 'W';
  return `${Math.abs(lat).toFixed(digits)}° ${northSouth}, ${Math.abs(lon).toFixed(digits)}° ${eastWest}`;
}
