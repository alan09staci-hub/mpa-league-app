// Court sizes — manual split (Alan, 2026-12-07): Admin → Game day tools →
// Courts & scores — type the court sizes (e.g. 5-5-6-6-6) and the opted-in
// players fill the courts in standings order, best players on Court 1.
// Saving builds the schedule from those courts. No player is moved by
// name; only the sizes are set.
//
// Covers: the server validation + partition (pure, server/lib/schedule.js);
// the client helpers extracted from public/app.js by their markers
// (parse/auto/validate/slice must match the server, and the auto split
// must equal the server's partitionCourts for every count); and the build
// endpoint (POST /admin/leagues/:id/sessions/:sid/build with { sizes })
// against an in-memory pool, modeled on scripts/test-move-game-day.js.
// Run: node scripts/test-court-sizes.js
const assert = require('assert');
const express = require('express');
const fs = require('fs');
const { zonedToUtc, TZ } = require('../server/lib/time');
const serverSched = require('../server/lib/schedule');

let count = 0;
function check(cond, label) {
  count++;
  assert.ok(cond, label);
}
function eq(a, b, label) {
  count++;
  assert.deepStrictEqual(a, b, label);
}

// ---- (a) server validation + partition (pure) ------------------------------
{
  const v = (sizes, n) => serverSched.validateCourtSizes(sizes, n);
  eq(v([5, 5, 6, 6, 6], 28), null, '5-5-6-6-6 for 28 is valid');
  eq(v([5, 5, 5, 4, 4], 23), null, '5-5-5-4-4 for 23 is valid');
  eq(v([5, 5, 5, 5, 4, 4], 28), null, '5-5-5-5-4-4 for 28 is valid (6 courts)');
  eq(v([4], 4), null, 'single court of 4 is valid');
  eq(v([6, 6, 6, 6, 6, 6], 36), null, '6x6 for 36 is valid');
  check(v([3, 5, 6, 6, 6], 26) === 'Court 1 has only 3 player(s) — courts need 4–6.',
    'a court under 4 is rejected, got ' + v([3, 5, 6, 6, 6], 26));
  check(v([7, 5, 6, 6, 4], 28) === 'Court 1 has 7 players — courts hold at most 6.',
    'a court over 6 is rejected, got ' + v([7, 5, 6, 6, 4], 28));
  check(v([5, 5, 5, 4, 4], 28) === 'The sizes add up to 23 but 28 players are opted in — 5 short.',
    'sizes short of the opt-in count are rejected, got ' + v([5, 5, 5, 4, 4], 28));
  check(v([6, 6, 6, 6, 6], 28) === 'The sizes add up to 30 but only 28 players are opted in — 2 over.',
    'sizes over the opt-in count are rejected, got ' + v([6, 6, 6, 6, 6], 28));
  check(v([4, 4, 4, 4, 4, 4, 4], 28) === 'At most 6 courts.',
    'more than 6 courts are rejected, got ' + v([4, 4, 4, 4, 4, 4, 4], 28));
  check(v([], 28) != null, 'empty sizes are rejected');
  check(v(null, 28) != null, 'null sizes are rejected');
  check(v([5, 'x', 6, 6, 6], 28) === 'Court sizes must be whole numbers.',
    'a non-number size is rejected, got ' + v([5, 'x', 6, 6, 6], 28));
  check(v([5, 5.5, 6, 6, 6], 28) === 'Court sizes must be whole numbers.',
    'a fractional size is rejected');
}

// ---- partition by explicit sizes: players fill in standings order --------
{
  const players = Array.from({ length: 28 }, (_, i) => `P${i + 1}`);
  const { courts } = serverSched.partitionBySizes(players, [5, 5, 6, 6, 6]);
  eq(courts.map((c) => c.length), [5, 5, 6, 6, 6], 'partitionBySizes gives the typed sizes');
  eq(courts[0], ['P1', 'P2', 'P3', 'P4', 'P5'], 'Court 1 gets the best (first) players');
  eq(courts[2], ['P11', 'P12', 'P13', 'P14', 'P15', 'P16'], 'Court 3 gets the next players in order');
  eq(courts[4], ['P23', 'P24', 'P25', 'P26', 'P27', 'P28'], 'the last court gets the last players');
  const flat = courts.flat();
  eq(flat, players, 'every player appears exactly once, in order');
  const small = serverSched.partitionBySizes(Array.from({ length: 23 }, (_, i) => i), [5, 5, 5, 4, 4]);
  eq(small.courts.map((c) => c.length), [5, 5, 5, 4, 4], '5-5-5-4-4 for 23 slices correctly');
}

// ---- generateSchedule with sizes: matches from the custom courts ---------
{
  const players = Array.from({ length: 28 }, (_, i) => `P${i + 1}`);
  const g = serverSched.generateSchedule(players, [5, 5, 6, 6, 6]);
  const byCourt = {};
  for (const m of g.matches) (byCourt[m.court] = byCourt[m.court] || []).push(m);
  eq(Object.keys(byCourt).map(Number).sort((a, b) => a - b), [1, 2, 3, 4, 5], 'custom split makes 5 courts');
  eq(byCourt[1].filter((m) => m.kind === 'match').length, 5, '5-player Court 1 plays 5 games');
  eq(byCourt[3].filter((m) => m.kind === 'match').length, 9, '6-player Court 3 plays 9 games');
  check(byCourt[1].every((m) => m.target === 15), '5-player games are to 15');
  check(byCourt[3].every((m) => m.target === 10), '6-player games are to 10');
  // Every player reaches 60 possible points.
  const poss = {};
  for (const p of players) {
    poss[p] = g.matches
      .filter((m) => m.kind === 'match' && (m.team1.includes(p) || m.team2.includes(p)))
      .reduce((s, m) => s + m.target, 0);
  }
  check(Object.values(poss).every((x) => x === 60), 'custom split: 60 possible per player');
  // Court 1's matches involve only the top 5 players.
  const c1 = new Set();
  for (const m of byCourt[1]) {
    if (m.kind === 'bye') c1.add(m.bye);
    else { m.team1.forEach((p) => c1.add(p)); m.team2.forEach((p) => c1.add(p)); }
  }
  eq([...c1].sort(), ['P1', 'P2', 'P3', 'P4', 'P5'], 'Court 1 matches involve only the top 5');
  // A 4-player court still works from explicit sizes.
  const g4 = serverSched.generateSchedule(Array.from({ length: 23 }, (_, i) => `Q${i + 1}`), [5, 5, 5, 4, 4]);
  const c5 = g4.matches.filter((m) => m.court === 5);
  eq(c5.filter((m) => m.kind === 'match').length, 3, '4-player Court 5 plays 3 games');
  check(c5.every((m) => m.target === 20), '4-player games are to 20');
  // No sizes = the automatic split, unchanged.
  const auto = serverSched.generateSchedule(players);
  const autoByCourt = {};
  for (const m of auto.matches) (autoByCourt[m.court] = autoByCourt[m.court] || []).push(m);
  eq(Object.keys(autoByCourt).map(Number).sort((a, b) => a - b), [1, 2, 3, 4, 5], 'auto split for 28 still makes 5 courts');
  eq(autoByCourt[1].filter((m) => m.kind === 'match').length, 5, 'auto Court 1 still plays 5 games');
}

// ---- (b) client helpers extracted from public/app.js ----------------------
const appJs = fs.readFileSync(require.resolve('../public/app.js'), 'utf8');
{
  check(appJs.includes('<h3>Court sizes</h3>'), 'Game Day Tools has a Court sizes heading');
  check(appJs.includes('id="gt-sizes"'), 'Court sizes input is present');
  check(appJs.includes('id="gt-sizes" inputmode="numeric"'), 'Court sizes input shows the iPhone number keyboard (inputmode="numeric")');
  check(appJs.includes('formatCourtSizes(sizesInput.value)'), 'the input handler auto-formats the typed sizes');
  check(appJs.includes('id="gt-sizes-save"'), 'Save courts & build schedule button is present');
  check(appJs.includes('Save courts &amp; build schedule'), 'save button has that label');
  check(appJs.includes('id="gt-sizes-reset"'), 'Reset to auto split button is present');
  check(appJs.includes('Reset to auto split'), 'reset button has that label');
  check(appJs.includes('<button class="btn" id="gt-build">Build / Rebuild schedule</button>'),
    'the existing Build / Rebuild schedule button is untouched');
  check(appJs.includes("post(`/api/admin/leagues/${league.id}/sessions/${sid()}/build`, {})"),
    'the existing build button still posts with no sizes (automatic split)');
  check(appJs.includes("post(`/api/admin/leagues/${league.id}/sessions/${sid()}/build`, { sizes })"),
    'the court-sizes save posts the sizes to the build endpoint');
}
const startMark = appJs.indexOf('// [court-sizes-start]');
const endMark = appJs.indexOf('// [court-sizes-end]');
check(startMark >= 0 && endMark > startMark, 'court-sizes markers are present in app.js');
const clientSrc = appJs.slice(startMark, endMark);
const client = new Function(`${clientSrc}; return { parseCourtSizes, formatCourtSizes, autoCourtSizes, courtSizesError, sliceCourtsBySizes };`)();
{
  const { parseCourtSizes, autoCourtSizes, courtSizesError, sliceCourtsBySizes } = client;
  eq(parseCourtSizes('5-5-6-6-6'), [5, 5, 6, 6, 6], 'client parses 5-5-6-6-6');
  eq(parseCourtSizes('5 - 5 - 6'), [5, 5, 6], 'client accepts spaces around dashes');
  eq(parseCourtSizes('5,5,6'), [5, 5, 6], 'client accepts commas');
  eq(parseCourtSizes(''), null, 'client: empty input parses to null');
  eq(parseCourtSizes('abc'), null, 'client: non-numeric input parses to null');
  eq(parseCourtSizes('5-5-x'), null, 'client: a bad segment parses to null');
  // The client auto split must equal the server's partitionCourts for
  // every count a night can have.
  for (let n = 4; n <= 36; n++) {
    const players = Array.from({ length: n }, (_, i) => i);
    const serverSizes = serverSched.partitionCourts(players).courts.map((c) => c.length);
    eq(autoCourtSizes(n), serverSizes, `client auto split matches the server for ${n} players`);
  }
  // Client validation messages must match the server's, word for word.
  const cases = [
    [[5, 5, 6, 6, 6], 28], [[5, 5, 5, 4, 4], 23], [[3, 5, 6, 6, 6], 26],
    [[7, 5, 6, 6, 4], 28], [[5, 5, 5, 4, 4], 28], [[6, 6, 6, 6, 6], 28],
    [[4, 4, 4, 4, 4, 4, 4], 28], [[], 28], [null, 28],
  ];
  for (const [sizes, n] of cases) {
    eq(courtSizesError(sizes, n), serverSched.validateCourtSizes(sizes, n),
      `client error matches server for ${JSON.stringify(sizes)} / ${n}`);
  }
  const players = Array.from({ length: 28 }, (_, i) => ({ name: `P${i + 1}`, rank: i + 1 }));
  const courts = sliceCourtsBySizes(players, [5, 5, 6, 6, 6]);
  eq(courts.map((c) => c.length), [5, 5, 6, 6, 6], 'client slices by the typed sizes');
  eq(courts[0].map((p) => p.name), ['P1', 'P2', 'P3', 'P4', 'P5'], 'client Court 1 gets the best players');
}

// ---- (b2) auto-format: dashes appear as Alan types digits (iPhone) --------
// The iPhone keyboard has no dash on its main layout, so Alan types digits
// only and formatCourtSizes puts a dash after every digit except the last.
{
  const { formatCourtSizes, parseCourtSizes, courtSizesError } = client;
  eq(formatCourtSizes('5566'), '5-5-6-6', 'typing 5566 formats to 5-5-6-6');
  eq(formatCourtSizes('55544'), '5-5-5-4-4', 'typing 55544 formats to 5-5-5-4-4');
  eq(formatCourtSizes('5-5-6-6'), '5-5-6-6', 'a pasted 5-5-6-6 normalizes to itself');
  eq(formatCourtSizes('5-5-6-'), '5-5-6', 'deleting the last digit leaves 5-5-6, no trailing dash');
  eq(formatCourtSizes('5'), '5', 'a single digit stays 5, no dash');
  eq(formatCourtSizes(''), '', 'an empty box stays empty');
  eq(formatCourtSizes('5 5,6'), '5-5-6', 'stray spaces and commas are stripped');
  eq(formatCourtSizes(null), '', 'null formats to empty');
  // The formatted value still parses and validates exactly as before.
  eq(parseCourtSizes(formatCourtSizes('5566')), [5, 5, 6, 6], 'formatted 5566 parses to [5,5,6,6]');
  eq(courtSizesError(parseCourtSizes(formatCourtSizes('5566')), 22), null,
    'formatted 5-5-6-6 is valid for 22 opted in');
  check(courtSizesError(parseCourtSizes(formatCourtSizes('556')), 22) != null,
    'formatted 5-5-6 still fails for 22 opted in (wrong total)');
  check(courtSizesError(parseCourtSizes(formatCourtSizes('5566')), 28) != null,
    'formatted 5-5-6-6 still fails for 28 opted in (wrong total)');
}

// ---- (c) build endpoint with sizes (in-memory pool) -----------------------
// Dates relative to now (never stale).
const todayStr = new Date().toLocaleDateString('en-CA', { timeZone: TZ });
function addDays(dateStr, n) {
  const d = new Date(dateStr + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
const T = todayStr;

// 28 players, distinct DUPR ratings so the seed order is deterministic:
// P1 is the best, P28 the lowest.
const players = Array.from({ length: 28 }, (_, i) => ({
  person_id: i + 1,
  name: `Player ${String(i + 1).padStart(2, '0')}`,
  dupr_rating: +(5.0 - i * 0.05).toFixed(2),
  dupr_id: null,
  joined_at: '2026-11-01',
  admin_penalty: 0,
  start_rank: null,
}));
const leagues = new Map();
const sessions = [];
const matches = [];
const sessionPlayers = [];
let nextMatchId = 1000;
{
  const leagueId = 5;
  leagues.set(leagueId, {
    id: leagueId, name: 'Court Sizes Test League', time: '18:30',
    stop_date: addDays(T, 49), max_players: 36,
    game_dates: Array.from({ length: 8 }, (_, i) => addDays(T, 1 + i * 7)),
    deleted_at: null,
  });
  for (let i = 0; i < 8; i++) {
    const date = addDays(T, 1 + i * 7);
    sessions.push({
      id: 100 + i, league_id: leagueId, session_number: i + 1, date,
      starts_at: zonedToUtc(date, '18:30').toISOString(), label: 'Night',
      status: 'upcoming', auto_filled: i + 1 >= 7, schedule_generated_at: null,
    });
  }
  // All 28 opted in to Night 1 (session 100).
  for (const p of players) sessionPlayers.push({ session_id: 100, person_id: p.person_id, opted_in: true, opted_in_at: '2026-12-07T10:00:00Z' });
}

function norm(text) {
  return String(text).replace(/\s+/g, ' ').trim();
}
function checkPlaceholders(sql, params) {
  const max = Math.max(0, ...(sql.match(/\$\d+/g) || []).map((m) => +m.slice(1)));
  assert.strictEqual(params.length, max,
    `placeholder mismatch (${params.length} params, SQL uses $${max}): ${sql}`);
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
    if (sql === 'SELECT * FROM sessions WHERE id = $1 AND league_id = $2') {
      const found = sessions.find((s) => s.id === +params[0] && s.league_id === +params[1]);
      return { rows: found ? [found] : [], rowCount: found ? 1 : 0 };
    }
    if (sql === 'SELECT * FROM sessions WHERE league_id = $1 ORDER BY date ASC, session_number ASC') {
      const rows = sessions
        .filter((s) => s.league_id === +params[0])
        .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.session_number - b.session_number));
      return { rows, rowCount: rows.length };
    }
    if (sql === 'SELECT sp.person_id, sp.opted_in_at, p.name, p.dupr_id, p.dupr_rating FROM session_players sp JOIN people p ON p.id = sp.person_id WHERE sp.session_id = $1 AND sp.opted_in = TRUE ORDER BY p.name ASC') {
      const rows = sessionPlayers
        .filter((sp) => sp.session_id === +params[0] && sp.opted_in)
        .map((sp) => {
          const p = players.find((x) => x.person_id === sp.person_id);
          return { person_id: sp.person_id, opted_in_at: sp.opted_in_at, name: p.name, dupr_id: p.dupr_id, dupr_rating: p.dupr_rating };
        })
        .sort((a, b) => a.name.localeCompare(b.name));
      return { rows, rowCount: rows.length };
    }
    if (sql === 'SELECT pl.person_id, pl.joined_at, pl.admin_penalty, pl.fee_waived, pl.start_rank, pl.previous_rank_display, p.name, p.dupr_id, p.dupr_rating, p.dupr_profile_url, p.phone_type FROM player_leagues pl JOIN people p ON p.id = pl.person_id WHERE pl.league_id = $1 ORDER BY p.name ASC') {
      const rows = players
        .map((p) => ({
          person_id: p.person_id, joined_at: p.joined_at, admin_penalty: p.admin_penalty,
          fee_waived: false, start_rank: p.start_rank, previous_rank_display: null, name: p.name, dupr_id: p.dupr_id,
          dupr_rating: p.dupr_rating, dupr_profile_url: null, phone_type: null,
        }))
        .sort((a, b) => a.name.localeCompare(b.name));
      return { rows, rowCount: rows.length };
    }
    if (sql === 'SELECT * FROM matches WHERE session_id = $1 ORDER BY court ASC, round ASC, id ASC') {
      const rows = matches
        .filter((m) => m.session_id === +params[0])
        .sort((a, b) => (a.court - b.court) || (a.round - b.round) || (a.id - b.id));
      return { rows, rowCount: rows.length };
    }
    if (sql === 'DELETE FROM matches WHERE session_id = $1') {
      const before = matches.length;
      for (let i = matches.length - 1; i >= 0; i--) {
        if (matches[i].session_id === +params[0]) matches.splice(i, 1);
      }
      return { rows: [], rowCount: before - matches.length };
    }
    if (sql === "INSERT INTO matches (session_id, court, round, kind, bye_person_id, target_score) VALUES ($1,$2,$3,'bye',$4,$5)") {
      matches.push({ id: nextMatchId++, session_id: +params[0], court: params[1], round: params[2], kind: 'bye', bye_person_id: params[3], target_score: params[4], score1: null, score2: null });
      return { rows: [], rowCount: 1 };
    }
    if (sql === "INSERT INTO matches (session_id, court, round, kind, team1_p1, team1_p2, team2_p1, team2_p2, target_score) VALUES ($1,$2,$3,'match',$4,$5,$6,$7,$8)") {
      matches.push({ id: nextMatchId++, session_id: +params[0], court: params[1], round: params[2], kind: 'match', team1_p1: params[3], team1_p2: params[4], team2_p1: params[5], team2_p2: params[6], target_score: params[7], score1: null, score2: null });
      return { rows: [], rowCount: 1 };
    }
    if (sql === 'UPDATE sessions SET schedule_generated_at = now() WHERE id = $1') {
      const s = sessions.find((x) => x.id === +params[0]);
      if (s) s.schedule_generated_at = new Date().toISOString();
      return { rows: [], rowCount: s ? 1 : 0 };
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

const app = express();
app.use(express.json());
app.use('/api', require('../server/routes/api'));

let server;
async function req(method, path, body) {
  const res = await fetch(`http://127.0.0.1:${server.address().port}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, body: data };
}
// The set of players on each court, from the stored matches + bye rows.
function courtPlayerSets(sessionId) {
  const sets = {};
  for (const m of matches.filter((x) => x.session_id === sessionId)) {
    const s = sets[m.court] || (sets[m.court] = new Set());
    if (m.kind === 'bye') s.add(m.bye_person_id);
    else [m.team1_p1, m.team1_p2, m.team2_p1, m.team2_p2].forEach((id) => s.add(id));
  }
  return sets;
}

(async () => {
  server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.on('listening', r));
  try {
    // --- valid custom split: 5-5-6-6-6 for 28 ------------------------------
    let r = await req('POST', '/api/admin/leagues/5/sessions/100/build', { sizes: [5, 5, 6, 6, 6] });
    check(r.status === 200, 'build with 5-5-6-6-6 is 200, got ' + r.status + ' ' + JSON.stringify(r.body));
    check(r.body.playerCount === 28, 'build reports 28 players, got ' + r.body.playerCount);
    let sets = courtPlayerSets(100);
    eq(Object.keys(sets).map(Number).sort((a, b) => a - b), [1, 2, 3, 4, 5], 'custom build stores 5 courts');
    eq([...sets[1]].sort((a, b) => a - b), [1, 2, 3, 4, 5], 'Court 1 holds the top 5 by DUPR (best play)');
    eq(sets[1].size, 5, 'Court 1 has 5 players');
    eq(sets[3].size, 6, 'Court 3 has 6 players');
    eq([...sets[3]].sort((a, b) => a - b), [11, 12, 13, 14, 15, 16], 'Court 3 holds players 11–16 in seed order');
    eq([...sets[5]].sort((a, b) => a - b), [23, 24, 25, 26, 27, 28], 'Court 5 holds the last 6 players');
    check(matches.filter((m) => m.session_id === 100 && m.kind === 'match' && m.court === 1).length === 5,
      'Court 1 stored 5 games');
    check(matches.filter((m) => m.session_id === 100 && m.kind === 'match' && m.court === 3).length === 9,
      'Court 3 stored 9 games');

    // --- valid custom split with 6 courts: 5-5-5-5-4-4 for 28 ---------------
    r = await req('POST', '/api/admin/leagues/5/sessions/100/build', { sizes: [5, 5, 5, 5, 4, 4] });
    check(r.status === 200, 'build with 5-5-5-5-4-4 is 200, got ' + r.status + ' ' + JSON.stringify(r.body));
    sets = courtPlayerSets(100);
    eq(Object.keys(sets).map(Number).sort((a, b) => a - b), [1, 2, 3, 4, 5, 6], '6-court split stores 6 courts');
    eq(sets[5].size, 4, 'Court 5 has 4 players in the 6-court split');
    eq([...sets[6]].sort((a, b) => a - b), [25, 26, 27, 28], 'Court 6 holds the last 4 players');

    // --- invalid splits are rejected with 400 and store nothing new ---------
    const before = matches.filter((m) => m.session_id === 100).length;
    r = await req('POST', '/api/admin/leagues/5/sessions/100/build', { sizes: [5, 5, 5, 4, 4] });
    check(r.status === 400, 'sizes short of the opt-in count are 400, got ' + r.status + ' ' + JSON.stringify(r.body));
    check(/5 short/.test(r.body.error || ''), 'short error says how many short, got ' + JSON.stringify(r.body.error));
    r = await req('POST', '/api/admin/leagues/5/sessions/100/build', { sizes: [3, 5, 6, 6, 6] });
    check(r.status === 400, 'a court under 4 is 400, got ' + r.status);
    r = await req('POST', '/api/admin/leagues/5/sessions/100/build', { sizes: [7, 5, 6, 6, 4] });
    check(r.status === 400, 'a court over 6 is 400, got ' + r.status);
    r = await req('POST', '/api/admin/leagues/5/sessions/100/build', { sizes: [4, 4, 4, 4, 4, 4, 4] });
    check(r.status === 400, 'more than 6 courts is 400, got ' + r.status);
    r = await req('POST', '/api/admin/leagues/5/sessions/100/build', { sizes: [6, 6, 6, 6, 6] });
    check(r.status === 400, 'sizes over the opt-in count are 400, got ' + r.status);
    check(matches.filter((m) => m.session_id === 100).length === before,
      'rejected builds leave the stored schedule untouched');

    // --- no sizes = the automatic split, unchanged ---------------------------
    r = await req('POST', '/api/admin/leagues/5/sessions/100/build', {});
    check(r.status === 200, 'build with no sizes is 200, got ' + r.status + ' ' + JSON.stringify(r.body));
    sets = courtPlayerSets(100);
    eq(Object.keys(sets).map(Number).sort((a, b) => a - b), [1, 2, 3, 4, 5], 'auto build stores 5 courts');
    eq([...sets[1]].sort((a, b) => a - b), [1, 2, 3, 4, 5], 'auto build still puts the top 5 on Court 1');
    eq(sets[3].size, 6, 'auto build still gives Court 3 six players');

    console.log(`test-court-sizes: ${count} checks passed`);
  } finally {
    server.close();
  }
})().catch((e) => {
  console.error(e);
  try { server.close(); } catch {}
  process.exit(1);
});
