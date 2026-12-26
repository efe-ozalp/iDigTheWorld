-- Owner: sticker. Additions for digs and the daily pick.

-- What each step of a dig answered, as JSON, so that asking again gives the
-- same answer. digs.result holds the latest DailyResult: "ashore" becomes
-- "found" there once the explorer has swum.
ALTER TABLE digs ADD COLUMN surface_answer TEXT;
ALTER TABLE digs ADD COLUMN swam_at INTEGER;
ALTER TABLE digs ADD COLUMN swim_answer TEXT;

-- SECRET, like the rest of the row. Why this place was chosen, as JSON, for the admin preview.
ALTER TABLE daily ADD COLUMN why TEXT;

-- SECRET. Picks an admin turned down. The place is not offered again for as long as a used one.
CREATE TABLE daily_skips (
  day TEXT NOT NULL,
  place_id TEXT NOT NULL,
  reason TEXT NOT NULL,
  skipped_at INTEGER NOT NULL,
  PRIMARY KEY (day, place_id)
) WITHOUT ROWID;
