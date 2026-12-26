-- Owner: passport. Deleting or joining a player looks through these two tables
-- for that player's rows. Without an index each of them is read from end to end.
CREATE INDEX daily_players_by_player ON daily_players (player_id);
CREATE INDEX card_reports_by_player ON card_reports (player_id);
