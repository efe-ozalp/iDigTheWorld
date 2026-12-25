-- About players. Precious: only ever add to this schema. See docs/CONTRACTS.md.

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
  place_id TEXT NOT NULL,
  first_day TEXT NOT NULL,
  visits INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (player_id, place_id)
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

CREATE TABLE card_reports (
  card_id TEXT NOT NULL,
  player_id INTEGER NOT NULL REFERENCES players ON DELETE CASCADE,
  reason TEXT NOT NULL,
  day TEXT NOT NULL,
  PRIMARY KEY (card_id, player_id)
) WITHOUT ROWID;

CREATE TABLE counters (
  key TEXT PRIMARY KEY,           -- limit name plus player or salted network hash
  count INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
) WITHOUT ROWID;
CREATE INDEX counters_by_expiry ON counters (expires_at);
