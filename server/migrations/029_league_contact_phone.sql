-- 029_league_contact_phone.sql — optional contact phone per league.
-- The organizer types it in the Admin league create/edit form; the public
-- league page shows Call / Text buttons on the Contact League row only
-- when it is set. Nullable with no default, so existing leagues get NULL
-- and the tab stays email-only until the organizer fills it in. Stored
-- exactly as typed (cleanContactPhone in server/lib/league.js trims it
-- and turns a blank into NULL); the dial links strip to digits at render
-- time, so formatting in the stored value is harmless.
ALTER TABLE leagues ADD COLUMN IF NOT EXISTS contact_phone TEXT;
