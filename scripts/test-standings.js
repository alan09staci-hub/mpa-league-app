// Standings — Max Movement cap (spec):
//   maxMove is 20% of the players opted in for the latest night,
//   floored (5 for a 27-player night); before any night completes it
//   is 20% of the league cap. No player moves more than maxMove spots
//   from their previous rank in one week. Final ranks come from a
//   uniform bipartite matching over all players: each player's
//   preference list is the ranks inside [previous - maxMove,
//   previous + maxMove], nearest first — nearest their raw rank if
//   they played the latest night, nearest their previous rank if they
//   sat out (ties go to the lower rank). Players with no previous rank
//   (mid-season joiners) have no window: every rank, nearest their raw
//   rank. Played players match first, in raw order, then joiners, then
//   sitters, in raw order; a taken rank is freed by reassigning its
//   holder to their next preference (augmenting path). Raw order is
//   E/P Diff% - Penalty desc, wins desc, previous rank asc, DUPR desc,
//   name asc. Y flags a player who moved maxMove or more spots;
//   otherwise N; null when there is no previous rank.
//   Night 1 fixture is the real Night 1 (Thu Dec 3, league 5, Session 9):
//   44 on the roster, 27 played, 33 scored games, snapshot empty so the
//   seed order (DUPR desc, name asc) is the Previous baseline.
// Pure unit tests on server/lib/standings.js — no DB, no HTTP.
// Run: node scripts/test-standings.js
const assert = require('assert');
const { computeStandings, maxMovement } = require('../server/lib/standings');

let count = 0;
function check(cond, label) {
  count++;
  assert.ok(cond, label);
}
function byName(rows) {
  return Object.fromEntries(rows.map((r) => [r.name, r]));
}

// ---- Night 1 fixture (live data, 2026-12-03) -----------------------------
const NIGHT1_ROSTER = [
  { person_id: 1, name: "Alan Cortez", dupr_id: "7D6WR0", dupr_rating: 3.608, joined_at: new Date('2026-11-01'), admin_penalty: 0 },
  { person_id: 2, name: "Justin Johnson", dupr_id: "N7LEG7", dupr_rating: 4, joined_at: new Date('2026-11-01'), admin_penalty: 0 },
  { person_id: 3, name: "Stew Merdian", dupr_id: "2Q66O4", dupr_rating: 3.677, joined_at: new Date('2026-11-01'), admin_penalty: 0 },
  { person_id: 7, name: "Dawn Smith", dupr_id: "8GENRX", dupr_rating: 4.3, joined_at: new Date('2026-11-01'), admin_penalty: 0 },
  { person_id: 8, name: "Ryley McCoy", dupr_id: "V7W9YP", dupr_rating: 4.5, joined_at: new Date('2026-11-01'), admin_penalty: 0 },
  { person_id: 9, name: "Sydnee Dalton", dupr_id: "YGQMZE", dupr_rating: 4.5, joined_at: new Date('2026-11-01'), admin_penalty: 0 },
  { person_id: 10, name: "Wilson Hulett", dupr_id: "99JLME", dupr_rating: 4.567, joined_at: new Date('2026-11-01'), admin_penalty: 0 },
  { person_id: 14, name: "Shana Murphy", dupr_id: "8MXEVG", dupr_rating: 4, joined_at: new Date('2026-11-01'), admin_penalty: 0 },
  { person_id: 15, name: "Michele Rumbaugh", dupr_id: "550Y25", dupr_rating: 2.945, joined_at: new Date('2026-11-01'), admin_penalty: 0 },
  { person_id: 17, name: "Laura Bryson", dupr_id: "5RYD5P", dupr_rating: 3, joined_at: new Date('2026-11-01'), admin_penalty: 0 },
  { person_id: 18, name: "David Walden", dupr_id: "5QY5W5", dupr_rating: 2.5, joined_at: new Date('2026-11-01'), admin_penalty: 0 },
  { person_id: 19, name: "Lacey Herndon", dupr_id: "EWZ44E", dupr_rating: 2.955, joined_at: new Date('2026-11-01'), admin_penalty: 0 },
  { person_id: 20, name: "Angela Kiminas", dupr_id: "YO460E", dupr_rating: 2.8, joined_at: new Date('2026-11-01'), admin_penalty: 0 },
  { person_id: 21, name: "Cindy Spurlin", dupr_id: "PW5JNX", dupr_rating: 3.955, joined_at: new Date('2026-11-01'), admin_penalty: 0 },
  { person_id: 22, name: "Jessica Mothershed", dupr_id: "6RWJP0", dupr_rating: 2.5, joined_at: new Date('2026-11-01'), admin_penalty: 0 },
  { person_id: 23, name: "Tom Mothershed", dupr_id: "KE0RYQ", dupr_rating: 2.5, joined_at: new Date('2026-11-01'), admin_penalty: 0 },
  { person_id: 24, name: "Chris Phillips", dupr_id: "RWN5RQ", dupr_rating: 3.972, joined_at: new Date('2026-11-01'), admin_penalty: 0 },
  { person_id: 25, name: "Bryan Pantoja", dupr_id: "D9EZ5L", dupr_rating: 3.56, joined_at: new Date('2026-11-01'), admin_penalty: 0 },
  { person_id: 28, name: "Erubey Rosario", dupr_id: "W0ZMOL", dupr_rating: 3.352, joined_at: new Date('2026-11-01'), admin_penalty: 0 },
  { person_id: 29, name: "Jessie Guerrero", dupr_id: "Q9LZR0", dupr_rating: 3.478, joined_at: new Date('2026-11-01'), admin_penalty: 0 },
  { person_id: 30, name: "Alma Reyes", dupr_id: "OERJ27", dupr_rating: 3.196, joined_at: new Date('2026-11-01'), admin_penalty: 0 },
  { person_id: 31, name: "Zell Ellerson", dupr_id: "PZKQQE", dupr_rating: 4.16, joined_at: new Date('2026-11-01'), admin_penalty: 0 },
  { person_id: 32, name: "Kari Neal", dupr_id: "MEDK5G", dupr_rating: 3.9, joined_at: new Date('2026-11-01'), admin_penalty: 0 },
  { person_id: 33, name: "Jason Cox", dupr_id: "1NXPK2", dupr_rating: 3.5, joined_at: new Date('2026-11-01'), admin_penalty: 0 },
  { person_id: 34, name: "Melissa Miller", dupr_id: "PWDW6X", dupr_rating: 3.545, joined_at: new Date('2026-11-01'), admin_penalty: 0 },
  { person_id: 35, name: "Lisa Demott", dupr_id: null, dupr_rating: 3.5, joined_at: new Date('2026-11-01'), admin_penalty: 0 },
  { person_id: 36, name: "Donna Bennett", dupr_id: null, dupr_rating: 2.5, joined_at: new Date('2026-11-01'), admin_penalty: 0 },
  { person_id: 37, name: "Linda Berl", dupr_id: "1RXQKE", dupr_rating: 3.22, joined_at: new Date('2026-11-01'), admin_penalty: 0 },
  { person_id: 38, name: "Kimberly Johnson", dupr_id: "YX7ERE", dupr_rating: 3.441, joined_at: new Date('2026-11-01'), admin_penalty: 0 },
  { person_id: 39, name: "JJ Collins", dupr_id: "YXQ0KE", dupr_rating: 3.3, joined_at: new Date('2026-11-01'), admin_penalty: 0 },
  { person_id: 40, name: "Oscar Godinez", dupr_id: "YXPJ6K", dupr_rating: 4.2, joined_at: new Date('2026-11-01'), admin_penalty: 0 },
  { person_id: 41, name: "Parker Goss", dupr_id: "P5YX9Q", dupr_rating: 4, joined_at: new Date('2026-11-01'), admin_penalty: 0 },
  { person_id: 42, name: "Seth Berl", dupr_id: "12ZP5Y", dupr_rating: 4.035, joined_at: new Date('2026-11-01'), admin_penalty: 0 },
  { person_id: 43, name: "Ciera Avera", dupr_id: "W04LJG", dupr_rating: 3, joined_at: new Date('2026-11-01'), admin_penalty: 0 },
  { person_id: 44, name: "Griffin Dunn", dupr_id: null, dupr_rating: 2.5, joined_at: new Date('2026-11-01'), admin_penalty: 0 },
  { person_id: 45, name: "Wanda Oliver", dupr_id: "QP55Y5", dupr_rating: 3.5, joined_at: new Date('2026-11-01'), admin_penalty: 0 },
  { person_id: 46, name: "Karen Susan Womble", dupr_id: null, dupr_rating: 3, joined_at: new Date('2026-11-01'), admin_penalty: 0 },
  { person_id: 47, name: "Caroline Horne", dupr_id: "4ZO7PM", dupr_rating: 3.675, joined_at: new Date('2026-11-01'), admin_penalty: 0 },
  { person_id: 50, name: "Michael Lane Wear", dupr_id: "EWVLJJ", dupr_rating: 3.486, joined_at: new Date('2026-11-01'), admin_penalty: 0 },
  { person_id: 51, name: "Jana Wear", dupr_id: "8JVV5M", dupr_rating: 3.08, joined_at: new Date('2026-11-01'), admin_penalty: 0 },
  { person_id: 52, name: "Bryan Gibson", dupr_id: null, dupr_rating: 3, joined_at: new Date('2026-11-01'), admin_penalty: 0 },
  { person_id: 54, name: "Karl Benzio", dupr_id: "2QWJ0E", dupr_rating: 4.554, joined_at: new Date('2026-11-01'), admin_penalty: 0 },
  { person_id: 55, name: "Jamie Lowery", dupr_id: "VYRJEP", dupr_rating: 3.5, joined_at: new Date('2026-11-01'), admin_penalty: 0 },
  { person_id: 56, name: "Jackson Edwards", dupr_id: "V45PM5", dupr_rating: 3.422, joined_at: new Date('2026-11-01'), admin_penalty: 0 },
];
const NIGHT1_MATCHES = [
  { kind: 'match', team1_p1: 54, team1_p2: 7, team2_p1: 8, team2_p2: 9, score1: 9, score2: 15, target_score: 15 },
  { kind: 'match', team1_p1: 8, team1_p2: 10, team2_p1: 9, team2_p2: 7, score1: 15, score2: 8, target_score: 15 },
  { kind: 'match', team1_p1: 9, team1_p2: 54, team2_p1: 7, team2_p2: 10, score1: 10, score2: 15, target_score: 15 },
  { kind: 'match', team1_p1: 7, team1_p2: 8, team2_p1: 10, team2_p2: 54, score1: 6, score2: 15, target_score: 15 },
  { kind: 'match', team1_p1: 10, team1_p2: 9, team2_p1: 54, team2_p2: 8, score1: 15, score2: 9, target_score: 15 },
  { kind: 'match', team1_p1: 31, team1_p2: 3, team2_p1: 2, team2_p2: 41, score1: 15, score2: 13, target_score: 15 },
  { kind: 'match', team1_p1: 2, team1_p2: 40, team2_p1: 41, team2_p2: 3, score1: 15, score2: 12, target_score: 15 },
  { kind: 'match', team1_p1: 41, team1_p2: 31, team2_p1: 3, team2_p2: 40, score1: 15, score2: 10, target_score: 15 },
  { kind: 'match', team1_p1: 3, team1_p2: 2, team2_p1: 40, team2_p2: 31, score1: 13, score2: 15, target_score: 15 },
  { kind: 'match', team1_p1: 40, team1_p2: 41, team2_p1: 31, team2_p2: 2, score1: 14, score2: 15, target_score: 15 },
  { kind: 'match', team1_p1: 25, team1_p2: 50, team2_p1: 55, team2_p2: 35, score1: 15, score2: 2, target_score: 15 },
  { kind: 'match', team1_p1: 55, team1_p2: 1, team2_p1: 35, team2_p2: 50, score1: 15, score2: 11, target_score: 15 },
  { kind: 'match', team1_p1: 35, team1_p2: 25, team2_p1: 50, team2_p2: 1, score1: 10, score2: 15, target_score: 15 },
  { kind: 'match', team1_p1: 50, team1_p2: 55, team2_p1: 1, team2_p2: 25, score1: 5, score2: 15, target_score: 15 },
  { kind: 'match', team1_p1: 1, team1_p2: 35, team2_p1: 25, team2_p2: 55, score1: 15, score2: 13, target_score: 15 },
  { kind: 'match', team1_p1: 28, team1_p2: 39, team2_p1: 37, team2_p2: 30, score1: 10, score2: 5, target_score: 10 },
  { kind: 'match', team1_p1: 38, team1_p2: 37, team2_p1: 56, team2_p2: 30, score1: 10, score2: 1, target_score: 10 },
  { kind: 'match', team1_p1: 38, team1_p2: 28, team2_p1: 56, team2_p2: 39, score1: 3, score2: 10, target_score: 10 },
  { kind: 'match', team1_p1: 56, team1_p2: 37, team2_p1: 39, team2_p2: 30, score1: 9, score2: 10, target_score: 10 },
  { kind: 'match', team1_p1: 38, team1_p2: 30, team2_p1: 28, team2_p2: 37, score1: 10, score2: 6, target_score: 10 },
  { kind: 'match', team1_p1: 38, team1_p2: 39, team2_p1: 56, team2_p2: 28, score1: 10, score2: 2, target_score: 10 },
  { kind: 'match', team1_p1: 56, team1_p2: 37, team2_p1: 28, team2_p2: 30, score1: 10, score2: 1, target_score: 10 },
  { kind: 'match', team1_p1: 38, team1_p2: 30, team2_p1: 39, team2_p2: 37, score1: 0, score2: 10, target_score: 10 },
  { kind: 'match', team1_p1: 38, team1_p2: 56, team2_p1: 28, team2_p2: 39, score1: 3, score2: 10, target_score: 10 },
  { kind: 'match', team1_p1: 43, team1_p2: 19, team2_p1: 18, team2_p2: 44, score1: 6, score2: 10, target_score: 10 },
  { kind: 'match', team1_p1: 51, team1_p2: 18, team2_p1: 20, team2_p2: 44, score1: 3, score2: 10, target_score: 10 },
  { kind: 'match', team1_p1: 51, team1_p2: 43, team2_p1: 20, team2_p2: 19, score1: 4, score2: 10, target_score: 10 },
  { kind: 'match', team1_p1: 20, team1_p2: 18, team2_p1: 19, team2_p2: 44, score1: 2, score2: 10, target_score: 10 },
  { kind: 'match', team1_p1: 51, team1_p2: 44, team2_p1: 43, team2_p2: 18, score1: 10, score2: 0, target_score: 10 },
  { kind: 'match', team1_p1: 51, team1_p2: 19, team2_p1: 20, team2_p2: 43, score1: 10, score2: 0, target_score: 10 },
  { kind: 'match', team1_p1: 20, team1_p2: 18, team2_p1: 43, team2_p2: 44, score1: 7, score2: 10, target_score: 10 },
  { kind: 'match', team1_p1: 51, team1_p2: 44, team2_p1: 19, team2_p2: 18, score1: 10, score2: 6, target_score: 10 },
  { kind: 'match', team1_p1: 51, team1_p2: 20, team2_p1: 43, team2_p2: 19, score1: 10, score2: 1, target_score: 10 },
];
const NIGHT1_ATTENDEES = new Set([1, 2, 3, 7, 8, 9, 10, 18, 19, 20, 25, 28, 30, 31, 35, 37, 38, 39, 40, 41, 43, 44, 50, 51, 54, 55, 56]);
const LIVE_UNCAPPED_RANK = {"39": 1, "44": 2, "10": 3, "31": 4, "1": 5, "2": 6, "40": 7, "41": 8, "25": 9, "37": 10, "3": 11, "9": 12, "51": 13, "50": 14, "8": 15, "19": 16, "54": 17, "20": 18, "7": 19, "35": 20, "38": 21, "56": 22, "55": 23, "28": 24, "18": 25, "30": 26, "43": 27, "42": 28, "14": 29, "24": 30, "21": 31, "32": 32, "47": 33, "34": 34, "33": 35, "45": 36, "29": 37, "52": 38, "46": 39, "17": 40, "15": 41, "36": 42, "22": 43, "23": 44}; // person_id -> live rank (no cap)
const NIGHT1_SEED = {"10": 1, "54": 2, "8": 3, "9": 4, "7": 5, "40": 6, "31": 7, "42": 8, "2": 9, "41": 10, "14": 11, "24": 12, "21": 13, "32": 14, "3": 15, "47": 16, "1": 17, "25": 18, "34": 19, "55": 20, "33": 21, "35": 22, "45": 23, "50": 24, "29": 25, "38": 26, "56": 27, "28": 28, "39": 29, "37": 30, "30": 31, "51": 32, "52": 33, "43": 34, "46": 35, "17": 36, "19": 37, "15": 38, "20": 39, "18": 40, "36": 41, "44": 42, "22": 43, "23": 44}; // person_id -> seed position (DUPR desc, name asc)

function night1Session() {
  return {
    id: 9, date: '2026-12-03', status: 'completed',
    attendees: new Set(NIGHT1_ATTENDEES), matches: NIGHT1_MATCHES,
  };
}
function night1Rows(opts) {
  const session = night1Session();
  return computeStandings({
    league: { id: 5, max_players: 36 },
    roster: NIGHT1_ROSTER,
    sessions: [session],
    prevSnapshot: new Map(),
    latestCompleted: session,
    currentAttendees: null,
    ...(opts || {}),
  });
}

// ---- (a) Night 1: the cap is 5 (27 opted in), matching -------------------
{
  const rows = night1Rows();
  const by = byName(rows);
  const expected = [
    ['Wilson Hulett', 1], ['Zell Ellerson', 2], ['Karl Benzio', 3],
    ['Oscar Godinez', 4], ['Ryley McCoy', 5], ['Seth Berl', 6],
    ['Parker Goss', 7], ['Sydnee Dalton', 8], ['Dawn Smith', 9],
    ['Stew Merdian', 10], ['Chris Phillips', 11], ['Cindy Spurlin', 12],
    ['Bryan Pantoja', 13], ['Justin Johnson', 14], ['Alan Cortez', 15],
    ['Shana Murphy', 16], ['Kari Neal', 17], ['Caroline Horne', 18],
    ['Melissa Miller', 19], ['Michael Lane Wear', 20], ['Lisa Demott', 21],
    ['Jason Cox', 22], ['JJ Collins', 24], ['Griffin Dunn', 37],
  ];
  for (const [name, rank] of expected) {
    check(by[name].rank === rank, `${name} rank ${by[name].rank}, want ${rank}`);
  }
  // Ranks are a permutation of 1..44.
  check(
    rows.map((r) => r.rank).sort((a, b) => a - b).join(',') ===
      Array.from({ length: 44 }, (_, i) => i + 1).join(','),
    'ranks are 1..44'
  );
  // Previous is the seed order for everyone (no snapshot on Night 1).
  for (const r of rows) {
    check(r.previous === NIGHT1_SEED[r.person_id],
      `${r.name} previous ${r.previous}, want seed ${NIGHT1_SEED[r.person_id]}`);
  }
  // No player moves more than 5 from seed — played or sat out.
  for (const r of rows) {
    check(Math.abs(r.rank - r.previous) <= 5,
      `${r.name} moved ${r.rank - r.previous}`);
  }
  // Y flags exactly the players who moved 5+ spots; N the rest.
  for (const r of rows) {
    const moved = Math.abs(r.rank - r.previous);
    check(r.maxMvmt === (moved >= 5 ? 'Y' : 'N'),
      `${r.name} maxMvmt ${r.maxMvmt} for move ${moved}`);
  }
  check(by['Alan Cortez'].maxMvmt === 'N', 'Alan moved 2, flagged N');
  check(by['Wilson Hulett'].maxMvmt === 'N', 'Wilson moved 0, flagged N');
  check(by['Griffin Dunn'].maxMvmt === 'Y', 'Griffin moved exactly 5, flagged Y');
  check(by['JJ Collins'].maxMvmt === 'Y', 'JJ moved exactly 5, flagged Y');
  // Sitters are windowed too: Seth (seed 8, sat out) lands 6th.
  check(by['Seth Berl'].rank === 6, 'sitter Seth lands rank 6');
  check(by['Shana Murphy'].rank === 16, 'sitter Shana lands rank 16');
  // Fallback == explicit seed snapshot: identical output.
  const session = night1Session();
  const explicit = computeStandings({
    league: { id: 5, max_players: 36 },
    roster: NIGHT1_ROSTER,
    sessions: [session],
    prevSnapshot: new Map(Object.entries(NIGHT1_SEED).map(([k, v]) => [+k, v])),
    latestCompleted: session,
    currentAttendees: null,
  });
  check(JSON.stringify(explicit) === JSON.stringify(rows),
    'empty snapshot + seed fallback == explicit seed snapshot');
  // Raw order is unchanged by the cap: sorting the rows by the raw-order
  // keys reproduces the live uncapped order.
  const rawSorted = [...rows].sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.wins !== a.wins) return b.wins - a.wins;
    const pa = a.previous == null ? Infinity : a.previous;
    const pb = b.previous == null ? Infinity : b.previous;
    if (pa !== pb) return pa - pb;
    const ra = a.dupr_rating == null ? -1 : a.dupr_rating;
    const rb = b.dupr_rating == null ? -1 : b.dupr_rating;
    if (rb !== ra) return rb - ra;
    return a.name.localeCompare(b.name);
  });
  const liveOrder = Object.entries(LIVE_UNCAPPED_RANK)
    .sort((a, b) => a[1] - b[1]).map(([id]) => +id);
  check(JSON.stringify(rawSorted.map((r) => r.person_id)) === JSON.stringify(liveOrder),
    'raw order matches the live uncapped order');
  check(maxMovement(36) === 7, 'maxMovement helper is still 20% of the league cap');
}

// ---- (b) Multi-week: cap binds week to week -----------------------------
// 12 players, 12 opted in -> maxMove is 2. Raw order is P12, P11, P1..P10.
{
  const mk = (id, name, dupr) => ({
    person_id: id, name, dupr_id: null, dupr_rating: dupr ?? null,
    joined_at: new Date('2026-11-01'), admin_penalty: 0,
  });
  const match = (a, b, s1, s2) => ({
    kind: 'match', team1_p1: a, team1_p2: null, team2_p1: b, team2_p2: null,
    score1: s1, score2: s2, target_score: 15,
  });
  const roster = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((i) => mk(i, `P${i}`, 5 - i * 0.1));
  const week2 = {
    id: 2, date: '2026-12-10', status: 'completed',
    attendees: new Set([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]),
    matches: [
      match(12, 10, 15, 0), match(11, 9, 15, 1), match(1, 8, 14, 2),
      match(2, 7, 13, 3), match(3, 6, 12, 4), match(4, 5, 11, 5),
    ],
  };
  const prev = new Map([[1, 1], [2, 2], [3, 3], [4, 4], [5, 5], [6, 6],
    [7, 7], [8, 8], [9, 9], [10, 10], [11, 11], [12, 12]]);
  const rows = computeStandings({
    league: { id: 1, max_players: 36 }, roster, sessions: [week2],
    prevSnapshot: prev, latestCompleted: week2, currentAttendees: null,
  });
  const by = byName(rows);
  const expected = [
    ['P1', 1], ['P2', 2], ['P3', 3], ['P4', 4], ['P5', 5], ['P6', 6],
    ['P7', 7], ['P9', 8], ['P11', 9], ['P8', 10], ['P12', 11], ['P10', 12],
  ];
  for (const [name, rank] of expected) {
    check(by[name].rank === rank, `${name} rank ${by[name].rank}, want ${rank}`);
  }
  for (const r of rows) {
    check(Math.abs(r.rank - r.previous) <= 2, `${r.name} moved ${r.rank - r.previous}`);
    check(r.maxMvmt === (Math.abs(r.rank - r.previous) >= 2 ? 'Y' : 'N'),
      `${r.name} maxMvmt ${r.maxMvmt}`);
  }
  check(by['P12'].maxMvmt === 'N', 'P12 moved 1, flagged N');
  check(by['P11'].maxMvmt === 'Y', 'P11 moved exactly 2, flagged Y');
}

// ---- (c) Mid-season joiner: no previous rank, no window -----------------
// Same 12 players plus a joiner (13 opted in -> maxMove is 2).
{
  const mk = (id, name, dupr) => ({
    person_id: id, name, dupr_id: null, dupr_rating: dupr ?? null,
    joined_at: new Date('2026-12-05'), admin_penalty: 0,
  });
  const match = (a, b, s1, s2) => ({
    kind: 'match', team1_p1: a, team1_p2: null, team2_p1: b, team2_p2: null,
    score1: s1, score2: s2, target_score: 15,
  });
  const roster = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((i) => mk(i, `P${i}`, 5 - i * 0.1));
  roster.push(mk(13, 'Joiner', 5.0));
  const week2 = {
    id: 2, date: '2026-12-10', status: 'completed',
    attendees: new Set([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]),
    matches: [
      match(12, 10, 15, 0), match(11, 9, 15, 1), match(1, 8, 14, 2),
      match(2, 7, 13, 3), match(3, 6, 12, 4), match(4, 5, 11, 5),
      match(13, 10, 15, 0),
    ],
  };
  const prev = new Map([[1, 1], [2, 2], [3, 3], [4, 4], [5, 5], [6, 6],
    [7, 7], [8, 8], [9, 9], [10, 10], [11, 11], [12, 12]]);
  const rows = computeStandings({
    league: { id: 1, max_players: 36 }, roster, sessions: [week2],
    prevSnapshot: prev, latestCompleted: week2, currentAttendees: null,
  });
  const by = byName(rows);
  const j = by['Joiner'];
  check(j.previous == null, 'joiner has no previous rank');
  check(j.maxMvmt == null, 'joiner has no maxMvmt flag');
  check(j.rank === 3, `joiner takes rank 3 (nearest free to raw 2), got ${j.rank}`);
  check(by['P12'].rank === 13, `P12 rank ${by['P12'].rank}, want 13 (in window [10,13])`);
  for (const r of rows) {
    if (r.previous != null) {
      check(Math.abs(r.rank - r.previous) <= 2, `${r.name} moved ${r.rank - r.previous}`);
    }
  }
}

// ---- (d) Sitter keeps their spot: windowed by previous rank -------------
// 6 players, 5 opted in on the latest night -> maxMove is 1. A sits out
// with the best frozen E/P and keeps rank 1 through their window.
{
  const mk = (id, name) => ({
    person_id: id, name, dupr_id: null, dupr_rating: null,
    joined_at: new Date('2026-11-01'), admin_penalty: 0,
  });
  const match = (a, b, s1, s2) => ({
    kind: 'match', team1_p1: a, team1_p2: null, team2_p1: b, team2_p2: null,
    score1: s1, score2: s2, target_score: 15,
  });
  const roster = [mk(1, 'A'), mk(2, 'B'), mk(3, 'C'), mk(4, 'D'), mk(5, 'E'), mk(6, 'F')];
  const s0 = {
    id: 1, date: '2026-11-07', status: 'completed',
    attendees: new Set([1, 2, 3, 4, 5, 6]),
    matches: [
      match(1, 2, 15, 5), match(1, 5, 15, 5), match(1, 6, 15, 0),
      match(2, 3, 15, 5), match(2, 4, 15, 5), match(2, 6, 15, 0),
      match(3, 4, 15, 5), match(3, 5, 15, 5), match(4, 5, 15, 5),
    ],
  };
  const s1 = {
    id: 2, date: '2026-11-14', status: 'completed',
    attendees: new Set([2, 3, 4, 5, 6]),
    matches: [
      match(3, 2, 15, 0), match(4, 2, 15, 0), match(3, 5, 15, 5),
      match(4, 5, 15, 5), match(2, 6, 15, 0), match(5, 6, 15, 0),
    ],
  };
  const rows = computeStandings({
    league: { id: 1, max_players: 36 }, roster, sessions: [s0, s1],
    prevSnapshot: new Map([[1, 1], [2, 2], [3, 3], [4, 4], [5, 5], [6, 6]]),
    latestCompleted: s1, currentAttendees: null,
  });
  const by = byName(rows);
  check(by['A'].rank === 1, `sitter A keeps rank 1, got ${by['A'].rank}`);
  check(by['C'].rank === 2, `C rank ${by['C'].rank}, want 2`);
  check(by['B'].rank === 3, `B rank ${by['B'].rank}, want 3`);
  check(by['D'].rank === 4, `D rank ${by['D'].rank}, want 4`);
  check(by['E'].rank === 5, `E rank ${by['E'].rank}, want 5`);
  check(by['F'].rank === 6, `F rank ${by['F'].rank}, want 6`);
  check(by['B'].maxMvmt === 'Y', 'B moved 1 with maxMove 1, flagged Y');
  check(by['C'].maxMvmt === 'Y', 'C moved 1 with maxMove 1, flagged Y');
  check(by['A'].maxMvmt === 'N', 'A moved 0, flagged N');
}

// ---- (e) Augmenting path: a player only gets their window rank by
// displacing a holder -----------------------------------------------
// 5 players, 5 opted in -> maxMove is 1. A (prev 1, raw last) lands at
// rank 2 — inside their window, which the old greedy could not do.
{
  const mk = (id, name) => ({
    person_id: id, name, dupr_id: null, dupr_rating: null,
    joined_at: new Date('2026-11-01'), admin_penalty: 0,
  });
  const match = (a, b, s1, s2) => ({
    kind: 'match', team1_p1: a, team1_p2: null, team2_p1: b, team2_p2: null,
    score1: s1, score2: s2, target_score: 15,
  });
  const roster = [mk(1, 'A'), mk(2, 'B'), mk(3, 'C'), mk(4, 'D'), mk(5, 'E')];
  const week = {
    id: 1, date: '2026-12-03', status: 'completed',
    attendees: new Set([1, 2, 3, 4, 5]),
    matches: [
      match(5, 1, 15, 0), match(5, 2, 15, 0),
      match(4, 1, 15, 1), match(4, 2, 15, 1),
      match(3, 1, 15, 2), match(3, 2, 15, 2),
      match(2, 1, 15, 3),
    ],
  };
  const rows = computeStandings({
    league: { id: 1, max_players: 10 }, roster, sessions: [week],
    prevSnapshot: new Map([[1, 1], [2, 2], [3, 3], [4, 4], [5, 5]]),
    latestCompleted: week, currentAttendees: null,
  });
  const by = byName(rows);
  check(by['B'].rank === 1, `B rank ${by['B'].rank}, want 1`);
  check(by['A'].rank === 2, `A rank ${by['A'].rank}, want 2 (in window [1,2])`);
  check(by['C'].rank === 3, `C rank ${by['C'].rank}, want 3`);
  check(by['D'].rank === 4, `D rank ${by['D'].rank}, want 4`);
  check(by['E'].rank === 5, `E rank ${by['E'].rank}, want 5`);
  check(by['A'].maxMvmt === 'Y', 'A moved 1 with maxMove 1, flagged Y');
  check(by['B'].maxMvmt === 'Y', 'B moved 1 with maxMove 1, flagged Y');
  check(by['C'].maxMvmt === 'N', 'C moved 0, flagged N');
}

// ---- (f) Cap-0 edge: fewer than 5 opted in ---------------------------
// 2 opted in -> maxMove is 0, standings are exactly the previous ranking.
{
  const mk = (id, name) => ({
    person_id: id, name, dupr_id: null, dupr_rating: null,
    joined_at: new Date('2026-11-01'), admin_penalty: 0,
  });
  const match = (a, b, s1, s2) => ({
    kind: 'match', team1_p1: a, team1_p2: null, team2_p1: b, team2_p2: null,
    score1: s1, score2: s2, target_score: 15,
  });
  const roster = [mk(1, 'A'), mk(2, 'B'), mk(3, 'P')];
  const s1 = {
    id: 2, date: '2026-11-14', status: 'completed',
    attendees: new Set([1, 2]),
    matches: [match(2, 1, 15, 0)],
  };
  const rows = computeStandings({
    league: { id: 1, max_players: 36 }, roster, sessions: [s1],
    prevSnapshot: new Map([[1, 1], [2, 2], [3, 3]]),
    latestCompleted: s1, currentAttendees: null,
  });
  const by = byName(rows);
  check(by['A'].rank === 1, `A stays 1 with cap 0, got ${by['A'].rank}`);
  check(by['B'].rank === 2, `B stays 2 with cap 0, got ${by['B'].rank}`);
  check(by['P'].rank === 3, `P stays 3 with cap 0, got ${by['P'].rank}`);
}

console.log(`\n${count} STANDINGS CHECKS PASSED`);
process.exit(0);
