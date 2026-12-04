-- Migration 025: freeze the seed baseline for a completed night (2026-12-03).
--
-- Night 1's "Previous" rank is the seed order (DUPR desc, name asc), and
-- it was recomputed live from the current roster/ratings on every read.
-- After Night 1, Angela Kiminas's DUPR changed 2.8 -> 3.0 (seed 39 -> 33)
-- and Jeff Dowell joined the roster (44 -> 45 players), so the finished
-- table moved under itself: JJ Collins dropped 24th -> 33rd, flag counts
-- 25 '*' / 14 N / 5 Y -> 24 / 13 / 8 — for winning 60 points. A finished
-- night's table must not move.
--
-- seed_snapshots stores the seed order captured at finish time (see the
-- finish endpoint in server/routes/api.js); loadStandingsData reads it
-- back instead of recomputing. First finish wins — a later reopen +
-- re-finish never overwrites it (ON CONFLICT DO NOTHING).
--
-- Backfill: Night 1 (league 5, Session 9, Thu Dec 3) finished before
-- this table existed. Its seed below is the order as of that night —
-- Angela Kiminas at DUPR 2.8 (seed 39), 44 roster players, Jeff Dowell
-- not yet rostered — which reproduces the table Alan verified live
-- 2026-12-03 ~22:07 (JJ Collins 24th, flag counts 25 '*' / 14 N / 5 Y;
-- proven locally in scripts/test-standings.js section (h)). Guarded so
-- it only lands on the completed Night 1 session and never duplicates.
CREATE TABLE IF NOT EXISTS seed_snapshots (
  id SERIAL PRIMARY KEY,
  league_id INTEGER NOT NULL REFERENCES leagues(id) ON DELETE CASCADE,
  session_id INTEGER NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  person_id INTEGER NOT NULL REFERENCES people(id),
  seed_rank INTEGER NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (league_id, session_id, person_id)
);
CREATE INDEX IF NOT EXISTS seed_snapshots_league_idx ON seed_snapshots (league_id, session_id);
INSERT INTO seed_snapshots (league_id, session_id, person_id, seed_rank)
SELECT 5, 9, v.person_id, v.seed_rank
FROM (VALUES
  (10, 1),
  (54, 2),
  (8, 3),
  (9, 4),
  (7, 5),
  (40, 6),
  (31, 7),
  (42, 8),
  (2, 9),
  (41, 10),
  (14, 11),
  (24, 12),
  (21, 13),
  (32, 14),
  (3, 15),
  (47, 16),
  (1, 17),
  (25, 18),
  (34, 19),
  (55, 20),
  (33, 21),
  (35, 22),
  (45, 23),
  (50, 24),
  (29, 25),
  (38, 26),
  (56, 27),
  (28, 28),
  (39, 29),
  (37, 30),
  (30, 31),
  (51, 32),
  (52, 33),
  (43, 34),
  (46, 35),
  (17, 36),
  (19, 37),
  (15, 38),
  (20, 39),
  (18, 40),
  (36, 41),
  (44, 42),
  (22, 43),
  (23, 44)
) AS v(person_id, seed_rank)
WHERE EXISTS (SELECT 1 FROM sessions WHERE id = 9 AND league_id = 5 AND status = 'completed')
ON CONFLICT (league_id, session_id, person_id) DO NOTHING;
