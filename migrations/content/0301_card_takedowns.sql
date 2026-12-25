-- The day a single report took a card out of service. Only so many cards may
-- go that way in one day. See worker/routes/ai/report.ts.
ALTER TABLE cards ADD COLUMN taken_down_on TEXT;
CREATE INDEX cards_by_takedown ON cards (taken_down_on) WHERE taken_down_on IS NOT NULL;
