'use strict';
// Phase 2 routes: Members directory + Become a Member, join flow +
// registrations, My Dashboard / My Profile, multi-league lookups,
// Admin members/registrations/announce, per-league logo color.
// Email/phone are Admin-only: public endpoints never return them.
const express = require('express');
const { pool } = require('../db');
const auth = require('../lib/auth');
const {
  getLeague,
  getSessions,
  loadStandingsData,
  findOrCreatePerson,
  rosterCount,
  parseStartRank,
  parseRegistrationCloseDate,
  registrationState,
  assertRegistrationOpen,
  loadRegistrationState,
  maybeCloseRegistration,
  normalizeLeague,
  cleanContactPhone,
  dateOnly,
  skillRangeError,
  canChangeGameDays,
  regenerateSessions,
} = require('../lib/league');
const { zonedToUtc, timeOfDay } = require('../lib/time');
const { getWaitingRows } = require('../lib/alerts');
const { missingProfileFields } = require('../lib/profile');

const router = express.Router();

function asInt(v) {
  const n = Number(v);
  return Number.isInteger(n) ? n : null;
}

async function handle(fn, req, res) {
  try {
    await fn(req, res);
  } catch (e) {
    console.error(e);
    res.status(e.status || 500).json({ error: e.message || 'Server error.' });
  }
}

function err(status, message) {
  const e = new Error(message);
  e.status = status;
  return e;
}

function cleanStr(v, max = 200) {
  if (v == null) return null;
  const s = String(v).trim();
  return s ? s.slice(0, max) : null;
}

function cleanRating(v) {
  if (v == null || v === '') return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > 9) return null;
  return n;
}

// Rating history (migration 013): record a rating change, but only when
// the effective value actually moved. changedBy is 'member' for a My
// Profile save or 'admin' for an Admin edit. A failed save records
// nothing — callers record only after their updates succeed.
async function recordRatingChange(pool, personId, ratingType, oldVal, newVal, changedBy) {
  const oldN = oldVal == null ? null : Number(oldVal);
  const newN = newVal == null ? null : Number(newVal);
  if (oldN === newN) return;
  await pool.query(
    `INSERT INTO member_rating_history (person_id, rating_type, old_rating, new_rating, changed_by)
     VALUES ($1, $2, $3, $4, $5)`,
    [personId, ratingType, oldN, newN, changedBy]
  );
}

// Go-live baseline for a just-created member record: one row per rating
// the member currently has, so the timeline has a starting point.
async function seedRatingBaseline(pool, personId, ratings) {
  for (const [type, val] of [['doubles', ratings.dupr], ['singles', ratings.singles], ['skinny', ratings.skinny]]) {
    if (val == null) continue;
    await pool.query(
      `INSERT INTO member_rating_history (person_id, rating_type, old_rating, new_rating, changed_by)
       VALUES ($1, $2, NULL, $3, 'system')`,
      [personId, type, Number(val)]
    );
  }
}

// A DUPR ID is exactly 6 letters and numbers (e.g. 7D6WR0). Blank is fine —
// self-rated members have no DUPR ID yet. Normalizes to uppercase so
// "pw5jnx" is stored as "PW5JNX".
function cleanDuprId(v) {
  if (v == null) return null;
  const s = String(v).trim().toUpperCase();
  return s || null;
}

// Returns an error message when a supplied DUPR ID doesn't match the
// 6-letters-and-numbers shape, else null. Blank is never an error.
function duprIdError(v, selfRateHint = true) {
  if (!v) return null;
  if (/^[A-Z0-9]{6}$/.test(v)) return null;
  return selfRateHint
    ? 'That doesn\'t look like a DUPR ID — it\'s 6 letters and numbers. If you don\'t have one yet, choose \'I\'ll rate myself\' instead.'
    : 'That doesn\'t look like a DUPR ID — it\'s 6 letters and numbers.';
}

// A phone's type — iPhone or Android — is recorded, never inferred: a
// phone number cannot say which it is. Blank/unknown is fine everywhere;
// it only ever shows as a small tag next to the name, so Alan knows
// whether he can text them from the iMac or needs his phone.
function cleanPhoneType(v) {
  if (v == null) return null;
  const s = String(v).trim().toLowerCase();
  return (s === 'iphone' || s === 'android') ? s : null;
}

// Returns an error message when a supplied phone type is neither iPhone,
// Android, nor blank — else null. Used by the five write endpoints.
function phoneTypeError(v) {
  if (v == null) return null;
  const s = String(v).trim();
  if (!s || s.toLowerCase() === 'iphone' || s.toLowerCase() === 'android') return null;
  return 'Phone type must be iPhone, Android, or left blank.';
}

// Leagues a person is on the roster of (names only).
async function leaguesOfPerson(client, personId) {
  const { rows } = await client.query(
    `SELECT l.id, l.name, l.type, l.skill, l.format, l.day, l.time,
            l.season, l.logo_color, l.start_date, l.stop_date
       FROM player_leagues pl JOIN leagues l ON l.id = pl.league_id
      WHERE pl.person_id = $1 AND l.deleted_at IS NULL ORDER BY l.start_date ASC`,
    [personId]
  );
  return rows.map(normalizeLeague);
}

// ---------------------------------------------------------------- members (public)

// Public directory: NO email/phone, ever.
router.get('/members', (req, res) =>
  handle(async () => {
    const { rows } = await pool.query(
      `SELECT m.id, m.person_id, m.name, m.dupr_id, m.dupr_rating,
              m.dupr_profile_url, m.photo_url, m.resides, m.age, m.country,
              m.nickname, m.gender, m.height, m.handed,
              m.singles_rating, m.skinny_rating, m.self_rated,
              m.joined_at,
              COALESCE((SELECT json_agg(l.name)
                          FROM player_leagues pl JOIN leagues l ON l.id = pl.league_id
                         WHERE pl.person_id = m.person_id AND l.deleted_at IS NULL), '[]'::json) AS leagues,
              EXISTS (SELECT 1 FROM player_leagues pl WHERE pl.person_id = m.person_id) AS is_player
         FROM members m ORDER BY m.name ASC`
    );
    res.json({ members: rows });
  }, req, res)
);

// Public name search (cover "I'm already a member" find-my-name).
router.get('/members/search', (req, res) =>
  handle(async () => {
    const q = cleanStr(req.query.q, 100);
    if (!q) return res.json({ members: [] });
    const { rows } = await pool.query(
      `SELECT m.id, m.person_id, m.name, m.dupr_id, m.dupr_rating,
              m.dupr_profile_url, m.photo_url, m.resides, m.age, m.country,
              m.nickname, m.gender, m.height, m.handed,
              m.singles_rating, m.skinny_rating, m.self_rated
         FROM members m WHERE lower(m.name) LIKE '%' || lower($1) || '%'
        ORDER BY m.name ASC LIMIT 20`,
      [q]
    );
    res.json({ members: rows });
  }, req, res)
);

// Become a free MPA member. A DUPR account is the standard way in;
// a self-rating (2.5–5.0, no DUPR account yet) is the fallback.
// Duplicate names are rejected; an existing person record is linked, not
// duplicated. Returns the public member (no email/phone).
// Look a member up by DUPR ID — the join page's member check. Returns
// public fields only (no email/phone): a match means they're already an
// MPA member, so the join form welcomes them back instead of repeating
// the new-member steps. 404 means not a member yet.
router.get('/members/by-dupr/:duprId', (req, res) =>
  handle(async () => {
    const duprId = cleanStr(req.params.duprId, 50);
    if (!duprId) throw err(400, 'A DUPR ID is required.');
    const { rows } = await pool.query(
      `SELECT id, person_id, name, dupr_id, dupr_rating, photo_url, resides, age, country, self_rated
         FROM members WHERE lower(dupr_id) = lower($1) LIMIT 1`,
      [duprId]
    );
    const m = rows[0];
    if (!m) throw err(404, 'No member with that DUPR ID.');
    res.json({
      member: {
        id: m.id, person_id: m.person_id, name: m.name, dupr_id: m.dupr_id,
        dupr_rating: m.dupr_rating == null ? null : Number(m.dupr_rating),
        self_rated: Boolean(m.self_rated),
        photo_url: m.photo_url, resides: m.resides, age: m.age, country: m.country,
      },
    });
  }, req, res)
);

// Parse the member fields shared by Become a Member (public) and the
// Admin add-member form: same shapes, same cleaning. Which of them are
// required is decided per endpoint, below — both endpoints require the
// same set (assertMemberRequired).
function parseMemberFields(body) {
  const selfRated = body.selfRated === true;
  const selfRating = cleanRating(body.selfRating);
  const firstName = cleanStr(body.firstName, 100);
  const lastName = cleanStr(body.lastName, 100);
  return {
    firstName,
    lastName,
    // First + last name boxes on the sign-up form combine into the one
    // stored name, exactly as before ("Alan Cortez"); a body with only
    // `name` (old clients) still yields the same stored name.
    name: firstName && lastName ? `${firstName} ${lastName}` : cleanStr(body.name),
    email: cleanStr(body.email),
    phone: cleanStr(body.phone),
    phoneType: cleanPhoneType(body.phoneType),
    duprId: cleanDuprId(body.duprId),
    duprRating: cleanRating(body.duprRating),
    duprProfileUrl: cleanStr(body.duprProfileUrl, 500),
    photoUrl: cleanStr(body.photoUrl, 500),
    resides: cleanStr(body.resides),
    age: asInt(body.age),
    country: cleanStr(body.country),
    nickname: cleanStr(body.nickname, 100),
    gender: cleanStr(body.gender, 20),
    height: cleanStr(body.height, 20),
    handed: cleanStr(body.handed, 20),
    singlesRating: cleanRating(body.singlesRating),
    skinnyRating: cleanRating(body.skinnyRating),
    selfRated,
    selfRating,
    // Effective doubles rating: the self-rating, or the DUPR rating.
    rating: selfRated ? selfRating : cleanRating(body.duprRating),
  };
}

// Required to be an MPA member (Alan, 2026-12-08): first name, last
// name, email, phone, phone type, and a rating — one of two paths.
// DUPR path: the DUPR ID (exactly 6 letters/numbers) and the DUPR
// doubles rating. Self-rate path: a self-rating (2.5–5.0), for people
// without a DUPR ID. One path must be complete: a DUPR rating without
// its ID is rejected, and a DUPR ID without its rating is rejected.
// The DUPR ID itself is NOT required for everyone — only when the
// DUPR path is chosen. Shared by public POST /members and Admin POST
// /admin/members so the two stay in sync. PATCH /admin/members/:id
// (the Admin Edit form) calls it too, with { requireLastName: false }:
// a genuinely single-word member (Jezer) must be saveable unchanged,
// so the Edit form does not force a last name in — the combined name
// is just the first name. Sign-up still requires one.
function assertMemberRequired(f, body, opts = {}) {
  if (!f.firstName) throw err(400, 'First name is required.');
  if (!f.lastName && opts.requireLastName !== false) throw err(400, 'Last name is required.');
  if (!f.email || !f.email.includes('@')) throw err(400, 'A valid email is required.');
  if (!f.phone) throw err(400, 'A phone number is required.');
  const ptErr = phoneTypeError(body.phoneType);
  if (ptErr) throw err(400, ptErr);
  if (!f.phoneType) throw err(400, 'Phone type is required — pick iPhone or Android.');
  const idErr = duprIdError(f.duprId, false);
  if (idErr) throw err(400, idErr);
  if (f.selfRated) {
    if (f.rating == null || f.rating < 2.5 || f.rating > 5.0) throw err(400, 'Pick your self-rating (2.5 to 5.0).');
  } else {
    if (!f.duprId) throw err(400, 'A DUPR ID is required, or rate yourself if you do not have a DUPR account yet.');
    if (f.rating == null) throw err(400, 'A DUPR doubles rating is required.');
  }
}

// Create the member + person rows: duplicate-name guard, link-or-create
// the person, insert the member, seed the rating-history baseline.
// Shared by public POST /members and Admin POST /admin/members — the
// two endpoints differ only in which fields they require, never in how
// the record is built.
async function createMember(client, f) {
  const dup = await client.query('SELECT id FROM members WHERE lower(name) = lower($1)', [f.name]);
  if (dup.rows.length) throw err(409, 'That name is already a member.');
  // Link to an existing person record (e.g. a roster player) or create one.
  const person = await findOrCreatePerson(client, {
    name: f.name,
    duprId: f.selfRated ? null : f.duprId,
    duprRating: f.rating,
    duprProfileUrl: f.duprProfileUrl,
  });
  await client.query(
    `UPDATE people SET photo_url = COALESCE(photo_url, $2), resides = COALESCE(resides, $3),
       age = COALESCE(age, $4), country = COALESCE(country, $5),
       phone_type = COALESCE(phone_type, $6), updated_at = now()
     WHERE id = $1`,
    [person.id, f.photoUrl, f.resides, f.age, f.country, f.phoneType]
  );
  const { rows } = await client.query(
    `INSERT INTO members (person_id, name, email, phone, dupr_id, dupr_rating,
                          dupr_profile_url, photo_url, resides, age, country,
                          nickname, gender, height, handed, singles_rating, skinny_rating, self_rated)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18) RETURNING *`,
    [person.id, f.name, f.email, f.phone, f.selfRated ? null : f.duprId, f.rating, f.duprProfileUrl, f.photoUrl, f.resides, f.age, f.country,
     f.nickname, f.gender, f.height, f.handed, f.singlesRating, f.skinnyRating, f.selfRated]
  );
  const m = rows[0];
  // Rating-history baseline so the new member's timeline has a start.
  await seedRatingBaseline(client, m.person_id, { dupr: m.dupr_rating, singles: m.singles_rating, skinny: m.skinny_rating });
  return m;
}

// Public member shape (no email/phone): the response of both create endpoints.
function publicMember(m) {
  return {
    id: m.id, person_id: m.person_id, name: m.name, dupr_id: m.dupr_id,
    dupr_rating: m.dupr_rating == null ? null : Number(m.dupr_rating), dupr_profile_url: m.dupr_profile_url,
    self_rated: Boolean(m.self_rated),
    photo_url: m.photo_url, resides: m.resides, age: m.age, country: m.country,
    nickname: m.nickname, gender: m.gender, height: m.height, handed: m.handed,
    singles_rating: m.singles_rating == null ? null : Number(m.singles_rating),
    skinny_rating: m.skinny_rating == null ? null : Number(m.skinny_rating),
    joined_at: m.joined_at,
  };
}

router.post('/members', (req, res) =>
  handle(async () => {
    const f = parseMemberFields(req.body);
    assertMemberRequired(f, req.body);
    if (f.duprProfileUrl && !/^https:\/\//i.test(f.duprProfileUrl)) {
      throw err(400, 'The DUPR profile link must start with https://');
    }
    const m = await createMember(pool, f);
    res.status(201).json({ member: publicMember(m) });
  }, req, res)
);

// ---------------------------------------------------------------- join flow + registrations (public submit)

// Registration close (Alan, 2026-12-12): a league closes when the
// Admin switch is closed, the roster hits the league max (36), or
// the registration close date has passed — and once closed the
// roster is locked, no one let in until the next league. The full
// check still sits after the roster guard in the submit flow, so a
// rostered player gets the already-in message; switch/date closes
// are checked up front. No registration row is made when closed.
async function assertRegistrationNotFull(client, league) {
  const state = await loadRegistrationState(client, league);
  if (state.reason === 'full') assertRegistrationOpen(state);
  return state;
}

// Submit a league registration (DUPR step, then details). Saves a pending
// registration for Admin. No payment verification, no payment gate.
// Membership gate: joining a league requires an MPA member record —
// signing up here does NOT create one, so a non-member is turned away
// and sent to Become a Member first.
router.post('/leagues/:id/registrations', (req, res) =>
  handle(async () => {
    const league = await getLeague(pool, req.params.id);
    if (!league) throw err(404, 'League not found.');
    // Switch-closed and date-closed turn sign-ups away up front with
    // the plain reason; full is checked after the roster guard below
    // so a rostered player still gets the already-in message.
    const regState = await loadRegistrationState(pool, league);
    if (regState.reason === 'admin' || regState.reason === 'date') {
      assertRegistrationOpen(regState);
    }

    const name = cleanStr(req.body.name);
    const duprId = cleanDuprId(req.body.duprId);
    const duprRating = cleanRating(req.body.duprRating);
    const membershipType = req.body.membershipType === 'non-member' ? 'non-member' : 'member';
    const email = cleanStr(req.body.email);
    const phone = cleanStr(req.body.phone);
    const phoneType = cleanPhoneType(req.body.phoneType);
    // Self-rating fallback: no DUPR account yet, so the player rates
    // themself from the 2.5–5.0 picker. DUPR stays the standard path.
    const selfRated = req.body.selfRated === true;
    const selfRating = cleanRating(req.body.selfRating);
    if (!name) throw err(400, 'Name is required.');
    const idErr = duprIdError(duprId);
    if (idErr) throw err(400, idErr);
    const ptErr = phoneTypeError(req.body.phoneType);
    if (ptErr) throw err(400, ptErr);
    const rating = selfRated ? selfRating : duprRating;
    if (selfRated) {
      if (rating == null || rating < 2.5 || rating > 5.0) throw err(400, 'Pick your self-rating (2.5 to 5.0).');
    } else {
      if (!duprId) throw err(400, 'A DUPR ID is required, or rate yourself if you do not have a DUPR account yet.');
      if (rating == null) throw err(400, 'A DUPR doubles rating is required.');
    }
    if (!email || !email.includes('@')) throw err(400, 'A valid email is required.');
    if (!phone) throw err(400, 'A phone number is required.');

    // The league's skill band is the qualifier: a rating outside it cannot
    // join this league (the join page shows the same check up front).
    const skillErr = skillRangeError(league.skill, rating, selfRated ? 'rating' : 'DUPR rating');
    if (skillErr) throw err(400, skillErr);

    // Membership gate: the signer-upper must already be an MPA member
    // (a row in members) under their OWN name. The old check matched a
    // DUPR ID OR a name — a DUPR ID belonging to someone else counted,
    // so Jana Wear signed up for the test league with Michael Lane
    // Wear's DUPR ID (EWVLJJ) and sailed through on his member row,
    // landing on the roster with no member record of her own. A member
    // who later got a DUPR account still passes: the name matches her
    // member row, whatever DUPR ID she types. This is the enforcement:
    // the join page checks the same thing up front, but only this check
    // closes the back door. Admin add-to-roster is untouched — Alan is
    // the gatekeeper there.
    const { rows: memberRows } = await pool.query(
      'SELECT id, person_id FROM members WHERE lower(name) = lower($1) LIMIT 1',
      [name]
    );
    if (!memberRows.length) {
      throw err(403, 'You need to be an MPA member first — join MPA, then sign up for the league.');
    }

    const existing = await pool.query(
      `SELECT id FROM registrations
        WHERE league_id = $1 AND lower(name) = lower($2)
          AND status IN ('pending','confirmed')`,
      [league.id, name]
    );
    if (existing.rows.length) throw err(409, 'That name already has a pending sign-up for this league.');

    const person = await pool.query('SELECT id FROM people WHERE lower(name) = lower($1)', [name]);
    // Roster check: a player already on the roster cannot sign up again.
    // This is the hole the pending/confirmed guard missed — once Alan
    // adds a row it leaves 'pending'/'confirmed', so a second sign-up
    // sailed through and made a duplicate row (Ryley McCoy, Lisa
    // Demott). Checked against the live roster (player_leagues), not
    // an old 'added' registration row, so if Alan ever removes a
    // player from the roster they can sign up again.
    if (person.rows[0]) {
      const rostered = await pool.query(
        'SELECT 1 FROM player_leagues WHERE league_id = $1 AND person_id = $2',
        [league.id, person.rows[0].id]
      );
      if (rostered.rows.length) throw err(409, "You're already in this league.");
      // A phone type picked on the join form is recorded on the person
      // row (only when given — "Not sure" leaves whatever is there).
      if (phoneType) {
        await pool.query(
          'UPDATE people SET phone_type = $2, updated_at = now() WHERE id = $1',
          [person.rows[0].id, phoneType]
        );
      }
    }

    // Full check after the roster guard (see above), so a rostered
    // player still gets the already-in message.
    await assertRegistrationNotFull(pool, league);
    const { rows } = await pool.query(
      `INSERT INTO registrations (person_id, name, league_id, dupr_id, dupr_rating,
                                  membership_type, email, phone, self_rated)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
      [person.rows[0] ? person.rows[0].id : null, name, league.id, selfRated ? null : duprId, rating, membershipType, email, phone, selfRated]
    );
    res.status(201).json({ registration: rows[0] });
  }, req, res)
);

// ---------------------------------------------------------------- people (public, device identity)

// Public name search across roster people (find-your-league / identify
// yourself). Returns public fields only — no email/phone exist on people.
router.get('/people/search', (req, res) =>
  handle(async () => {
    const q = cleanStr(req.query.q, 100);
    if (!q) return res.json({ people: [] });
    const { rows } = await pool.query(
      `SELECT DISTINCT p.id, p.name, p.dupr_id, p.dupr_rating, p.dupr_profile_url
         FROM people p
        WHERE lower(p.name) LIKE '%' || lower($1) || '%'
        ORDER BY p.name ASC LIMIT 20`,
      [q]
    );
    res.json({ people: rows });
  }, req, res)
);

// Leagues a person is on the roster of — drives the "Your league" landing
// page and league visibility scoping.
router.get('/people/:id/leagues', (req, res) =>
  handle(async () => {
    const personId = asInt(req.params.id);
    if (!personId) throw err(400, 'personId is required.');
    const { rows: person } = await pool.query('SELECT id, name FROM people WHERE id = $1', [personId]);
    if (!person.length) return res.status(404).json({ error: 'Person not found.' });
    const leagues = await leaguesOfPerson(pool, personId);
    // Also surface leagues they have a live (pending/confirmed) registration for.
    const { rows: regs } = await pool.query(
      `SELECT r.league_id, l.name, r.status
         FROM registrations r JOIN leagues l ON l.id = r.league_id
        WHERE r.person_id = $1 AND r.status IN ('pending','confirmed') AND l.deleted_at IS NULL`,
      [personId]
    );
    res.json({ person: person[0], leagues, registrations: regs });
  }, req, res)
);

// My Dashboard: per league, the player's standings row + every game they
// played (partner, opponents, score, result).
router.get('/people/:id/dashboard', (req, res) =>
  handle(async () => {
    const personId = asInt(req.params.id);
    if (!personId) throw err(400, 'personId is required.');
    const { rows: person } = await pool.query('SELECT id, name FROM people WHERE id = $1', [personId]);
    if (!person.length) return res.status(404).json({ error: 'Person not found.' });
    const leagues = await leaguesOfPerson(pool, personId);
    const { rows: peopleRows } = await pool.query('SELECT id, name FROM people');
    const names = new Map(peopleRows.map((p) => [p.id, p.name]));

    const out = [];
    for (const league of leagues) {
      const data = await loadStandingsData(pool, league.id);
      const row = data.rows.find((r) => r.person_id === personId) || null;
      const games = [];
      for (const s of data.included) {
        for (const m of s.matches) {
          if (m.kind !== 'match' || m.score1 == null || m.score2 == null) continue;
          const onT1 = m.team1_p1 === personId || m.team1_p2 === personId;
          const onT2 = m.team2_p1 === personId || m.team2_p2 === personId;
          if (!onT1 && !onT2) continue;
          const mine = onT1 ? m.score1 : m.score2;
          const theirs = onT1 ? m.score2 : m.score1;
          const partnerId = onT1
            ? (m.team1_p1 === personId ? m.team1_p2 : m.team1_p1)
            : (m.team2_p1 === personId ? m.team2_p2 : m.team2_p1);
          const opponents = onT1 ? [m.team2_p1, m.team2_p2] : [m.team1_p1, m.team1_p2];
          games.push({
            sessionId: s.id,
            sessionNumber: s.session_number,
            date: s.date,
            court: m.court,
            round: m.round,
            partner: partnerId ? names.get(partnerId) || '—' : null,
            opponents: opponents.map((o) => names.get(o) || '—'),
            score1: m.score1,
            score2: m.score2,
            myScore: mine,
            theirScore: theirs,
            result: mine > theirs ? 'W' : 'L',
            target: m.target_score,
          });
        }
      }
      games.sort((a, b) => (a.date < b.date ? -1 : 1) || a.sessionNumber - b.sessionNumber || a.round - b.round);
      out.push({
        league,
        standings: row ? {
          rank: row.rank, epDiff: row.epDiff, penalty: row.penalty, score: row.score,
          earned: row.earned, against: row.against, possible: row.possible,
          wins: row.wins, losses: row.losses, played: row.played, missed: row.missed,
          previous: row.previous, maxMvmt: row.maxMvmt,
        } : null,
        games,
      });
    }
    res.json({ person: person[0], leagues: out });
  }, req, res)
);

// My Profile: merged member record + person DUPR. Name is NOT editable.
router.get('/people/:id/profile', (req, res) =>
  handle(async () => {
    const personId = asInt(req.params.id);
    if (!personId) throw err(400, 'personId is required.');
    const { rows: person } = await pool.query('SELECT * FROM people WHERE id = $1', [personId]);
    if (!person.length) return res.status(404).json({ error: 'Person not found.' });
    const { rows: member } = await pool.query('SELECT * FROM members WHERE person_id = $1', [personId]);
    const m = member[0] || null;
    const p = person[0];
    res.json({
      person: {
        id: p.id, name: p.name, dupr_id: p.dupr_id,
        dupr_rating: p.dupr_rating == null ? null : Number(p.dupr_rating),
        dupr_profile_url: p.dupr_profile_url, photo_url: p.photo_url,
        resides: p.resides, age: p.age, country: p.country,
        phone_type: p.phone_type || null,
      },
      member: m ? {
        id: m.id, email: m.email, phone: m.phone, dupr_id: m.dupr_id,
        dupr_rating: m.dupr_rating == null ? null : Number(m.dupr_rating),
        self_rated: Boolean(m.self_rated),
        dupr_profile_url: m.dupr_profile_url, photo_url: m.photo_url,
        resides: m.resides, age: m.age, country: m.country, joined_at: m.joined_at,
        nickname: m.nickname, gender: m.gender, height: m.height, handed: m.handed,
        singles_rating: m.singles_rating == null ? null : Number(m.singles_rating),
        skinny_rating: m.skinny_rating == null ? null : Number(m.skinny_rating),
      } : null,
      leagues: await leaguesOfPerson(pool, personId),
    });
  }, req, res)
);

// Which required profile fields this member is missing, as plain
// labels only (never values) — for the front-page red flag. Only the
// viewer's own list is ever returned; email/phone values stay
// Admin-only, and the list names no other member.
router.get('/people/:id/missing', (req, res) =>
  handle(async () => {
    const personId = asInt(req.params.id);
    if (!personId) throw err(400, 'personId is required.');
    const { rows: person } = await pool.query('SELECT * FROM people WHERE id = $1', [personId]);
    if (!person.length) return res.status(404).json({ error: 'Person not found.' });
    const { rows: member } = await pool.query('SELECT * FROM members WHERE person_id = $1', [personId]);
    res.json({ personId, missing: missingProfileFields(person[0], member[0] || null) });
  }, req, res)
);

// Update my own member record. The name is never editable (it keys rosters
// and registrations). A roster player without a member record gets one
// created on save.
router.patch('/people/:id/profile', (req, res) =>
  handle(async () => {
    const personId = asInt(req.params.id);
    if (!personId) throw err(400, 'personId is required.');
    const { rows: person } = await pool.query('SELECT * FROM people WHERE id = $1', [personId]);
    if (!person.length) return res.status(404).json({ error: 'Person not found.' });
    const p = person[0];
    // Full member row: for the rating-history check after the save, and
    // for the effective values below (a save only sends the fields the
    // form shows; anything it leaves out keeps the stored value).
    const { rows: memberRows } = await pool.query('SELECT * FROM members WHERE person_id = $1', [personId]);
    const oldM = memberRows[0] || null;
    const email = cleanStr(req.body.email);
    const phone = cleanStr(req.body.phone);
    const phoneType = cleanPhoneType(req.body.phoneType);
    // Key present means the picker was on the form: set it (null clears
    // a stale value back to unknown). Key absent means an old client
    // that never sent it — leave whatever is there alone.
    const hasPhoneType = Object.prototype.hasOwnProperty.call(req.body, 'phoneType');
    const duprId = cleanDuprId(req.body.duprId);
    const duprRating = cleanRating(req.body.duprRating);
    // Self-rate path (Alan, 2026-12-08): the profile page has the same
    // DUPR / self-rate switch as the Admin Edit form, so a member
    // without a DUPR account can fix a missing rating from their own
    // profile instead of needing a DUPR ID.
    const selfRating = cleanRating(req.body.selfRating);
    const effSelfRated = req.body.selfRated === true ? true
      : req.body.selfRated === false ? false
      : (oldM ? Boolean(oldM.self_rated) : false);
    const duprProfileUrl = cleanStr(req.body.duprProfileUrl, 500);
    const photoUrl = cleanStr(req.body.photoUrl, 500);
    const resides = cleanStr(req.body.resides);
    const age = req.body.age === '' || req.body.age == null ? null : asInt(req.body.age);
    const country = cleanStr(req.body.country);
    const nickname = cleanStr(req.body.nickname, 100);
    const gender = cleanStr(req.body.gender, 20);
    const height = cleanStr(req.body.height, 20);
    const handed = cleanStr(req.body.handed, 20);
    const singlesRating = cleanRating(req.body.singlesRating);
    const skinnyRating = cleanRating(req.body.skinnyRating);
    // Effective record after this save — body values where given, stored
    // values where the form left a field out — then the same required
    // fields as sign-up: a save that still leaves one missing is
    // rejected with a named error, so the red flag cannot be dismissed
    // by saving around it. The name is never editable here, so the
    // first/last name come from the stored name; a genuinely single-word
    // member (Jezer) is not forced to invent a last name.
    const nameParts = String(p.name || '').trim().split(' ');
    const effEmail = email != null ? email : (oldM ? oldM.email : null);
    const effPhone = phone != null ? phone : (oldM ? oldM.phone : null);
    const effPhoneType = hasPhoneType ? phoneType : p.phone_type;
    const effDuprId = effSelfRated ? null
      : (duprId != null ? duprId : ((oldM && oldM.dupr_id) || p.dupr_id));
    const effRating = effSelfRated
      ? (selfRating != null ? selfRating : (oldM && oldM.self_rated ? Number(oldM.dupr_rating) : null))
      : (duprRating != null ? duprRating
        : (oldM && oldM.dupr_rating != null ? Number(oldM.dupr_rating)
          : (p.dupr_rating != null ? Number(p.dupr_rating) : null)));
    assertMemberRequired({
      firstName: nameParts[0] || '',
      lastName: nameParts.slice(1).join(' '),
      email: effEmail,
      phone: effPhone,
      phoneType: effPhoneType,
      duprId: effDuprId,
      duprRating: effRating,
      selfRated: effSelfRated,
      selfRating: effSelfRated ? effRating : null,
      rating: effRating,
    }, { phoneType: effPhoneType }, { requireLastName: false });
    const idErr = duprIdError(duprId, false);
    if (idErr) throw err(400, idErr);
    const ptErr = phoneTypeError(req.body.phoneType);
    if (ptErr) throw err(400, ptErr);
    if (email && !email.includes('@')) throw err(400, 'That email does not look valid.');
    if (duprProfileUrl && !/^https:\/\//i.test(duprProfileUrl)) {
      throw err(400, 'The DUPR profile link must start with https://');
    }

    // Effective DUPR values are written back directly: where the body
    // left a field out they fall back to the stored value, so the write
    // is a no-op — except on a switch to self-rated, which clears the
    // DUPR ID (a self-rated member stores no DUPR ID, as on sign-up).
    await pool.query(
      `UPDATE people SET dupr_id = $2, dupr_rating = $3,
         dupr_profile_url = COALESCE($4, dupr_profile_url), photo_url = COALESCE($5, photo_url),
         resides = COALESCE($6, resides), age = COALESCE($7, age), country = COALESCE($8, country),
         phone_type = CASE WHEN $9 THEN $10 ELSE phone_type END,
         updated_at = now() WHERE id = $1`,
      [personId, effDuprId, effRating, duprProfileUrl, photoUrl, resides, age, country, hasPhoneType, phoneType]
    );
    if (memberRows.length) {
      await pool.query(
        `UPDATE members SET email = COALESCE($2, email), phone = COALESCE($3, phone),
           dupr_id = $4, dupr_rating = $5,
           dupr_profile_url = COALESCE($6, dupr_profile_url), photo_url = COALESCE($7, photo_url),
           resides = COALESCE($8, resides), age = COALESCE($9, age), country = COALESCE($10, country),
           nickname = COALESCE($11, nickname), gender = COALESCE($12, gender),
           height = COALESCE($13, height), handed = COALESCE($14, handed),
           singles_rating = COALESCE($15, singles_rating), skinny_rating = COALESCE($16, skinny_rating),
           self_rated = $17
         WHERE person_id = $1`,
        [personId, email, phone, effDuprId, effRating, duprProfileUrl, photoUrl, resides, age, country,
         nickname, gender, height, handed, singlesRating, skinnyRating, effSelfRated]
      );
    } else {
      // No member record yet: the save creates one from the effective
      // values (the required check above already ran, so the record is
      // complete).
      await pool.query(
        `INSERT INTO members (person_id, name, email, phone, dupr_id, dupr_rating,
                              dupr_profile_url, photo_url, resides, age, country,
                              nickname, gender, height, handed, singles_rating, skinny_rating, self_rated)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)`,
        [personId, p.name, effEmail, effPhone,
         effDuprId, effRating,
         duprProfileUrl || p.dupr_profile_url, photoUrl || p.photo_url,
         resides || p.resides, age != null ? age : p.age, country || p.country,
         nickname, gender, height, handed, singlesRating, skinnyRating,
         effSelfRated]
      );
    }
    // Rating history: record what actually moved (effective new value vs
    // old). A roster player with no member record yet gets a baseline
    // instead, so their timeline has a starting point.
    const effDupr = effRating;
    const effSingles = singlesRating != null ? singlesRating : (oldM ? oldM.singles_rating : null);
    const effSkinny = skinnyRating != null ? skinnyRating : (oldM ? oldM.skinny_rating : null);
    if (oldM) {
      await recordRatingChange(pool, personId, 'doubles', oldM.dupr_rating, effDupr, 'member');
      await recordRatingChange(pool, personId, 'singles', oldM.singles_rating, effSingles, 'member');
      await recordRatingChange(pool, personId, 'skinny', oldM.skinny_rating, effSkinny, 'member');
    } else {
      await seedRatingBaseline(pool, personId, { dupr: effDupr, singles: effSingles, skinny: effSkinny });
    }
    res.json({ ok: true });
  }, req, res)
);

// ---------------------------------------------------------------- admin: members

// Admin member directory — the ONLY place email/phone are returned.
router.get('/admin/members', auth.requireAdmin, (req, res) =>
  handle(async () => {
    const { rows } = await pool.query(
      `SELECT m.*, p.updated_at, p.phone_type AS phone_type,
         (SELECT COUNT(*)::int FROM member_rating_history h
           WHERE h.person_id = m.person_id AND h.changed_by <> 'system') AS rating_changes,
         EXISTS (SELECT 1 FROM admin_passcodes ap WHERE ap.person_id = m.person_id) AS has_admin_passcode,
         EXISTS (SELECT 1 FROM ambassador_passcodes bp WHERE bp.person_id = m.person_id) AS has_ambassador_passcode,
         COALESCE((SELECT json_agg(l.name)
          FROM player_leagues pl JOIN leagues l ON l.id = pl.league_id
         WHERE pl.person_id = m.person_id AND l.deleted_at IS NULL), '[]'::json) AS leagues
         FROM members m LEFT JOIN people p ON p.id = m.person_id ORDER BY m.name ASC`
    );
    res.json({ members: rows });
  }, req, res)
);

// Admin: add a member by hand — the walk-in path. Same record as
// Become a Member (same duplicate-name guard, DUPR checks, rating
// baseline), but the admin fills it in for the person instead of the
// person signing themself up. Email and phone are optional here: a
// walk-in at the YMCA may only give a name and a rating. The member
// then works exactly like any other: their Edit form (including the
// Add-to-league override) works as normal.
router.post('/admin/members', auth.requireAdmin, (req, res) =>
  handle(async () => {
    const f = parseMemberFields(req.body);
    assertMemberRequired(f, req.body);
    if (f.duprProfileUrl && !/^https:\/\//i.test(f.duprProfileUrl)) {
      throw err(400, 'The DUPR profile link must start with https://');
    }
    const m = await createMember(pool, f);
    res.status(201).json({ member: publicMember(m) });
  }, req, res)
);

// Admin: rating history for one member, newest first. The edit form shows
// it as a timeline; the baseline ('system') is the go-live starting point.
router.get('/admin/members/:id/rating-history', auth.requireAdmin, (req, res) =>
  handle(async () => {
    const id = asInt(req.params.id);
    const { rows: member } = await pool.query('SELECT person_id FROM members WHERE id = $1', [id]);
    if (!member.length) throw err(404, 'Member not found.');
    const { rows } = await pool.query(
      `SELECT rating_type, old_rating, new_rating, changed_by, created_at
         FROM member_rating_history WHERE person_id = $1 ORDER BY created_at DESC, id DESC`,
      [member[0].person_id]
    );
    res.json({ history: rows });
  }, req, res)
);

router.patch('/admin/members/:id', auth.requireAdmin, (req, res) =>
  handle(async () => {
    const id = asInt(req.params.id);
    const { rows: member } = await pool.query('SELECT * FROM members WHERE id = $1', [id]);
    if (!member.length) throw err(404, 'Member not found.');
    const m = member[0];
    // A full Edit-form save carries firstName/lastName (Admin → Members
    // → Edit, same required fields as sign-up). A partial update — the
    // phone-type quick tag sends only { phoneType }, the name-edit path
    // sends only { name } — keeps the old behaviour: only the fields
    // present are touched and nothing is required.
    const isFullEdit = Object.prototype.hasOwnProperty.call(req.body, 'firstName')
      || Object.prototype.hasOwnProperty.call(req.body, 'lastName');
    const f = parseMemberFields(req.body);
    if (isFullEdit) assertMemberRequired(f, req.body, { requireLastName: false });
    const name = f.name;
    const email = f.email;
    const phone = f.phone;
    const phoneType = f.phoneType;
    // Key present means the picker was on the form: set it (null clears
    // a stale value back to unknown). Key absent means an old client
    // that never sent it — leave whatever is there alone.
    const hasPhoneType = Object.prototype.hasOwnProperty.call(req.body, 'phoneType');
    const duprId = f.duprId;
    // Effective doubles rating: the self-rating on the self path, the
    // DUPR rating on the DUPR path (null when a partial update does
    // not send one, so the old value is kept).
    const duprRating = f.rating;
    // On a full edit that switches to self-rated, the DUPR ID is
    // cleared (a self-rated member stores no DUPR ID, as on sign-up)
    // and self_rated is set explicitly; a DUPR edit sets both the ID
    // and self_rated FALSE. Partial updates leave both alone.
    const clearDupr = isFullEdit && f.selfRated;
    const selfRated = isFullEdit ? f.selfRated : null;
    const duprProfileUrl = f.duprProfileUrl;
    const photoUrl = f.photoUrl;
    const resides = f.resides;
    const age = req.body.age === '' || req.body.age == null ? null : asInt(req.body.age);
    const country = f.country;
    const nickname = f.nickname;
    const gender = f.gender;
    const height = f.height;
    const handed = f.handed;
    const singlesRating = f.singlesRating;
    const skinnyRating = f.skinnyRating;
    const isAdmin = req.body.isAdmin === true ? true : req.body.isAdmin === false ? false : null;
    // Same shape as isAdmin, but with NO last-ambassador guard: with no
    // ambassador flagged, the Ambassadors tab just shows "no ambassadors
    // flagged yet" — nothing breaks.
    const isAmbassador = req.body.isAmbassador === true ? true : req.body.isAmbassador === false ? false : null;
    const idErr = duprIdError(duprId, false);
    if (idErr) throw err(400, idErr);
    const ptErr = phoneTypeError(req.body.phoneType);
    if (ptErr) throw err(400, ptErr);
    if (duprProfileUrl && !/^https:\/\//i.test(duprProfileUrl)) {
      throw err(400, 'The DUPR profile link must start with https://');
    }
    // Same duplicate-name guard as POST /members (case-insensitive),
    // excluding this member so saving their own current name is fine.
    if (name) {
      const dup = await pool.query(
        'SELECT id FROM members WHERE lower(name) = lower($1) AND id <> $2',
        [name, id]
      );
      if (dup.rows.length) throw err(409, 'That name is already a member.');
    }
    // Safety: the last flagged admin cannot be unflagged — with no admin
    // flagged, nobody could sign in at all, not even with the master
    // passcode (the sign-in picker lists flagged admins only).
    if (isAdmin === false && m.is_admin) {
      const { rows: adminCount } = await pool.query(
        'SELECT COUNT(*)::int AS n FROM members WHERE is_admin = TRUE'
      );
      if (adminCount[0].n <= 1) {
        throw err(400, 'You can’t remove the last admin — flag someone else as an admin first.');
      }
    }
    await pool.query(
      `UPDATE members SET email = COALESCE($2, email), phone = COALESCE($3, phone),
         dupr_id = CASE WHEN $20 THEN NULL ELSE COALESCE($4, dupr_id) END, dupr_rating = COALESCE($5, dupr_rating),
         dupr_profile_url = COALESCE($6, dupr_profile_url), photo_url = COALESCE($7, photo_url),
         resides = COALESCE($8, resides), age = COALESCE($9, age), country = COALESCE($10, country),
         nickname = COALESCE($11, nickname), gender = COALESCE($12, gender),
         height = COALESCE($13, height), handed = COALESCE($14, handed),
         singles_rating = COALESCE($15, singles_rating), skinny_rating = COALESCE($16, skinny_rating),
         self_rated = COALESCE($21, CASE WHEN $4 IS NOT NULL THEN FALSE ELSE self_rated END),
         is_admin = COALESCE($17, is_admin),
         is_ambassador = COALESCE($18, is_ambassador),
         name = COALESCE($19, name)
       WHERE id = $1`,
      [id, email, phone, duprId, duprRating, duprProfileUrl, photoUrl, resides, age, country,
       nickname, gender, height, handed, singlesRating, skinnyRating, isAdmin, isAmbassador, name,
       clearDupr, selfRated]
    );
    if (m.person_id) {
      await pool.query(
        `UPDATE people SET dupr_id = CASE WHEN $12 THEN NULL ELSE COALESCE($2, dupr_id) END, dupr_rating = COALESCE($3, dupr_rating),
           dupr_profile_url = COALESCE($4, dupr_profile_url), photo_url = COALESCE($5, photo_url),
           resides = COALESCE($6, resides), age = COALESCE($7, age), country = COALESCE($8, country),
           phone_type = CASE WHEN $9 THEN $10 ELSE phone_type END,
           name = COALESCE($11, name),
           updated_at = now() WHERE id = $1`,
        [m.person_id, duprId, duprRating, duprProfileUrl, photoUrl, resides, age, country, hasPhoneType, phoneType, name, clearDupr]
      );
    }
    // Rating history: record what actually moved (effective new value vs
    // the row fetched at the start of this save).
    if (m.person_id) {
      await recordRatingChange(pool, m.person_id, 'doubles', m.dupr_rating, duprRating != null ? duprRating : m.dupr_rating, 'admin');
      await recordRatingChange(pool, m.person_id, 'singles', m.singles_rating, singlesRating != null ? singlesRating : m.singles_rating, 'admin');
      await recordRatingChange(pool, m.person_id, 'skinny', m.skinny_rating, skinnyRating != null ? skinnyRating : m.skinny_rating, 'admin');
    }
    res.json({ ok: true });
  }, req, res)
);

router.delete('/admin/members/:id', auth.requireAdmin, (req, res) =>
  handle(async () => {
    await pool.query('DELETE FROM members WHERE id = $1', [req.params.id]);
    res.json({ ok: true });
  }, req, res)
);

// Add a member to a league by hand, from the Members page (Admin-only).
// Roster locked after close (Alan, 2026-12-12): this used to be the
// override that could exceed the cap — that is how the test roster
// reached 64 — and it is gone. Switch closed, roster at max, or
// close date passed all refuse here exactly like every other add
// path. Alan's deliberate way back in is reopening the league
// (extend/clear the close date, flip the switch, raise Max players
// if full). No registration row is made, fee is not waived.
router.post('/admin/members/:memberId/leagues', auth.requireAdmin, (req, res) =>
  handle(async () => {
    const memberId = asInt(req.params.memberId);
    const leagueId = asInt(req.body.leagueId);
    if (!leagueId) throw err(400, 'leagueId is required.');
    const { rows: mrows } = await pool.query('SELECT * FROM members WHERE id = $1', [memberId]);
    if (!mrows.length) throw err(404, 'Member not found.');
    const member = mrows[0];
    const league = await getLeague(pool, leagueId);
    if (!league) throw err(404, 'League not found.');
    const client = await pool.connect();
    let closed = false;
    try {
      await client.query('BEGIN');
      const onRoster = await client.query(
        'SELECT 1 FROM player_leagues WHERE league_id = $1 AND person_id = $2',
        [league.id, member.person_id]
      );
      if (onRoster.rows.length) throw err(409, "That person is already on this league's roster.");
      const regState = await loadRegistrationState(client, league);
      assertRegistrationOpen(regState, { admin: true });
      // A starting rank places a newcomer instead of the bottom: the
      // rank must fit the table once they are on it (count + 1).
      const count = regState.rosterCount;
      const startRank = parseStartRank(req.body.startRank, count + 1);
      await client.query(
        `INSERT INTO player_leagues (person_id, league_id, fee_waived, start_rank)
         VALUES ($1,$2,FALSE,$3) ON CONFLICT (person_id, league_id) DO NOTHING`,
        [member.person_id, league.id, startRank.value]
      );
      closed = await maybeCloseRegistration(client, league.id, league.max_players);
      await client.query('COMMIT');
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally {
      client.release();
    }
    res.status(201).json({
      ok: true, person_id: member.person_id, league_id: league.id, registrationClosed: closed,
    });
  }, req, res)
);

// ---------------------------------------------------------------- admin: registrations

router.get('/admin/leagues/:id/registrations', auth.requireAdmin, (req, res) =>
  handle(async () => {
    const league = await getLeague(pool, req.params.id);
    if (!league) throw err(404, 'League not found.');
    const { rows } = await pool.query(
      `SELECT r.*, l.name AS league_name FROM registrations r
         JOIN leagues l ON l.id = r.league_id
        WHERE r.league_id = $1 ORDER BY r.created_at ASC`,
      [league.id]
    );
    res.json({ registrations: rows });
  }, req, res)
);

// Admin: sign-ups waiting anywhere — pending/confirmed registrations
// with the league's full state attached (roster count vs max_players).
// The Members section uses it to surface over-cap waiters (full league)
// with a "Waiting for {league}" tag; a waiter already on that league's
// roster is not waiting — their sign-up was answered by an Admin add,
// which does not flip the registration status. Rows are never deleted
// here: the move to Members is a display filter, recomputed live, so a
// waiter moves back to Registrations the moment a spot opens.
router.get('/admin/registrations/waiting', auth.requireAdmin, (req, res) =>
  handle(async () => {
    // The waiting query lives in server/lib/alerts.js — one source of
    // truth shared with the alerts endpoint, so the two can never
    // disagree about who is waiting. Response shape unchanged.
    res.json({ waiting: await getWaitingRows(pool) });
  }, req, res)
);

// Confirm / add a registration. "added" also puts the person on the roster,
// carrying the fee waiver with them. The roster insert runs in one
// transaction with the status update. Roster locked after close
// (Alan, 2026-12-12): a pending sign-up from before the close cannot
// be added after it — full, date-passed, and switch-closed all
// refuse, exactly like every other add path.
router.post('/admin/registrations/:id/status', auth.requireAdmin, (req, res) =>
  handle(async () => {
    const id = asInt(req.params.id);
    const status = req.body.status;
    if (!['pending', 'confirmed', 'added'].includes(status)) {
      throw err(400, 'Status must be pending, confirmed, or added.');
    }
    const { rows } = await pool.query('SELECT * FROM registrations WHERE id = $1', [id]);
    if (!rows.length) throw err(404, 'Registration not found.');
    const reg = rows[0];
    if (status === 'added') {
      const league = await getLeague(pool, reg.league_id);
      if (!league) throw err(404, 'League not found.');
      const client = await pool.connect();
      let closed = false;
      try {
        await client.query('BEGIN');
        const person = await findOrCreatePerson(client, {
          name: reg.name,
          duprId: reg.dupr_id,
          duprRating: reg.dupr_rating,
        });
        const onRoster = await client.query(
          'SELECT 1 FROM player_leagues WHERE league_id = $1 AND person_id = $2',
          [reg.league_id, person.id]
        );
        if (!onRoster.rows.length) {
          // Already-rostered players skip the check (re-adding them
          // changes nothing, it only carries the fee waiver).
          const regState = await loadRegistrationState(client, league);
          assertRegistrationOpen(regState, { admin: true });
          await client.query(
            `INSERT INTO player_leagues (person_id, league_id, fee_waived)
             VALUES ($1,$2,$3) ON CONFLICT (person_id, league_id)
             DO UPDATE SET fee_waived = EXCLUDED.fee_waived`,
            [person.id, reg.league_id, reg.fee_waived]
          );
          closed = await maybeCloseRegistration(client, reg.league_id, league.max_players);
        }
        await client.query('UPDATE registrations SET person_id = $1 WHERE id = $2', [person.id, id]);
        await client.query('UPDATE registrations SET status = $1 WHERE id = $2', [status, id]);
        await client.query('COMMIT');
      } catch (e) {
        await client.query('ROLLBACK');
        throw e;
      } finally {
        client.release();
      }
      res.json({ ok: true, registrationClosed: closed });
      return;
    }
    await pool.query('UPDATE registrations SET status = $1 WHERE id = $2', [status, id]);
    res.json({ ok: true, registrationClosed: false });
  }, req, res)
);

// Waive (or un-waive) a registration fee, per person per league. If the
// person is already on the roster, the waiver follows them there.
router.post('/admin/registrations/:id/waive', auth.requireAdmin, (req, res) =>
  handle(async () => {
    const id = asInt(req.params.id);
    const feeWaived = Boolean(req.body.feeWaived);
    const { rows } = await pool.query('SELECT * FROM registrations WHERE id = $1', [id]);
    if (!rows.length) throw err(404, 'Registration not found.');
    const reg = rows[0];
    await pool.query('UPDATE registrations SET fee_waived = $1 WHERE id = $2', [feeWaived, id]);
    if (reg.person_id) {
      await pool.query(
        'UPDATE player_leagues SET fee_waived = $1 WHERE league_id = $2 AND person_id = $3',
        [feeWaived, reg.league_id, reg.person_id]
      );
    }
    res.json({ ok: true });
  }, req, res)
);

router.delete('/admin/registrations/:id', auth.requireAdmin, (req, res) =>
  handle(async () => {
    await pool.query('DELETE FROM registrations WHERE id = $1', [req.params.id]);
    res.json({ ok: true });
  }, req, res)
);

// ---------------------------------------------------------------- admin: add-player autocomplete

// Name autocomplete for the Admin Add-a-player form: matching free members
// and not-yet-added registrations. People already on the given league show
// "Already in the league" and cannot be picked.
router.get('/admin/people/search', auth.requireAdmin, (req, res) =>
  handle(async () => {
    const q = cleanStr(req.query.q, 100);
    const leagueId = asInt(req.query.leagueId);
    if (!q) return res.json({ results: [] });
    const like = `%${q.toLowerCase()}%`;
    const byName = new Map();
    const { rows: people } = await pool.query(
      `SELECT p.id AS person_id, p.name, p.dupr_id, p.dupr_rating, p.dupr_profile_url,
              COALESCE((SELECT json_agg(l.name)
                          FROM player_leagues pl JOIN leagues l ON l.id = pl.league_id
                         WHERE pl.person_id = p.id AND l.deleted_at IS NULL), '[]'::json) AS leagues,
              EXISTS (SELECT 1 FROM player_leagues pl WHERE pl.person_id = p.id AND pl.league_id = $2) AS in_league
         FROM people p WHERE lower(p.name) LIKE $1 ORDER BY p.name ASC LIMIT 20`,
      [like, leagueId]
    );
    for (const p of people) {
      byName.set(p.name.toLowerCase(), {
        person_id: p.person_id, name: p.name, dupr_id: p.dupr_id,
        dupr_rating: p.dupr_rating == null ? null : Number(p.dupr_rating),
        dupr_profile_url: p.dupr_profile_url, source: 'person',
        leagues: p.leagues, inLeague: p.in_league,
      });
    }
    const { rows: regs } = await pool.query(
      `SELECT r.id, r.name, r.league_id, r.dupr_id, r.dupr_rating, r.self_rated, r.status, l.name AS league_name
         FROM registrations r JOIN leagues l ON l.id = r.league_id
        WHERE lower(r.name) LIKE $1 AND r.status IN ('pending','confirmed')
        ORDER BY r.name ASC LIMIT 20`,
      [like]
    );
    for (const r of regs) {
      const key = r.name.toLowerCase();
      const existing = byName.get(key);
      if (existing) {
        existing.registrationId = r.id;
        existing.registrationLeague = r.league_name;
        continue;
      }
      byName.set(key, {
        person_id: null, name: r.name, dupr_id: r.dupr_id,
        dupr_rating: r.dupr_rating == null ? null : Number(r.dupr_rating),
        self_rated: Boolean(r.self_rated),
        dupr_profile_url: null, source: 'registration',
        leagues: [], inLeague: false,
        registrationId: r.id, registrationLeague: r.league_name,
      });
    }
    res.json({ results: [...byName.values()] });
  }, req, res)
);

// ---------------------------------------------------------------- admin: announce

// Everything the Announce tool needs: the league record, its 8 game days,
// and the member recipient list (contact details — Admin only).
// NOTHING is sent by the app; drafts are copied by the organizer.
router.get('/admin/leagues/:id/announce', auth.requireAdmin, (req, res) =>
  handle(async () => {
    const league = await getLeague(pool, req.params.id);
    if (!league) throw err(404, 'League not found.');
    const sessions = await getSessions(pool, league.id);
    const { rows: members } = await pool.query(
      'SELECT name, email, phone FROM members ORDER BY name ASC'
    );
    res.json({
      league: normalizeLeague(league),
      sessions: sessions.map((s) => ({
        session_number: s.session_number, date: s.date instanceof Date ? s.date.toISOString().slice(0, 10) : String(s.date).slice(0, 10), starts_at: s.starts_at,
        status: s.status, label: s.label, auto_filled: Boolean(s.auto_filled),
      })),
      members,
      memberCount: members.length,
      withEmail: members.filter((m) => m.email).length,
      withPhone: members.filter((m) => m.phone).length,
    });
  }, req, res)
);

// Everything the all-leagues announcement needs: every league (with its
// player count and registration state) and the member recipient list.
// The draft itself lists only leagues with registration open; nothing is
// sent by the app — drafts are copied by the organizer.
router.get('/admin/announce-all', auth.requireAdmin, (req, res) =>
  handle(async () => {
    const { rows } = await pool.query(
      `SELECT l.*, COALESCE(pc.count, 0) AS player_count, ls.registration_open
         FROM leagues l
         LEFT JOIN (SELECT league_id, COUNT(*) AS count FROM player_leagues GROUP BY league_id) pc
           ON pc.league_id = l.id
         LEFT JOIN league_settings ls ON ls.league_id = l.id
        WHERE l.deleted_at IS NULL
        ORDER BY l.start_date ASC`
    );
    const { rows: members } = await pool.query(
      'SELECT name, email, phone FROM members ORDER BY name ASC'
    );
    res.json({
      leagues: rows.map((l) => ({
        ...normalizeLeague(l),
        registration_state: registrationState({
          league: l, switchOpen: l.registration_open, roster: Number(l.player_count) || 0,
        }),
      })),
      members,
      memberCount: members.length,
      withEmail: members.filter((m) => m.email).length,
      withPhone: members.filter((m) => m.phone).length,
    });
  }, req, res)
);

// ---------------------------------------------------------------- admin: league settings

// Per-league logo color edit (Admin). The color tints the logo wherever it
// appears; Women's is pink, Advanced stays black-and-yellow.
router.patch('/admin/leagues/:id', auth.requireAdmin, (req, res) =>
  handle(async () => {
    const league = await getLeague(pool, req.params.id);
    if (!league) throw err(404, 'League not found.');
    const b = req.body || {};
    const sets = [];
    const vals = [];
    let n = 0;
    const push = (col, v) => { sets.push(`${col} = $${++n}`); vals.push(v); };
    if (b.logoColor !== undefined) {
      const logoColor = cleanStr(b.logoColor, 32);
      if (!logoColor) throw err(400, 'logoColor is required.');
      push('logo_color', logoColor);
    }
    if (b.name !== undefined) {
      const name = cleanStr(b.name, 200);
      if (!name) throw err(400, 'League name cannot be empty.');
      push('name', name);
    }
    if (b.type !== undefined) {
      const types = ['Intermediate', 'Intermediate/Advanced', 'Advanced', 'Elite', "Women's", 'Open'];
      if (!types.includes(b.type)) throw err(400, 'Unknown league type.');
      push('type', b.type);
    }
    if (b.skill !== undefined) {
      const skills = ['2.5-2.99', '3.0-3.49', '3.5-4.49', '5.0-ABOVE', '50+', 'Open'];
      if (!skills.includes(b.skill)) throw err(400, 'Unknown skill range.');
      push('skill', b.skill);
    }
    if (b.format !== undefined) {
      const formats = ['Coed Doubles', "Women's Doubles", "Men's Doubles"];
      if (!formats.includes(b.format)) throw err(400, 'Unknown format.');
      push('format', b.format);
    }
    let newTime = null;
    if (b.day !== undefined) {
      const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
      if (!days.includes(b.day)) throw err(400, 'Unknown day.');
      push('day', b.day);
    }
    if (b.time !== undefined) {
      if (!/^\d{2}:\d{2}(:\d{2})?$/.test(String(b.time))) throw err(400, 'Time must be HH:MM.');
      newTime = String(b.time).slice(0, 5);
      push('time', newTime);
    }
    if (b.season !== undefined) push('season', cleanStr(b.season, 100) || '');
    // Contact phone for the league page's Contact League row: the number
    // players will see, with Call / Text buttons. Blank clears it back to
    // NULL and the tab goes back to email only.
    if (b.contactPhone !== undefined) push('contact_phone', cleanContactPhone(b.contactPhone));
    // Registration close date: blank clears it (no date close).
    // Extending or clearing it is Alan's deliberate reopen after a
    // date close; a full roster still needs Max players raised.
    if (b.registrationCloseDate !== undefined) {
      push('registration_close_date', parseRegistrationCloseDate(b.registrationCloseDate));
    }
    if (b.maxPlayers !== undefined) {
      const maxPlayers = asInt(b.maxPlayers);
      if (!maxPlayers || maxPlayers < 4 || maxPlayers > 36) throw err(400, 'Max players must be 4–36.');
      push('max_players', maxPlayers);
    }
    // Game days from the edit form: a full 8-date season (the client pads
    // picked days, exactly like create) plus how many were actually picked.
    // Dates are only rewritten before play starts — the guard in the
    // transaction below enforces that. start/stop come from the new dates
    // (regenerateSessions sets them); plain start/stop edits are ignored
    // when dates are present so the column is never set twice.
    let newDates = null;
    let newPickedCount = 8;
    if (b.gameDates !== undefined) {
      if (!Array.isArray(b.gameDates) || b.gameDates.length !== 8 ||
          b.gameDates.some((d) => !/^\d{4}-\d{2}-\d{2}$/.test(String(d)))) {
        throw err(400, 'A season needs exactly 8 game-day dates.');
      }
      newDates = b.gameDates.map(String);
      newPickedCount = b.pickedCount != null ? Math.min(8, Math.max(0, +b.pickedCount || 0)) : 8;
    }
    if (b.startDate !== undefined && !newDates) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(b.startDate))) throw err(400, 'Season start must be a date.');
      push('start_date', b.startDate);
    }
    if (b.stopDate !== undefined && !newDates) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(b.stopDate))) throw err(400, 'Season stop must be a date.');
      push('stop_date', b.stopDate);
    }
    if (!sets.length && !newDates) throw err(400, 'Nothing to update.');
    // Changing Day/Time moves the time component of upcoming sessions'
    // starts_at (same dates, new time) so the opt-in deadline follows the
    // new time. Session DATES and labels are never rewritten here — dates
    // belong to "Move a game day". Completed sessions are never touched.
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      vals.push(league.id);
      if (sets.length) {
        await client.query(`UPDATE leagues SET ${sets.join(', ')} WHERE id = $${++n}`, vals);
      }
      if (newDates) {
        // Game days change: only before play starts (guard), and the new
        // dates replace the whole season — sessions are regenerated from
        // them, so start/stop/game_dates follow the new dates. The
        // Day/Time starts_at move below is skipped: regeneration already
        // writes starts_at with the new time.
        const check = await canChangeGameDays(client, league.id);
        if (!check.ok) {
          throw err(400, `Game days can't be changed — ${check.blockers.join('; ')}.`);
        }
        await regenerateSessions(client, league, newDates, newPickedCount, newTime || String(league.time).slice(0, 5));
      } else if (newTime !== null) {
        const time = newTime;
        // A night with a per-night start time (Alan, 2026-12-09) keeps
        // it: only nights still on the OLD league time move to the new
        // one. A session whose time-of-day differs from the old league
        // time was set per-night, so it is skipped here.
        const oldTime = String(league.time).slice(0, 5);
        const { rows: upcoming } = await client.query(
          `SELECT id, starts_at FROM sessions
            WHERE league_id = $1 AND status = 'upcoming' AND starts_at > now()
            ORDER BY starts_at ASC`,
          [league.id]
        );
        for (const s of upcoming) {
          if (timeOfDay(new Date(s.starts_at)) !== oldTime) continue;
          const d = dateOnly(s.starts_at);
          await client.query('UPDATE sessions SET starts_at = $1 WHERE id = $2', [zonedToUtc(d, time), s.id]);
        }
      }
      await client.query('COMMIT');
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally {
      client.release();
    }
    const updated = await getLeague(pool, league.id);
    res.json({ ok: true, league: normalizeLeague(updated) });
  }, req, res)
);

// Delete a league (Admin). Soft delete (migration 017): the league
// leaves the players' view but its sessions, matches, roster spots, and
// registrations stay in the database — the Admin-only Finished tab still
// holds it, where it can be restored or deleted forever. People and
// free-member records are untouched either way.
router.delete('/admin/leagues/:id', auth.requireAdmin, (req, res) =>
  handle(async () => {
    const league = await getLeague(pool, req.params.id);
    if (!league) throw err(404, 'League not found.');
    const counts = {};
    for (const [key, sql] of [
      ['players', 'SELECT COUNT(*)::int AS n FROM player_leagues WHERE league_id = $1'],
      ['sessions', 'SELECT COUNT(*)::int AS n FROM sessions WHERE league_id = $1'],
      ['registrations', 'SELECT COUNT(*)::int AS n FROM registrations WHERE league_id = $1'],
    ]) {
      const { rows } = await pool.query(sql, [league.id]);
      counts[key] = rows[0].n;
    }
    const { rows: m } = await pool.query(
      'SELECT COUNT(*)::int AS n FROM matches WHERE session_id IN (SELECT id FROM sessions WHERE league_id = $1)',
      [league.id]
    );
    counts.matches = m[0].n;
    await pool.query('UPDATE leagues SET deleted_at = now() WHERE id = $1', [league.id]);
    res.json({ ok: true, deleted: { id: league.id, name: league.name, ...counts } });
  }, req, res)
);

// Rename a person everywhere at once (Admin). Updates the person record,
// the linked member record, and every registration for that person in one
// transaction, so the roster and the member directory can never disagree.
// My Profile keeps the name non-editable — the organizer fixes names here.
router.patch('/admin/people/:id/name', auth.requireAdmin, (req, res) =>
  handle(async () => {
    const personId = asInt(req.params.id);
    if (!personId) throw err(400, 'Person id is required.');
    const name = cleanStr(req.body && req.body.name, 200);
    if (!name) throw err(400, 'Name cannot be empty.');
    const person = (await pool.query('SELECT id, name FROM people WHERE id = $1', [personId])).rows[0];
    if (!person) throw err(404, 'Person not found.');
    const clash = (await pool.query(
      'SELECT id FROM people WHERE lower(name) = lower($1) AND id <> $2',
      [name, personId]
    )).rows[0];
    if (clash) throw err(409, 'Another person already has that name.');
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('UPDATE people SET name = $1, updated_at = now() WHERE id = $2', [name, personId]);
      await client.query('UPDATE members SET name = $1 WHERE person_id = $2', [name, personId]);
      await client.query('UPDATE registrations SET name = $1 WHERE person_id = $2', [name, personId]);
      // A pending signup not yet linked to a person still carries the old
      // spelling under the same name — rename it too.
      await client.query(
        'UPDATE registrations SET name = $1 WHERE person_id IS NULL AND lower(name) = lower($2)',
        [name, person.name]
      );
      await client.query('COMMIT');
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally {
      client.release();
    }
    res.json({ ok: true, name });
  }, req, res)
);

module.exports = router;
