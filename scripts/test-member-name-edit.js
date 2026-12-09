'use strict';
// Admin member edit — Name field.
//
// The Admin → Members → Edit form edited everything EXCEPT the name:
// email, phone, DUPR, ratings, all the profile fields — but no Name
// input, so a member whose last name was missing (Sharon joined as
// just "Sharon") could not be renamed anywhere in the app. This adds
// First name and Last name boxes at the top of that form (same as
// sign-up); saving them combines into the one stored name and syncs
// the linked people row (the game-day lists seed from the people
// table), with the same case-insensitive duplicate-name guard as
// POST /members. A blank or omitted name leaves the name alone.
// A single-word name (Jezer) loads into First name with Last name
// blank and saves back unchanged — the Edit form does not force a
// last name in. The form also carries the same required fields as
// sign-up (email, phone, phone type, and the either/or rating rule),
// enforced on PATCH for full Edit saves; partial updates (the
// phone-type quick tag, a name-only rename) keep working untouched.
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
  { id: 4, name: 'Jezer', dupr_id: 'Q6MYKR', dupr_rating: 3.0, dupr_profile_url: null, phone_type: 'iphone', photo_url: null, resides: null, age: null, country: null },
];
const members = [
  { id: 1, person_id: 1, name: 'Alan Cortez', dupr_id: '7D6WR0', dupr_rating: 3.608, self_rated: false, email: 'alan@example.com', phone: '2295550100', is_admin: true, is_ambassador: false, singles_rating: null, skinny_rating: null },
  { id: 2, person_id: 2, name: 'Pat Profile', dupr_id: 'PAT123', dupr_rating: 3.5, self_rated: false, email: 'pat@example.com', phone: '2295550101', is_admin: false, is_ambassador: false, singles_rating: null, skinny_rating: null },
  { id: 3, person_id: 3, name: 'Sharon', dupr_id: 'L2JWM6', dupr_rating: 2.672, self_rated: false, email: 'sharon@example.com', phone: '2295550102', is_admin: false, is_ambassador: false, singles_rating: null, skinny_rating: null },
  { id: 4, person_id: 4, name: 'Jezer', dupr_id: 'Q6MYKR', dupr_rating: 3.0, self_rated: false, email: 'jezerr76@gmail.com', phone: '2295897732', is_admin: false, is_ambassador: false, singles_rating: null, skinny_rating: null },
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
    // $20 clears the DUPR ID on a full edit that switches to self-rated;
    // $21 sets self_rated explicitly on a full edit (partial updates
    // leave both alone, as before).
    if (sql === 'UPDATE members SET email = COALESCE($2, email), phone = COALESCE($3, phone), dupr_id = CASE WHEN $20 THEN NULL ELSE COALESCE($4, dupr_id) END, dupr_rating = COALESCE($5, dupr_rating), dupr_profile_url = COALESCE($6, dupr_profile_url), photo_url = COALESCE($7, photo_url), resides = COALESCE($8, resides), age = COALESCE($9, age), country = COALESCE($10, country), nickname = COALESCE($11, nickname), gender = COALESCE($12, gender), height = COALESCE($13, height), handed = COALESCE($14, handed), singles_rating = COALESCE($15, singles_rating), skinny_rating = COALESCE($16, skinny_rating), self_rated = COALESCE($21, CASE WHEN $4 IS NOT NULL THEN FALSE ELSE self_rated END), is_admin = COALESCE($17, is_admin), is_ambassador = COALESCE($18, is_ambassador), name = COALESCE($19, name) WHERE id = $1') {
      const m = members.find((x) => x.id === +params[0]);
      if (m) {
        const cols = ['email', 'phone', 'dupr_id', 'dupr_rating', 'dupr_profile_url', 'photo_url',
          'resides', 'age', 'country', 'nickname', 'gender', 'height', 'handed',
          'singles_rating', 'skinny_rating'];
        cols.forEach((c, i) => { if (params[i + 1] != null) m[c] = params[i + 1]; });
        // dupr_id: cleared on a full self-rated edit ($20), else the
        // COALESCE in the loop above. dupr_rating rides in the loop as $5.
        if (params[19] === true) m.dupr_id = null;
        if (params[20] != null) m.self_rated = params[20];
        else if (params[3] != null) m.self_rated = false;
        if (params[16] != null) m.is_admin = params[16];
        if (params[17] != null) m.is_ambassador = params[17];
        if (params[18] != null) m.name = params[18];
      }
      return { rows: [], rowCount: 1 };
    }
    // PATCH people sync: same COALESCE shape; $11 is the name. $12
    // clears the DUPR ID on a full edit that switches to self-rated.
    if (sql === 'UPDATE people SET dupr_id = CASE WHEN $12 THEN NULL ELSE COALESCE($2, dupr_id) END, dupr_rating = COALESCE($3, dupr_rating), dupr_profile_url = COALESCE($4, dupr_profile_url), photo_url = COALESCE($5, photo_url), resides = COALESCE($6, resides), age = COALESCE($7, age), country = COALESCE($8, country), phone_type = CASE WHEN $9 THEN $10 ELSE phone_type END, name = COALESCE($11, name), updated_at = now() WHERE id = $1') {
      const p = people.find((x) => x.id === +params[0]);
      if (p) {
        if (params[11] === true) p.dupr_id = null;
        else if (params[1] != null) p.dupr_id = params[1];
        const cols = ['dupr_rating', 'dupr_profile_url', 'photo_url',
          'resides', 'age', 'country'];
        cols.forEach((c, i) => { if (params[i + 2] != null) p[c] = params[i + 2]; });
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

  // --- server: full Edit-form saves enforce the required fields ---------
  // A full Edit save carries firstName/lastName (Admin → Members →
  // Edit, same required fields as sign-up): first name, email, phone,
  // phone type, and a rating — DUPR ID + rating, or self-rate.
  const fullEdit = (over) => ({
    firstName: 'Alan', lastName: 'Cortez', name: 'Alan Cortez',
    email: 'alan@example.com', phone: '2295550100', phoneType: 'iphone',
    duprId: '7D6WR0', duprRating: 3.608, selfRated: false, selfRating: null,
    ...over,
  });

  // (a) a full edit with first + last name saves the combined name.
  r = await req('PATCH', '/api/admin/members/2', fullEdit({
    firstName: 'Patrick', lastName: 'Profile', name: 'Patrick Profile',
    email: 'pat@example.com', phone: '2295550101', duprId: 'PAT123', duprRating: 3.5,
  }));
  check(r.status === 200, 'full edit with first + last name is 200, got ' + r.status + ' ' + JSON.stringify(r.body));
  check(memberById(2).name === 'Patrick Profile', 'first + last combine into the one stored name');
  check(personById(2).name === 'Patrick Profile', 'people row gets the combined name too');
  check(memberById(2).dupr_id === 'PAT123' && memberById(2).dupr_rating === 3.5,
    'a DUPR edit (d) keeps the DUPR id and rating');

  // (b) a single-word name loads into First name with Last name blank
  // and saves back unchanged — no last name is forced in.
  r = await req('PATCH', '/api/admin/members/4', fullEdit({
    firstName: 'Jezer', lastName: '', name: 'Jezer',
    email: 'jezerr76@gmail.com', phone: '2295897732', duprId: 'Q6MYKR', duprRating: 3.0,
  }));
  check(r.status === 200, 'single-word name saves back unchanged, got ' + r.status + ' ' + JSON.stringify(r.body));
  check(memberById(4).name === 'Jezer', 'single-word member name stays Jezer');
  check(personById(4).name === 'Jezer', 'people row also stays Jezer');

  // (c) a full edit missing email / phone / phone type / rating is 400.
  for (const [over, field, word] of [
    [{ email: undefined }, 'email', 'email'],
    [{ phone: undefined }, 'phone', 'phone'],
    [{ phoneType: undefined }, 'phone type', 'Phone type'],
    [{ duprRating: undefined }, 'DUPR rating', 'DUPR doubles rating'],
    [{ duprId: undefined, duprRating: undefined }, 'neither rating path', 'DUPR ID'],
    [{ duprId: undefined }, 'DUPR rating without its ID', 'DUPR ID'],
    [{ selfRated: true, selfRating: undefined, duprId: undefined, duprRating: undefined }, 'self-rate without a level', 'self-rating'],
  ]) {
    r = await req('PATCH', '/api/admin/members/1', fullEdit(over));
    check(r.status === 400, `full edit missing ${field} is 400, got ` + r.status);
    check(String(r.body.error).toLowerCase().includes(word.toLowerCase()),
      `full edit missing ${field} says so, got: ${r.body.error}`);
  }
  check(memberById(1).email === 'alan@example.com', 'rejected edits leave the member row alone');

  // (e) switching to self-rate clears the DUPR ID and flags self_rated.
  r = await req('PATCH', '/api/admin/members/4', fullEdit({
    firstName: 'Jezer', lastName: '', name: 'Jezer',
    email: 'jezerr76@gmail.com', phone: '2295897732',
    selfRated: true, selfRating: 3.5, duprId: undefined, duprRating: undefined,
  }));
  check(r.status === 200, 'switch to self-rate is 200, got ' + r.status + ' ' + JSON.stringify(r.body));
  check(memberById(4).self_rated === true, 'switch to self-rate flags self_rated');
  check(memberById(4).dupr_id == null && memberById(4).dupr_rating === 3.5,
    'switch to self-rate clears the DUPR id and stores the self-rating');
  check(personById(4).dupr_id == null && personById(4).dupr_rating === 3.5,
    'person row also clears the DUPR id and takes the self-rating');
  check(memberById(4).name === 'Jezer', 'switching rating paths leaves the single-word name alone');

  // A partial update (the phone-type quick tag) still works with no
  // required fields attached — only the field sent is touched.
  r = await req('PATCH', '/api/admin/members/4', { phoneType: 'android' });
  check(r.status === 200, 'partial phone-type PATCH is 200, got ' + r.status);
  check(personById(4).phone_type === 'android', 'quick-tag PATCH sets the phone type');
  check(memberById(4).name === 'Jezer', 'partial PATCH leaves the name alone');

  // --- client: first + last name boxes sit at the top of the MEMBER edit form ---
  const appJs = fs.readFileSync(require.resolve('../public/app.js'), 'utf8');
  const formStart = appJs.indexOf("body.querySelectorAll('button[data-mem-edit]')");
  const saveStart = appJs.indexOf("document.getElementById('me-save').onclick", formStart);
  assert.ok(formStart > -1 && saveStart > formStart, 'member edit form + save handler must exist');
  const formSrc = appJs.slice(formStart, saveStart);
  check((appJs.match(/id="me-first"/g) || []).length === 1,
    'exactly one me-first input in app.js (member edit form only)');
  check((appJs.match(/id="me-last"/g) || []).length === 1,
    'exactly one me-last input in app.js (member edit form only)');
  check(!appJs.includes('id="me-name"'), 'the single full-name box is gone from the member edit form');
  check(formSrc.includes('First name <span class="req">*</span>'), 'member edit form marks First name required');
  check(formSrc.includes('Last name <span class="req">*</span>'), 'member edit form marks Last name required');
  check(formSrc.includes('Email <span class="req">*</span>'), 'member edit form marks Email required');
  check(formSrc.includes('Phone <span class="req">*</span>'), 'member edit form marks Phone required');
  check(formSrc.includes('Rating <span class="req">*</span>'), 'member edit form marks the rating group required');
  check(!formSrc.includes('DUPR ID <span class="req">*</span>'), 'member edit form does NOT asterisk the DUPR ID');
  check(formSrc.includes("phoneTypePickerHtml('me-phonetype', m.phone_type, true)"),
    'member edit form has the required phone-type picker (no "(optional)")');
  check(!formSrc.includes('Phone type (optional)'), 'member edit form never says Phone type is optional');
  check(formSrc.includes('id="me-first"') && formSrc.indexOf('id="me-first"') < formSrc.indexOf('id="me-email"'),
    'First/Last name boxes sit above the Email/Phone row at the top of the form');
  check(formSrc.indexOf('id="me-first"') < formSrc.indexOf('phoneTypePickerHtml'),
    'First/Last name boxes sit above the phone-type picker too');
  // The stored name splits on the first space: "Karen Susan Womble"
  // becomes first "Karen", last "Susan Womble"; a single-word name
  // goes in First name with Last name blank.
  check(formSrc.includes('.split(/\\s+/)'), 'member edit form splits the stored name on whitespace');
  check(formSrc.includes('meNameParts.slice(1).join'), 'the last name is everything after the first word');
  // Rating: DUPR path or self-rate path, same as sign-up.
  check(formSrc.includes('name="me-mode"'), 'member edit form has the DUPR / self-rate mode radio');
  check(formSrc.includes('id="me-dupr-fields"') && formSrc.includes('id="me-self-fields"'),
    'member edit form has both the DUPR-path and self-rate-path blocks');
  check(formSrc.includes('id="me-levels"'), 'member edit form has the self-rate level picker');
  check(formSrc.includes('meLevel'), 'member edit form tracks the picked level');
  const saveSrc = appJs.slice(saveStart, appJs.indexOf("body.querySelectorAll('button[data-mem-del]')", saveStart));
  check(saveSrc.includes('firstName: first,'), 'member save sends firstName');
  check(saveSrc.includes('lastName: last,'), 'member save sends lastName');
  check(saveSrc.includes('name: last ? `${first} ${last}` : first,'), 'member save combines first + last (a blank last name saves just the first name)');
  check((appJs.match(/getElementById\('me-first'\)/g) || []).length === 1,
    'member save reads the First name box exactly once');
  check((appJs.match(/getElementById\('me-last'\)/g) || []).length === 1,
    'member save reads the Last name box exactly once');
  check(!appJs.includes("getElementById('me-name')"), 'nothing reads the old single Name box anymore');
  for (const msg of ['First name is required.', 'A valid email is required.',
    'A phone number is required.', 'Phone type is required',
    'A DUPR ID is required — or rate them if they do not have a DUPR account yet.',
    'A DUPR doubles rating is required.', 'Pick their level.']) {
    check(saveSrc.includes(msg), `member save blocks with "${msg}"`);
  }

  // --- server: the PATCH handler parses + guards the name ---------------------
  const peopleJs = fs.readFileSync(require.resolve('../server/routes/people.js'), 'utf8');
  const patchStart = peopleJs.indexOf("router.patch('/admin/members/:id'");
  const patchEnd = peopleJs.indexOf("router.delete('/admin/members/:id'", patchStart);
  assert.ok(patchStart > -1 && patchEnd > patchStart, 'PATCH /admin/members/:id must exist');
  const patchSrc = peopleJs.slice(patchStart, patchEnd);
  check(patchSrc.includes('const f = parseMemberFields(req.body);'),
    'PATCH parses the shared member fields (first/last name, rating paths)');
  check(patchSrc.includes("assertMemberRequired(f, req.body, { requireLastName: false })"),
    'a full Edit save enforces the required fields, without forcing a last name in');
  check(patchSrc.includes("SELECT id FROM members WHERE lower(name) = lower($1) AND id <> $2"),
    'PATCH guards against another member already having the name');
  check(patchSrc.includes('dupr_id = CASE WHEN $20 THEN NULL ELSE COALESCE($4, dupr_id) END'),
    'members UPDATE clears the DUPR ID on a full self-rated edit ($20)');
  check(patchSrc.includes('self_rated = COALESCE($21, CASE WHEN $4 IS NOT NULL THEN FALSE ELSE self_rated END)'),
    'members UPDATE sets self_rated explicitly on a full edit ($21), partial updates keep the old rule');
  check(patchSrc.includes('name = COALESCE($19, name)'),
    'members UPDATE writes the name as $19 (appended, nothing renumbered)');
  check(patchSrc.includes('dupr_id = CASE WHEN $12 THEN NULL ELSE COALESCE($2, dupr_id) END'),
    'people sync UPDATE clears the DUPR ID on a full self-rated edit ($12)');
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
