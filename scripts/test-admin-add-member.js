'use strict';
// Admin add-member — "Add member" button on Admin → Members.
//
// Alan (2026-12-03): "i need as a ADMIN do do anything a player and
// more can do." The concrete gap: a player can join MPA themself via
// Become a Member, but Alan could not add a member by hand — the
// Player-tab roster add refuses a full league, and there was no
// Admin-side member creation at all. This adds POST /admin/members
// (Admin-only) plus the Admin → Members → "Add member" form, mirroring
// Become a Member: first + last name, email, phone, phone type, and
// a rating — one of two paths. DUPR path: the DUPR ID (exactly 6
// letters/numbers) and the DUPR doubles rating. Self-rate path: a
// self-rating 2.5–5.0, for people without a DUPR ID. One path must be
// complete; the DUPR ID itself is NOT required for everyone. Alan
// (2026-12-08, corrected the same night) — the first version made the
// DUPR ID required for all, which was wrong. The two endpoints share
// assertMemberRequired, so Admin requires exactly what the public
// form requires. Both endpoints share createMember().
// A new member works exactly like any other: their Edit form
// (including the Add-to-league override) works as normal.
//
// Stubs ../db + ../lib/auth before the router loads, then exercises
// the real POST /admin/members endpoint against an in-memory pool,
// and pins the client form + save payload statically.
// Run: node scripts/test-admin-add-member.js
const assert = require('assert');
const express = require('express');
const fs = require('fs');

// ---- in-memory state ---------------------------------------------------------
const people = [
  { id: 1, name: 'Alan Cortez', dupr_id: '7D6WR0', dupr_rating: 3.608, dupr_profile_url: null, phone_type: null, photo_url: null, resides: 'Norman Park, GA', age: 62, country: 'USA' },
  // Bare person row, as left by a refused Player-tab add (findOrCreatePerson
  // runs before the full-league check): no DUPR, no member record yet.
  { id: 9, name: 'Karl Benzio', dupr_id: null, dupr_rating: null, dupr_profile_url: null, phone_type: null, photo_url: null, resides: null, age: null, country: null },
];
const members = [
  { id: 1, person_id: 1, name: 'Alan Cortez', dupr_id: '7D6WR0', dupr_rating: 3.608, self_rated: false, email: 'alan@example.com', phone: '2295550100', is_admin: true, is_ambassador: false, singles_rating: null, skinny_rating: null },
];
const history = [];
let nextPersonId = 10;
let nextMemberId = 2;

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

    // Duplicate-name guard (shared by both create endpoints).
    if (sql === 'SELECT id FROM members WHERE lower(name) = lower($1)') {
      const found = members.filter((m) => m.name.toLowerCase() === String(params[0]).toLowerCase());
      return { rows: found, rowCount: found.length };
    }
    // findOrCreatePerson lookup.
    if (sql === 'SELECT * FROM people WHERE lower(name) = lower($1)') {
      const found = people.filter((p) => p.name.toLowerCase() === String(params[0]).toLowerCase());
      return { rows: found, rowCount: found.length };
    }
    // findOrCreatePerson: fill DUPR details on an existing person.
    if (sql === 'UPDATE people SET dupr_id = COALESCE(dupr_id, $2), dupr_rating = COALESCE(dupr_rating, $3), dupr_profile_url = COALESCE(dupr_profile_url, $4), updated_at = now() WHERE id = $1') {
      const p = people.find((x) => x.id === +params[0]);
      if (p) {
        if (params[1] != null) p.dupr_id = params[1];
        if (params[2] != null) p.dupr_rating = params[2];
        if (params[3] != null) p.dupr_profile_url = params[3];
      }
      return { rows: [], rowCount: 1 };
    }
    // findOrCreatePerson: brand-new person.
    if (sql === 'INSERT INTO people (name, dupr_id, dupr_rating, dupr_profile_url) VALUES ($1,$2,$3,$4) RETURNING *') {
      const row = { id: nextPersonId++, name: params[0], dupr_id: params[1], dupr_rating: params[2], dupr_profile_url: params[3], phone_type: null, photo_url: null, resides: null, age: null, country: null };
      people.push(row);
      return { rows: [row], rowCount: 1 };
    }
    // createMember: profile fields onto the person row (COALESCE keeps
    // whatever is already there when a field is null).
    if (sql === 'UPDATE people SET photo_url = COALESCE(photo_url, $2), resides = COALESCE(resides, $3), age = COALESCE(age, $4), country = COALESCE(country, $5), phone_type = COALESCE(phone_type, $6), updated_at = now() WHERE id = $1') {
      const p = people.find((x) => x.id === +params[0]);
      if (p) {
        const cols = ['photo_url', 'resides', 'age', 'country', 'phone_type'];
        cols.forEach((c, i) => { if (params[i + 1] != null) p[c] = params[i + 1]; });
      }
      return { rows: [], rowCount: 1 };
    }
    // createMember: the member row.
    if (sql === 'INSERT INTO members (person_id, name, email, phone, dupr_id, dupr_rating, dupr_profile_url, photo_url, resides, age, country, nickname, gender, height, handed, singles_rating, skinny_rating, self_rated) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18) RETURNING *') {
      const cols = ['person_id', 'name', 'email', 'phone', 'dupr_id', 'dupr_rating', 'dupr_profile_url', 'photo_url', 'resides', 'age', 'country', 'nickname', 'gender', 'height', 'handed', 'singles_rating', 'skinny_rating', 'self_rated'];
      const row = { id: nextMemberId++, joined_at: new Date().toISOString() };
      cols.forEach((c, i) => { row[c] = params[i]; });
      members.push(row);
      return { rows: [row], rowCount: 1 };
    }
    // Rating-history baseline (one row per rating the member has).
    if (sql === 'INSERT INTO member_rating_history (person_id, rating_type, old_rating, new_rating, changed_by) VALUES ($1, $2, $3, $4, $5)') {
      history.push({ person_id: params[0], rating_type: params[1], old_rating: params[2], new_rating: params[3], changed_by: params[4] });
      return { rows: [], rowCount: 1 };
    }
    // seedRatingBaseline variant: old_rating is a literal NULL.
    if (sql === 'INSERT INTO member_rating_history (person_id, rating_type, old_rating, new_rating, changed_by) VALUES ($1, $2, NULL, $3, \'system\')') {
      history.push({ person_id: params[0], rating_type: params[1], old_rating: null, new_rating: params[2], changed_by: 'system' });
      return { rows: [], rowCount: 1 };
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
async function req(port, method, path, body) {
  const res = await fetch(`http://127.0.0.1:${port}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, body: data };
}
const memberByName = (name) => members.find((m) => m.name.toLowerCase() === name.toLowerCase());
const personByName = (name) => people.find((p) => p.name.toLowerCase() === name.toLowerCase());

(async () => {
  server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.on('listening', r));
  const port = server.address().port;

  // --- server: Admin DUPR create links the existing bare person row --------
  // Karl Benzio already has a person row (from Alan's refused Player-tab
  // add) but no member record: the create must link it, not duplicate it.
  const peopleBefore = people.length;
  let r = await req(port, 'POST', '/api/admin/members', {
    firstName: 'Karl', lastName: 'Benzio', name: 'Karl Benzio', duprId: 'KB1234', duprRating: 3.25,
    email: 'karl@example.com', phone: '2295550140', phoneType: 'iphone',
  });
  check(r.status === 201, 'admin DUPR create is 201, got ' + r.status + ' ' + JSON.stringify(r.body));
  check(r.body.member && r.body.member.name === 'Karl Benzio', 'response carries the new member');
  check(r.body.member.person_id === 9, 'new member links the existing person row (person 9)');
  check(people.length === peopleBefore, 'no duplicate person row is created');
  const karl = memberByName('Karl Benzio');
  check(karl && karl.dupr_id === 'KB1234' && karl.dupr_rating === 3.25, 'member row stores the DUPR id and rating');
  check(karl.self_rated === false, 'DUPR create is not self-rated');
  check(karl.email === 'karl@example.com' && karl.phone === '2295550140', 'email and phone land on the member row');
  const karlPerson = personByName('Karl Benzio');
  check(karlPerson.dupr_id === 'KB1234' && karlPerson.dupr_rating === 3.25, 'person row gets the DUPR details filled in');
  check(karlPerson.phone_type === 'iphone', 'person row gets the phone type');
  check(history.some((h) => h.person_id === 9 && h.rating_type === 'doubles' && h.new_rating === 3.25 && h.changed_by === 'system'),
    'rating-history baseline records the doubles rating');

  // --- server: Admin self-rated create needs no DUPR ID ---------------------
  // The self-rate path is for people without a DUPR ID: no DUPR rating,
  // no DUPR ID on the record.
  r = await req(port, 'POST', '/api/admin/members', {
    firstName: 'Walk', lastName: 'In', name: 'Walk In', selfRated: true, selfRating: 3.0,
    email: 'walk@example.com', phone: '2295550142', phoneType: 'android',
  });
  check(r.status === 201, 'admin self-rated create is 201, got ' + r.status + ' ' + JSON.stringify(r.body));
  const walk = memberByName('Walk In');
  check(walk && walk.self_rated === true, 'self-rated create flags self_rated');
  check(walk.dupr_id == null && walk.dupr_rating === 3.0, 'self-rated create stores no DUPR id and the self-rating as the rating');
  check(personByName('Walk In').dupr_id == null, 'person row also carries no DUPR id');
  check(r.body.member.dupr_rating === 3.0, 'response rating is the self-rating as a number');

  // --- server: validation ----------------------------------------------------
  // Every case below sends all required fields except the one under test,
  // so the 400 is for that field and nothing else.
  const membersBefore = members.length;
  const full = (over) => ({
    firstName: 'Test', lastName: 'Person', name: 'Test Person',
    duprId: 'TP1234', duprRating: 3.0,
    email: 'test@example.com', phone: '2295550150', phoneType: 'iphone',
    ...over,
  });
  r = await req(port, 'POST', '/api/admin/members', { firstName: 'karl', lastName: 'benzio', name: 'karl benzio', duprId: 'ZZ9999', duprRating: 3.0, email: 'k2@example.com', phone: '2295550151', phoneType: 'iphone' });
  check(r.status === 409, 'duplicate name (any case) is 409, got ' + r.status);
  check(String(r.body.error).includes('already a member'), 'the 409 says the name is already a member');
  check(members.length === membersBefore, 'rejected duplicate creates nothing');
  r = await req(port, 'POST', '/api/admin/members', full({ duprId: 'ABC' }));
  check(r.status === 400, 'bad DUPR ID is 400, got ' + r.status);
  check(members.length === membersBefore, 'bad DUPR ID creates nothing');
  r = await req(port, 'POST', '/api/admin/members', full({ phoneType: 'smoke-signal' }));
  check(r.status === 400, 'bad phone type is 400, got ' + r.status);
  r = await req(port, 'POST', '/api/admin/members', full({ firstName: undefined, name: 'Person' }));
  check(r.status === 400, 'missing first name is 400, got ' + r.status);
  check(String(r.body.error).includes('First name'), 'missing first name says so');
  r = await req(port, 'POST', '/api/admin/members', full({ lastName: undefined, name: 'Test' }));
  check(r.status === 400, 'missing last name is 400, got ' + r.status);
  check(String(r.body.error).includes('Last name'), 'missing last name says so');
  r = await req(port, 'POST', '/api/admin/members', full({ email: undefined }));
  check(r.status === 400, 'missing email is 400, got ' + r.status);
  r = await req(port, 'POST', '/api/admin/members', full({ email: 'not-an-email' }));
  check(r.status === 400, 'malformed email is 400, got ' + r.status);
  r = await req(port, 'POST', '/api/admin/members', full({ phone: undefined }));
  check(r.status === 400, 'missing phone is 400, got ' + r.status);
  r = await req(port, 'POST', '/api/admin/members', full({ phoneType: undefined }));
  check(r.status === 400, 'missing phone type is 400, got ' + r.status);
  check(String(r.body.error).includes('Phone type'), 'missing phone type says so');
  r = await req(port, 'POST', '/api/admin/members', full({ duprId: undefined }));
  check(r.status === 400, 'missing DUPR ID is 400, got ' + r.status);
  check(String(r.body.error).includes('DUPR ID'), 'missing DUPR ID says so');
  r = await req(port, 'POST', '/api/admin/members', full({ selfRated: true, selfRating: 2.0, duprRating: undefined, duprId: undefined }));
  check(r.status === 400, 'self-rating below 2.5 is 400, got ' + r.status);
  r = await req(port, 'POST', '/api/admin/members', full({ selfRated: true, selfRating: undefined, duprRating: undefined }));
  check(r.status === 400, 'self-rated with no level is 400, got ' + r.status);
  r = await req(port, 'POST', '/api/admin/members', full({ duprRating: undefined }));
  check(r.status === 400, 'DUPR mode without a rating is 400, got ' + r.status);
  check(members.length === membersBefore, 'all rejected creates leave the members table alone');

  // --- server: public POST /members enforces the same required fields -----
  r = await req(port, 'POST', '/api/members', full({ email: undefined }));
  check(r.status === 400, 'public create without email is still 400, got ' + r.status);
  r = await req(port, 'POST', '/api/members', full({ phone: undefined }));
  check(r.status === 400, 'public create without phone is still 400, got ' + r.status);
  r = await req(port, 'POST', '/api/members', full({ phoneType: undefined }));
  check(r.status === 400, 'public create without phone type is 400, got ' + r.status);
  r = await req(port, 'POST', '/api/members', full({ duprId: undefined }));
  check(r.status === 400, 'public create with a DUPR rating but no ID is 400, got ' + r.status);
  r = await req(port, 'POST', '/api/members', full({ firstName: undefined, name: 'Person' }));
  check(r.status === 400, 'public create without a first name is 400, got ' + r.status);
  check(members.length === membersBefore, 'public rejections create nothing either');

  // --- server: non-admin is 401 ----------------------------------------------
  require.cache[authPath] = {
    exports: {
      ...realAuth,
      requireAdmin: (req, res, next) => res.status(401).json({ error: 'Admin sign-in required.' }),
      isAdmin: async () => false,
    },
  };
  delete require.cache[require.resolve('../server/routes/people')];
  const app2 = express();
  app2.use(express.json());
  app2.use('/api', require('../server/routes/people'));
  const server2 = app2.listen(0, '127.0.0.1');
  await new Promise((r2) => server2.on('listening', r2));
  r = await req(server2.address().port, 'POST', '/api/admin/members', { name: 'No Auth', duprId: 'NA1234', duprRating: 3.0 });
  check(r.status === 401, 'non-admin create is 401, got ' + r.status);
  check(members.length === membersBefore, 'rejected non-admin create creates nothing');
  server2.close();

  // --- client: the Add member button + form on Admin → Members ---------------
  const appJs = fs.readFileSync(require.resolve('../public/app.js'), 'utf8');
  check((appJs.match(/id="mem-add-btn"/g) || []).length === 1,
    'exactly one mem-add-btn in app.js');
  check(appJs.includes('<button class="btn" id="mem-add-btn">Add member</button>'),
    'Members section has the Add member button');
  check(appJs.includes('<div id="mem-add-slot"></div>'),
    'Members section has the add-form slot');
  const addStart = appJs.indexOf("document.getElementById('mem-add-btn')");
  assert.ok(addStart > -1, 'mem-add-btn wiring must exist');
  const addSrc = appJs.slice(addStart, appJs.indexOf("body.querySelectorAll('button[data-mem-edit]')", addStart));
  for (const id of ['na-first', 'na-last', 'na-email', 'na-phone', 'na-dupr', 'na-rating', 'na-levels', 'na-profile', 'na-resides', 'na-age', 'na-country', 'na-photo', 'na-nick', 'na-gender', 'na-height', 'na-handed', 'na-singles', 'na-skinny', 'na-submit', 'na-cancel', 'na-err']) {
    check(addSrc.includes(`id="${id}"`), `add-member form has #${id}`);
  }
  check(addSrc.includes("phoneTypePickerHtml('na-phonetype', null, true)"),
    'add-member form has the required phone-type picker');
  check(addSrc.includes('name="na-mode"'), 'add-member form has the DUPR / self-rate toggle');
  // Required fields (Alan, 2026-12-08, corrected): first + last name boxes with a
  // red asterisk, and the same asterisk on email, phone, phone type,
  // and the rating group label. The DUPR ID has NO asterisk: it is only
  // required on the DUPR path, and it lives inside that path's block.
  for (const label of ['First name <span class="req">*</span>', 'Last name <span class="req">*</span>',
    'Email <span class="req">*</span>', 'Phone <span class="req">*</span>',
    'Their rating <span class="req">*</span>']) {
    check(addSrc.includes(label), `add-member form marks "${label}" required with a red asterisk`);
  }
  check(!addSrc.includes('DUPR ID <span class="req">*</span>'), 'add-member form does NOT asterisk the DUPR ID');
  check(!addSrc.includes('DUPR doubles rating <span class="req">*</span>'), 'add-member form does NOT asterisk the DUPR doubles rating on its own');
  check(!addSrc.includes('Their level <span class="req">*</span>'), 'add-member form does NOT asterisk the self-rate level on its own');
  check(!addSrc.includes('id="na-name"'), 'add-member form no longer has a single full-name box');
  check(addSrc.indexOf('id="na-dupr"') > addSrc.indexOf('id="na-dupr-fields"'),
    'DUPR ID field sits inside the DUPR-path block (only asked when that path is chosen)');
  check(addSrc.includes("firstName: first,"), 'add-member save sends firstName');
  check(addSrc.includes("lastName: last,"), 'add-member save sends lastName');
  check(addSrc.includes("name: `${first} ${last}`"), 'add-member save combines first + last into the stored name');
  check(addSrc.includes('let duprId = null;'), 'add-member save sends no DUPR ID on the self-rate path');
  check(addSrc.includes("duprId,"), 'add-member save sends the DUPR ID on the DUPR path');
  check(addSrc.includes('name="na-mode"'), 'add-member form has the DUPR / self-rate toggle');
  check(addSrc.includes("api('/api/admin/members', {"),
    'add-member save posts to /api/admin/members');
  check(addSrc.includes("method: 'POST'"), 'add-member save is a POST');
  check(addSrc.includes('selfRated: mode === \'self\''), 'add-member save sends selfRated from the toggle');
  check(addSrc.includes('selfRating: mode === \'self\' ? naLevel : null'), 'add-member save sends the picked level as selfRating');
  check(addSrc.includes("toast(`Added ${member.name} as a member.`)"),
    'add-member save toasts the new member name on success');
  check(addSrc.includes('refreshAdminBody(leagues, league, me)'),
    'add-member save re-renders the Admin body in place (scroll kept)');
  check(addSrc.includes('} catch (e) { err.textContent = e.message; }'),
    'add-member save shows the server error in the form, never silently');

  // --- server: both create endpoints share createMember ----------------------
  const peopleJs = fs.readFileSync(require.resolve('../server/routes/people.js'), 'utf8');
  check(peopleJs.includes("router.post('/admin/members', auth.requireAdmin"),
    'POST /admin/members is Admin-only');
  check(peopleJs.includes('async function createMember(client, f)'),
    'shared createMember helper exists');
  check((peopleJs.match(/await createMember\(pool, f\)/g) || []).length === 2,
    'both POST /members and POST /admin/members call createMember');
  check(peopleJs.includes("if (!f.email || !f.email.includes('@')) throw err(400, 'A valid email is required.');"),
    'public endpoint still requires a valid email');
  check(peopleJs.includes("if (!f.phone) throw err(400, 'A phone number is required.');"),
    'public endpoint still requires a phone number');

  server.close();
  console.log(`\nAll admin-add-member tests passed (${count} assertions).`);
  process.exit(0);
})().catch((e) => {
  console.error(e);
  try { server.close(); } catch { /* already closed */ }
  process.exit(1);
});
