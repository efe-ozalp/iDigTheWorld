-- One row per model call that is under way, so that money reserved by a request
-- that died can be found again. See ai/spend.ts.
CREATE TABLE ai_reservations (
  reservation_id TEXT PRIMARY KEY,
  day TEXT NOT NULL,
  microusd INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
) WITHOUT ROWID;
CREATE INDEX ai_reservations_by_expiry ON ai_reservations (expires_at);

-- The quotes a card rests on, as JSON. For the admin looking into a report, never sent to a player.
ALTER TABLE cards ADD COLUMN evidence TEXT;
