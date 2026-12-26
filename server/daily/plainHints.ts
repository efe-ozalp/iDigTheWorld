import type { Hint } from '../../shared/contracts.js';
import { antipode } from '../../shared/geo.js';
import type { Candidate, Ctx, PlaceModule } from '../modules.js';

const CONTINENTS: Record<Candidate['continent'], string> = {
  AF: 'Africa',
  AN: 'Antarctica',
  AS: 'Asia',
  EU: 'Europe',
  NA: 'North America or the Caribbean',
  OC: 'Australia or the islands of the Pacific',
  SA: 'South America',
};

function belt(lat: number): string {
  const from = Math.abs(lat);
  if (from < 23.4) return 'in the tropics';
  if (from < 45) return 'nearer the Equator than the Pole';
  if (from < 66.6) return 'nearer the Pole than the Equator';
  return 'where the midsummer sun never sets';
}

const half = (lat: number) => (lat >= 0 ? 'north' : 'south');

/** What a clock set by the sun says there when it is noon in Greenwich. */
function sunTime(lon: number): string {
  const hour = (12 + Math.round(lon / 15) + 24) % 24;
  if (hour === 0) return 'midnight';
  if (hour === 12) return 'noon as well';
  return hour < 12 ? `about ${hour} in the morning` : hour < 18 ? `about ${hour - 12} in the afternoon` : `about ${hour - 12} at night`;
}

/** Where to dig from to come up at a place, in words that fit after "set your explorer down". */
export async function whereToStart(target: Candidate, places: PlaceModule, ctx: Ctx): Promise<string> {
  const start = antipode(target);
  const from = await places
    .at(start, ctx, { wait: false })
    .then(({ place }) => (place.isOcean ? `in the ${place.name.replace(/^the /i, '')}` : `in ${place.country || place.name}`))
    .catch(() => `${half(start.lat)} of the Equator`);
  return `${from}, ${belt(start.lat)}`;
}

/**
 * Hints made from nothing but a place's position and the letters of its name.
 * The last resort: used only when a day is about to begin and no written hints
 * could be had, so that a silent AI provider never costs the world a sticker.
 */
export function plainHints(target: Candidate, start: string): Hint[] {
  const letters = Array.from(target.name.normalize('NFC')).filter((letter) => /\p{L}/u.test(letter));

  return [
    {
      level: 1,
      kind: 'region',
      text: target.isOcean
        ? `Look out to sea, ${half(target.lat)} of the Equator and ${belt(target.lat)}.`
        : `Look in ${CONTINENTS[target.continent]}, ${half(target.lat)} of the Equator and ${belt(target.lat)}.`,
    },
    { level: 2, kind: 'culture', text: `When the sun stands at noon over Greenwich, a sundial there would say ${sunTime(target.lon)}.` },
    {
      level: 3,
      kind: 'giveaway',
      text: `The name on the sticker begins with “${letters[0]?.toUpperCase() ?? '?'}” and has ${letters.length} letters.`,
    },
    { level: 4, kind: 'antipode', text: `To come up there, set your explorer down ${start}.` },
  ];
}
