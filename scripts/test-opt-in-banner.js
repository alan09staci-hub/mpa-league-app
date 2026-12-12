'use strict';
// Opt-in reminder banner (2026-11-30).
//
// Alan pointed at the league page and said there needs to be a big
// reminder that opt-in is open: the league page only said "Next Game Day"
// and nothing about opt-in. The banner sits under the Next Game Day line
// on the league page, and as a card above the league cards on the front
// page, for the next visible (not auto-filled) session:
//   - 'open':   opt-in window open, viewer not opted in —
//               "Opt-in is OPEN for Night 1 — Thursday, Dec 3, 6:30 PM"
//               + "Opt in by 3:30 PM Thursday" + "Opt in now" button.
//               One tap, not a link (Alan, 2026-12-10): an identified
//               viewer gets a real button that posts the opt-in right
//               there — the old link only went to the game day page,
//               where players landed, never tapped their name, and
//               walked away thinking they were in. An unidentified
//               viewer still gets the link, since there is no other way
//               to know who they are.
//   - 'in':     viewer already opted in — "You're in for Night 1 —
//               see you Thursday at 6:30 PM" + "View game day".
//   - 'in-closed': viewer opted in and the deadline has passed — the
//               same "You're in" card plus an "Opt-in closed — groups
//               are set for Night 1" line, so the deadline state is
//               visible to everyone (Alan, 2026-12-03: his card never
//               said opt-in closed because he was already in).
//   - 'closed': deadline passed, viewer not opted in — "Opt-in closed
//               — groups are set for Night 1" (league page only; the
//               front page stays quiet once the deadline has passed
//               for a viewer who is not in).
// The window is the server's optInWindow: opens 1 hour after the previous
// session starts (or at league creation for Night 1), deadline 3 hours
// before game time. Auto-filled filler weeks never count.
//
// Stubs ../db + ../lib/auth before the router loads, then exercises the
// real leagues endpoints against an in-memory pool, runs the real server
// nextOptInInfo helper, and extracts the real client helpers from app.js.
// Run: node scripts/test-opt-in-banner.js
const assert = require('assert');
const express = require('express');
const fs = require('fs');

let count = 0;
function check(cond, label) {
  count++;
  assert.ok(cond, label);
}

// ---------- 1. real client helpers, extracted from app.js -------------------
const appJs = fs.readFileSync(require.resolve('../public/app.js'), 'utf8');
const block = appJs.match(/\/\/ ---------- Opt-in reminder banner ----------[\s\S]*?\/\/ ---------- \/Opt-in reminder banner ----------/);
assert.ok(block, 'opt-in banner helper block must exist in public/app.js');
// Deterministic formatters in the league timezone, as the live app
// renders them for Alan.
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const fmtDateShort = (iso) => new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(iso));
const fmtTimeShort = (iso) => new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit' }).format(new Date(iso));
const helpers = eval(`(function () {
  ${block[0]}
  ; return { optInBannerState, optInBannerHtml };
})()`);
const { optInBannerState, optInBannerHtml } = helpers;
check(typeof optInBannerState === 'function', 'optInBannerState is a function');
check(typeof optInBannerHtml === 'function', 'optInBannerHtml is a function');

// Night 1 as it really is: Thu Dec 3, 6:30 PM EST; opt-in closes 3:30 PM.
const NIGHT1 = {
  sessionId: 9,
  sessionNumber: 1,
  startsAt: '2026-12-03T23:30:00.000Z',
  opensAt: '2026-11-28T19:58:55.000Z',
  deadlineAt: '2026-12-03T20:30:00.000Z',
};
const at = (iso) => new Date(iso);

// --- state: open / in / closed / none ---------------------------------------
check(optInBannerState({ now: at('2026-11-30T15:00:00.000Z'), nextOptIn: NIGHT1, optedIn: false }) === 'open',
  'window open + not opted in -> open');
check(optInBannerState({ now: at('2026-11-30T15:00:00.000Z'), nextOptIn: NIGHT1, optedIn: true }) === 'in',
  'opted in -> in');
check(optInBannerState({ now: at('2026-12-03T21:00:00.000Z'), nextOptIn: NIGHT1, optedIn: false }) === 'closed',
  'after the 3:30 PM deadline, before game time -> closed');
check(optInBannerState({ now: at('2026-12-03T21:00:00.000Z'), nextOptIn: NIGHT1, optedIn: true }) === 'in-closed',
  'opted in + past the deadline -> in-closed, while the night is upcoming');
check(optInBannerState({ now: at('2026-12-03T20:30:00.000Z'), nextOptIn: NIGHT1, optedIn: true }) === 'in',
  'opted in exactly at the deadline is still in, no closed line yet');
check(optInBannerState({ now: new Date(new Date('2026-12-03T20:30:00.000Z').getTime() + 1), nextOptIn: NIGHT1, optedIn: true }) === 'in-closed',
  'one millisecond past the deadline, opted in -> in-closed');
check(optInBannerState({ now: at('2026-12-03T20:30:00.000Z'), nextOptIn: NIGHT1, optedIn: false }) === 'open',
  'exactly at the deadline the window is still open');
check(optInBannerState({ now: new Date(new Date('2026-12-03T20:30:00.000Z').getTime() + 1), nextOptIn: NIGHT1, optedIn: false }) === 'closed',
  'one millisecond past the deadline -> closed');
check(optInBannerState({ now: at('2026-11-28T19:00:00.000Z'), nextOptIn: NIGHT1, optedIn: false }) === null,
  'before the window opens -> no banner');
check(optInBannerState({ now: at('2026-12-03T23:30:00.000Z'), nextOptIn: NIGHT1, optedIn: false }) === null,
  'once the night starts -> no banner');
check(optInBannerState({ now: at('2026-12-04T00:00:00.000Z'), nextOptIn: NIGHT1, optedIn: true }) === null,
  'after the night starts -> no banner even when opted in');
check(optInBannerState({ now: at('2026-11-30T15:00:00.000Z'), nextOptIn: null, optedIn: false }) === null,
  'no upcoming night -> no banner');

// --- markup ------------------------------------------------------------------
const openHtml = optInBannerHtml({ leagueId: 5, nextOptIn: NIGHT1, state: 'open' });
check(openHtml.includes('Opt-in is OPEN for Night 1 — Thursday, Dec 3, 6:30 PM'),
  'open banner headline, got: ' + openHtml);
check(openHtml.includes('Opt in by 3:30 PM Thursday'), 'open banner shows the 3:30 PM close');
check(openHtml.includes('href="#/league/5/game/9"'), 'open banner links to the Night 1 game day');
check(openHtml.includes('>Opt in now<'), 'open banner button reads "Opt in now"');
check(openHtml.includes('class="optin-banner"'), 'open banner uses the strong-green class');
check(!openHtml.includes('optin-league'), 'no league-name line on the league page banner');

// --- one-tap opt-in (Alan, 2026-12-10) --------------------------------------
const openBtnHtml = optInBannerHtml({ leagueId: 5, nextOptIn: NIGHT1, state: 'open', personId: 1 });
check(openBtnHtml.includes('<button class="btn optin-btn"'), 'open banner with an identified viewer renders a button, got: ' + openBtnHtml);
check(openBtnHtml.includes('data-optin-now'), 'button carries the opt-in hook');
check(openBtnHtml.includes('data-optin-league="5"'), 'button carries the league id');
check(openBtnHtml.includes('data-optin-session="9"'), 'button carries the session id');
check(openBtnHtml.includes('data-optin-person="1"'), 'button carries the viewer person id');
check(openBtnHtml.includes('>Opt in now<'), 'button still reads "Opt in now"');
check(!openBtnHtml.includes('href="#/league/5/game/9"'), 'button is not a link to the game day');
const openNoIdHtml = optInBannerHtml({ leagueId: 5, nextOptIn: NIGHT1, state: 'open', personId: null });
check(openNoIdHtml.includes('href="#/league/5/game/9"'), 'open banner without an identified viewer keeps the game day link');
check(openNoIdHtml.includes('>Opt in now<'), 'link still reads "Opt in now"');
const openUndefHtml = optInBannerHtml({ leagueId: 5, nextOptIn: NIGHT1, state: 'open' });
check(openUndefHtml.includes('href="#/league/5/game/9"'), 'open banner with no personId at all keeps the game day link');
const inBtnHtml = optInBannerHtml({ leagueId: 5, nextOptIn: NIGHT1, state: 'in', personId: 1 });
check(inBtnHtml.includes('>View game day<') && !inBtnHtml.includes('data-optin-now'),
  'in banner with an identified viewer is unchanged (View game day link, no opt-in button)');
const closedBtnHtml = optInBannerHtml({ leagueId: 5, nextOptIn: NIGHT1, state: 'closed', personId: 1 });
check(closedBtnHtml.includes('>View game day<') && !closedBtnHtml.includes('data-optin-now'),
  'closed banner with an identified viewer is unchanged (no opt-in button)');

const inHtml = optInBannerHtml({ leagueId: 5, nextOptIn: NIGHT1, state: 'in' });
check(inHtml.includes("You're in for Night 1 — see you Thursday at 6:30 PM"),
  'in banner headline, got: ' + inHtml);
check(inHtml.includes('>View game day<'), 'in banner button reads "View game day"');
check(inHtml.includes('class="optin-banner in"'), 'in banner uses the calm-green class');
check(!inHtml.includes('Opt-in closed'), 'in banner (before the deadline) carries no closed line');

const inClosedHtml = optInBannerHtml({ leagueId: 5, nextOptIn: NIGHT1, state: 'in-closed' });
check(inClosedHtml.includes("You're in for Night 1 — see you Thursday at 6:30 PM"),
  'in-closed banner keeps the You\'re in headline, got: ' + inClosedHtml);
check(inClosedHtml.includes('Opt-in closed — groups are set for Night 1'),
  'in-closed banner adds the Opt-in closed line');
check(inClosedHtml.includes('>View game day<'), 'in-closed banner button reads "View game day"');
check(inClosedHtml.includes('class="optin-banner in"'), 'in-closed banner keeps the calm-green class');

const closedHtml = optInBannerHtml({ leagueId: 5, nextOptIn: NIGHT1, state: 'closed' });
check(closedHtml.includes('Opt-in closed — groups are set for Night 1'),
  'closed banner headline, got: ' + closedHtml);
check(closedHtml.includes('class="optin-banner closed"'), 'closed banner uses the muted class');

const frontHtml = optInBannerHtml({ leagueId: 5, nextOptIn: NIGHT1, state: 'open', leagueName: "Test League Night's" });
check(frontHtml.includes("Test League Night's"), 'front-page card names the league');
check(frontHtml.includes('Opt-in is OPEN for Night 1'), 'front-page card carries the same reminder');

const frontInClosedHtml = optInBannerHtml({ leagueId: 5, nextOptIn: NIGHT1, state: 'in-closed', leagueName: "Test League Night's" });
check(frontInClosedHtml.includes("Test League Night's"), 'front-page in-closed card names the league');
check(frontInClosedHtml.includes('Opt-in closed — groups are set for Night 1'), 'front-page in-closed card carries the closed line');

// ---------- 2. real server helper nextOptInInfo ------------------------------
// (db/auth stubs are installed below, before any server module loads.)
const H = 3600 * 1000;
const D = 24 * H;
const nowRef = new Date('2026-11-30T15:00:00.000Z');
const mkLeague = () => ({ id: 5, created_at: new Date(nowRef.getTime() - 2 * D) });
const mkSession = (id, n, starts, extra = {}) => ({
  id, league_id: 5, session_number: n,
  date: new Date(starts).toISOString().slice(0, 10),
  starts_at: new Date(starts), status: 'upcoming', auto_filled: false,
  label: '', schedule_generated_at: null, ...extra,
});

// ---------- 3. real endpoints against a stub pool ----------------------------
// In-memory state. Dates are relative to the real now so the tests do not
// rot: Night 1 is 3 days out, Night 2 is 4 days out.
const nowMs = Date.now();
const dISO = (ms) => new Date(ms).toISOString().slice(0, 10);
const leagueRows = new Map([
  [5, {
    id: 5, name: "Test League Night's", type: 'Open', skill: 'Open', format: 'Coed Doubles',
    day: 'Saturday', time: '18:30', season: 'Winter 2026',
    start_date: '2026-12-03', stop_date: '2027-01-01',
    game_dates: [dISO(nowMs + 3 * D), dISO(nowMs + 4 * D), dISO(nowMs + 7 * D), dISO(nowMs + 10 * D), dISO(nowMs + 11 * D), dISO(nowMs + 18 * D), dISO(nowMs + 25 * D), dISO(nowMs + 32 * D)],
    location: 'YMCA, 601 26th Ave SE, Moultrie, GA 31768', max_players: 36, logo_color: 'purple',
    created_at: new Date(nowMs - 2 * D), deleted_at: null, player_count: 18, registration_open: true,
  }],
  [6, {
    id: 6, name: 'Finished League', type: 'Advanced', skill: '3.5-4.49', format: 'Coed Doubles',
    day: 'Monday', time: '18:30', season: 'Winter 2026',
    start_date: '2026-11-02', stop_date: '2026-12-21',
    game_dates: ['2026-11-02'], location: 'YMCA, 601 26th Ave SE, Moultrie, GA 31768',
    max_players: 36, logo_color: 'blue',
    created_at: new Date(nowMs - 30 * D), deleted_at: null, player_count: 5, registration_open: false,
  }],
  [7, {
    id: 7, name: 'Fillers Only League', type: 'Open', skill: 'Open', format: 'Coed Doubles',
    day: 'Saturday', time: '18:30', season: 'Winter 2026',
    start_date: '2026-12-03', stop_date: '2027-01-01',
    game_dates: ['2026-12-03', '2026-12-18', '2026-12-25', '2027-01-01'],
    location: 'YMCA, 601 26th Ave SE, Moultrie, GA 31768', max_players: 36, logo_color: 'purple',
    created_at: new Date(nowMs - 2 * D), deleted_at: null, player_count: 0, registration_open: true,
  }],
]);
const sessionRows = [
  { id: 9, league_id: 5, session_number: 1, date: new Date(nowMs + 3 * D), starts_at: new Date(nowMs + 3 * D), status: 'upcoming', auto_filled: false, label: 'Thursday Night', schedule_generated_at: null },
  { id: 10, league_id: 5, session_number: 2, date: new Date(nowMs + 4 * D), starts_at: new Date(nowMs + 4 * D), status: 'upcoming', auto_filled: false, label: 'Friday Night', schedule_generated_at: null },
  { id: 11, league_id: 5, session_number: 3, date: new Date(nowMs + 7 * D), starts_at: new Date(nowMs + 7 * D), status: 'upcoming', auto_filled: false, label: 'Monday Night', schedule_generated_at: null },
  { id: 12, league_id: 5, session_number: 6, date: new Date(nowMs + 18 * D), starts_at: new Date(nowMs + 18 * D), status: 'upcoming', auto_filled: true, label: 'Friday Night', schedule_generated_at: null },
  { id: 13, league_id: 5, session_number: 7, date: new Date(nowMs + 25 * D), starts_at: new Date(nowMs + 25 * D), status: 'upcoming', auto_filled: true, label: 'Friday Night', schedule_generated_at: null },
  { id: 20, league_id: 6, session_number: 1, date: new Date(nowMs - 7 * D), starts_at: new Date(nowMs - 7 * D), status: 'completed', auto_filled: false, label: 'Monday Night', schedule_generated_at: new Date(nowMs - 7 * D) },
  { id: 30, league_id: 7, session_number: 6, date: new Date(nowMs + 3 * D), starts_at: new Date(nowMs + 3 * D), status: 'upcoming', auto_filled: true, label: 'Thursday Night', schedule_generated_at: null },
];
// Alan (person 1) is opted in to Night 1; Kari (person 2) is not.
const sessionPlayers = [{ session_id: 9, person_id: 1, opted_in: true }];
const leagueSettings = new Map([[5, { registration_open: true }], [6, { registration_open: false }], [7, { registration_open: true }]]);

function norm(text) {
  return String(text).replace(/\s+/g, ' ').trim();
}
function checkPlaceholders(sql, params) {
  const max = Math.max(0, ...(sql.match(/\$\d+/g) || []).map((m) => +m.slice(1)));
  assert.strictEqual(params.length, max,
    `placeholder mismatch (${params.length} params, SQL uses $${max}): ${sql}`);
}
const pool = {
  async query(text, params = []) {
    const sql = norm(text);
    checkPlaceholders(sql, params);
    if (sql.startsWith('SELECT l.*, COALESCE')) {
      return { rows: [...leagueRows.values()], rowCount: leagueRows.size };
    }
    if (sql === 'SELECT league_id, date FROM sessions WHERE auto_filled = TRUE') {
      return { rows: sessionRows.filter((s) => s.auto_filled).map((s) => ({ league_id: s.league_id, date: s.date })), rowCount: sessionRows.filter((s) => s.auto_filled).length };
    }
    if (sql.startsWith('SELECT s.* FROM sessions s JOIN leagues')) {
      return { rows: [...sessionRows], rowCount: sessionRows.length };
    }
    if (sql === 'SELECT session_id FROM session_players WHERE person_id = $1 AND opted_in = TRUE AND session_id = ANY($2)') {
      const found = sessionPlayers.filter((sp) => sp.person_id === +params[0] && sp.opted_in && params[1].includes(sp.session_id));
      return { rows: found.map((sp) => ({ session_id: sp.session_id })), rowCount: found.length };
    }
    if (sql === 'SELECT * FROM leagues WHERE id = $1 AND deleted_at IS NULL') {
      const l = leagueRows.get(+params[0]);
      return { rows: l ? [l] : [], rowCount: l ? 1 : 0 };
    }
    if (sql === 'SELECT * FROM sessions WHERE league_id = $1 ORDER BY date ASC, session_number ASC') {
      const found = sessionRows.filter((s) => s.league_id === +params[0])
        .sort((a, b) => a.date - b.date || a.session_number - b.session_number);
      return { rows: found, rowCount: found.length };
    }
    if (sql === 'SELECT COUNT(*)::int AS n FROM player_leagues WHERE league_id = $1') {
      return { rows: [{ n: 0 }], rowCount: 1 };
    }
    if (sql === 'SELECT registration_open FROM league_settings WHERE league_id = $1') {
      const s = leagueSettings.get(+params[0]);
      return { rows: s ? [s] : [], rowCount: s ? 1 : 0 };
    }
    if (sql === 'SELECT 1 FROM session_players WHERE session_id = $1 AND person_id = $2 AND opted_in = TRUE') {
      const found = sessionPlayers.filter((sp) => sp.session_id === +params[0] && sp.person_id === +params[1] && sp.opted_in);
      return { rows: found, rowCount: found.length };
    }
    if (sql === 'SELECT * FROM session_announcements WHERE session_id = ANY($1)') {
      // Announcement banner (migration 031): this suite's world has no
      // announcements set, so the landing page never carries one.
      return { rows: [], rowCount: 0 };
    }
    throw new Error('unhandled SQL in stub pool: ' + sql);
  },
};
const dbPath = require.resolve('../server/db');
require.cache[dbPath] = { exports: { pool } };
const authPath = require.resolve('../server/lib/auth');
const realAuth = require(authPath);
require.cache[authPath] = {
  exports: { ...realAuth, requireAdmin: (req, res, next) => next(), isAdmin: async () => true },
};

const { nextOptInInfo } = require('../server/lib/league');

// --- server helper: filler weeks never count --------------------------------
{
  const league = mkLeague();
  const s1 = mkSession(9, 1, nowRef.getTime() + 3 * D);
  const s2 = mkSession(10, 2, nowRef.getTime() + 4 * D);
  const n = nextOptInInfo([s1, s2], league, nowRef);
  check(n && n.sessionId === 9 && n.sessionNumber === 1, 'nextOptInInfo picks the first upcoming night');
  check(new Date(n.deadlineAt).getTime() === new Date(s1.starts_at).getTime() - 3 * H,
    'deadline is 3 hours before game time');
  check(new Date(n.opensAt).getTime() === league.created_at.getTime(),
    'Night 1 opens when the league was created');
  check(new Date(n.startsAt).getTime() === new Date(s1.starts_at).getTime(), 'startsAt carried through');

  const filler = mkSession(8, 0, nowRef.getTime() + 2 * D, { auto_filled: true });
  const n2 = nextOptInInfo([filler, s1, s2], league, nowRef);
  check(n2 && n2.sessionId === 9, 'an auto-filled week before Night 1 is ignored');
  check(new Date(n2.opensAt).getTime() === new Date(filler.starts_at).getTime() + H,
    'opensAt follows the previous session in the full list, filler included');

  const done = mkSession(7, 0, nowRef.getTime() - 7 * D, { status: 'completed' });
  const n3 = nextOptInInfo([done, s1, s2], league, nowRef);
  check(n3 && n3.sessionId === 9, 'a completed week is skipped');
  check(new Date(n3.opensAt).getTime() === new Date(done.starts_at).getTime() + H,
    'opensAt is 1 hour after the previous session starts');

  const live = mkSession(9, 1, nowRef.getTime() - H, { status: 'in_progress' });
  const n4 = nextOptInInfo([live, s2], league, nowRef);
  check(n4 && n4.sessionId === 10, 'a night in progress is skipped for the next one');
  check(nextOptInInfo([done], league, nowRef) === null, 'all completed -> null');
  check(nextOptInInfo([filler], league, nowRef) === null, 'only fillers upcoming -> null');
  check(nextOptInInfo([live], league, nowRef) === null, 'only a night in progress -> null');
  check(nextOptInInfo([], league, nowRef) === null, 'no sessions -> null');
}

// ---- app -------------------------------------------------------------------
const app = express();
app.use(express.json());
app.use('/api', require('../server/routes/api'));

let server;
async function req(path) {
  const res = await fetch(`http://127.0.0.1:${server.address().port}${path}`);
  const data = await res.json().catch(() => ({}));
  return { status: res.status, body: data };
}

(async () => {
  server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.on('listening', r));

  // --- list endpoint carries the next opt-in window -------------------------
  let r = await req('/api/leagues');
  check(r.status === 200, 'GET /api/leagues is 200, got ' + r.status);
  const l5 = r.body.leagues.find((l) => l.id === 5);
  check(l5 && l5.nextOptIn && l5.nextOptIn.sessionId === 9, 'list: league 5 nextOptIn is Night 1');
  check(l5.nextOptIn.sessionNumber === 1, 'list: sessionNumber 1');
  check(new Date(l5.nextOptIn.deadlineAt).getTime() === new Date(l5.nextOptIn.startsAt).getTime() - 3 * H,
    'list: deadline is 3 hours before game time');
  check(l5.optedIn === false, 'list: no viewer -> optedIn false');
  check(!l5.game_dates.includes(dISO(nowMs + 18 * D)) && !l5.game_dates.includes(dISO(nowMs + 25 * D)),
    'list: filler dates stay hidden from game_dates');
  const l6 = r.body.leagues.find((l) => l.id === 6);
  check(l6 && l6.nextOptIn === null, 'list: finished league has no nextOptIn');
  const l7 = r.body.leagues.find((l) => l.id === 7);
  check(l7 && l7.nextOptIn === null, 'list: fillers-only league has no nextOptIn');

  r = await req('/api/leagues?personId=1');
  check(r.body.leagues.find((l) => l.id === 5).optedIn === true,
    'list: opted-in viewer reads optedIn true');
  r = await req('/api/leagues?personId=2');
  check(r.body.leagues.find((l) => l.id === 5).optedIn === false,
    'list: viewer who has not opted in reads optedIn false');

  // --- detail endpoint --------------------------------------------------------
  r = await req('/api/leagues/5');
  check(r.status === 200, 'GET /api/leagues/5 is 200, got ' + r.status);
  check(r.body.nextOptIn && r.body.nextOptIn.sessionId === 9, 'detail: nextOptIn is Night 1');
  check(r.body.optedIn === false, 'detail: no viewer -> optedIn false');
  r = await req('/api/leagues/5?personId=1');
  check(r.body.optedIn === true, 'detail: opted-in viewer reads optedIn true');
  r = await req('/api/leagues/5?personId=2');
  check(r.body.optedIn === false, 'detail: viewer who has not opted in reads optedIn false');
  r = await req('/api/leagues/6');
  check(r.body.nextOptIn === null, 'detail: finished league has no nextOptIn');
  r = await req('/api/leagues/7');
  check(r.body.nextOptIn === null, 'detail: fillers-only league has no nextOptIn');
  r = await req('/api/leagues/999');
  check(r.status === 404, 'detail: unknown league is 404, got ' + r.status);

  // --- static pins: placement + styling ---------------------------------------
  check(appJs.includes('${bannerHtml}\n      ${regState.open'),
    'league page: banner sits under the Next Game Day line, above the Registration card');
  check(appJs.includes("api(`/api/leagues/${leagueId}${id ? `?personId=${id.personId}` : ''}`)"),
    'league page: detail fetch carries the viewer personId for optedIn');
  check(appJs.includes('${slotCards}\n      <div id="myLeagueCards">'),
    'front page: reminder cards sit above the league cards');
  check(appJs.includes('api(`/api/leagues?personId=${id.personId}`)'),
    'front page: leagues fetch carries the viewer personId for optedIn');
  check(appJs.includes("if (!st || st === 'closed') return '';"),
    'front page: the closed state stays on the league page only');
  const css = fs.readFileSync(require.resolve('../public/styles.css'), 'utf8');
  check(css.includes('.optin-banner {'), 'styles: .optin-banner exists');
  check(css.includes('.optin-banner.in {'), 'styles: .optin-banner.in exists');
  check(css.includes('.optin-banner.closed {'), 'styles: .optin-banner.closed exists');
  check(css.includes('border: 3px solid #f0b429'), 'styles: banner carries the gold accent');
  check(css.includes('.optin-banner .optin-btn { background: #f0b429;'),
    'styles: banner button is gold');

  // --- one-tap opt-in wiring (Alan, 2026-12-10) ---------------------------
  check(appJs.includes('personId: id ? id.personId : null'),
    'league page: banner gets the viewer personId for the one-tap button');
  check(appJs.includes('landingSlotCard(l, new Date(), id.personId)'),
    'front page: slot cards get the viewer personId for the one-tap button');
  check(appJs.includes("post(`/api/leagues/${lid}/sessions/${sid}/opt-in`, { personId: pid })"),
    'banner button posts the same self opt-in the game day page uses');
  check(appJs.includes("ob.textContent = 'Opting in…'"),
    'button shows it is working while the opt-in posts');
  check(appJs.includes("ob.textContent = 'Opt in now'"),
    'button comes back on failure so it can be retried');

  server.close();
  console.log(`test-opt-in-banner: ${count} assertions passed`);
})().catch((e) => {
  console.error(e);
  try { server && server.close(); } catch { /* ignore */ }
  process.exit(1);
});
