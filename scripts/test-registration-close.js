'use strict';
// Registration close date + locked roster (Alan, 2026-12-12):
// "once it hit 36 it closes, or once the close date comes up and
// there is not 36, it closes... once closed, there will be no one
// let in till next league."
// Covered: close-date parsing, end-of-day America/New_York boundary,
// state reasons (full / date / admin switch), every add path locked
// (public join, Admin Players, Registrations add of a pre-close
// pending sign-up, Members-page hand-add), reopen only by Alan's
// deliberate extension/switch/max raise, player-facing wording, and
// the announce draft close line.
// Run: node scripts/test-registration-close.js
const assert = require('assert');
const express = require('express');
const fs = require('fs');

let count = 0;
function check(cond, label) { count++; assert.ok(cond, label); }

// ---- pure helpers (server) -------------------------------------------------
const {
  parseRegistrationCloseDate, formatRegistrationCloseDate, leagueToday,
  registrationState, registrationClosedError,
} = require('../server/lib/league');

check(parseRegistrationCloseDate('') === null, 'blank close date = no date close');
check(parseRegistrationCloseDate(null) === null, 'null close date = no date close');
check(parseRegistrationCloseDate('2026-12-20') === '2026-12-20', 'valid close date stored as-is');
for (const bad of ['12/20/2026', '2026-02-30', 'soon']) {
  let threw = false;
  try { parseRegistrationCloseDate(bad); } catch (e) { threw = e.status === 400; }
  check(threw, `bad close date ${bad} is a 400`);
}
check(formatRegistrationCloseDate('2026-12-19') === 'Saturday, Dec 19', 'close date in plain words');
// End of day, league time: still open late on the close date itself,
// closed just after midnight New York time.
const league = { max_players: 36, registration_close_date: '2026-12-19' };
check(leagueToday(new Date('2026-12-20T04:30:00Z')) === '2026-12-19', 'leagueToday is New York, not UTC');
check(registrationState({ league, switchOpen: true, roster: 10, now: new Date('2026-12-20T04:59:00Z') }).open,
  'open at 11:59 PM New York on the close date');
const dateClosed = registrationState({ league, switchOpen: true, roster: 10, now: new Date('2026-12-20T05:01:00Z') });
check(!dateClosed.open && dateClosed.reason === 'date', 'closed just after midnight New York');
check(registrationState({ league, switchOpen: true, roster: 36, now: new Date('2026-12-01T12:00:00Z') }).reason === 'full',
  'full at max closes before the date');
check(registrationState({ league: { max_players: 36 }, switchOpen: false, roster: 3 }).reason === 'admin',
  'switch closed closes with admin reason');
check(registrationState({ league: { max_players: 26 }, switchOpen: true, roster: 25 }).spotsLeft === 1,
  'spots left counts to the league max (26-league example)');
check(registrationClosedError(dateClosed).message.includes('closed on Saturday, Dec 19'),
  'player date-closed message names the date');
check(registrationClosedError(dateClosed, { admin: true }).message.includes('Extend the Registration closes date'),
  'admin date-closed message names the deliberate reopen');

// ---- client helpers + wording ----------------------------------------------
const appJs = fs.readFileSync(require.resolve('../public/app.js'), 'utf8');
const helpersSrc = appJs.match(/\/\/ ---------- Registration close helpers[\s\S]*?\/\/ ---------- \/Registration close helpers ----------/);
assert.ok(helpersSrc, 'registration close helpers must exist in public/app.js');
const { registrationCloseLabel, registrationStateOf, registrationStatusLine } =
  new Function(`${helpersSrc[0]}\nreturn { registrationCloseLabel, registrationStateOf, registrationStatusLine };`)();
check(registrationCloseLabel('2026-12-19') === 'Saturday, Dec 19', 'client close label in plain words');
const openLine = registrationStatusLine(registrationStateOf({
  max_players: 36, player_count: 30, registration_close_date: '2999-12-19', registration_open: true,
}));
check(openLine.includes('Registration closes') && openLine.includes('6 spots left'),
  'open line shows close date + spots, got ' + openLine);
check(registrationStatusLine({ open: false, reason: 'full', rosterCount: 36, maxPlayers: 36 })
  .includes('full (36/36)'), 'closed line names the full count');
check(appJs.includes('id="cl-reg-close"'), 'create form has Registration closes field');
check(appJs.includes('id="el-reg-close"'), 'edit form has Registration closes field');
check(appJs.includes('registrationCloseDate: document.getElementById(\'cl-reg-close\').value'),
  'create sends the close date');
check(appJs.includes('registrationCloseDate: document.getElementById(\'el-reg-close\').value'),
  'edit sends the close date (extend/clear = deliberate reopen)');
check(appJs.includes('Registration closes ${registrationCloseLabel(league.registration_close_date)}, or when it fills at'),
  'announce draft carries the close wording');
check(!appJs.includes('Add ${m.name} anyway'), 'no Members-page override confirm left');
const migration = fs.readFileSync(
  require.resolve('../server/migrations/034_registration_close_date.sql'), 'utf8');
check(migration.includes('registration_close_date DATE'), 'migration 034 adds the close date column');

// ---- endpoints against an in-memory pool ------------------------------------
const members = [
  { id: 1, person_id: 1, name: 'Alan Cortez', dupr_id: '7D6WR0', dupr_rating: 3.608, self_rated: false },
  { id: 2, person_id: 2, name: 'Late Larry', dupr_id: 'LAT001', dupr_rating: 3.5, self_rated: false },
  { id: 3, person_id: 3, name: 'Pending Pat', dupr_id: 'PEN001', dupr_rating: 3.5, self_rated: false },
];
const people = members.map((m) => ({
  id: m.person_id, name: m.name, dupr_id: m.dupr_id, dupr_rating: m.dupr_rating,
  dupr_profile_url: null, phone_type: null,
}));
const leagues = new Map([
  // Date already passed, roster not full.
  [8, { id: 8, name: 'Date Closed League', skill: 'Open', max_players: 36, registration_close_date: '2020-01-01', deleted_at: null }],
  // Switch closed, roster not full, no close date.
  [9, { id: 9, name: 'Switch Closed League', skill: 'Open', max_players: 36, registration_close_date: null, deleted_at: null }],
]);
const leagueSettings = new Map([
  [8, { registration_open: true }],
  [9, { registration_open: false }],
]);
const playerLeagues = [{ person_id: 1, league_id: 8, fee_waived: false }];
const registrations = [{
  id: 1, person_id: 3, name: 'Pending Pat', league_id: 8, dupr_id: 'PEN001',
  dupr_rating: 3.5, membership_type: 'member', email: 'pat@example.com',
  phone: '2295550103', self_rated: false, status: 'pending', fee_waived: false,
}];
let nextLeagueId = 50;

function norm(text) { return String(text).replace(/\s+/g, ' ').trim(); }
const pool = {
  async query(text, params = []) {
    const sql = norm(text);
    if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') return { rows: [], rowCount: 0 };
    if (sql === 'SELECT * FROM leagues WHERE id = $1 AND deleted_at IS NULL') {
      const l = leagues.get(+params[0]);
      return { rows: l ? [l] : [], rowCount: l ? 1 : 0 };
    }
    if (sql === 'SELECT registration_open FROM league_settings WHERE league_id = $1') {
      const s = leagueSettings.get(+params[0]);
      return { rows: s ? [s] : [], rowCount: s ? 1 : 0 };
    }
    if (sql.startsWith('INSERT INTO league_settings (league_id, registration_open) VALUES ($1,$2)')) {
      leagueSettings.set(+params[0], { registration_open: params[1] });
      return { rows: [], rowCount: 1 };
    }
    if (sql === 'INSERT INTO league_settings (league_id, registration_open) VALUES ($1, TRUE)') {
      leagueSettings.set(+params[0], { registration_open: true });
      return { rows: [], rowCount: 1 };
    }
    if (sql === 'SELECT COUNT(*)::int AS n FROM player_leagues WHERE league_id = $1') {
      return { rows: [{ n: playerLeagues.filter((x) => x.league_id === +params[0]).length }], rowCount: 1 };
    }
    if (sql === 'SELECT 1 FROM player_leagues WHERE league_id = $1 AND person_id = $2') {
      const f = playerLeagues.filter((x) => x.league_id === +params[0] && x.person_id === +params[1]);
      return { rows: f, rowCount: f.length };
    }
    if (sql === 'SELECT * FROM people WHERE id = $1') {
      const f = people.find((p) => p.id === +params[0]);
      return { rows: f ? [f] : [], rowCount: f ? 1 : 0 };
    }
    if (sql === 'SELECT * FROM people WHERE lower(name) = lower($1)') {
      const f = people.filter((p) => p.name.toLowerCase() === String(params[0]).toLowerCase());
      return { rows: f, rowCount: f.length };
    }
    if (sql.startsWith('UPDATE people SET')) return { rows: [], rowCount: 1 };
    if (sql === 'SELECT * FROM members WHERE id = $1') {
      const f = members.find((m) => m.id === +params[0]);
      return { rows: f ? [f] : [], rowCount: f ? 1 : 0 };
    }
    if (sql === 'SELECT * FROM registrations WHERE id = $1') {
      const f = registrations.find((r) => r.id === +params[0]);
      return { rows: f ? [f] : [], rowCount: f ? 1 : 0 };
    }
    if (sql.startsWith('INSERT INTO player_leagues')) {
      const personId = +params[0];
      const leagueId = +params[1];
      if (!playerLeagues.some((x) => x.person_id === personId && x.league_id === leagueId)) {
        playerLeagues.push({ person_id: personId, league_id: leagueId, fee_waived: false });
      }
      return { rows: [{ person_id: personId, league_id: leagueId }], rowCount: 1 };
    }
    if (sql.startsWith('INSERT INTO leagues')) {
      const row = {
        id: nextLeagueId++, name: params[0], type: params[1], skill: params[2],
        format: params[3], day: params[4], time: params[5], season: params[6],
        start_date: params[7], stop_date: params[8], game_dates: params[9],
        location: params[10], max_players: params[11], logo_color: params[12],
        contact_phone: params[13], registration_close_date: params[14], deleted_at: null,
      };
      leagues.set(row.id, row);
      return { rows: [row], rowCount: 1 };
    }
    if (sql.startsWith('INSERT INTO sessions')) return { rows: [], rowCount: 1 };
    if (sql === 'UPDATE leagues SET registration_close_date = $1 WHERE id = $2') {
      const l = leagues.get(+params[1]);
      if (l) l.registration_close_date = params[0];
      return { rows: [], rowCount: 1 };
    }
    if (sql.startsWith('UPDATE registrations SET')) return { rows: [], rowCount: 1 };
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
app.use('/api', require('../server/routes/people'));

let server;
async function req(method, path, body) {
  const res = await fetch(`http://127.0.0.1:${server.address().port}${path}`, {
    method, headers: { 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}
const rosterOf = (id) => playerLeagues.filter((x) => x.league_id === id).length;

(async () => {
  server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.on('listening', r));

  // Date-closed league: every add path locked.
  let r = await req('POST', '/api/leagues/8/registrations', {
    name: 'Late Larry', duprId: 'LAT001', duprRating: 3.5,
    membershipType: 'member', email: 'larry@example.com', phone: '2295550104',
  });
  check(r.status === 409 && String(r.body.error).includes('closed on'),
    'public join after close date is 409 with the date, got ' + JSON.stringify(r.body));
  r = await req('POST', '/api/admin/leagues/8/players', { personId: 2 });
  check(r.status === 409 && String(r.body.error).includes('roster is locked'),
    'Admin Players add after close date is locked, got ' + JSON.stringify(r.body));
  r = await req('POST', '/api/admin/members/2/leagues', { leagueId: 8 });
  check(r.status === 409, 'Members-page add after close date is locked, got ' + JSON.stringify(r.body));
  r = await req('POST', '/api/admin/registrations/1/status', { status: 'added' });
  check(r.status === 409, 'pre-close pending sign-up cannot be added after close, got ' + JSON.stringify(r.body));
  check(rosterOf(8) === 1, 'locked roster untouched by every refused add');

  // Switch-closed league: locked too.
  r = await req('POST', '/api/admin/leagues/9/players', { personId: 2 });
  check(r.status === 409 && String(r.body.error).includes('Open registration in Admin'),
    'Admin Players add while switch closed is locked, got ' + JSON.stringify(r.body));
  r = await req('POST', '/api/leagues/9/registrations', {
    name: 'Late Larry', duprId: 'LAT001', duprRating: 3.5,
    membershipType: 'member', email: 'larry@example.com', phone: '2295550104',
  });
  check(r.status === 409 && r.body.error === 'Registration for this league is closed.',
    'public join while switch closed is 409, got ' + JSON.stringify(r.body));

  // Deliberate reopen: extend the close date, then adds work again.
  r = await req('PATCH', '/api/admin/leagues/8', { registrationCloseDate: '2999-12-19' });
  check(r.status === 200, 'extending the close date saves, got ' + JSON.stringify(r.body));
  r = await req('POST', '/api/admin/registrations/1/status', { status: 'added' });
  check(r.status === 200 && rosterOf(8) === 2, 'pending sign-up adds after deliberate reopen');
  // Clearing the date also works.
  r = await req('PATCH', '/api/admin/leagues/8', { registrationCloseDate: null });
  check(r.status === 200 && leagues.get(8).registration_close_date === null, 'clearing the close date saves');
  r = await req('PATCH', '/api/admin/leagues/8', { registrationCloseDate: 'not-a-date' });
  check(r.status === 400, 'bad close date on edit is a 400');

  // Create stores the close date; blank stores null.
  r = await req('POST', '/api/admin/leagues', {
    name: 'Close Date League', type: 'Advanced', skill: '3.5-4.49', format: 'Coed Doubles',
    day: 'Saturday', time: '18:30', season: 'Winter 2026',
    startDate: '2027-01-02', stopDate: '2027-02-20', maxPlayers: 36,
    registrationCloseDate: '2026-12-19',
  });
  check(r.status === 201 && r.body.league.registration_close_date === '2026-12-19',
    'create stores the close date, got ' + JSON.stringify(r.body));
  r = await req('POST', '/api/admin/leagues', {
    name: 'No Date League', type: 'Advanced', skill: '3.5-4.49', format: 'Coed Doubles',
    day: 'Saturday', time: '18:30', season: 'Winter 2026',
    startDate: '2027-01-02', stopDate: '2027-02-20', maxPlayers: 36,
  });
  check(r.status === 201 && r.body.league.registration_close_date === null,
    'create without a close date stores null, got ' + JSON.stringify(r.body));

  server.close();
  console.log(`\nAll registration-close tests passed (${count} assertions).`);
  process.exit(0);
})().catch((e) => {
  console.error(e);
  try { server.close(); } catch { /* already closed */ }
  process.exit(1);
});
