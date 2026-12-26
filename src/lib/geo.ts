import type { LatLon } from '../../shared/types';
import { formatNumber, t } from '../i18n';

// The arithmetic is shared with the server, so both ends agree on every antipode.
export { antipode, distanceKm, EARTH_DIAMETER_KM, wrapLon } from '../../shared/geo';

/** Formats a position the way an atlas would: "40.42° N, 3.70° W". */
export function formatCoords({ lat, lon }: LatLon, digits = 2): string {
  return t('common.coordinates', {
    latitude: t(lat >= 0 ? 'common.degrees.north' : 'common.degrees.south', { degrees: formatNumber(Math.abs(lat), digits) }),
    longitude: t(lon >= 0 ? 'common.degrees.east' : 'common.degrees.west', { degrees: formatNumber(Math.abs(lon), digits) }),
  });
}
