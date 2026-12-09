'use strict';
// Incomplete-profile red flag (Alan, 2026-12-08): a member missing a
// required profile field sees a red flag on their front page naming
// exactly what is missing, and cannot opt themself in until they fix
// it on their profile page. The flag sits directly under the stats
// row, above the announcement / opt-in card, with the approved
// wording ("Your profile is missing something", "You're missing: …",
// "Fill it in to opt in for a game night.", "Fix my profile").
//   - The missing list is labels only, never values, and only ever
//     about the viewer themself.
//   - The self opt-in endpoint rejects an incomplete profile with a
//     400 naming the missing fields; Admin walk-in opt-in is not gated.
//   - The profile edit enforces the same required fields (DUPR ID +
//     rating, or self-rate) so a save with a field still missing is
//     rejected with a named error.
//   - A genuinely single-word member (Jezer) is NOT flagged for a
//     last name, matching the Admin Edit form's { requireLastName:
//     false }.
// Stubs ../db + ../lib/auth before the routers load, then exercises
// the real people + api routers against an in-memory pool, and pins
// the client flag + profile form statically.
// Run: node scripts/test-profile-flag.js
const assert = require('assert');
const express = require('express');
const fs = require('fs');

// ---- in-memory state ---------------------------------------------------------
const people = [
  { id: 1, name: 'Alan Cortez', dupr_id: '7D6WR0', dupr_rating: 3.608, dupr_profile_url: null, phone_type: 'iphone', photo_url: null, resides: 'Norman Park, GA', age: 62, country: 'USA' },
  { id: 2, name: 'No Phone Type', dupr_id: 'NPT001', dupr_rating: 3.0, dupr_profile_url: null, phone_type: null, photo_url: null, resides: null, age: null, country: null },
  { id: 3, name: 'Missing Two', dupr_id: 'MTW002', dupr_rating: 3.2, dupr_profile_url: null, phone_type: null, photo_url: null, resides: null, age: null, country: null },
  { id: 4, name: 'No Rating', dupr_id: null, dupr_rating: null, dupr_profile_url: null, phone_type: 'android', photo_url: null, resides: null, age: null, country: null },
  { id: 5, name: 'Self Rated', dupr_id: null, dupr_rating: 3.5, dupr_profile_url: null, phone_type: 'iphone', photo_url: null, resides: null, age: null, country: null },
  { id: 6, name: 'Jezer', dupr_id: 'Q6MYKR', dupr_rating: 3.0, dupr_profile_url: null, phone_type: 'iphone', photo_url: null, resides: null, age: null, country: null },
  { id: 7, name: 'No Member', dupr_id: null, dupr_rating: null, dupr_profile_url: null, phone_type: null, photo_url: null, resides: null, age: null, country: null },
];
const members = [
  { id: 1, person_id: 1, name: 'Alan Cortez', dupr_id: '7D6WR0', dupr_rating: 3.608, self_rated: false, email: 'alan@example.com', phone: '2295550100', dupr_profile_url: null, photo_url: null, resides: 'Norman Park, GA', age: 62, country: 'USA', nickname: null, gender: null, height: null, handed: null, singles_rating: null, skinny_rating: null },
  { id: 2, person_id: 2, name: 'No Phone Type', dupr_id: 'NPT001', dupr_rating: 3.0, self_rated: false, email: 'npt@example.com', phone: '2295550101', dupr_profile_url: null, photo_url: null, resides: null, age: null, country: null, nickname: null, gender: null, height: null, handed: null, singles_rating: null, skinny_rating: null },
  { id: 3, person_id: 3, name: 'Missing Two', dupr_id: 'MTW002', dupr_rating: 3.2, self_rated: false, email: null, phone: '2295550102', dupr_profile_url: null, photo_url: null, resides: null, age: null, country: null, nickname: null, gender: null, height: null, handed: null, singles_rating: null, skinny_rating: null },
  { id: 4, person_id: 4, name: 'No Rating', dupr_id: null, dupr_rating: null, self_rated: false, email: 'nr@example.com', phone: '2295550103', dupr_profile_url: null, photo_url: null, resides: null, age: null, country: null, nickname: null, gender: null, height: null, handed: null, singles_rating: null, skinny_rating: null },
  { id: 5, person_id: 5, name: 'Self Rated', dupr_id: null, dupr_rating: 3.5, self_rated: true, email: 'sr@example.com', phone: '2295550104', dupr_profile_url: null, photo_url: null, resides: null, age: null, country: null, nickname: null, gender: null, height: null, handed: null, singles_rating: null, skinny_rating: null },
  { id: 6, person_id: 6, name: 'Jezer', dupr_id: 'Q6MYKR', dupr_rating: 3.0, self_rated: false, email: 'jezer@example.com', phone: '2295550105', dupr_profile_url: null, photo_url: null, resides: null, age: null, country: null, nickname: null, gender: null, height: null, handed: null, singles_rating: null, skinny_rating: null },
];
const history = [];
const leagues = [{ id: 5, created_at: new Date(Date.now() - 7 * 24 * 3600 * 1000), deleted_at: null }];
const sessions = [{
  id: 11, league_id: 5, session_number: 3,
  date: new Date(Date.now() + 24 * 3600 * 1000).toISOString().slice(0, 10),
  starts_at: new Date(Date.now() + 24 * 3600 * 1000),
  status: 'upcoming', auto_filled: false, schedule_generated_at: null,
}];
const roster = [1, 2, 3, 4, 5, 6, 7].map((person_id) => ({ league_id: 5, person_id }));
const sessionPlayers = [];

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

    if (sql === 'SELECT * FROM people WHERE id = $1') {
      const found = people.filter((p) => p.id === +params[0]);
      return { rows: found, rowCount: found.length };
    }
    if (sql === 'SELECT * FROM members WHERE person_id = $1') {
      const found = members.filter((m) => m.person_id === +params[0]);
      return { rows: found, rowCount: found.length };
    }
    if (sql === 'SELECT * FROM leagues WHERE id = $1 AND deleted_at IS NULL') {
      const found = leagues.filter((l) => l.id === +params[0] && !l.deleted_at);
      return { rows: found, rowCount: found.length };
    }
    if (sql === 'SELECT * FROM sessions WHERE id = $1 AND league_id = $2') {
      const found = sessions.filter((s) => s.id === +params[0] && s.league_id === +params[1]);
      return { rows: found, rowCount: found.length };
    }
    if (sql === 'SELECT * FROM sessions WHERE league_id = $1 ORDER BY date ASC, session_number ASC') {
      const found = sessions.filter((s) => s.league_id === +params[0]);
      return { rows: found, rowCount: found.length };
    }
    if (sql === 'SELECT 1 FROM player_leagues WHERE league_id = $1 AND person_id = $2') {
      const found = roster.filter((r) => r.league_id === +params[0] && r.person_id === +params[1]);
      return { rows: found, rowCount: found.length };
    }
    if (sql === 'SELECT schedule_generated_at FROM sessions WHERE id = $1') {
      const found = sessions.filter((s) => s.id === +params[0]);
      return { rows: found, rowCount: found.length };
    }
    if (sql === 'INSERT INTO session_players (session_id, person_id, opted_in, opted_in_at, checked_in) VALUES ($1,$2,TRUE,now(),TRUE) ON CONFLICT (session_id, person_id) DO UPDATE SET opted_in = TRUE, opted_in_at = now(), checked_in = TRUE') {
      const row = sessionPlayers.find((r) => r.session_id === +params[0] && r.person_id === +params[1]);
      if (row) row.opted_in = true;
      else sessionPlayers.push({ session_id: +params[0], person_id: +params[1], opted_in: true });
      return { rows: [], rowCount: 1 };
    }
    // PATCH /people/:id/profile: person row (effective DUPR values are
    // written back directly; the other fields keep COALESCE).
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
        if (params[8]) p.phone_type = params[9];
      }
      return { rows: [], rowCount: 1 };
    }
    // PATCH /people/:id/profile: member row (dupr_id / dupr_rating /
    // self_rated are written directly; the rest keep COALESCE).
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
    // PATCH /people/:id/profile: create the member row when the roster
    // player has none yet.
    if (sql === 'INSERT INTO members (person_id, name, email, phone, dupr_id, dupr_rating, dupr_profile_url, photo_url, resides, age, country, nickname, gender, height, handed, singles_rating, skinny_rating, self_rated) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)') {
      const cols = ['person_id', 'name', 'email', 'phone', 'dupr_id', 'dupr_rating', 'dupr_profile_url', 'photo_url', 'resides', 'age', 'country', 'nickname', 'gender', 'height', 'handed', 'singles_rating', 'skinny_rating', 'self_rated'];
      const row = { id: members.length + 1, joined_at: new Date().toISOString() };
      cols.forEach((c, i) => { row[c] = params[i]; });
      members.push(row);
      return { rows: [], rowCount: 1 };
    }
    // Rating history (recordRatingChange + seedRatingBaseline).
    if (sql === 'INSERT INTO member_rating_history (person_id, rating_type, old_rating, new_rating, changed_by) VALUES ($1, $2, $3, $4, $5)') {
      history.push({ person_id: params[0], rating_type: params[1], old_rating: params[2], new_rating: params[3], changed_by: params[4] });
      return { rows: [], rowCount: 1 };
    }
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
app.use('/api', require('../server/routes/api'));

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
const optedIn = (sid, pid) => sessionPlayers.some((r) => r.session_id === sid && r.person_id === pid && r.opted_in);

(async () => {
  server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.on('listening', r));
  const port = server.address().port;

  // --- (a) missing phone type: flag lists it, self opt-in is rejected -----
  let r = await req(port, 'GET', '/api/people/2/missing');
  check(r.status === 200, 'missing endpoint is 200, got ' + r.status);
  check(JSON.stringify(r.body.missing) === JSON.stringify(['Phone type']),
    'missing phone type lists exactly that, got: ' + JSON.stringify(r.body.missing));
  r = await req(port, 'POST', '/api/leagues/5/sessions/11/opt-in', { personId: 2 });
  check(r.status === 400, 'self opt-in with a missing phone type is 400, got ' + r.status);
  check(String(r.body.error).includes('Phone type'), 'opt-in rejection names the missing field, got: ' + r.body.error);
  check(Array.isArray(r.body.missing) && r.body.missing.includes('Phone type'), 'opt-in rejection carries the missing list');
  check(!optedIn(11, 2), 'rejected opt-in leaves the player out');

  // --- (b) missing email + phone type: both listed --------------------------
  r = await req(port, 'GET', '/api/people/3/missing');
  check(JSON.stringify(r.body.missing) === JSON.stringify(['Email', 'Phone type']),
    'missing email + phone type lists both in order, got: ' + JSON.stringify(r.body.missing));
  r = await req(port, 'POST', '/api/leagues/5/sessions/11/opt-in', { personId: 3 });
  check(r.status === 400 && String(r.body.error).includes('Email') && String(r.body.error).includes('Phone type'),
    'opt-in rejection names both missing fields, got: ' + r.body.error);

  // --- (c) complete profiles: no flag, opt-in works -------------------------
  for (const pid of [1, 5, 6]) {
    r = await req(port, 'GET', `/api/people/${pid}/missing`);
    check(JSON.stringify(r.body.missing) === JSON.stringify([]),
      `complete profile ${pid} has no missing fields, got: ` + JSON.stringify(r.body.missing));
  }
  r = await req(port, 'POST', '/api/leagues/5/sessions/11/opt-in', { personId: 1 });
  check(r.status === 200, 'complete profile can opt in, got ' + r.status + ' ' + JSON.stringify(r.body));
  check(optedIn(11, 1), 'opt-in records the player');
  r = await req(port, 'POST', '/api/leagues/5/sessions/11/opt-in', { personId: 5 });
  check(r.status === 200, 'self-rated complete profile can opt in, got ' + r.status);

  // --- (c2) no member record: everything required is missing ----------------
  r = await req(port, 'GET', '/api/people/7/missing');
  check(JSON.stringify(r.body.missing) === JSON.stringify(['Email', 'Phone', 'Phone type', 'Rating']),
    'no member record lists every missing field, got: ' + JSON.stringify(r.body.missing));
  r = await req(port, 'POST', '/api/leagues/5/sessions/11/opt-in', { personId: 7 });
  check(r.status === 400, 'no member record cannot opt in, got ' + r.status);

  // --- (c3) no rating: Rating is listed -------------------------------------
  r = await req(port, 'GET', '/api/people/4/missing');
  check(JSON.stringify(r.body.missing) === JSON.stringify(['Rating']),
    'missing rating lists Rating, got: ' + JSON.stringify(r.body.missing));

  // --- (f) the missing list is labels only — no values leak -----------------
  r = await req(port, 'GET', '/api/people/2/missing');
  check(Object.keys(r.body).sort().join(',') === 'missing,personId',
    'missing response carries only personId + missing, got: ' + Object.keys(r.body).join(','));
  check(!JSON.stringify(r.body).includes('npt@example.com') && !JSON.stringify(r.body).includes('2295550101'),
    'missing response never carries an email or phone value');

  // --- (e) Admin walk-in opt-in is NOT gated --------------------------------
  r = await req(port, 'POST', '/api/admin/leagues/5/sessions/11/opt-in', { personId: 2 });
  check(r.status === 200, 'Admin walk-in opt-in for an incomplete member still works, got ' + r.status + ' ' + JSON.stringify(r.body));
  check(optedIn(11, 2), 'Admin walk-in records the player');

  // --- (g) completing the missing fields clears the flag, unblocks opt-in ---
  // Still missing a field? The save is rejected with a named error.
  r = await req(port, 'PATCH', '/api/people/3/profile', {
    email: null, phone: '2295550102', phoneType: 'iphone',
    duprId: 'MTW002', duprRating: 3.2, selfRated: false, selfRating: null,
  });
  check(r.status === 400, 'profile save still missing email is 400, got ' + r.status);
  check(String(r.body.error).toLowerCase().includes('email'), 'profile save names the missing email, got: ' + r.body.error);
  // Fill it in: the save succeeds and the flag clears.
  r = await req(port, 'PATCH', '/api/people/3/profile', {
    email: 'mt@example.com', phone: '2295550102', phoneType: 'iphone',
    duprId: 'MTW002', duprRating: 3.2, selfRated: false, selfRating: null,
  });
  check(r.status === 200, 'profile save with all fields is 200, got ' + r.status + ' ' + JSON.stringify(r.body));
  r = await req(port, 'GET', '/api/people/3/missing');
  check(JSON.stringify(r.body.missing) === JSON.stringify([]), 'completing the fields clears the flag, got: ' + JSON.stringify(r.body.missing));
  r = await req(port, 'POST', '/api/leagues/5/sessions/11/opt-in', { personId: 3 });
  check(r.status === 200, 'opt-in works once the profile is complete, got ' + r.status);

  // --- (g2) fixing a missing rating via the self-rate path ------------------
  r = await req(port, 'PATCH', '/api/people/4/profile', {
    email: 'nr@example.com', phone: '2295550103', phoneType: 'android',
    duprId: null, duprRating: null, selfRated: true, selfRating: 3.5,
  });
  check(r.status === 200, 'self-rate fix is 200, got ' + r.status + ' ' + JSON.stringify(r.body));
  const m4 = members.find((m) => m.person_id === 4);
  check(m4.self_rated === true && m4.dupr_rating === 3.5 && m4.dupr_id == null,
    'self-rate fix stores the level, clears the DUPR ID, flags self_rated');
  r = await req(port, 'GET', '/api/people/4/missing');
  check(JSON.stringify(r.body.missing) === JSON.stringify([]), 'self-rate fix clears the flag, got: ' + JSON.stringify(r.body.missing));

  // --- (g3) switching back to DUPR clears self_rated ------------------------
  r = await req(port, 'PATCH', '/api/people/5/profile', {
    email: 'sr@example.com', phone: '2295550104', phoneType: 'iphone',
    duprId: 'SR5000', duprRating: 3.5, selfRated: false, selfRating: null,
  });
  check(r.status === 200, 'switch back to DUPR is 200, got ' + r.status);
  const m5 = members.find((m) => m.person_id === 5);
  check(m5.self_rated === false && m5.dupr_id === 'SR5000',
    'switch to DUPR clears self_rated and stores the ID');

  // --- client: the flag helper ----------------------------------------------
  const appJs = fs.readFileSync(require.resolve('../public/app.js'), 'utf8');
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const flagBlock = appJs.match(/\/\/ ---------- Incomplete-profile red flag \(front page\) ----------[\s\S]*?\/\/ ---------- \/Incomplete-profile red flag \(front page\) ----------/);
  assert.ok(flagBlock, 'profile flag helper block must exist in public/app.js');
  const { profileFlagHtml } = eval(`(function () {\n  ${flagBlock[0]}\n  ; return { profileFlagHtml };\n})()`);
  check(typeof profileFlagHtml === 'function', 'profileFlagHtml is a function');
  check(profileFlagHtml([]) === '' && profileFlagHtml(null) === '' && profileFlagHtml(undefined) === '',
    'no missing fields -> no flag (d: unidentified / complete viewer sees nothing)');
  const flagHtml = profileFlagHtml(['Phone type']);
  check(flagHtml.includes('⚠️ Your profile is missing something'), 'flag headline matches the approved preview');
  check(flagHtml.includes('You&rsquo;re missing: Phone type.'), 'flag lists the missing field');
  check(flagHtml.includes('Fill it in to opt in for a game night.'), 'flag says to fill it in to opt in');
  check(flagHtml.includes('href="#/profile"') && flagHtml.includes('>Fix my profile<'), 'flag button goes to the profile page');
  check(flagHtml.includes('class="profile-flag"'), 'flag uses the profile-flag class');
  const flagHtml2 = profileFlagHtml(['Email', 'Phone type']);
  check(flagHtml2.includes('You&rsquo;re missing: Email, Phone type.'), 'flag lists several missing fields');
  // Placement: the flag renders in renderLanding directly under the
  // stats row and above the announcement / opt-in slot cards.
  const landingStart = appJs.indexOf('async function renderLanding');
  assert.ok(landingStart > -1, 'renderLanding must exist');
  const landingSrc = appJs.slice(landingStart, appJs.indexOf('// ---------- league page ----------', landingStart));
  const flagPos = landingSrc.indexOf('profileFlagHtml(profileMissing)');
  const slotPos = landingSrc.indexOf('${slotCards}');
  const statPos = landingSrc.indexOf('class="stat-row"');
  check(flagPos > -1 && statPos > -1 && slotPos > -1, 'landing renders the flag between the stats row and the slot cards');
  check(statPos < flagPos && flagPos < slotPos, 'flag sits under the stats row and above the announcement / opt-in card');
  check(landingSrc.includes("api(`/api/people/${id.personId}/missing`)"),
    'landing fetches the viewer\'s own missing list');

  // --- client: the profile page ----------------------------------------------
  const profStart = appJs.indexOf('async function renderProfile()');
  assert.ok(profStart > -1, 'renderProfile must exist');
  const profSrc = appJs.slice(profStart, appJs.indexOf('// ---------- Round Robin ----------', profStart));
  for (const id of ['pf-email', 'pf-phone', 'pf-dupr', 'pf-rating', 'pf-levels', 'pf-save', 'pf-err']) {
    check(profSrc.includes(`id="${id}"`), `profile page has #${id}`);
  }
  // pf-phonetype is rendered by phoneTypePickerHtml at runtime, so it
  // is pinned by the picker call below, not by a literal id.
  check(profSrc.includes('name="pf-mode"'), 'profile page has the DUPR / self-rate mode switch');
  check(profSrc.includes("phoneTypePickerHtml('pf-phonetype', person.phone_type, true)"),
    'profile page has the required phone-type picker');
  check(profSrc.includes('Email <span class="req">*</span>') && profSrc.includes('Phone <span class="req">*</span>')
    && profSrc.includes('Rating <span class="req">*</span>'),
    'profile page asterisks the required labels');
  check(profSrc.includes('selfRated: mode === \'self\'') && profSrc.includes('selfRating: mode === \'self\' ? pfLevel : null'),
    'profile save sends the self-rate path');
  check(profSrc.includes('A valid email is required.') && profSrc.includes('Phone type is required'),
    'profile save validates the required fields client-side with named errors');

  // --- styles ------------------------------------------------------------------
  const css = fs.readFileSync(require.resolve('../public/styles.css'), 'utf8');
  check(css.includes('.profile-flag'), 'styles.css has the profile-flag rules');
  check(css.includes('.profile-flag-btn'), 'styles.css styles the flag button');
  check(css.includes('#c62828'), 'flag uses the preview red');

  // --- server: the gate lives on self opt-in only ------------------------------
  const apiJs = fs.readFileSync(require.resolve('../server/routes/api.js'), 'utf8');
  const selfOptIn = apiJs.slice(apiJs.indexOf("router.post('/leagues/:id/sessions/:sid/opt-in'"), apiJs.indexOf("router.post('/leagues/:id/sessions/:sid/opt-out'"));
  check(selfOptIn.includes('Complete your profile first'), 'self opt-in carries the profile gate');
  check(selfOptIn.includes('missingProfileFields'), 'self opt-in uses the shared missing-fields helper');
  const adminOptIn = apiJs.slice(apiJs.indexOf("router.post('/admin/leagues/:id/sessions/:sid/opt-in'"), apiJs.indexOf("router.post('/admin/leagues/:id/sessions/:sid/opt-out'"));
  check(!adminOptIn.includes('missingProfileFields') && !adminOptIn.includes('Complete your profile'),
    'Admin walk-in opt-in is not gated');

  server.close();
  console.log(`test-profile-flag: ${count} checks passed`);
})().catch((e) => { try { server.close(); } catch {} console.error(e); process.exit(1); });
