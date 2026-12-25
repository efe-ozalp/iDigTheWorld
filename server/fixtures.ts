import type { Place } from '../shared/types.js';

/**
 * A handful of real places, so every module has something to work with before
 * the gazetteer is loaded. Also used by the tests, which never touch the network.
 */
const place = (
  placeId: string,
  name: string,
  region: string,
  country: string,
  countryCode: string,
  lat: number,
  lon: number,
  timeZone: string,
  summary: string,
): Place => ({
  placeId,
  name,
  region,
  country,
  countryCode,
  lat,
  lon,
  timeZone,
  isOcean: false,
  summary,
  summaryUrl: `https://en.wikipedia.org/wiki/${encodeURIComponent(name.replace(/ /g, '_'))}`,
  photoUrl: '',
  photoCredit: '',
});

export const FIXTURE_LAND: readonly Place[] = [
  place('gn:3117735', 'Madrid', 'Madrid', 'Spain', 'ES', 40.4165, -3.7026, 'Europe/Madrid', 'Madrid is the capital and most populous city of Spain.'),
  place('gn:5261457', 'Madison', 'Wisconsin', 'United States', 'US', 43.0731, -89.4012, 'America/Chicago', 'Madison is the capital city of the U.S. state of Wisconsin.'),
  place('gn:2192362', 'Christchurch', 'Canterbury', 'New Zealand', 'NZ', -43.5333, 172.6333, 'Pacific/Auckland', 'Christchurch is the largest city in the South Island of New Zealand.'),
  place('gn:3688689', 'Bogotá', 'Bogota D.C.', 'Colombia', 'CO', 4.6097, -74.0818, 'America/Bogota', 'Bogotá is the capital and largest city of Colombia.'),
  place('gn:1850147', 'Tokyo', 'Tokyo', 'Japan', 'JP', 35.6895, 139.6917, 'Asia/Tokyo', 'Tokyo is the capital of Japan.'),
  place('gn:3433899', 'Formosa', 'Formosa', 'Argentina', 'AR', -26.1849, -58.1731, 'America/Argentina/Cordoba', 'Formosa is the capital city of the Argentine province of Formosa.'),
  place('gn:184745', 'Nairobi', 'Nairobi County', 'Kenya', 'KE', -1.2833, 36.8167, 'Africa/Nairobi', 'Nairobi is the capital and largest city of Kenya.'),
];

/** Any point further than this from every fixture counts as open water. */
export const FIXTURE_REACH_KM = 1500;

export const fixtureOcean = (lat: number, lon: number): Place => ({
  placeId: 'sea:indian-ocean',
  name: 'Indian Ocean',
  region: '',
  country: '',
  lat,
  lon,
  timeZone: 'Etc/GMT',
  isOcean: true,
  oceanName: 'Indian Ocean',
  summary: 'The Indian Ocean is the third-largest of the world’s five oceanic divisions.',
  summaryUrl: 'https://en.wikipedia.org/wiki/Indian_Ocean',
  photoUrl: '/photos/indian-ocean.jpg',
  photoCredit: '',
});
