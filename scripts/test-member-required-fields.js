'use strict';
// Member sign-up required fields (Alan, 2026-12-08, corrected 2026-12-08):
// to be an MPA member you must fill in first name, last name, email,
// phone, phone type, and a rating — one of two paths. DUPR path: the
// DUPR ID (exactly 6 letters/numbers) and the DUPR doubles rating.
// Self-rate path: a self-rating (2.5–5.0), for people without a DUPR
// ID. One path must be complete: a DUPR rating without its ID is
// rejected, and a DUPR ID without its rating is rejected. The DUPR ID
// itself is NOT required for everyone — only when the DUPR path is
// chosen. Each required field gets a red asterisk on the form (the
// rating carries one asterisk on the rating group label, since it is
// one or the other), and the form will not submit until all are
// filled. First + last name combine into the one stored name
// ("Alan Cortez"), so the directory, standings, and rosters are
// untouched. Enforced both client-side (Become a Member form) and
// server-side (POST /members, shared assertMemberRequired with the
// Admin add-member form).
//
// Stubs ../db + ../lib/auth before the router loads, then exercises
// the real POST /members endpoint against an in-memory pool, and pins
// the client form statically.
// Run: node scripts/test-member-required-fields.js
const assert = require('assert');
const express = require('express');
const fs = require('fs');

// ---- in-memory state ---------------------------------------------------------
const people = [
  { id: 1, name: 'Alan Cortez', dupr_id: '7D6WR0', dupr_rating: 3.608, dupr_profile_url: null, phone_type: null, photo_url: null, resides: 'Norman Park, GA', age: 62, country: 'USA' },
];
const members = [
  { id: 1, person_id: 1, name: 'Alan Cortez', dupr_id: '7D6WR0', dupr_rating: 3.608, self_rated: false, email: 'alan@example.com', phone: '2295550100', is_admin: true, is_ambassador: false, singles_rating: null, skinny_rating: null },
];
const history = [];
let nextPersonId = 2;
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

  // Every case below sends all required fields except the one under
  // test, so the 400 is for that field and nothing else.
  const full = (over) => ({
    firstName: 'Test', lastName: 'Person', name: 'Test Person',
    duprId: 'TP1234', duprRating: 3.0,
    email: 'test@example.com', phone: '2295550150', phoneType: 'iphone',
    ...over,
  });
  const membersBefore = members.length;

  // --- (a) each required field missing is rejected --------------------------
  // DUPR ID is not in this list: it is only required on the DUPR path
  // (see (c)–(e) below). Every case sends all other required fields.
  const missing = [
    [{ firstName: undefined, name: 'Person' }, 'first name', 'First name'],
    [{ lastName: undefined, name: 'Test' }, 'last name', 'Last name'],
    [{ email: undefined }, 'email', 'email'],
    [{ phone: undefined }, 'phone', 'phone'],
    [{ phoneType: undefined }, 'phone type', 'Phone type'],
  ];
  for (const [over, field, word] of missing) {
    const r = await req(port, 'POST', '/api/members', full(over));
    check(r.status === 400, `missing ${field} is 400, got ` + r.status);
    check(String(r.body.error).toLowerCase().includes(word.toLowerCase()),
      `missing ${field} says so, got: ${r.body.error}`);
  }
  check(members.length === membersBefore, 'rejected creates leave the members table alone');

  // --- (b) complete DUPR sign-up succeeds, names combine --------------------
  let r = await req(port, 'POST', '/api/members', full({}));
  check(r.status === 201, 'complete DUPR sign-up is 201, got ' + r.status + ' ' + JSON.stringify(r.body));
  check(r.body.member && r.body.member.name === 'Test Person', 'response carries the combined full name');
  const tp = memberByName('Test Person');
  check(tp && tp.name === 'Test Person', 'first + last combine into the one stored name');
  check(tp.dupr_id === 'TP1234' && tp.dupr_rating === 3.0, 'member row stores the DUPR id and rating');
  check(tp.self_rated === false, 'DUPR sign-up is not self-rated');
  check(tp.email === 'test@example.com' && tp.phone === '2295550150', 'email and phone land on the member row');
  check(personByName('Test Person').phone_type === 'iphone', 'person row gets the phone type');

  // --- (f) a lowercase DUPR ID is uppercased, a bad one is rejected ---------
  r = await req(port, 'POST', '/api/members', full({ firstName: 'Lower', lastName: 'Case', name: 'Lower Case', duprId: 'lc5678' }));
  check(r.status === 201, 'lowercase DUPR ID sign-up is 201, got ' + r.status);
  check(memberByName('Lower Case').dupr_id === 'LC5678', 'lowercase DUPR ID is stored uppercased');
  r = await req(port, 'POST', '/api/members', full({ firstName: 'Bad', lastName: 'Id', name: 'Bad Id', duprId: 'ABC' }));
  check(r.status === 400, 'bad DUPR ID (not 6 chars) is 400, got ' + r.status);

  // --- (b) self-rate alone (no DUPR ID) succeeds ----------------------------
  // The self-rate path is for people without a DUPR ID: no DUPR rating,
  // no DUPR ID on the record.
  r = await req(port, 'POST', '/api/members', full({
    firstName: 'Self', lastName: 'Rated', name: 'Self Rated',
    selfRated: true, selfRating: 3.5, duprRating: undefined, duprId: undefined,
  }));
  check(r.status === 201, 'self-rate sign-up is 201, got ' + r.status + ' ' + JSON.stringify(r.body));
  const sr = memberByName('Self Rated');
  check(sr && sr.self_rated === true, 'self-rate sign-up flags self_rated');
  check(sr.dupr_id == null && sr.dupr_rating === 3.5, 'self-rate sign-up stores no DUPR id and the self-rating as the rating');
  check(personByName('Self Rated').dupr_id == null, 'person row also carries no DUPR id');

  // --- (e) a DUPR rating with no DUPR ID is rejected (a rating needs its ID) -
  r = await req(port, 'POST', '/api/members', full({
    firstName: 'No', lastName: 'Dupr', name: 'No Dupr',
    duprRating: 3.0, duprId: undefined,
  }));
  check(r.status === 400, 'DUPR rating without a DUPR ID is 400, got ' + r.status);
  check(String(r.body.error).includes('DUPR ID'), 'DUPR rating without a DUPR ID says so');

  // --- (c) DUPR ID with no rating is rejected --------------------------------
  r = await req(port, 'POST', '/api/members', full({
    firstName: 'No', lastName: 'Rating', name: 'No Rating',
    duprRating: undefined,
  }));
  check(r.status === 400, 'DUPR ID without a rating is 400, got ' + r.status);

  // --- (d) neither path complete is rejected ---------------------------------
  r = await req(port, 'POST', '/api/members', full({
    firstName: 'No', lastName: 'Path', name: 'No Path',
    duprId: undefined, duprRating: undefined,
  }));
  check(r.status === 400, 'no DUPR ID, no rating, no self-rate is 400, got ' + r.status);
  r = await req(port, 'POST', '/api/members', full({
    firstName: 'No', lastName: 'Level', name: 'No Level',
    selfRated: true, selfRating: undefined, duprRating: undefined, duprId: undefined,
  }));
  check(r.status === 400, 'self-rate mode without a level is 400, got ' + r.status);
  r = await req(port, 'POST', '/api/members', full({ firstName: 'Low', lastName: 'Rate', name: 'Low Rate', selfRated: true, selfRating: 2.0, duprRating: undefined, duprId: undefined }));
  check(r.status === 400, 'self-rating below 2.5 is 400, got ' + r.status);
  check(members.length === membersBefore + 3, 'only the three good sign-ups created members');

  // --- client: Become a Member form ------------------------------------------
  const appJs = fs.readFileSync(require.resolve('../public/app.js'), 'utf8');
  const formStart = appJs.indexOf('function renderMemberForm(container, onDone)');
  assert.ok(formStart > -1, 'renderMemberForm must exist');
  const formSrc = appJs.slice(formStart, appJs.indexOf('// ---------- league page ----------', formStart));
  for (const id of ['mf-first', 'mf-last', 'mf-email', 'mf-phone', 'mf-dupr', 'mf-rating', 'mf-levels', 'mf-submit', 'mf-err']) {
    check(formSrc.includes(`id="${id}"`), `Become a Member form has #${id}`);
  }
  check(formSrc.includes("phoneTypePickerHtml('mf-phonetype', null, true)"),
    'Become a Member form has the required phone-type picker');
  // Required fields (Alan, 2026-12-08, corrected): first + last name,
  // email, phone, phone type, and the rating — one asterisk on the
  // rating group label, since it is one or the other. The DUPR ID has
  // NO asterisk: it is only required on the DUPR path, and it lives
  // inside that path's block.
  for (const label of ['First name <span class="req">*</span>', 'Last name <span class="req">*</span>',
    'Email <span class="req">*</span>', 'Phone <span class="req">*</span>',
    'Your rating <span class="req">*</span>']) {
    check(formSrc.includes(label), `Become a Member form marks "${label}" required with a red asterisk`);
  }
  check(!formSrc.includes('DUPR ID <span class="req">*</span>'), 'Become a Member form does NOT asterisk the DUPR ID');
  check(!formSrc.includes('DUPR doubles rating <span class="req">*</span>'), 'Become a Member form does NOT asterisk the DUPR doubles rating on its own');
  check(!formSrc.includes('Your level <span class="req">*</span>'), 'Become a Member form does NOT asterisk the self-rate level on its own');
  check(!formSrc.includes('id="mf-name"'), 'Become a Member form no longer has a single full-name box');
  check(formSrc.indexOf('id="mf-dupr"') > formSrc.indexOf('id="mf-dupr-fields"'),
    'DUPR ID field sits inside the DUPR-path block (only asked when that path is chosen)');
  check(formSrc.includes("firstName: first,"), 'Become a Member save sends firstName');
  check(formSrc.includes("lastName: last,"), 'Become a Member save sends lastName');
  check(formSrc.includes("name: `${first} ${last}`"), 'Become a Member save combines first + last into the stored name');
  check(formSrc.includes('let duprId = null;'), 'Become a Member save sends no DUPR ID on the self-rate path');
  check(formSrc.includes("duprId,"), 'Become a Member save sends the DUPR ID on the DUPR path');
  for (const msg of ['First name is required.', 'Last name is required.', 'A valid email is required.',
    'A phone number is required.', 'Phone type is required', 'A DUPR ID is required — or rate yourself if you do not have a DUPR account yet.',
    'A DUPR doubles rating is required.', 'Pick your level.']) {
    check(formSrc.includes(msg), `Become a Member save blocks with "${msg}"`);
  }

  // --- client: the asterisk is red -------------------------------------------
  const css = fs.readFileSync(require.resolve('../public/styles.css'), 'utf8');
  check(css.includes('.req'), 'styles.css has a .req rule for the asterisk');
  check(/\.req\s*\{[^}]*var\(--red\)/.test(css), 'the .req asterisk is red');

  // --- server: both create endpoints share the required-fields check --------
  const peopleJs = fs.readFileSync(require.resolve('../server/routes/people.js'), 'utf8');
  check(peopleJs.includes('function assertMemberRequired(f, body, opts = {})'),
    'shared assertMemberRequired helper exists');
  check((peopleJs.match(/assertMemberRequired\(f, req\.body\)/g) || []).length === 2,
    'both POST /members and POST /admin/members call assertMemberRequired');
  check(peopleJs.includes("assertMemberRequired(f, req.body, { requireLastName: false })"),
    'PATCH /admin/members/:id (the Admin Edit form) calls it too, without forcing a last name in');
  check(peopleJs.includes("if (!f.lastName && opts.requireLastName !== false) throw err(400, 'Last name is required.');"),
    'server requires a last name on sign-up (the Edit form passes requireLastName: false)');
  check(peopleJs.includes("if (!f.phoneType) throw err(400, 'Phone type is required — pick iPhone or Android.');"),
    'server requires a phone type');
  check(peopleJs.includes("if (!f.duprId) throw err(400, 'A DUPR ID is required, or rate yourself if you do not have a DUPR account yet.');"),
    'server requires a DUPR ID on the DUPR path');

  server.close();
  console.log(`\nAll member-required-fields tests passed (${count} assertions).`);
  process.exit(0);
})().catch((e) => {
  console.error(e);
  try { server.close(); } catch { /* already closed */ }
  process.exit(1);
});
