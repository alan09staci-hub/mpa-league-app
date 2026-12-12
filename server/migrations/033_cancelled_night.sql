-- Migration 033: Cancel this night (Alan, 2026-12-12).
--
-- Alan cancelled Night 5 of the test run and asked how to cancel it
-- in the app — the announcement banner was the only path, and opt-in
-- stayed technically open. cancelled_at marks a night cancelled
-- without destroying its underlying status, so Restore this night
-- brings it back exactly as it was. A cancelled night: opt-in is
-- closed server-side, courts never auto-build, it never becomes the
-- standings basis, and it never counts as a miss.
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ;
