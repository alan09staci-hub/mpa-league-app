'use strict';
// Shared helpers for leagues / sessions / standings / schedules.
const { pool } = require('../db');
const { TZ, addHours, zonedToUtc } = require('./time');
const { generateSchedule, matchKey, validateCourtSizes } = require('./schedule');
const { computeStandings, seedOrder } = require('./standings');

function effectiveStatus(session, now = new Date()) {
  // A cancelled night (Alan, 2026-12-12) keeps its underlying status
  // for restore, but everywhere it reads as cancelled: it never
  // becomes current/next, never builds, never counts as a miss.
  if (session.cancelled_at || session.status === 'cancelled') return 'cancelled';
  if (session.status === 'completed') return 'completed';
  return now >= new Date(session.starts_at) ? 'in_progress' : 'upcoming';
}

function isCancelled(session) {
  return Boolean(session && (session.cancelled_at || session.status === 'cancelled'));
}

// Opt-in opens 1 hour after the previous session starts. For the first
// session of a league there is no previous game, so it opens when the
// league is created. Deadline is 3 hours before game time.
function optInWindow(session, prevSession, league) {
  const startsAt = new Date(session.starts_at);
  const opensAt = prevSession
    ? addHours(new Date(prevSession.starts_at), 1)
    : new Date(league.created_at);
  const deadlineAt = addHours(startsAt, -3);
  return { opensAt, deadlineAt, startsAt };
}

// The next game night a player can still opt in to: the first visible
// (not auto-filled) session that has not completed and has not started
// yet, with its opt-in window. Null when no such session exists —
// auto-filled filler weeks never count, and a night already played or
// in progress has no reminder banner. `sessions` must be in date order
// (as getSessions returns them); prev is the previous session in the
// full list, mirroring the game-day endpoint's window.
function nextOptInInfo(sessions, league, now = new Date()) {
  // Cancelled nights are skipped: the next visible night after a
  // cancelled one becomes the next game day (Alan, 2026-12-12).
  const idx = sessions.findIndex((s) => !s.auto_filled && !isCancelled(s) && effectiveStatus(s, now) === 'upcoming');
  if (idx < 0) return null;
  const session = sessions[idx];
  const prev = sessions.slice(0, idx).filter((s) => !isCancelled(s)).pop() || null;
  const win = optInWindow(session, prev, league);
  return {
    sessionId: session.id,
    sessionNumber: session.session_number,
    startsAt: session.starts_at,
    opensAt: win.opensAt,
    deadlineAt: win.deadlineAt,
  };
}

// Which night's announcement banner players see: normally the next
// opt-in night's. A cancelled night before it (or with no next night)
// keeps its banner until a day after its start time, so cancelling
// Night 5 with no Night 6 still tells players (Alan, 2026-12-12) —
// otherwise nextOptIn rolls past it and the banner would vanish.
function announcementSession(sessions, next, now = new Date()) {
  const cancelled = (sessions || []).find(
    (s) => !s.auto_filled && isCancelled(s) &&
      now.getTime() < new Date(s.starts_at).getTime() + 24 * 3600 * 1000 &&
      (!next || new Date(s.starts_at) < new Date(next.startsAt))
  );
  if (cancelled) return cancelled;
  if (!next) return null;
  return (sessions || []).find((s) => s.id === next.sessionId) || null;
}

async function getLeague(client, leagueId, includeDeleted = false) {
  const { rows } = await client.query(
    'SELECT * FROM leagues WHERE id = $1' + (includeDeleted ? '' : ' AND deleted_at IS NULL'),
    [leagueId]
  );
  return rows[0] || null;
}

async function getSessions(client, leagueId) {
  const { rows } = await client.query(
    'SELECT * FROM sessions WHERE league_id = $1 ORDER BY date ASC, session_number ASC',
    [leagueId]
  );
  return rows;
}

async function getSession(client, leagueId, sessionId) {
  const { rows } = await client.query(
    'SELECT * FROM sessions WHERE id = $1 AND league_id = $2',
    [sessionId, leagueId]
  );
  return rows[0] || null;
}

async function getAttendees(client, sessionId) {
  const { rows } = await client.query(
    `SELECT sp.person_id, sp.opted_in_at, p.name, p.dupr_id, p.dupr_rating
       FROM session_players sp JOIN people p ON p.id = sp.person_id
      WHERE sp.session_id = $1 AND sp.opted_in = TRUE
      ORDER BY p.name ASC`,
    [sessionId]
  );
  return rows;
}

async function getMatches(client, sessionId) {
  const { rows } = await client.query(
    'SELECT * FROM matches WHERE session_id = $1 ORDER BY court ASC, round ASC, id ASC',
    [sessionId]
  );
  return rows;
}

async function getRoster(client, leagueId) {
  const { rows } = await client.query(
    `SELECT pl.person_id, pl.joined_at, pl.admin_penalty, pl.fee_waived, pl.start_rank, pl.previous_rank_display,
            p.name, p.dupr_id, p.dupr_rating, p.dupr_profile_url, p.phone_type
       FROM player_leagues pl JOIN people p ON p.id = pl.person_id
      WHERE pl.league_id = $1 ORDER BY p.name ASC`,
    [leagueId]
  );
  return rows;
}

// Load everything computeStandings needs, plus the current game day.
async function loadStandingsData(client, leagueId, now = new Date(), includeDeleted = false) {
  const league = await getLeague(client, leagueId, includeDeleted);
  if (!league) return null;
  const roster = await getRoster(client, leagueId);
  const sessions = await getSessions(client, leagueId);

  const included = [];
  for (const s of sessions) {
    const eff = effectiveStatus(s, now);
    if (eff !== 'completed' && eff !== 'in_progress') continue;
    const attendees = new Set((await getAttendees(client, s.id)).map((a) => a.person_id));
    const matches = await getMatches(client, s.id);
    included.push({
      id: s.id,
      cancelled_at: s.cancelled_at || null,
      session_number: s.session_number,
      date: s.date instanceof Date ? s.date.toISOString().slice(0, 10) : String(s.date).slice(0, 10),
      status: eff,
      attendees,
      matches,
    });
  }

  // The latest week reflected in the standings, and the snapshot that
  // anchors "Previous": the last displayed table (see rebase below).
  // The basis is the latest included session that actually has results —
  // completed, or in progress with at least one scored match. An
  // in-progress night with NO scored matches (rained out, or the clock
  // passed game time but nobody played) must NOT become the basis: it
  // would shrink maxMove to 20% of that night's opt-ins and redefine
  // "played" to that night's opt-in list, while the standings still
  // describe the last night with results — and the tighter windows can
  // make the assignment infeasible (live 2026-12-09: Night 3 rained
  // out, 14 opted in, maxMove 4 -> 2, and the standings threw "No rank
  // within the 2-spot cap for JJ Collins" for everyone). A night with
  // scored matches still becomes the basis mid-play, so live standings
  // keep moving during a night as before.
  const hasScoredMatch = (s) =>
    (s.matches || []).some((m) => m.kind === 'match' && m.score1 != null && m.score2 != null);
  let basisIndex = -1;
  for (let i = included.length - 1; i >= 0; i--) {
    if (included[i].status === 'completed' || hasScoredMatch(included[i])) {
      basisIndex = i;
      break;
    }
  }
  const basisSessions = basisIndex >= 0 ? included.slice(0, basisIndex + 1) : [];
  let latestIncluded = basisIndex >= 0 ? included[basisIndex] : null;
  let prevSnapshot = new Map();
  if (latestIncluded) {
    // Previous rebase (Alan, 2026-12-12): anchors are the last table
    // players actually saw. When the basis night is completed, that
    // is the basis night's own snapshot (written at finish) — not
    // the snapshot from the night before it, which can be stale
    // after a rules or placement change between nights (Night 4's
    // table measured JJ 29 -> 16 against a pre-bottom-block Night 3
    // snapshot). While a night is in progress with scores, anchors
    // are the latest completed night before it, as before. During
    // finish itself the basis snapshot does not exist yet, so the
    // fallback (previous completed night) computes the table that
    // gets snapshotted; later loads rebase onto it. One completed
    // night keeps the seed baseline below instead.
    const completedBefore = included
      .filter((s) => s.status === 'completed' && s.id !== latestIncluded.id)
      .pop();
    const completedTotal = included.filter((s) => s.status === 'completed').length;
    const anchorSession =
      latestIncluded.status === 'completed' && completedTotal > 1
        ? latestIncluded
        : completedBefore;
    const loadSnapshot = async (session) => {
      if (!session) return new Map();
      const { rows } = await client.query(
        'SELECT person_id, rank FROM rank_snapshots WHERE session_id = $1',
        [session.id]
      );
      return new Map(rows.map((r) => [r.person_id, r.rank]));
    };
    prevSnapshot = await loadSnapshot(anchorSession);
    if (prevSnapshot.size === 0 && anchorSession && completedBefore && anchorSession.id !== completedBefore.id) {
      // Basis snapshot not written yet (mid-finish) — fall back.
      prevSnapshot = await loadSnapshot(completedBefore);
    }
  }

  // The seed baseline applies only when the snapshot is empty and exactly
  // one session has completed (the first night) — the same condition
  // computeStandings uses. When it applies, "Previous" must come from
  // the seed FROZEN at that night's finish (seed_snapshots), never from
  // a live recomputation over the current roster/ratings: a rating
  // change or a new roster player after the night would otherwise shift
  // every cap window and move a finished table. A night that finished
  // before seed snapshots existed has no stored seed and falls back to
  // the live order (its table can still drift — that is the pre-existing
  // behaviour for un-backfilled nights).
  const completedCount = included.filter((s) => s.status === 'completed').length;
  const seedBaselineApplies = prevSnapshot.size === 0 && completedCount === 1;
  let seedRank = null;
  if (seedBaselineApplies && latestIncluded) {
    const { rows: seedRows } = await client.query(
      'SELECT person_id, seed_rank FROM seed_snapshots WHERE league_id = $1 AND session_id = $2',
      [leagueId, latestIncluded.id]
    );
    const storedSeed = new Map(seedRows.map((r) => [r.person_id, r.seed_rank]));
    seedRank = storedSeed.size > 0 ? storedSeed : seedOrder(roster);
  } else {
    seedRank = seedOrder(roster);
  }

  // The "current" game day is the first real (not auto-filled) session
  // that has not completed — auto-filled weeks are never played, so they
  // must never become current.
  const currentSession =
    sessions.find((s) => !s.auto_filled && !isCancelled(s) && effectiveStatus(s, now) !== 'completed') || null;

  // "Miss Cur Game Day" is read against the latest COMPLETED game day —
  // the night the standings show — not the upcoming one. The upcoming
  // session's attendee list is mostly empty while opt-in is still open,
  // which marked nearly every roster player as missing a night that had
  // not happened yet.
  const latestCompletedSession =
    [...included].reverse().find((s) => s.status === 'completed') || null;
  const latestCompletedAttendees = latestCompletedSession
    ? latestCompletedSession.attendees
    : null;

  // maxMove: 20% of the players opted in for the latest night with
  // results (the basis above); before any night has results, 20% of
  // the league cap. Same rule computeStandings uses, so the number the
  // Standings page shows matches the cap applied.
  const maxMove = latestIncluded
    ? Math.floor(latestIncluded.attendees.size * 0.2)
    : Math.floor((league.max_players || 36) * 0.2);

  const rows = computeStandings({
    league,
    roster: roster.map((r) => ({
      person_id: r.person_id,
      name: r.name,
      dupr_id: r.dupr_id,
      dupr_rating: r.dupr_rating,
      joined_at: r.joined_at,
      admin_penalty: r.admin_penalty,
      start_rank: r.start_rank == null ? null : Number(r.start_rank),
      previous_rank_display:
        r.previous_rank_display == null ? null : Number(r.previous_rank_display),
    })),
    sessions: basisSessions,
    prevSnapshot,
    latestCompleted: latestIncluded,
    latestCompletedAttendees,
    seedSnapshot: seedRank,
  });

  return { league, roster, sessions, rows, currentSession, included, maxMove, seedRank, seedBaselineUsed: seedBaselineApplies, relaxedBy: rows.relaxedBy || 0, dropSkipped: !!rows.dropSkipped };
}

// Order players for court assignment / RSVP rank: current standings order
// (DUPR seeding when nothing is completed yet).
async function insertMatches(client, sessionId, generated) {
  for (const m of generated) {
    if (m.kind === 'bye') {
      await client.query(
        `INSERT INTO matches (session_id, court, round, kind, bye_person_id, target_score)
         VALUES ($1,$2,$3,'bye',$4,$5)`,
        [sessionId, m.court, m.round, m.bye, m.target]
      );
    } else {
      await client.query(
        `INSERT INTO matches (session_id, court, round, kind, team1_p1, team1_p2, team2_p1, team2_p2, target_score)
         VALUES ($1,$2,$3,'match',$4,$5,$6,$7,$8)`,
        [sessionId, m.court, m.round, m.team1[0], m.team1[1], m.team2[0], m.team2[1], m.target]
      );
    }
  }
}

// Generate the schedule for a session from its opted-in players.
// preserveScores: when rebuilding, carry scores over to any new match
// with the same court and same four players.
// sizes: explicit court sizes (e.g. [5,5,6,6,6]) typed by the organizer
// in Game Day Tools — the opted-in players fill the courts in standings
// order by those sizes instead of the automatic split. Validated here
// (it knows the opted-in count); a bad split is a 400, not a build.
async function generateForSession(client, session, opts = {}) {
  if (isCancelled(session)) {
    const err = new Error('This night is cancelled — restore it before building courts.');
    err.status = 409;
    throw err;
  }
  const attendees = await getAttendees(client, session.id);
  const data = await loadStandingsData(client, session.league_id);
  const order = data.rows.map((r) => r.person_id);
  // Only opted-in players, in standings order.
  const optedIn = new Set(attendees.map((a) => a.person_id));
  const playersInOrder = order.filter((id) => optedIn.has(id));
  if (opts.sizes != null) {
    const errMsg = validateCourtSizes(opts.sizes, playersInOrder.length);
    if (errMsg) {
      const err = new Error(errMsg);
      err.status = 400;
      throw err;
    }
  }
  const { matches, warnings } = generateSchedule(playersInOrder, opts.sizes || null);

  let oldByKey = new Map();
  if (opts.preserveScores) {
    const old = await getMatches(client, session.id);
    for (const m of old) {
      if (m.kind === 'match' && m.score1 != null) {
        oldByKey.set(matchKey(m), { score1: m.score1, score2: m.score2 });
      }
    }
  }
  await client.query('DELETE FROM matches WHERE session_id = $1', [session.id]);
  await insertMatches(client, session.id, matches);
  if (opts.preserveScores && oldByKey.size) {
    const fresh = await getMatches(client, session.id);
    for (const m of fresh) {
      if (m.kind !== 'match') continue;
      const prev = oldByKey.get(matchKey(m));
      if (prev) {
        await client.query(
          'UPDATE matches SET score1 = $1, score2 = $2 WHERE id = $3',
          [prev.score1, prev.score2, m.id]
        );
      }
    }
  }
  await client.query(
    'UPDATE sessions SET schedule_generated_at = now() WHERE id = $1',
    [session.id]
  );
  const persisted = await getMatches(client, session.id);
  return { matches: persisted, warnings, playerCount: playersInOrder.length };
}

// Rebuild in place after a walk-in / no-show (admin). Keeps scores where
// the same four players stay together.
async function rebuildInPlace(client, session) {
  const { rows } = await client.query(
    'SELECT schedule_generated_at FROM sessions WHERE id = $1',
    [session.id]
  );
  if (!rows[0] || !rows[0].schedule_generated_at) return null;
  return generateForSession(client, session, { preserveScores: true });
}

async function findOrCreatePerson(client, { name, duprId, duprRating, duprProfileUrl }) {
  const clean = String(name).trim();
  if (!clean) throw new Error('Name is required.');
  const existing = await client.query(
    'SELECT * FROM people WHERE lower(name) = lower($1)',
    [clean]
  );
  if (existing.rows[0]) {
    const p = existing.rows[0];
    // Fill in DUPR details if the existing record lacks them.
    await client.query(
      `UPDATE people SET dupr_id = COALESCE(dupr_id, $2), dupr_rating = COALESCE(dupr_rating, $3),
         dupr_profile_url = COALESCE(dupr_profile_url, $4), updated_at = now() WHERE id = $1`,
      [p.id, duprId || null, duprRating || null, duprProfileUrl || null]
    );
    return p;
  }
  const { rows } = await client.query(
    `INSERT INTO people (name, dupr_id, dupr_rating, dupr_profile_url)
     VALUES ($1,$2,$3,$4) RETURNING *`,
    [clean, duprId || null, duprRating || null, duprProfileUrl || null]
  );
  return rows[0];
}

// How many players are on a league's roster right now.
async function rosterCount(client, leagueId) {
  const { rows } = await client.query(
    'SELECT COUNT(*)::int AS n FROM player_leagues WHERE league_id = $1',
    [leagueId]
  );
  return rows[0] ? rows[0].n : 0;
}

// Hand-entered rank numbers share one validation shape. Valid values:
// an integer >= 1, or null to clear it. Returns { provided, value } —
// provided is false when the field was absent from the request (leave
// it alone); value is null when cleared. Anything else throws a 400
// (the route wrapper sends e.status). maxRank caps the number at the
// roster size: a rank past the end of the table is not a real rank.
function parseRankNumber(value, maxRank, label) {
  if (value === undefined) return { provided: false, value: null };
  if (value === null || value === '') return { provided: true, value: null };
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1) {
    const e = new Error(`${label} must be a whole number of 1 or more.`);
    e.status = 400;
    throw e;
  }
  if (maxRank != null && n > maxRank) {
    const e = new Error(`${label} must be between 1 and ${maxRank} for this league.`);
    e.status = 400;
    throw e;
  }
  return { provided: true, value: n };
}

// Starting rank for a manually placed newcomer (2026-12-04): Alan sets
// where a new player starts instead of the bottom. It MOVES the player
// (cap window anchors there); the rank must fit the table once they
// are on it, or they would have no rank inside their cap window.
function parseStartRank(value, maxRank) {
  return parseRankNumber(value, maxRank, 'Starting rank');
}

// Previous rank display (Alan, 2026-12-11): a number Alan types only
// to fill the Previous column for a player who has no previous rank
// yet (Jezer Reyes showed a dash). Unlike a starting rank it does NOT
// move the player — computeStandings applies it after ranks are
// assigned, only when there is no start_rank, snapshot, or seed
// previous, and measures Max Mvmt from it. Same validation shape.
function parsePreviousRankDisplay(value, maxRank) {
  return parseRankNumber(value, maxRank, 'Previous rank');
}

// Registration close (Alan, 2026-12-12, reversing the 2026-12-03
// choice-only rule for real leagues): a league closes when ANY of
// these is true — Alan flipped the Registration switch closed, the
// roster reached the league max (36), or the registration close
// date Alan set has passed (end of that day, league time). Once
// closed the roster is LOCKED: no new adds by any path — public
// join, Admin Registrations add, Admin Players add, or the
// Members-page hand-add (the old override that let the test roster
// reach 64 is gone). Pending sign-ups from before the close cannot
// be added after it. The only way back in is Alan deliberately
// reopening: extending/clearing the close date and/or flipping the
// switch open in Admin — and if the roster is at/over max he must
// also raise Max players, because reopening alone never admits
// beyond the max. State is computed live from switch + roster count
// + close date, so nothing stored can drift out of sync.

// Blank = no date close (null). Anything else must be a real
// YYYY-MM-DD calendar date.
function parseRegistrationCloseDate(value) {
  if (value == null || String(value).trim() === '') return null;
  const v = String(value).trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  const d = m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])) : null;
  if (!d || d.getUTCFullYear() !== +m[1] || d.getUTCMonth() !== +m[2] - 1 || d.getUTCDate() !== +m[3]) {
    const e = new Error('Registration closes must be a date.');
    e.status = 400;
    throw e;
  }
  return v;
}

// "Saturday, Dec 20" for a YYYY-MM-DD date — plain words for players.
function formatRegistrationCloseDate(dateStr) {
  if (!dateStr) return null;
  const d = new Date(String(dateStr).slice(0, 10) + 'T12:00:00Z');
  if (Number.isNaN(d.getTime())) return String(dateStr).slice(0, 10);
  return d.toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'long', month: 'short', day: 'numeric' });
}

// Today's calendar date in the league zone, YYYY-MM-DD. The close
// date itself is open all day; registration closes at the end of
// that day, so the date has passed only when today is after it.
function leagueToday(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(now);
  const get = (t) => parts.find((x) => x.type === t).value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

function registrationState({ league, switchOpen = true, roster = 0, now = new Date() } = {}) {
  const maxPlayers = (league && league.max_players) || 36;
  const closeDate = league && league.registration_close_date
    ? String(league.registration_close_date instanceof Date
      ? league.registration_close_date.toISOString()
      : league.registration_close_date).slice(0, 10)
    : null;
  const full = roster >= maxPlayers;
  const datePassed = Boolean(closeDate) && leagueToday(now) > closeDate;
  const reason = full ? 'full' : datePassed ? 'date' : switchOpen === false ? 'admin' : null;
  return {
    open: reason === null,
    reason,
    switchOpen: switchOpen !== false,
    closeDate,
    closeDateLabel: formatRegistrationCloseDate(closeDate),
    rosterCount: roster,
    maxPlayers,
    spotsLeft: Math.max(0, maxPlayers - roster),
  };
}

// The 409 a closed league gives. Admin wording names Alan's
// deliberate way back in; player wording stays plain.
function registrationClosedError(state, { admin = false } = {}) {
  let message;
  if (state.reason === 'full') {
    message = admin
      ? `League is full (${state.rosterCount}/${state.maxPlayers}) — registration is closed and the roster is locked. Raise Max players in Edit league if you deliberately want more spots.`
      : `This league is full (${state.rosterCount}/${state.maxPlayers}) — registration is closed, and no one can be added until the next league.`;
  } else if (state.reason === 'date') {
    message = admin
      ? `Registration closed on ${state.closeDateLabel} — the roster is locked. Extend the Registration closes date in Edit league to reopen.`
      : `Registration for this league closed on ${state.closeDateLabel} — no one can be added until the next league.`;
  } else {
    message = admin
      ? 'Registration is closed — the roster is locked. Open registration in Admin to reopen.'
      : 'Registration for this league is closed.';
  }
  const e = new Error(message);
  e.status = 409;
  return e;
}

function assertRegistrationOpen(state, opts) {
  if (!state.open) throw registrationClosedError(state, opts);
  return state;
}

// Live state for one league: switch + roster count from the DB.
async function loadRegistrationState(client, league, now = new Date()) {
  const { rows } = await client.query(
    'SELECT registration_open FROM league_settings WHERE league_id = $1',
    [league.id]
  );
  const roster = await rosterCount(client, league.id);
  return registrationState({
    league,
    switchOpen: rows[0] ? rows[0].registration_open : true,
    roster,
    now,
  });
}

// After a roster insert: is registration now closed (the add filled
// the league, or it was already date/Admin closed)? Call sites
// report this as registrationClosed. Nothing is written — the close
// is computed, and it never reopens itself.
async function maybeCloseRegistration(client, leagueId, maxPlayers) {
  const league = await getLeague(client, leagueId);
  if (!league) return false;
  const state = await loadRegistrationState(client, { ...league, max_players: maxPlayers || league.max_players });
  return !state.open;
}

// pg returns DATE columns as Date objects (midnight UTC), which JSON
// serializes as full timestamps — and those shift a day in US timezones.
// Leagues carry plain calendar dates, so normalize them to YYYY-MM-DD.
function dateOnly(v) {
  if (v == null) return v;
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return String(v).slice(0, 10);
}
function normalizeLeague(l) {
  if (!l) return l;
  return {
    ...l,
    start_date: dateOnly(l.start_date),
    stop_date: dateOnly(l.stop_date),
    registration_close_date: dateOnly(l.registration_close_date),
    game_dates: Array.isArray(l.game_dates) ? l.game_dates.map(dateOnly) : l.game_dates,
  };
}

// Contact phone for the league page's Contact League row — the number the
// organizer typed in the Admin league form, stored exactly as typed. A
// blank (or whitespace-only) value stores as NULL, which means "email
// only": the public row shows no Call / Text buttons. Capped at 32 chars;
// the dial links strip to digits at render time, so formatting in the
// stored value ("(229) 555-0100") is harmless. Kept free of DB access so
// scripts/test-league-contact-phone.js can extract and run the real code.
function cleanContactPhone(v) {
  if (v == null) return null;
  const s = String(v).trim();
  if (!s) return null;
  return s.slice(0, 32);
}
function weeklyDates(startDateStr, count = 8) {
  const out = [];
  const d = new Date(startDateStr + 'T12:00:00Z');
  for (let i = 0; i < count; i++) {
    const cur = new Date(d.getTime() + i * 7 * 24 * 3600 * 1000);
    out.push(cur.toISOString().slice(0, 10));
  }
  return out;
}

// Weekday name for a YYYY-MM-DD date, matching the move-a-game-day label
// in server/routes/api.js. Sessions are labeled by their own date's
// weekday, not the league's nominal day, so a league on mixed weekdays
// reads Thursday Night / Friday Night / Monday Night as the dates fall.
function weekdayName(dateStr) {
  return new Date(dateStr + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: TZ, weekday: 'long' });
}

async function createLeagueWithSessions(client, fields) {
  const {
    name, type, skill, format, day, time, season = '',
    startDate, stopDate, gameDates, location, maxPlayers = 36, logoColor = 'black-yellow',
    contactPhone, registrationCloseDate,
  } = fields;
  if (!name || !type || !skill || !day || !time || !startDate || !stopDate) {
    const e = new Error('League name, type, skill, day, time, start and stop dates are required.');
    e.status = 400;
    throw e;
  }
  const dates = gameDates && gameDates.length ? gameDates : weeklyDates(startDate, 8);
  if (gameDates && gameDates.length && gameDates.length !== 8) {
    const e = new Error('A season needs exactly 8 weekly game-day dates.');
    e.status = 400;
    throw e;
  }
  // How many of the 8 dates the organizer actually picked (pick-each-day
  // mode, 2–8). Sessions after that count are auto-filled weeks padded to
  // a full 8-week season — never played, hidden from player-facing lists.
  // Weekly mode (or an absent count) picks all 8, so nothing is filled.
  const pickedCount = fields.pickedCount != null
    ? Math.min(8, Math.max(0, +fields.pickedCount || 0))
    : 8;
  const { rows } = await client.query(
    `INSERT INTO leagues (name, type, skill, format, day, time, season, start_date, stop_date, game_dates, location, max_players, logo_color, contact_phone, registration_close_date)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING *`,
    [name, type, skill, format || 'Coed Doubles', day, time, season, startDate, stopDate, dates, location || 'YMCA, 601 26th Ave SE, Moultrie, GA 31768', maxPlayers, logoColor, cleanContactPhone(contactPhone), parseRegistrationCloseDate(registrationCloseDate)]
  );
  const league = rows[0];
  await client.query(
    'INSERT INTO league_settings (league_id, registration_open) VALUES ($1, TRUE)',
    [league.id]
  );
  await insertSessions(client, league.id, dates, time, pickedCount);
  return league;
}

// Insert a league's sessions from its dates. Sessions after the picked
// count are auto-filled weeks (padded to a full 8-week season); they are
// never played and player-facing lists hide them.
async function insertSessions(client, leagueId, dates, time, pickedCount = 8) {
  for (let i = 0; i < dates.length; i++) {
    const startsAt = zonedToUtc(dates[i], time);
    const label = `${weekdayName(dates[i])} Night`;
    await client.query(
      `INSERT INTO sessions (league_id, session_number, date, starts_at, label, auto_filled)
       VALUES ($1,$2,$3,$4,$5,$6)`,
      [leagueId, i + 1, dates[i], startsAt, label, i + 1 > pickedCount]
    );
  }
}

// Can a league's game days be changed? Only before play starts: no session
// completed or started, no scored matches, and nobody opted in to any
// session. Returns { ok, blockers } — blockers names what is in the way.
async function canChangeGameDays(client, leagueId) {
  const blockers = [];
  const { rows: started } = await client.query(
    `SELECT COUNT(*)::int AS n FROM sessions
      WHERE league_id = $1 AND cancelled_at IS NULL AND (status IN ('completed', 'in_progress') OR starts_at <= now())`,
    [leagueId]
  );
  if (started[0].n) blockers.push(`${started[0].n} game day(s) already played or started`);
  const { rows: scored } = await client.query(
    `SELECT COUNT(*)::int AS n FROM matches
      WHERE session_id IN (SELECT id FROM sessions WHERE league_id = $1)`,
    [leagueId]
  );
  if (scored[0].n) blockers.push(`${scored[0].n} scored match(es)`);
  const { rows: opted } = await client.query(
    `SELECT COUNT(*)::int AS n FROM session_players
      WHERE session_id IN (SELECT id FROM sessions WHERE league_id = $1) AND opted_in = TRUE`,
    [leagueId]
  );
  if (opted[0].n) blockers.push(`${opted[0].n} player(s) opted in`);
  return { ok: blockers.length === 0, blockers };
}

// Date changes from the edit form: replace a league's sessions with a new
// set of dates. Only safe before play starts — the caller must check
// canChangeGameDays first. The old sessions are all upcoming, unscored and
// un-opted-in, so deleting them loses nothing; matches and opt-ins cascade
// with them. Resets the league's game_dates / start / stop to the new dates.
async function regenerateSessions(client, league, dates, pickedCount, time) {
  await client.query('DELETE FROM sessions WHERE league_id = $1', [league.id]);
  await insertSessions(client, league.id, dates, time, pickedCount);
  await client.query(
    'UPDATE leagues SET game_dates = $1, start_date = $2, stop_date = $3 WHERE id = $4',
    [dates, dates[0], dates[dates.length - 1], league.id]
  );
}

// Skill-range gate for joining: a league's skill band is the qualifier.
// Returns an error message when the rating is outside the band, else null.
// '50+' is an age band, not a rating band, so it never gates on rating.
// 'Open' likewise never gates.
function skillRangeError(skill, rating, label = 'DUPR rating') {
  if (rating == null || Number.isNaN(Number(rating))) return null;
  const r = Number(rating);
  if (skill === '50+') return null;
  if (skill === 'Open') return null;
  if (skill === '5.0-ABOVE') {
    return r >= 5.0 ? null : `Your ${label} ${r} is below this league's skill range (5.0 and above).`;
  }
  const m = /^(\d+(?:\.\d+)?)-(\d+(?:\.\d+)?)$/.exec(String(skill || ''));
  if (!m) return null;
  const lo = Number(m[1]);
  const hi = Number(m[2]);
  if (r < lo || r > hi) return `Your ${label} ${r} is outside this league's skill range (${skill}).`;
  return null;
}

module.exports = {
  pool,
  effectiveStatus,
  isCancelled,
  optInWindow,
  nextOptInInfo,
  announcementSession,
  getLeague,
  getSessions,
  getSession,
  getAttendees,
  getMatches,
  getRoster,
  loadStandingsData,
  generateForSession,
  rebuildInPlace,
  findOrCreatePerson,
  rosterCount,
  parseStartRank,
  parsePreviousRankDisplay,
  parseRegistrationCloseDate,
  formatRegistrationCloseDate,
  leagueToday,
  registrationState,
  registrationClosedError,
  assertRegistrationOpen,
  loadRegistrationState,
  maybeCloseRegistration,
  weeklyDates,
  weekdayName,
  createLeagueWithSessions,
  insertSessions,
  canChangeGameDays,
  regenerateSessions,
  dateOnly,
  normalizeLeague,
  cleanContactPhone,
  skillRangeError,
};
