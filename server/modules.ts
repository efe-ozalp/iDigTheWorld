import type { CardSource, Day, Hint, PassportSticker, PlaceId, Stamp } from '../shared/contracts.js';
import type { LatLon, Place } from '../shared/types.js';
import type { Env } from '../worker/env.js';

/**
 * What the server's modules offer each other, from docs/CONTRACTS.md section 9.
 * A module calls another only through these.
 */

/** Passed to every handler. */
export interface Ctx {
  env: Env;
  /** From the path, for example digId. */
  params: Record<string, string>;
  /** Finish work after the response is sent. */
  waitUntil(work: Promise<unknown>): void;
  now(): Date;
}
export type Handler = (request: Request, ctx: Ctx) => Promise<Response>;
export interface Route {
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  /** For example "/api/digs/:digId/surface". */
  path: string;
  handler: Handler;
}

/** server/players.ts, owner: passport */
export interface PlayerModule {
  /** The player for this request, or null. */
  current(request: Request, ctx: Ctx): Promise<{ playerId: number } | null>;
  /** The same, creating one if needed. Put setCookie on the response when it is set. */
  ensure(request: Request, ctx: Ctx): Promise<{ playerId: number; setCookie?: string }>;
  /** Stamps the visa of the country or sea. `at` is where the dig came up, which can lie in a disputed area although the nearest town does not. */
  addStamp(playerId: number, place: Place, day: Day, ctx: Ctx, at?: LatLon): Promise<{ stamp: Stamp; isNew: boolean }>;
  addDailySticker(playerId: number, found: { day: Day; place: string; image: string; foundAt: Date }, ctx: Ctx): Promise<PassportSticker>;
}

/** server/places.ts, owner: data */
export interface PlaceModule {
  /** With wait false it answers at once, and fetches the words and picture of a new place after the reply. */
  at(point: LatLon, ctx: Ctx, options?: { wait?: boolean }): Promise<{ place: Place; facts: string[]; thin: boolean }>;
  byId(placeId: PlaceId, ctx: Ctx): Promise<Place | null>;
  /** Up to 100 at once. Unknown ids are left out. */
  many(placeIds: PlaceId[], ctx: Ctx): Promise<Map<PlaceId, Place>>;
  nearestCoast(point: LatLon, ctx: Ctx, options?: { wait?: boolean }): Promise<{ place: Place; facts: string[]; thin: boolean; distanceKm: number } | null>;
  /** Text to write from, best first, at most about 3,500 tokens. Fetched once, then stored. */
  sources(placeId: PlaceId, topicPath: string[], ctx: Ctx): Promise<SourceText[]>;
  /** Every name the place and its region go by, for the check that a hint gives nothing away. */
  aliases(placeId: PlaceId, ctx: Ctx): Promise<string[]>;
}
export interface SourceText extends CardSource {
  body: string;
}

/** server/candidates.ts, owner: data. Reads only our own database. */
export interface CandidateModule {
  list(ctx: Ctx): Promise<Candidate[]>;
}
export interface Candidate extends LatLon {
  placeId: PlaceId;
  name: string;
  country: string;
  continent: 'AF' | 'AN' | 'AS' | 'EU' | 'NA' | 'OC' | 'SA';
  subregion: string;
  isOcean: boolean;
  quality: number;
}

/** ai/hints.ts, owner: AI. Throws if no safe set could be written; the job then picks another place. */
export interface HintModule {
  write(place: Place, sources: SourceText[], ctx: Ctx): Promise<[Hint, Hint, Hint, Hint]>;
}

/** server/limits.ts, owner: platform */
export interface LimitModule {
  /** Counts one use. False means over the limit. */
  take(name: string, who: string, max: number, windowSeconds: number, ctx: Ctx): Promise<boolean>;
  /** A daily-salted hash of the caller's network. The raw address is never stored. */
  network(request: Request, ctx: Ctx): Promise<string>;
}

/** server/upstream.ts, owner: platform. The only way to call Wikimedia from the server. */
export interface UpstreamModule {
  /** Paced, identified, retried after Retry-After, timed out. Null when over budget or failed. */
  fetchJson(url: string, timeoutMs: number, ctx: Ctx): Promise<unknown | null>;
}
