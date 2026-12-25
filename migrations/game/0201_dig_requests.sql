-- Owner: sticker. Lets the browser ask for a dig again when an answer went missing.

-- An id the browser made for the dig. Unique for one player only: two players
-- may send the same one and get a dig each, so knowing somebody's id is no use.
ALTER TABLE digs ADD COLUMN request_id TEXT;
CREATE UNIQUE INDEX digs_by_request ON digs (player_id, request_id) WHERE request_id IS NOT NULL;
