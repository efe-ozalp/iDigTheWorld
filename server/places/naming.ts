import type { LatLon } from '../../shared/types.js';

/**
 * Where the app does not follow GeoNames. Both lists are meant to be easy to
 * change: they are applied whenever a place is read, so nothing stored in a
 * database has to be touched.
 */

/** Names that are out of date or colonial in GeoNames, by place id, each with its article on the English Wikipedia. */
const RENAMED: Record<string, { name: string; was: string; page: number }> = {
  'gn:8640375': { name: 'Uluru', was: 'Ayers Rock', page: 133260 },
  'gn:2028462': { name: 'Ulaanbaatar', was: 'Ulan Bator', page: 67397 },
  'gn:57289': { name: 'Hargeisa', was: 'Hargeysa', page: 864284 },
};

export const nameOf = (placeId: string, name: string): string => RENAMED[placeId]?.name ?? name;
export const pageOf = (placeId: string, page: number | null): number | null => RENAMED[placeId]?.page ?? page;
/** The name it replaced, which is still a name people know the place by. */
export const formerName = (placeId: string): string | undefined => RENAMED[placeId]?.was;

/**
 * Regions named after a direction, a river or a sea, which read as something
 * else on their own: a desert page headed "Red Sea", or one headed "Central".
 * What each one is comes from Natural Earth, corrected for Cameroon and The Gambia.
 */
const KINDS: Record<string, string> = {
  Region:
    'CG-14 CM-CE CM-EN CM-ES CM-LT CM-NO CM-NW CM-OU CM-SU CM-SW ER-DK ER-DU GB-HLD GH-CP GH-EP GH-NP GH-UE GH-UW GH-WP GM-L GM-M GM-U GM-W IS-1 IS-3 IS-5 IS-6 IS-7 IS-8 KG-Y NZ-BOP SO-BY TG-M TG-P TG-S',
  Province: 'KE-200 KE-300 KE-400 KE-500 KE-800 PH-MOU ZA-NW ZM-06',
  State: 'NG-DE SD-NB SD-NR SD-NW SD-RS SS-LK SS-NU',
  District: 'BW-CE BW-NE BW-NW BW-SE HK-X01 HK-X18 MU-BL PG-NCD SG-03',
  Governorate: 'BH-16 BH-17 EG-BA EG-WAD',
  Division: 'FJ-C FJ-E FJ-N FJ-W',
  Department: 'BJ-LI BJ-PL HT-CE',
};
const KIND_OF = new Map<string, string>(Object.entries(KINDS).flatMap(([kind, codes]) => codes.split(' ').map((code) => [`land:${code}`, kind] as const)));
const HAS_KIND = new RegExp(` (${Object.keys(KINDS).join('|')})$`, 'i');

/** "Red Sea" as "Red Sea Governorate", for the areas above. Other names stay as they are. */
export const areaName = (areaId: string, name: string): string => {
  const kind = KIND_OF.get(areaId);
  return kind && name && !HAS_KIND.test(name) ? `${name} ${kind}` : name;
};
/** The name without the word for what it is, as people also say it. */
export const shortAreaName = (name: string): string => name.replace(HAS_KIND, '');

export interface DisputedArea extends LatLon {
  placeId: string;
  name: string;
  tz: string;
  /** Its article on the English Wikipedia. */
  page: number;
  /** True where even the names of the villages take a side: the whole area then goes by its own name. */
  asOne?: true;
  /** A rough outline as [latitude, longitude], good to a kilometre or two. */
  outline: [number, number][];
}

/**
 * Land that more than one country claims, shown without any country until the
 * owner decides otherwise. To give an area back to GeoNames, delete its entry.
 * (Natural Earth leaves the Spratly Islands, Scarborough Reef and the Siachen
 * Glacier without a country itself: see data/outlines.py.)
 */
const DISPUTED: DisputedArea[] = [
  {
    // The part held by Israel since 1967. The villages keep their names.
    placeId: 'land:golan-heights', name: 'Golan Heights', lat: 33, lon: 35.75, tz: 'Asia/Jerusalem', page: 7515865,
    outline: [
      [33.285, 35.61], [33.262, 35.61], [33.256, 35.662], [33.23, 35.666], [33.16, 35.668], [33.12, 35.655], [33.06, 35.636],
      [33.02, 35.628], [32.96, 35.625], [32.905, 35.622], [32.88, 35.645], [32.8, 35.646], [32.76, 35.65], [32.735, 35.642],
      [32.69, 35.645], [32.68, 35.66], [32.695, 35.7], [32.74, 35.77], [32.82, 35.82], [32.9, 35.84], [32.98, 35.85], [33.06, 35.85],
      [33.12, 35.815], [33.2, 35.82], [33.32, 35.82], [33.33, 35.77], [33.285, 35.69],
    ],
  },
  {
    // East of the 1949 line and inside the city limits Israel drew in 1967, with the Old City.
    placeId: 'land:east-jerusalem', name: 'East Jerusalem', lat: 31.79, lon: 35.24, tz: 'Asia/Jerusalem', page: 343508,
    outline: [
      [31.865, 35.205], [31.865, 35.225], [31.843, 35.226], [31.843, 35.247], [31.82, 35.25], [31.8, 35.256], [31.765, 35.253],
      [31.735, 35.25], [31.722, 35.24], [31.715, 35.225], [31.718, 35.21], [31.725, 35.175], [31.742, 35.178], [31.745, 35.2],
      [31.742, 35.21], [31.73, 35.212], [31.73, 35.226], [31.745, 35.226], [31.75, 35.2285], [31.771, 35.2285], [31.7765, 35.227],
      [31.782, 35.2265], [31.789, 35.2275], [31.797, 35.217], [31.803, 35.21], [31.808, 35.2], [31.805, 35.185], [31.825, 35.178],
      [31.835, 35.208],
    ],
  },
  {
    placeId: 'land:aksai-chin', name: 'Aksai Chin', lat: 35, lon: 79, tz: 'Asia/Urumqi', page: 66988, asOne: true,
    outline: [
      [35.5, 77.95], [35.65, 78.15], [35.9, 79], [35.93, 79.35], [35.85, 79.75], [35.72, 80.1], [35.5, 80.3], [35.25, 80.3],
      [35, 80.15], [34.7, 79.85], [34.42, 79.55], [34.35, 79.05], [34.6, 78.55], [34.75, 78.25], [35.1, 78.1], [35.3, 78.05],
    ],
  },
  {
    placeId: 'land:paracel-islands', name: 'Paracel Islands', lat: 16.6667, lon: 112.3333, tz: 'Asia/Shanghai', page: 23410, asOne: true,
    outline: [[15.6, 111], [17.2, 111], [17.2, 113], [15.6, 113]],
  },
];

/** The disputed area a point is in, if it is in one. */
export function disputedAt({ lat, lon }: LatLon): DisputedArea | null {
  return (
    DISPUTED.find(({ outline }) => {
      let inside = false;
      for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
        const [yi, xi] = outline[i];
        const [yj, xj] = outline[j];
        if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
      }
      return inside;
    }) ?? null
  );
}
