# Contracts

Status: **approved** on 2026-12-24. This is what every agent builds against. Change it only through a PR that the lead reviews, and update `shared/` in the same commit.

The lead turns this file into `shared/contracts.ts`, the two database migrations, `config/` and stub routes in one PR *before* the agents start. Everyone branches from that.

Contents: [1 Rules](#1-rules-for-every-route) · [2 Shared types](#2-shared-types) · [3 Places and cards](#3-routes-places-and-cards) · [4 Digging and the sticker](#4-routes-digging-and-the-daily-sticker) · [5 Player and passport](#5-routes-player-and-passport) · [6 Admin](#6-routes-admin) · [7 Configuration](#7-configuration) · [8 Database](#8-database) · [9 Between modules](#9-contracts-between-modules) · [10 Jobs](#10-scheduled-jobs) · [11 Environment](#11-environment-variables) · [12 Who owns what](#12-who-owns-what) · [13 Done means](#13-done-means)

**The game in one line:** one hidden sticker a day for the whole world, and the only stake is missing it. There are no leaderboards, scores, streaks or ranks, and nothing a player does costs them anything. Don't add any.

## 1. Rules for every route

- **Same origin only.** No CORS headers are sent. A request that changes something must have `Content-Type: application/json` and, if the browser sent an `Origin`, it must be ours. Otherwise 403 `bad_origin`.
- **Body limit** 16 KB. Unknown fields are ignored, and wrong types get 400 `bad_request`.
- **Errors** always look like this, with a matching status. `error` is for code, `message` is safe to show. Never include a stack trace or an upstream message.

  ```json
  { "error": "rate_limited", "message": "You've dug a lot of holes. Try again in a minute." }
  ```

  | Status | `error` codes |
  |---|---|
  | 400 | `bad_request` |
  | 401 | `no_player` (a route that needs a passport was called without one), `not_admin` |
  | 403 | `bad_origin` |
  | 404 | `not_found` |
  | 409 | `too_soon`, `wrong_state`, `not_offered` |
  | 429 | `rate_limited`, always with a `Retry-After` header |
  | 405 | `bad_request`, for a method the route doesn't have |
  | 500, 502, 503 | `upstream`, `busy`, `unavailable` |

- **Time.** Timestamps are ISO 8601 in UTC (`2026-12-24T09:30:00.000Z`). A `Day` is a UTC date (`2026-12-24`).
- **Coordinates** are decimal degrees, checked for range, rounded to 4 decimals on arrival.
- **Player.** The cookie `idig_player` holds a random 256-bit token: `HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=34560000`. Only a hash of it is stored. It is created by the first request that needs it (`POST /api/digs`, passport import or passport link), never by just opening the page.
- **Caching.** *Public* means `Cache-Control: public, max-age=…` and no `Set-Cookie`. *Private* means `private, no-store`. Anything that depends on the player is private.
- **Secrecy.** No route may return the daily sticker's place, coordinates, region or exact distance before the player has found it, or before that day is over. No log line, header or error may carry them either.
- **If the API is down**, the client must still dig: it computes the antipode itself and shows the place, without stamps or the daily sticker.

## 2. Shared types

These go in `shared/types.ts` and `shared/contracts.ts`. Existing names stay; new fields are marked.

```ts
export interface LatLon {
  /** Degrees north, -90 to 90. */
  lat: number;
  /** Degrees east, -180 to 180. */
  lon: number;
}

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

export interface Place extends LatLon {
  /** NEW. Always set by the server; missing only in lookups the browser did itself. */
  placeId?: PlaceId;
  name: string;
  /** NEW. State or province, or ''. */
  region?: string;
  /** Empty for international waters. */
  country: string;
  /** NEW. ISO 3166-1 alpha-2, for example "NZ". */
  countryCode?: string;
  isOcean: boolean;
  oceanName?: string;
  summary: string;
  summaryUrl?: string;
  photoUrl: string;
  photoCredit: string;
  photoPageUrl?: string;
  /** CHANGED: optional. Clocks are drawn from timeZone. */
  localTime?: string;
  timeZone?: string;
}

export const TOPICS = ['cuisine', 'culture', 'history', 'biosphere'] as const;
export type Topic = (typeof TOPICS)[number];
export const MAX_TOPIC_DEPTH = 5;

/** NEW. A text a card was written from. Shown under the card as a link. */
export interface CardSource {
  title: string;
  url: string;
  site: 'wikipedia' | 'wikivoyage';
  /** Language of the source text, for example "es". */
  lang: string;
  licence: 'CC BY-SA 4.0';
}

/** Unchanged. The prepared sample cards in the app use this shape. */
export interface TopicCard {
  id: string;
  placeName: string;
  topicPath: string[];
  title: string;
  hook: string;
  facts: [string, string, string];
  subtopics: string[];
}

/** NEW. A card the server wrote and stored. Its `id` is stable and opaque, and is used to report it. */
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
  /** NEW. "daily" for a day's hidden sticker, "collectible" for a permanent one such as Madison's. */
  kind: 'daily' | 'collectible';
  /** NEW. The day a daily sticker belonged to. */
  day?: Day;
  /** NEW. */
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
```

## 3. Routes: places and cards

### `GET /api/place?lat=&lon=&lang=en`

What is at a point. Replaces the browser's own chain of lookups. *Public, 1 day.* Owner: data.

```ts
interface PlaceResponse {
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
```

Always answers 200 for a valid point; every point on Earth has at least a region or a sea.

### `GET /api/coast?lat=&lon=`

The nearest named coast to a point at sea. *Public, 1 day.* Owner: data.

```ts
interface CoastResponse {
  place: Place;
  facts: string[];
  thin: boolean;
  /** How far the explorer swims. */
  distanceKm: number;
}
```

409 `wrong_state` if the point is on land.

### `GET /api/cards?placeId=&lang=en`

The opening cards already stored for a place, zero to four of them. Never writes a card. *Public, 5 minutes.* Owner: AI.

```ts
interface CardsResponse {
  cards: WrittenCard[];
}
```

### `POST /api/card`

One card, written now if nobody has asked for it before. *Private.* Owner: AI.

```ts
interface CardRequest {
  placeId: PlaceId;
  /** Starts with a Topic, 1 to 5 entries. */
  topicPath: string[];
  lang?: Lang;
  /** The page is asking ahead of a click. May be declined to save budget. */
  ahead?: boolean;
}

type CardResponse =
  | { card: WrittenCard }
  /** The encyclopedia's words, or null when the server has none: the page then shows the summary it already has. */
  | { encyclopedia: EncyclopediaCard | null; reason: 'budget' | 'unsupported' | 'failed' | 'no_source' };
```

- The server gathers the source text. **It never accepts source text, a place name or a prompt from the browser.**
- 404 `not_found` for an unknown `placeId`. A place becomes known through `/api/place`.
- 409 `not_offered` if the last step of `topicPath` is not a sub-topic of a stored parent card (any prompt version), or if the topic isn't available there. Open water offers only `biosphere`.
- 204 with no body when `ahead` is true and the day's AI spending is past half the cap.
- Two people asking at once get the same card. The second waits up to 20 seconds, then gets 503 `busy` with `Retry-After`.
- Limits: 30 new cards an hour per player, 300 per network. Stored cards don't count.

### `POST /api/card/report`

Owner: AI. Needs a player. 204 on success, including repeats.

```ts
interface CardReport {
  cardId: string;
  reason: 'wrong' | 'unkind' | 'broken' | 'other';
}
```

There is no free text, by design. Three different players reporting a card take it out of service: the place shows encyclopedia text until the card is rewritten or an admin restores it. One `unkind` report is enough for the first 20 cards that go that way in a UTC day, worldwide (`cardsDownByOneReportPerDay` in `config/limits.ts`). After that an `unkind` report counts like any other, so nobody can empty the library alone.

Limits: 10 reports an hour per player, 60 per network. Beyond that, 429 `rate_limited`.

## 4. Routes: digging and the daily sticker

Owner: sticker, except stamps, which come from the passport module.

### `POST /api/digs`

Call this the moment a dig starts. The animation never waits for it. *Private.* Creates the player if needed.

```ts
interface DigRequest {
  origin: LatLon;
  /** Made by the browser: 16 to 64 letters, digits, "-" or "_". */
  requestId?: string;
}
interface DigResponse {
  digId: string;
  /** The day this dig counts for, fixed when it starts. */
  day: Day;
  /** The exact antipode, worked out by the server. */
  destination: LatLon;
}
```

- The browser sends the request again if no answer comes, with the same `requestId`. The server then gives the first answer again: same dig, same day, counted once.
- A `requestId` only ever finds the player's own digs. Two players sending the same one get a dig each.
- Limits: 30 digs in 10 minutes and 300 a day per player. Repeats don't count.

### `POST /api/digs/:digId/surface`

Call this when the explorer surfaces. No body. *Private.* Asking again returns the first answer.

```ts
interface SurfaceResponse {
  stamp: Stamp;
  isNewStamp: boolean;
  daily: DailyResult;
}
```

- 409 `too_soon` with `Retry-After: 1` if less than `minDigMs` has passed. The dig has a Skip button, so this is short and the client simply retries.
- 409 `wrong_state` if the dig is more than 30 minutes old. A dig started before midnight UTC still counts for its own day.
- 404 if the dig belongs to someone else.

### `POST /api/digs/:digId/swim`

Swim to the nearest coast from a dig that surfaced at sea. The server works out the coast itself. *Private.*

```ts
interface SwimResponse extends CoastResponse, SurfaceResponse {}
```

409 `wrong_state` on land or before surfacing. On an ocean day, this is where `ashore` becomes `found`.

### `GET /api/daily`

*Public, 60 seconds.* Reveals nothing about where.

```ts
interface DailyResponse {
  day: Day;
  live: boolean;
  /** The next 00:00 UTC, when today's sticker is gone for good. */
  endsAt: Timestamp;
  /** Yesterday's answer, now that it is over. It can no longer be collected. */
  yesterday: { day: Day; place: string; country: string } | null;
}
```

### `GET /api/daily/me`

*Private.* 401 `no_player` before the first dig or hint.

```ts
interface MyDailyResponse {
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
  unpeeled: { digId: string; sticker: { image: string; place: string; day: Day } }[];
}
```

### `POST /api/daily/hints`

`{ "level": 1 }` returns a `Hint`. *Private.* Creates the player if needed. Every hint is free, and opening one has no effect on anything else. Levels 1, 2 and 3 open in order, so nobody sees the giveaway by accident; level 4, the antipode hint, can be opened any time after level 1. Out of order gets 409 `not_offered`.

### `POST /api/daily/claim`

Peel the sticker. *Private.* Asking again returns the same answer.

```ts
interface ClaimRequest {
  digId: string;
}
interface ClaimResponse {
  sticker: PassportSticker;
}
```

- Accepted only when that dig's stored result is `found`, it belongs to this player, and today's sticker isn't already theirs. The server never takes a position, distance or time from the browser.
- What counts is that the dig started on that day. A sticker that was found but not peeled can still be peeled until 48 hours after its day ends.
- The browser keeps every find until those 48 hours are up, whatever a claim answers.
- A day that was missed can never be claimed later.

### `GET /api/stickers/:artId.svg`

The artwork. `artId` is 128 random bits and has nothing to do with the day or place. *Public, 1 year, immutable.* Served as `image/svg+xml` with `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'`.

## 5. Routes: player and passport

Owner: passport.

| Route | Request | Response | Notes |
|---|---|---|---|
| `GET /api/player` | | `{ player: Player \| null }` | Private. Never creates a player |
| `GET /api/player/export` | | `PlayerExport` as a download | Private |
| `DELETE /api/player` | `{ "confirm": true }` | 204 | Deletes every row about the player at once and clears the cookie |
| `POST /api/player/key` | | `{ "key": "six words" }` | Shown once. Replaces any earlier key |
| `POST /api/player/link` | `{ "key": "six words" }` | `LinkResponse` | 100 wrong keys an hour per network, then 429; right keys are not counted. Creates nothing on failure (404) |
| `GET /api/passport` | `?stamps=<cursor>` | `PassportResponse` | Private |
| `PATCH /api/passport/stickers/:id` | `{ "x": 0.4, "y": 0.5 }` | 204 | Clamped to `STICKER_BOUNDS`. The client waits for the drag to end |
| `POST /api/passport/import` | `PassportImport` | `PassportResponse` | Creates the player if needed. Safe to repeat |
| `POST /api/passport/collectibles` | `{ "id": "madison" }` | `{ sticker: PassportSticker }` | Known collectibles only |

```ts
interface PassportResponse {
  player: Player;
  stickers: PassportSticker[];
  /** Newest first, 60 at a time. */
  stamps: Stamp[];
  stampCount: number;
  nextStamps: string | null;
}

/** What an old browser passport may bring with it. Images and place names are ignored and looked up by ID. */
interface PassportImport {
  version: 1;
  stickers: { id: string; x: number; y: number; tilt: number }[];
}

interface LinkResponse {
  player: Player;
  /** What this device added to the passport it joined. */
  added: { stickers: number; stamps: number };
}

interface PlayerExport {
  exportedAt: Timestamp;
  player: Player;
  stickers: PassportSticker[];
  stamps: Stamp[];
}
```

**Merging, when a device joins an existing passport.** The passport that owns the key wins. Stickers and stamps are combined: the earliest date is kept and visits are added. The other passport is deleted, and its key stops working. A merge happens once and can't be undone, so the client says so first.

**Nothing about a player is public.** No route returns one player's data to another.

**Reserved, not built:** `POST /api/player/email` and `GET /api/player/email/confirm`, in case email sign-in is chosen.

## 6. Routes: admin

`Authorization: Bearer <ADMIN_TOKEN>`, compared in constant time, 10 tries an hour per network. Never linked from the app. Owner: sticker, except where noted.

| Route | What it does |
|---|---|
| `GET /api/admin/daily?day=` | Preview a pick: place, coordinates, antipode, hints, art, and why it was chosen. Defaults to tomorrow |
| `POST /api/admin/daily/skip` `{ day, reason }` | Drop a pick and choose another. Refused once the day has begun, unless `force` is true |
| `GET /api/admin/reports` | `{ reports, takenDownByOneReport: { today, limit } }`: the 100 cards reported last, and how many cards a single `unkind` report has taken down today (AI) |
| `POST /api/admin/cards/:id` `{ action }` | `rewrite`, `restore` or `retire` (AI) |
| `POST /api/admin/cards` `{ action: 'restore', cardIds }` | Puts up to 100 cards back in one call and clears their reports. Answers `{ restored, skipped }`; a card without a text is skipped (AI) |
| `POST /api/admin/places/:id` `{ action, photo? }` | `hide-text`, `show-text`, `ban-photo`, `allow-photo` or `look`. Hides a place's encyclopedia text, or bans the photo it shows now, until it is undone: fetching the place again brings nothing back. A hidden text is not given to the card writer either, and a banned photo is banned for every place. `allow-photo` lifts one ban (`photo` is its Commons page) or all of them. Answers `{ placeId, name, textHidden, summary, photo, bannedPhotos }`. **Browsers keep `/api/place` for a day**, so somebody who has just been there may see the old page until then. Cards already written from the text stay: use the card actions for those (data) |
| `GET /api/admin/health` | Database, job, Wikimedia, model and spending status, and `warnings`: no sticker today, or fewer than 3 of the coming days ready (platform) |

### `GET /api/health`

*Public, 10 seconds.* Owner: platform. For the uptime check, so it must be cheap and must not call the model.

```ts
interface HealthResponse {
  ok: boolean;
  version: string;
}
```

200 when the database answers and today's sticker is live, 503 otherwise.

## 7. Configuration

TypeScript files in `config/`, so they can be commented and type-checked. A change is a normal PR.

```ts
export const sticker = {
  /** A dig that surfaces within this distance finds the sticker. */
  radiusKm: 250,
  /** The dig can be skipped, so this only stops instant scripts. */
  minDigMs: 1000,
  /** How far ahead picks are kept ready. */
  reserveDays: 7,

  noRepeatDays: 90,
  /** No two stickers in the same UN subregion within this many days. */
  regionGapDays: 7,
  /** Share of days that are ocean stickers, found by swimming ashore. */
  oceanShare: 0.12,
  /** Relative chance of each continent, before quality is considered. */
  continentWeights: { AF: 1, AN: 0.1, AS: 1.2, EU: 0.9, NA: 1, OC: 0.8, SA: 1 },
  /** 0 to 100, from article length, sections, photo and languages. */
  minQuality: 60,
  /** Never pick these. For places in crisis, or where a treasure hunt would be in poor taste. */
  excludeCountries: [] as string[],
  excludePlaces: [] as string[],
} as const;

export const ai = {
  /** Hard stop, in US dollars per UTC day. */
  dailyCapUsd: 1,
  /** Cards are written ahead of a click only while spending is below this share of the cap. */
  aheadShare: 0.5,
  /** Changing this rewrites cards as they are next asked for. */
  cardPromptVersion: 1,
  hintPromptVersion: 1,
  modelTimeoutMs: 20_000,
} as const;

export const limits = {
  digsPer10Min: 30,
  digsPerDay: 300,
  newCardsPerHour: 30,
  newCardsPerHourPerNetwork: 300,
  /** Generous, because a whole school can share one address. */
  newPlayersPerDayPerNetwork: 1000,
  wikimediaPerMinute: 120,
} as const;
```

## 8. Database

Two D1 databases. Migrations live in `migrations/content/` and `migrations/game/`, numbered, and only ever add. Removing or renaming a column takes two releases (see [MIGRATION.md](MIGRATION.md)). Times are Unix milliseconds; days are `YYYY-MM-DD` text.

### `content`: about the world, can be rebuilt

```sql
CREATE TABLE gazetteer (
  cell INTEGER NOT NULL,          -- quarter-degree grid square
  id INTEGER NOT NULL,            -- GeoNames id
  name TEXT NOT NULL,
  lat REAL NOT NULL,
  lon REAL NOT NULL,
  code TEXT NOT NULL,
  cc TEXT NOT NULL,
  admin1 TEXT NOT NULL,
  population INTEGER NOT NULL,
  tz TEXT NOT NULL,
  PRIMARY KEY (cell, id)
) WITHOUT ROWID;

CREATE TABLE places (
  place_id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  region TEXT NOT NULL DEFAULT '',
  country TEXT NOT NULL DEFAULT '',
  cc TEXT NOT NULL DEFAULT '',
  is_ocean INTEGER NOT NULL,
  lat REAL NOT NULL,
  lon REAL NOT NULL,
  tz TEXT NOT NULL,
  wikidata TEXT,
  details TEXT,                   -- JSON: summary, facts, photo; NULL until fetched
  fetched_at INTEGER
) WITHOUT ROWID;

CREATE TABLE sources (
  source_id INTEGER PRIMARY KEY,
  place_id TEXT NOT NULL,
  topic TEXT NOT NULL,            -- a Topic, or 'overview'
  site TEXT NOT NULL,
  lang TEXT NOT NULL,
  title TEXT NOT NULL,
  url TEXT NOT NULL,
  revision INTEGER,
  body TEXT NOT NULL,             -- at most 24 KB
  fetched_at INTEGER NOT NULL,
  UNIQUE (place_id, topic, url)
);

CREATE TABLE cards (
  card_id TEXT PRIMARY KEY,       -- hash of place, path, language and prompt version
  place_id TEXT NOT NULL,
  path TEXT NOT NULL,             -- normalized topic path
  depth INTEGER NOT NULL,
  lang TEXT NOT NULL,
  prompt_version INTEGER NOT NULL,
  model TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('writing', 'live', 'rejected', 'retired')),
  lease_until INTEGER,            -- while 'writing': when another request may take over
  body TEXT,                      -- the WrittenCard as JSON
  created_at INTEGER NOT NULL
) WITHOUT ROWID;
CREATE INDEX cards_by_place ON cards (place_id, lang, depth, status);

CREATE TABLE ai_spend (
  day TEXT PRIMARY KEY,
  reserved_microusd INTEGER NOT NULL DEFAULT 0,
  spent_microusd INTEGER NOT NULL DEFAULT 0
) WITHOUT ROWID;

CREATE TABLE candidates (
  place_id TEXT PRIMARY KEY,
  continent TEXT NOT NULL,
  subregion TEXT NOT NULL,
  is_ocean INTEGER NOT NULL,
  quality INTEGER NOT NULL,
  photo_key TEXT NOT NULL,        -- copy in R2, so the day never depends on Commons
  photo_credit TEXT NOT NULL,
  photo_page_url TEXT NOT NULL,
  checked_at INTEGER NOT NULL
) WITHOUT ROWID;
```

### `game`: about players, precious

```sql
CREATE TABLE players (
  player_id INTEGER PRIMARY KEY,
  created_day TEXT NOT NULL,
  seen_day TEXT NOT NULL,
  digs INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX players_by_seen ON players (seen_day);

CREATE TABLE devices (
  token_hash BLOB PRIMARY KEY,
  player_id INTEGER NOT NULL REFERENCES players ON DELETE CASCADE,
  created_day TEXT NOT NULL
) WITHOUT ROWID;
CREATE INDEX devices_by_player ON devices (player_id);

CREATE TABLE passport_keys (
  player_id INTEGER PRIMARY KEY REFERENCES players ON DELETE CASCADE,
  key_hash BLOB NOT NULL UNIQUE,
  created_day TEXT NOT NULL
);

CREATE TABLE digs (
  dig_id TEXT PRIMARY KEY,
  player_id INTEGER NOT NULL REFERENCES players ON DELETE CASCADE,
  day TEXT NOT NULL,
  started_at INTEGER NOT NULL,
  surfaced_at INTEGER,
  lat REAL NOT NULL,              -- where it surfaces
  lon REAL NOT NULL,
  place_id TEXT,
  distance_km REAL,               -- exact, never sent to a browser
  result TEXT                     -- the DailyResult as JSON, so repeats match
) WITHOUT ROWID;
CREATE INDEX digs_by_player ON digs (player_id, day);
CREATE INDEX digs_by_day ON digs (day);

CREATE TABLE stamps (
  player_id INTEGER NOT NULL REFERENCES players ON DELETE CASCADE,
  stamp_id TEXT NOT NULL,         -- 'country:Japan', or the place id of a sea or of land no single country holds
  name TEXT NOT NULL,             -- copied here, so a passport reads the same after `content` is rebuilt
  is_ocean INTEGER NOT NULL,
  first_day TEXT NOT NULL,
  visits INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (player_id, stamp_id)
) WITHOUT ROWID;

CREATE TABLE stickers (
  player_id INTEGER NOT NULL REFERENCES players ON DELETE CASCADE,
  sticker_id TEXT NOT NULL,       -- 'madison', or 'daily:2026-12-24'
  place TEXT NOT NULL,            -- copied here, so nothing but server/daily.ts reads the daily table
  image TEXT NOT NULL,
  found_at INTEGER NOT NULL,
  x REAL NOT NULL,
  y REAL NOT NULL,
  tilt REAL NOT NULL,
  PRIMARY KEY (player_id, sticker_id)
) WITHOUT ROWID;

-- SECRET until the day is over. Read only by server/daily.ts.
CREATE TABLE daily (
  day TEXT PRIMARY KEY,
  status TEXT NOT NULL CHECK (status IN ('draft', 'ready', 'skipped')),
  place_id TEXT NOT NULL,
  place_name TEXT NOT NULL,
  country TEXT NOT NULL,
  subregion TEXT NOT NULL,
  is_ocean INTEGER NOT NULL,
  lat REAL NOT NULL,
  lon REAL NOT NULL,
  radius_km REAL NOT NULL,
  art_id TEXT NOT NULL UNIQUE,
  hints TEXT NOT NULL,            -- JSON: Hint[]
  created_at INTEGER NOT NULL
) WITHOUT ROWID;

CREATE TABLE daily_players (
  day TEXT NOT NULL,
  player_id INTEGER NOT NULL REFERENCES players ON DELETE CASCADE,
  hints INTEGER NOT NULL DEFAULT 0, -- bit mask of the levels opened
  last_distance_km REAL,
  found_dig TEXT,
  found_at INTEGER,
  claimed_at INTEGER,
  PRIMARY KEY (day, player_id)
) WITHOUT ROWID;
CREATE INDEX daily_players_by_player ON daily_players (player_id);

CREATE TABLE card_reports (
  card_id TEXT NOT NULL,
  player_id INTEGER NOT NULL REFERENCES players ON DELETE CASCADE,
  reason TEXT NOT NULL,
  day TEXT NOT NULL,
  PRIMARY KEY (card_id, player_id)
) WITHOUT ROWID;
CREATE INDEX card_reports_by_player ON card_reports (player_id);

-- Every table with a player_id needs an index that starts with it, for joining and deleting. join.test.ts checks.

CREATE TABLE counters (
  key TEXT PRIMARY KEY,           -- limit name plus player or salted network hash
  count INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
) WITHOUT ROWID;
CREATE INDEX counters_by_expiry ON counters (expires_at);
```

**Spending is reserved before the model is called.** If this updates no row, the cap is reached and the model isn't called:

```sql
UPDATE ai_spend
   SET reserved_microusd = reserved_microusd + ?1
 WHERE day = ?2 AND reserved_microusd + spent_microusd + ?1 <= ?3
RETURNING day;
```

**A claim is one statement**, so two tabs can't both win:

```sql
UPDATE daily_players
   SET claimed_at = ?1
 WHERE day = ?2 AND player_id = ?3 AND found_dig = ?4 AND claimed_at IS NULL
RETURNING claimed_at;
```

**Kept for how long:** digs for 30 days, counters until they expire, everything else until the player deletes it. Players with no sticker and no key, unseen for 13 months, are deleted.

## 9. Contracts between modules

Agents call each other only through these. Until the real module is merged, the lead's stub returns fixed data.

```ts
/** Passed to every handler. */
interface Ctx {
  env: Env;
  /** From the path, for example digId. */
  params: Record<string, string>;
  /** Finish work after the response is sent. */
  waitUntil(work: Promise<unknown>): void;
  now(): Date;
}
type Handler = (request: Request, ctx: Ctx) => Promise<Response>;
interface Route {
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  /** For example "/api/digs/:digId/surface". */
  path: string;
  handler: Handler;
}

/** Bindings and secrets. Generated by `wrangler types`; sketched here. */
interface Env {
  [name: string]: unknown;
}

/** server/players.ts, owner: passport */
interface PlayerModule {
  /** The player for this request, or null. */
  current(request: Request, ctx: Ctx): Promise<{ playerId: number } | null>;
  /** The same, creating one if needed. Put setCookie on the response when it is set. */
  ensure(request: Request, ctx: Ctx): Promise<{ playerId: number; setCookie?: string }>;
  /** Stamps the visa of the country or sea. `at` is where the dig came up, which can lie in a disputed area although the nearest town does not. */
  addStamp(playerId: number, place: Place, day: Day, ctx: Ctx, at?: LatLon): Promise<{ stamp: Stamp; isNew: boolean }>;
  addDailySticker(playerId: number, found: { day: Day; place: string; image: string; foundAt: Date }, ctx: Ctx): Promise<PassportSticker>;
}

/** server/places.ts, owner: data */
interface PlaceModule {
  at(point: LatLon, ctx: Ctx): Promise<{ place: Place; facts: string[]; thin: boolean }>;
  byId(placeId: PlaceId, ctx: Ctx): Promise<Place | null>;
  /** Up to 100 at once. Unknown ids are left out. */
  many(placeIds: PlaceId[], ctx: Ctx): Promise<Map<PlaceId, Place>>;
  nearestCoast(point: LatLon, ctx: Ctx, options?: { wait?: boolean }): Promise<{ place: Place; facts: string[]; thin: boolean; distanceKm: number } | null>;
  /** Text to write from, best first, at most about 3,500 tokens. Fetched once, then stored. */
  sources(placeId: PlaceId, topicPath: string[], ctx: Ctx): Promise<SourceText[]>;
}
interface SourceText extends CardSource {
  body: string;
}

/** server/candidates.ts, owner: data. Reads only our own database. */
interface CandidateModule {
  list(ctx: Ctx): Promise<Candidate[]>;
}
interface Candidate extends LatLon {
  placeId: PlaceId;
  name: string;
  country: string;
  continent: 'AF' | 'AN' | 'AS' | 'EU' | 'NA' | 'OC' | 'SA';
  subregion: string;
  isOcean: boolean;
  quality: number;
}

/** ai/hints.ts, owner: AI. Throws if no safe set could be written; the job then picks another place. */
interface HintModule {
  write(place: Place, sources: SourceText[], ctx: Ctx): Promise<[Hint, Hint, Hint, Hint]>;
}

/** server/limits.ts, owner: platform */
interface LimitModule {
  /** Counts one use. False means over the limit. */
  take(name: string, who: string, max: number, windowSeconds: number, ctx: Ctx): Promise<boolean>;
  /** A daily-salted hash of the caller's network. The raw address is never stored. */
  network(request: Request, ctx: Ctx): Promise<string>;
}

/** server/upstream.ts, owner: platform. The only way to call Wikimedia from the server. */
interface UpstreamModule {
  /** Paced, identified, retried after Retry-After, timed out. Null when over budget or failed. */
  fetchJson(url: string, timeoutMs: number, ctx: Ctx): Promise<unknown | null>;
}
```

`ai/provider.ts` keeps `getProvider()` and `complete()`. The AI agent may add an optional JSON schema and token usage to it, as long as the interface stays small enough to add another backend.

**Rules for hints.** A hint fails if it contains the place's name, any alternate name the gazetteer has for it, its region, its country, that country's adjective or capital, or any coordinate. This is checked by code against the gazetteer, not left to the model.

## 10. Scheduled jobs

All times UTC. Every job can be run twice without harm.

| When | Job | Owner |
|---|---|---|
| 12:00 daily | Fill the reserve: pick, write hints and draw art for any of the next 7 days without a ready sticker | Sticker |
| 23:00 daily | Check that tomorrow is ready. If not, retry and raise an alert | Sticker |
| 00:05 daily | Fill today if it is still empty. Otherwise nothing | Sticker |
| 00:20 daily | Delete digs older than 30 days, expired counters and abandoned players, in small batches | Passport |
| Sunday 03:00 | Refresh some candidates: article, photo, licence | Data |

When hints fail because of the place (a `HintError`, or the model declining), another place is tried. Any other failure is about the service: that day gets plain hints made in code, and the run stops.

If a day has no ready sticker, `GET /api/daily` says `live: false` and the game goes on without one.

## 11. Environment variables

Each new one goes into `.env.example` with a comment, in the PR that adds it. None has a `VITE_` prefix.

| Name | Secret | For |
|---|---|---|
| `ENVIRONMENT` | | `development`, `staging` or `production`. Set in `wrangler.jsonc`. Outside development a missing secret is an error |
| `AI_PROVIDER` | | `anthropic`, the only one and the default |
| `ANTHROPIC_API_KEY` | yes | Card and hint writing |
| `ANTHROPIC_MODEL`, `ANTHROPIC_CHECK_MODEL`, `ANTHROPIC_HINT_MODEL` | | One per job |
| `AI_DAILY_CAP_USD` | | Overrides `config/ai.ts`, so staging can be lower |
| `COOKIE_SECRET` | yes | Hashing player tokens and passport keys |
| `NETWORK_SALT` | yes | Hashing network addresses for rate limits |
| `ADMIN_TOKEN` | yes | Admin routes |
| `CONTACT` | | Address sent in our User-Agent and shown on the privacy page. Replaces `NOMINATIM_CONTACT` |
| `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` | first one | GitHub Actions only |


## 12. Who owns what

An agent edits only its own files. If it needs a change elsewhere, it says so in its PR.

| Agent | Owns |
|---|---|
| Lead | `shared/`, `config/`, `migrations/*/0001_*`, `server/modules.ts`, `server/http.ts`, `docs/`, `CLAUDE.md`, `test/` helpers |
| Platform | `worker/index.ts`, `worker/router.ts`, `worker/env.ts`, `worker/jobs.ts`, `worker/routes/platform.ts`, `worker/routes/platform/`, `server/limits.ts`, `server/upstream.ts`, `wrangler.jsonc`, `vite.config.ts`, `.github/`, `index.html`, `src/main.tsx`, `src/components/ErrorBoundary.tsx`, `src/components/GlobeView.tsx`, `src/styles/platform.css` |
| Passport | `worker/routes/passport.ts`, `worker/routes/passport/`, `server/players.ts`, `src/lib/passport.ts`, `src/components/Passport*.tsx`, `src/styles/passport.css` |
| Sticker | `worker/routes/sticker.ts`, `worker/routes/sticker/`, `server/daily/`, `src/App.tsx`, `src/components/SurfaceView.tsx`, `src/components/StickerFind.tsx`, `src/components/Daily*.tsx`, `src/components/DigPanel.tsx`, `src/data/dailyDigs.ts`, `src/lib/daily.ts`, `src/styles/daily.css` |
| AI | `worker/routes/ai.ts`, `worker/routes/ai/`, `ai/`, `eval/`, `src/lib/ai.ts`, `src/lib/cards.ts`, `src/components/TopicCards.tsx`, `src/styles/cards.css` |
| Data | `worker/routes/data.ts`, `worker/routes/data/`, `server/places.ts`, `server/places/`, `server/candidates.ts`, `data/`, `src/lib/` (place, destination, geocode, wiki, photos, grounding, ocean, coast, time, fieldNotes), `src/i18n/`, `src/components/` (FieldNotes, PlaceCard, TopicObject, Credits), `src/components/dig/`, `src/styles/data.css` |
| Review | Comments only, plus `e2e/` |

Rules that prevent clashes:

- Each agent registers its routes in its own `worker/routes/<name>.ts`, which already exists.
- `api/` is what is left of the hackathon server: `api/geocode.ts` goes with the data work and `api/card.ts` with the AI work. New handlers never go in `api/`.
- `src/styles/app.css` and `tokens.css` are shared. Add new rules to your own stylesheet and change an old rule only when you must.
- Migration numbers: passport 0100 to 0199, sticker 0200 to 0299, AI 0300 to 0399, data 0400 to 0499.
- New text on screen goes through `t('key')`, in the message file named after your area in `src/i18n/en/`. The data agent moves the older strings over.
- Dependencies are added only from the approved list.

## 13. Done means

Every PR has: a clean `npm run typecheck`, passing `npm test`, tests for its own routes including the error cases, screenshots for anything visible, `.env.example` updated, and a list of what couldn't be verified.

| Command | What it checks | In CI |
|---|---|---|
| `npm run typecheck` | Client and server types | Every PR |
| `npm test` | Unit and route tests in the Workers runtime, no network | Every PR |
| `npm run test:e2e` | Globe, dig, surface, card, claim, passport | Every PR, against its preview |
| `npm run eval` | About 30 places against saved model answers | Every PR |
| `npm run eval -- --live` | The same places against the real model, with its own spending limit | Only when `ai/` changes, and never on PRs from forks |

A test must fail if the daily place's name, ID or coordinates appear in any response, header or built file before the sticker is found.
