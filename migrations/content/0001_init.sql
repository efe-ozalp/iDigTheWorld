-- About the world. Everything here can be rebuilt from public sources. See docs/CONTRACTS.md.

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
