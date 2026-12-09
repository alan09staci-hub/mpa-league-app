'use strict';
// Phone type (iPhone / Android) — recorded, never inferred.
//
// Alan wants to know, per player, whether they're on an iPhone or an
// Android, so he knows whether he can text them from the iMac or needs
// to send from his phone. A phone number cannot say which it is, so the
// type is picked on the join / profile / Admin edit forms and stored on
// the person record (migration 023: people.phone_type, 'iphone' /
// 'android', NULL = unknown). Since Alan (2026-12-08) made it required
// on member sign-up, a fresh sign-up always picks one; NULL = unknown
// now only survives on older records and on the join / profile / edit
// forms, where it is still optional. Every existing member starts unknown —
// nothing is backfilled or guessed. It shows only as a small tag next to
// the name on the Admin Members list and the custom-message picker —
// never on the game-day RSVP lists (players must not see anyone's phone
// type) and never on the public member directory, and it
// changes nothing about who can be texted, the sms: links, or opt-in.
// The Admin Members list also carries two quick-tag buttons next to the
// tag, so Alan can set or clear the type in place without opening the
// Edit form: tapping one PATCHes just the phone type and updates that row
// in place; tapping the active one clears it back to unknown.
//
// Stubs ../db + ../lib/auth before the router loads, then exercises the
// real write endpoints (POST /members, POST /leagues/:id/registrations,
// PATCH /people/:id/profile, PATCH /admin/members/:id) against an
// in-memory pool, extracts the real client helpers (phoneTypeTag,
// phoneTypePickerHtml) from app.js, and pins the payloads + display
// spots statically. Run: node scripts/test-phone-type.js
const assert = require('assert');
const express = require('express');
const fs = require('fs');

// ---- in-memory state (as if migration 023 had run) -------------------------
const people = [
  { id: 1, name: 'Alan Cortez', dupr_id: '7D6WR0', dupr_rating: 3.608, dupr_profile_url: null, phone_type: null, photo_url: null, resides: 'Norman Park, GA', age: 62, country: 'USA' },
  { id: 2, name: 'Pat Profile', dupr_id: 'PAT123', dupr_rating: 3.5, dupr_profile_url: null, phone_type: 'android', photo_url: null, resides: null, age: null, country: null },
  { id: 3, name: 'Amy Admin', dupr_id: 'AMY123', dupr_rating: 3.0, dupr_profile_url: null, phone_type: null, photo_url: null, resides: null, age: null, country: null },
];
const members = [
  { id: 1, person_id: 1, name: 'Alan Cortez', dupr_id: '7D6WR0', dupr_rating: 3.608, self_rated: false, email: 'alan@example.com', phone: '2295550100', is_admin: true, is_ambassador: false, singles_rating: null, skinny_rating: null },
  { id: 2, person_id: 2, name: 'Pat Profile', dupr_id: 'PAT123', dupr_rating: 3.5, self_rated: false, email: 'pat@example.com', phone: '2295550101', is_admin: false, is_ambassador: false, singles_rating: null, skinny_rating: null },
  { id: 3, person_id: 3, name: 'Amy Admin', dupr_id: 'AMY123', dupr_rating: 3.0, self_rated: false, email: 'amy@example.com', phone: '2295550102', is_admin: false, is_ambassador: false, singles_rating: null, skinny_rating: null },
];
const leagues = new Map([
  [5, { id: 5, name: 'Test League', skill: 'Open', max_players: 36, deleted_at: null }],
]);
const leagueSettings = new Map([[5, { registration_open: true }]]);
const registrations = [];
const history = [];
let nextPersonId = 4;
let nextMemberId = 4;
let nextRegId = 1;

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
    // POST /members duplicate-name guard.
    if (sql === 'SELECT id FROM members WHERE lower(name) = lower($1)') {
      const found = members.filter((m) => m.name.toLowerCase() === String(params[0]).toLowerCase());
      return { rows: found, rowCount: found.length };
    }
    // findOrCreatePerson: link or create the person row.
    if (sql === 'SELECT * FROM people WHERE lower(name) = lower($1)') {
      const found = people.filter((p) => p.name.toLowerCase() === String(params[0]).toLowerCase());
      return { rows: found, rowCount: found.length };
    }
    if (sql === 'UPDATE people SET dupr_id = COALESCE(dupr_id, $2), dupr_rating = COALESCE(dupr_rating, $3), dupr_profile_url = COALESCE(dupr_profile_url, $4), updated_at = now() WHERE id = $1') {
      const p = people.find((x) => x.id === +params[0]);
      if (p) {
        if (params[1] != null) p.dupr_id = params[1];
        if (params[2] != null) p.dupr_rating = params[2];
        if (params[3] != null) p.dupr_profile_url = params[3];
      }
      return { rows: [], rowCount: 1 };
    }
    if (sql === 'INSERT INTO people (name, dupr_id, dupr_rating, dupr_profile_url) VALUES ($1,$2,$3,$4) RETURNING *') {
      const row = { id: nextPersonId++, name: params[0], dupr_id: params[1], dupr_rating: params[2], dupr_profile_url: params[3], phone_type: null, photo_url: null, resides: null, age: null, country: null };
      people.push(row);
      return { rows: [row], rowCount: 1 };
    }
    // POST /members: the people-row top-up (phone_type fills in only
    // when a value was given — COALESCE keeps whatever is there).
    if (sql === 'UPDATE people SET photo_url = COALESCE(photo_url, $2), resides = COALESCE(resides, $3), age = COALESCE(age, $4), country = COALESCE(country, $5), phone_type = COALESCE(phone_type, $6), updated_at = now() WHERE id = $1') {
      const p = people.find((x) => x.id === +params[0]);
      if (p) {
        if (params[1] != null) p.photo_url = params[1];
        if (params[2] != null) p.resides = params[2];
        if (params[3] != null) p.age = params[3];
        if (params[4] != null) p.country = params[4];
        if (params[5] != null) p.phone_type = params[5];
      }
      return { rows: [], rowCount: 1 };
    }
    if (sql === 'INSERT INTO members (person_id, name, email, phone, dupr_id, dupr_rating, dupr_profile_url, photo_url, resides, age, country, nickname, gender, height, handed, singles_rating, skinny_rating, self_rated) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18) RETURNING *') {
      const row = {
        id: nextMemberId++, person_id: params[0], name: params[1], email: params[2], phone: params[3],
        dupr_id: params[4], dupr_rating: params[5], dupr_profile_url: params[6], photo_url: params[7],
        resides: params[8], age: params[9], country: params[10], nickname: params[11], gender: params[12],
        height: params[13], handed: params[14], singles_rating: params[15], skinny_rating: params[16],
        self_rated: params[17], is_admin: false, is_ambassador: false, joined_at: new Date().toISOString(),
      };
      members.push(row);
      return { rows: [row], rowCount: 1 };
    }
    if (sql === "INSERT INTO member_rating_history (person_id, rating_type, old_rating, new_rating, changed_by) VALUES ($1, $2, NULL, $3, 'system')") {
      history.push({ person_id: params[0], rating_type: params[1], old_rating: null, new_rating: params[2], changed_by: 'system' });
      return { rows: [], rowCount: 1 };
    }
    // Membership gate, DUPR branch: DUPR match OR name match both count.
    if (sql === 'SELECT id, person_id FROM members WHERE lower(dupr_id) = lower($1) OR lower(name) = lower($2) LIMIT 1') {
      const found = members.find((m) =>
        (m.dupr_id && m.dupr_id.toLowerCase() === String(params[0]).toLowerCase()) ||
        m.name.toLowerCase() === String(params[1]).toLowerCase());
      return { rows: found ? [found] : [], rowCount: found ? 1 : 0 };
    }
    // Membership gate, name branch (self-rated sign-ups).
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
    if (sql === 'SELECT 1 FROM player_leagues WHERE league_id = $1 AND person_id = $2') {
      return { rows: [], rowCount: 0 };
    }
    // League threshold: the roster count for the full check. The stub
    // roster is empty, so the check always passes.
    if (sql === 'SELECT COUNT(*)::int AS n FROM player_leagues WHERE league_id = $1') {
      return { rows: [{ n: 0 }], rowCount: 1 };
    }
    // Join form: a picked phone type is recorded on the person row.
    if (sql === 'UPDATE people SET phone_type = $2, updated_at = now() WHERE id = $1') {
      const p = people.find((x) => x.id === +params[0]);
      if (p) p.phone_type = params[1];
      return { rows: [], rowCount: 1 };
    }
    if (sql === 'INSERT INTO registrations (person_id, name, league_id, dupr_id, dupr_rating, membership_type, email, phone, self_rated) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *') {
      const row = {
        id: nextRegId++, person_id: params[0], name: params[1], league_id: params[2],
        dupr_id: params[3], dupr_rating: params[4], membership_type: params[5],
        email: params[6], phone: params[7], self_rated: params[8], status: 'pending',
      };
      registrations.push(row);
      return { rows: [row], rowCount: 1 };
    }
    // PATCH /profile + PATCH /admin/members: person fetch + old ratings.
    if (sql === 'SELECT * FROM people WHERE id = $1') {
      const found = people.filter((p) => p.id === +params[0]);
      return { rows: found, rowCount: found.length };
    }
    if (sql === 'SELECT dupr_rating, singles_rating, skinny_rating FROM members WHERE person_id = $1') {
      const found = members.filter((m) => m.person_id === +params[0]);
      return { rows: found, rowCount: found.length };
    }
    // PATCH /people/:id/profile now fetches the full member row (for
    // the effective values the required-fields check runs on).
    if (sql === 'SELECT * FROM members WHERE person_id = $1') {
      const found = members.filter((m) => m.person_id === +params[0]);
      return { rows: found, rowCount: found.length };
    }
    // PATCH people update: the CASE sets phone_type only when the key
    // was sent (null clears it back to unknown); otherwise it keeps.
    // $12 clears the DUPR ID on a full Edit save that switches to
    // self-rated (partial updates never set it).
    if (sql === 'UPDATE people SET dupr_id = CASE WHEN $12 THEN NULL ELSE COALESCE($2, dupr_id) END, dupr_rating = COALESCE($3, dupr_rating), dupr_profile_url = COALESCE($4, dupr_profile_url), photo_url = COALESCE($5, photo_url), resides = COALESCE($6, resides), age = COALESCE($7, age), country = COALESCE($8, country), phone_type = CASE WHEN $9 THEN $10 ELSE phone_type END, name = COALESCE($11, name), updated_at = now() WHERE id = $1') {
      const p = people.find((x) => x.id === +params[0]);
      if (p) {
        if (params[11] === true) p.dupr_id = null;
        else if (params[1] != null) p.dupr_id = params[1];
        if (params[2] != null) p.dupr_rating = params[2];
        if (params[3] != null) p.dupr_profile_url = params[3];
        if (params[4] != null) p.photo_url = params[4];
        if (params[5] != null) p.resides = params[5];
        if (params[6] != null) p.age = params[6];
        if (params[7] != null) p.country = params[7];
        if (params[8] === true) p.phone_type = params[9];
        if (params[10] != null) p.name = params[10];
      }
      return { rows: [], rowCount: 1 };
    }
    // PATCH /people/:id/profile emits the same UPDATE without the name
    // (that endpoint never renames) — keep its own branch. Effective
    // DUPR values are written back directly (a switch to self-rated
    // clears the DUPR ID); the rest keep COALESCE.
    if (sql === 'UPDATE people SET dupr_id = $2, dupr_rating = $3, dupr_profile_url = COALESCE($4, dupr_profile_url), photo_url = COALESCE($5, photo_url), resides = COALESCE($6, resides), age = COALESCE($7, age), country = COALESCE($8, country), phone_type = CASE WHEN $9 THEN $10 ELSE phone_type END, updated_at = now() WHERE id = $1') {
      const p = people.find((x) => x.id === +params[0]);
      if (p) {
        p.dupr_id = params[1];
        p.dupr_rating = params[2];
        if (params[3] != null) p.dupr_profile_url = params[3];
        if (params[4] != null) p.photo_url = params[4];
        if (params[5] != null) p.resides = params[5];
        if (params[6] != null) p.age = params[6];
        if (params[7] != null) p.country = params[7];
        if (params[8] === true) p.phone_type = params[9];
      }
      return { rows: [], rowCount: 1 };
    }
    if (sql === 'SELECT id FROM members WHERE person_id = $1') {
      const found = members.filter((m) => m.person_id === +params[0]);
      return { rows: found, rowCount: found.length };
    }
    if (sql === 'UPDATE members SET email = COALESCE($2, email), phone = COALESCE($3, phone), dupr_id = $4, dupr_rating = $5, dupr_profile_url = COALESCE($6, dupr_profile_url), photo_url = COALESCE($7, photo_url), resides = COALESCE($8, resides), age = COALESCE($9, age), country = COALESCE($10, country), nickname = COALESCE($11, nickname), gender = COALESCE($12, gender), height = COALESCE($13, height), handed = COALESCE($14, handed), singles_rating = COALESCE($15, singles_rating), skinny_rating = COALESCE($16, skinny_rating), self_rated = $17 WHERE person_id = $1') {
      const m = members.find((x) => x.person_id === +params[0]);
      if (m) {
        const cols = ['email', 'phone', null, null, 'dupr_profile_url', 'photo_url', 'resides', 'age', 'country', 'nickname', 'gender', 'height', 'handed', 'singles_rating', 'skinny_rating'];
        cols.forEach((c, i) => { if (c && params[i + 1] != null) m[c] = params[i + 1]; });
        m.dupr_id = params[3];
        m.dupr_rating = params[4];
        m.self_rated = params[16];
      }
      return { rows: [], rowCount: 1 };
    }
    if (sql === 'INSERT INTO members (person_id, name, email, phone, dupr_id, dupr_rating, dupr_profile_url, photo_url, resides, age, country, nickname, gender, height, handed, singles_rating, skinny_rating, self_rated) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)') {
      const row = {
        id: nextMemberId++, person_id: params[0], name: params[1], email: params[2], phone: params[3],
        dupr_id: params[4], dupr_rating: params[5], dupr_profile_url: params[6], photo_url: params[7],
        resides: params[8], age: params[9], country: params[10], nickname: params[11], gender: params[12],
        height: params[13], handed: params[14], singles_rating: params[15], skinny_rating: params[16],
        self_rated: params[17], is_admin: false, is_ambassador: false, joined_at: new Date().toISOString(),
      };
      members.push(row);
      return { rows: [], rowCount: 1 };
    }
    if (sql === 'SELECT * FROM members WHERE id = $1') {
      const found = members.filter((m) => m.id === +params[0]);
      return { rows: found, rowCount: found.length };
    }
    if (sql === 'UPDATE members SET email = COALESCE($2, email), phone = COALESCE($3, phone), dupr_id = CASE WHEN $20 THEN NULL ELSE COALESCE($4, dupr_id) END, dupr_rating = COALESCE($5, dupr_rating), dupr_profile_url = COALESCE($6, dupr_profile_url), photo_url = COALESCE($7, photo_url), resides = COALESCE($8, resides), age = COALESCE($9, age), country = COALESCE($10, country), nickname = COALESCE($11, nickname), gender = COALESCE($12, gender), height = COALESCE($13, height), handed = COALESCE($14, handed), singles_rating = COALESCE($15, singles_rating), skinny_rating = COALESCE($16, skinny_rating), self_rated = COALESCE($21, CASE WHEN $4 IS NOT NULL THEN FALSE ELSE self_rated END), is_admin = COALESCE($17, is_admin), is_ambassador = COALESCE($18, is_ambassador), name = COALESCE($19, name) WHERE id = $1') {
      const m = members.find((x) => x.id === +params[0]);
      if (m && params[18] != null) m.name = params[18];
      return { rows: [], rowCount: 1 };
    }
    if (sql === "INSERT INTO member_rating_history (person_id, rating_type, old_rating, new_rating, changed_by) VALUES ($1, $2, $3, $4, $5)") {
      history.push({ person_id: params[0], rating_type: params[1], old_rating: params[2], new_rating: params[3], changed_by: params[4] });
      return { rows: [], rowCount: 1 };
    }
    if (sql === 'SELECT COUNT(*)::int AS n FROM members WHERE is_admin = TRUE') {
      return { rows: [{ n: members.filter((m) => m.is_admin).length }], rowCount: 1 };
    }
    // Admin member directory: the joined phone_type rides along.
    if (sql.startsWith('SELECT m.*, p.updated_at, p.phone_type AS phone_type,')) {
      const rows = members.map((m) => ({
        ...m,
        updated_at: null,
        phone_type: (people.find((p) => p.id === m.person_id) || {}).phone_type || null,
        rating_changes: 0, has_admin_passcode: false, has_ambassador_passcode: false, leagues: [],
      }));
      return { rows, rowCount: rows.length };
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
const personByName = (name) => people.find((p) => p.name === name);
const memberBody = (over) => {
  const name = (over && over.name) || 'Ivy Iphone';
  const [firstName, ...rest] = name.split(' ');
  return {
    name, firstName, lastName: rest.join(' ') || 'X',
    email: 'ivy@example.com', phone: '2295550200',
    duprId: 'IVY123', duprRating: 3.5, ...over,
  };
};
const regBody = (over) => ({
  name: 'Alan Cortez', duprId: '7D6WR0', duprRating: 3.608,
  membershipType: 'member', email: 'alan@example.com', phone: '2295550100', ...over,
});

(async () => {
  server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.on('listening', r));

  // --- migration 023 ---------------------------------------------------------
  const migration023 = fs.readFileSync(require.resolve('../server/migrations/023_phone_type.sql'), 'utf8');
  check(migration023.includes('ALTER TABLE people ADD COLUMN phone_type TEXT'),
    'migration 023 adds phone_type to people');
  check(migration023.includes("CHECK (phone_type IN ('iphone', 'android'))"),
    'migration 023 allows only iphone / android (NULL = unknown)');
  check(migration023.includes('never inferred') && migration023.includes('unknown'),
    'migration 023 documents recorded-not-inferred and unknown-by-default');

  // --- server: POST /members --------------------------------------------------
  let r = await req('POST', '/api/members', memberBody({ phoneType: 'iphone' }));
  check(r.status === 201, 'Become a Member with iPhone is 201, got ' + r.status + ' ' + JSON.stringify(r.body));
  check(personByName('Ivy Iphone').phone_type === 'iphone', 'iPhone is stored on the person row');

  r = await req('POST', '/api/members', memberBody({ name: 'Andy Android', duprId: 'AND123', selfRated: true, selfRating: 3.0, duprRating: undefined, phoneType: 'android' }));
  check(r.status === 201, 'self-rated member with Android is 201, got ' + r.status);
  check(personByName('Andy Android').phone_type === 'android', 'Android is stored on the person row');

  // Phone type is required to join MPA (Alan, 2026-12-08) — a sign-up
  // with no type is rejected, so "unknown" can no longer come from a
  // fresh sign-up; it only survives on older records and on the join /
  // profile / edit forms, where it is still optional.
  r = await req('POST', '/api/members', memberBody({ name: 'Uma Unknown', duprId: 'UMA123' }));
  check(r.status === 400, 'no phone type on sign-up is now 400 (phone type is required), got ' + r.status);
  check(!personByName('Uma Unknown'), 'rejected sign-up creates no person row');

  r = await req('POST', '/api/members', memberBody({ name: 'Casey Caps', duprId: 'CAS123', phoneType: 'IPHONE' }));
  check(r.status === 201, 'uppercase IPHONE is accepted (201), got ' + r.status);
  check(personByName('Casey Caps').phone_type === 'iphone', 'uppercase IPHONE normalizes to iphone');

  const membersBefore = members.length;
  const peopleBefore = people.length;
  r = await req('POST', '/api/members', memberBody({ name: 'Wanda Windows', duprId: 'WAN123', phoneType: 'windows' }));
  check(r.status === 400, 'a made-up phone type is 400, got ' + r.status);
  check(String(r.body.error).includes('iPhone'), 'the 400 names the allowed values, got ' + JSON.stringify(r.body));
  check(members.length === membersBefore && people.length === peopleBefore,
    'rejected sign-up inserts nothing');

  // --- server: POST /leagues/:id/registrations --------------------------------
  r = await req('POST', '/api/leagues/5/registrations', regBody({ phoneType: 'android' }));
  check(r.status === 201, 'join sign-up with Android is 201, got ' + r.status + ' ' + JSON.stringify(r.body));
  check(personByName('Alan Cortez').phone_type === 'android', 'join form records Android on the person row');

  const regsBefore = registrations.length;
  r = await req('POST', '/api/leagues/5/registrations', {
    name: 'Pat Profile', duprId: 'PAT123', duprRating: 3.5,
    membershipType: 'member', email: 'pat@example.com', phone: '2295550101', phoneType: 'blackberry',
  });
  check(r.status === 400, 'join sign-up with a bad phone type is 400, got ' + r.status);
  check(registrations.length === regsBefore, 'rejected sign-up inserts no registration');
  check(personByName('Pat Profile').phone_type === 'android', 'rejected sign-up leaves the stored type alone');

  // "Not sure" on the join form leaves whatever was already there.
  personByName('Amy Admin').phone_type = 'iphone';
  r = await req('POST', '/api/leagues/5/registrations', {
    name: 'Amy Admin', duprId: 'AMY123', duprRating: 3.0,
    membershipType: 'member', email: 'amy@example.com', phone: '2295550102',
  });
  check(r.status === 201, 'join sign-up without a phone type is 201, got ' + r.status);
  check(personByName('Amy Admin').phone_type === 'iphone', '"Not sure" on join leaves the stored type alone');

  // --- server: PATCH /people/:id/profile --------------------------------------
  // Pat starts on Android.
  check(personByName('Pat Profile').phone_type === 'android', 'Pat starts on Android');
  r = await req('PATCH', '/api/people/2/profile', { phoneType: 'iphone' });
  check(r.status === 200, 'profile save with iPhone is 200, got ' + r.status + ' ' + JSON.stringify(r.body));
  check(personByName('Pat Profile').phone_type === 'iphone', 'profile save switches the type to iPhone');

  // Explicit null no longer clears it: phone type is required (Alan,
  // 2026-12-08), so a profile save that would leave it unknown is
  // rejected and the stored type stays.
  r = await req('PATCH', '/api/people/2/profile', { phoneType: null });
  check(r.status === 400, 'profile save with null phone type is 400, got ' + r.status);
  check(personByName('Pat Profile').phone_type === 'iphone', 'rejected profile save leaves the type alone');

  // No key at all leaves it alone.
  personByName('Pat Profile').phone_type = 'android';
  r = await req('PATCH', '/api/people/2/profile', { email: 'pat2@example.com' });
  check(r.status === 200, 'profile save without the key is 200, got ' + r.status);
  check(personByName('Pat Profile').phone_type === 'android', 'no key leaves the stored type alone');

  r = await req('PATCH', '/api/people/2/profile', { phoneType: 'windows' });
  check(r.status === 400, 'profile save with a bad phone type is 400, got ' + r.status);
  check(personByName('Pat Profile').phone_type === 'android', 'rejected profile save leaves the type alone');

  // --- server: PATCH /admin/members/:id ---------------------------------------
  check(personByName('Amy Admin').phone_type === 'iphone', 'Amy starts on iPhone');
  r = await req('PATCH', '/api/admin/members/3', { phoneType: 'android' });
  check(r.status === 200, 'Admin edit with Android is 200, got ' + r.status + ' ' + JSON.stringify(r.body));
  check(personByName('Amy Admin').phone_type === 'android', 'Admin edit switches the type to Android');

  r = await req('PATCH', '/api/admin/members/3', { phoneType: 'windows' });
  check(r.status === 400, 'Admin edit with a bad phone type is 400, got ' + r.status);
  check(personByName('Amy Admin').phone_type === 'android', 'rejected Admin edit leaves the type alone');

  r = await req('PATCH', '/api/admin/members/3', { phoneType: null });
  check(r.status === 200, 'Admin edit with null phone type is 200, got ' + r.status);
  check(personByName('Amy Admin').phone_type === null, 'Admin edit with null clears the type back to unknown');

  // --- server: the Admin directory payload carries it --------------------------
  personByName('Alan Cortez').phone_type = 'iphone';
  personByName('Pat Profile').phone_type = 'android';
  r = await req('GET', '/api/admin/members');
  check(r.status === 200, 'Admin members list loads (200), got ' + r.status);
  const alanRow = (r.body.members || []).find((m) => m.name === 'Alan Cortez');
  const patRow = (r.body.members || []).find((m) => m.name === 'Pat Profile');
  const amyRow = (r.body.members || []).find((m) => m.name === 'Amy Admin');
  check(alanRow && alanRow.phone_type === 'iphone', 'Admin list carries Alan as iphone');
  check(patRow && patRow.phone_type === 'android', 'Admin list carries Pat as android');
  check(amyRow && amyRow.phone_type === null, 'Admin list carries Amy as unknown (null)');

  // --- client: extract the real helpers from app.js ----------------------------
  const appJs = fs.readFileSync(require.resolve('../public/app.js'), 'utf8');
  const tagSrc = appJs.match(/function phoneTypeTag\(phoneType\) \{[\s\S]*?\n\}/);
  const pickerSrc = appJs.match(/function phoneTypePickerHtml\(id, selected, required\) \{[\s\S]*?\n\}/);
  assert.ok(tagSrc, 'phoneTypeTag must exist in public/app.js');
  assert.ok(pickerSrc, 'phoneTypePickerHtml must exist in public/app.js');
  const { phoneTypeTag, phoneTypePickerHtml } = new Function(
    `${tagSrc[0]}\n${pickerSrc[0]}\nreturn { phoneTypeTag, phoneTypePickerHtml };`
  )();

  check(phoneTypeTag('iphone').includes('iPhone') && phoneTypeTag('iphone').includes('phone-type iphone'),
    'tag for iphone reads iPhone with the iphone class');
  check(phoneTypeTag('android').includes('Android') && phoneTypeTag('android').includes('phone-type android'),
    'tag for android reads Android with the android class');
  check(phoneTypeTag(null) === '' && phoneTypeTag('') === '' && phoneTypeTag(undefined) === '',
    'unknown (null / blank / missing) gets no tag at all');
  check(phoneTypeTag('windows') === '', 'a made-up type gets no tag (never guessed)');
  check(phoneTypeTag('IPHONE').includes('iPhone'), 'uppercase IPHONE still tags as iPhone');

  const pickerIphone = phoneTypePickerHtml('pf-phonetype', 'iphone');
  check(pickerIphone.includes('id="pf-phonetype"'), 'picker carries the given id');
  check(pickerIphone.includes('<option value="iphone" selected>'), 'picker pre-selects iPhone when given');
  check(pickerIphone.includes('<option value="android"'), 'picker offers Android');
  check(pickerIphone.includes('>Not sure<'), 'picker offers a Not sure option');
  const pickerUnknown = phoneTypePickerHtml('mf-phonetype', null);
  check(pickerUnknown.includes('<option value="" selected>'), 'picker pre-selects Not sure when unknown');
  check(!pickerUnknown.includes('value="iphone" selected'), 'unknown picker selects nothing else');
  const pickerAndroid = phoneTypePickerHtml('me-phonetype', 'android');
  check(pickerAndroid.includes('<option value="android" selected>'), 'picker pre-selects Android when given');

  // Required variant (Alan, 2026-12-08): the sign-up forms mark phone
  // type required with a red asterisk, and the blank option reads
  // "Pick one" instead of "Not sure". The two-arg call is unchanged.
  const pickerRequired = phoneTypePickerHtml('mf-phonetype', null, true);
  check(pickerRequired.includes('Phone type <span class="req">*</span>'), 'required picker labels the field with a red asterisk');
  check(pickerRequired.includes('>Pick one<'), 'required picker offers a Pick one option');
  check(!pickerRequired.includes('>Not sure<'), 'required picker has no Not sure option');
  check(pickerUnknown.includes('Phone type (optional)'), 'optional picker still says optional');
  check(pickerUnknown.includes('>Not sure<'), 'optional picker still offers Not sure');

  // --- client: the picker is on all five forms, and each form sends it ---------
  check(appJs.includes("phoneTypePickerHtml('mf-phonetype'"), 'Become a Member form has the picker');
  check(appJs.includes("phoneTypePickerHtml('j-phonetype'"), 'join Step 2 has the picker');
  check(appJs.includes("phoneTypePickerHtml('pf-phonetype'"), 'My Profile has the picker');
  check(appJs.includes("phoneTypePickerHtml('me-phonetype'"), 'Admin member edit has the picker');
  check(appJs.includes("phoneTypePickerHtml('na-phonetype'"), 'Admin add-member has the picker');
  check((appJs.match(/getElementById\('mf-phonetype'\)/g) || []).length === 1,
    'Become a Member submit reads the picker once');
  check((appJs.match(/getElementById\('j-phonetype'\)/g) || []).length === 1,
    'join submit reads the picker once');
  check((appJs.match(/getElementById\('pf-phonetype'\)/g) || []).length === 1,
    'profile save reads the picker once');
  check((appJs.match(/getElementById\('me-phonetype'\)/g) || []).length === 1,
    'Admin member save reads the picker once');
  check((appJs.match(/getElementById\('na-phonetype'\)/g) || []).length === 1,
    'Admin add-member submit reads the picker once');
  const inlinePhoneType = (appJs.match(/phoneType: document\.getElementById\('[a-z]+-phonetype'\)\.value \|\| null/g) || []).length;
  const varPhoneType = (appJs.match(/^\s+phoneType,$/gm) || []).length;
  check(inlinePhoneType + varPhoneType === 5,
    'all five submits send phoneType (null when Not sure) — three inline, two sign-up forms via the validated variable');

  // --- client: the tag is on the two Admin-only views, NOT the RSVP lists --
  // Alan clarified (2026-12-02): players must not see anyone's phone type,
  // so the game-day Playing / Not Playing rows carry no tag. The tag stays
  // on the Admin Members list (quick tags) and the custom-message picker.
  const rsvpsStart = appJs.indexOf('function renderRsvps(');
  const rsvpsEnd = appJs.indexOf('\nfunction ', rsvpsStart + 1);
  assert.ok(rsvpsStart > -1 && rsvpsEnd > rsvpsStart, 'renderRsvps must exist in public/app.js');
  const rsvpsSrc = appJs.slice(rsvpsStart, rsvpsEnd);
  check(!rsvpsSrc.includes('phoneTypeTag') && !rsvpsSrc.includes('phone-type'),
    'game-day RSVP rows (Playing and Not Playing) carry no phone-type tag');
  check(rsvpsSrc.includes('<span class="nm">${esc(p.name)}</span>${isMe ?'),
    'RSVP row goes from the name straight to the YOU badge');
  check((appJs.match(/phoneTypeTag\(m\.phone_type\)/g) || []).length === 1,
    'custom-message picker still tags the member directly (Members list uses the quick tags now)');

  // --- client: quick tags on the Admin Members list ---------------------------
  // Two small buttons next to the tag set the type in place (tap the
  // active one again to clear it). Extract the real helpers and run them.
  const quickSrc = appJs.match(/function phoneTypeQuickHtml\(mid, phoneType\) \{[\s\S]*?\n\}/);
  const applySrc = appJs.match(/function applyPhoneTypeQuick\(wrap, next\) \{[\s\S]*?\n\}/);
  assert.ok(quickSrc, 'phoneTypeQuickHtml must exist in public/app.js');
  assert.ok(applySrc, 'applyPhoneTypeQuick must exist in public/app.js');
  const { phoneTypeQuickHtml, applyPhoneTypeQuick } = new Function(
    `${tagSrc[0]}\n${quickSrc[0]}\n${applySrc[0]}\nreturn { phoneTypeQuickHtml, applyPhoneTypeQuick };`
  )();

  // phoneTypeQuickHtml: the tag plus two buttons, active state on the set one.
  const qUnknown = phoneTypeQuickHtml(7, null);
  check(!qUnknown.includes('phone-type iphone') && !qUnknown.includes('phone-type android'),
    'quick tags for unknown show no tag and no active button');
  check(qUnknown.includes('data-pt-quick="7"') && qUnknown.includes('data-pt-value="iphone"') && qUnknown.includes('data-pt-value="android"'),
    'quick tags carry the member id and both values');
  check(qUnknown.includes('data-pt-current=""'), 'quick tags record an empty current value when unknown');
  check(qUnknown.includes('>iPhone<') && qUnknown.includes('>Android<'), 'quick tags read iPhone / Android');
  const qIphone = phoneTypeQuickHtml(7, 'iphone');
  check(qIphone.includes('phone-type iphone') && qIphone.includes('iPhone'),
    'quick tags for iPhone show the iPhone tag');
  check(qIphone.includes('class="phone-type pt-quick iphone active"'),
    'quick tags mark the iPhone button active when set');
  check(qIphone.includes('class="phone-type pt-quick android"') && !qIphone.includes('android active'),
    'quick tags leave the Android button plain when iPhone is set');
  check(qIphone.includes('data-pt-current="iphone"'), 'quick tags record the current value when set');
  const qAndroid = phoneTypeQuickHtml(9, 'android');
  check(qAndroid.includes('class="phone-type pt-quick android active"'),
    'quick tags mark the Android button active when set');
  check(qAndroid.includes('data-pt-quick="9"'), 'quick tags use the given member id');
  check(phoneTypeQuickHtml(3, 'windows').includes('data-pt-current=""'),
    'quick tags treat a made-up type as unknown');

  // applyPhoneTypeQuick: in-place update against a stub wrap.
  function makeWrap(current) {
    const calls = { inserted: null, insertPos: null, outerHtml: null, removed: false };
    const tag = current ? { remove() { calls.removed = true; } } : null;
    if (tag) {
      Object.defineProperty(tag, 'outerHTML', {
        set(v) { calls.outerHtml = v; },
        get() { return ''; },
      });
    }
    const mkBtn = (v) => {
      const set = new Set(v === current ? ['active'] : []);
      return {
        dataset: { ptValue: v },
        title: '',
        isActive() { return set.has('active'); },
        classList: {
          toggle(name, force) { if (force) set.add(name); else set.delete(name); },
          contains(name) { return set.has(name); },
        },
      };
    };
    const buttons = [mkBtn('iphone'), mkBtn('android')];
    const wrap = {
      dataset: { ptCurrent: current || '' },
      querySelector(sel) { return sel === 'span.phone-type' ? tag : null; },
      querySelectorAll(sel) { return sel === 'button[data-pt-quick]' ? buttons : []; },
      insertAdjacentHTML(pos, html) { calls.inserted = html; calls.insertPos = pos; },
    };
    return { wrap, buttons, calls };
  }

  // Unknown -> iPhone: tag inserted, iPhone button active, current recorded.
  {
    const { wrap, buttons, calls } = makeWrap(null);
    check(applyPhoneTypeQuick(wrap, 'iphone') === true, 'apply returns true when the wrap exists');
    check(calls.inserted && calls.inserted.includes('phone-type iphone'), 'setting from unknown inserts the tag');
    check(calls.insertPos === 'afterbegin', 'inserted tag goes first in the wrap');
    check(!calls.outerHtml && !calls.removed, 'setting from unknown replaces nothing');
    check(wrap.dataset.ptCurrent === 'iphone', 'current value updates to iphone');
    check(buttons[0].isActive() && !buttons[1].isActive(), 'only the iPhone button is active after setting it');
    check(buttons[0].title === 'Tap again to clear' && buttons[1].title === 'Tag as Android',
      'button titles follow the new state');
  }
  // iPhone -> Android: tag swapped in place, active moves.
  {
    const { wrap, buttons, calls } = makeWrap('iphone');
    applyPhoneTypeQuick(wrap, 'android');
    check(calls.outerHtml && calls.outerHtml.includes('phone-type android'), 'switching swaps the tag in place');
    check(!calls.inserted && !calls.removed, 'switching neither inserts nor removes a tag');
    check(wrap.dataset.ptCurrent === 'android', 'current value updates to android');
    check(!buttons[0].isActive() && buttons[1].isActive(), 'active moves to the Android button');
  }
  // Android -> unknown: tag removed, no button active.
  {
    const { wrap, buttons, calls } = makeWrap('android');
    applyPhoneTypeQuick(wrap, null);
    check(calls.removed, 'clearing removes the tag');
    check(!calls.outerHtml && !calls.inserted, 'clearing inserts no replacement');
    check(wrap.dataset.ptCurrent === '', 'current value clears to empty');
    check(!buttons[0].isActive() && !buttons[1].isActive(), 'no button is active once cleared');
    check(buttons[0].title === 'Tag as iPhone' && buttons[1].title === 'Tag as Android',
      'cleared buttons offer both tags again');
  }
  // A made-up value is treated as unknown; a missing wrap never throws.
  {
    const { wrap, calls } = makeWrap('iphone');
    applyPhoneTypeQuick(wrap, 'windows');
    check(calls.removed && wrap.dataset.ptCurrent === '', 'a made-up value clears the tag (never guessed)');
    let threw = null;
    try { check(applyPhoneTypeQuick(null, 'iphone') === false, 'missing wrap returns false'); } catch (e) { threw = e; }
    check(!threw, 'missing wrap does not throw');
  }

  // --- client: the quick tags live only on the Admin Members list -------------
  check(appJs.includes("phoneTypeQuickHtml(m.id, m.phone_type)"),
    'Admin Members list rows render the quick tags');
  check(appJs.includes("${phoneTypeQuickHtml(m.id, m.phone_type)}${m.is_admin ? ' <span class=\"admin-badge\">ADMIN</span>' : ''}"),
    'quick tags sit next to the name in the Members row, before the badges');
  check((appJs.match(/phoneTypeQuickHtml\(/g) || []).length === 2,
    'quick tags are used in exactly one place (definition + Members list call)');

  // --- client: tapping a quick tag PATCHes and updates in place ---------------
  const quickWireStart = appJs.indexOf('// ---- members: quick phone-type tags');
  assert.ok(quickWireStart > -1, 'quick-tag wiring block must exist in public/app.js');
  const quickWireEnd = appJs.indexOf('// ---- players: autocomplete', quickWireStart);
  const quickWire = appJs.slice(quickWireStart, quickWireEnd > -1 ? quickWireEnd : undefined);
  check(quickWire.includes("body.querySelectorAll('button[data-pt-quick]')"),
    'wiring finds the quick-tag buttons');
  check(quickWire.includes("b.closest('.person-row')"),
    'wiring finds the row from the tapped button');
  check(quickWire.includes("row.querySelector('[data-pt-wrap]')"),
    'wiring finds the row wrap');
  check(quickWire.includes('const next = want === current ? null : want;'),
    'tapping the set value clears it, tapping the other sets it');
  check(quickWire.includes('api(`/api/admin/members/${mid}`'),
    'tapping PATCHes the member by id');
  check(quickWire.includes('body: JSON.stringify({ phoneType: next })'),
    'PATCH sends only the new phone type');
  check(quickWire.includes('applyPhoneTypeQuick(wrap, next)'),
    'a successful PATCH updates the row in place');
  check(quickWire.includes('toast(e.message'),
    'a failed PATCH toasts the error');
  check(!quickWire.includes('renderAdminBody') && !quickWire.includes('renderAdmin(') &&
    !quickWire.includes('refreshAdminBody') && !quickWire.includes('scrollTo'),
    'quick-tag update never rebuilds the page, resets scroll, or collapses sections');

  // --- client: the public directory never sees it --------------------------------
  const tileStart = appJs.indexOf('function memberTileHtml(m) {');
  const listStart = appJs.indexOf('function memberListRowHtml(m) {');
  assert.ok(tileStart > -1 && listStart > tileStart, 'public directory builders must exist');
  const tileSrc = appJs.slice(tileStart, listStart);
  const listEnd = appJs.indexOf('\n// ---------- member profile', listStart);
  const listSrc = appJs.slice(listStart, listEnd > -1 ? listEnd : undefined);
  check(!tileSrc.includes('phoneType') && !tileSrc.includes('phone-type'),
    'public tile view never mentions phone type');
  check(!listSrc.includes('phoneType') && !listSrc.includes('phone-type'),
    'public list view never mentions phone type');

  // --- server: the payloads behind the views still carry it -----------------
  // The endpoints are unchanged: the session payload still carries
  // phone_type (the RSVP lists just do not render it), and the Admin
  // members + profile payloads feed the list, the picker, and the pickers.
  const leagueJs = fs.readFileSync(require.resolve('../server/lib/league.js'), 'utf8');
  check(leagueJs.includes('p.phone_type'),
    'getRoster selects phone_type (payload unchanged; RSVP lists do not render it)');
  const apiJs = fs.readFileSync(require.resolve('../server/routes/api.js'), 'utf8');
  check((apiJs.match(/phone_type: p\.phone_type \|\| null/g) || []).length === 2,
    'session endpoint carries phone_type on both playing and notPlaying');
  const peopleJs = fs.readFileSync(require.resolve('../server/routes/people.js'), 'utf8');
  check(peopleJs.includes('phone_type: p.phone_type || null'),
    'profile endpoint returns phone_type (prefills the pickers)');
  check(peopleJs.includes('p.phone_type AS phone_type'),
    'Admin members endpoint returns phone_type (feeds the list + the picker)');
  const publicSeg = peopleJs.slice(
    peopleJs.indexOf("router.get('/members'"),
    peopleJs.indexOf("router.get('/members/search'")
  );
  check(!publicSeg.includes('phone_type'),
    'public GET /members never returns phone_type');

  // --- server: the styles exist ---------------------------------------------------
  const css = fs.readFileSync(require.resolve('../public/styles.css'), 'utf8');
  check(css.includes('.phone-type'), 'styles carry the .phone-type tag');
  check(css.includes('.phone-type.iphone') && css.includes('.phone-type.android'),
    'styles carry the iPhone / Android variants');
  check(css.includes('button.phone-type.pt-quick'), 'styles carry the quick-tag buttons');
  check(css.includes('button.phone-type.pt-quick.active.iphone') && css.includes('button.phone-type.pt-quick.active.android'),
    'styles carry the active quick-tag colors');

  // --- server: the five write endpoints all validate + parse -------------------
  // Three validate phoneType directly; the two create endpoints validate
  // it through the shared assertMemberRequired (which also requires it).
  check((peopleJs.match(/phoneTypeError\(req\.body\.phoneType\)/g) || []).length === 3,
    'the three non-create write endpoints validate phoneType directly');
  check(peopleJs.includes('phoneTypeError(body.phoneType)'),
    'the shared create-member check validates phoneType for both create endpoints');
  check((peopleJs.match(/assertMemberRequired\(f, req\.body\)/g) || []).length === 2,
    'both create endpoints run the shared required-fields check');
  check((peopleJs.match(/cleanPhoneType\(req\.body\.phoneType\)/g) || []).length === 2,
    'two write endpoints parse phoneType directly (PATCH /admin/members parses it through the shared parseMemberFields)');
  check(peopleJs.includes('phoneType: cleanPhoneType(body.phoneType)'),
    'the shared create-member parser parses phoneType for both create endpoints');

  server.close();
  console.log(`\nAll phone-type tests passed (${count} assertions).`);
  process.exit(0);
})().catch((e) => {
  console.error(e);
  try { server.close(); } catch { /* already closed */ }
  process.exit(1);
});
