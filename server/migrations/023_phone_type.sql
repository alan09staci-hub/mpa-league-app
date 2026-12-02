-- Migration 023: phone type on people (2026-12-02).
--
-- Alan wants to know, per player, whether they're on an iPhone or an
-- Android, so he knows whether he can text them from the iMac or needs
-- to send from his phone. A phone number cannot say which it is, so this
-- is recorded, never inferred: players pick it when they join (Become a
-- Member, join a league, My Profile), or Alan sets it in Admin →
-- Members → Edit. NULL means unknown — every existing member starts
-- there, and nothing is backfilled or guessed.
ALTER TABLE people ADD COLUMN phone_type TEXT CHECK (phone_type IN ('iphone', 'android'));
