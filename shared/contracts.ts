import type { LatLon, Place, TopicCard } from './types.js';

/**
 * Data shapes of the public app: every /api request and response. Written from
 * docs/CONTRACTS.md, which explains the rules behind them. Change both together.
 */

/** A UTC calendar date such as "2026-12-24". */
export type Day = string;
/** An ISO 8601 UTC timestamp. */
export type Timestamp = string;

/**
 * Stable name for a place, and the key its cards are stored under.
 *   gn:5261457         a GeoNames place
 *   sea:indian-ocean   a Natural Earth body of water
 *   land:AU-NT         a region with no named place near the point
 */
export type PlaceId = string;

/** Languages cards and place text can be stored in. English only at launch. */
export type Lang = 'en';

/** A text a card was written from. Shown under the card as a link. */
export interface CardSource {
  title: string;
  url: string;
  site: 'wikipedia' | 'wikivoyage';
  /** Language of the source text, for example "es". */
  lang: string;
  licence: 'CC BY-SA 4.0';
}

/** A card the server wrote and stored. Its `id` is stable and opaque, and is used to report it. */
export interface WrittenCard extends TopicCard {
  placeId: PlaceId;
  /** At least one. */
  sources: CardSource[];
  /** So the card can say "Written by AI from Wikipedia" and when. */
  writtenOn: Day;
}

/** Shown in place of a card that could not be written or did not pass its check. */
export interface EncyclopediaCard {
  placeId: PlaceId;
  topicPath: string[];
  title: string;
  text: string;
  source: CardSource;
}

/** A sticker as it sits in the passport. The first six fields match what `localStorage` holds today. */
export interface PassportSticker {
  id: string;
  image: string;
  place: string;
  /** Centre of the sticker, as fractions of the open passport. */
  x: number;
  y: number;
  /** Degrees. */
  tilt: number;
  /** "daily" for a day's hidden sticker, "collectible" for a permanent one such as Madison's. */
  kind: 'daily' | 'collectible';
  /** The day a daily sticker belonged to. */
  day?: Day;
  /** */
  foundAt: Timestamp;
}

/** A visa in the passport: one for each country the explorer has surfaced in, and one for each sea. */
export interface Stamp {
  /** "country:Japan", or the PlaceId of a sea or of land that no single country holds. */
  id: string;
  /** The country or the sea, never a town. */
  name: string;
  isOcean: boolean;
  firstVisit: Day;
  visits: number;
}

/** An anonymous explorer. There is no name, because nobody else ever sees them. */
export interface Player {
  since: Day;
  /** Whether a passport key exists for moving to another device. */
  hasKey: boolean;
  digs: number;
}

export type HintLevel = 1 | 2 | 3 | 4;

export interface Hint {
  level: HintLevel;
  kind: 'region' | 'culture' | 'giveaway' | 'antipode';
  text: string;
}

/** What a dig says about the daily sticker once the explorer surfaces. */
export type DailyResult =
  /** Inside the radius. The sticker is on the page, ready to peel. */
  | { status: 'found'; sticker: { image: string; place: string; day: Day } }
  /** Inside the radius, but the sticker washed ashore: swim to the nearest coast. */
  | { status: 'ashore' }
  | {
      status: 'missed';
      /** Two significant figures, and never less than the radius. */
      distanceKm: number;
      /** Compared with this player's previous dig today. */
      trend: 'first' | 'warmer' | 'colder' | 'same';
    }
  /** Already in the passport. */
  | { status: 'claimed' }
  /** No sticker today, or the service is degraded. */
  | { status: 'none' };

export interface PlaceResponse {
  place: Place;
  /** Up to four sentences for "Did you know?". */
  facts: string[];
  /**
   * True when the summary or photo is not stored yet and could not be fetched in
   * time. The browser may then load them from Wikipedia itself, for display only.
   * A thin reply is cached for one minute, not a day.
   */
  thin: boolean;
}

export interface CoastResponse {
  place: Place;
  facts: string[];
  thin: boolean;
  /** How far the explorer swims. */
  distanceKm: number;
}

export interface CardsResponse {
  cards: WrittenCard[];
}

export interface CardRequest {
  placeId: PlaceId;
  /** Starts with a Topic, 1 to 5 entries. */
  topicPath: string[];
  lang?: Lang;
  /** The page is asking ahead of a click. May be declined to save budget. */
  ahead?: boolean;
}

export type CardResponse =
  | { card: WrittenCard }
  /** The encyclopedia's words, or null when the server has none: the page then shows the summary it already has. */
  | { encyclopedia: EncyclopediaCard | null; reason: 'budget' | 'unsupported' | 'failed' | 'no_source' };

export interface CardReport {
  cardId: string;
  reason: 'wrong' | 'unkind' | 'broken' | 'other';
}

export interface DigRequest {
  origin: LatLon;
  /**
   * Made by the browser, 16 to 64 letters, digits, "-" or "_". Sending the same
   * one again gives the same dig instead of a second. It only ever finds the
   * player's own digs.
   */
  requestId?: string;
}
export interface DigResponse {
  digId: string;
  /** The day this dig counts for, fixed when it starts. */
  day: Day;
  /** The exact antipode, worked out by the server. */
  destination: LatLon;
}

export interface SurfaceResponse {
  stamp: Stamp;
  isNewStamp: boolean;
  daily: DailyResult;
}

export interface SwimResponse extends CoastResponse, SurfaceResponse {}

export interface DailyResponse {
  day: Day;
  live: boolean;
  /** The next 00:00 UTC, when today's sticker is gone for good. */
  endsAt: Timestamp;
  /** Yesterday's answer, now that it is over. It can no longer be collected. */
  yesterday: { day: Day; place: string; country: string } | null;
}

export interface MyDailyResponse {
  day: Day;
  /** The hints opened so far. */
  hints: Hint[];
  /** Today's digs that missed, newest first, at most 20. */
  misses: { surfacedAt: LatLon; distanceKm: number }[];
  /** The dig that found the sticker, even before it is peeled. */
  foundWith: string | null;
  /** Whether it is in the passport. */
  claimed: boolean;
  /** Every sticker found but not peeled that can still be claimed, newest first. Not only today's. */
  unpeeled: { digId: string; sticker: Extract<DailyResult, { status: 'found' }>['sticker'] }[];
}

export interface ClaimRequest {
  digId: string;
}
export interface ClaimResponse {
  sticker: PassportSticker;
}

export interface PassportResponse {
  player: Player;
  stickers: PassportSticker[];
  /** Newest first, 60 at a time. */
  stamps: Stamp[];
  stampCount: number;
  nextStamps: string | null;
}

/** What an old browser passport may bring with it. Images and place names are ignored and looked up by ID. */
export interface PassportImport {
  version: 1;
  stickers: { id: string; x: number; y: number; tilt: number }[];
}

export interface LinkResponse {
  player: Player;
  /** What this device added to the passport it joined. */
  added: { stickers: number; stamps: number };
}

export interface PlayerExport {
  exportedAt: Timestamp;
  player: Player;
  stickers: PassportSticker[];
  stamps: Stamp[];
}

export interface HealthResponse {
  ok: boolean;
  version: string;
}
