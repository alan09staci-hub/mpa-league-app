-- Migration 019: mark auto-filled game days (2026-11-28).
--
-- When a league is created in "Pick each day" mode with fewer than 8
-- nights, the picked days are padded to a full 8-date season, weekly from
-- the last pick. The padded weeks are never played — Alan's rule is that
-- if he picks N nights, only N show — but nothing recorded which sessions
-- were padded, so the league page listed all 8. The auto_filled flag
-- records it from now on; player-facing lists hide flagged sessions
-- (Admin game-day tools still show them, marked).
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS auto_filled BOOLEAN NOT NULL DEFAULT FALSE;

-- Backfill: league 5 ("Test League Night's") was created with 5 picked
-- nights (Dec 3, 4, 7, 10, 11, 2026) and 3 auto-filled weeks (Dec 18,
-- Dec 25, Jan 1) padded to a full season. The picked count was never
-- recorded, so the fillers are the sessions after the last picked night
-- (Dec 11). No other league exists to backfill — the only prior league
-- was deleted in the 2026-11-15 wipe.
UPDATE sessions SET auto_filled = TRUE
 WHERE league_id = 5 AND date > '2026-12-11';
