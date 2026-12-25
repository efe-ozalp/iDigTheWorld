import type { Photo } from '../../shared/pictures.js';
import type { LatLon, Place } from '../../shared/types.js';
import { countryName } from './countries.js';
import type { Town } from './gazetteer.js';

/** One row of the places table: a place somebody has been to, or an area of the outlines. */
export interface PlaceRow {
  place_id: string;
  name: string;
  region: string;
  country: string;
  cc: string;
  is_ocean: number;
  lat: number;
  lon: number;
  tz: string;
  wikidata: string | null;
  details: string | null;
  fetched_at: number | null;
  page: number | null;
  guide: number | null;
  area: string;
  clock: 'own' | 'map' | 'ship';
  trying_until: number | null;
}

/** What has been written about a place, as kept in the details column. */
export interface Details {
  summary: string;
  summaryUrl: string;
  facts: string[];
  photo: Photo | null;
}

export const readDetails = (row: PlaceRow): Details | null => (row.details ? (JSON.parse(row.details) as Details) : null);

/** Ships keep nautical time: one hour per 15° of longitude. IANA writes UTC+6 as "Etc/GMT-6". */
export function nauticalZone(lon: number): string {
  const hours = Math.round(lon / 15);
  return hours === 0 ? 'Etc/GMT' : `Etc/GMT${hours > 0 ? '-' : '+'}${Math.abs(hours)}`;
}

/**
 * A row as the app's Place. A town is where it is; a sea or a region is wherever
 * in it the explorer came up, so those take the point.
 */
export function toPlace(row: PlaceRow, at?: LatLon & { tz: string }): Place {
  const details = readDetails(row);
  const spot = at && !row.place_id.startsWith('gn:') ? at : { lat: row.lat, lon: row.lon, tz: row.tz };
  const water = row.is_ocean === 1;
  return {
    placeId: row.place_id,
    name: row.name,
    region: row.region,
    country: row.country,
    ...(row.cc ? { countryCode: row.cc } : {}),
    lat: spot.lat,
    lon: spot.lon,
    isOcean: water,
    ...(water ? { oceanName: row.name } : {}),
    summary: details?.summary ?? '',
    ...(details?.summaryUrl ? { summaryUrl: details.summaryUrl } : {}),
    photoUrl: details?.photo?.url ?? '',
    photoCredit: details?.photo?.credit ?? '',
    ...(details?.photo ? { photoPageUrl: details.photo.pageUrl } : {}),
    timeZone: spot.tz,
  };
}

export const readPlace = (db: D1Database, placeId: string): Promise<PlaceRow | null> =>
  db.prepare('SELECT * FROM places WHERE place_id = ?1').bind(placeId).first<PlaceRow>();

/** Remembers a town the first time anyone lands there. This is how its id becomes known to the rest of the app. */
export async function keepTown(db: D1Database, town: Town): Promise<PlaceRow> {
  const kept = await db
    .prepare(
      `INSERT INTO places (place_id, name, region, country, cc, is_ocean, lat, lon, tz, area, wikidata, page, guide)
       SELECT ?1, ?2, ?3, ?4, ?5, 0, ?6, ?7, ?8, ?9, a.wikidata, a.page, a.guide
         FROM (SELECT 1) LEFT JOIN articles a ON a.id = ?10
        WHERE true
       ON CONFLICT (place_id) DO UPDATE SET name = excluded.name
       RETURNING *`,
    )
    .bind(
      `gn:${town.id}`,
      town.name,
      town.region,
      countryName(town.cc),
      town.cc,
      town.lat,
      town.lon,
      town.tz || nauticalZone(town.lon),
      town.area || (town.cc ? `land:${town.cc}` : ''),
      town.id,
    )
    .first<PlaceRow>();
  return kept!;
}
