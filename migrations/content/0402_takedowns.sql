-- What an admin has taken off the pages. Kept apart from the texts and photos
-- themselves, so that fetching those again does not bring anything back.
CREATE TABLE hidden_texts (
  place_id TEXT PRIMARY KEY,
  hidden_at INTEGER NOT NULL
) WITHOUT ROWID;

-- A banned photo is banned everywhere: a region's photo also stands in for its villages.
CREATE TABLE banned_photos (
  page_url TEXT PRIMARY KEY,      -- the photo's file page on Commons
  place_id TEXT NOT NULL,         -- where it was seen, to undo the ban from there
  banned_at INTEGER NOT NULL
) WITHOUT ROWID;
CREATE INDEX banned_photos_by_place ON banned_photos (place_id);
