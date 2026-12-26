-- What the gazetteer needs beside itself. Owner: data. Filled by data/load.mjs.

-- The world's seas, large lakes, regions and countries, cut into square tiles of
-- 45 degrees down to a third of one. The body is JSON: [[place id, ring, ...], ...],
-- most local first; an entry with no ring covers the whole tile. See data/outlines.py.
CREATE TABLE outlines (
  tile INTEGER PRIMARY KEY,
  body TEXT NOT NULL
);

-- GeoNames' states and provinces, and which outline each one is.
CREATE TABLE regions (
  code TEXT PRIMARY KEY,          -- for example 'US.WI'
  name TEXT NOT NULL,
  area TEXT NOT NULL DEFAULT ''   -- a place id such as 'land:US-WI', or ''
) WITHOUT ROWID;

-- Which Wikidata item a GeoNames place is, and the articles about it.
CREATE TABLE articles (
  id INTEGER PRIMARY KEY,         -- GeoNames id
  page INTEGER,                   -- page id on the English Wikipedia
  guide INTEGER,                  -- page id on the English Wikivoyage
  wikidata TEXT NOT NULL
);

-- Every other name a place goes by, for the check that a hint gives nothing away.
CREATE TABLE aliases (
  place_id TEXT PRIMARY KEY,
  names TEXT NOT NULL             -- JSON list
) WITHOUT ROWID;

-- Which reference texts have been looked for, so that "there is none" is remembered too.
CREATE TABLE source_checks (
  place_id TEXT NOT NULL,
  topic TEXT NOT NULL,
  checked_at INTEGER NOT NULL,
  PRIMARY KEY (place_id, topic)
) WITHOUT ROWID;

ALTER TABLE places ADD COLUMN page INTEGER;
ALTER TABLE places ADD COLUMN guide INTEGER;
-- The wider place whose words and picture stand in when nothing is written about this one.
ALTER TABLE places ADD COLUMN area TEXT NOT NULL DEFAULT '';
-- How a point in an area finds its time zone: 'own' is tz, 'map' looks the point
-- up, 'ship' is nautical time. A town always has its own.
ALTER TABLE places ADD COLUMN clock TEXT NOT NULL DEFAULT 'own';
-- While somebody is fetching the details: when another request may take over.
ALTER TABLE places ADD COLUMN trying_until INTEGER;

-- Where a candidate's photo comes from. photo_key names our own copy, once one is made.
ALTER TABLE candidates ADD COLUMN photo_url TEXT NOT NULL DEFAULT '';
