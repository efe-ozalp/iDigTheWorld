-- Set when nothing could be found out about a place because Wikimedia did not answer.
-- Until then nobody asks again, and nobody waits for an answer that is not coming.
ALTER TABLE places ADD COLUMN rest_until INTEGER;
