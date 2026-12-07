-- 031_announcement.sql — per-game-day announcement banner (Alan, 2026-12-06).
--
-- Admin → Game day tools → Announcement: a striped border around the whole
-- landing page plus a message box in the "You're in" slot, with the
-- organizer's own words — e.g. "Night 2 is cancelled due to rain". One row
-- per game day (session); no row means no announcement has ever been set
-- for that night. enabled=FALSE keeps the saved wording so flipping it back
-- on restores it. The border/box values are the preview's picks; the text
-- lengths match the form's maxlengths.
CREATE TABLE IF NOT EXISTS session_announcements (
  session_id INTEGER PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  border TEXT NOT NULL DEFAULT 'redwhite'
    CHECK (border IN ('redwhite', 'yellowblack', 'greengold', 'bluewhite',
                      'orangeblack', 'purplegold', 'solidred', 'none')),
  box_color TEXT NOT NULL DEFAULT 'red'
    CHECK (box_color IN ('red', 'green', 'gold', 'blue', 'dark', 'purple')),
  kicker TEXT NOT NULL DEFAULT '',
  headline TEXT NOT NULL DEFAULT '',
  details TEXT NOT NULL DEFAULT '',
  button_text TEXT NOT NULL DEFAULT 'View game day',
  show_button BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
