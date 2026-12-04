-- 028_members_marker_rewind.sql — rewind the Admin 'members' seen marker
-- to the start of today (2026-12-04) so Juan cacho, who joined today at
-- 10:42 ET before the alert badges went live, shows as new (NEW tag +
-- highlighted row) when Alan opens the Members tab. Only the 'members'
-- marker moves, and only if it is currently after midnight today — a
-- re-run is a no-op. Dec 3 joins (Karl Benzio, Jamie Lowery, Jackson
-- Edwards, Bryan Gibson, Michael Schwarz) stay before the marker and do
-- NOT light up. The 'rr' marker is untouched.
UPDATE admin_seen SET seen_at = '2026-12-04T00:00:00-05:00' WHERE kind = 'members' AND seen_at > '2026-12-04T00:00:00-05:00';
