'use strict';
// Move a game day — rained-out night (Alan, 2026-12-04): Night 2 of the
// free test run (Session 10, Dec 4) was rained out — no games played, no
// scores — but Admin → Game day tools → Move a game day did not list it,
// because the session had gone in_progress once its 18:30 start passed
// and the move tool only handled upcoming sessions. A night that started
// but never played could never be moved.
//
// The fix: the move endpoint now allows a session that is upcoming, OR
// in_progress with NO scored matches; a scored match still blocks the
// move with a clear error, and a completed night still cannot move. The
// client move dropdown lists every session that is not completed
// (upcoming + in_progress); the server is the gate for the no-scores
// rule.
//
// Stubs ../db + ../lib/auth before the routers load, then exercises the
// real endpoint against an in-memory pool, modeled on
// scripts/test-start-rank.js.
// Run: node scripts/test-move-game-day.js
const assert = require('assert');
const express = require('express');
const fs = require('fs');
const { zonedToUtc, TZ } = require('../server/lib/time');

// ---- dates relative to now (never stale) -----------------------------------
// "Today" in the league timezone, exactly as the endpoint computes it.
const todayStr = new Date().toLocaleDateString('en-CA', { timeZone: TZ });
function addDays(dateStr, n) {
  const d = new Date(dateStr + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
const T = todayStr; // today
const fmtDay = (d) => d; // dates are already YYYY-MM-DD

// ---- in-memory state -------------------------------------------------------
// One league per scenario so a move in one cannot disturb another.
// Each league: 8 weekly sessions from its first date, 18:30 starts, the
// last two auto-filled (never played) unless noted.
const leagues = new Map();
const sessions = [];
const matches = [];
const sessionPlayers = []; // { session_id, person_id, opted_in }
const announcements = new Map(); // session_id -> row (snake_case, like session_announcements)
let nextSessionId = 100;
let nextMatchId = 1000;
const weekdayOf = (dateStr) => new Date(dateStr + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: TZ, weekday: 'long' });

function makeLeague(id, firstDate, { completed = [], autoFilledFrom = 7 } = {}) {
  leagues.set(id, {
    id,
    name: `Move Test League ${id}`,
    time: '18:30',
    stop_date: addDays(firstDate, 49),
    game_dates: Array.from({ length: 8 }, (_, i) => addDays(firstDate, i * 7)),
    deleted_at: null,
  });
  const ids = [];
  for (let i = 0; i < 8; i++) {
    const date = addDays(firstDate, i * 7);
    const s = {
      id: nextSessionId++,
      league_id: id,
      session_number: i + 1,
      date,
      starts_at: zonedToUtc(date, '18:30').toISOString(),
      label: 'Night',
      status: completed.includes(i + 1) ? 'completed' : 'upcoming',
      auto_filled: i + 1 >= autoFilledFrom,
      schedule_generated_at: null,
    };
    sessions.push(s);
    ids.push(s.id);
  }
  return ids;
}

// League 5: Night 1 finished a week ago; Night 2 (yesterday) started but
// was rained out — in_progress, one unscored match on the sheet, no
// scores. Nights 3–8 upcoming, 7–8 auto-filled.
const L5 = makeLeague(5, addDays(T, -8), { completed: [1] });
const l5s2 = sessions.find((s) => s.id === L5[1]);
l5s2.date = addDays(T, -1);
l5s2.starts_at = zonedToUtc(l5s2.date, '18:30').toISOString();
matches.push({ id: nextMatchId++, session_id: l5s2.id, kind: 'match', score1: null, score2: null, court: 1, round: 1 });

// League 6: Night 2 started and HAS a scored match — the move must fail.
const L6 = makeLeague(6, addDays(T, -8), { completed: [1] });
const l6s2 = sessions.find((s) => s.id === L6[1]);
l6s2.date = addDays(T, -1);
l6s2.starts_at = zonedToUtc(l6s2.date, '18:30').toISOString();
matches.push({ id: nextMatchId++, session_id: l6s2.id, kind: 'match', score1: 15, score2: 11, court: 1, round: 1 });
matches.push({ id: nextMatchId++, session_id: l6s2.id, kind: 'match', score1: null, score2: null, court: 1, round: 2 });

// League 7: Night 1 finished; moving it must fail.
const L7 = makeLeague(7, addDays(T, -8), { completed: [1] });

// League 8: all upcoming, for the still-holding constraints (past date,
// same date, before the previous game day) and the upcoming-move
// regression (an upcoming night still moves).
const L8 = makeLeague(8, addDays(T, 6));

// League 9: Night 2 rained out (unscored) but Night 3 is already
// finished — a later finished night blocks the shift.
const L9 = makeLeague(9, addDays(T, -8), { completed: [1, 3] });
const l9s2 = sessions.find((s) => s.id === L9[1]);
l9s2.date = addDays(T, -1);
l9s2.starts_at = zonedToUtc(l9s2.date, '18:30').toISOString();

// League 10: all upcoming, for the opt-in rule (Alan, 2026-12-06) — a
// move clears the opt-ins on the moved night and on every later night
// that shifts with it, because a player who could make the old date may
// not make the new one. An earlier night keeps its opt-ins, and another
// league is untouched.
const L10 = makeLeague(10, addDays(T, 6));
const optIn = (sessionId, personId) => sessionPlayers.push({ session_id: sessionId, person_id: personId, opted_in: true });
optIn(L10[0], 1); optIn(L10[0], 2); // Night 1 (earlier) — must survive
optIn(L10[1], 1); optIn(L10[1], 2); optIn(L10[1], 3); // Night 2 (moved) — cleared
optIn(L10[2], 1); optIn(L10[2], 2); // Night 3 (shifts) — cleared
optIn(L10[3], 1); // Night 4 (shifts) — cleared
optIn(L7[0], 9); // another league, never moved — untouched
// League 10 Night 2 already has an announcement with a custom kicker
// (Alan, 2026-12-09): a move must keep that kicker and only replace
// the template words with the "Night moved" ones.
announcements.set(L10[1], {
  session_id: L10[1], enabled: true, border: 'greengold', box_color: 'green',
  kicker: 'My custom kicker', headline: '✅ Opt-in for Night 2 closes at 3:30 PM',
  details: 'Tap your name on the game day page to get in.', button_text: 'Opt in now',
  show_button: true, updated_at: new Date().toISOString(),
});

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
      const l = leagues.get(+params[0]);
      return { rows: l ? [l] : [], rowCount: l ? 1 : 0 };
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
    if (sql === 'UPDATE sessions SET date = $1, starts_at = $2, label = $3 WHERE id = $4') {
      // Replace the row object instead of mutating it: the endpoint holds
      // earlier query results (the moved session, the `later` list) and
      // reads their pre-move dates after the loop — real pg rows are
      // separate copies, so a mutation here would double-shift lastDate.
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
const leagueSessions = (leagueId) =>
  sessions.filter((s) => s.league_id === leagueId).sort((a, b) => (a.date < b.date ? -1 : 1));
const sessionDates = (leagueId) => leagueSessions(leagueId).map((s) => s.date);
const sessionByNumber = (leagueId, n) =>
  sessions.find((s) => s.league_id === leagueId && s.session_number === n);

(async () => {
  server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.on('listening', r));

  // --- (a) moving an in_progress night with NO scores succeeds ---------------
  // Night 2 was yesterday (rained out); move it 7 days, to the old Night 3
  // date — Night 2 and every later night shift by the same 7 days.
  const before5 = sessionDates(5);
  const l5 = leagues.get(5);
  const oldStop5 = l5.stop_date;
  const oldGameDates5 = [...l5.game_dates];
  const newDate5 = addDays(addDays(T, -1), 7); // yesterday + 7
  let r = await req('PATCH', `/api/admin/leagues/5/sessions/${L5[1]}/date`, { gameDate: newDate5 });
  check(r.status === 200, 'in_progress unscored move is 200, got ' + r.status + ' ' + JSON.stringify(r.body));
  check(JSON.stringify(sessionDates(5)) === JSON.stringify([before5[0], ...before5.slice(1).map((d) => addDays(d, 7))]),
    'move shifts Night 2 and every later night by the same 7 days (the earlier finished night stays), got ' + JSON.stringify(sessionDates(5)) + ' from ' + JSON.stringify(before5));
  check(sessionByNumber(5, 2).date === newDate5, 'moved Night 2 lands on the new date, got ' + sessionByNumber(5, 2).date);
  check(sessionByNumber(5, 7).auto_filled === true && sessionByNumber(5, 8).auto_filled === true,
    'auto-filled nights stay auto-filled after the shift');
  check(l5.stop_date === addDays(oldStop5, 7),
    'stop_date shifts with the last night, got ' + l5.stop_date + ' want ' + addDays(oldStop5, 7));
  check(JSON.stringify(l5.game_dates) === JSON.stringify([oldGameDates5[0], ...oldGameDates5.slice(1).map((d) => addDays(d, 7))]),
    'game_dates rebuilds from the shifted sessions (earlier night stays), got ' + JSON.stringify(l5.game_dates));
  check(new Date(sessionByNumber(5, 2).starts_at).toISOString() === zonedToUtc(newDate5, '18:30').toISOString(),
    'moved night keeps its 18:30 start on the new date, got ' + sessionByNumber(5, 2).starts_at);
  const movedRow = (r.body.sessions || []).find((s) => s.id === L5[1]);
  check(movedRow && movedRow.status === 'upcoming',
    'a moved in_progress night is upcoming again, got ' + JSON.stringify(movedRow));
  check(matches.filter((m) => m.session_id === L5[1]).length === 1 &&
    matches.find((m) => m.session_id === L5[1]).score1 === null,
    'the unscored match stays on the moved night, untouched');

  // --- (a2) the move auto-sets the announcement for the moved night -----
  // (Alan, 2026-12-09): the banner tells players the night moved, so
  // the organizer doesn't set it by hand. Only the moved night gets
  // one; the later nights that shift with it keep whatever they had.
  const ann5 = announcements.get(L5[1]);
  check(!!ann5, 'the moved night (Night 2) gets an announcement auto-set');
  check(ann5.headline === `📅 Night 2 has moved to ${weekdayOf(newDate5)}`,
    'auto-set headline uses the real night number and new weekday, got ' + ann5.headline);
  check(ann5.border === 'bluewhite' && ann5.box_color === 'blue',
    'auto-set uses the moved template border/box, got ' + ann5.border + '/' + ann5.box_color);
  check(ann5.enabled === true && ann5.show_button === true && ann5.button_text === 'View game day',
    'auto-set is enabled with the button shown');
  check(ann5.details === "The opt-in has been cleared — you'll need to opt in again for the new date. Same time, 6:30 PM, same courts at the YMCA.",
    'auto-set details are the moved template verbatim');
  check(ann5.kicker === 'Move Test League 5',
    'no prior announcement: kicker falls back to the league name, got ' + ann5.kicker);
  check(!L5.slice(2).some((id) => announcements.has(id)),
    'the later nights that shifted with Night 2 get NO announcement auto-set');

  // --- (b) moving an in_progress night WITH a scored match is rejected -------
  const before6 = sessionDates(6);
  const l6 = leagues.get(6);
  const oldStop6 = l6.stop_date;
  const oldGameDates6 = [...l6.game_dates];
  r = await req('PATCH', `/api/admin/leagues/6/sessions/${L6[1]}/date`, { gameDate: addDays(addDays(T, -1), 7) });
  check(r.status === 409, 'in_progress move with a scored match is 409, got ' + r.status + ' ' + JSON.stringify(r.body));
  check(/scores/i.test(r.body.error || '') && /can't be moved/i.test(r.body.error || ''),
    'scored-move error names the scores, got ' + JSON.stringify(r.body.error));
  check(JSON.stringify(sessionDates(6)) === JSON.stringify(before6),
    'rejected scored move moves nothing, got ' + JSON.stringify(sessionDates(6)));
  check(l6.stop_date === oldStop6 && JSON.stringify(l6.game_dates) === JSON.stringify(oldGameDates6),
    'rejected scored move leaves stop_date and game_dates alone');
  check(!announcements.has(L6[1]), 'a rejected move sets no announcement');

  // --- (c) moving a completed night is still rejected -------------------------
  const before7 = sessionDates(7);
  r = await req('PATCH', `/api/admin/leagues/7/sessions/${L7[0]}/date`, { gameDate: addDays(T, 7) });
  check(r.status === 409, 'completed move is 409, got ' + r.status + ' ' + JSON.stringify(r.body));
  check(/finished/i.test(r.body.error || ''),
    'completed-move error says the night is finished, got ' + JSON.stringify(r.body.error));
  check(JSON.stringify(sessionDates(7)) === JSON.stringify(before7),
    'rejected completed move moves nothing');

  // --- (d) the existing constraints still hold --------------------------------
  // Past date.
  const before8 = sessionDates(8);
  r = await req('PATCH', `/api/admin/leagues/8/sessions/${L8[0]}/date`, { gameDate: addDays(T, -1) });
  check(r.status === 400, 'move to a past date is 400, got ' + r.status + ' ' + JSON.stringify(r.body));
  check(/past/i.test(r.body.error || ''), 'past-date error says past, got ' + JSON.stringify(r.body.error));
  // Same date.
  r = await req('PATCH', `/api/admin/leagues/8/sessions/${L8[0]}/date`, { gameDate: addDays(T, 6) });
  check(r.status === 400, 'move to the same date is 400, got ' + r.status + ' ' + JSON.stringify(r.body));
  check(/same as the current date/i.test(r.body.error || ''), 'same-date error names the current date, got ' + JSON.stringify(r.body.error));
  // Before the previous game day: move Night 2 onto Night 1's date.
  r = await req('PATCH', `/api/admin/leagues/8/sessions/${L8[1]}/date`, { gameDate: addDays(T, 6) });
  check(r.status === 400, 'move before the previous game day is 400, got ' + r.status + ' ' + JSON.stringify(r.body));
  check(/after the previous game day/i.test(r.body.error || ''), 'before-prev error names the previous game day, got ' + JSON.stringify(r.body.error));
  // A later finished night blocks the shift (League 9: Night 3 finished).
  const before9 = sessionDates(9);
  r = await req('PATCH', `/api/admin/leagues/9/sessions/${L9[1]}/date`, { gameDate: addDays(addDays(T, -1), 7) });
  check(r.status === 409, 'move blocked by a later finished night is 409, got ' + r.status + ' ' + JSON.stringify(r.body));
  check(/later game day is already finished/i.test(r.body.error || ''),
    'later-finished error names the finished night, got ' + JSON.stringify(r.body.error));
  check(JSON.stringify(sessionDates(9)) === JSON.stringify(before9),
    'later-finished block moves nothing');
  check(JSON.stringify(sessionDates(8)) === JSON.stringify(before8),
    'all rejected League 8 moves move nothing');
  // Regression: an upcoming night still moves.
  r = await req('PATCH', `/api/admin/leagues/8/sessions/${L8[0]}/date`, { gameDate: addDays(T, 7) });
  check(r.status === 200, 'upcoming move still succeeds, got ' + r.status + ' ' + JSON.stringify(r.body));
  check(JSON.stringify(sessionDates(8)) === JSON.stringify(before8.map((d) => addDays(d, 1))),
    'upcoming move shifts every night by the same 1 day, got ' + JSON.stringify(sessionDates(8)));
  // The auto-set works for a different night number and weekday too —
  // Night 1 moves one day, so the weekday changes.
  const ann8 = announcements.get(L8[0]);
  check(!!ann8, 'the upcoming moved night (Night 1) gets an announcement auto-set');
  check(ann8.headline === `📅 Night 1 has moved to ${weekdayOf(addDays(T, 7))}`,
    'auto-set headline for Night 1 uses the new weekday, got ' + ann8.headline);
  check(ann8.kicker === 'Move Test League 8',
    'Night 1 kicker falls back to the league name, got ' + ann8.kicker);
  check(!L8.slice(1).some((id) => announcements.has(id)),
    'the later nights that shifted with Night 1 get NO announcement auto-set');

  // --- (f) a move clears the opt-ins on the moved night and every later
  // night that shifts with it (Alan, 2026-12-06) -------------------------
  // The opt-in does NOT carry over to a new date: a player who could make
  // the old date may not make the new one, so they opt in again. An
  // earlier night keeps its opt-ins, and another league is untouched.
  const before10 = sessionDates(10);
  const optedIn10 = (n) => sessionPlayers.filter((p) => p.session_id === L10[n - 1]).length;
  check(optedIn10(1) === 2 && optedIn10(2) === 3 && optedIn10(3) === 2 && optedIn10(4) === 1,
    'League 10 starts with opt-ins on Nights 1–4, got ' + [1, 2, 3, 4].map(optedIn10).join(','));
  r = await req('PATCH', `/api/admin/leagues/10/sessions/${L10[1]}/date`, { gameDate: addDays(T, 14) });
  check(r.status === 200, 'League 10 move succeeds, got ' + r.status + ' ' + JSON.stringify(r.body));
  check(JSON.stringify(sessionDates(10)) === JSON.stringify([before10[0], ...before10.slice(1).map((d) => addDays(d, 1))]),
    'League 10 move still shifts the moved night and every later night by 1 day, got ' + JSON.stringify(sessionDates(10)));
  check(optedIn10(1) === 2, 'the earlier night (Night 1) keeps its 2 opt-ins, got ' + optedIn10(1));
  check(optedIn10(2) === 0, 'the moved night (Night 2) has its opt-ins cleared, got ' + optedIn10(2));
  check(optedIn10(3) === 0 && optedIn10(4) === 0, 'later nights that shifted (Nights 3–4) have their opt-ins cleared, got ' + optedIn10(3) + '/' + optedIn10(4));
  check(sessionPlayers.filter((p) => p.session_id === L7[0]).length === 1,
    'another league keeps its opt-ins');
  // --- (f2) the auto-set keeps the moved night's existing kicker --------
  // Night 2 already had an announcement with a custom kicker: the move
  // replaces the template words but never the kicker.
  const ann10 = announcements.get(L10[1]);
  check(!!ann10, 'the moved night (Night 2) gets an announcement auto-set');
  check(ann10.headline === `📅 Night 2 has moved to ${weekdayOf(addDays(T, 14))}`,
    'auto-set headline for Night 2 uses the new weekday, got ' + ann10.headline);
  check(ann10.kicker === 'My custom kicker',
    'the moved night keeps its existing kicker, got ' + ann10.kicker);
  check(ann10.border === 'bluewhite' && ann10.box_color === 'blue',
    'the auto-set replaces the old template words with the moved template');
  check(!L10.slice(2).some((id) => announcements.has(id)),
    'the later nights that shifted (Nights 3–8) get NO announcement auto-set');

  server.close();

  // --- server: the guard pins the new rule -------------------------------------
  const apiJs = fs.readFileSync(require.resolve('../server/routes/api.js'), 'utf8');
  check(apiJs.includes("This night already has scores and can\\'t be moved."),
    'server rejects a scored in_progress night with the clear scores message');
  check(apiJs.includes("This game day is already finished and can\\'t be moved."),
    'server rejects a completed night with the finished message');
  check(!apiJs.includes('Only an upcoming game day can be moved.'),
    'the old upcoming-only guard is gone');
  check(apiJs.includes("if (status === 'in_progress')"),
    'server checks the in_progress case explicitly');
  check(apiJs.includes('getMatches(pool, session.id)') && apiJs.includes("m.kind === 'match' && m.score1 != null"),
    'server decides "has scores" from getMatches, scored = match with a non-null score1');
  check(apiJs.includes('DELETE FROM session_players WHERE session_id = ANY($1)'),
    'server clears opt-ins for the moved and shifted nights on a move');
  check(apiJs.includes('movedAnnouncement('),
    'server auto-sets the moved-night announcement on a move');
  check(apiJs.includes('getAnnouncement(client, session.id)'),
    "server reads the moved night's existing announcement to keep its kicker");
  check(apiJs.includes('saveAnnouncement(client, session.id, movedClean)'),
    'server saves the auto-set announcement inside the move transaction');
  check(!apiJs.includes('Matches and opt-ins are keyed by session, so they move with the night.'),
    'the old "opt-ins move with the night" comment is gone');

  // --- (e) client: the move dropdown includes in_progress, excludes completed --
  const appJs = fs.readFileSync(require.resolve('../public/app.js'), 'utf8');
  check(appJs.includes("const upcomingSessions = l.sessions.filter((s) => s.status !== 'completed' && s.status !== 'cancelled' && !s.cancelled);"),
    'move dropdown lists upcoming + in_progress, excluding completed and cancelled');
  check(!/const upcomingSessions = l\.sessions\.filter\(\(s\) => s\.status === 'upcoming'\)/.test(appJs),
    'the old upcoming-only move filter is gone');
  check(appJs.includes('<select id="gt-move-session">${upcomingSessions.map((s) =>'),
    'move dropdown still renders from upcomingSessions with the Week/date label');
  check(appJs.includes('No upcoming game days to move.'),
    'the empty-list fallback stays as is');
  check(appJs.includes('Opt-ins do not carry over: the move clears every opt-in on the moved night'),
    'the move fine print tells Alan the opt-ins do not carry over');
  check(appJs.includes('Opt-ins were cleared for the moved night'),
    'the move summary tells Alan the opt-ins were cleared');

  console.log(`\n${count} MOVE-GAME-DAY CHECKS PASSED`);
  process.exit(0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
