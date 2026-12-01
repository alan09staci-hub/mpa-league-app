-- Migration 022: seed the What players see link (2026-11-30).
--
-- Alan asked for the "What players see" preview added to the
-- announcement tools — the five views players see around opt-in (header
-- "What players see", no names called out), same treatment as the How to
-- opt in page. The page is hosted as public/what-players-see.html; this
-- seeds its link as a new MPA tools row, guarded so it can never
-- duplicate.
INSERT INTO saved_links (label, url, category)
SELECT 'What players see', 'https://mpa-league-app.onrender.com/what-players-see.html', 'MPA tools'
WHERE NOT EXISTS (SELECT 1 FROM saved_links WHERE url = 'https://mpa-league-app.onrender.com/what-players-see.html');
