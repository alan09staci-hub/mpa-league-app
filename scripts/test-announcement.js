// Announcement banner (Alan, 2026-12-06): Admin → Game day tools →
// Announcement — a striped border around the whole landing page plus a
// message box in the "You're in" slot, with the organizer's own words.
// One setting per game day (session_announcements, migration 031).
//
// Covers: the save endpoint's validation (bad border/box rejected, text
// max lengths enforced); the 5 ready-made templates (server map, pinned
// to the client's copy); the swap behaviour (an enabled announcement
// replaces the "You're in" card in its slot, OFF restores the normal
// page); and the landing-page read path (GET /leagues carries the
// announcement for the next game day, GET /leagues/:id carries every
// saved one on its sessions).
//
// Stubs ../db + ../lib/auth before the router loads, then exercises the
// real endpoints against an in-memory pool, modeled on
// scripts/test-move-game-day.js. The client functions are extracted from
// public/app.js by their markers, modeled on
// scripts/test-check-in-sheet.js.
// Run: node scripts/test-announcement.js
const assert = require('assert');
const express = require('express');
const fs = require('fs');
const { zonedToUtc, TZ } = require('../server/lib/time');
const serverAnn = require('../server/lib/announcement');

let count = 0;
function check(cond, label) {
  count++;
  assert.ok(cond, label);
}
function eq(a, b, label) {
  count++;
  assert.deepStrictEqual(a, b, label);
}

// ---- (a) server validation (pure) -----------------------------------------
{
  const bad = (body) => serverAnn.validateAnnouncement(body);
  check(bad({ border: 'pink' }).error, 'bad border rejected');
  check(bad({ boxColor: 'orange' }).error, 'bad box rejected');
  check(bad({ kicker: 'x'.repeat(61) }).error, 'kicker over 60 rejected');
  check(bad({ headline: 'x'.repeat(91) }).error, 'headline over 90 rejected');
  check(bad({ details: 'x'.repeat(221) }).error, 'details over 220 rejected');
  check(bad({ buttonText: 'x'.repeat(31) }).error, 'button text over 30 rejected');
  check(!bad({}).error, 'empty body validates with defaults');
  eq(bad({}).value, {
    enabled: true, border: 'redwhite', boxColor: 'red', kicker: '',
    headline: '', details: '', buttonText: 'View game day', showButton: true,
  }, 'empty body gets the defaults');
  eq(bad({ border: 'none', boxColor: 'dark', kicker: '  Hi  ', showButton: false }).value.border, 'none', 'border none accepted');
  eq(bad({ border: 'none', boxColor: 'dark', kicker: '  Hi  ', showButton: false }).value.kicker, 'Hi', 'text is trimmed');
  eq(bad({ border: 'none', boxColor: 'dark', kicker: '  Hi  ', showButton: false }).value.showButton, false, 'showButton false kept');
  eq(bad({ box_color: 'gold' }).value.boxColor, 'gold', 'snake_case box_color accepted too');
  check(bad({ border: 3 }).error, 'non-string border rejected');
  check(bad({ enabled: 'yes' }).value.enabled, true, 'non-boolean enabled falls back to true');
  eq(serverAnn.ANNOUNCEMENT_BORDERS, ['redwhite', 'yellowblack', 'greengold', 'bluewhite', 'orangeblack', 'purplegold', 'solidred', 'none'], '8 borders in order');
  eq(serverAnn.ANNOUNCEMENT_BOXES, ['red', 'green', 'gold', 'blue', 'dark', 'purple'], '6 box colors in order');
}

// ---- (b) the 5 templates ---------------------------------------------------
// Server map is the source of truth; the client's copy is pinned to it
// below (a change in one without the other fails here).
const EXPECTED_TEMPLATES = {
  rain: {
    border: 'redwhite', box: 'red',
    headline: '🌧 Night 2 is cancelled due to rain',
    details: 'No games Monday, Dec 7. Night 2 moves to the next scheduled night — watch here for the new date.',
    buttonText: 'View game day',
  },
  delay: {
    border: 'yellowblack', box: 'gold',
    headline: '⏰ Delayed start — games begin at 7:30 PM',
    details: 'Courts need extra time to dry. Please arrive by 7:15 PM so we can start on time.',
    buttonText: 'View game day',
  },
  moved: {
    border: 'bluewhite', box: 'blue',
    headline: '📅 Night 3 has moved to Thursday',
    // Corrected 2026-12-06: a move clears the opt-in — it does NOT carry
    // over — so players opt in again for the new date.
    details: "The opt-in has been cleared — you'll need to opt in again for the new date. Same time, 6:30 PM, same courts at the YMCA.",
    buttonText: 'View game day',
  },
  reminder: {
    border: 'greengold', box: 'green',
    headline: '✅ Opt-in for Night 2 closes at 3:30 PM',
    details: 'Tap your name on the game day page to get in. Groups and courts are set once the deadline passes.',
    buttonText: 'Opt in now',
  },
  good: {
    border: 'greengold', box: 'green',
    headline: '🎉 We are playing tonight — see you at 6:30 PM',
    details: 'Weather cleared up and the courts are dry. Night 2 is on as scheduled at the YMCA.',
    buttonText: 'View game day',
  },
};
eq(serverAnn.ANNOUNCEMENT_TEMPLATES, EXPECTED_TEMPLATES, 'server templates match the approved set (moved text corrected)');

// ---- (g) movedAnnouncement helper — the auto-set on a move (Alan, 2026-12-09)
// When a game day moves, the moved night's announcement sets itself to
// the "Night moved" template. The headline is built from the actual
// night number and the weekday of the NEW date — never the template's
// hardcoded "Night 3 ... Thursday".
{
  check(typeof serverAnn.movedAnnouncement === 'function', 'movedAnnouncement is exported');
  eq(serverAnn.movedAnnouncement(3, 'Thursday', "Test League Night's"), {
    enabled: true, border: 'bluewhite', boxColor: 'blue', kicker: "Test League Night's",
    headline: '📅 Night 3 has moved to Thursday',
    details: "The opt-in has been cleared — you'll need to opt in again for the new date. Same time, 6:30 PM, same courts at the YMCA.",
    buttonText: 'View game day', showButton: true,
  }, 'movedAnnouncement(3, Thursday) is the moved template with the dynamic headline');
  eq(serverAnn.movedAnnouncement(5, 'Monday', 'X').headline, '📅 Night 5 has moved to Monday', 'a different night/weekday builds its own headline');
  eq(serverAnn.movedAnnouncement(1, 'Saturday', 'X').headline, '📅 Night 1 has moved to Saturday', 'Night 1 builds its own headline too');
  eq(serverAnn.movedAnnouncement(3, 'Thursday', "Test League Night's").details, serverAnn.ANNOUNCEMENT_TEMPLATES.moved.details, 'details are the moved template verbatim');
  eq(serverAnn.movedAnnouncement(3, 'Thursday', '  My kicker  ').kicker, 'My kicker', 'kicker is preserved (trimmed)');
  eq(serverAnn.movedAnnouncement(3, 'Thursday', 'x'.repeat(80)).kicker.length, 60, 'a kicker longer than the limit is trimmed, never rejected');
  eq(serverAnn.movedAnnouncement(3, 'Thursday', null).kicker, '', 'a missing kicker becomes empty');
  eq(serverAnn.movedAnnouncement(3, 'Thursday', 42).kicker, '', 'a non-string kicker becomes empty');
  // Every built value passes the save validation — the auto-set can
  // never fail the move on a bad value.
  for (const [n, day] of [[1, 'Saturday'], [2, 'Sunday'], [3, 'Thursday'], [5, 'Monday'], [8, 'Friday']]) {
    const v = serverAnn.movedAnnouncement(n, day, "Test League Night's");
    const { value, error } = serverAnn.validateAnnouncement(v);
    check(!error, `movedAnnouncement(${n}, ${day}) passes validation, got ${error || 'ok'}`);
    eq(value, v, `movedAnnouncement(${n}, ${day}) round-trips through validation unchanged`);
  }
}

const appJs = fs.readFileSync(require.resolve('../public/app.js'), 'utf8');
const annBlock = appJs.match(/\/\/ ---------- Announcement banner ----------[\s\S]*?\/\/ ---------- \/Announcement banner ----------/);
assert.ok(annBlock, 'Announcement block must exist in public/app.js');
const optinBlock = appJs.match(/\/\/ ---------- Opt-in reminder banner ----------[\s\S]*?\/\/ ---------- \/Opt-in reminder banner ----------/);
assert.ok(optinBlock, 'Opt-in banner block must exist in public/app.js');
const clientFns = eval(`(function () {
  const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const fmtDateShort = (s) => String(s).slice(0, 10);
  const fmtTimeShort = (s) => String(s).slice(11, 16);
  const localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
  ${optinBlock[0]}
  ${annBlock[0]}
  return { announcementForLeague, announcementBoxHtml, landingSlotCard, ANNOUNCEMENT_TEMPLATES, ANNOUNCEMENT_BORDERS, ANNOUNCEMENT_BOXES, ANNOUNCEMENT_LIMITS, ANNOUNCEMENT_WORDINGS, announcementTemplateKeyFor, announcementWithWording, announcementDefaults, announcementToolsHtml, optInBannerState, optInBannerHtml };
})()`);
eq(clientFns.ANNOUNCEMENT_TEMPLATES, EXPECTED_TEMPLATES, 'client templates match the server map exactly');
eq(clientFns.ANNOUNCEMENT_BORDERS.map((b) => b.value), serverAnn.ANNOUNCEMENT_BORDERS, 'client border list matches server');
eq(clientFns.ANNOUNCEMENT_BOXES.map((b) => b.value), serverAnn.ANNOUNCEMENT_BOXES, 'client box list matches server');
eq(clientFns.ANNOUNCEMENT_LIMITS, serverAnn.ANNOUNCEMENT_LIMITS, 'client max lengths match server');
{
  const d = clientFns.announcementDefaults("Test League Night's");
  eq(d, {
    enabled: true, border: 'redwhite', boxColor: 'red', kicker: "Test League Night's",
    headline: '🌧 Night 2 is cancelled due to rain',
    details: 'No games Monday, Dec 7. Night 2 moves to the next scheduled night — watch here for the new date.',
    buttonText: 'View game day', showButton: true,
  }, 'defaults are ON, red & white, red box, rain wording, league name as kicker');
}

// ---- (f) wording variations (the Wording dropdown) ------------------------
// One set of wordings per template; picking one fills headline +
// details + button (never the kicker) and the template's border + box.
{
  // (a) each of the 5 templates has 3–4 wording variations.
  eq(Object.keys(clientFns.ANNOUNCEMENT_WORDINGS).sort().join(','), 'delay,good,moved,rain,reminder', 'wordings exist for exactly the 5 templates');
  const WORDING_COUNTS = { rain: 3, delay: 3, moved: 3, reminder: 4, good: 3 };
  for (const [key, n] of Object.entries(WORDING_COUNTS)) {
    eq(clientFns.ANNOUNCEMENT_WORDINGS[key].length, n, `${key} has ${n} wording variations`);
    check(clientFns.ANNOUNCEMENT_WORDINGS[key].every((w) => w.label && w.headline && w.details && w.buttonText), `${key}: every variation has label/headline/details/button`);
  }
  // (b) every variation fits the server max lengths.
  for (const [key, list] of Object.entries(clientFns.ANNOUNCEMENT_WORDINGS)) {
    for (const w of list) {
      check(w.headline.length <= clientFns.ANNOUNCEMENT_LIMITS.headline, `${key}/${w.label}: headline fits 90`);
      check(w.details.length <= clientFns.ANNOUNCEMENT_LIMITS.details, `${key}/${w.label}: details fit 220`);
      check(w.buttonText.length <= clientFns.ANNOUNCEMENT_LIMITS.buttonText, `${key}/${w.label}: button fits 30`);
    }
  }
  // (c) picking a variation fills the words and never touches the kicker.
  const base = { enabled: true, border: 'redwhite', boxColor: 'red', kicker: "Test League Night's", headline: '', details: '', buttonText: '', showButton: true };
  const picked = clientFns.announcementWithWording(base, 'reminder', 'Last call');
  eq(picked.headline, '⏰ Last call — opt-in closes at 3:30 PM', 'picking Last call fills the headline');
  eq(picked.details, "Get in now for tonight at 6:30, or you'll miss it.", 'picking Last call fills the details');
  eq(picked.buttonText, 'Opt in now', 'picking Last call fills the button');
  eq(picked.kicker, "Test League Night's", 'picking a wording never touches the kicker');
  eq(picked.border, 'greengold', 'picking a wording applies the template border');
  eq(picked.boxColor, 'green', 'picking a wording applies the template box');
  eq(picked.template, 'reminder', 'picked state remembers the template');
  eq(picked.wording, 'Last call', 'picked state remembers the wording');
  eq(clientFns.announcementWithWording(base, 'reminder', 'Friendly').buttonText, 'Count me in', 'Friendly reminder uses its own button text');
  eq(clientFns.announcementWithWording(base, 'reminder', 'No such wording').headline, clientFns.ANNOUNCEMENT_TEMPLATES.reminder.headline, 'unknown wording falls back to Standard');
  eq(clientFns.announcementWithWording(base, 'nope', 'Standard'), base, 'unknown template returns the state unchanged');
  // (d) the dropdown options follow the template.
  eq(clientFns.ANNOUNCEMENT_WORDINGS.rain.map((w) => w.label), ['Standard', 'Short', 'Friendly'], 'rain wordings are Standard/Short/Friendly');
  eq(clientFns.ANNOUNCEMENT_WORDINGS.reminder.map((w) => w.label), ['Standard', 'Last call', 'Friendly', 'Simple'], 'reminder wordings are Standard/Last call/Friendly/Simple');
  check(clientFns.ANNOUNCEMENT_WORDINGS.reminder.some((w) => w.label === 'Last call') && !clientFns.ANNOUNCEMENT_WORDINGS.rain.some((w) => w.label === 'Last call'), 'each template has its own wording set');
  eq(clientFns.announcementTemplateKeyFor({ ...base, headline: '🌧 Night 2 is cancelled due to rain', details: 'No games Monday, Dec 7. Night 2 moves to the next scheduled night — watch here for the new date.', buttonText: 'View game day' }), 'rain', 'a rain-worded state derives template rain');
  eq(clientFns.announcementTemplateKeyFor({ template: 'moved', headline: 'edited by hand', details: '', buttonText: '' }), 'moved', 'a draft that remembers its template keeps it');
  eq(clientFns.announcementTemplateKeyFor({ headline: 'something else', details: '', buttonText: '', border: 'bluewhite', boxColor: 'blue' }), 'moved', 'border + box alone derive the template');
  eq(clientFns.announcementTemplateKeyFor(null), 'rain', 'no state falls back to rain');
  // (e) Standard is exactly the template — tapping a pill still fills it.
  for (const key of Object.keys(clientFns.ANNOUNCEMENT_TEMPLATES)) {
    const t = clientFns.ANNOUNCEMENT_TEMPLATES[key];
    const std = clientFns.ANNOUNCEMENT_WORDINGS[key][0];
    eq(std.label, 'Standard', `${key}: first wording is Standard`);
    eq(std.headline, t.headline, `${key}: Standard headline matches the template`);
    eq(std.details, t.details, `${key}: Standard details match the template`);
    eq(std.buttonText, t.buttonText, `${key}: Standard button matches the template`);
    const applied = clientFns.announcementWithWording(base, key, 'Standard');
    eq(applied.border, t.border, `${key}: Standard applies the template border`);
    eq(applied.boxColor, t.box, `${key}: Standard applies the template box`);
  }
  // The rendered form carries the dropdown with the right options.
  const toolsLeague = { id: 5, name: "Test League Night's" };
  const toolsSession = { id: 10, session_number: 2, starts_at: '2026-12-09T18:30:00.000Z', announcement: null };
  const toolsHtml = clientFns.announcementToolsHtml(toolsLeague, toolsSession);
  check(toolsHtml.includes('id="ann-wording"'), 'tools render a Wording dropdown');
  check(toolsHtml.includes('data-ann-tpl="rain"'), 'defaults render the rain wordings');
  check(toolsHtml.includes('>Standard<') && toolsHtml.includes('>Short<') && toolsHtml.includes('>Friendly<'), 'rain dropdown lists its wordings');
  check(!toolsHtml.includes('>Last call<'), "rain dropdown does not list another template's wordings");
  const reminderSaved = { enabled: true, border: clientFns.ANNOUNCEMENT_TEMPLATES.reminder.border, boxColor: clientFns.ANNOUNCEMENT_TEMPLATES.reminder.box, kicker: "Test League Night's", headline: clientFns.ANNOUNCEMENT_TEMPLATES.reminder.headline, details: clientFns.ANNOUNCEMENT_TEMPLATES.reminder.details, buttonText: clientFns.ANNOUNCEMENT_TEMPLATES.reminder.buttonText, showButton: true };
  const reminderHtml = clientFns.announcementToolsHtml(toolsLeague, { ...toolsSession, announcement: reminderSaved });
  check(reminderHtml.includes('data-ann-tpl="reminder"'), 'a saved reminder announcement renders the reminder wordings');
  check(reminderHtml.includes('>Last call<') && reminderHtml.includes('>Simple<'), 'reminder dropdown lists Last call and Simple');
}

// ---- (c) swap behaviour (extracted client functions) -----------------------
// A next game day tomorrow 18:30, opt-in open, viewer opted in — so the
// plain slot would be the "You're in" card.
function addDays(dateStr, n) {
  const d = new Date(dateStr + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
const todayStr = new Date().toLocaleDateString('en-CA', { timeZone: TZ });
const tomorrow = addDays(todayStr, 1);
const nextOptIn = {
  sessionId: 10,
  sessionNumber: 2,
  startsAt: zonedToUtc(tomorrow, '18:30').toISOString(),
  opensAt: zonedToUtc(addDays(todayStr, -7), '18:30').toISOString(),
  deadlineAt: zonedToUtc(tomorrow, '15:30').toISOString(),
};
const rainAnn = {
  enabled: true, border: 'redwhite', boxColor: 'red', kicker: "Test League Night's",
  headline: '🌧 Night 2 is cancelled due to rain',
  details: 'No games Monday, Dec 7. Night 2 moves to the next scheduled night — watch here for the new date.',
  buttonText: 'View game day', showButton: true,
};
const baseLeague = { id: 5, name: "Test League Night's", nextOptIn, optedIn: true, announcement: null };
{
  const plain = clientFns.landingSlotCard(baseLeague, new Date());
  check(plain.includes("You're in for Night 2"), 'no announcement: the slot is the "You\'re in" card');
  check(!plain.includes('announce'), 'no announcement: no announcement box');

  const withAnn = clientFns.landingSlotCard({ ...baseLeague, announcement: rainAnn }, new Date());
  check(withAnn.includes('Night 2 is cancelled due to rain'), 'announcement ON: the box replaces the slot');
  check(withAnn.includes('data-box="red"'), 'announcement ON: the box carries its color');
  check(withAnn.includes('href="#/league/5/game/10"'), 'announcement button links to the game day');
  check(!withAnn.includes("You're in for Night 2"), 'announcement ON: no "see you Monday" card beside the cancellation');

  const off = clientFns.landingSlotCard({ ...baseLeague, announcement: { ...rainAnn, enabled: false } }, new Date());
  check(off.includes("You're in for Night 2"), 'announcement OFF: the normal "You\'re in" card returns');
  check(!off.includes('Night 2 is cancelled'), 'announcement OFF: no announcement box');

  const noNext = clientFns.landingSlotCard({ ...baseLeague, nextOptIn: null, announcement: rainAnn }, new Date());
  check(noNext === '', 'no next game day: no card at all, even with a saved announcement');

  const noButton = clientFns.announcementBoxHtml({ announcement: { ...rainAnn, showButton: false }, gameUrl: '#/league/5/game/10' });
  check(!noButton.includes('ann-btn'), 'showButton off hides the button');
  const noKicker = clientFns.announcementBoxHtml({ announcement: { ...rainAnn, kicker: '' }, gameUrl: '#/league/5/game/10' });
  check(!noKicker.includes('ann-kicker'), 'empty kicker renders no kicker line');
  const escaped = clientFns.announcementBoxHtml({ announcement: { ...rainAnn, headline: '<b>Hi</b>' }, gameUrl: '#/league/5/game/10' });
  check(escaped.includes('&lt;b&gt;Hi&lt;/b&gt;') && !escaped.includes('<b>Hi</b>'), 'headline is escaped');
}

// ---- (d) endpoints (stubbed pool + real router) ----------------------------
// Dates relative to now, so the suite never goes stale.
const sessions = [];
const announcements = new Map(); // session_id -> row (snake_case)
function makeSessions() {
  const dates = [addDays(todayStr, -7), tomorrow, addDays(todayStr, 8), addDays(todayStr, 15), addDays(todayStr, 22), addDays(todayStr, 29), addDays(todayStr, 36), addDays(todayStr, 43)];
  dates.forEach((date, i) => {
    sessions.push({
      id: 9 + i,
      league_id: 5,
      session_number: i + 1,
      date,
      starts_at: zonedToUtc(date, '18:30').toISOString(),
      label: 'Night',
      status: i === 0 ? 'completed' : 'upcoming',
      auto_filled: i >= 5,
      schedule_generated_at: null,
    });
  });
}
makeSessions();
const leagueRow = {
  id: 5, name: "Test League Night's", type: 'Open', skill: 'Open', format: 'Coed Doubles',
  day: 'Saturday', time: '18:30', season: 'Winter 2026',
  start_date: sessions[0].date, stop_date: sessions[7].date,
  game_dates: sessions.map((s) => s.date),
  location: 'YMCA, 601 26th Ave SE, Moultrie, GA 31768',
  max_players: 36, logo_color: 'purple', contact_phone: null,
  created_at: addDays(todayStr, -10) + 'T00:00:00.000Z', deleted_at: null,
  player_count: 52, registration_open: true,
};
function norm(text) {
  return String(text).replace(/\s+/g, ' ').trim();
}
function checkPlaceholders(sql, params) {
  const max = Math.max(0, ...(sql.match(/\$\d+/g) || []).map((m) => +m.slice(1)));
  assert.strictEqual(params.length, max, `placeholder mismatch (${params.length} params, SQL uses $${max}): ${sql}`);
}
const pool = {
  async query(text, params = []) {
    const sql = norm(text);
    checkPlaceholders(sql, params);
    if (sql === 'SELECT * FROM leagues WHERE id = $1 AND deleted_at IS NULL') {
      const l = +params[0] === 5 ? leagueRow : null;
      return { rows: l ? [l] : [], rowCount: l ? 1 : 0 };
    }
    if (sql === 'SELECT * FROM sessions WHERE id = $1 AND league_id = $2') {
      const found = sessions.find((s) => s.id === +params[0] && s.league_id === +params[1]);
      return { rows: found ? [found] : [], rowCount: found ? 1 : 0 };
    }
    if (sql === 'SELECT * FROM sessions WHERE league_id = $1 ORDER BY date ASC, session_number ASC') {
      const rows = sessions.filter((s) => s.league_id === +params[0])
        .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.session_number - b.session_number));
      return { rows, rowCount: rows.length };
    }
    if (sql === 'SELECT COUNT(*)::int AS n FROM player_leagues WHERE league_id = $1') {
      return { rows: [{ n: 0 }], rowCount: 1 };
    }
    if (sql === 'SELECT registration_open FROM league_settings WHERE league_id = $1') {
      return { rows: [{ registration_open: true }], rowCount: 1 };
    }
    if (sql === 'SELECT league_id, date FROM sessions WHERE auto_filled = TRUE') {
      return { rows: sessions.filter((s) => s.auto_filled).map((s) => ({ league_id: s.league_id, date: s.date })), rowCount: 0 };
    }
    if (sql === 'SELECT s.* FROM sessions s JOIN leagues l ON l.id = s.league_id WHERE l.deleted_at IS NULL ORDER BY s.league_id, s.date ASC, s.session_number ASC') {
      return { rows: [...sessions], rowCount: sessions.length };
    }
    if (sql === 'SELECT * FROM session_announcements WHERE session_id = ANY($1)') {
      const rows = (params[0] || []).map((id) => announcements.get(id)).filter(Boolean);
      return { rows, rowCount: rows.length };
    }
    if (sql === 'SELECT * FROM session_announcements WHERE session_id = $1') {
      const row = announcements.get(+params[0]);
      return { rows: row ? [row] : [], rowCount: row ? 1 : 0 };
    }
    if (sql.startsWith('INSERT INTO session_announcements')) {
      const row = {
        session_id: params[0], enabled: params[1], border: params[2], box_color: params[3],
        kicker: params[4], headline: params[5], details: params[6], button_text: params[7],
        show_button: params[8], updated_at: new Date().toISOString(),
      };
      announcements.set(row.session_id, row);
      return { rows: [row], rowCount: 1 };
    }
    if (sql === 'SELECT l.*, COALESCE(pc.count, 0) AS player_count, ls.registration_open FROM leagues l LEFT JOIN (SELECT league_id, COUNT(*) AS count FROM player_leagues GROUP BY league_id) pc ON pc.league_id = l.id LEFT JOIN league_settings ls ON ls.league_id = l.id WHERE l.deleted_at IS NULL ORDER BY l.start_date ASC') {
      return { rows: [leagueRow], rowCount: 1 };
    }
    throw new Error('unhandled SQL in stub pool: ' + sql);
  },
  async connect() {
    return { query: (t, p) => pool.query(t, p), release: () => {} };
  },
};
const dbPath = require.resolve('../server/db');
require.cache[dbPath] = { exports: { pool } };
const authPath = require.resolve('../server/lib/auth');
const realAuth = require(authPath);
require.cache[authPath] = {
  exports: { ...realAuth, requireAdmin: (req, res, next) => next(), isAdmin: async () => true },
};

const app = express();
app.use(express.json());
app.use('/api', require('../server/routes/api'));

let server;
async function req(method, path, body) {
  const res = await fetch(`http://127.0.0.1:${server.address().port}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

(async () => {
  server = app.listen(0);
  try {
    const good = {
      enabled: true, border: 'redwhite', boxColor: 'red', kicker: "Test League Night's",
      headline: '🌧 Night 2 is cancelled due to rain',
      details: 'No games Monday, Dec 7. Night 2 moves to the next scheduled night — watch here for the new date.',
      buttonText: 'View game day', showButton: true,
    };
    // Validation through the endpoint: 400s, nothing stored.
    for (const [label, body, want] of [
      ['bad border', { ...good, border: 'pink' }, 400],
      ['bad box', { ...good, boxColor: 'orange' }, 400],
      ['kicker too long', { ...good, kicker: 'x'.repeat(61) }, 400],
      ['headline too long', { ...good, headline: 'x'.repeat(91) }, 400],
      ['details too long', { ...good, details: 'x'.repeat(221) }, 400],
      ['button text too long', { ...good, buttonText: 'x'.repeat(31) }, 400],
    ]) {
      const r = await req('POST', '/api/admin/leagues/5/sessions/10/announcement', body);
      check(r.status === want, `${label} rejected with ${want} (got ${r.status})`);
      check(typeof r.data.error === 'string' && r.data.error.length > 0, `${label} carries an error message`);
    }
    check(!announcements.has(10), 'no row stored after the rejected saves');
    const missingLeague = await req('POST', '/api/admin/leagues/99/sessions/10/announcement', good);
    check(missingLeague.status === 404, 'unknown league -> 404');
    const missingSession = await req('POST', '/api/admin/leagues/5/sessions/99/announcement', good);
    check(missingSession.status === 404, 'unknown session -> 404');

    // A valid save stores the row and echoes it back.
    const saved = await req('POST', '/api/admin/leagues/5/sessions/10/announcement', good);
    check(saved.status === 200, `valid save returns 200 (got ${saved.status})`);
    eq(saved.data.announcement, good, 'saved announcement echoes the cleaned setting');
    check(announcements.has(10), 'row stored for session 10');

    // Landing-page read path: GET /leagues carries the enabled
    // announcement for the next game day.
    const list = await req('GET', '/api/leagues');
    check(list.status === 200, 'GET /leagues returns 200');
    const l5 = list.data.leagues.find((l) => l.id === 5);
    check(l5.nextOptIn && l5.nextOptIn.sessionId === 10, 'next game day is session 10');
    eq(l5.announcement, good, 'GET /leagues carries the enabled announcement for the next night');

    // Switching it off keeps the wording saved but hides it publicly.
    const off = await req('POST', '/api/admin/leagues/5/sessions/10/announcement', { ...good, enabled: false });
    check(off.status === 200 && off.data.announcement.enabled === false, 'switching off saves enabled=false');
    const listOff = await req('GET', '/api/leagues');
    check(listOff.data.leagues.find((l) => l.id === 5).announcement === null, 'switched-off announcement is null on GET /leagues');

    // GET /leagues/:id carries every saved announcement on its sessions
    // — including a switched-off one, so Admin can prefill the form.
    const detail = await req('GET', '/api/leagues/5');
    check(detail.status === 200, 'GET /leagues/5 returns 200');
    const s10 = detail.data.sessions.find((s) => s.id === 10);
    eq(s10.announcement, { ...good, enabled: false }, 'GET /leagues/:id carries the switched-off announcement on its session');
    const s11 = detail.data.sessions.find((s) => s.id === 11);
    check(s11.announcement === null, 'a session with no announcement reads null');
    // Saving a second night does not disturb the first.
    const s11save = await req('POST', '/api/admin/leagues/5/sessions/11/announcement', { ...good, border: 'bluewhite', boxColor: 'blue', headline: '📅 Night 3 has moved to Thursday', details: "The opt-in has been cleared — you'll need to opt in again for the new date. Same time, 6:30 PM, same courts at the YMCA.", buttonText: 'View game day' });
    check(s11save.status === 200, 'second night saves');
    const detail2 = await req('GET', '/api/leagues/5');
    check(detail2.data.sessions.find((s) => s.id === 10).announcement.enabled === false, 'first night keeps its switched-off setting');
    check(detail2.data.sessions.find((s) => s.id === 11).announcement.border === 'bluewhite', 'second night keeps its own border');
  } finally {
    server.close();
  }
  console.log(`test-announcement: ${count} checks passed`);
})().catch((e) => {
  console.error(e);
  try { server && server.close(); } catch {}
  process.exit(1);
});
