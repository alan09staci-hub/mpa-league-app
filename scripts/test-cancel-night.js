'use strict';
// Cancel this night (Alan, 2026-12-12): Night 5 of the test run was
// cancelled with 0 opted in, but opt-in stayed technically open until
// the deadline because no cancel feature existed — only the banner.
// The Cancel button closes opt-in server-side, auto-sets the cancelled
// banner (never clobbering Alan's own enabled words), keeps the night
// out of standings basis / miss counting / next-opt-in roll-forward,
// and is reversible with Restore. A finished night, or one with
// scored matches, cannot be cancelled.
//
// Stubs ../db + ../lib/auth before the routers load, then exercises
// the real endpoints against an in-memory pool, modeled on
// scripts/test-move-game-day.js.
// Run: node scripts/test-cancel-night.js
const assert = require('assert');
const express = require('express');
const fs = require('fs');
const path = require('path');
const { zonedToUtc, TZ } = require('../server/lib/time');
const { nextOptInInfo, announcementSession, effectiveStatus, isCancelled } = require('../server/lib/league');

const todayStr = new Date().toLocaleDateString('en-CA', { timeZone: TZ });
function addDays(dateStr, n) {
  const d = new Date(dateStr + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
const T = todayStr;
const weekdayOf = (dateStr) =>
  new Date(dateStr + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: TZ, weekday: 'long' });

// ---- in-memory state -------------------------------------------------------
const leagues = new Map();
const sessions = [];
const matches = [];
const announcements = new Map();
let nextSessionId = 100;
let nextMatchId = 1000;

function makeLeague(id, firstDate, { completed = [] } = {}) {
  leagues.set(id, {
    id, name: `Cancel Test League ${id}`, time: '18:30',
    stop_date: addDays(firstDate, 49), deleted_at: null,
  });
  const ids = [];
  for (let i = 0; i < 8; i++) {
    const date = addDays(firstDate, i * 7);
    const s = {
      id: nextSessionId++, league_id: id, session_number: i + 1, date,
      starts_at: zonedToUtc(date, '18:30').toISOString(),
      label: 'Night',
      status: completed.includes(i + 1) ? 'completed' : 'upcoming',
      auto_filled: i + 1 >= 7, schedule_generated_at: null, cancelled_at: null,
    };
    sessions.push(s);
    ids.push(s.id);
  }
  return ids;
}

// League 5: Night 1 finished; Night 5 (upcoming) gets cancelled with
// no announcement yet — the banner must auto-set.
const L5 = makeLeague(5, addDays(T, -7), { completed: [1] });
// League 6: Alan already has his own enabled banner on Night 5 —
// cancelling must leave his words exactly alone.
const L6 = makeLeague(6, addDays(T, -7), { completed: [1] });
announcements.set(L6[4], {
  session_id: L6[4], enabled: true, border: 'redwhite', box_color: 'red',
  kicker: 'My kicker', headline: 'Night 5 tomorrow is cancelled',
  details: 'Alan wrote this himself.', button_text: 'View game day',
  show_button: true, updated_at: new Date().toISOString(),
});
// League 7: Night 2 has a scored match — cannot cancel.
const L7 = makeLeague(7, addDays(T, -7), { completed: [1] });
matches.push({ id: nextMatchId++, session_id: L7[1], kind: 'match', score1: 15, score2: 11, court: 1, round: 1 });

// ---- stubbed db + auth -----------------------------------------------------
function norm(text) { return String(text).replace(/\s+/g, ' ').trim(); }
const pool = {
  async query(text, params = []) {
    const sql = norm(text);
    if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') return { rows: [], rowCount: 0 };
    if (sql === 'SELECT * FROM leagues WHERE id = $1 AND deleted_at IS NULL') {
      const l = leagues.get(+params[0]);
      return { rows: l ? [l] : [], rowCount: l ? 1 : 0 };
    }
    if (sql === 'SELECT * FROM sessions WHERE id = $1 AND league_id = $2') {
      const found = sessions.find((s) => s.id === +params[0] && s.league_id === +params[1]);
      return { rows: found ? [{ ...found }] : [], rowCount: found ? 1 : 0 };
    }
    if (sql === 'SELECT * FROM matches WHERE session_id = $1 ORDER BY court ASC, round ASC, id ASC') {
      const rows = matches.filter((m) => m.session_id === +params[0]);
      return { rows, rowCount: rows.length };
    }
    if (sql === 'UPDATE sessions SET cancelled_at = now() WHERE id = $1') {
      const s = sessions.find((x) => x.id === +params[0]);
      if (s) s.cancelled_at = new Date().toISOString();
      return { rows: [], rowCount: s ? 1 : 0 };
    }
    if (sql === 'UPDATE sessions SET cancelled_at = NULL WHERE id = $1') {
      const s = sessions.find((x) => x.id === +params[0]);
      if (s) s.cancelled_at = null;
      return { rows: [], rowCount: s ? 1 : 0 };
    }
    if (sql === 'SELECT * FROM session_announcements WHERE session_id = $1') {
      const row = announcements.get(+params[0]);
      return { rows: row ? [{ ...row }] : [], rowCount: row ? 1 : 0 };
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
  async connect() { return { query: (t, p) => pool.query(t, p), release: () => {} }; },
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
let count = 0;
function check(cond, label) { count++; assert.ok(cond, label); }
async function req(method, p, body) {
  const res = await fetch(`http://127.0.0.1:${server.address().port}${p}`, {
    method, headers: { 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}
const sess = (id) => sessions.find((s) => s.id === id);

(async () => {
  server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.on('listening', r));

  // --- (a) cancel an upcoming night: banner auto-sets ----------------------
  let r = await req('POST', `/api/admin/leagues/5/sessions/${L5[4]}/cancel`, {});
  check(r.status === 200, 'cancel Night 5 is 200, got ' + r.status + ' ' + JSON.stringify(r.body));
  check(r.body.session && r.body.session.status === 'cancelled' && r.body.session.cancelled === true,
    'cancel returns the cancelled session, got ' + JSON.stringify(r.body.session));
  check(!!sess(L5[4]).cancelled_at, 'cancelled_at is set');
  check(effectiveStatus(sess(L5[4])) === 'cancelled' && isCancelled(sess(L5[4])),
    'effective status reads cancelled');
  const ann5 = announcements.get(L5[4]);
  check(!!ann5 && ann5.enabled === true, 'cancel auto-sets the banner ON');
  check(ann5.headline === 'Night 5 is cancelled',
    'auto-set headline uses the real night number, got ' + ann5.headline);
  check(ann5.details.includes(weekdayOf(sess(L5[4]).date)) && /opt-in is closed/i.test(ann5.details),
    'auto-set details name the weekday and closed opt-in, got ' + ann5.details);
  check(ann5.kicker === 'Cancel Test League 5', 'kicker falls back to the league name, got ' + ann5.kicker);

  // --- (b) opt-in is closed server-side ------------------------------------
  r = await req('POST', `/api/leagues/5/sessions/${L5[4]}/opt-in`, { personId: 1 });
  check(r.status === 409 && /cancelled/i.test(r.body.error || ''),
    'self opt-in on a cancelled night is 409 cancelled, got ' + r.status + ' ' + JSON.stringify(r.body));
  r = await req('POST', `/api/admin/leagues/5/sessions/${L5[4]}/opt-in`, { personId: 1 });
  check(r.status === 409 && /cancelled/i.test(r.body.error || ''),
    'Admin walk-in on a cancelled night is 409 cancelled, got ' + r.status + ' ' + JSON.stringify(r.body));

  // --- (c) cancelling again is a no-op success -----------------------------
  r = await req('POST', `/api/admin/leagues/5/sessions/${L5[4]}/cancel`, {});
  check(r.status === 200 && r.body.alreadyCancelled === true,
    'second cancel reports alreadyCancelled, got ' + JSON.stringify(r.body));

  // --- (d) Alan's own enabled banner is never clobbered --------------------
  r = await req('POST', `/api/admin/leagues/6/sessions/${L6[4]}/cancel`, {});
  check(r.status === 200, 'cancel with Alan banner is 200, got ' + r.status);
  const ann6 = announcements.get(L6[4]);
  check(ann6.headline === 'Night 5 tomorrow is cancelled' && ann6.details === 'Alan wrote this himself.' && ann6.kicker === 'My kicker',
    "Alan's enabled words stay exactly as written, got " + JSON.stringify(ann6));

  // --- (e) a finished night cannot be cancelled ----------------------------
  r = await req('POST', `/api/admin/leagues/5/sessions/${L5[0]}/cancel`, {});
  check(r.status === 409 && /finished/i.test(r.body.error || ''),
    'completed cancel is 409 finished, got ' + r.status + ' ' + JSON.stringify(r.body));
  check(!sess(L5[0]).cancelled_at, 'finished night stays uncancelled');

  // --- (f) a night with scored matches cannot be cancelled -----------------
  r = await req('POST', `/api/admin/leagues/7/sessions/${L7[1]}/cancel`, {});
  check(r.status === 409 && /scores/i.test(r.body.error || ''),
    'scored cancel is 409 scores, got ' + r.status + ' ' + JSON.stringify(r.body));
  check(!sess(L7[1]).cancelled_at, 'scored night stays uncancelled');

  // --- (g) restore reopens the night, banner left for Alan -----------------
  r = await req('POST', `/api/admin/leagues/5/sessions/${L5[4]}/restore`, {});
  check(r.status === 200 && r.body.session.cancelled === false,
    'restore is 200 uncancelled, got ' + JSON.stringify(r.body));
  check(!sess(L5[4]).cancelled_at, 'restore clears cancelled_at');
  check(announcements.get(L5[4]).enabled === true,
    'restore leaves the banner ON for Alan to turn off');
  r = await req('POST', `/api/admin/leagues/5/sessions/${L5[4]}/restore`, {});
  check(r.status === 409 && /not cancelled/i.test(r.body.error || ''),
    'restoring a live night is 409, got ' + r.status + ' ' + JSON.stringify(r.body));

  // --- (h) next-opt-in roll-forward skips a cancelled night ----------------
  const league5 = leagues.get(5);
  const l5sessions = sessions.filter((s) => s.league_id === 5);
  // Cancel Night 2 (the next opt-in night) in state only.
  sess(L5[1]).cancelled_at = new Date().toISOString();
  const now = new Date();
  const info = nextOptInInfo(l5sessions, league5, now);
  check(info && info.sessionId === L5[2],
    'next opt-in skips cancelled Night 2 to Night 3, got ' + JSON.stringify(info));
  // Cancel every remaining visible night: no next night, gracefully.
  for (const id of [L5[2], L5[3], L5[4], L5[5]]) sess(id).cancelled_at = new Date().toISOString();
  check(nextOptInInfo(l5sessions, league5, now) === null,
    'all visible nights cancelled: next opt-in is null');
  // The cancelled banner night still shows when there is no next night.
  const annSess = announcementSession(l5sessions, null, now);
  check(annSess && annSess.id === L5[1],
    'announcement session keeps a cancelled visible night, got ' + (annSess && annSess.id));

  // --- (i) client + migration ----------------------------------------------
  const client = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  check(client.includes('Cancel this night'), 'client has the Cancel this night button');
  check(client.includes('Restore this night'), 'client has the Restore this night button');
  check(client.includes('is cancelled.</strong> Opt-in is closed'),
    'game-day page shows the cancelled state');
  const mig = fs.readFileSync(
    path.join(__dirname, '..', 'server', 'migrations', '033_cancelled_night.sql'), 'utf8');
  check(/cancelled_at/.test(mig), 'migration 033 adds cancelled_at');

  server.close();
  console.log(`\n${count} CANCEL-NIGHT CHECKS PASSED`);
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
