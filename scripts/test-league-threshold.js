'use strict';
// League threshold — when a league's roster hits its set max, the league
// is full. After that, anyone who tries to join goes to MPA members, NOT
// a league registration; the only way in is Alan adding them by hand
// from the Members page, with a confirm, even when full. Every roster
// add asks first — both Admin add paths used to be one click with no
// confirm, and nothing enforced the cap when adding (Bryan Gibson was
// added to the test league by accident, making its roster 37 over the
// 36 cap; Donna Bennett sits in Registrations waiting while it is full).
//
// Registration closing is Alan's choice only (2026-12-03): the
// auto-close that used to fire when a roster insert filled a league
// was removed — a filling insert leaves registration open, and only
// Alan closes it via the Registration switch. The green Registration
// tab keeps its red-white frame while the roster is over its limit,
// as the warning. On Admin the full league's Registrations section
// gets a red-and-white striped frame.
//
// Stubs ../db + ../lib/auth before the routers load, then exercises the
// real endpoints against an in-memory pool, and checks the real client
// code (join-page full card, add confirms, Members-page add row, stripes)
// in app.js / styles.css.
// Run: node scripts/test-league-threshold.js
const assert = require('assert');
const express = require('express');
const fs = require('fs');

// ---- in-memory state -------------------------------------------------------
const members = [
  { id: 1, person_id: 1, name: 'Alan Cortez', dupr_id: '7D6WR0', dupr_rating: 3.608, self_rated: false },
  { id: 2, person_id: 2, name: 'Kari Neal', dupr_id: 'MEDK5G', dupr_rating: 3.9, self_rated: false },
  { id: 32, person_id: 32, name: 'Donna Bennett', dupr_id: null, dupr_rating: 2.5, self_rated: true },
  { id: 10, person_id: 10, name: 'Fill One', dupr_id: 'FIL001', dupr_rating: 3.5, self_rated: false },
  { id: 11, person_id: 11, name: 'Fill Two', dupr_id: 'FIL002', dupr_rating: 3.5, self_rated: false },
  { id: 12, person_id: 12, name: 'Fill Three', dupr_id: 'FIL003', dupr_rating: 3.5, self_rated: false },
  { id: 13, person_id: 13, name: 'Fill Four', dupr_id: 'FIL004', dupr_rating: 3.5, self_rated: false },
  { id: 14, person_id: 14, name: 'Fill Five', dupr_id: 'FIL005', dupr_rating: 3.5, self_rated: false },
  { id: 15, person_id: 15, name: 'Override Olivia', dupr_id: 'OVR001', dupr_rating: 3.5, self_rated: false },
  { id: 16, person_id: 16, name: 'Already Amy', dupr_id: 'ALR001', dupr_rating: 3.5, self_rated: false },
  { id: 17, person_id: 17, name: 'Tiny Tess', dupr_id: 'TIN001', dupr_rating: 3.5, self_rated: false },
];
const people = members.map((m) => ({
  id: m.person_id, name: m.name, dupr_id: m.dupr_id, dupr_rating: m.dupr_rating,
  dupr_profile_url: null, phone_type: null,
}));
const leagues = new Map([
  [5, { id: 5, name: 'Test League', skill: 'Open', max_players: 36, deleted_at: null }],
  [6, { id: 6, name: 'Small League', skill: 'Open', max_players: 4, deleted_at: null }],
  [7, { id: 7, name: 'Tiny League', skill: 'Open', max_players: 2, deleted_at: null }],
]);
const leagueSettings = new Map([
  [5, { registration_open: true }],
  [6, { registration_open: true }],
  [7, { registration_open: true }],
]);
// League 5 starts 3/36, league 6 starts 3/4, league 7 starts 1/2.
const playerLeagues = [
  { person_id: 1, league_id: 5, fee_waived: false },
  { person_id: 2, league_id: 5, fee_waived: false },
  { person_id: 16, league_id: 5, fee_waived: false },
  { person_id: 10, league_id: 6, fee_waived: false },
  { person_id: 11, league_id: 6, fee_waived: false },
  { person_id: 12, league_id: 6, fee_waived: false },
  { person_id: 1, league_id: 7, fee_waived: false },
];
const registrations = [];
let nextRegId = 1;
let nextPersonId = 100;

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
    if (sql === 'SELECT max_players FROM leagues WHERE id = $1') {
      const l = leagues.get(+params[0]);
      return { rows: l ? [{ max_players: l.max_players }] : [], rowCount: l ? 1 : 0 };
    }
    if (sql === 'SELECT registration_open FROM league_settings WHERE league_id = $1') {
      const s = leagueSettings.get(+params[0]);
      return { rows: s ? [s] : [], rowCount: s ? 1 : 0 };
    }
    if (sql === 'SELECT id, person_id FROM members WHERE lower(name) = lower($1) LIMIT 1') {
      const found = members.find((m) => m.name.toLowerCase() === String(params[0]).toLowerCase());
      return { rows: found ? [found] : [], rowCount: found ? 1 : 0 };
    }
    if (sql === "SELECT id FROM registrations WHERE league_id = $1 AND lower(name) = lower($2) AND status IN ('pending','confirmed')") {
      const found = registrations.filter((r) =>
        r.league_id === +params[0] && r.name.toLowerCase() === String(params[1]).toLowerCase() &&
        (r.status === 'pending' || r.status === 'confirmed'));
      return { rows: found, rowCount: found.length };
    }
    if (sql === 'SELECT id FROM people WHERE lower(name) = lower($1)') {
      const found = people.filter((p) => p.name.toLowerCase() === String(params[0]).toLowerCase());
      return { rows: found, rowCount: found.length };
    }
    if (sql === 'SELECT * FROM people WHERE lower(name) = lower($1)') {
      const found = people.filter((p) => p.name.toLowerCase() === String(params[0]).toLowerCase());
      return { rows: found, rowCount: found.length };
    }
    if (sql === 'SELECT * FROM people WHERE id = $1') {
      const found = people.find((p) => p.id === +params[0]);
      return { rows: found ? [found] : [], rowCount: found ? 1 : 0 };
    }
    if (sql === 'SELECT * FROM members WHERE id = $1') {
      const found = members.find((m) => m.id === +params[0]);
      return { rows: found ? [found] : [], rowCount: found ? 1 : 0 };
    }
    if (sql === 'SELECT 1 FROM player_leagues WHERE league_id = $1 AND person_id = $2') {
      const found = playerLeagues.filter((x) => x.league_id === +params[0] && x.person_id === +params[1]);
      return { rows: found, rowCount: found.length };
    }
    if (sql === 'SELECT COUNT(*)::int AS n FROM player_leagues WHERE league_id = $1') {
      const n = playerLeagues.filter((x) => x.league_id === +params[0]).length;
      return { rows: [{ n }], rowCount: 1 };
    }
    if (sql === 'SELECT * FROM registrations WHERE id = $1') {
      const found = registrations.find((r) => r.id === +params[0]);
      return { rows: found ? [found] : [], rowCount: found ? 1 : 0 };
    }
    if (sql.startsWith('UPDATE people SET dupr_id = COALESCE')) {
      const p = people.find((x) => x.id === +params[0]);
      if (p) {
        p.dupr_id = p.dupr_id || params[1];
        p.dupr_rating = p.dupr_rating == null ? params[2] : p.dupr_rating;
        p.dupr_profile_url = p.dupr_profile_url || params[3];
      }
      return { rows: [], rowCount: 1 };
    }
    if (sql.startsWith('INSERT INTO people')) {
      const row = { id: nextPersonId++, name: params[0], dupr_id: params[1], dupr_rating: params[2], dupr_profile_url: params[3], phone_type: null };
      people.push(row);
      return { rows: [row], rowCount: 1 };
    }
    if (sql.startsWith('INSERT INTO registrations')) {
      const row = {
        id: nextRegId++, person_id: params[0], name: params[1], league_id: params[2],
        dupr_id: params[3], dupr_rating: params[4], membership_type: params[5],
        email: params[6], phone: params[7], self_rated: params[8], status: 'pending',
        fee_waived: false,
      };
      registrations.push(row);
      return { rows: [row], rowCount: 1 };
    }
    if (sql === 'INSERT INTO player_leagues (person_id, league_id, fee_waived) VALUES ($1,$2,$3) ON CONFLICT (person_id, league_id) DO UPDATE SET fee_waived = EXCLUDED.fee_waived') {
      const found = playerLeagues.find((x) => x.person_id === +params[0] && x.league_id === +params[1]);
      if (found) found.fee_waived = params[2];
      else playerLeagues.push({ person_id: +params[0], league_id: +params[1], fee_waived: params[2] });
      return { rows: [], rowCount: 1 };
    }
    if (sql === 'INSERT INTO player_leagues (person_id, league_id, joined_at, start_rank) VALUES ($1,$2, COALESCE($3, now()), $4) ON CONFLICT (person_id, league_id) DO NOTHING RETURNING *') {
      const found = playerLeagues.find((x) => x.person_id === +params[0] && x.league_id === +params[1]);
      if (found) return { rows: [], rowCount: 0 };
      const row = { person_id: +params[0], league_id: +params[1], fee_waived: false, start_rank: params[3] };
      playerLeagues.push(row);
      return { rows: [row], rowCount: 1 };
    }
    if (sql === 'INSERT INTO player_leagues (person_id, league_id, fee_waived, start_rank) VALUES ($1,$2,FALSE,$3) ON CONFLICT (person_id, league_id) DO NOTHING') {
      const found = playerLeagues.find((x) => x.person_id === +params[0] && x.league_id === +params[1]);
      if (found) return { rows: [], rowCount: 0 };
      playerLeagues.push({ person_id: +params[0], league_id: +params[1], fee_waived: false, start_rank: params[2] });
      return { rows: [], rowCount: 1 };
    }
    if (sql === 'UPDATE registrations SET person_id = $1 WHERE id = $2') {
      const r = registrations.find((x) => x.id === +params[1]);
      if (r) r.person_id = params[0];
      return { rows: [], rowCount: 1 };
    }
    if (sql === 'UPDATE registrations SET status = $1 WHERE id = $2') {
      const r = registrations.find((x) => x.id === +params[1]);
      if (r) r.status = params[0];
      return { rows: [], rowCount: 1 };
    }
    if (sql === 'INSERT INTO league_settings (league_id, registration_open) VALUES ($1, FALSE) ON CONFLICT (league_id) DO UPDATE SET registration_open = FALSE') {
      leagueSettings.set(+params[0], { registration_open: false });
      return { rows: [], rowCount: 1 };
    }
    if (sql === 'DELETE FROM player_leagues WHERE league_id = $1 AND person_id = $2') {
      const i = playerLeagues.findIndex((x) => x.league_id === +params[0] && x.person_id === +params[1]);
      if (i >= 0) playerLeagues.splice(i, 1);
      return { rows: [], rowCount: 1 };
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
const rosterOf = (leagueId) => playerLeagues.filter((x) => x.league_id === leagueId).length;
const FULL_PUBLIC = 'This league is full — join MPA and the organizer can add you if a spot opens.';

(async () => {
  server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.on('listening', r));

  // --- public join: a non-full league still takes sign-ups -------------------
  let r = await req('POST', '/api/leagues/5/registrations', {
    name: 'Donna Bennett', selfRated: true, selfRating: 2.5,
    membershipType: 'member', email: 'donna@example.com', phone: '2295550100',
  });
  check(r.status === 201, 'member signs up for a non-full league (201), got ' + r.status + ' ' + JSON.stringify(r.body));
  check(registrations.length === 1, 'one registration inserted, got ' + registrations.length);
  const donnaReg = registrations[0].id;

  // --- Admin Players add that FILLS a league leaves registration open --------
  // League 6 is 3/4. Adding Fill Four fills it — registration stays open
  // (closing is Alan's choice only, 2026-12-03).
  r = await req('POST', '/api/admin/leagues/6/players', { personId: 13 });
  check(r.status === 201, 'Players add that fills the league is 201, got ' + r.status + ' ' + JSON.stringify(r.body));
  check(rosterOf(6) === 4, 'league 6 roster is now 4/4, got ' + rosterOf(6));
  check(leagueSettings.get(6).registration_open === true, 'filling the league leaves registration open');
  check(r.body.registrationClosed === false, 'the add reports registrationClosed=false, got ' + JSON.stringify(r.body));

  // --- public join: a full league turns sign-ups away, no row made ----------
  let before = registrations.length;
  r = await req('POST', '/api/leagues/6/registrations', {
    name: 'Fill Five', duprId: 'FIL005', duprRating: 3.5,
    membershipType: 'member', email: 'five@example.com', phone: '2295550101',
  });
  check(r.status === 409, 'sign-up for a full league is 409, got ' + r.status + ' ' + JSON.stringify(r.body));
  check(r.body.error === FULL_PUBLIC, 'full-league sign-up gets the join-MPA message, got ' + JSON.stringify(r.body));
  check(registrations.length === before, 'rejected full-league sign-up inserts nothing');

  // --- Admin Players add to a full league is refused --------------------------
  before = rosterOf(6);
  r = await req('POST', '/api/admin/leagues/6/players', { personId: 14 });
  check(r.status === 409, 'Players add to a full league is 409, got ' + r.status + ' ' + JSON.stringify(r.body));
  check(String(r.body.error).includes('League is full (4/4)'), 'full-league add names the count, got ' + JSON.stringify(r.body));
  check(String(r.body.error).includes('Members page'), 'full-league add points at the Members page, got ' + JSON.stringify(r.body));
  check(rosterOf(6) === before, 'refused add leaves the roster alone');

  // --- registration status -> added on a full league is refused ---------------
  registrations.push({
    id: nextRegId++, person_id: 14, name: 'Fill Five', league_id: 6,
    dupr_id: 'FIL005', dupr_rating: 3.5, membership_type: 'member',
    email: 'five@example.com', phone: '2295550101', self_rated: false, status: 'pending', fee_waived: false,
  });
  const fiveReg = registrations[registrations.length - 1].id;
  before = rosterOf(6);
  r = await req('POST', `/api/admin/registrations/${fiveReg}/status`, { status: 'added' });
  check(r.status === 409, 'Add to league on a full league is 409, got ' + r.status + ' ' + JSON.stringify(r.body));
  check(String(r.body.error).includes('League is full (4/4)'), 'status-add refusal names the count, got ' + JSON.stringify(r.body));
  check(rosterOf(6) === before, 'refused status-add leaves the roster alone');
  check(registrations.find((x) => x.id === fiveReg).status === 'pending', 'refused status-add leaves the registration pending');

  // --- Members-page add is the override: it works when full -------------------
  r = await req('POST', '/api/admin/members/15/leagues', { leagueId: 6 });
  check(r.status === 201, 'Members-page add to a full league succeeds (201), got ' + r.status + ' ' + JSON.stringify(r.body));
  check(rosterOf(6) === 5, 'override puts the roster over the cap (5/4), got ' + rosterOf(6));
  check(r.body.registrationClosed === false, 'override on a full league reports registrationClosed=false, got ' + JSON.stringify(r.body));
  check(leagueSettings.get(6).registration_open === true, 'registration stays open after the override');

  // --- Members-page add: already rostered / missing member / missing league ---
  r = await req('POST', '/api/admin/members/16/leagues', { leagueId: 5 });
  check(r.status === 409, 'Members-page add for an already-rostered member is 409, got ' + r.status + ' ' + JSON.stringify(r.body));
  check(rosterOf(5) === 3, 'already-rostered override adds nobody');
  r = await req('POST', '/api/admin/members/999/leagues', { leagueId: 5 });
  check(r.status === 404, 'Members-page add for a missing member is 404, got ' + r.status + ' ' + JSON.stringify(r.body));
  check(r.body.error === 'Member not found.', 'missing member gets the not-found message, got ' + JSON.stringify(r.body));
  r = await req('POST', '/api/admin/members/15/leagues', { leagueId: 999 });
  check(r.status === 404, 'Members-page add for a missing league is 404, got ' + r.status + ' ' + JSON.stringify(r.body));
  check(r.body.error === 'League not found.', 'missing league gets the not-found message, got ' + JSON.stringify(r.body));

  // --- registration status -> added on a non-full league still works ----------
  r = await req('POST', `/api/admin/registrations/${donnaReg}/status`, { status: 'added' });
  check(r.status === 200, 'Add to league on a non-full league is 200, got ' + r.status + ' ' + JSON.stringify(r.body));
  check(r.body.registrationClosed === false, 'non-filling add reports registrationClosed=false');
  check(rosterOf(5) === 4, 'Donna is now on the league 5 roster (4/36), got ' + rosterOf(5));
  check(leagueSettings.get(5).registration_open === true, 'non-filling add leaves registration open');

  // --- Admin Players add below max: no auto-close ------------------------------
  r = await req('POST', '/api/admin/leagues/5/players', { personId: 14 });
  check(r.status === 201, 'Players add below max is 201, got ' + r.status + ' ' + JSON.stringify(r.body));
  check(r.body.registrationClosed === false, 'below-max add reports registrationClosed=false');
  check(rosterOf(5) === 5, 'league 5 roster is now 5/36, got ' + rosterOf(5));
  check(leagueSettings.get(5).registration_open === true, 'below-max add leaves registration open');

  // --- status -> added that FILLS a league leaves registration open too --------
  // League 7 is 1/2. Tiny Tess has a pending registration there.
  registrations.push({
    id: nextRegId++, person_id: 17, name: 'Tiny Tess', league_id: 7,
    dupr_id: 'TIN001', dupr_rating: 3.5, membership_type: 'member',
    email: 'tess@example.com', phone: '2295550102', self_rated: false, status: 'pending', fee_waived: false,
  });
  const tessReg = registrations[registrations.length - 1].id;
  r = await req('POST', `/api/admin/registrations/${tessReg}/status`, { status: 'added' });
  check(r.status === 200, 'status-add that fills the league is 200, got ' + r.status + ' ' + JSON.stringify(r.body));
  check(r.body.registrationClosed === false, 'filling status-add reports registrationClosed=false, got ' + JSON.stringify(r.body));
  check(rosterOf(7) === 2, 'league 7 roster is now 2/2, got ' + rosterOf(7));
  check(leagueSettings.get(7).registration_open === true, 'filling status-add leaves registration open');

  // --- removing a player leaves registration open (it never closed) ------------
  r = await req('DELETE', '/api/admin/leagues/6/players/13');
  check(r.status === 200, 'roster remove is 200, got ' + r.status + ' ' + JSON.stringify(r.body));
  check(rosterOf(6) === 4, 'league 6 roster is back to 4/4, got ' + rosterOf(6));
  check(leagueSettings.get(6).registration_open === true, 'a roster remove leaves registration open (it never closed)');

  // --- client: the join-page full card -----------------------------------------
  const appJs = fs.readFileSync(require.resolve('../public/app.js'), 'utf8');
  const fullSrc = appJs.match(/function joinLeagueFullHtml\(league\) \{[\s\S]*?\n\}/);
  assert.ok(fullSrc, 'joinLeagueFullHtml must exist in public/app.js');
  const { joinLeagueFullHtml } = new Function(
    `${fullSrc[0]}\nreturn { joinLeagueFullHtml };`
  )();
  const card = joinLeagueFullHtml({ player_count: 37, max_players: 36 });
  check(card.includes('This league is full (37/36)'), 'full card names the count, got ' + card);
  check(card.includes('Join MPA'), 'full card sends the joiner to MPA');
  check(card.includes('organizer can add you'), 'full card says the organizer can add them');
  check(card.includes('href="#/members"'), 'full card has the Become a Member button');
  check(joinLeagueFullHtml({ player_count: 4, max_players: 4 }).includes('(4/4)'), 'full card renders other counts');
  check(appJs.includes("includes('league is full')"), 'submit renders the full card on the server 409');
  check(appJs.includes('joinLeagueFullHtml(league)'), 'join page shows the full card before the form');
  check(appJs.includes('joinLeagueFullHtml(leagues.find((l) => l.id === lid))'), 'submit full card shows the picked league');
  check(appJs.includes('const leagueFull = (league.player_count'), 'join page computes fullness from the roster count');

  // --- client: confirms on every roster add --------------------------------------
  check(appJs.includes('Add ${r ? r.name : \'this player\'} to ${league.name}?'),
    'Registrations Add to league asks first');
  check(appJs.includes('Add ${apNameVal} to ${league.name}?'),
    'Players Add to league asks first');
  check(appJs.includes('This fills the league'), 'add confirms say when the add fills the league');
  check(!appJs.includes('registration will close automatically'), 'add confirms no longer say registration closes');
  check(!appJs.includes('closed automatically') && !appJs.includes('closes automatically'),
    'no auto-close wording is left in the client');
  check(appJs.includes("toast('Added to the league.')"),
    'reg-add toasts plainly — no auto-close claim');
  check(appJs.includes("toast('Player added.')"),
    'players-add toasts plainly — no auto-close claim');

  // --- client: Players section shows the count vs the cap -------------------------
  check(appJs.includes('Roster (${roster.length} of ${league.max_players'),
    'Players section shows the roster count vs the cap');

  // --- client: Members Edit form add-to-league row ----------------------------------
  check(appJs.includes('id="me-league-add"'), 'member Edit form has the league dropdown');
  check(appJs.includes('id="me-league-add-btn"'), 'member Edit form has the Add to league button');
  check(appJs.includes("api(`/api/admin/members/${m.id}/leagues`"), 'member Edit form calls the override endpoint');
  check(appJs.includes('is full (${l.player_count}/${l.max_players}). Add ${m.name} anyway?'),
    'full-league override confirm says the league is full');
  check(appJs.includes('Add ${m.name} to ${l.name}?'), 'non-full override confirm asks plainly');
  check(appJs.includes('In: ${(prof.leagues || []).map((x) => x.name).join'), 'member Edit form shows the leagues they are already in');
  check(appJs.includes("toast(`Added to ${l.name}.`)"),
    'member add toasts plainly — no auto-close claim');
  check((appJs.match(/id="me-league-add"/g) || []).length === 1,
    'the league dropdown is defined once, in the member Edit form');
  check((appJs.match(/me-league-add-btn/g) || []).length === 2,
    'the Add to league button is wired once (defined + onclick)');

  // --- client: Registrations stripes + full note (Admin only) -------------------------
  // Stripe rules moved on (Dec 2026 refinement, then Alan 2026-12-03):
  // the frames now follow adminStripeClasses() — Registration red-white
  // when closed OR the roster is over its limit, Registrations red-white
  // when open and someone waits there (yellow-white when closed),
  // Members red-white when over-cap people wait there. The full note
  // text is unchanged.
  check(appJs.includes("section('registrations', 'Registrations'"), 'Registrations section still renders');
  check(appJs.includes('stripes.registrations'), 'Registrations section gets its stripe class from adminStripeClasses');
  check(appJs.includes('stripes.registration'), 'Registration section gets its stripe class from adminStripeClasses');
  check(appJs.includes('stripes.members'), 'Members section gets its stripe class from adminStripeClasses');
  check(appJs.includes('League is full (${roster.length}/${league.max_players})'),
    'Registrations banner names the full count');
  check(appJs.includes('registration closed.'), 'Registrations banner says registration closed');
  check(appJs.includes('new sign-ups are turned away while the league is full'),
    'reopened-while-full banner says sign-ups are still turned away');
  const stylesCss = fs.readFileSync(require.resolve('../public/styles.css'), 'utf8');
  check(stylesCss.includes('.admin-section.stripe-red'),
    'striped-frame rule exists for the red-white frame');
  check(stylesCss.includes('.admin-section.stripe-yellow'),
    'striped-frame rule exists for the yellow-white frame');
  check(stylesCss.includes('repeating-linear-gradient(45deg, #d92b2b 0 12px, #ffffff 12px 24px)'),
    'red stripes are red-and-white');
  check(stylesCss.includes('repeating-linear-gradient(45deg, #f0b429 0 12px, #ffffff 12px 24px)'),
    'yellow stripes are yellow-and-white');
  check(stylesCss.includes('.league-full-note'), 'full-note style exists');

  // --- server: the threshold lives in the shared helpers ------------------------------
  const leagueJs = fs.readFileSync(require.resolve('../server/lib/league.js'), 'utf8');
  check(leagueJs.includes('async function rosterCount'), 'rosterCount helper exists');
  check(leagueJs.includes('async function maybeCloseRegistration'), 'maybeCloseRegistration helper exists');
  check(leagueJs.includes("closing is Alan's choice only"),
    'the no-op records Alan\'s decision');
  check(!leagueJs.includes('INSERT INTO league_settings (league_id, registration_open) VALUES ($1, FALSE)'),
    'the auto-close write is gone from league.js');
  check(!leagueJs.includes('registration_open = TRUE'), 'nothing here ever reopens registration');
  const peopleJs = fs.readFileSync(require.resolve('../server/routes/people.js'), 'utf8');
  check(peopleJs.includes('This league is full — join MPA'), 'public full message exists server-side');
  check(peopleJs.includes('add them from the Members page'), 'admin full message points at the Members page');
  check(peopleJs.includes("router.post('/admin/members/:memberId/leagues'"), 'Members-page override endpoint exists');
  check((peopleJs.match(/maybeCloseRegistration\(client/g) || []).length === 2,
    'maybeCloseRegistration runs on both people.js roster inserts (status-add, members override)');
  check((peopleJs.match(/await assertNotFull\(pool, league\);/g) || []).length === 2,
    'public registration checks fullness in the closed branch and before inserting');
  const apiJs = fs.readFileSync(require.resolve('../server/routes/api.js'), 'utf8');
  check((apiJs.match(/maybeCloseRegistration\(client/g) || []).length === 1,
    'maybeCloseRegistration runs on the Players add');
  check(apiJs.includes('registrationClosed: closed'), 'Players add reports whether it closed registration');
  check(peopleJs.includes('registrationClosed: closed'), 'status-add reports whether it closed registration');
  check(peopleJs.includes('registrationClosed: false'), 'non-insert status change reports registrationClosed=false');

  server.close();
  console.log(`\nAll league-threshold tests passed (${count} assertions).`);
  process.exit(0);
})().catch((e) => {
  console.error(e);
  try { server.close(); } catch { /* already closed */ }
  process.exit(1);
});
