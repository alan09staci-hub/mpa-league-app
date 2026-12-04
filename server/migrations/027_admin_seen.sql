-- 027_admin_seen.sql — Admin alert "seen" markers.
-- One row per kind ('members', 'rr'); seen_at is the last time an admin
-- opened that Admin section. New MPA members (joined_at after the
-- members marker) and new Round Robin sign-ups (created_at after the rr
-- marker) count as "new" until the section is opened.
-- Seeded to now() so members who joined before this feature went live
-- do not light the badge all at once: only joins after the deploy count.
CREATE TABLE IF NOT EXISTS admin_seen (
  kind TEXT PRIMARY KEY,
  seen_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO admin_seen (kind, seen_at) VALUES ('members', now()), ('rr', now())
ON CONFLICT (kind) DO NOTHING;
