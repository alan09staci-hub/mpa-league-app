-- Migration 032: display-only Previous rank (Alan, 2026-12-11).
--
-- Jezer Reyes played his first night with no starting rank and no
-- previous snapshot, so his Previous column showed a dash — Alan
-- asked to "get that slash out of his name" without moving him:
-- every starting-rank value that filled the dash also moved Jezer
-- (44 put him 30th, ahead of Tom Mothershed, who had the better
-- night). previous_rank_display is the number Alan types in
-- Admin → Players → Previous rank to fill that column. It is
-- display only: computeStandings applies it after ranks are
-- assigned, only when the player has no start_rank, snapshot, or
-- seed previous, and measures Max Mvmt from it. It never enters cap
-- windows, enforced drops, bottom-block order, or assignment cost,
-- so entering it cannot move anyone. The finish endpoint clears it
-- once the player has a snapshot in the finished session, so the
-- real snapshot Previous takes over. The CHECK keeps it a real rank
-- (1 or more); the endpoint also caps it at the roster size.
ALTER TABLE player_leagues ADD COLUMN IF NOT EXISTS previous_rank_display INTEGER;
ALTER TABLE player_leagues ADD CONSTRAINT player_leagues_previous_rank_display_positive
  CHECK (previous_rank_display IS NULL OR previous_rank_display >= 1);
