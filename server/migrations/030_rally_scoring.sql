-- 030_rally_scoring.sql — rally scoring option for round robin nights.
-- scoring: 'sideout' (traditional — only the serving side scores, games
-- to 11, win by 1) or 'rally' (a point on every rally, games to 15 or 21,
-- win by 2; the receiving team can score the game-winning point — no
-- freeze rule). game_target is the target the night plays to: 11 for
-- side-out, 15 or 21 for rally. Existing nights get side-out to 11.
ALTER TABLE rr_events ADD COLUMN IF NOT EXISTS scoring TEXT NOT NULL DEFAULT 'sideout' CHECK (scoring IN ('sideout', 'rally'));
ALTER TABLE rr_events ADD COLUMN IF NOT EXISTS game_target INTEGER NOT NULL DEFAULT 11 CHECK (game_target IN (11, 15, 21));
ALTER TABLE rr_events ADD CONSTRAINT rr_events_rally_target_ck CHECK ((scoring = 'sideout' AND game_target = 11) OR (scoring = 'rally' AND game_target IN (15, 21)));
