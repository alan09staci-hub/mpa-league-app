-- Migration 026: starting rank for manually placed newcomers (2026-12-04).
--
-- Alan places each newcomer by hand so a strong new player does not start
-- at the bottom and play their first night with beginners. start_rank is
-- the Previous rank a newcomer starts from (see previousOf in
-- server/lib/standings.js): their cap window anchors there and court
-- assignment puts them with peers on night one. Once they play a night,
-- their rank snapshot takes over and start_rank is ignored; a start_rank
-- on a player who already has a snapshot or seed rank is ignored by
-- previousOf. The CHECK keeps it a real rank (1 or more); the endpoints
-- also cap it at the roster size, because a rank past the end of the
-- table would leave the player with no rank inside their cap window.
ALTER TABLE player_leagues ADD COLUMN IF NOT EXISTS start_rank INTEGER;
ALTER TABLE player_leagues ADD CONSTRAINT player_leagues_start_rank_positive
  CHECK (start_rank IS NULL OR start_rank >= 1);
