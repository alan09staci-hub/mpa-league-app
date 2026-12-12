'use strict';
// API routes. Public: leagues, standings, game days, self opt-in/out,
// score entry (own court only). Admin (passcode, server-enforced):
// create league, roster management, walk-ins, build/rebuild, finish/reopen.
const express = require('express');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { pool } = require('../db');
const auth = require('../lib/auth');
const { zonedToUtc, fmtTime, timeOfDay, TZ } = require('../lib/time');
const alerts = require('../lib/alerts');
const { missingProfileFields } = require('../lib/profile');
const {
  effectiveStatus,
  isCancelled,
  optInWindow,
  nextOptInInfo,
  announcementSession,
  weekdayName,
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
  registrationState,
  assertRegistrationOpen,
  loadRegistrationState,
  maybeCloseRegistration,
  createLeagueWithSessions,
  dateOnly,
  normalizeLeague,
} = require('../lib/league');
const {
  announcementJson,
  getAnnouncement,
  getAnnouncements,
  movedAnnouncement,
  cancelledAnnouncement,
  saveAnnouncement,
  validateAnnouncement,
} = require('../lib/announcement');

const router = express.Router();

function asInt(v) {
  const n = Number(v);
  return Number.isInteger(n) ? n : null;
}

function err(status, message) {
  const e = new Error(message);
  e.status = status;
  return e;
}

// A DUPR ID is exactly 6 letters and numbers (e.g. 7D6WR0). Blank is fine —
// self-rated members have no DUPR ID yet. Same rule as people.js; kept here
// because people.js does not export its copy.
function cleanDuprId(v) {
  if (v == null) return null;
  const s = String(v).trim().toUpperCase();
  return s || null;
}

// Returns an error message when a supplied DUPR ID doesn't match the
// 6-letters-and-numbers shape, else null. Blank is never an error.
function duprIdError(v) {
  if (!v) return null;
  if (/^[A-Z0-9]{6}$/.test(v)) return null;
  return 'That doesn\'t look like a DUPR ID — it\'s 6 letters and numbers.';
}

async function handle(fn, req, res) {
  try {
    await fn(req, res);
  } catch (e) {
    console.error(e);
    res.status(e.status || 500).json({ error: e.message || 'Server error.' });
  }
}

// ---------------------------------------------------------------- public

router.get('/health', (req, res) => res.json({ ok: true }));

// Build id for the deployed code: a short hash of the served client bundle,
// computed once at startup. The server restarts on every Render deploy, so
// this is fresh for the running deployment. The client fetches it on
// return-to-tab and reloads when it changes, so an open tab never keeps
// running code from before a deploy.
const BUILD_ID = crypto.createHash('sha256')
  .update(fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'app.js')))
  .digest('hex').slice(0, 12);

router.get('/version', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ build: BUILD_ID });
});

router.get('/leagues', (req, res) =>
  handle(async () => {
    const { rows } = await pool.query(
      `SELECT l.*, COALESCE(pc.count, 0) AS player_count,
              ls.registration_open
         FROM leagues l
         LEFT JOIN (SELECT league_id, COUNT(*) AS count FROM player_leagues GROUP BY league_id) pc
           ON pc.league_id = l.id
         LEFT JOIN league_settings ls ON ls.league_id = l.id
        WHERE l.deleted_at IS NULL
        ORDER BY l.start_date ASC`
    );
    // The stored game_dates array holds all 8 dates, including weeks the
    // app filled in automatically. Player-facing lists show only the
    // nights the organizer picked, so drop the filled weeks here.
    const { rows: filled } = await pool.query(
      'SELECT league_id, date FROM sessions WHERE auto_filled = TRUE'
    );
    const filledByLeague = new Map();
    for (const f of filled) {
      if (!filledByLeague.has(f.league_id)) filledByLeague.set(f.league_id, new Set());
      filledByLeague.get(f.league_id).add(dateOnly(f.date));
    }
    // Next opt-in window per league, for the reminder banner/card: the
    // first visible upcoming session and its window. One query for all
    // sessions, so the front page needs no fetch per league; opted-in
    // status only when a viewer is supplied (?personId=).
    const now = new Date();
    const { rows: allSessions } = await pool.query(
      `SELECT s.* FROM sessions s JOIN leagues l ON l.id = s.league_id
        WHERE l.deleted_at IS NULL ORDER BY s.league_id, s.date ASC, s.session_number ASC`
    );
    const sessionsByLeague = new Map();
    for (const s of allSessions) {
      if (!sessionsByLeague.has(s.league_id)) sessionsByLeague.set(s.league_id, []);
      sessionsByLeague.get(s.league_id).push(s);
    }
    const nextByLeague = new Map();
    for (const l of rows) {
      const n = nextOptInInfo(sessionsByLeague.get(l.id) || [], l, now);
      if (n) nextByLeague.set(l.id, n);
    }
    const viewerId = asInt(req.query.personId);
    let optedInSessions = new Set();
    if (viewerId && nextByLeague.size) {
      const { rows: ins } = await pool.query(
        'SELECT session_id FROM session_players WHERE person_id = $1 AND opted_in = TRUE AND session_id = ANY($2)',
        [viewerId, [...nextByLeague.values()].map((n) => n.sessionId)]
      );
      optedInSessions = new Set(ins.map((r) => r.session_id));
    }
    // Announcement banner for the next game day, when one is switched on
    // for it: the landing page shows the box in the "You're in" slot and
    // wraps the page in the striped border. Only enabled ones are public.
    // Banner night per league: the next opt-in night, or a cancelled
    // night before it / with no next night (its banner must stay up).
    const annSessionByLeague = new Map();
    for (const l of rows) {
      const picked = announcementSession(sessionsByLeague.get(l.id) || [], nextByLeague.get(l.id) || null, now);
      if (picked) annSessionByLeague.set(l.id, picked);
    }
    const annBySession = annSessionByLeague.size
      ? await getAnnouncements(pool, [...annSessionByLeague.values()].map((x) => x.id))
      : new Map();
    res.json({ leagues: rows.map((l) => {
      const nl = normalizeLeague(l);
      const f = filledByLeague.get(l.id);
      if (f && Array.isArray(nl.game_dates)) nl.game_dates = nl.game_dates.filter((d) => !f.has(d));
      const n = nextByLeague.get(l.id) || null;
      nl.nextOptIn = n;
      nl.optedIn = Boolean(n && optedInSessions.has(n.sessionId));
      const annSession = annSessionByLeague.get(l.id) || null;
      const ann = annSession ? annBySession.get(annSession.id) : null;
      nl.announcement = ann && ann.enabled ? announcementJson(ann) : null;
      nl.announcementSessionId = nl.announcement && annSession ? annSession.id : null;
      // Effective registration state (Alan, 2026-12-12): closed when
      // the switch is closed, the roster hit max, or the close date
      // passed. registration_open stays the raw Admin switch.
      nl.registration_state = registrationState({
        league: l, switchOpen: l.registration_open, roster: Number(l.player_count) || 0, now,
      });
      return nl;
    }) });
  }, req, res)
);

router.get('/leagues/:id', (req, res) =>
  handle(async () => {
    const league = await getLeague(pool, req.params.id);
    if (!league) return res.status(404).json({ error: 'League not found.' });
    const sessions = await getSessions(pool, league.id);
    const now = new Date();
    const { rows: settings } = await pool.query(
      'SELECT registration_open FROM league_settings WHERE league_id = $1',
      [league.id]
    );
    const current = sessions.find((s) => !s.auto_filled && !isCancelled(s) && effectiveStatus(s, now) !== 'completed') || null;
    // Next opt-in window for the reminder banner, plus whether the
    // requesting viewer (optional ?personId=) is already opted in.
    const viewerId = asInt(req.query.personId);
    const next = nextOptInInfo(sessions, league, now);
    let optedIn = false;
    if (viewerId && next) {
      const { rows: ins } = await pool.query(
        'SELECT 1 FROM session_players WHERE session_id = $1 AND person_id = $2 AND opted_in = TRUE',
        [next.sessionId, viewerId]
      );
      optedIn = ins.length > 0;
    }
    // Saved announcements for these nights, if any were ever set — so
    // Admin → Game day tools can prefill the form with the switched-off
    // wording instead of the defaults.
    const annBySession = await getAnnouncements(pool, sessions.map((s) => s.id));
    const annSession = announcementSession(sessions, next, now);
    const annRow = annSession ? annBySession.get(annSession.id) : null;
    const regState = await loadRegistrationState(pool, league, now);
    res.json({
      league: normalizeLeague(league),
      // Effective open/closed for players; the raw Admin switch and
      // the full state ride along so Admin can show why it is closed
      // and what deliberately reopens it.
      registrationOpen: regState.open,
      registrationSwitchOpen: settings[0] ? settings[0].registration_open : true,
      registrationState: regState,
      currentSessionId: current ? current.id : null,
      nextOptIn: next,
      optedIn,
      announcement: annRow && annRow.enabled ? announcementJson(annRow) : null,
      announcementSessionId: annRow && annRow.enabled && annSession ? annSession.id : null,
      sessions: sessions.map((s) => ({
        id: s.id,
        session_number: s.session_number,
        date: s.date instanceof Date ? s.date.toISOString().slice(0, 10) : String(s.date).slice(0, 10),
        starts_at: s.starts_at,
        status: effectiveStatus(s, now),
        cancelled: isCancelled(s),
        label: s.label,
        auto_filled: Boolean(s.auto_filled),
        schedule_generated: Boolean(s.schedule_generated_at),
        announcement: announcementJson(annBySession.get(s.id)) || null,
      })),
    });
  }, req, res)
);

router.get('/leagues/:id/standings', (req, res) =>
  handle(async () => {
    const data = await loadStandingsData(pool, req.params.id);
    if (!data) return res.status(404).json({ error: 'League not found.' });
    res.json({ league: data.league, standings: data.rows, maxMove: data.maxMove, currentSessionId: data.currentSession ? data.currentSession.id : null, relaxedBy: data.relaxedBy || 0, dropSkipped: !!data.dropSkipped });
  }, req, res)
);

router.get('/leagues/:id/roster', (req, res) =>
  handle(async () => {
    const league = await getLeague(pool, req.params.id);
    if (!league) return res.status(404).json({ error: 'League not found.' });
    const roster = await getRoster(pool, league.id);
    res.json({ roster });
  }, req, res)
);

// Session detail. Auto-generates the schedule when the game day loads after
// the opt-in deadline (server-side, from opted-in players).
router.get('/leagues/:id/sessions/:sid', (req, res) =>
  handle(async () => {
    const league = await getLeague(pool, req.params.id);
    if (!league) return res.status(404).json({ error: 'League not found.' });
    const session = await getSession(pool, league.id, req.params.sid);
    if (!session) return res.status(404).json({ error: 'Game day not found.' });
    const sessions = await getSessions(pool, league.id);
    const idx = sessions.findIndex((s) => s.id === session.id);
    const prev = idx > 0 ? sessions[idx - 1] : null;
    const now = new Date();
    const win = optInWindow(session, prev, league);
    const revealed = now >= win.deadlineAt;
    const status = effectiveStatus(session, now);

    let warnings = [];
    // Auto-generate once, the first time the game day loads after the deadline.
    if (revealed && status !== 'completed' && !isCancelled(session) && !session.schedule_generated_at) {
      const attendees = await getAttendees(pool, session.id);
      if (attendees.length >= 4) {
        const gen = await generateForSession(pool, session);
        warnings = gen.warnings;
        const fresh = await getSession(pool, league.id, session.id);
        session.schedule_generated_at = fresh.schedule_generated_at;
      }
    }

    const data = await loadStandingsData(pool, league.id, now);
    const rankByPerson = new Map(data.rows.map((r) => [r.person_id, r.rank]));
    const roster = await getRoster(pool, league.id);
    const attendees = await getAttendees(pool, session.id);
    const optedIn = new Set(attendees.map((a) => a.person_id));
    const optedAt = new Map(attendees.map((a) => [a.person_id, a.opted_in_at]));
    const playing = roster
      .filter((p) => optedIn.has(p.person_id))
      .map((p) => ({
        person_id: p.person_id,
        name: p.name,
        dupr_rating: p.dupr_rating,
        phone_type: p.phone_type || null,
        rank: rankByPerson.get(p.person_id) ?? null,
        opted_in_at: optedAt.get(p.person_id),
      }))
      .sort((a, b) => (a.rank ?? 999) - (b.rank ?? 999));
    const notPlaying = roster
      .filter((p) => !optedIn.has(p.person_id))
      .map((p) => ({
        person_id: p.person_id,
        name: p.name,
        dupr_rating: p.dupr_rating,
        phone_type: p.phone_type || null,
        rank: rankByPerson.get(p.person_id) ?? null,
      }))
      .sort((a, b) => (a.rank ?? 999) - (b.rank ?? 999));

    const isAdmin = await auth.isAdmin(req);
    const viewerId = asInt(req.query.viewer);
    let matches = null;
    let groups = null;
    let myCourt = null;
    if (session.schedule_generated_at || revealed) {
      const all = await getMatches(pool, session.id);
      if (all.length) {
        if (isAdmin) {
          matches = all;
          groups = courtsFromMatches(all, roster);
        } else if (viewerId && optedIn.has(viewerId)) {
          myCourt = courtOfPerson(all, viewerId);
          if (myCourt && revealed) {
            matches = all.filter((m) => m.court === myCourt);
            groups = courtsFromMatches(matches, roster).filter((g) => g.court === myCourt);
          }
        }
      }
    }
    if (!revealed && !isAdmin) {
      matches = null;
      groups = null;
    }
    if (isCancelled(session) && !isAdmin) {
      matches = null;
      groups = null;
      myCourt = null;
    }

    res.json({
      league: normalizeLeague(league),
      session: {
        id: session.id,
        session_number: session.session_number,
        date: session.date instanceof Date ? session.date.toISOString().slice(0, 10) : String(session.date).slice(0, 10),
        starts_at: session.starts_at,
        status,
        cancelled: isCancelled(session),
        label: session.label,
        schedule_generated: Boolean(session.schedule_generated_at),
      },
      window: {
        opensAt: win.opensAt,
        deadlineAt: win.deadlineAt,
        isOpen: !isCancelled(session) && now >= win.opensAt && now <= win.deadlineAt,
        isRevealed: revealed,
      },
      counts: { playing: playing.length, notPlaying: notPlaying.length, total: roster.length },
      playing,
      notPlaying,
      matches,
      groups,
      myCourt,
      warnings,
      isAdmin,
    });
  }, req, res)
);

function courtOfPerson(matches, personId) {
  for (const m of matches) {
    if (m.kind === 'bye' && m.bye_person_id === personId) return m.court;
    if ([m.team1_p1, m.team1_p2, m.team2_p1, m.team2_p2].includes(personId)) return m.court;
  }
  return null;
}

function courtsFromMatches(matches, roster) {
  const names = new Map(roster.map((p) => [p.person_id, p.name]));
  const byCourt = new Map();
  for (const m of matches) {
    if (!byCourt.has(m.court)) byCourt.set(m.court, { court: m.court, players: [] });
    const g = byCourt.get(m.court);
    const ids = m.kind === 'bye'
      ? [m.bye_person_id]
      : [m.team1_p1, m.team1_p2, m.team2_p1, m.team2_p2];
    for (const id of ids) {
      if (id && !g.players.some((p) => p.person_id === id)) {
        g.players.push({ person_id: id, name: names.get(id) || '?' });
      }
    }
  }
  return [...byCourt.values()].sort((a, b) => a.court - b.court);
}

// Self opt-in. Only the player themself, only while the window is open.
router.post('/leagues/:id/sessions/:sid/opt-in', (req, res) =>
  handle(async () => {
    const personId = asInt(req.body.personId);
    if (!personId) return res.status(400).json({ error: 'personId is required.' });
    const league = await getLeague(pool, req.params.id);
    if (!league) return res.status(404).json({ error: 'League not found.' });
    const session = await getSession(pool, league.id, req.params.sid);
    if (!session) return res.status(404).json({ error: 'Game day not found.' });
    if (isCancelled(session)) {
      return res.status(409).json({ error: 'This night is cancelled — opt-in is closed.' });
    }
    const onRoster = await pool.query(
      'SELECT 1 FROM player_leagues WHERE league_id = $1 AND person_id = $2',
      [league.id, personId]
    );
    if (!onRoster.rows.length) {
      return res.status(403).json({ error: 'You are not on this league roster.' });
    }
    // Incomplete profile? The member must fix it first (Alan, 2026-12-08):
    // the front-page red flag names the missing fields. Only labels are
    // computed here — never values. Admin walk-in opt-in is a separate
    // endpoint and is not gated.
    const { rows: personRows } = await pool.query('SELECT * FROM people WHERE id = $1', [personId]);
    const { rows: memberRows } = await pool.query('SELECT * FROM members WHERE person_id = $1', [personId]);
    const missing = missingProfileFields(personRows[0] || null, memberRows[0] || null);
    if (missing.length) {
      return res.status(400).json({
        error: `Complete your profile first — you're missing: ${missing.join(', ')}. Fix it on your profile page to opt in.`,
        missing,
      });
    }
    const sessions = await getSessions(pool, league.id);
    const idx = sessions.findIndex((s) => s.id === session.id);
    const win = optInWindow(session, idx > 0 ? sessions[idx - 1] : null, league);
    const now = new Date();
    if (now < win.opensAt) {
      return res.status(409).json({ error: 'Opt-in has not opened yet.', opensAt: win.opensAt });
    }
    if (now > win.deadlineAt) {
      return res.status(409).json({ error: 'Opt-in has closed. Ask the organizer to add you as a walk-in.' });
    }
    await pool.query(
      `INSERT INTO session_players (session_id, person_id, opted_in, opted_in_at, checked_in)
       VALUES ($1,$2,TRUE,now(),TRUE)
       ON CONFLICT (session_id, person_id)
       DO UPDATE SET opted_in = TRUE, opted_in_at = now(), checked_in = TRUE`,
      [session.id, personId]
    );
    res.json({ ok: true });
  }, req, res)
);

// Self opt-out (until game time). If a schedule exists it re-splits in place.
router.post('/leagues/:id/sessions/:sid/opt-out', (req, res) =>
  handle(async () => {
    const personId = asInt(req.body.personId);
    if (!personId) return res.status(400).json({ error: 'personId is required.' });
    const league = await getLeague(pool, req.params.id);
    if (!league) return res.status(404).json({ error: 'League not found.' });
    const session = await getSession(pool, league.id, req.params.sid);
    if (!session) return res.status(404).json({ error: 'Game day not found.' });
    if (new Date() >= new Date(session.starts_at)) {
      return res.status(409).json({ error: 'The game has started — ask the organizer to remove you.' });
    }
    await pool.query(
      'DELETE FROM session_players WHERE session_id = $1 AND person_id = $2',
      [session.id, personId]
    );
    if (!isCancelled(session)) await rebuildInPlace(pool, session);
    res.json({ ok: true });
  }, req, res)
);

// Score entry. A player may only score their own court's games; an
// organizer (admin token) may score any court. Blank scores clear a score.
router.post('/leagues/:id/sessions/:sid/matches/:mid/score', (req, res) =>
  handle(async () => {
    const league = await getLeague(pool, req.params.id);
    if (!league) return res.status(404).json({ error: 'League not found.' });
    const session = await getSession(pool, league.id, req.params.sid);
    if (!session) return res.status(404).json({ error: 'Game day not found.' });
    const { rows } = await pool.query(
      'SELECT * FROM matches WHERE id = $1 AND session_id = $2',
      [req.params.mid, session.id]
    );
    const match = rows[0];
    if (!match) return res.status(404).json({ error: 'Match not found.' });
    if (match.kind !== 'match') return res.status(400).json({ error: 'That row is a bye, not a game.' });
    if (isCancelled(session)) {
      return res.status(409).json({ error: 'This night is cancelled.' });
    }
    if (effectiveStatus(session) === 'completed') {
      return res.status(409).json({ error: 'This game day is finished. Reopen it from Admin to change a score.' });
    }
    const sessions = await getSessions(pool, league.id);
    const idx = sessions.findIndex((s) => s.id === session.id);
    const win = optInWindow(session, idx > 0 ? sessions[idx - 1] : null, league);
   if (new Date() < win.deadlineAt && !(await auth.isAdmin(req))) {

      return res.status(409).json({ error: 'Scores open once the game day starts.' });
    }
    const isAdmin = await auth.isAdmin(req);
    const personId = asInt(req.body.personId);
    if (!isAdmin) {
      if (!personId) return res.status(400).json({ error: 'personId is required.' });
      const all = await getMatches(pool, session.id);
      const myCourt = courtOfPerson(all, personId);
      if (!myCourt || myCourt !== match.court) {
        return res.status(403).json({ error: 'You can only enter scores for your own court.' });
      }
      const opted = await pool.query(
        'SELECT 1 FROM session_players WHERE session_id = $1 AND person_id = $2 AND opted_in = TRUE',
        [session.id, personId]
      );
      if (!opted.rows.length) {
        return res.status(403).json({ error: 'You are not opted in for this game day.' });
      }
    }

    let { score1, score2 } = req.body;
    const blank = score1 == null || score1 === '' || score2 == null || score2 === '';
    if (blank) {
      await pool.query('UPDATE matches SET score1 = NULL, score2 = NULL WHERE id = $1', [match.id]);
      return res.json({ ok: true, cleared: true });
    }
    score1 = asInt(score1);
    score2 = asInt(score2);
    if (score1 == null || score2 == null || score1 < 0 || score2 < 0 || score1 > 30 || score2 > 30) {
      return res.status(400).json({ error: 'Scores must be whole numbers from 0 to 30.' });
    }
    if (Math.max(score1, score2) !== match.target_score) {
      return res.status(400).json({ error: `One side must reach ${match.target_score} (games to ${match.target_score}).` });
    }
    await pool.query('UPDATE matches SET score1 = $1, score2 = $2 WHERE id = $3', [score1, score2, match.id]);
    res.json({ ok: true, score1, score2 });
  }, req, res)
);

// ---------------------------------------------------------------- admin auth

router.post('/admin/login', (req, res) =>
  handle(async () => {
    if (!auth.passcodeConfigured()) {
      return res.status(503).json({ error: 'Admin passcode is not configured on this server.' });
    }
    const personId = asInt(req.body.personId);
    if (!personId) {
      return res.status(400).json({ error: 'Pick an admin to sign in as.' });
    }
    // Only a flagged admin can sign in — unflagging someone (Make admin off)
    // takes their passcode away immediately.
    const { rows: memberRows } = await pool.query(
      'SELECT m.person_id, m.name, m.is_admin FROM members m WHERE m.person_id = $1',
      [personId]
    );
    const member = memberRows[0];
    if (!member || !member.is_admin) {
      return res.status(401).json({ error: 'This person is not an Admin.' });
    }
    // Lockout is per admin (migration 011): one admin's wrong guesses never
    // lock another admin out. A lock-table error must not lock anyone out:
    // fail open to the passcode check, which is the real gate; the lockout
    // is rate-limiting only.
    const lock = await auth.loginLockStatus(personId).catch(() => ({ locked: false, failedCount: 0 }));
    if (lock.locked) {
      const mins = Math.max(1, Math.ceil((lock.lockedUntil.getTime() - Date.now()) / 60000));
      return res.status(429).json({ error: `Too many wrong passcodes. Try again in ${mins} minute${mins === 1 ? '' : 's'}.` });
    }
    const { rows: passRows } = await pool.query(
      'SELECT passcode_hash FROM admin_passcodes WHERE person_id = $1',
      [personId]
    );
    const verdict = auth.checkAdminPasscode({
      candidate: req.body.passcode,
      storedHash: passRows[0] ? passRows[0].passcode_hash : null,
      isMasterPerson: personId === auth.MASTER_PERSON_ID,
    });
    if (verdict === 'not-set') {
      return res.status(401).json({ error: 'No passcode set for this admin yet — ask an admin to set one.' });
    }
    if (verdict !== 'ok') {
      const result = await auth.recordLoginFailure(personId).catch(() => null);
      if (result && result.lockedUntil) {
        return res.status(429).json({ error: 'Too many wrong passcodes. Try again in 15 minutes.' });
      }
      return res.status(401).json({ error: 'Wrong passcode.' });
    }
    await auth.clearLoginFailures(personId).catch(() => {});
    const token = await auth.issueToken(personId);
    // Log the sign-in for the Admin activity feed. A logging failure must
    // never break a sign-in — swallow it (console only).
    await pool.query(
      'INSERT INTO admin_activity (person_id, action) VALUES ($1, $2)',
      [personId, 'sign-in']
    ).catch((e) => console.error('admin_activity log failed', e));
    res.setHeader(
      'Set-Cookie',
      `mpa_admin=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${12 * 3600}`
    );
    res.json({ ok: true, name: member.name });
  }, req, res)
);

router.post('/admin/logout', async (req, res) => {
  try { await auth.revokeToken(auth.tokenFromReq(req)); } catch { /* already gone */ }
  res.setHeader('Set-Cookie', 'mpa_admin=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0');
  res.json({ ok: true });
});

router.get('/admin/me', async (req, res) => {
  const identity = await auth.adminIdentity(req).catch(() => null);
  res.json({
    admin: await auth.isAdmin(req),
    passcodeConfigured: auth.passcodeConfigured(),
    name: identity ? identity.name : null,
    personId: identity ? identity.personId : null,
  });
});

// Admin alerts — what is new for Alan, in one payload (server/lib/alerts.js):
// new members since the Members section was last opened, sign-ups waiting
// in Registrations, members waiting past a full league, and new Round
// Robin sign-ups since that section was last opened. total is the sum —
// the number on the red dot on the header ADMIN tab. The waiting counts
// come from the same query as GET /api/admin/registrations/waiting, so
// the header dot and the section badges can never disagree.
router.get('/admin/alerts', auth.requireAdmin, (req, res) =>
  handle(async () => {
    res.json(await alerts.computeAlertCounts(pool));
  }, req, res)
);

// Mark a section seen: opening the Members section clears the new-member
// count, opening the Round Robin section clears the new-sign-up count.
// The badge clears on open — never on page load while the section is
// still collapsed. One shared marker per kind (Alan is the only admin).
router.post('/admin/alerts/seen', auth.requireAdmin, (req, res) =>
  handle(async () => {
    const kind = req.body && req.body.kind;
    if (!alerts.SEEN_KINDS.includes(kind)) {
      throw err(400, "kind must be 'members' or 'rr'");
    }
    const seenAt = await alerts.markSeen(pool, kind);
    res.json({ ok: true, kind, seenAt });
  }, req, res)
);

// Public: the names of the flagged admins, for the sign-in picker. Names are
// public in the member directory already — this exposes nothing new, and
// never includes passcode status.
router.get('/admin/list', (req, res) =>
  handle(async () => {
    const { rows } = await pool.query(
      'SELECT person_id, name FROM members WHERE is_admin = TRUE ORDER BY name ASC'
    );
    res.json({ admins: rows });
  }, req, res)
);

// ---- per-admin passcodes (Admin-only management) ----

router.get('/admin/passcodes', auth.requireAdmin, (req, res) =>
  handle(async () => {
    const { rows } = await pool.query(
      `SELECT m.person_id, m.name,
              EXISTS (SELECT 1 FROM admin_passcodes p WHERE p.person_id = m.person_id) AS has_passcode
         FROM members m WHERE m.is_admin = TRUE ORDER BY m.name ASC`
    );
    res.json({ admins: rows });
  }, req, res)
);

router.post('/admin/passcodes', auth.requireAdmin, (req, res) =>
  handle(async () => {
    const personId = asInt(req.body.personId);
    const passcode = req.body.passcode == null ? '' : String(req.body.passcode);
    if (!personId) return res.status(400).json({ error: 'Pick an admin.' });
    if (passcode.length < 4) {
      return res.status(400).json({ error: 'Passcode must be at least 4 characters.' });
    }
    const { rows } = await pool.query(
      'SELECT person_id FROM members WHERE person_id = $1 AND is_admin = TRUE',
      [personId]
    );
    if (!rows.length) return res.status(404).json({ error: 'That person is not an Admin.' });
    // Only the hash is stored — the plain passcode is never saved or returned.
    await pool.query(
      `INSERT INTO admin_passcodes (person_id, passcode_hash, updated_at)
       VALUES ($1, $2, now())
       ON CONFLICT (person_id) DO UPDATE SET passcode_hash = $2, updated_at = now()`,
      [personId, auth.hashPasscode(passcode)]
    );
    // A fresh passcode is a fresh start — clear any lockout so the new
    // passcode works right away (this is what a reset is for).
    await auth.clearLoginFailures(personId, 'admin_passcode_attempts').catch(() => {});
    res.json({ ok: true });
  }, req, res)
);

router.delete('/admin/passcodes/:personId', auth.requireAdmin, (req, res) =>
  handle(async () => {
    const personId = asInt(req.params.personId);
    if (!personId) return res.status(400).json({ error: 'Pick an admin.' });
    await pool.query('DELETE FROM admin_passcodes WHERE person_id = $1', [personId]);
    res.json({ ok: true });
  }, req, res)
);

// ---------------------------------------------------------------- ambassador auth
// Mirrors the admin sign-in system above (migration 015), but there is NO
// master passcode: an ambassador signs in only with their own passcode, and
// an ambassador token never grants Admin access (separate table + cookie).

router.post('/ambassador/login', (req, res) =>
  handle(async () => {
    const personId = asInt(req.body.personId);
    if (!personId) {
      return res.status(400).json({ error: 'Pick an ambassador to sign in as.' });
    }
    // Only a flagged ambassador can sign in — unflagging someone (Make
    // ambassador off) takes their passcode away immediately.
    const { rows: memberRows } = await pool.query(
      'SELECT m.person_id, m.name, m.is_ambassador FROM members m WHERE m.person_id = $1',
      [personId]
    );
    const member = memberRows[0];
    if (!member || !member.is_ambassador) {
      return res.status(401).json({ error: 'This person is not an Ambassador.' });
    }
    // Lockout is per ambassador (migration 015): one ambassador's wrong
    // guesses never lock another ambassador out. A lock-table error must
    // not lock anyone out: fail open to the passcode check, which is the
    // real gate; the lockout is rate-limiting only.
    const lock = await auth.loginLockStatus(personId, 'ambassador_passcode_attempts').catch(() => ({ locked: false, failedCount: 0 }));
    if (lock.locked) {
      const mins = Math.max(1, Math.ceil((lock.lockedUntil.getTime() - Date.now()) / 60000));
      return res.status(429).json({ error: `Too many wrong passcodes. Try again in ${mins} minute${mins === 1 ? '' : 's'}.` });
    }
    const { rows: passRows } = await pool.query(
      'SELECT passcode_hash FROM ambassador_passcodes WHERE person_id = $1',
      [personId]
    );
    const verdict = auth.checkAmbassadorPasscode({
      candidate: req.body.passcode,
      storedHash: passRows[0] ? passRows[0].passcode_hash : null,
    });
    if (verdict === 'not-set') {
      return res.status(401).json({ error: 'No passcode set for this ambassador yet — ask an admin to set one.' });
    }
    if (verdict !== 'ok') {
      const result = await auth.recordLoginFailure(personId, 'ambassador_passcode_attempts').catch(() => null);
      if (result && result.lockedUntil) {
        return res.status(429).json({ error: 'Too many wrong passcodes. Try again in 15 minutes.' });
      }
      return res.status(401).json({ error: 'Wrong passcode.' });
    }
    await auth.clearLoginFailures(personId, 'ambassador_passcode_attempts').catch(() => {});
    const token = await auth.issueAmbToken(personId);
    res.setHeader(
      'Set-Cookie',
      `mpa_ambassador=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${12 * 3600}`
    );
    res.json({ ok: true, name: member.name });
  }, req, res)
);

router.post('/ambassador/logout', async (req, res) => {
  try { await auth.revokeAmbToken(auth.ambTokenFromReq(req)); } catch { /* already gone */ }
  res.setHeader('Set-Cookie', 'mpa_ambassador=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0');
  res.json({ ok: true });
});

router.get('/ambassador/me', async (req, res) => {
  const identity = await auth.ambassadorIdentity(req).catch(() => null);
  res.json({
    ambassador: Boolean(identity),
    name: identity ? identity.name : null,
    personId: identity ? identity.personId : null,
    duprRating: identity ? identity.duprRating : null,
    selfRated: identity ? identity.selfRated : null,
  });
});

// Public: the names of the flagged ambassadors, for the sign-in picker.
// Names are public in the member directory already — this exposes nothing
// new, and never includes passcode status.
router.get('/ambassador/list', (req, res) =>
  handle(async () => {
    const { rows } = await pool.query(
      'SELECT person_id, name FROM members WHERE is_ambassador = TRUE ORDER BY name ASC'
    );
    res.json({ ambassadors: rows });
  }, req, res)
);

// ---- per-ambassador passcodes (Admin-only management) ----

router.get('/ambassador/passcodes', auth.requireAdmin, (req, res) =>
  handle(async () => {
    const { rows } = await pool.query(
      `SELECT m.person_id, m.name,
              EXISTS (SELECT 1 FROM ambassador_passcodes p WHERE p.person_id = m.person_id) AS has_passcode
         FROM members m WHERE m.is_ambassador = TRUE ORDER BY m.name ASC`
    );
    res.json({ ambassadors: rows });
  }, req, res)
);

router.post('/ambassador/passcodes', auth.requireAdmin, (req, res) =>
  handle(async () => {
    const personId = asInt(req.body.personId);
    const passcode = req.body.passcode == null ? '' : String(req.body.passcode);
    if (!personId) return res.status(400).json({ error: 'Pick an ambassador.' });
    if (passcode.length < 4) {
      return res.status(400).json({ error: 'Passcode must be at least 4 characters.' });
    }
    const { rows } = await pool.query(
      'SELECT person_id FROM members WHERE person_id = $1 AND is_ambassador = TRUE',
      [personId]
    );
    if (!rows.length) return res.status(404).json({ error: 'That person is not an Ambassador.' });
    // Only the hash is stored — the plain passcode is never saved or returned.
    await pool.query(
      `INSERT INTO ambassador_passcodes (person_id, passcode_hash, updated_at)
       VALUES ($1, $2, now())
       ON CONFLICT (person_id) DO UPDATE SET passcode_hash = $2, updated_at = now()`,
      [personId, auth.hashPasscode(passcode)]
    );
    // A fresh passcode is a fresh start — clear any lockout so the new
    // passcode works right away (this is what a reset is for).
    await auth.clearLoginFailures(personId, 'ambassador_passcode_attempts').catch(() => {});
    res.json({ ok: true });
  }, req, res)
);

router.delete('/ambassador/passcodes/:personId', auth.requireAdmin, (req, res) =>
  handle(async () => {
    const personId = asInt(req.params.personId);
    if (!personId) return res.status(400).json({ error: 'Pick an ambassador.' });
    await pool.query('DELETE FROM ambassador_passcodes WHERE person_id = $1', [personId]);
    res.json({ ok: true });
  }, req, res)
);

// ---- admin activity (sign-ins; Admin-only) ----

router.get('/admin/activity', auth.requireAdmin, (req, res) =>
  handle(async () => {
    const { rows } = await pool.query(
      `SELECT a.id, a.person_id, a.action, a.detail, a.created_at, p.name
         FROM admin_activity a LEFT JOIN people p ON p.id = a.person_id
        ORDER BY a.created_at DESC, a.id DESC LIMIT 50`
    );
    res.json({ activity: rows });
  }, req, res)
);

// ---------------------------------------------------------------- saved links
// Admin-only internal archive of links to send out for leagues (the
// "Links to send out" tab under Announce). Saved links live in the
// database so they show on all of Alan's devices. Per-league join links
// are NOT stored here — the Admin page generates those live from the
// leagues list, so a new league gets its row automatically.

router.get('/admin/saved-links', auth.requireAdmin, (req, res) =>
  handle(async () => {
    const { rows } = await pool.query(
      'SELECT id, label, url, category, created_at FROM saved_links ORDER BY created_at DESC, id DESC'
    );
    res.json({ links: rows });
  }, req, res)
);

router.post('/admin/saved-links', auth.requireAdmin, (req, res) =>
  handle(async () => {
    const label = String(req.body.label || '').trim();
    const url = String(req.body.url || '').trim();
    const category = String(req.body.category || '').trim() || 'Other';
    if (!label) throw err(400, 'A label is required.');
    if (!/^https:\/\//i.test(url)) throw err(400, 'The link must start with https://');
    const { rows } = await pool.query(
      'INSERT INTO saved_links (label, url, category) VALUES ($1, $2, $3) RETURNING id, label, url, category, created_at',
      [label, url, category]
    );
    res.status(201).json({ link: rows[0] });
  }, req, res)
);

router.delete('/admin/saved-links/:id', auth.requireAdmin, (req, res) =>
  handle(async () => {
    const id = asInt(req.params.id);
    if (!id) throw err(400, 'A link id is required.');
    const { rows } = await pool.query(
      'DELETE FROM saved_links WHERE id = $1 RETURNING id',
      [id]
    );
    if (!rows.length) throw err(404, 'Link not found.');
    res.json({ ok: true });
  }, req, res)
);

// ---------------------------------------------------------------- admin

router.post('/admin/leagues', auth.requireAdmin, (req, res) =>
  handle(async () => {
    const league = await createLeagueWithSessions(pool, req.body);
    res.status(201).json({ league: normalizeLeague(league) });
  }, req, res)
);

router.post('/admin/leagues/:id/players', auth.requireAdmin, (req, res) =>
  handle(async () => {
    const league = await getLeague(pool, req.params.id);
    if (!league) return res.status(404).json({ error: 'League not found.' });
    // Roster locked after close (Alan, 2026-12-12): switch closed,
    // roster at max, or close date passed — no adds by any path.
    const client = await pool.connect();
    let closed = false;
    try {
      await client.query('BEGIN');
      let person;
      if (req.body.personId) {
        const { rows } = await client.query('SELECT * FROM people WHERE id = $1', [req.body.personId]);
        person = rows[0];
        if (!person) throw err(404, 'Person not found.');
      } else {
        const duprId = cleanDuprId(req.body.duprId);
        const idErr = duprIdError(duprId);
        if (idErr) throw err(400, idErr);
        person = await findOrCreatePerson(client, {
          name: req.body.name,
          duprId,
          duprRating: req.body.duprRating,
          duprProfileUrl: req.body.duprProfileUrl,
        });
      }
      const onRoster = await client.query(
        'SELECT 1 FROM player_leagues WHERE league_id = $1 AND person_id = $2',
        [league.id, person.id]
      );
      if (onRoster.rows.length) throw err(409, 'That person is already in this league.');
      const regState = await loadRegistrationState(client, league);
      assertRegistrationOpen(regState, { admin: true });
      const count = regState.rosterCount;
      // A starting rank places a newcomer instead of the bottom: the
      // rank must fit the table once they are on it (count + 1).
      const startRank = parseStartRank(req.body.startRank, count + 1);
      const { rows } = await client.query(
        `INSERT INTO player_leagues (person_id, league_id, joined_at, start_rank)
         VALUES ($1,$2, COALESCE($3, now()), $4) ON CONFLICT (person_id, league_id) DO NOTHING RETURNING *`,
        [person.id, league.id, req.body.joinedAt || null, startRank.value]
      );
      if (!rows.length) throw err(409, 'That person is already in this league.');
      closed = await maybeCloseRegistration(client, league.id, league.max_players);
      await client.query('COMMIT');
      res.status(201).json({ person, registrationClosed: closed });
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally {
      client.release();
    }
  }, req, res)
);

router.patch('/admin/leagues/:id/players/:personId', auth.requireAdmin, (req, res) =>
  handle(async () => {
    const league = await getLeague(pool, req.params.id);
    if (!league) return res.status(404).json({ error: 'League not found.' });
    const personId = asInt(req.params.personId);
    if (req.body.duprId !== undefined || req.body.duprRating !== undefined || req.body.duprProfileUrl !== undefined) {
      const duprId = req.body.duprId === undefined ? undefined : cleanDuprId(req.body.duprId);
      const idErr = duprIdError(duprId);
      if (idErr) throw err(400, idErr);
      await pool.query(
        `UPDATE people SET
           dupr_id = COALESCE($2, dupr_id),
           dupr_rating = COALESCE($3, dupr_rating),
           dupr_profile_url = COALESCE($4, dupr_profile_url),
           updated_at = now()
         WHERE id = $1`,
        [personId, duprId ?? null, req.body.duprRating ?? null, req.body.duprProfileUrl ?? null]
      );
    }
    if (req.body.adminPenalty !== undefined) {
      await pool.query(
        'UPDATE player_leagues SET admin_penalty = $1 WHERE league_id = $2 AND person_id = $3',
        [req.body.adminPenalty, league.id, personId]
      );
    }
    if (req.body.feeWaived !== undefined) {
      await pool.query(
        'UPDATE player_leagues SET fee_waived = $1 WHERE league_id = $2 AND person_id = $3',
        [Boolean(req.body.feeWaived), league.id, personId]
      );
    }
    // Starting rank: set where a newcomer starts, or clear it (null)
    // back to the bottom. The rank must fit the current table. It only
    // applies until the player plays a night — their rank snapshot
    // takes over after that, and a start_rank on a player who already
    // has one is ignored by the standings.
    if (req.body.startRank !== undefined) {
      const count = await rosterCount(pool, league.id);
      const startRank = parseStartRank(req.body.startRank, count);
      await pool.query(
        'UPDATE player_leagues SET start_rank = $1 WHERE league_id = $2 AND person_id = $3',
        [startRank.value, league.id, personId]
      );
    }
    // Previous rank display: fills the Previous column for a player
    // with no previous rank yet (Jezer Reyes showed a dash), without
    // moving them — unlike a starting rank, it never enters the
    // standings assignment. Null clears it back to the dash. The
    // number must fit the current table.
    if (req.body.previousRankDisplay !== undefined) {
      const count = await rosterCount(pool, league.id);
      const previousRankDisplay = parsePreviousRankDisplay(req.body.previousRankDisplay, count);
      await pool.query(
        'UPDATE player_leagues SET previous_rank_display = $1 WHERE league_id = $2 AND person_id = $3',
        [previousRankDisplay.value, league.id, personId]
      );
    }
    res.json({ ok: true });
  }, req, res)
);

// Remove a person from this league only.
router.delete('/admin/leagues/:id/players/:personId', auth.requireAdmin, (req, res) =>
  handle(async () => {
    await pool.query(
      'DELETE FROM player_leagues WHERE league_id = $1 AND person_id = $2',
      [req.params.id, req.params.personId]
    );
    res.json({ ok: true });
  }, req, res)
);

// Admin opt-in (walk-in) — any time; courts refresh in place if built.
router.post('/admin/leagues/:id/sessions/:sid/opt-in', auth.requireAdmin, (req, res) =>
  handle(async () => {
    const personId = asInt(req.body.personId);
    if (!personId) return res.status(400).json({ error: 'personId is required.' });
    const league = await getLeague(pool, req.params.id);
    if (!league) return res.status(404).json({ error: 'League not found.' });
    const session = await getSession(pool, league.id, req.params.sid);
    if (!session) return res.status(404).json({ error: 'Game day not found.' });
    if (isCancelled(session)) {
      return res.status(409).json({ error: 'This night is cancelled — restore it before adding walk-ins.' });
    }
    const onRoster = await pool.query(
      'SELECT 1 FROM player_leagues WHERE league_id = $1 AND person_id = $2',
      [league.id, personId]
    );
    if (!onRoster.rows.length) {
      return res.status(403).json({ error: 'That person is not on this league roster.' });
    }
    await pool.query(
      `INSERT INTO session_players (session_id, person_id, opted_in, opted_in_at, checked_in)
       VALUES ($1,$2,TRUE,now(),TRUE)
       ON CONFLICT (session_id, person_id)
       DO UPDATE SET opted_in = TRUE, opted_in_at = now(), checked_in = TRUE`,
      [session.id, personId]
    );
    await rebuildInPlace(pool, session);
    res.json({ ok: true });
  }, req, res)
);

// Admin opt-out (no-show removal) — any time; courts refresh in place.
router.post('/admin/leagues/:id/sessions/:sid/opt-out', auth.requireAdmin, (req, res) =>
  handle(async () => {
    const personId = asInt(req.body.personId);
    if (!personId) return res.status(400).json({ error: 'personId is required.' });
    const league = await getLeague(pool, req.params.id);
    if (!league) return res.status(404).json({ error: 'League not found.' });
    const session = await getSession(pool, league.id, req.params.sid);
    if (!session) return res.status(404).json({ error: 'Game day not found.' });
    await pool.query(
      'DELETE FROM session_players WHERE session_id = $1 AND person_id = $2',
      [session.id, personId]
    );
    if (!isCancelled(session)) await rebuildInPlace(pool, session);
    res.json({ ok: true });
  }, req, res)
);

// Manual build / rebuild (Admin-only).
router.post('/admin/leagues/:id/sessions/:sid/build', auth.requireAdmin, (req, res) =>
  handle(async () => {
    const league = await getLeague(pool, req.params.id);
    if (!league) return res.status(404).json({ error: 'League not found.' });
    const session = await getSession(pool, league.id, req.params.sid);
    if (!session) return res.status(404).json({ error: 'Game day not found.' });
    if (isCancelled(session)) {
      return res.status(409).json({ error: 'This night is cancelled — restore it before building courts.' });
    }
    if (effectiveStatus(session) === 'completed') {
      return res.status(409).json({ error: 'This game day is finished.' });
    }
    // Court sizes (Alan, 2026-12-07): when the organizer typed sizes in
    // Game Day Tools, build from those courts instead of the automatic
    // split. generateForSession validates them against the opted-in
    // count and rejects a bad split with a 400. Absent sizes = the
    // automatic split, exactly as before.
    const sizes = req.body && req.body.sizes != null ? req.body.sizes : null;
    const gen = await generateForSession(pool, session, { preserveScores: true, sizes });
    res.json({ ok: true, ...gen });
  }, req, res)
);

// Finish a game day (Admin-only). Asks "finish anyway?" if games are unscored.
router.post('/admin/leagues/:id/sessions/:sid/finish', auth.requireAdmin, (req, res) =>
  handle(async () => {
    const league = await getLeague(pool, req.params.id);
    if (!league) return res.status(404).json({ error: 'League not found.' });
    const session = await getSession(pool, league.id, req.params.sid);
    if (!session) return res.status(404).json({ error: 'Game day not found.' });
    if (isCancelled(session)) {
      return res.status(409).json({ error: 'This night is cancelled — restore it before finishing.' });
    }
    if (session.status === 'completed') {
      return res.status(409).json({ error: 'This game day is already finished.' });
    }
    const matches = await getMatches(pool, session.id);
    const unscored = matches.filter((m) => m.kind === 'match' && m.score1 == null).length;
    if (unscored > 0 && !req.body.force) {
      return res.status(409).json({ error: `${unscored} game(s) are still unscored.`, unscored });
    }
    await pool.query("UPDATE sessions SET status = 'completed' WHERE id = $1", [session.id]);
    // Snapshot ranks (standings as of this completed night).
    const data = await loadStandingsData(pool, league.id);
    for (const r of data.rows) {
      await pool.query(
        `INSERT INTO rank_snapshots (league_id, session_id, person_id, rank, ep_diff)
         VALUES ($1,$2,$3,$4,$5)
         ON CONFLICT (league_id, session_id, person_id)
         DO UPDATE SET rank = EXCLUDED.rank, ep_diff = EXCLUDED.ep_diff`,
        [league.id, session.id, r.person_id, r.rank, r.epDiff]
      );
    }
    // Consume manual placements: a starting rank is a one-night placement.
    // Once a player has a snapshot in the finished session, their earned
    // rank takes over and the start_rank is cleared. Only players in this
    // session's snapshot are cleared — a player who joined the roster
    // after the night keeps their placement for the next night.
    await pool.query(
      `UPDATE player_leagues SET start_rank = NULL WHERE league_id = $1 AND start_rank IS NOT NULL
         AND person_id IN (SELECT person_id FROM rank_snapshots WHERE league_id = $1 AND session_id = $2)`,
      [league.id, session.id]
    );
    // Same consumption for the display-only Previous rank: once the
    // player has a snapshot in the finished session, the real
    // snapshot Previous takes over and the hand-typed number is
    // cleared. A player who joined after the night keeps theirs.
    await pool.query(
      `UPDATE player_leagues SET previous_rank_display = NULL WHERE league_id = $1 AND previous_rank_display IS NOT NULL
         AND person_id IN (SELECT person_id FROM rank_snapshots WHERE league_id = $1 AND session_id = $2)`,
      [league.id, session.id]
    );
    // Freeze the seed baseline for this night: the "Previous" order the
    // standings were just computed against. First finish wins — the
    // ON CONFLICT DO NOTHING means a later reopen + re-finish never
    // overwrites it, so a finished night's table cannot drift when a
    // rating changes or the roster grows after the night.
    if (data.seedBaselineUsed && data.seedRank) {
      for (const [personId, seed] of data.seedRank) {
        await pool.query(
          `INSERT INTO seed_snapshots (league_id, session_id, person_id, seed_rank)
           VALUES ($1,$2,$3,$4)
           ON CONFLICT (league_id, session_id, person_id) DO NOTHING`,
          [league.id, session.id, personId, seed]
        );
      }
    }
    res.json({ ok: true, standings: data.rows });
  }, req, res)
);

// Reopen a finished game day. Removes its rank snapshot; matches stay so a
// score can be corrected and the night finished again. The frozen seed
// snapshot (seed_snapshots) is deliberately NOT deleted: the seed is
// captured at first finish and must keep applying on a re-finish, so a
// rating change or roster growth between finish and re-finish cannot
// move the night's table.
router.post('/admin/leagues/:id/sessions/:sid/reopen', auth.requireAdmin, (req, res) =>
  handle(async () => {
    const league = await getLeague(pool, req.params.id);
    if (!league) return res.status(404).json({ error: 'League not found.' });
    const session = await getSession(pool, league.id, req.params.sid);
    if (!session) return res.status(404).json({ error: 'Game day not found.' });
    if (isCancelled(session)) {
      return res.status(409).json({ error: 'This night is cancelled — restore it first.' });
    }
    await pool.query("UPDATE sessions SET status = 'upcoming' WHERE id = $1", [session.id]);
    await pool.query('DELETE FROM rank_snapshots WHERE session_id = $1', [session.id]);
    res.json({ ok: true });
  }, req, res)
);

// Move a game day (Admin-only). Shifts the game day and every later
// upcoming game day by the same number of days, so the season stays weekly
// after a rain-out (or anything else that comes up on the day).
// starts_at moves with the date, so the opt-in deadline (3 hours before
// game time) and the Groups/Matches reveal (at the deadline) move too —
// both are derived from starts_at in optInWindow (server/lib/league.js).
// Matches are keyed by session, so they move with the night — but opt-ins
// do NOT carry over: a player who could make the old date may not be able
// to make the new one, so the move clears every opt-in on the moved night
// and on every later night that shifts with it, and players opt in again
// for the new dates. The Admin walk-in path (Admin can opt anyone in from
// Organizer view) is unchanged, so the organizer can re-add people.
router.patch('/admin/leagues/:id/sessions/:sid/date', auth.requireAdmin, (req, res) =>
  handle(async () => {
    const league = await getLeague(pool, req.params.id);
    if (!league) return res.status(404).json({ error: 'League not found.' });
    const session = await getSession(pool, league.id, req.params.sid);
    if (!session) return res.status(404).json({ error: 'Game day not found.' });
    const status = effectiveStatus(session);
    if (status === 'cancelled') {
      return res.status(409).json({ error: 'This night is cancelled — restore it before moving it.' });
    }
    if (status === 'completed') {
      return res.status(409).json({ error: 'This game day is already finished and can\'t be moved.' });
    }
    if (status === 'in_progress') {
      // A night that started but never played (rained out) can still be
      // moved — but only while no game on it has a score.
      const matches = await getMatches(pool, session.id);
      const scored = matches.filter((m) => m.kind === 'match' && m.score1 != null).length;
      if (scored > 0) {
        return res.status(409).json({ error: 'This night already has scores and can\'t be moved.' });
      }
    }
    const gameDate = typeof req.body.gameDate === 'string' ? req.body.gameDate.trim() : '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(gameDate)) {
      return res.status(400).json({ error: 'Pick a new date.' });
    }
    const newDay = new Date(gameDate + 'T12:00:00Z');
    if (Number.isNaN(newDay.getTime())) {
      return res.status(400).json({ error: 'Pick a valid date.' });
    }
    const oldDateStr = dateOnly(session.date);
    const oldDay = new Date(oldDateStr + 'T12:00:00Z');
    const deltaDays = Math.round((newDay - oldDay) / 86400000);
    if (deltaDays === 0) {
      return res.status(400).json({ error: 'The new date is the same as the current date.' });
    }
    // Must not be in the past (today, in the league timezone, is fine).
    const todayStr = new Date().toLocaleDateString('en-CA', { timeZone: TZ });
    if (gameDate < todayStr) {
      return res.status(400).json({ error: 'The new date cannot be in the past.' });
    }
    const sessions = await getSessions(pool, league.id);
    const idx = sessions.findIndex((s) => s.id === session.id);
    const prev = idx > 0 ? sessions[idx - 1] : null;
    if (prev && gameDate <= dateOnly(prev.date)) {
      return res.status(400).json({ error: 'The new date must be after the previous game day.' });
    }
    const later = sessions.filter((s) => dateOnly(s.date) > oldDateStr);
    if (later.some((s) => s.status === 'completed')) {
      return res.status(409).json({ error: 'A later game day is already finished, so the season cannot be shifted.' });
    }
    const shift = (dateStr, days) => {
      const d = new Date(dateStr + 'T12:00:00Z');
      d.setUTCDate(d.getUTCDate() + days);
      return d.toISOString().slice(0, 10);
    };
    const weekday = (dateStr) =>
      new Date(dateStr + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: TZ, weekday: 'long' });

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      for (const s of [session, ...later]) {
        const d = shift(dateOnly(s.date), deltaDays);
        // Each night keeps its own time-of-day on the new date — a night
        // with a per-night start time (Alan, 2026-12-09) stays at that
        // time; a night on the league time keeps the league time, so this
        // is identical to the old behavior for uncustomized nights.
        await client.query(
          'UPDATE sessions SET date = $1, starts_at = $2, label = $3 WHERE id = $4',
          [d, zonedToUtc(d, timeOfDay(new Date(s.starts_at))), `${weekday(d)} Night`, s.id]
        );
      }
      // Opt-ins do not carry over to the new dates (see the comment above
      // the endpoint): clear them on the moved night and on every later
      // night that shifted with it. An earlier night keeps its opt-ins.
      await client.query(
        'DELETE FROM session_players WHERE session_id = ANY($1)',
        [[session.id, ...later.map((s) => s.id)]]
      );
      // Auto-set the announcement for the moved night (Alan, 2026-12-09):
      // the night was cancelled and moved, so the banner tells players
      // itself — the organizer doesn't set it by hand. Only the moved
      // night gets one; the later nights that shift with it keep
      // whatever they had (usually none). The kicker stays as it was on
      // this night, or the league name when there was no announcement
      // yet. Same transaction as the move, so the two can't split.
      const existingAnn = await getAnnouncement(client, session.id);
      const movedValue = movedAnnouncement(
        session.session_number,
        weekday(gameDate),
        existingAnn && existingAnn.kicker ? existingAnn.kicker : league.name,
        fmtTime(new Date(session.starts_at))
      );
      const { value: movedClean, error: movedError } = validateAnnouncement(movedValue);
      if (movedError) throw new Error('Could not set the moved-night announcement: ' + movedError);
      await saveAnnouncement(client, session.id, movedClean);
      const lastDate = shift(dateOnly(later.length ? later[later.length - 1].date : session.date), deltaDays);
      if (lastDate > dateOnly(league.stop_date)) {
        await client.query('UPDATE leagues SET stop_date = $1 WHERE id = $2', [lastDate, league.id]);
      }
      const updated = await getSessions(client, league.id);
      // Rebuild game_dates from the updated sessions (positional, week 1–8
      // by session_number) instead of shifting the old array: the old
      // map-shift kept the moved day's old date and never inserted its new
      // date. This also self-heals a stale array on the next move.
      const rebuiltDates = [...updated]
        .sort((a, b) => a.session_number - b.session_number)
        .map((s) => dateOnly(s.date));
      await client.query('UPDATE leagues SET game_dates = $1 WHERE id = $2', [rebuiltDates, league.id]);
      await client.query('COMMIT');
      const now = new Date();
      res.json({
        ok: true,
        sessions: updated.map((s) => ({
          id: s.id,
          session_number: s.session_number,
          date: dateOnly(s.date),
          starts_at: s.starts_at,
          status: effectiveStatus(s, now),
          cancelled: isCancelled(s),
          label: s.label,
          schedule_generated: Boolean(s.schedule_generated_at),
        })),
      });
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally {
      client.release();
    }
  }, req, res)
);

// Set one game day's start time (Admin-only). Only that night changes —
// the league's default time and every other night are untouched. The
// opt-in deadline (3 hours before starts_at) follows the new time, and
// the Next Game Day line and game-day page read starts_at, so the new
// time shows everywhere the night's time shows. A finished night, or a
// night with scored matches, can't change time — same lock as the move.
router.patch('/admin/leagues/:id/sessions/:sid/time', auth.requireAdmin, (req, res) =>
  handle(async () => {
    const league = await getLeague(pool, req.params.id);
    if (!league) return res.status(404).json({ error: 'League not found.' });
    const session = await getSession(pool, league.id, req.params.sid);
    if (!session) return res.status(404).json({ error: 'Game day not found.' });
    const status = effectiveStatus(session);
    if (status === 'cancelled') {
      return res.status(409).json({ error: 'This night is cancelled — restore it before changing its time.' });
    }
    if (status === 'completed') {
      return res.status(409).json({ error: 'This game day is already finished and can\'t change time.' });
    }
    if (status === 'in_progress') {
      // A night that started but never played (rained out) can still
      // change time — but only while no game on it has a score.
      const matches = await getMatches(pool, session.id);
      const scored = matches.filter((m) => m.kind === 'match' && m.score1 != null).length;
      if (scored > 0) {
        return res.status(409).json({ error: 'This night already has scores and can\'t change time.' });
      }
    }
    const time = typeof req.body.time === 'string' ? req.body.time.trim().slice(0, 5) : '';
    if (!/^\d{2}:\d{2}$/.test(time)) {
      return res.status(400).json({ error: 'Pick a time (HH:MM).' });
    }
    const [h, mi] = time.split(':').map(Number);
    if (h > 23 || mi > 59) {
      return res.status(400).json({ error: 'Pick a valid time.' });
    }
    const startsAt = zonedToUtc(dateOnly(session.date), time);
    if (startsAt <= new Date()) {
      return res.status(400).json({ error: 'That time is already past.' });
    }
    await pool.query('UPDATE sessions SET starts_at = $1 WHERE id = $2', [startsAt, session.id]);
    const updated = await getSession(pool, league.id, session.id);
    const now = new Date();
    res.json({
      ok: true,
      session: {
        id: updated.id,
        session_number: updated.session_number,
        date: dateOnly(updated.date),
        starts_at: updated.starts_at,
        status: effectiveStatus(updated, now),
        cancelled: isCancelled(updated),
        label: updated.label,
      },
    });
  }, req, res)
);

// Cancel this night (Admin-only, Alan, 2026-12-12). Closes opt-in
// server-side, stops courts auto-building, and the night never
// counts as a miss or becomes the standings basis. The announcement
// banner turns ON with cancelled wording — unless Alan already has
// it ON with his own words, which are left exactly as he wrote them.
// A finished night, or one with scored matches, cannot be cancelled.
router.post('/admin/leagues/:id/sessions/:sid/cancel', auth.requireAdmin, (req, res) =>
  handle(async () => {
    const league = await getLeague(pool, req.params.id);
    if (!league) return res.status(404).json({ error: 'League not found.' });
    const session = await getSession(pool, league.id, req.params.sid);
    if (!session) return res.status(404).json({ error: 'Game day not found.' });
    if (isCancelled(session)) {
      return res.json({ ok: true, alreadyCancelled: true, session: { id: session.id, session_number: session.session_number, status: 'cancelled', cancelled: true } });
    }
    if (session.status === 'completed') {
      return res.status(409).json({ error: 'This game day is already finished and can\'t be cancelled.' });
    }
    const matches = await getMatches(pool, session.id);
    if (matches.some((m) => m.kind === 'match' && m.score1 != null)) {
      return res.status(409).json({ error: 'This night already has scores and can\'t be cancelled.' });
    }
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('UPDATE sessions SET cancelled_at = now() WHERE id = $1', [session.id]);
      const existingAnn = await getAnnouncement(client, session.id);
      let ann = existingAnn;
      if (!existingAnn || !existingAnn.enabled) {
        const value = cancelledAnnouncement(
          session.session_number,
          weekdayName(dateOnly(session.date)),
          existingAnn && existingAnn.kicker ? existingAnn.kicker : league.name
        );
        const { value: clean, error: annError } = validateAnnouncement(value);
        if (annError) throw new Error('Could not set the cancelled announcement: ' + annError);
        ann = await saveAnnouncement(client, session.id, clean);
      }
      await client.query('COMMIT');
      res.json({
        ok: true,
        session: { id: session.id, session_number: session.session_number, status: 'cancelled', cancelled: true },
        announcement: announcementJson(ann),
      });
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally {
      client.release();
    }
  }, req, res)
);

// Restore a cancelled night (Admin-only). Opt-in reopens if the
// deadline has not passed. The announcement banner is left as-is —
// Alan turns it off in the Announcement tab when the news is old.
router.post('/admin/leagues/:id/sessions/:sid/restore', auth.requireAdmin, (req, res) =>
  handle(async () => {
    const league = await getLeague(pool, req.params.id);
    if (!league) return res.status(404).json({ error: 'League not found.' });
    const session = await getSession(pool, league.id, req.params.sid);
    if (!session) return res.status(404).json({ error: 'Game day not found.' });
    if (!isCancelled(session)) {
      return res.status(409).json({ error: 'This night is not cancelled.' });
    }
    await pool.query('UPDATE sessions SET cancelled_at = NULL WHERE id = $1', [session.id]);
    const updated = await getSession(pool, league.id, session.id);
    res.json({
      ok: true,
      session: {
        id: updated.id,
        session_number: updated.session_number,
        status: effectiveStatus(updated),
        cancelled: false,
      },
    });
  }, req, res)
);

// Save the announcement banner for one game day (Admin-only). The
// setting lives with the night (session_announcements, one row per
// session); saving with enabled=false keeps the wording so flipping it
// back on restores it. The landing page shows it when enabled.
router.post('/admin/leagues/:id/sessions/:sid/announcement', auth.requireAdmin, (req, res) =>
  handle(async () => {
    const league = await getLeague(pool, req.params.id);
    if (!league) return res.status(404).json({ error: 'League not found.' });
    const session = await getSession(pool, league.id, req.params.sid);
    if (!session) return res.status(404).json({ error: 'Game day not found.' });
    const { value, error } = validateAnnouncement(req.body || {});
    if (error) return res.status(400).json({ error });
    const saved = await saveAnnouncement(pool, session.id, value);
    res.json({ ok: true, announcement: announcementJson(saved) });
  }, req, res)
);

// Registration open/closed switch (Admin-only).
router.post('/admin/leagues/:id/settings', auth.requireAdmin, (req, res) =>
  handle(async () => {
    const league = await getLeague(pool, req.params.id);
    if (!league) return res.status(404).json({ error: 'League not found.' });
    if (req.body.registrationOpen !== undefined) {
      await pool.query(
        `INSERT INTO league_settings (league_id, registration_open) VALUES ($1,$2)
         ON CONFLICT (league_id) DO UPDATE SET registration_open = EXCLUDED.registration_open`,
        [league.id, Boolean(req.body.registrationOpen)]
      );
    }
    // Flipping the switch open is Alan's deliberate reopen — but a
    // full league or a passed close date stays closed until he also
    // raises Max players / extends the date. Report the real state.
    const regState = await loadRegistrationState(pool, league);
    res.json({ ok: true, registrationOpen: regState.open, registrationState: regState });
  }, req, res)
);

module.exports = router;
