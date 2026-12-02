'use strict';
// Admin member edit — Name field.
//
// The Admin → Members → Edit form edited everything EXCEPT the name:
// email, phone, DUPR, ratings, all the profile fields — but no Name
// input, so a member whose last name was missing (Sharon joined as
// just "Sharon") could not be renamed anywhere in the app. This adds
// a Name box at the top of that form; saving it updates members.name
// AND syncs the linked people row (the game-day lists seed from the
// people table), with the same case-insensitive duplicate-name guard
// as POST /members. A blank or omitted name leaves the name alone.
//
// Stubs ../db + ../lib/auth before the router loads, then exercises
// the real PATCH /admin/members/:id endpoint against an in-memory
// pool, and pins the client form + save payload statically.
// Run: node scripts/test-member-name-edit.js
const assert = require('assert');
const express = require('express');
const fs = require('fs');

// ---- in-memory state ---------------------------------------------------------
const people = [
  { id: 1, name: 'Alan Cortez', dupr_id: '7D6WR0', dupr_rating: 3.608, dupr_profile_url: null, phone_type: null, photo_url: null, resides: 'Norman Park, GA', age: 62, country: 'USA' },
  { id: 2, name: 'Pat Profile', dupr_id: 'PAT123', dupr_rating: 3.5, dupr_profile_url: null, phone_type: 'android', photo_url: null, resides: null, age: null, country: null },
  { id: 3, name: 'Sharon', dupr_id: 'L2JWM6', dupr_rating: 2.672, dupr_profile_url: null, phone_type: 'iphone', photo_url: null, resides: null, age: 63, country: 'USA' },
];
const members = [
  { id: 1, person_id: 1, name: 'Alan Cortez', dupr_id: '7D6WR0', dupr_rating: 3.608, self_rated: false, email: 'alan@example.com', phone: '2295550100', is_admin: true, is_ambassador: false, singles_rating: null, skinny_rating: null },
  { id: 2, person_id: 2, name: 'Pat Profile', dupr_id: 'PAT123', dupr_rating: 3.5, self_rated: false, email: 'pat@example.com', phone: '2295550101', is_admin: false, is_ambassador: false, singles_rating: null, skinny_rating: null },
  { id: 3, person_id: 3, name: 'Sharon', dupr_id: 'L2JWM6', dupr_rating: 2.672, self_rated: false, email: 'sharon@example.com', phone: '2295550102', is_admin: false, is_ambassador: false, singles_rating: null, skinny_rating: null },
];
const history = [];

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

    if (sql === 'SELECT * FROM members WHERE id = $1') {
      const found = members.filter((m) => m.id === +params[0]);
      return { rows: found, rowCount: found.length };
    }
    // PATCH duplicate-name guard (same shape as POST /members, minus self).
    if (sql === 'SELECT id FROM members WHERE lower(name) = lower($1) AND id <> $2') {
      const found = members.filter((m) =>
        m.name.toLowerCase() === String(params[0]).toLowerCase() && m.id !== +params[1]);
      return { rows: found, rowCount: found.length };
    }
    // PATCH members UPDATE: COALESCE keeps every field the client did
    // not send; $19 is the name, appended last so nothing renumbered.
    if (sql === 'UPDATE members SET email = COALESCE($2, email), phone = COALESCE($3, phone), dupr_id = COALESCE($4, dupr_id), dupr_rating = COALESCE($5, dupr_rating), dupr_profile_url = COALESCE($6, dupr_profile_url), photo_url = COALESCE($7, photo_url), resides = COALESCE($8, resides), age = COALESCE($9, age), country = COALESCE($10, country), nickname = COALESCE($11, nickname), gender = COALESCE($12, gender), height = COALESCE($13, height), handed = COALESCE($14, handed), singles_rating = COALESCE($15, singles_rating), skinny_rating = COALESCE($16, skinny_rating), self_rated = CASE WHEN $4 IS NOT NULL THEN FALSE ELSE self_rated END, is_admin = COALESCE($17, is_admin), is_ambassador = COALESCE($18, is_ambassador), name = COALESCE($19, name) WHERE id = $1') {
      const m = members.find((x) => x.id === +params[0]);
      if (m) {
        const cols = ['email', 'phone', 'dupr_id', 'dupr_rating', 'dupr_profile_url', 'photo_url',
          'resides', 'age', 'country', 'nickname', 'gender', 'height', 'handed',
          'singles_rating', 'skinny_rating'];
        cols.forEach((c, i) => { if (params[i + 1] != null) m[c] = params[i + 1]; });
        if (params[3] != null) m.self_rated = false;
        if (params[16] != null) m.is_admin = params[16];
        if (params[17] != null) m.is_ambassador = params[17];
        if (params[18] != null) m.name = params[18];
      }
      return { rows: [], rowCount: 1 };
    }
    // PATCH people sync: same COALESCE shape; $11 is the name.
    if (sql === 'UPDATE people SET dupr_id = COALESCE($2, dupr_id), dupr_rating = COALESCE($3, dupr_rating), dupr_profile_url = COALESCE($4, dupr_profile_url), photo_url = COALESCE($5, photo_url), resides = COALESCE($6, resides), age = COALESCE($7, age), country = COALESCE($8, country), phone_type = CASE WHEN $9 THEN $10 ELSE phone_type END, name = COALESCE($11, name), updated_at = now() WHERE id = $1') {
      const p = people.find((x) => x.id === +params[0]);
      if (p) {
        const cols = ['dupr_id', 'dupr_rating', 'dupr_profile_url', 'photo_url',
          'resides', 'age', 'country'];
        cols.forEach((c, i) => { if (params[i + 1] != null) p[c] = params[i + 1]; });
        if (params[8] === true) p.phone_type = params[9];
        if (params[10] != null) p.name = params[10];
      }
      return { rows: [], rowCount: 1 };
    }
    if (sql === 'SELECT COUNT(*)::int AS n FROM members WHERE is_admin = TRUE') {
      return { rows: [{ n: members.filter((m) => m.is_admin).length }], rowCount: 1 };
    }
    if (sql === 'INSERT INTO member_rating_history (person_id, rating_type, old_rating, new_rating, changed_by) VALUES ($1, $2, $3, $4, $5)') {
      history.push({ person_id: params[0], rating_type: params[1], old_rating: params[2], new_rating: params[3], changed_by: params[4] });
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
async function req(method, path, body) {
  const res = await fetch(`http://127.0.0.1:${server.address().port}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, body: data };
}
const memberById = (id) => members.find((m) => m.id === id);
const personById = (id) => people.find((p) => p.id === id);

(async () => {
  server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.on('listening', r));

  // --- server: PATCH /admin/members/:id renames member + person --------------
  let r = await req('PATCH', '/api/admin/members/3', { name: 'Sharon Baird' });
  check(r.status === 200, 'rename to Sharon Baird is 200, got ' + r.status + ' ' + JSON.stringify(r.body));
  check(memberById(3).name === 'Sharon Baird', 'members.name is now Sharon Baird');
  check(personById(3).name === 'Sharon Baird', 'people.name is now Sharon Baird (game-day lists seed from people)');
  check(memberById(3).dupr_id === 'L2JWM6' && memberById(3).dupr_rating === 2.672,
    'renaming leaves DUPR id and rating alone');
  check(personById(3).dupr_rating === 2.672 && personById(3).phone_type === 'iphone',
    'renaming leaves the person row otherwise alone');

  // Whitespace is trimmed by cleanStr.
  r = await req('PATCH', '/api/admin/members/3', { name: '  Sharon  Baird  ' });
  check(r.status === 200, 'padded rename is 200, got ' + r.status);
  check(memberById(3).name === 'Sharon  Baird', 'outer whitespace is trimmed, inner spacing kept');
  await req('PATCH', '/api/admin/members/3', { name: 'Sharon Baird' });

  // Omitted or blank name leaves the name unchanged.
  r = await req('PATCH', '/api/admin/members/3', { email: 'sharon2@example.com' });
  check(r.status === 200, 'PATCH without a name is 200, got ' + r.status);
  check(memberById(3).name === 'Sharon Baird', 'omitted name leaves members.name alone');
  check(personById(3).name === 'Sharon Baird', 'omitted name leaves people.name alone');
  check(memberById(3).email === 'sharon2@example.com', 'other fields in the same save still land');
  r = await req('PATCH', '/api/admin/members/3', { name: '' });
  check(r.status === 200, 'PATCH with a blank name is 200, got ' + r.status);
  check(memberById(3).name === 'Sharon Baird', 'blank name leaves the name alone');

  // Saving a member to their own current name is allowed.
  r = await req('PATCH', '/api/admin/members/3', { name: 'Sharon Baird' });
  check(r.status === 200, 'saving your own current name is 200, got ' + r.status);

  // Another member's name — any case — is rejected, and nothing changes.
  r = await req('PATCH', '/api/admin/members/3', { name: 'Alan Cortez' });
  check(r.status === 409, 'rename to an existing member name is 409, got ' + r.status + ' ' + JSON.stringify(r.body));
  check(String(r.body.error).includes('already a member'), 'the 409 says the name is already a member');
  check(memberById(3).name === 'Sharon Baird' && personById(3).name === 'Sharon Baird',
    'rejected rename leaves both rows alone');
  r = await req('PATCH', '/api/admin/members/3', { name: 'alan cortez' });
  check(r.status === 409, 'rename to the same name in different case is 409, got ' + r.status);
  check(memberById(3).name === 'Sharon Baird', 'rejected case-variant rename leaves the name alone');

  // Unknown member is 404.
  r = await req('PATCH', '/api/admin/members/999', { name: 'Nobody Here' });
  check(r.status === 404, 'PATCH on a missing member is 404, got ' + r.status);

  // --- client: the Name box is on the MEMBER edit form, at the top -----------
  const appJs = fs.readFileSync(require.resolve('../public/app.js'), 'utf8');
  const formStart = appJs.indexOf("body.querySelectorAll('button[data-mem-edit]')");
  const saveStart = appJs.indexOf("document.getElementById('me-save').onclick", formStart);
  assert.ok(formStart > -1 && saveStart > formStart, 'member edit form + save handler must exist');
  const formSrc = appJs.slice(formStart, saveStart);
  check((appJs.match(/id="me-name"/g) || []).length === 1,
    'exactly one me-name input in app.js (member form only, not the player/person forms)');
  check(formSrc.includes('<label>Name</label><input type="text" id="me-name" value="${v(m.name)}">'),
    'member edit form has the Name box, prefilled from the member record');
  check(formSrc.indexOf('id="me-name"') < formSrc.indexOf('id="me-email"'),
    'Name box sits above the Email/Phone row at the top of the form');
  check(formSrc.indexOf('id="me-name"') < formSrc.indexOf('phoneTypePickerHtml'),
    'Name box sits above the phone-type picker too');
  const saveSrc = appJs.slice(saveStart, appJs.indexOf("body.querySelectorAll('button[data-mem-del]')", saveStart));
  check(saveSrc.includes("name: document.getElementById('me-name').value.trim() || null,"),
    'member save sends the name (null when blank, so the server keeps the old one)');
  check((appJs.match(/getElementById\('me-name'\)/g) || []).length === 1,
    'member save reads the Name box exactly once');

  // --- server: the PATCH handler parses + guards the name ---------------------
  const peopleJs = fs.readFileSync(require.resolve('../server/routes/people.js'), 'utf8');
  const patchStart = peopleJs.indexOf("router.patch('/admin/members/:id'");
  const patchEnd = peopleJs.indexOf("router.delete('/admin/members/:id'", patchStart);
  assert.ok(patchStart > -1 && patchEnd > patchStart, 'PATCH /admin/members/:id must exist');
  const patchSrc = peopleJs.slice(patchStart, patchEnd);
  check(patchSrc.includes('const name = cleanStr(req.body.name, 100);'),
    'PATCH parses name with cleanStr (max 100)');
  check(patchSrc.includes("SELECT id FROM members WHERE lower(name) = lower($1) AND id <> $2"),
    'PATCH guards against another member already having the name');
  check(patchSrc.includes('name = COALESCE($19, name)'),
    'members UPDATE writes the name as $19 (appended, nothing renumbered)');
  check(patchSrc.includes('name = COALESCE($11, name)'),
    'people sync UPDATE writes the name as $11 (appended, nothing renumbered)');

  server.close();
  console.log(`\nAll member-name-edit tests passed (${count} assertions).`);
  process.exit(0);
})().catch((e) => {
  console.error(e);
  try { server.close(); } catch { /* already closed */ }
  process.exit(1);
});
