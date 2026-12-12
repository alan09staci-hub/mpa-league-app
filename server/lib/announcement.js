'use strict';
// Announcement banner (Alan, 2026-12-06): Admin → Game day tools →
// Announcement. One setting per game day (session): a striped border
// around the whole landing page plus a message box in the "You're in" slot,
// with the organizer's own words. The templates are the preview's
// ready-made ones — tapping one in the Admin form fills border + box +
// headline + details + button (never the kicker). The client (public/app.js)
// carries its own copy of ANNOUNCEMENT_TEMPLATES for the form; the test
// pins the two copies together, so a change here must change there too.
//
// "Night moved" details (corrected 2026-12-06): when a night moves, the
// opt-in does NOT carry over — the move clears opt-ins for the moved night
// and every later night that shifts with it, so players opt in again for
// the new date. The template text says so.
const ANNOUNCEMENT_BORDERS = [
  'redwhite',
  'yellowblack',
  'greengold',
  'bluewhite',
  'orangeblack',
  'purplegold',
  'solidred',
  'none',
];
const ANNOUNCEMENT_BOXES = ['red', 'green', 'gold', 'blue', 'dark', 'purple'];
const ANNOUNCEMENT_LIMITS = { kicker: 60, headline: 90, details: 220, buttonText: 30 };

const ANNOUNCEMENT_TEMPLATES = {
  rain: {
    border: 'redwhite',
    box: 'red',
    headline: '🌧 Night 2 is cancelled due to rain',
    details:
      'No games Monday, Dec 7. Night 2 moves to the next scheduled night — watch here for the new date.',
    buttonText: 'View game day',
  },
  delay: {
    border: 'yellowblack',
    box: 'gold',
    headline: '⏰ Delayed start — games begin at 7:30 PM',
    details: 'Courts need extra time to dry. Please arrive by 7:15 PM so we can start on time.',
    buttonText: 'View game day',
  },
  moved: {
    border: 'bluewhite',
    box: 'blue',
    headline: '📅 Night 3 has moved to Thursday',
    details:
      "The opt-in has been cleared — you'll need to opt in again for the new date. Same time, 6:30 PM, same courts at the YMCA.",
    buttonText: 'View game day',
  },
  reminder: {
    border: 'greengold',
    box: 'green',
    headline: '✅ Opt-in for Night 2 closes at 3:30 PM',
    details:
      'Tap your name on the game day page to get in. Groups and courts are set once the deadline passes.',
    buttonText: 'Opt in now',
  },
  good: {
    border: 'greengold',
    box: 'green',
    headline: '🎉 We are playing tonight — see you at 6:30 PM',
    details: 'Weather cleared up and the courts are dry. Night 2 is on as scheduled at the YMCA.',
    buttonText: 'View game day',
  },
};

// The form's starting point when a night has never had an announcement:
// ON, red & white border, red box, the rain-cancellation wording. The
// kicker is the league's name, filled in by the caller.
function announcementDefaults(leagueName) {
  const t = ANNOUNCEMENT_TEMPLATES.rain;
  return {
    enabled: true,
    border: t.border,
    boxColor: t.box,
    kicker: leagueName || '',
    headline: t.headline,
    details: t.details,
    buttonText: t.buttonText,
    showButton: true,
  };
}

// "Night moved" auto-set (Alan, 2026-12-09): when a game day moves, the
// announcement for the moved night sets itself — Alan doesn't want to
// set it by hand. The headline is built from the actual night number
// and the weekday of the NEW date (the template's hardcoded "Night 3
// ... Thursday" is only the form's starting point). The kicker is
// preserved from the night's existing announcement, or the league name
// when there is none — templates never change the kicker. The caller
// validates the result with validateAnnouncement before saving; a
// kicker longer than the limit is trimmed so the auto-set can never
// fail the move.
function movedAnnouncement(sessionNumber, weekdayName, kicker, timeText) {
  const t = ANNOUNCEMENT_TEMPLATES.moved;
  const k = typeof kicker === 'string' ? kicker.trim().slice(0, ANNOUNCEMENT_LIMITS.kicker) : '';
  // The template says "Same time, 6:30 PM" — when the moved night has a
  // per-night start time (Alan, 2026-12-09), say its real time instead.
  // With no timeText (or 6:30 PM) the details stay verbatim.
  const details = typeof timeText === 'string' && timeText && timeText !== '6:30 PM'
    ? t.details.replace('6:30 PM', timeText)
    : t.details;
  return {
    enabled: true,
    border: t.border,
    boxColor: t.box,
    kicker: k,
    headline: `📅 Night ${sessionNumber} has moved to ${weekdayName}`,
    details,
    buttonText: t.buttonText,
    showButton: true,
  };
}

// "Night cancelled" auto-set (Alan, 2026-12-12): tapping Cancel this
// night turns the banner ON with the real night number and weekday,
// so players see it without Alan setting it by hand. Kicker preserved
// like the moved auto-set. If Alan already has the banner ON with his
// own words, the cancel endpoint leaves his words alone instead.
function cancelledAnnouncement(sessionNumber, weekdayName, kicker) {
  const k = typeof kicker === 'string' ? kicker.trim().slice(0, ANNOUNCEMENT_LIMITS.kicker) : '';
  return {
    enabled: true,
    border: 'redwhite',
    boxColor: 'red',
    kicker: k,
    headline: `Night ${sessionNumber} is cancelled`,
    details: `No games ${weekdayName}. Opt-in is closed for this night.`,
    buttonText: 'View game day',
    showButton: true,
  };
}

function asBool(v, fallback) {
  if (v === undefined || v === null) return fallback;
  if (typeof v === 'boolean') return v;
  return fallback;
}
function asText(v, max) {
  if (v === undefined || v === null) return '';
  if (typeof v !== 'string') return null;
  const t = v.trim();
  return t.length <= max ? t : null;
}

// Validate a save body. Returns { value } with the cleaned setting, or
// { error } with a plain message for a 400. Unknown fields are ignored;
// missing fields keep the form defaults (enabled true, red & white, red
// box, button shown).
function validateAnnouncement(body) {
  const b = body && typeof body === 'object' ? body : {};
  const border = b.border === undefined ? 'redwhite' : b.border;
  if (typeof border !== 'string' || !ANNOUNCEMENT_BORDERS.includes(border)) {
    return { error: 'Pick a border stripe.' };
  }
  const boxColor = b.boxColor !== undefined ? b.boxColor : b.box_color;
  const box = boxColor === undefined ? 'red' : boxColor;
  if (typeof box !== 'string' || !ANNOUNCEMENT_BOXES.includes(box)) {
    return { error: 'Pick a box color.' };
  }
  const kicker = asText(b.kicker, ANNOUNCEMENT_LIMITS.kicker);
  if (kicker === null) return { error: `The small line on top is too long (max ${ANNOUNCEMENT_LIMITS.kicker} characters).` };
  const headline = asText(b.headline, ANNOUNCEMENT_LIMITS.headline);
  if (headline === null) return { error: `The headline is too long (max ${ANNOUNCEMENT_LIMITS.headline} characters).` };
  const details = asText(b.details, ANNOUNCEMENT_LIMITS.details);
  if (details === null) return { error: `The details are too long (max ${ANNOUNCEMENT_LIMITS.details} characters).` };
  const buttonText = asText(b.buttonText, ANNOUNCEMENT_LIMITS.buttonText);
  if (buttonText === null) return { error: `The button text is too long (max ${ANNOUNCEMENT_LIMITS.buttonText} characters).` };
  return {
    value: {
      enabled: asBool(b.enabled, true),
      border,
      boxColor: box,
      kicker,
      headline,
      details,
      buttonText: buttonText || 'View game day',
      showButton: asBool(b.showButton !== undefined ? b.showButton : b.show_button, true),
    },
  };
}

// Public shape (camelCase, like the rest of the API) for one row.
function announcementJson(row) {
  if (!row) return null;
  return {
    enabled: Boolean(row.enabled),
    border: row.border,
    boxColor: row.box_color,
    kicker: row.kicker || '',
    headline: row.headline || '',
    details: row.details || '',
    buttonText: row.button_text || 'View game day',
    showButton: Boolean(row.show_button),
  };
}

async function getAnnouncement(client, sessionId) {
  const { rows } = await client.query(
    'SELECT * FROM session_announcements WHERE session_id = $1',
    [sessionId]
  );
  return rows[0] || null;
}

async function getAnnouncements(client, sessionIds) {
  if (!sessionIds.length) return new Map();
  const { rows } = await client.query(
    'SELECT * FROM session_announcements WHERE session_id = ANY($1)',
    [sessionIds]
  );
  return new Map(rows.map((r) => [r.session_id, r]));
}

async function saveAnnouncement(client, sessionId, value) {
  const { rows } = await client.query(
    `INSERT INTO session_announcements
       (session_id, enabled, border, box_color, kicker, headline, details, button_text, show_button, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, now())
     ON CONFLICT (session_id) DO UPDATE SET
       enabled = EXCLUDED.enabled, border = EXCLUDED.border, box_color = EXCLUDED.box_color,
       kicker = EXCLUDED.kicker, headline = EXCLUDED.headline, details = EXCLUDED.details,
       button_text = EXCLUDED.button_text, show_button = EXCLUDED.show_button, updated_at = now()
     RETURNING *`,
    [
      sessionId,
      value.enabled,
      value.border,
      value.boxColor,
      value.kicker,
      value.headline,
      value.details,
      value.buttonText,
      value.showButton,
    ]
  );
  return rows[0];
}

module.exports = {
  ANNOUNCEMENT_BORDERS,
  ANNOUNCEMENT_BOXES,
  ANNOUNCEMENT_LIMITS,
  ANNOUNCEMENT_TEMPLATES,
  announcementDefaults,
  movedAnnouncement,
  cancelledAnnouncement,
  validateAnnouncement,
  announcementJson,
  getAnnouncement,
  getAnnouncements,
  saveAnnouncement,
};
