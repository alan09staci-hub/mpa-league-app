-- Migration 018: allow 'Open' in league Type and Skill (2026-11-28).
--
-- The create/edit forms offer Open in both dropdowns (commit e25f1338)
-- and the skill gate never blocks it, but the original CHECK constraints
-- in 001_init.sql only list the old values, so creating an Open league
-- failed at INSERT time with:
--   new row for relation "leagues" violates check constraint
--   "leagues_skill_check"
-- The Type constraint would have failed next for the same reason, so
-- both are widened here. Existing leagues are unaffected: every stored
-- value is already in the old lists.
ALTER TABLE leagues DROP CONSTRAINT IF EXISTS leagues_skill_check;
ALTER TABLE leagues ADD CONSTRAINT leagues_skill_check
  CHECK (skill IN ('2.5-2.99', '3.0-3.49', '3.5-4.49', '5.0-ABOVE', '50+', 'Open'));

ALTER TABLE leagues DROP CONSTRAINT IF EXISTS leagues_type_check;
ALTER TABLE leagues ADD CONSTRAINT leagues_type_check
  CHECK (type IN ('Intermediate', 'Intermediate/Advanced', 'Advanced', 'Elite', 'Women''s', 'Open'));
