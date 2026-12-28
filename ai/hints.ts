import { log } from '../server/log.js';
import type { Ctx, HintModule } from '../server/modules.js';
import { places } from '../server/places.js';
import { antipode, distanceKm } from '../shared/geo.js';
import type { LatLon, Place } from '../shared/types.js';
import { AiError, aiReady } from './provider.js';
import { paidModels, SHARES } from './spend.js';
import { writeHints, type AntipodeFacts, type HintSet } from './write-hints.js';

export { HintError } from './write-hints.js';

/**
 * The daily sticker's four hints, written once from the sources.
 *
 * The place is SECRET. Nothing in this file may log, throw or return its name,
 * its id or a hint's text; an error says only that it did not work out.
 */

const COMPASS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];

/** Which way one point lies from another, in words. */
export function directionFrom(from: LatLon, to: LatLon): string {
  const rad = Math.PI / 180;
  const dLon = (to.lon - from.lon) * rad;
  const y = Math.sin(dLon) * Math.cos(to.lat * rad);
  const x = Math.cos(from.lat * rad) * Math.sin(to.lat * rad) - Math.sin(from.lat * rad) * Math.cos(to.lat * rad) * Math.cos(dLon);
  const bearing = (Math.atan2(y, x) / rad + 360) % 360;
  return COMPASS[Math.round(bearing / 45) % 8];
}

const twoFigures = (km: number): number => {
  const step = 10 ** Math.max(0, Math.floor(Math.log10(Math.max(km, 1))) - 1);
  return Math.round(km / step) * step;
};
const sea = (name: string): string => (/^the /i.test(name) ? name : `the ${name}`);

/** Where a hole must start to come out at the place. Worked out here, so it is always right. */
export async function antipodeFacts(place: Place, ctx: Ctx): Promise<AntipodeFacts> {
  const start = antipode(place);
  // Only names are needed, so nobody waits for a photo and an article.
  const { place: there } = await places.at(start, ctx, { wait: false });
  if (!there.isOcean) {
    const where = [there.name, there.country].filter(Boolean).join(', ');
    const km = distanceKm(there, start);
    const near = km < 30 ? `at ${where}` : `about ${twoFigures(km)} km ${directionFrom(there, start)} of ${where}`;
    return {
      facts: `The hole must start on land, ${near}.`,
      plain: `Start your hole ${near}, and you will come out in the right place.`,
      anchors: [there.name, there.country].filter(Boolean),
    };
  }
  const ocean = sea(there.oceanName || there.name);
  const coast = await places.nearestCoast(start, ctx, { wait: false }).catch(() => null);
  if (!coast) {
    const half = start.lat < 0 ? 'south' : 'north';
    return {
      facts: `The hole must start in open water, in ${ocean}, ${half} of the Equator.`,
      plain: `Start your hole at sea, in ${ocean}, ${half} of the Equator.`,
      anchors: [there.oceanName || there.name],
    };
  }
  const shore = [coast.place.name, coast.place.country].filter(Boolean).join(', ');
  const offset = `about ${twoFigures(distanceKm(coast.place, start))} km ${directionFrom(coast.place, start)} of ${shore}`;
  return {
    facts: `The hole must start in open water, in ${ocean}, ${offset}.`,
    plain: `Start your hole at sea, in ${ocean}, ${offset}.`,
    anchors: [there.oceanName || there.name, coast.place.name, coast.place.country].filter(Boolean),
  };
}

/** On a developer's machine without a key: texts that give nothing away, so the game can still be played. */
export const STAND_INS: HintSet = [
  { level: 1, kind: 'region', text: 'A stand-in hint about the region and its climate.' },
  { level: 2, kind: 'culture', text: 'A stand-in hint about its culture or history.' },
  { level: 3, kind: 'giveaway', text: 'A stand-in hint that nearly gives it away.' },
  { level: 4, kind: 'antipode', text: 'A stand-in hint about where to start digging.' },
];

export const hints: HintModule = {
  async write(place, sources, ctx) {
    if (!aiReady(ctx.env, 'hint')) {
      if (ctx.env.ENVIRONMENT === 'development') return STAND_INS;
      log.error('config.missing', { setting: 'ANTHROPIC_API_KEY' });
      throw new AiError('config', 'No model is set up to write hints.');
    }
    return writeHints(place, sources, await antipodeFacts(place, ctx), paidModels(ctx, SHARES.hints));
  },
};
