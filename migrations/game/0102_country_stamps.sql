-- Owner: passport. A visa is for a country, not for a town: one stamp for each
-- country, and one for each sea. Stamps made before this are put together, with
-- the earliest date and all the visits.
CREATE TABLE country_stamps (
  player_id INTEGER NOT NULL REFERENCES players ON DELETE CASCADE,
  stamp_id TEXT NOT NULL,         -- 'country:Japan', or the place id of a sea or of land no single country holds
  name TEXT NOT NULL,             -- copied here, so a passport reads the same after `content` is rebuilt
  is_ocean INTEGER NOT NULL,
  first_day TEXT NOT NULL,
  visits INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (player_id, stamp_id)
) WITHOUT ROWID;

INSERT INTO country_stamps (player_id, stamp_id, name, is_ocean, first_day, visits)
SELECT player_id,
       CASE WHEN is_ocean = 0 AND country <> '' THEN 'country:' || country ELSE place_id END AS id,
       MAX(CASE WHEN is_ocean = 0 AND country <> '' THEN country WHEN name <> '' THEN name ELSE 'Somewhere on Earth' END),
       MAX(is_ocean),
       MIN(first_day),
       SUM(visits)
  FROM stamps
 GROUP BY player_id, id;

DROP TABLE stamps;
ALTER TABLE country_stamps RENAME TO stamps;
