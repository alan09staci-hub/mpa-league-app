'use strict';
// Starting rank — manual newcomer placement (Alan, 2026-12-04): Alan
// sets where each newcomer starts instead of the bottom, so a strong
// new player does not play their first night with beginners. Also
// covers Previous rank display (Alan, 2026-12-11): a hand-typed
// number that only fills the Previous column (Jezer Reyes showed a
// dash) and never moves the player — see test-standings.js (q) for
// the assignment invariance; here the endpoint, validation, finish
// consumption, auth, migration, and Admin controls are pinned.
//
//   start_rank on player_leagues, threaded into Previous (start_rank >
//   snapshot > frozen seed > null), so a set placement moves ANY
//   rostered player — not just a newcomer — and their cap window
//   anchors there and court assignment follows it for the next night.
//   The finish endpoint clears start_rank once the player has a
//   snapshot in the finished session, so the earned rank takes over;
//   a player who joins the roster after the night keeps their placement.
//
// Stubs ../db + ../lib/auth before the routers load, then exercises the
// real endpoints against an in-memory pool, and pins the client
// controls in app.js.
// Run: node scripts/test-start-rank.js
const assert = require('assert');
const express = require('express');
const fs = require('fs');

// ---- in-memory state -------------------------------------------------------
const people = [
  { id: 1, name: 'Alan Cortez', dupr_id: '7D6WR0', dupr_rating: 3.608, dupr_profile_url: null, phone_type: null },
  { id: 2, name: 'Kari Neal', dupr_id: 'MEDK5G', dupr_rating: 3.9, dupr_profile_url: null, phone_type: null },
  { id: 20, name: 'New Nell', dupr_id: 'NN1234', dupr_rating: 3.6, dupr_profile_url: null, phone_type: null },
  { id: 21, name: 'Strong Sam', dupr_id: 'SS1234', dupr_rating: 4.5, dupr_profile_url: null, phone_type: null },
  { id: 22, name: 'Third Tess', dupr_id: 'TT1234', dupr_rating: 3.2, dupr_profile_url: null, phone_type: null },
  { id: 23, name: 'Fourth Fran', dupr_id: 'FF1234', dupr_rating: 2.8, dupr_profile_url: null, phone_type: null },
  { id: 24, name: 'Fifth Finn', dupr_id: 'FF5678', dupr_rating: 3.0, dupr_profile_url: null, phone_type: null },
];
const members = [
  { id: 1, person_id: 1, name: 'Alan Cortez', dupr_id: '7D6WR0', dupr_rating: 3.608 },
  { id: 20, person_id: 20, name: 'New Nell', dupr_id: 'NN1234', dupr_rating: 3.6 },
  { id: 21, person_id: 21, name: 'Strong Sam', dupr_id: 'SS1234', dupr_rating: 4.5 },
  { id: 22, person_id: 22, name: 'Third Tess', dupr_id: 'TT1234', dupr_rating: 3.2 },
  { id: 23, person_id: 23, name: 'Fourth Fran', dupr_id: 'FF1234', dupr_rating: 2.8 },
];
const leagues = new Map([
  [5, { id: 5, name: 'Test League', skill: 'Open', max_players: 36, deleted_at: null }],
]);
// League 5 starts 2/36.
const playerLeagues = [
  { person_id: 1, league_id: 5, fee_waived: false, start_rank: null, previous_rank_display: null },
  { person_id: 2, league_id: 5, fee_waived: false, start_rank: null, previous_rank_display: null },
];
// One game day (Session 9) and the snapshot tables the finish endpoint
// writes, for the clear-on-finish coverage below.
const sessions = [
  { id: 9, league_id: 5, session_number: 1, date: '2026-12-03', starts_at: '2026-12-03T23:30:00Z', status: 'upcoming', auto_filled: false },
];
const rankSnapshots = [];
const seedSnapshots = [];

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

    if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') return { rows: [], rowCount: 0 };
    if (sql === 'SELECT * FROM leagues WHERE id = $1 AND deleted_at IS NULL') {
      const l = leagues.get(+params[0]);
      return { rows: l ? [l] : [], rowCount: l ? 1 : 0 };
    }
    if (sql === 'SELECT * FROM people WHERE id = $1') {
      const found = people.find((p) => p.id === +params[0]);
      return { rows: found ? [found] : [], rowCount: found ? 1 : 0 };
    }
    if (sql === 'SELECT * FROM members WHERE id = $1') {
      const found = members.find((m) => m.id === +params[0]);
      return { rows: found ? [found] : [], rowCount: found ? 1 : 0 };
    }
    if (sql === 'SELECT registration_open FROM league_settings WHERE league_id = $1') {
      return { rows: [{ registration_open: true }], rowCount: 1 };
    }
    if (sql === 'SELECT 1 FROM player_leagues WHERE league_id = $1 AND person_id = $2') {
      const found = playerLeagues.filter((x) => x.league_id === +params[0] && x.person_id === +params[1]);
      return { rows: found, rowCount: found.length };
    }
    if (sql === 'SELECT COUNT(*)::int AS n FROM player_leagues WHERE league_id = $1') {
      const n = playerLeagues.filter((x) => x.league_id === +params[0]).length;
      return { rows: [{ n }], rowCount: 1 };
    }
    if (sql === 'INSERT INTO player_leagues (person_id, league_id, joined_at, start_rank) VALUES ($1,$2, COALESCE($3, now()), $4) ON CONFLICT (person_id, league_id) DO NOTHING RETURNING *') {
      const found = playerLeagues.find((x) => x.person_id === +params[0] && x.league_id === +params[1]);
      if (found) return { rows: [], rowCount: 0 };
      const row = { person_id: +params[0], league_id: +params[1], fee_waived: false, start_rank: params[3], previous_rank_display: null };
      playerLeagues.push(row);
      return { rows: [row], rowCount: 1 };
    }
    if (sql === 'INSERT INTO player_leagues (person_id, league_id, fee_waived, start_rank) VALUES ($1,$2,FALSE,$3) ON CONFLICT (person_id, league_id) DO NOTHING') {
      const found = playerLeagues.find((x) => x.person_id === +params[0] && x.league_id === +params[1]);
      if (found) return { rows: [], rowCount: 0 };
      playerLeagues.push({ person_id: +params[0], league_id: +params[1], fee_waived: false, start_rank: params[2], previous_rank_display: null });
      return { rows: [], rowCount: 1 };
    }
    if (sql === 'UPDATE player_leagues SET start_rank = $1 WHERE league_id = $2 AND person_id = $3') {
      const row = playerLeagues.find((x) => x.league_id === +params[1] && x.person_id === +params[2]);
      if (row) row.start_rank = params[0];
      return { rows: [], rowCount: row ? 1 : 0 };
    }
    if (sql === 'UPDATE player_leagues SET previous_rank_display = $1 WHERE league_id = $2 AND person_id = $3') {
      const row = playerLeagues.find((x) => x.league_id === +params[1] && x.person_id === +params[2]);
      if (row) row.previous_rank_display = params[0];
      return { rows: [], rowCount: row ? 1 : 0 };
    }
    if (sql === 'SELECT * FROM sessions WHERE id = $1 AND league_id = $2') {
      const found = sessions.find((s) => s.id === +params[0] && s.league_id === +params[1]);
      return { rows: found ? [found] : [], rowCount: found ? 1 : 0 };
    }
    if (sql === 'SELECT * FROM sessions WHERE league_id = $1 ORDER BY date ASC, session_number ASC') {
      const rows = sessions.filter((s) => s.league_id === +params[0]);
      return { rows, rowCount: rows.length };
    }
    if (sql === 'SELECT * FROM matches WHERE session_id = $1 ORDER BY court ASC, round ASC, id ASC') {
      return { rows: [], rowCount: 0 };
    }
    if (sql === "UPDATE sessions SET status = 'completed' WHERE id = $1") {
      const found = sessions.find((s) => s.id === +params[0]);
      if (found) found.status = 'completed';
      return { rows: [], rowCount: found ? 1 : 0 };
    }
    if (sql === 'SELECT sp.person_id, sp.opted_in_at, p.name, p.dupr_id, p.dupr_rating FROM session_players sp JOIN people p ON p.id = sp.person_id WHERE sp.session_id = $1 AND sp.opted_in = TRUE ORDER BY p.name ASC') {
      const rows = playerLeagues
        .filter((x) => x.league_id === 5)
        .map((x) => {
          const p = people.find((pp) => pp.id === x.person_id) || {};
          return { person_id: x.person_id, opted_in_at: new Date('2026-12-03T20:00:00Z'), name: p.name, dupr_id: p.dupr_id, dupr_rating: p.dupr_rating };
        })
        .sort((a, b) => a.name.localeCompare(b.name));
      return { rows, rowCount: rows.length };
    }
    if (sql === 'SELECT pl.person_id, pl.joined_at, pl.admin_penalty, pl.fee_waived, pl.start_rank, pl.previous_rank_display, p.name, p.dupr_id, p.dupr_rating, p.dupr_profile_url, p.phone_type FROM player_leagues pl JOIN people p ON p.id = pl.person_id WHERE pl.league_id = $1 ORDER BY p.name ASC') {
      const rows = playerLeagues
        .filter((x) => x.league_id === +params[0])
        .map((x) => {
          const p = people.find((pp) => pp.id === x.person_id) || {};
          return { person_id: x.person_id, joined_at: new Date('2026-11-01'), admin_penalty: 0, fee_waived: x.fee_waived, start_rank: x.start_rank, previous_rank_display: x.previous_rank_display ?? null, name: p.name, dupr_id: p.dupr_id, dupr_rating: p.dupr_rating, dupr_profile_url: p.dupr_profile_url || null, phone_type: p.phone_type || null };
        })
        .sort((a, b) => a.name.localeCompare(b.name));
      return { rows, rowCount: rows.length };
    }
    if (sql === 'SELECT person_id, rank FROM rank_snapshots WHERE session_id = $1') {
      const rows = rankSnapshots.filter((s) => s.session_id === +params[0]);
      return { rows, rowCount: rows.length };
    }
    if (sql === 'SELECT person_id, seed_rank FROM seed_snapshots WHERE league_id = $1 AND session_id = $2') {
      const rows = seedSnapshots.filter((s) => s.league_id === +params[0] && s.session_id === +params[1]);
      return { rows, rowCount: rows.length };
    }
    if (sql === 'INSERT INTO rank_snapshots (league_id, session_id, person_id, rank, ep_diff) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (league_id, session_id, person_id) DO UPDATE SET rank = EXCLUDED.rank, ep_diff = EXCLUDED.ep_diff') {
      const found = rankSnapshots.find((s) => s.league_id === +params[0] && s.session_id === +params[1] && s.person_id === +params[2]);
      if (found) { found.rank = params[3]; found.ep_diff = params[4]; }
      else rankSnapshots.push({ league_id: +params[0], session_id: +params[1], person_id: +params[2], rank: params[3], ep_diff: params[4] });
      return { rows: [], rowCount: 1 };
    }
    if (sql === 'INSERT INTO seed_snapshots (league_id, session_id, person_id, seed_rank) VALUES ($1,$2,$3,$4) ON CONFLICT (league_id, session_id, person_id) DO NOTHING') {
      const found = seedSnapshots.find((s) => s.league_id === +params[0] && s.session_id === +params[1] && s.person_id === +params[2]);
      if (!found) seedSnapshots.push({ league_id: +params[0], session_id: +params[1], person_id: +params[2], seed_rank: params[3] });
      return { rows: [], rowCount: found ? 0 : 1 };
    }
    if (sql === 'UPDATE player_leagues SET start_rank = NULL WHERE league_id = $1 AND start_rank IS NOT NULL AND person_id IN (SELECT person_id FROM rank_snapshots WHERE league_id = $1 AND session_id = $2)') {
      const snapIds = new Set(rankSnapshots.filter((s) => s.league_id === +params[0] && s.session_id === +params[1]).map((s) => s.person_id));
      let n = 0;
      for (const row of playerLeagues) {
        if (row.league_id === +params[0] && row.start_rank != null && snapIds.has(row.person_id)) {
          row.start_rank = null;
          n++;
        }
      }
      return { rows: [], rowCount: n };
    }
    if (sql === 'UPDATE player_leagues SET previous_rank_display = NULL WHERE league_id = $1 AND previous_rank_display IS NOT NULL AND person_id IN (SELECT person_id FROM rank_snapshots WHERE league_id = $1 AND session_id = $2)') {
      const snapIds = new Set(rankSnapshots.filter((s) => s.league_id === +params[0] && s.session_id === +params[1]).map((s) => s.person_id));
      let n = 0;
      for (const row of playerLeagues) {
        if (row.league_id === +params[0] && row.previous_rank_display != null && snapIds.has(row.person_id)) {
          row.previous_rank_display = null;
          n++;
        }
      }
      return { rows: [], rowCount: n };
    }
    throw new Error('unhandled SQL in stub pool: ' + sql);
  },
  async connect() {
    return { query: (t, p) => pool.query(t, p), release: () => {} };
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
app.use('/api', require('../server/routes/api'));
app.use('/api', require('../server/routes/people'));
const { parseStartRank, parsePreviousRankDisplay } = require('../server/lib/league');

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
const plRow = (personId, leagueId = 5) =>
  playerLeagues.find((x) => x.person_id === personId && x.league_id === leagueId);
const rosterOf = (leagueId) => playerLeagues.filter((x) => x.league_id === leagueId).length;
function throws400(fn, label) {
  count++;
  try {
    fn();
  } catch (e) {
    assert.strictEqual(e.status, 400, `${label}: want status 400, got ${e.status} (${e.message})`);
    return;
  }
  assert.fail(`${label}: want a 400 throw, got none`);
}

(async () => {
  server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.on('listening', r));

  // --- parseStartRank: pure validation --------------------------------------
  check(parseStartRank(undefined, 10).provided === false, 'absent startRank is not provided');
  check(parseStartRank(null, 10).value === null, 'null startRank clears to null');
  check(parseStartRank('', 10).value === null, 'blank startRank clears to null');
  check(parseStartRank(3, 10).value === 3, 'integer startRank passes through');
  check(parseStartRank('3', 10).value === 3, 'string "3" coerces to 3');
  check(parseStartRank(10, 10).value === 10, 'startRank equal to the roster size is allowed');
  throws400(() => parseStartRank(0, 10), 'startRank 0 is rejected');
  throws400(() => parseStartRank(-1, 10), 'negative startRank is rejected');
  throws400(() => parseStartRank(2.5, 10), 'fractional startRank is rejected');
  throws400(() => parseStartRank('abc', 10), 'non-numeric startRank is rejected');
  throws400(() => parseStartRank(11, 10), 'startRank past the roster size is rejected');
  throws400(() => parseStartRank(NaN, 10), 'NaN startRank is rejected');
  check(parsePreviousRankDisplay(undefined, 10).provided === false, 'absent previousRankDisplay is not provided');
  check(parsePreviousRankDisplay(null, 10).value === null, 'null previousRankDisplay clears to null');
  check(parsePreviousRankDisplay('', 10).value === null, 'blank previousRankDisplay clears to null');
  check(parsePreviousRankDisplay(39, 64).value === 39, 'integer previousRankDisplay passes through');
  check(parsePreviousRankDisplay('39', 64).value === 39, 'string "39" previousRankDisplay coerces to 39');
  check(parsePreviousRankDisplay(64, 64).value === 64, 'previousRankDisplay equal to the roster size is allowed');
  throws400(() => parsePreviousRankDisplay(0, 64), 'previousRankDisplay 0 is rejected');
  throws400(() => parsePreviousRankDisplay(-1, 64), 'negative previousRankDisplay is rejected');
  throws400(() => parsePreviousRankDisplay(2.5, 64), 'fractional previousRankDisplay is rejected');
  throws400(() => parsePreviousRankDisplay('abc', 64), 'non-numeric previousRankDisplay is rejected');
  throws400(() => parsePreviousRankDisplay(65, 64), 'previousRankDisplay past the roster size is rejected');
  throws400(() => parsePreviousRankDisplay(NaN, 64), 'NaN previousRankDisplay is rejected');

  // --- Admin Players add with a starting rank --------------------------------
  let r = await req('POST', '/api/admin/leagues/5/players', { personId: 20, startRank: 2 });
  check(r.status === 201, 'Players add with startRank 2 is 201, got ' + r.status + ' ' + JSON.stringify(r.body));
  check(plRow(20).start_rank === 2, 'roster row stores start_rank 2, got ' + JSON.stringify(plRow(20)));

  // --- Admin Players add: bad starting ranks are rejected, nothing added -----
  for (const bad of [0, -1, 2.5, 'abc', 99]) {
    const before = rosterOf(5);
    r = await req('POST', '/api/admin/leagues/5/players', { personId: 21, startRank: bad });
    check(r.status === 400, `Players add with startRank ${JSON.stringify(bad)} is 400, got ` + r.status + ' ' + JSON.stringify(r.body));
    check(rosterOf(5) === before, `rejected startRank ${JSON.stringify(bad)} adds nobody`);
    check(!plRow(21), `rejected startRank ${JSON.stringify(bad)} leaves no row for Strong Sam`);
  }

  // --- Admin Players add without a starting rank: bottom (null) --------------
  r = await req('POST', '/api/admin/leagues/5/players', { personId: 21 });
  check(r.status === 201, 'Players add without startRank is 201, got ' + r.status + ' ' + JSON.stringify(r.body));
  check(plRow(21).start_rank === null, 'no startRank stores null, got ' + JSON.stringify(plRow(21)));

  // --- PATCH: set, clear, reject ----------------------------------------------
  r = await req('PATCH', '/api/admin/leagues/5/players/20', { startRank: 3 });
  check(r.status === 200, 'PATCH startRank 3 is 200, got ' + r.status + ' ' + JSON.stringify(r.body));
  check(plRow(20).start_rank === 3, 'PATCH stores start_rank 3, got ' + JSON.stringify(plRow(20)));
  r = await req('PATCH', '/api/admin/leagues/5/players/20', { startRank: null });
  check(r.status === 200, 'PATCH startRank null is 200, got ' + r.status + ' ' + JSON.stringify(r.body));
  check(plRow(20).start_rank === null, 'PATCH null clears start_rank, got ' + JSON.stringify(plRow(20)));
  for (const bad of [0, -2, 1.5, 99]) {
    r = await req('PATCH', '/api/admin/leagues/5/players/20', { startRank: bad });
    check(r.status === 400, `PATCH startRank ${JSON.stringify(bad)} is 400, got ` + r.status + ' ' + JSON.stringify(r.body));
    check(plRow(20).start_rank === null, `rejected PATCH startRank ${JSON.stringify(bad)} leaves the row alone`);
  }

  // --- PATCH Previous rank display: set, clear, reject ------------------------
  // Display only: setting it must not touch start_rank (placement).
  r = await req('PATCH', '/api/admin/leagues/5/players/20', { previousRankDisplay: 3 });
  check(r.status === 200, 'PATCH previousRankDisplay 3 is 200, got ' + r.status + ' ' + JSON.stringify(r.body));
  check(plRow(20).previous_rank_display === 3, 'PATCH stores previous_rank_display 3, got ' + JSON.stringify(plRow(20)));
  check(plRow(20).start_rank === null, 'PATCH previousRankDisplay leaves start_rank alone');
  r = await req('PATCH', '/api/admin/leagues/5/players/20', { previousRankDisplay: null });
  check(r.status === 200, 'PATCH previousRankDisplay null is 200, got ' + r.status + ' ' + JSON.stringify(r.body));
  check(plRow(20).previous_rank_display === null, 'PATCH null clears previous_rank_display, got ' + JSON.stringify(plRow(20)));
  r = await req('PATCH', '/api/admin/leagues/5/players/20', { previousRankDisplay: '' });
  check(r.status === 200 && plRow(20).previous_rank_display === null,
    'PATCH blank previousRankDisplay clears to null, got ' + r.status + ' ' + JSON.stringify(plRow(20)));
  for (const bad of [0, -2, 1.5, 99]) {
    r = await req('PATCH', '/api/admin/leagues/5/players/20', { previousRankDisplay: bad });
    check(r.status === 400, `PATCH previousRankDisplay ${JSON.stringify(bad)} is 400, got ` + r.status + ' ' + JSON.stringify(r.body));
    check(plRow(20).previous_rank_display === null, `rejected PATCH previousRankDisplay ${JSON.stringify(bad)} leaves the row alone`);
  }

  // --- Members-page override add with a starting rank --------------------------
  r = await req('POST', '/api/admin/members/22/leagues', { leagueId: 5, startRank: 2 });
  check(r.status === 201, 'Members override add with startRank 2 is 201, got ' + r.status + ' ' + JSON.stringify(r.body));
  check(plRow(22).start_rank === 2, 'override row stores start_rank 2, got ' + JSON.stringify(plRow(22)));
  r = await req('POST', '/api/admin/members/23/leagues', { leagueId: 5 });
  check(r.status === 201, 'Members override add without startRank is 201, got ' + r.status + ' ' + JSON.stringify(r.body));
  check(plRow(23).start_rank === null, 'override without startRank stores null, got ' + JSON.stringify(plRow(23)));
  r = await req('POST', '/api/admin/members/23/leagues', { leagueId: 5, startRank: 0 });
  check(r.status === 409, 'override add for an already-rostered person is 409 (duplicate guard runs first), got ' + r.status);

  // --- Finish consumes a placement; a later join keeps theirs --------------
  // Tess's placement is cleared first so her seed rank applies (her
  // start_rank 2 would collide with Kari's seed rank 2), and Nell is
  // placed at 4 — her seed rank, so no window collides. The roster is
  // six, all opted in, so maxMove is 1 and the table has an identity
  // matching; the finish must still write every snapshot row.
  r = await req('PATCH', '/api/admin/leagues/5/players/22', { startRank: null });
  check(r.status === 200, 'PATCH clears Tess startRank before finish, got ' + r.status + ' ' + JSON.stringify(r.body));
  check(plRow(22).start_rank === null, 'Tess start_rank cleared before finish');
  r = await req('PATCH', '/api/admin/leagues/5/players/20', { startRank: 4 });
  check(r.status === 200, 'PATCH sets Nell startRank 4 before finish, got ' + r.status + ' ' + JSON.stringify(r.body));
  check(plRow(20).start_rank === 4, 'Nell start_rank 4 stored before finish, got ' + JSON.stringify(plRow(20)));
  r = await req('PATCH', '/api/admin/leagues/5/players/20', { previousRankDisplay: 6 });
  check(r.status === 200, 'PATCH sets Nell previousRankDisplay 6 before finish, got ' + r.status + ' ' + JSON.stringify(r.body));
  check(plRow(20).previous_rank_display === 6, 'Nell previous_rank_display 6 stored before finish, got ' + JSON.stringify(plRow(20)));
  r = await req('POST', '/api/admin/leagues/5/sessions/9/finish', {});
  check(r.status === 200, 'finish is 200, got ' + r.status + ' ' + JSON.stringify(r.body));
  check(rankSnapshots.filter((s) => s.league_id === 5 && s.session_id === 9).length === 6,
    'finish writes a snapshot row per roster player, got ' + JSON.stringify(rankSnapshots));
  check(plRow(20).start_rank === null,
    'finish clears start_rank for a player with a snapshot in the finished session, got ' + JSON.stringify(plRow(20)));
  check(plRow(20).previous_rank_display === null,
    'finish clears previous_rank_display for a player with a snapshot in the finished session, got ' + JSON.stringify(plRow(20)));
  // A player who joins the roster AFTER the night keeps their placement:
  // Fifth Finn joins with start_rank 2 and has no snapshot in session 9.
  r = await req('POST', '/api/admin/leagues/5/players', { personId: 24, startRank: 2 });
  check(r.status === 201, 'post-night Players add with startRank 2 is 201, got ' + r.status + ' ' + JSON.stringify(r.body));
  check(plRow(24).start_rank === 2,
    'a post-night join keeps start_rank (no snapshot in the finished session), got ' + JSON.stringify(plRow(24)));
  r = await req('PATCH', '/api/admin/leagues/5/players/24', { previousRankDisplay: 2 });
  check(r.status === 200, 'PATCH sets post-night Finn previousRankDisplay 2, got ' + r.status + ' ' + JSON.stringify(r.body));
  check(plRow(24).previous_rank_display === 2,
    'a post-night join keeps previous_rank_display until a finish snapshots them, got ' + JSON.stringify(plRow(24)));
  server.close();

  // --- server: non-admin is 401 ----------------------------------------------
  require.cache[authPath] = {
    exports: {
      ...realAuth,
      requireAdmin: (req, res, next) => res.status(401).json({ error: 'Admin sign-in required.' }),
      isAdmin: async () => false,
    },
  };
  delete require.cache[require.resolve('../server/routes/api')];
  delete require.cache[require.resolve('../server/routes/people')];
  const app2 = express();
  app2.use(express.json());
  app2.use('/api', require('../server/routes/api'));
  app2.use('/api', require('../server/routes/people'));
  const server2 = app2.listen(0, '127.0.0.1');
  await new Promise((r2) => server2.on('listening', r2));
  server = server2;
  r = await req('PATCH', '/api/admin/leagues/5/players/20', { startRank: 1 });
  check(r.status === 401, 'non-admin PATCH startRank is 401, got ' + r.status);
  check(plRow(20).start_rank === null, 'rejected non-admin PATCH changes nothing');
  r = await req('PATCH', '/api/admin/leagues/5/players/24', { previousRankDisplay: 1 });
  check(r.status === 401, 'non-admin PATCH previousRankDisplay is 401, got ' + r.status);
  check(plRow(24).previous_rank_display === 2, 'rejected non-admin PATCH previousRankDisplay changes nothing');
  r = await req('POST', '/api/admin/leagues/5/players', { personId: 21, startRank: 1 });
  check(r.status === 401, 'non-admin Players add is 401, got ' + r.status);
  r = await req('POST', '/api/admin/members/22/leagues', { leagueId: 5, startRank: 1 });
  check(r.status === 401, 'non-admin Members override add is 401, got ' + r.status);
  server2.close();

  // --- server: the routes and migration pin the feature -------------------------
  const apiJs = fs.readFileSync(require.resolve('../server/routes/api.js'), 'utf8');
  check(apiJs.includes("router.post('/admin/leagues/:id/players', auth.requireAdmin"),
    'POST /admin/leagues/:id/players is Admin-only');
  check(apiJs.includes("router.patch('/admin/leagues/:id/players/:personId', auth.requireAdmin"),
    'PATCH /admin/leagues/:id/players/:personId is Admin-only');
  check(apiJs.includes('parseStartRank(req.body.startRank, count + 1)'),
    'Players add validates startRank against the roster size after the add');
  check(apiJs.includes('parseStartRank(req.body.startRank, count)'),
    'PATCH validates startRank against the current roster size');
  check(apiJs.includes('UPDATE player_leagues SET start_rank = $1 WHERE league_id = $2 AND person_id = $3'),
    'PATCH writes start_rank');
  check(apiJs.includes('parsePreviousRankDisplay(req.body.previousRankDisplay, count)'),
    'PATCH validates previousRankDisplay against the current roster size');
  check(apiJs.includes('UPDATE player_leagues SET previous_rank_display = $1 WHERE league_id = $2 AND person_id = $3'),
    'PATCH writes previous_rank_display');
  check(apiJs.includes('UPDATE player_leagues SET previous_rank_display = NULL WHERE league_id = $1'),
    'finish clears previous_rank_display for players with a snapshot in the finished session');
  const peopleJs = fs.readFileSync(require.resolve('../server/routes/people.js'), 'utf8');
  check(peopleJs.includes("router.post('/admin/members/:memberId/leagues', auth.requireAdmin"),
    'POST /admin/members/:memberId/leagues is Admin-only');
  check(peopleJs.includes('parseStartRank(req.body.startRank, count + 1)'),
    'Members override add validates startRank');
  check((peopleJs.match(/INSERT INTO player_leagues \(person_id, league_id, fee_waived\)/g) || []).length === 1,
    'only the Registrations status-add insert is left without start_rank (no form there)');
  const leagueJs = fs.readFileSync(require.resolve('../server/lib/league.js'), 'utf8');
  check(leagueJs.includes('pl.start_rank'), 'getRoster selects start_rank');
  check(leagueJs.includes('start_rank: r.start_rank == null ? null : Number(r.start_rank)'),
    'loadStandingsData threads start_rank into the standings roster');
  check(leagueJs.includes('pl.previous_rank_display'), 'getRoster selects previous_rank_display');
  check(leagueJs.includes('previous_rank_display:') && leagueJs.includes('Number(r.previous_rank_display)'),
    'loadStandingsData threads previous_rank_display into the standings roster');
  const standingsJs = fs.readFileSync(require.resolve('../server/lib/standings.js'), 'utf8');
  check(standingsJs.includes('if (p.start_rank != null) return p.start_rank;'),
    'previousOf checks start_rank first — a set placement moves any rostered player');
  check(apiJs.includes('UPDATE player_leagues SET start_rank = NULL WHERE league_id = $1'),
    'finish clears start_rank for players with a snapshot in the finished session');
  check(fs.existsSync(require.resolve('../server/migrations/026_start_rank.sql')),
    'migration 026 exists');
  check(fs.readFileSync(require.resolve('../server/migrations/026_start_rank.sql'), 'utf8')
    .includes('ADD COLUMN IF NOT EXISTS start_rank INTEGER'),
    'migration 026 adds the start_rank column');
  check(fs.existsSync(require.resolve('../server/migrations/032_previous_rank_display.sql')),
    'migration 032 exists');
  check(fs.readFileSync(require.resolve('../server/migrations/032_previous_rank_display.sql'), 'utf8')
    .includes('ADD COLUMN IF NOT EXISTS previous_rank_display INTEGER'),
    'migration 032 adds the previous_rank_display column');

  // --- client: the Starting-rank controls on Admin ------------------------------
  const appJs = fs.readFileSync(require.resolve('../public/app.js'), 'utf8');
  check((appJs.match(/id="ap-startrank"/g) || []).length === 1,
    'exactly one ap-startrank input in app.js');
  check((appJs.match(/id="me-start-rank"/g) || []).length === 1,
    'exactly one me-start-rank input in app.js');
  check(appJs.includes('data-p-startrank='),
    'Players list has a Starting rank button per row');
  check(appJs.includes('Starting rank ${p.start_rank}'),
    'Players list shows a set starting rank on the row');
  check(appJs.includes('id="ps-rank"') && appJs.includes('id="ps-save"') && appJs.includes('id="ps-clear"'),
    'Starting-rank edit card has rank input, Save, and Clear');
  check(appJs.includes("method: 'PATCH', body: JSON.stringify({ startRank: value })"),
    'Starting-rank save PATCHes startRank');
  check(appJs.includes('data-p-prevrank='),
    'Players list has a Previous rank button per row');
  check(appJs.includes('Previous rank ${p.previous_rank_display}'),
    'Players list shows a set Previous rank on the row');
  check(appJs.includes('id="pp-rank"') && appJs.includes('id="pp-save"') && appJs.includes('id="pp-clear"'),
    'Previous-rank card has rank input, Save, and Clear');
  check(appJs.includes('Only fills the Previous column in the standings — it does not move this player.'),
    'Previous-rank card says plainly that it does not move the player');
  check(appJs.includes("method: 'PATCH', body: JSON.stringify({ previousRankDisplay: value })"),
    'Previous-rank save PATCHes previousRankDisplay');
  check(appJs.includes('JSON.stringify({ leagueId: lid, startRank })'),
    'Member Edit Add-to-league posts startRank');
  const apStart = appJs.indexOf("document.getElementById('ap-add')");
  assert.ok(apStart > -1, 'ap-add wiring must exist');
  const apSrc = appJs.slice(apStart, appJs.indexOf("body.querySelectorAll('button[data-p-waive]')", apStart));
  check(apSrc.includes('startRank'), 'Players add payload carries startRank');
  check(apSrc.includes('Starting rank must be a whole number of 1 or more.'),
    'Players add validates the starting rank on the client');

  console.log(`\n${count} START-RANK CHECKS PASSED`);
  process.exit(0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
