'use strict';
// Per-night start time (Alan, 2026-12-09): "can you make it to where i
// can go in and reset each day for a different time". The app had only ONE
// start time per league — the edit form's Time field moved ALL upcoming
// nights. Now each night can be set on its own (Admin → Game day tools →
// Game day tab → Start time), e.g. Saturday at 9:00 AM while Thu/Fri stay
// 6:30 PM.
//
// Rules pinned here:
//  - PATCH /admin/leagues/:id/sessions/:sid/time sets ONE session's
//    starts_at; only that night changes. The opt-in deadline (3 hours
//    before starts_at) follows the new time.
//  - A custom time is tracked by comparison, no migration: a session
//    whose starts_at time-of-day differs from the league time was set
//    per-night.
//  - A league-wide time change (edit form) only moves nights still on
//    the OLD league time; a custom-time night stays put.
//  - A move keeps each night's own time-of-day on its new date (moved
//    night and every later night that shifts with it).
//  - Rejections: completed night, night with scored matches, a time
//    already past, bad time format — all change nothing.
// Stubs ../db + ../lib/auth before the routers load, then exercises the
// real endpoints against an in-memory pool, modeled on
// scripts/test-move-game-day.js.
// Run: node scripts/test-session-time.js
const assert = require('assert');
const express = require('express');
const fs = require('fs');
const { zonedToUtc, timeOfDay, TZ } = require('../server/lib/time');
const { optInWindow } = require('../server/lib/league');

// ---- dates relative to now (never stale) -----------------------------------
const todayStr = new Date().toLocaleDateString('en-CA', { timeZone: TZ });
function addDays(dateStr, n) {
  const d = new Date(dateStr + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
const T = todayStr;
const weekdayOf = (dateStr) => new Date(dateStr + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: TZ, weekday: 'long' });

// ---- in-memory state -------------------------------------------------------
const leagues = new Map();
const sessions = [];
const matches = [];
const sessionPlayers = [];
const announcements = new Map();
let nextSessionId = 200;
let nextMatchId = 2000;

function makeLeague(id, firstDate, { completed = [], firstTime = '18:30' } = {}) {
  leagues.set(id, {
    id,
    name: `Time Test League ${id}`,
    time: firstTime,
    start_date: firstDate,
    stop_date: addDays(firstDate, 49),
    game_dates: Array.from({ length: 8 }, (_, i) => addDays(firstDate, i * 7)),
    deleted_at: null,
    created_at: new Date().toISOString(),
  });
  const ids = [];
  for (let i = 0; i < 8; i++) {
    const date = addDays(firstDate, i * 7);
    const s = {
      id: nextSessionId++,
      league_id: id,
      session_number: i + 1,
      date,
      starts_at: zonedToUtc(date, firstTime).toISOString(),
      label: 'Night',
      status: completed.includes(i + 1) ? 'completed' : 'upcoming',
      auto_filled: i + 1 >= 7,
      schedule_generated_at: null,
    };
    sessions.push(s);
    ids.push(s.id);
  }
  return ids;
}

// League 20: time-endpoint happy path + rejections (all upcoming).
const L20 = makeLeague(20, addDays(T, 6));
// League 21: Night 2 has a scored match — time change must fail.
const L21 = makeLeague(21, addDays(T, -8), { completed: [1] });
const l21s2 = sessions.find((s) => s.id === L21[1]);
l21s2.date = addDays(T, -1);
l21s2.starts_at = zonedToUtc(l21s2.date, '18:30').toISOString();
matches.push({ id: nextMatchId++, session_id: l21s2.id, kind: 'match', score1: 15, score2: 11, court: 1, round: 1 });
// League 22: Night 1 completed — time change must fail.
const L22 = makeLeague(22, addDays(T, -8), { completed: [1] });
// League 23: Night 1 is TODAY, started 6:00 AM, in_progress, unscored —
// a later time today is allowed, an earlier one is past.
const L23 = makeLeague(23, T);
const l23s1 = sessions.find((s) => s.id === L23[0]);
l23s1.starts_at = zonedToUtc(T, '06:00').toISOString();
// League 24: league-wide time change — Night 5 gets a custom 9:00 AM
// first, then the league time moves to 19:00.
const L24 = makeLeague(24, addDays(T, 6));
// League 25: move preserves custom times — Night 3 at 9:00 AM, Night 4
// at 10:00 AM, the rest on the 18:30 league time.
const L25 = makeLeague(25, addDays(T, 6));

// ---- stubbed db + auth -----------------------------------------------------
function norm(text) {
  return String(text).replace(/\s+/g, ' ').trim();
}
function checkPlaceholders(sql, params) {
  const max = Math.max(0, ...(sql.match(/\$\d+/g) || []).map((m) => +m.slice(1)));
  assert.strictEqual(
    params.length, max,
    `placeholder mismatch (${params.length} params, SQL uses $${max}): ${sql}`
  );
}
const pool = {
  async query(text, params = []) {
    const sql = norm(text);
    checkPlaceholders(sql, params);

    if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') return { rows: [], rowCount: 0 };
    if (sql === 'SELECT * FROM leagues WHERE id = $1 AND deleted_at IS NULL') {
      // Return a COPY: real pg rows are separate copies per query, so an
      // UPDATE later in the same handler must not mutate a row the
      // handler already fetched (the edit handler reads the OLD league
      // time after updating the row — aliasing would make it see the
      // new time and skip every session).
      const l = leagues.get(+params[0]);
      return { rows: l ? [{ ...l }] : [], rowCount: l ? 1 : 0 };
    }
    if (sql === 'SELECT * FROM sessions WHERE id = $1 AND league_id = $2') {
      const found = sessions.find((s) => s.id === +params[0] && s.league_id === +params[1]);
      return { rows: found ? [found] : [], rowCount: found ? 1 : 0 };
    }
    if (sql === 'SELECT * FROM sessions WHERE league_id = $1 ORDER BY date ASC, session_number ASC') {
      const rows = sessions
        .filter((s) => s.league_id === +params[0])
        .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.session_number - b.session_number));
      return { rows, rowCount: rows.length };
    }
    if (sql === 'SELECT * FROM matches WHERE session_id = $1 ORDER BY court ASC, round ASC, id ASC') {
      const rows = matches
        .filter((m) => m.session_id === +params[0])
        .sort((a, b) => (a.court - b.court) || (a.round - b.round) || (a.id - b.id));
      return { rows, rowCount: rows.length };
    }
    if (sql === 'UPDATE sessions SET starts_at = $1 WHERE id = $2') {
      const idx = sessions.findIndex((s) => s.id === +params[1]);
      if (idx >= 0) sessions[idx] = { ...sessions[idx], starts_at: params[0] };
      return { rows: [], rowCount: idx >= 0 ? 1 : 0 };
    }
    if (sql === 'UPDATE sessions SET date = $1, starts_at = $2, label = $3 WHERE id = $4') {
      const idx = sessions.findIndex((s) => s.id === +params[3]);
      if (idx >= 0) {
        sessions[idx] = { ...sessions[idx], date: params[0], starts_at: params[1], label: params[2] };
      }
      return { rows: [], rowCount: idx >= 0 ? 1 : 0 };
    }
    if (sql === 'UPDATE leagues SET stop_date = $1 WHERE id = $2') {
      const l = leagues.get(+params[1]);
      if (l) l.stop_date = params[0];
      return { rows: [], rowCount: l ? 1 : 0 };
    }
    if (sql === 'UPDATE leagues SET game_dates = $1 WHERE id = $2') {
      const l = leagues.get(+params[1]);
      if (l) l.game_dates = params[0];
      return { rows: [], rowCount: l ? 1 : 0 };
    }
    if (sql === 'UPDATE leagues SET time = $1 WHERE id = $2') {
      const l = leagues.get(+params[1]);
      if (l) l.time = params[0];
      return { rows: [], rowCount: l ? 1 : 0 };
    }
    if (sql === 'SELECT id, starts_at FROM sessions WHERE league_id = $1 AND status = \'upcoming\' AND starts_at > now() ORDER BY starts_at ASC') {
      const now = new Date();
      const rows = sessions
        .filter((s) => s.league_id === +params[0] && s.status === 'upcoming' && new Date(s.starts_at) > now)
        .sort((a, b) => (a.starts_at < b.starts_at ? -1 : 1))
        .map((s) => ({ id: s.id, starts_at: s.starts_at }));
      return { rows, rowCount: rows.length };
    }
    if (sql === 'DELETE FROM session_players WHERE session_id = ANY($1)') {
      const ids = new Set(params[0] || []);
      const before = sessionPlayers.length;
      for (let i = sessionPlayers.length - 1; i >= 0; i--) {
        if (ids.has(sessionPlayers[i].session_id)) sessionPlayers.splice(i, 1);
      }
      return { rows: [], rowCount: before - sessionPlayers.length };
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
  exports: {
    ...realAuth,
    requireAdmin: (req, res, next) => next(),
    isAdmin: async () => true,
  },
};

// ---- app -------------------------------------------------------------------
const app = express();
app.use(express.json());
app.use('/api', require('../server/routes/api'));
app.use('/api', require('../server/routes/people'));

let server;
let count = 0;
function check(cond, label) {
  count++;
  assert.ok(cond, label);
}
async function req(method, path, body) {
  const res = await fetch(`http://127.0.0.1:${server.address().port}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, body: data };
}
const sessionByNumber = (leagueId, n) =>
  sessions.find((s) => s.league_id === leagueId && s.session_number === n);
const sessionStarts = (leagueId) =>
  sessions.filter((s) => s.league_id === leagueId).sort((a, b) => a.session_number - b.session_number)
    .map((s) => timeOfDay(new Date(s.starts_at)));

(async () => {
  server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.on('listening', r));

  // --- (a) set ONE night's time: only that night changes -------------------
  // League 20 Night 5 (a Saturday in the fixture) to 9:00 AM.
  const l20n5date = sessionByNumber(20, 5).date;
  let r = await req('PATCH', `/api/admin/leagues/20/sessions/${L20[4]}/time`, { time: '09:00' });
  check(r.status === 200, 'set Night 5 to 09:00 is 200, got ' + r.status + ' ' + JSON.stringify(r.body));
  check(r.body.session && r.body.session.session_number === 5, 'response names Session 5, got ' + JSON.stringify(r.body.session));
  check(r.body.session.date === l20n5date, 'the date does not move, got ' + r.body.session.date);
  check(new Date(r.body.session.starts_at).toISOString() === zonedToUtc(l20n5date, '09:00').toISOString(),
    'starts_at is 09:00 on the same date, got ' + r.body.session.starts_at);
  check(r.body.session.status === 'upcoming', 'the night stays upcoming, got ' + r.body.session.status);
  check(JSON.stringify(sessionStarts(20)) === JSON.stringify(['18:30', '18:30', '18:30', '18:30', '09:00', '18:30', '18:30', '18:30']),
    'only Night 5 changed; the other seven nights stay 18:30, got ' + JSON.stringify(sessionStarts(20)));
  check(timeOfDay(new Date(sessionByNumber(20, 5).starts_at)) === '09:00',
    'the custom time is visible as a time-of-day different from the league time');

  // --- (a2) the opt-in deadline follows the new time -----------------------
  // Deadline is 3 hours before starts_at: 9:00 AM start -> 6:00 AM deadline.
  const win = optInWindow(sessionByNumber(20, 5), sessionByNumber(20, 4), leagues.get(20));
  check(win.deadlineAt.toISOString() === zonedToUtc(l20n5date, '06:00').toISOString(),
    'deadline for a 09:00 start is 06:00 the same day, got ' + win.deadlineAt.toISOString());
  const winPlain = optInWindow(sessionByNumber(20, 1), null, leagues.get(20));
  check(winPlain.deadlineAt.toISOString() === zonedToUtc(sessionByNumber(20, 1).date, '15:30').toISOString(),
    'an uncustomized 18:30 night keeps its 15:30 deadline, got ' + winPlain.deadlineAt.toISOString());

  // --- (a3) setting it back to the league time un-customizes it ------------
  r = await req('PATCH', `/api/admin/leagues/20/sessions/${L20[4]}/time`, { time: '18:30' });
  check(r.status === 200, 'set Night 5 back to 18:30 is 200, got ' + r.status);
  check(JSON.stringify(sessionStarts(20)) === JSON.stringify(['18:30', '18:30', '18:30', '18:30', '18:30', '18:30', '18:30', '18:30']),
    'back on the league time, no night is custom, got ' + JSON.stringify(sessionStarts(20)));

  // --- (b) rejections change nothing ----------------------------------------
  // Completed night.
  const l22n1 = sessionByNumber(22, 1).starts_at;
  r = await req('PATCH', `/api/admin/leagues/22/sessions/${L22[0]}/time`, { time: '09:00' });
  check(r.status === 409, 'completed night time change is 409, got ' + r.status + ' ' + JSON.stringify(r.body));
  check(/finished/i.test(r.body.error || ''), 'completed error says finished, got ' + JSON.stringify(r.body.error));
  check(sessionByNumber(22, 1).starts_at === l22n1, 'rejected completed change moves nothing');
  // Night with a scored match.
  const l21n2 = sessionByNumber(21, 2).starts_at;
  r = await req('PATCH', `/api/admin/leagues/21/sessions/${L21[1]}/time`, { time: '09:00' });
  check(r.status === 409, 'scored night time change is 409, got ' + r.status + ' ' + JSON.stringify(r.body));
  check(/scores/i.test(r.body.error || ''), 'scored error names the scores, got ' + JSON.stringify(r.body.error));
  check(sessionByNumber(21, 2).starts_at === l21n2, 'rejected scored change moves nothing');
  // Bad time format.
  const l20n1 = sessionByNumber(20, 1).starts_at;
  r = await req('PATCH', `/api/admin/leagues/20/sessions/${L20[0]}/time`, { time: '9am' });
  check(r.status === 400, 'bad time format is 400, got ' + r.status + ' ' + JSON.stringify(r.body));
  check(sessionByNumber(20, 1).starts_at === l20n1, 'bad-format change moves nothing');
  r = await req('PATCH', `/api/admin/leagues/20/sessions/${L20[0]}/time`, { time: '25:00' });
  check(r.status === 400, '25:00 is 400, got ' + r.status + ' ' + JSON.stringify(r.body));
  check(sessionByNumber(20, 1).starts_at === l20n1, 'out-of-range change moves nothing');
  // Missing session / league.
  r = await req('PATCH', '/api/admin/leagues/20/sessions/99999/time', { time: '09:00' });
  check(r.status === 404, 'unknown session is 404, got ' + r.status);
  r = await req('PATCH', '/api/admin/leagues/999/sessions/1/time', { time: '09:00' });
  check(r.status === 404, 'unknown league is 404, got ' + r.status);

  // --- (b2) an in_progress unscored night can change to a LATER time today --
  // League 23 Night 1 started 6:00 AM today, no scores. 23:30 today is
  // still ahead on any run before then; 00:30 today is already past.
  r = await req('PATCH', `/api/admin/leagues/23/sessions/${L23[0]}/time`, { time: '23:30' });
  check(r.status === 200, 'in_progress unscored night to a later time today is 200, got ' + r.status + ' ' + JSON.stringify(r.body));
  check(new Date(r.body.session.starts_at).toISOString() === zonedToUtc(T, '23:30').toISOString(),
    'the night now starts 23:30 today, got ' + r.body.session.starts_at);
  r = await req('PATCH', `/api/admin/leagues/23/sessions/${L23[0]}/time`, { time: '00:30' });
  check(r.status === 400, 'a time already past today is 400, got ' + r.status + ' ' + JSON.stringify(r.body));
  check(/past/i.test(r.body.error || ''), 'past-time error says past, got ' + JSON.stringify(r.body.error));
  check(new Date(sessionByNumber(23, 1).starts_at).toISOString() === zonedToUtc(T, '23:30').toISOString(),
    'rejected past change leaves the 23:30 start alone');

  // --- (c) a league-wide time change skips custom-time nights ---------------
  // League 24: Night 5 to 09:00 first, then the league time to 19:00.
  r = await req('PATCH', `/api/admin/leagues/24/sessions/${L24[4]}/time`, { time: '09:00' });
  check(r.status === 200, 'League 24 Night 5 to 09:00 is 200, got ' + r.status);
  const l24n5date = sessionByNumber(24, 5).date;
  r = await req('PATCH', '/api/admin/leagues/24', { time: '19:00' });
  check(r.status === 200, 'league time change to 19:00 is 200, got ' + r.status + ' ' + JSON.stringify(r.body));
  check(r.body.league && r.body.league.time === '19:00', 'the league row itself moves to 19:00, got ' + JSON.stringify(r.body.league && r.body.league.time));
  check(JSON.stringify(sessionStarts(24)) === JSON.stringify(['19:00', '19:00', '19:00', '19:00', '09:00', '19:00', '19:00', '19:00']),
    'league-wide change moves every night except the custom 09:00 one, got ' + JSON.stringify(sessionStarts(24)));
  check(new Date(sessionByNumber(24, 5).starts_at).toISOString() === zonedToUtc(l24n5date, '09:00').toISOString(),
    'the custom night keeps 09:00 on its own date, got ' + sessionByNumber(24, 5).starts_at);
  // And a second league-wide change still skips it.
  r = await req('PATCH', '/api/admin/leagues/24', { time: '20:00' });
  check(r.status === 200, 'second league time change is 200, got ' + r.status);
  check(JSON.stringify(sessionStarts(24)) === JSON.stringify(['20:00', '20:00', '20:00', '20:00', '09:00', '20:00', '20:00', '20:00']),
    'the custom night survives a second league-wide change too, got ' + JSON.stringify(sessionStarts(24)));

  // --- (d) a move keeps each night's own time-of-day ------------------------
  // League 25: Night 3 to 09:00, Night 4 to 10:00, then move Night 2 +7 days.
  r = await req('PATCH', `/api/admin/leagues/25/sessions/${L25[2]}/time`, { time: '09:00' });
  check(r.status === 200, 'League 25 Night 3 to 09:00 is 200, got ' + r.status);
  r = await req('PATCH', `/api/admin/leagues/25/sessions/${L25[3]}/time`, { time: '10:00' });
  check(r.status === 200, 'League 25 Night 4 to 10:00 is 200, got ' + r.status);
  const before25 = sessions.filter((s) => s.league_id === 25).sort((a, b) => a.session_number - b.session_number).map((s) => s.date);
  r = await req('PATCH', `/api/admin/leagues/25/sessions/${L25[1]}/date`, { gameDate: addDays(before25[1], 7) });
  check(r.status === 200, 'League 25 move succeeds, got ' + r.status + ' ' + JSON.stringify(r.body));
  const after25 = sessions.filter((s) => s.league_id === 25).sort((a, b) => a.session_number - b.session_number);
  check(JSON.stringify(after25.map((s) => s.date)) === JSON.stringify([before25[0], ...before25.slice(1).map((d) => addDays(d, 7))]),
    'move still shifts Night 2 and every later night by 7 days, got ' + JSON.stringify(after25.map((s) => s.date)));
  check(JSON.stringify(sessionStarts(25)) === JSON.stringify(['18:30', '18:30', '09:00', '10:00', '18:30', '18:30', '18:30', '18:30']),
    'the move keeps every night\'s own time-of-day on its new date, got ' + JSON.stringify(sessionStarts(25)));
  check(new Date(sessionByNumber(25, 3).starts_at).toISOString() === zonedToUtc(after25[2].date, '09:00').toISOString(),
    'Night 3 is 09:00 on its new date, got ' + sessionByNumber(25, 3).starts_at);
  // The auto-set announcement for the moved night (18:30) still says 6:30 PM.
  const ann25n2 = announcements.get(L25[1]);
  check(!!ann25n2 && ann25n2.details.includes('Same time, 6:30 PM'),
    'moved 18:30 night announcement still says 6:30 PM, got ' + JSON.stringify(ann25n2 && ann25n2.details));

  // --- (d2) moving a CUSTOM-time night says its real time in the banner -----
  // Move League 25 Night 3 (09:00) +7 days: the auto-set announcement must
  // say 9:00 AM, not the template's 6:30 PM.
  const n3date = sessionByNumber(25, 3).date;
  r = await req('PATCH', `/api/admin/leagues/25/sessions/${L25[2]}/date`, { gameDate: addDays(n3date, 7) });
  check(r.status === 200, 'moving the custom-time Night 3 succeeds, got ' + r.status + ' ' + JSON.stringify(r.body));
  check(timeOfDay(new Date(sessionByNumber(25, 3).starts_at)) === '09:00',
    'the custom-time night keeps 09:00 after its own move, got ' + timeOfDay(new Date(sessionByNumber(25, 3).starts_at)));
  check(timeOfDay(new Date(sessionByNumber(25, 4).starts_at)) === '10:00',
    'the later custom-time night (Night 4, 10:00) keeps its time when it shifts, got ' + timeOfDay(new Date(sessionByNumber(25, 4).starts_at)));
  const ann25n3 = announcements.get(L25[2]);
  check(!!ann25n3, 'the moved custom-time night gets an announcement auto-set');
  check(ann25n3.headline === `📅 Night 3 has moved to ${weekdayOf(addDays(n3date, 7))}`,
    'auto-set headline for Night 3 uses the new weekday, got ' + ann25n3.headline);
  check(ann25n3.details.includes('Same time, 9:00 AM') && !ann25n3.details.includes('6:30 PM'),
    'auto-set details say the night\'s real 9:00 AM time, got ' + JSON.stringify(ann25n3.details));

  server.close();

  // --- server: the guard pins the new rules -----------------------------------
  const apiJs = fs.readFileSync(require.resolve('../server/routes/api.js'), 'utf8');
  check(apiJs.includes("router.patch('/admin/leagues/:id/sessions/:sid/time'"),
    'server has the per-night time endpoint');
  check(apiJs.includes("This game day is already finished and can\\'t change time."),
    'server rejects a completed night time change with the finished message');
  check(apiJs.includes("This night already has scores and can\\'t change time."),
    'server rejects a scored night time change with the scores message');
  check(apiJs.includes("UPDATE sessions SET starts_at = $1 WHERE id = $2"),
    'server sets one session starts_at for the time endpoint');
  check(apiJs.includes('zonedToUtc(d, timeOfDay(new Date(s.starts_at)))'),
    'server move keeps each night\'s own time-of-day instead of the league time');
  check(apiJs.includes('fmtTime(new Date(session.starts_at))'),
    'server passes the moved night\'s real time to the auto-set announcement');
  const peopleJs = fs.readFileSync(require.resolve('../server/routes/people.js'), 'utf8');
  check(peopleJs.includes("if (timeOfDay(new Date(s.starts_at)) !== oldTime) continue;"),
    'league-wide time change skips nights whose time-of-day differs from the old league time');
  const timeJs = fs.readFileSync(require.resolve('../server/lib/time.js'), 'utf8');
  check(timeJs.includes('function timeOfDay('),
    'time lib has the timeOfDay helper');
  const leagueJs = fs.readFileSync(require.resolve('../server/lib/league.js'), 'utf8');
  check(leagueJs.includes('const deadlineAt = addHours(startsAt, -3);'),
    'the opt-in deadline is 3 hours before starts_at, so it follows a custom time');
  const annJs = fs.readFileSync(require.resolve('../server/lib/announcement.js'), 'utf8');
  check(annJs.includes("t.details.replace('6:30 PM', timeText)"),
    'moved announcement swaps in the night\'s real time instead of the hardcoded 6:30 PM');

  // --- client: the Start time control lives in Game day tools -----------------
  const appJs = fs.readFileSync(require.resolve('../public/app.js'), 'utf8');
  check(appJs.includes('function timeInputValue(iso)'),
    'client has the timeInputValue helper for the time input');
  check(appJs.includes('<h3>Start time</h3>'),
    'Game day tab has a Start time section');
  check(appJs.includes('<select id="gt-time"'),
    'Start time section has a time dropdown (not a native time input)');
  check(appJs.includes('timeSelectOptions(timeInputValue(toolsSession.starts_at))'),
    'the dropdown is built from the night\'s current time');
  check(appJs.includes('<button class="btn" id="gt-time-set"'),
    'Start time section has a Set start time button');
  check(appJs.includes("`/api/admin/leagues/${league.id}/sessions/${sid()}/time`"),
    'Set start time calls the per-night time endpoint for the picked game day');
  check(appJs.includes('Opt-in closes 3 hours before.'),
    'the confirmation tells Alan the opt-in deadline moves with the new time');
  check(appJs.includes("A finished night\\'s time can\\'t change."),
    'the control is disabled with a note for a finished night');
  // --- client: the AM/PM readout (Alan read 6:30 PM as AM, Dec 9) ------------
  // The native time input's AM/PM is small and easy to misread, so a big
  // plain-words readout under the input shows the selected time and
  // updates live as it changes.
  check(appJs.includes('function fmtTimeInput(hhmm)'),
    'client has the fmtTimeInput helper for the plain-words readout');
  check(appJs.includes('id="gt-time-readout"'),
    'Start time section has a plain-words readout under the time input');
  check(appJs.includes('ro.textContent = fmtTimeInput(timeSelect.value)'),
    'the readout updates live as the dropdown changes');
  check(appJs.includes('function timeSelectOptions(selected)'),
    'client has the timeSelectOptions helper for the dropdown');
  const optsFn = appJs.match(/function timeSelectOptions\(selected\) \{[\s\S]*?\n\}/);
  check(!!optsFn, 'timeSelectOptions is extractable for unit checks');
  {
    const fmtFn2 = appJs.match(/function fmtTimeInput\(hhmm\) \{[\s\S]*?\n\}/);
    const fmtTimeInput = eval(`(${fmtFn2[0].replace('function fmtTimeInput', 'function ')})`);
    const timeSelectOptions = eval(`(${optsFn[0].replace('function timeSelectOptions', 'function ')})`);
    const opts1830 = timeSelectOptions('18:30');
    check(opts1830.includes('<option value="18:30" selected>6:30 PM</option>'),
      'dropdown: 6:30 PM is the selected option for an 18:30 night');
    check(opts1830.includes('<option value="09:00">9:00 AM</option>'),
      'dropdown: 9:00 AM is an option');
    check(opts1830.includes('<option value="08:00">8:00 AM</option>'),
      'dropdown: 8:00 AM is an option');
    check(opts1830.includes('<option value="06:00">6:00 AM</option>'),
      'dropdown: starts at 6:00 AM');
    check(opts1830.includes('<option value="21:30">9:30 PM</option>'),
      'dropdown: ends at 9:30 PM');
    check((opts1830.match(/<option /g) || []).length === 32,
      'dropdown: 32 half-hour options from 6:00 AM to 9:30 PM');
    const optsOffGrid = timeSelectOptions('18:45');
    check(optsOffGrid.includes('<option value="18:45" selected>6:45 PM</option>'),
      'dropdown: an off-grid current time (6:45 PM) is added and selected');
    check((optsOffGrid.match(/<option /g) || []).length === 33,
      'dropdown: off-grid time adds one option');
  }
  const fmtFn = appJs.match(/function fmtTimeInput\(hhmm\) \{[\s\S]*?\n\}/);
  check(!!fmtFn, 'fmtTimeInput is extractable for unit checks');
  {
    const fmtTimeInput = eval(`(${fmtFn[0].replace('function fmtTimeInput', 'function ')})`);
    check(fmtTimeInput('18:30') === '6:30 PM', 'fmtTimeInput: 18:30 -> 6:30 PM');
    check(fmtTimeInput('06:30') === '6:30 AM', 'fmtTimeInput: 06:30 -> 6:30 AM');
    check(fmtTimeInput('09:00') === '9:00 AM', 'fmtTimeInput: 09:00 -> 9:00 AM');
    check(fmtTimeInput('12:00') === '12:00 PM', 'fmtTimeInput: 12:00 -> 12:00 PM');
    check(fmtTimeInput('00:00') === '12:00 AM', 'fmtTimeInput: 00:00 -> 12:00 AM');
    check(fmtTimeInput('23:45') === '11:45 PM', 'fmtTimeInput: 23:45 -> 11:45 PM');
    check(fmtTimeInput('25:00') === '', 'fmtTimeInput: bad hour returns empty');
    check(fmtTimeInput('') === '', 'fmtTimeInput: empty returns empty');
  }

  console.log(`\n${count} SESSION-TIME CHECKS PASSED`);
  process.exit(0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
