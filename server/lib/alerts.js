'use strict';
// Admin alerts — what is new for Alan, in one place.
//   newMembers: MPA members who joined after the members "seen" marker.
//   regsWaiting: league sign-ups waiting in Registrations (pending /
//     confirmed, not yet on a roster, and NOT moved to the Members tab).
//   membersWaiting: members with a sign-up waiting past a full league
//     (those live on the Members tab instead).
//   rrNew: Round Robin sign-ups after the rr "seen" marker — teams joined
//     through the app (person1_id set; hand-added name-only teams keep
//     NULL there and never count) plus solo sign-ups plus rotating-night
//     players joined through the app (person_id set).
//   total: the sum — the number on the red dot on the header ADMIN tab.
// The waiting rows come from ONE query (getWaitingRows), shared by the
// GET /api/admin/registrations/waiting endpoint and the alerts endpoint,
// so the two can never disagree about who is waiting. The counts are
// derived from those rows by pure functions (alertCountsFrom), so the
// standalone suite can test them without a database.
const SEEN_KINDS = ['members', 'rr'];

// The waiting-sign-ups query, verbatim from the original
// GET /api/admin/registrations/waiting endpoint: pending/confirmed rows
// for live leagues, excluding anyone already on that league's roster.
// league_full is attached per row, as the endpoint always has.
async function getWaitingRows(pool) {
  const { rows } = await pool.query(
    `SELECT r.*, l.name AS league_name, l.max_players,
            (SELECT COUNT(*)::int FROM player_leagues pl WHERE pl.league_id = r.league_id) AS roster_count
       FROM registrations r JOIN leagues l ON l.id = r.league_id
      WHERE r.status IN ('pending','confirmed') AND l.deleted_at IS NULL
        AND NOT EXISTS (SELECT 1 FROM player_leagues pl
                         WHERE pl.league_id = r.league_id AND pl.person_id = r.person_id)
      ORDER BY r.created_at ASC`
  );
  return rows.map((r) => ({ ...r, league_full: r.roster_count >= r.max_players }));
}

// Server mirror of the client isMemberPerson (public/app.js): same person
// by person_id, or same name case-insensitively.
function isMemberPersonServer(reg, member) {
  if (!reg || !member) return false;
  if (reg.person_id != null && member.person_id != null && reg.person_id === member.person_id) return true;
  return String(reg.name || '').toLowerCase() === String(member.name || '').toLowerCase();
}

// Pure derivation of the two waiting counts from waiting rows + members.
// moved = over-cap rows for a member (those live on Members, not in
// Registrations). regsWaiting = waiting rows that are NOT moved.
// membersWaiting = distinct members with at least one moved row.
function waitingCounts(waitingRows, members) {
  const rows = waitingRows || [];
  const mems = members || [];
  const moved = rows.filter((r) => r.league_full && mems.some((m) => isMemberPersonServer(r, m)));
  const regsWaiting = rows.filter((r) => !(r.league_full && mems.some((m) => isMemberPersonServer(r, m)))).length;
  const membersWaiting = mems.filter((m) => moved.some((r) => isMemberPersonServer(r, m))).length;
  return { regsWaiting, membersWaiting };
}

// Pure assembly of the alerts payload from its parts. total is the sum.
// The seen timestamps ride along so the client can tag the exact rows
// that are new (Members list rows, RR sign-up rows) — the same "unseen"
// set the counts are computed from.
function alertCountsFrom({ waitingRows, members, newMembers, rrNew, membersSeenAt, rrSeenAt }) {
  const { regsWaiting, membersWaiting } = waitingCounts(waitingRows, members);
  const n = newMembers || 0;
  const rr = rrNew || 0;
  return {
    newMembers: n,
    regsWaiting,
    membersWaiting,
    rrNew: rr,
    total: n + regsWaiting + membersWaiting + rr,
    membersSeenAt: membersSeenAt ? new Date(membersSeenAt).toISOString() : null,
    rrSeenAt: rrSeenAt ? new Date(rrSeenAt).toISOString() : null,
  };
}

// Is this member new — joined after the members seen marker? Null marker
// means nothing is new (same rule the server count uses).
function isNewMember(member, membersSeenAt) {
  if (!member || !membersSeenAt || !member.joined_at) return false;
  return new Date(member.joined_at).getTime() > new Date(membersSeenAt).getTime();
}

// Is this RR sign-up new — created after the rr seen marker? Same rule
// as the count: teams joined through the app carry person1_id (hand-added
// name-only teams keep it NULL and are Alan's own doing, never "new");
// solos and rotating players always carry person_id (only self-join
// creates them with a person attached).
function isNewRrSignup(row, rrSeenAt) {
  if (!row || !rrSeenAt || !row.created_at) return false;
  if (new Date(row.created_at).getTime() <= new Date(rrSeenAt).getTime()) return false;
  if ('person1_id' in row) return row.person1_id != null;
  return row.person_id != null;
}

// ---- Seen markers (admin_seen table, migration 027) ----
// One shared marker per kind — Alan is the only admin. A missing marker
// means "nothing is new": the migration seeds both to now(), so joins
// from before this feature went live never light the badge. A marker is
// NEVER initialized to the beginning of time — if the row is missing
// for any reason, the first read creates it at now(), so only joins
// after that moment count. (Marvin Powell, who joined Nov 22 and was
// only discovered Dec 4, sits before the marker and is not "new".)
async function getSeenAt(pool, kind) {
  const { rows } = await pool.query('SELECT seen_at FROM admin_seen WHERE kind = $1', [kind]);
  return rows.length ? rows[0].seen_at : null;
}

// First read for a kind with no row yet: create the marker at now().
// Race-safe — ON CONFLICT DO NOTHING, and the loser's re-read picks up
// the winner's row. Returns the marker in effect.
async function ensureSeenAt(pool, kind) {
  const existing = await getSeenAt(pool, kind);
  if (existing) return existing;
  const { rows } = await pool.query(
    `INSERT INTO admin_seen (kind, seen_at) VALUES ($1, now())
     ON CONFLICT (kind) DO NOTHING
     RETURNING seen_at`,
    [kind]
  );
  if (rows.length) return rows[0].seen_at;
  return getSeenAt(pool, kind);
}

async function markSeen(pool, kind) {
  if (!SEEN_KINDS.includes(kind)) throw new Error("kind must be 'members' or 'rr'");
  const { rows } = await pool.query(
    `INSERT INTO admin_seen (kind, seen_at) VALUES ($1, now())
     ON CONFLICT (kind) DO UPDATE SET seen_at = now()
     RETURNING seen_at`,
    [kind]
  );
  return rows[0].seen_at;
}

// ---- Full alerts payload (DB) ----
// ensureSeenAt on both kinds: a missing marker is created at now() on
// first read, so the counts below can never see a null marker — and
// never count the whole history as new.
async function computeAlertCounts(pool) {
  const membersSeenAt = await ensureSeenAt(pool, 'members');
  let newMembers = 0;
  if (membersSeenAt) {
    const { rows } = await pool.query(
      'SELECT COUNT(*)::int AS n FROM members WHERE joined_at > $1',
      [membersSeenAt]
    );
    newMembers = rows[0].n;
  }
  const rrSeenAt = await ensureSeenAt(pool, 'rr');
  let rrNew = 0;
  if (rrSeenAt) {
    const [{ rows: teamRows }, { rows: soloRows }, { rows: rotRows }] = await Promise.all([
      pool.query(
        'SELECT COUNT(*)::int AS n FROM rr_teams WHERE person1_id IS NOT NULL AND created_at > $1',
        [rrSeenAt]
      ),
      pool.query('SELECT COUNT(*)::int AS n FROM rr_solos WHERE created_at > $1', [rrSeenAt]),
      pool.query(
        'SELECT COUNT(*)::int AS n FROM rr_rot_players WHERE person_id IS NOT NULL AND created_at > $1',
        [rrSeenAt]
      ),
    ]);
    rrNew = teamRows[0].n + soloRows[0].n + rotRows[0].n;
  }
  const waitingRows = await getWaitingRows(pool);
  const { rows: members } = await pool.query('SELECT person_id, name FROM members');
  return alertCountsFrom({ waitingRows, members, newMembers, rrNew, membersSeenAt, rrSeenAt });
}

module.exports = {
  SEEN_KINDS,
  getWaitingRows,
  isMemberPersonServer,
  waitingCounts,
  alertCountsFrom,
  isNewMember,
  isNewRrSignup,
  getSeenAt,
  ensureSeenAt,
  markSeen,
  computeAlertCounts,
};
