-- Migration 024: seed the Admin instructions link (2026-12-03).
--
-- Alan asked for the "How to Add a Member and Get Them Playing"
-- instructions preview added to the announcement tools — the three
-- steps for Admin to add a member, add them to a league, and opt them
-- in for a game night, same treatment as the What players see page.
-- The page is hosted as public/admin-how-to-add-a-member.html; this
-- seeds its link as a new MPA tools row, guarded so it can never
-- duplicate.
INSERT INTO saved_links (label, url, category)
SELECT 'Add a member and get them playing', 'https://mpa-league-app.onrender.com/admin-how-to-add-a-member.html', 'MPA tools'
WHERE NOT EXISTS (SELECT 1 FROM saved_links WHERE url = 'https://mpa-league-app.onrender.com/admin-how-to-add-a-member.html');
