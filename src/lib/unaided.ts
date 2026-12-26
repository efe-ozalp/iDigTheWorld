import { describe, type Subject } from '../../shared/describe';
import { OCEAN_FALLBACK } from '../../shared/pictures';
import type { LatLon, Place } from '../../shared/types';
import { type Get, openingNear } from '../../shared/wikipedia';
import { marineNameAt, seaPlaceId } from './ocean';

/**
 * What the browser can find out about a place without our server, for when it
 * is down or has no words for a place yet. The sea names are bundled; the rest
 * comes straight from Wikipedia. It is only ever shown on this screen: nothing
 * found here is sent to the server.
 */

interface Found {
  place: Place;
  facts: string[];
}

const TIMEOUT_MS = 5000;
/** A sea has its name from the start, so its words and picture may only hold it up this long. */
const SEA_PATIENCE_MS = 2000;

/** Wikimedia asks browser apps to say who they are in this header, since they cannot set User-Agent. */
const get: Get = async (url) => {
  try {
    const response = await fetch(`${url}&origin=*`, {
      headers: { 'Api-User-Agent': 'iDigTheWorld/1.0' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  }
};

/** Adds words and a picture to a place that has a name but lacks one or the other. */
export async function completeAlone({ place, facts }: Found): Promise<Found> {
  const kind: Subject['kind'] = place.isOcean ? 'water' : !place.placeId || place.placeId.startsWith('gn:') ? 'town' : 'area';
  const subject = { ...place, region: place.region ?? '', kind };
  const found = await describe(kind === 'town' ? subject : { ...subject, ...(await areaPage(place)) }, get);
  const words = found.summary ? found : { summary: place.summary, summaryUrl: place.summaryUrl, facts };
  const photo = (/\bocean$/i.test(place.name) ? OCEAN_FALLBACK : found.photo) ?? (place.isOcean && !place.photoUrl ? OCEAN_FALLBACK : null);
  return {
    place: {
      ...place,
      summary: words.summary,
      summaryUrl: words.summaryUrl,
      ...(photo ? { photoUrl: photo.url, photoCredit: photo.credit, photoPageUrl: photo.pageUrl } : {}),
    },
    facts: words.facts,
  };
}

/** The article about a sea, a region or a country, which goes by its plain name. */
async function areaPage(place: Place): Promise<{ page?: number }> {
  const reply = (await get(
    `https://en.wikipedia.org/w/api.php?action=query&format=json&formatversion=2&redirects=1&titles=${encodeURIComponent(place.name)}`,
  )) as { query?: { pages?: { pageid?: number }[] } } | null;
  return { page: reply?.query?.pages?.[0]?.pageid };
}

/** Names a point from the bundled seas, or from the article about whatever is nearest. */
export async function findAlone(point: LatLon): Promise<Found | null> {
  const [sea, timeZone] = await Promise.all([marineNameAt(point), zoneAt(point)]);
  const place: Place = {
    ...point,
    name: '',
    region: '',
    country: '',
    isOcean: false,
    summary: '',
    photoUrl: '',
    photoCredit: '',
    timeZone,
  };
  if (sea) {
    const known = { ...place, placeId: seaPlaceId(sea), name: sea, oceanName: sea, isOcean: true, timeZone: nauticalZone(point.lon) };
    const bare = { ...known, photoUrl: OCEAN_FALLBACK.url, photoCredit: OCEAN_FALLBACK.credit, photoPageUrl: OCEAN_FALLBACK.pageUrl };
    return Promise.race([
      completeAlone({ place: known, facts: [] }),
      new Promise<Found>((resolve) => setTimeout(() => resolve({ place: bare, facts: [] }), SEA_PATIENCE_MS)),
    ]);
  }
  const near = await openingNear(point, get);
  // Neither a sea nor an answer from Wikipedia: nothing can be said about this spot.
  if (near === undefined) return null;
  // No id: only the server can say which town this is. Cards for it show encyclopedia text.
  const name = near?.title ?? (point.lat < -60 ? 'Antarctica' : 'Uncharted land');
  return completeAlone({ place: { ...place, name }, facts: [] });
}

/** Ships keep nautical time: one hour per 15° of longitude. IANA writes UTC+6 as "Etc/GMT-6". */
function nauticalZone(lon: number): string {
  const hours = Math.round(lon / 15);
  return hours === 0 ? 'Etc/GMT' : `Etc/GMT${hours > 0 ? '-' : '+'}${Math.abs(hours)}`;
}

async function zoneAt({ lat, lon }: LatLon): Promise<string> {
  try {
    const { default: tzLookup } = await import('tz-lookup');
    return tzLookup(lat, lon);
  } catch {
    return nauticalZone(lon);
  }
}
