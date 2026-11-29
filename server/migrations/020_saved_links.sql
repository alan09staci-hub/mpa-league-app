-- Migration 020: saved links — Admin-only internal archive of shareable
-- links (2026-11-29).
--
-- Alan asked for a tab under Announce holding the links he sends out for
-- leagues, like an internal archive. Saved links live in the database so
-- they show on all his devices (iMac + phone), not in localStorage. The
-- six starter links are the ones from the approved preview; the per-league
-- join links are NOT stored here — the Admin page generates those live
-- from the leagues list, so a new league gets its row automatically.
CREATE TABLE IF NOT EXISTS saved_links (
  id SERIAL PRIMARY KEY,
  label TEXT NOT NULL,
  url TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO saved_links (label, url) VALUES
  ('Test League Night''s announcement page', 'https://mpa-league-app.onrender.com/test-run.html'),
  ('Join Test League Night''s', 'https://mpa-league-app.onrender.com/#/join/5'),
  ('MPA app front page', 'https://mpa-league-app.onrender.com/'),
  ('Players overview', 'https://mpa-league-app.onrender.com/overview.html'),
  ('How joining MPA works', 'https://mpa-league-app.onrender.com/how-joining-works.html'),
  ('League night flow', 'https://mpa-league-app.onrender.com/league-night-flow.html');
