-- A stamp keeps its own copy of the place's name, as a sticker does, so that a
-- passport still reads the same after the content database has been rebuilt.
ALTER TABLE stamps ADD COLUMN name TEXT NOT NULL DEFAULT '';
ALTER TABLE stamps ADD COLUMN country TEXT NOT NULL DEFAULT '';
ALTER TABLE stamps ADD COLUMN is_ocean INTEGER NOT NULL DEFAULT 0;
