'use strict';
// Membership gate — joining a league requires an MPA member record.
//
// The public join form used to accept anyone: POST /leagues/:id/registrations
// created only a registrations row, no member record. That is how Kari
// Neal's test sign-up got onto the test-league roster without a
// membership (she has since been added as a member, id 26). From now on
// the gate is closed: the server rejects a sign-up with no matching
// members row (403), and the join page sends non-members to Become a
// Member first instead of showing the sign-up form. Admin add-to-roster
// is untouched — Alan is the gatekeeper there.
//
// Roster guard (2026-11-30): the pending/confirmed duplicate guard
// stopped seeing a row once Alan added it, so Ryley McCoy and Lisa
// Demott each got a second registration row. A second check now looks
// at the live roster (player_leagues): a rostered player re-signing up
// gets 409 "You're already in this league.", and the join page shows
// the friendly "already in" notice. A player removed from the roster
// can sign up again — the check is against the roster, not an old
// 'added' registration row.
//
// Stubs ../db + ../lib/auth before the router loads, then exercises the
// real registration endpoint against an in-memory pool, and extracts the
// real client helpers (joinIsMember, joinMemberFirstHtml) from app.js.
//
// Gate tightening (2026-12-02): the gate used to match a DUPR ID OR a
// name, so Jana Wear signed up for the test league with Michael Lane
// Wear's DUPR ID (EWVLJJ) and sailed through on his member row,
// landing on the roster with no member record of her own. Now the
// gate is name-only: the signer-upper must be a member under their own
// name. A DUPR ID belonging to someone else no longer passes; a member
// signing up with a newly added DUPR ID still passes, by name.
// Run: node scripts/test-member-gate.js
const assert = require('assert');
const express = require('express');
const fs = require('fs');

// ---- in-memory state -------------------------------------------------------
const members = [
  { id: 1, person_id: 1, name: 'Alan Cortez', dupr_id: '7D6WR0', dupr_rating: 3.608, self_rated: false },
  { id: 2, person_id: 2, name: 'Kari Neal', dupr_id: 'MEDK5G', dupr_rating: 3.9, self_rated: false },
  { id: 3, person_id: 3, name: 'Aholiba Dillard', dupr_id: null, dupr_rating: 3.0, self_rated: true },
  { id: 4, person_id: 4, name: 'Donna Senkbeil', dupr_id: null, dupr_rating: 3.5, self_rated: true },
  { id: 5, person_id: 5, name: 'Rostered Ray', dupr_id: 'RAY123', dupr_rating: 3.5, self_rated: false },
  { id: 6, person_id: 6, name: 'Confirmed Connie', dupr_id: 'CON123', dupr_rating: 3.5, self_rated: false },
  { id: 7, person_id: 7, name: 'Michael Lane Wear', dupr_id: 'EWVLJJ', dupr_rating: 3.486, self_rated: false },
];
// The live roster (player_leagues): Ray starts on it for league 5;
// Connie is not on any roster. Mutated by the roster-guard tests.
const playerLeagues = [{ person_id: 5, league_id: 5 }];
// Michael Lane Wear is the member whose DUPR ID Jana Wear borrowed
// (2026-12-02): she signed up with EWVLJJ and the old OR gate let
// her through on his member row. He is a member in his own right.
const people = members.map((m) => ({ id: m.person_id, name: m.name }));
const leagues = new Map([
  [5, { id: 5, name: 'Test League', skill: 'Open', max_players: 36, deleted_at: null }],
  [6, { id: 6, name: 'Banded League', skill: '3.5-4.49', max_players: 36, deleted_at: null }],
  [7, { id: 7, name: 'Closed League', skill: 'Open', max_players: 36, deleted_at: null }],
]);
const leagueSettings = new Map([
  [5, { registration_open: true }],
  [6, { registration_open: true }],
  [7, { registration_open: false }],
]);
// A pre-existing pending registration for a non-member, from before the
// gate — the gate must never touch existing rows.
const registrations = [
  { id: 1, person_id: null, name: 'Old Timer', league_id: 5, dupr_id: 'OLD123', dupr_rating: 3.0, membership_type: 'member', email: 'old@example.com', phone: '2295550000', self_rated: false, status: 'pending' },
];
let nextRegId = 2;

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

    if (sql === 'SELECT * FROM leagues WHERE id = $1 AND deleted_at IS NULL') {
      const l = leagues.get(+params[0]);
      return { rows: l ? [l] : [], rowCount: l ? 1 : 0 };
    }
    if (sql === 'SELECT registration_open FROM league_settings WHERE league_id = $1') {
      const s = leagueSettings.get(+params[0]);
      return { rows: s ? [s] : [], rowCount: s ? 1 : 0 };
    }
    // Membership gate: name only. The old DUPR-OR-name query is gone —
    // a DUPR ID belonging to someone else must not pass, so the stub
    // has no DUPR branch at all: if the server ever issues the old
    // query again, the stub throws 'unhandled SQL' and the test fails.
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
    // Roster guard: the live roster (player_leagues), not registration rows.
    if (sql === 'SELECT 1 FROM player_leagues WHERE league_id = $1 AND person_id = $2') {
      const found = playerLeagues.filter((x) => x.league_id === +params[0] && x.person_id === +params[1]);
      return { rows: found, rowCount: found.length };
    }
    // League threshold: the roster count for the full check. Every
    // league here is far from full, so the check always passes.
    if (sql === 'SELECT COUNT(*)::int AS n FROM player_leagues WHERE league_id = $1') {
      const n = playerLeagues.filter((x) => x.league_id === +params[0]).length;
      return { rows: [{ n }], rowCount: 1 };
    }
    if (sql.startsWith('INSERT INTO registrations')) {
      const row = {
        id: nextRegId++, person_id: params[0], name: params[1], league_id: params[2],
        dupr_id: params[3], dupr_rating: params[4], membership_type: params[5],
        email: params[6], phone: params[7], self_rated: params[8], status: 'pending',
      };
      registrations.push(row);
      return { rows: [row], rowCount: 1 };
    }
    throw new Error('unhandled SQL in stub pool: ' + sql);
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
const MEMBER_FIRST = 'You need to be an MPA member first — join MPA, then sign up for the league.';

(async () => {
  server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.on('listening', r));

  // --- server gate: members get in ------------------------------------------
  let r = await req('POST', '/api/leagues/5/registrations', {
    name: 'Alan Cortez', duprId: '7D6WR0', duprRating: 3.608,
    membershipType: 'member', email: 'alan@example.com', phone: '2295550100',
  });
  check(r.status === 201, 'DUPR member signs up (201), got ' + r.status + ' ' + JSON.stringify(r.body));
  check(r.body.registration && r.body.registration.person_id === 1, 'member registration links the person row');
  check(registrations.length === 2, 'one registration inserted, got ' + registrations.length);

  r = await req('POST', '/api/leagues/5/registrations', {
    name: 'Aholiba Dillard', selfRated: true, selfRating: 3.0,
    membershipType: 'member', email: 'aholiba@example.com', phone: '2295550101',
  });
  check(r.status === 201, 'self-rated member signs up by name (201), got ' + r.status);
  check(registrations.length === 3, 'self-rated member registration inserted');

  // Member who later got a DUPR account: the DUPR ID matches nothing, but
  // the name matches her member row — the OR in the gate lets her in.
  r = await req('POST', '/api/leagues/5/registrations', {
    name: 'Donna Senkbeil', duprId: 'ZZZ999', duprRating: 3.5,
    membershipType: 'member', email: 'donna@example.com', phone: '2295550102',
  });
  check(r.status === 201, 'member with a new DUPR ID signs up by name (201), got ' + r.status);
  check(registrations.length === 4, 'name-matched registration inserted');

  // --- server gate: the duplicate guard still applies ------------------------
  r = await req('POST', '/api/leagues/5/registrations', {
    name: 'Alan Cortez', duprId: '7D6WR0', duprRating: 3.608,
    membershipType: 'member', email: 'alan@example.com', phone: '2295550100',
  });
  check(r.status === 409, 'second pending sign-up for the same member is 409, got ' + r.status);
  check(registrations.length === 4, 'duplicate sign-up inserts nothing');

  // --- server gate: non-members are turned away ------------------------------
  r = await req('POST', '/api/leagues/5/registrations', {
    name: 'New Person', duprId: 'NEW123', duprRating: 3.5,
    membershipType: 'non-member', email: 'new@example.com', phone: '2295550103',
  });
  check(r.status === 403, 'non-member DUPR sign-up is 403, got ' + r.status);
  check(r.body.error === MEMBER_FIRST, 'non-member gets the member-first message, got ' + JSON.stringify(r.body));
  check(registrations.length === 4, 'rejected non-member inserts nothing');

  r = await req('POST', '/api/leagues/5/registrations', {
    name: 'Stranger', selfRated: true, selfRating: 3.0,
    membershipType: 'member', email: 'stranger@example.com', phone: '2295550104',
  });
  check(r.status === 403, 'non-member self-rated sign-up is 403, got ' + r.status);
  check(r.body.error === MEMBER_FIRST, 'self-rated non-member gets the member-first message');
  check(registrations.length === 4, 'rejected self-rated non-member inserts nothing');

  // Case-insensitive name match: a member signing up in different case.
  r = await req('POST', '/api/leagues/5/registrations', {
    name: 'kari neal', duprId: 'MEDK5G', duprRating: 3.9,
    membershipType: 'non-member', email: 'kari@example.com', phone: '2295550105',
  });
  check(r.status === 201, 'member matched by lowercased name + DUPR (201), got ' + r.status);
  check(registrations.length === 5, 'case-insensitive match inserts');

  // --- the other gates still apply, in the same order -------------------------
  r = await req('POST', '/api/leagues/6/registrations', {
    name: 'Alan Cortez', duprId: '7D6WR0', duprRating: 2.5,
    membershipType: 'member', email: 'alan@example.com', phone: '2295550100',
  });
  check(r.status === 400, 'member below the skill band is still 400, got ' + r.status);
  check(String(r.body.error).includes('3.5-4.49'), 'skill error names the band, got ' + JSON.stringify(r.body));
  check(registrations.length === 5, 'skill-rejected sign-up inserts nothing');

  r = await req('POST', '/api/leagues/7/registrations', {
    name: 'Alan Cortez', duprId: '7D6WR0', duprRating: 3.608,
    membershipType: 'member', email: 'alan@example.com', phone: '2295550100',
  });
  check(r.status === 409, 'closed league still 409, got ' + r.status);
  check(registrations.length === 5, 'closed-league sign-up inserts nothing');

  // --- server: the roster guard (duplicate sign-ups after being added) -------
  // Ryley McCoy and Lisa Demott each got a second registration row
  // because the pending/confirmed guard stops seeing a row once Alan
  // adds it. The roster check closes that hole: it looks at the live
  // roster (player_leagues), so a removed player can still sign up again.
  // A 'confirmed' row still blocks, with the original message.
  registrations.push({
    id: nextRegId++, person_id: 6, name: 'Confirmed Connie', league_id: 5,
    dupr_id: 'CON123', dupr_rating: 3.5, membership_type: 'member',
    email: 'connie@example.com', phone: '2295550112', self_rated: false, status: 'confirmed',
  });
  let before = registrations.length;
  r = await req('POST', '/api/leagues/5/registrations', {
    name: 'Confirmed Connie', duprId: 'CON123', duprRating: 3.5,
    membershipType: 'member', email: 'connie@example.com', phone: '2295550112',
  });
  check(r.status === 409, 'confirmed duplicate is still 409, got ' + r.status);
  check(r.body.error === 'That name already has a pending sign-up for this league.',
    'confirmed duplicate keeps the original message, got ' + JSON.stringify(r.body));
  check(registrations.length === before, 'confirmed duplicate inserts nothing');

  // Ray is on the roster for league 5 with no pending/confirmed row —
  // the old guard would have let him straight through.
  before = registrations.length;
  r = await req('POST', '/api/leagues/5/registrations', {
    name: 'Rostered Ray', duprId: 'RAY123', duprRating: 3.5,
    membershipType: 'member', email: 'ray@example.com', phone: '2295550111',
  });
  check(r.status === 409, 'rostered member re-signing up is 409, got ' + r.status);
  check(r.body.error === "You're already in this league.",
    'rostered member gets the already-in message, got ' + JSON.stringify(r.body));
  check(registrations.length === before, 'rostered re-sign-up inserts nothing');

  // Removed from the roster, old 'added' registration row still on file:
  // the live roster is empty, so signing up again works.
  playerLeagues.length = 0;
  registrations.push({
    id: nextRegId++, person_id: 5, name: 'Rostered Ray', league_id: 5,
    dupr_id: 'RAY123', dupr_rating: 3.5, membership_type: 'member',
    email: 'ray@example.com', phone: '2295550111', self_rated: false, status: 'added',
  });
  before = registrations.length;
  r = await req('POST', '/api/leagues/5/registrations', {
    name: 'Rostered Ray', duprId: 'RAY123', duprRating: 3.5,
    membershipType: 'member', email: 'ray@example.com', phone: '2295550111',
  });
  check(r.status === 201, 'removed-from-roster member can sign up again (201), got ' + r.status);
  check(registrations.length === before + 1, 're-sign-up after removal inserts');

  // --- server gate: someone else's DUPR ID does not pass -------------------
  // Jana Wear (2026-12-02) signed up for the test league with Michael
  // Lane Wear's DUPR ID (EWVLJJ) and the old OR gate let her through
  // on his member row — she landed on the roster with no member record.
  // The tightened gate is name-only, so the same sign-up is now 403.
  before = registrations.length;
  r = await req('POST', '/api/leagues/5/registrations', {
    name: 'Jana Wear', duprId: 'EWVLJJ', duprRating: 3.486,
    membershipType: 'member', email: 'jana@example.com', phone: '2295550113',
  });
  check(r.status === 403, "someone else's DUPR ID is 403, got " + r.status + ' ' + JSON.stringify(r.body));
  check(r.body.error === MEMBER_FIRST, "borrowed-DUPR sign-up gets the member-first message, got " + JSON.stringify(r.body));
  check(registrations.length === before, 'rejected borrowed-DUPR sign-up inserts nothing');

  // The DUPR ID's rightful owner still passes — by name, as before.
  before = registrations.length;
  r = await req('POST', '/api/leagues/5/registrations', {
    name: 'Michael Lane Wear', duprId: 'EWVLJJ', duprRating: 3.486,
    membershipType: 'member', email: 'michael@example.com', phone: '2295550114',
  });
  check(r.status === 201, 'the DUPR ID owner signs up (201), got ' + r.status);
  check(registrations.length === before + 1, 'owner registration inserts');

  // --- existing registrations are untouched -----------------------------------
  const old = registrations.find((x) => x.name === 'Old Timer');
  check(old && old.status === 'pending' && old.person_id === null,
    'pre-existing non-member registration is untouched by the gate');

  // --- client: extract the real helpers from app.js ---------------------------
  const appJs = fs.readFileSync(require.resolve('../public/app.js'), 'utf8');
  const memberFirstSrc = appJs.match(/function joinMemberFirstHtml\(\) \{[\s\S]*?\n\}/);
  const isMemberSrc = appJs.match(/async function joinIsMember\(body\) \{[\s\S]*?\n\}/);
  assert.ok(memberFirstSrc, 'joinMemberFirstHtml must exist in public/app.js');
  assert.ok(isMemberSrc, 'joinIsMember must exist in public/app.js');
  const clientMembers = [
    { name: 'Alan Cortez', dupr_id: '7D6WR0' },
    { name: 'Kari Neal', dupr_id: 'MEDK5G' },
    { name: 'Aholiba Dillard', dupr_id: null },
    { name: 'Donna Senkbeil', dupr_id: null },
    { name: 'Michael Lane Wear', dupr_id: 'EWVLJJ' },
  ];
  const apiStub = async (path) => {
    if (path.startsWith('/api/members/by-dupr/')) {
      const id = decodeURIComponent(path.slice('/api/members/by-dupr/'.length));
      const m = clientMembers.find((x) => x.dupr_id === id);
      if (!m) throw new Error('No member with that DUPR ID.');
      return { member: m };
    }
    if (path.startsWith('/api/members/search?q=')) {
      const q = decodeURIComponent(path.slice('/api/members/search?q='.length)).toLowerCase();
      return { members: clientMembers.filter((x) => x.name.toLowerCase().includes(q)) };
    }
    throw new Error('unexpected api path: ' + path);
  };
  const { joinIsMember, joinMemberFirstHtml } = new Function(
    'api', `${memberFirstSrc[0]}\n${isMemberSrc[0]}\nreturn { joinIsMember, joinMemberFirstHtml };`
  )(apiStub);

  check(await joinIsMember({ duprId: '7D6WR0', name: 'Alan Cortez' }) === true,
    'client: DUPR member passes the check');
  check(await joinIsMember({ duprId: 'ZZZ999', name: 'Donna Senkbeil' }) === true,
    'client: member with a new DUPR ID passes by name');
  check(await joinIsMember({ duprId: 'NEW123', name: 'New Person' }) === false,
    'client: non-member fails the check');
  check(await joinIsMember({ duprId: null, name: 'Aholiba Dillard' }) === true,
    'client: self-rated member passes by name');
  check(await joinIsMember({ duprId: null, name: 'Stranger' }) === false,
    'client: self-rated non-member fails the check');
  check(await joinIsMember({ duprId: null, name: 'Kari' }) === false,
    'client: a partial name is not a match (search is substring, the check is exact)');
  check(await joinIsMember({ duprId: '7D6WR0', name: 'Someone Else' }) === false,
    'client: a DUPR ID belonging to someone else does not pass');
  check(await joinIsMember({ duprId: 'EWVLJJ', name: 'Jana Wear' }) === false,
    'client: Jana Wear with Michael Lane Wear\'s DUPR ID fails the check');
  check(await joinIsMember({ duprId: 'EWVLJJ', name: 'Michael Lane Wear' }) === true,
    'client: the DUPR ID owner passes by name');
  const throwingApi = async () => { throw new Error('offline'); };
  const { joinIsMember: joinIsMemberOffline } = new Function(
    'api', `${isMemberSrc[0]}\nreturn { joinIsMember };`
  )(throwingApi);
  check(await joinIsMemberOffline({ duprId: '7D6WR0', name: 'Alan Cortez' }) === false,
    'client: lookup failure fails closed (not a member)');

  const card = joinMemberFirstHtml();
  check(card.includes('#/members'), 'member-first card links to Become a Member');
  check(card.includes('Become a free MPA member'), 'member-first card has the Become a Member button');
  check(card.includes('MPA member first'), 'member-first card carries the member-first message');
  check(card.includes('id="j-mf-back"'), 'member-first card has a Back button');

  // --- client: the old wording is gone, the new wiring is in ------------------
  check(!appJs.includes("you'll become a free MPA member"),
    'old "become a free member on sign-up" wording is gone from the join flow');
  check(!appJs.includes('they become a free member when they sign up'),
    'old "become a member on sign-up" comment is gone');
  check((appJs.match(/joinMemberFirstHtml\(\)/g) || []).length === 4,
    'joinMemberFirstHtml has 1 definition + 3 call sites (Step 1 miss, submit pre-check, submit 403)');
  check((appJs.match(/id="j-mf-back"/g) || []).length === 1,
    'the Back button is defined once in the card helper');
  check((appJs.match(/j-mf-back/g) || []).length === 4,
    'the Back button is wired at all 3 card sites + defined once');
  check(appJs.indexOf('await joinIsMember(body)') < appJs.indexOf('api(`/api/leagues/${lid}/registrations`'),
    'submit checks membership before POSTing the registration');
  check(appJs.includes("includes('MPA member first')"),
    'submit renders the member-first card on the server 403');
  check(appJs.includes("includes('already in this league')"),
    'submit renders the already-in notice on the roster 409');
  // Step 1 DUPR-mode check: a by-DUPR hit only fills in the name when
  // it is this device's own member — never someone else's name.
  check(appJs.includes('ownDupr'),
    'Step 1 only welcomes back the device\'s own DUPR owner (ownDupr check)');
  check(appJs.includes('That DUPR ID is on file'),
    'Step 1 shows the neutral note when the DUPR ID belongs to someone else');
  check(appJs.includes("You're already in "),
    'already-in notice names the league the player is already in');

  // --- server: the gate lives only in the public sign-up ----------------------
  const peopleJs = fs.readFileSync(require.resolve('../server/routes/people.js'), 'utf8');
  check(peopleJs.includes('SELECT id, person_id FROM members WHERE lower(name) = lower($1) LIMIT 1'),
    'gate query is name-only (the signer-upper must be a member under their own name)');
  check(!peopleJs.includes('lower(dupr_id) = lower($1) OR lower(name) = lower($2)'),
    'the old DUPR-OR-name gate query is gone');
  check(peopleJs.includes('Jana Wear'),
    'gate comment records the Jana Wear case that forced the tightening');
  check((peopleJs.match(/MPA member first/g) || []).length === 1,
    'the member-first message appears exactly once server-side (the public gate)');
  check((peopleJs.match(/already in this league/g) || []).length === 1,
    'the already-in message appears exactly once server-side (the roster guard)');
  check(peopleJs.includes('SELECT 1 FROM player_leagues WHERE league_id = $1 AND person_id = $2'),
    'roster guard checks the live roster (player_leagues)');
  check(peopleJs.includes("router.post('/admin/registrations/:id/status'"),
    'Admin registration-status endpoint still exists');
  check(peopleJs.includes('findOrCreatePerson(client, {'),
    'Admin add-to-roster still creates/links the person (no member check there)');

  server.close();
  console.log(`\nAll member-gate tests passed (${count} assertions).`);
  process.exit(0);
})().catch((e) => {
  console.error(e);
  try { server.close(); } catch { /* already closed */ }
  process.exit(1);
});
