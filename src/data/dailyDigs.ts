import type { LatLon, Topic } from '../../shared/types';
import { distanceKm } from '../lib/geo';

/**
 * Permanent stickers: a place that keeps a sticker of its own on the deepest
 * card of one of its topics, on every day of the year. Finding one means
 * digging all the way down to bedrock there. They have nothing to do with the
 * day's hidden sticker, whose place this app is never told (see lib/daily.ts).
 *
 * The sticker pictures are the team's own PNGs in /public/stickers, used
 * exactly as supplied.
 */
export interface DailyDig {
  /** Also the sticker's ID in the passport. */
  id: string;
  /** The place's name. */
  name: string;
  point: LatLon;
  /** The topic whose bedrock card carries the sticker. */
  topic: Topic;
  /** The sticker's picture. */
  sticker: string;
}

declare const __BUILD_ID__: string;

const KEEPSAKES: readonly DailyDig[] = [
  {
    // The first of them all, from MadHacks 2026.
    id: 'madison',
    name: 'Madison',
    point: { lat: 43.0747, lon: -89.3842 },
    topic: 'history',
    sticker: `/stickers/madison.png?v=${__BUILD_ID__}`,
  },
];

/** How close a spot must be to count as the sticker's place. */
const NEAR_KM = 40;

/** The permanent sticker kept at a spot under a topic, if there is one. */
export function keepsakeAt(point: LatLon, topic: Topic): DailyDig | undefined {
  return KEEPSAKES.find((one) => one.topic === topic && distanceKm(one.point, point) <= NEAR_KM);
}
