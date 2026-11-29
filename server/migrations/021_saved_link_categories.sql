-- Migration 021: categories on saved links + seed the How to opt in link
-- (2026-11-29).
--
-- Alan asked for the "Links to send out" tab grouped, in an order like
-- MPA tools, announcement links, and so on. The category column holds the
-- group. The six seeded rows from migration 020 are backfilled by exact
-- URL. The How to opt in page (hosted as public/opt-in.html) is seeded
-- as a new MPA tools row, guarded so it can never duplicate.
ALTER TABLE saved_links ADD COLUMN category TEXT NOT NULL DEFAULT 'Other';

UPDATE saved_links SET category = 'Announcement links'
WHERE url IN (
  'https://mpa-league-app.onrender.com/test-run.html',
  'https://mpa-league-app.onrender.com/#/join/5'
);

UPDATE saved_links SET category = 'MPA tools'
WHERE url IN (
  'https://mpa-league-app.onrender.com/',
  'https://mpa-league-app.onrender.com/overview.html',
  'https://mpa-league-app.onrender.com/how-joining-works.html',
  'https://mpa-league-app.onrender.com/league-night-flow.html'
);

INSERT INTO saved_links (label, url, category)
SELECT 'How to opt in', 'https://mpa-league-app.onrender.com/opt-in.html', 'MPA tools'
WHERE NOT EXISTS (SELECT 1 FROM saved_links WHERE url = 'https://mpa-league-app.onrender.com/opt-in.html');
