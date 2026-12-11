// Standings — Max Movement cap (spec):
//   maxMove is 20% of the players opted in for the latest night,
//   floored (5 for a 27-player night); before any night completes it
//   is 20% of the league cap. No player moves more than maxMove spots
//   from their previous rank in one week. Final ranks come from an
//   assignment that preserves raw (performance) order wherever the
//   windows allow: players are placed in raw order and each takes the
//   smallest rank inside their window that still leaves a complete
//   matching for the players after them (Kuhn feasibility over the
//   remaining windows), so an inversion of raw order happens only when
//   the windows force it. A player who played has the ranks inside
//   [previous - maxMove, previous + maxMove]; a player who sat out has
//   the ranks inside [previous, previous + maxMove] — absent players
//   CANNOT move up — unless they carry a miss penalty (missed 2 or
//   more), in which case their window is [previous + maxMove, n]:
//   the enforced drop, at least maxMove places down, on top of the
//   2.5-point penalty (a first miss keeps [previous, previous +
//   maxMove] and stays free). A player who has not played any night
//   in the window (played == 0) goes to the bottom: their window is
//   [n - maxMove, n] — the bottom band, widened only so every
//   bottom-group player fits — ordered within the band by previous
//   rank ascending, no previous rank last. A newcomer with no previous
//   rank who HAS played is capped the same way ([n - maxMove, n]).
//   Raw order is E/P Diff% -
//   Penalty desc, wins desc, previous rank asc, DUPR desc, name asc.
//   The Max Mvmt flag is 'Y' for a player who moved exactly maxMove
//   spots from their previous rank, otherwise 'N' — a player who
//   played and an absent player who was enforced-dropped are both
//   measured that way (an absent player who drops the full maxMove
//   shows Y); a first-miss absent player is N, as is a newcomer who
//   sat out; a newcomer who played is measured from the bottom (n).
//   No '*' and no null after a night completes.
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
    latestCompletedAttendees: new Set(NIGHT1_ATTENDEES),
    ...(opts || {}),
  });
}

// ---- (a) Night 1: the cap is 5 (27 opted in), raw order preserved
// wherever the windows allow ------------------------------------------
// Expected table (Alan, 2026-12-03; updated 2026-12-10 for the cap
// being absolute): every played player stays inside their window
// [seed - 5, seed + 5] — nobody is deferred or overridden to make
// room for the bottom group. The 17 who sat out (played == 0) take
// the ranks left over after the played players are assigned, in
// seed order, so they interleave with the played players wherever
// the windows leave gaps: Seth (seed 8) takes the lowest leftover
// rank, 11; Shana (11) 14; Chris (12) 16; Cindy (13) 18; Kari (14)
// 20; Caroline (16) 28; Melissa (19) 30; Jason (21) 31; Wanda (23)
// 33; Jessie (25) 36; Bryan Gibson (33) 38; Karen (35) 39; Laura
// (36) 40; Michele (38) 41; Donna (41) 42; Jessica (43) 43; Tom
// (44) 44. The played players who used to be deferred (Ciera seed
// 34, Lacey 37, Angela 39, David 40, Griffin 42) stay in their
// windows now: Ciera 29, Lacey 32, Angela 34, David 35, Griffin 37
// — each moved exactly 5, flagged Y. Flag counts: 0 '*', 21 'N',
// 23 'Y'. Sydnee (raw 12, 80%) finishes ahead of Dawn (raw 19,
// 63.3%) — same court, Sydnee outscored Dawn — and Dawn finishes
// behind Zell, Justin, Oscar, Parker, Sydnee and Ryley. (Dawn ahead
// of Stew is forced by the windows: Dawn's window caps at 10 and
// Stew's floor is 10, so no feasible assignment puts Stew ahead of
// Dawn — see section (i).)
{
  const rows = night1Rows();
  const by = byName(rows);
  const expected = [
    ['Wilson Hulett', 1, 'N'], ['Zell Ellerson', 2, 'Y'], ['Oscar Godinez', 3, 'N'],
    ['Justin Johnson', 4, 'Y'], ['Parker Goss', 5, 'Y'], ['Sydnee Dalton', 6, 'N'],
    ['Karl Benzio', 7, 'Y'], ['Ryley McCoy', 8, 'Y'], ['Dawn Smith', 9, 'N'],
    ['Stew Merdian', 10, 'Y'], ['Seth Berl', 11, 'N'], ['Alan Cortez', 12, 'Y'],
    ['Bryan Pantoja', 13, 'Y'], ['Shana Murphy', 14, 'N'], ['Jamie Lowery', 15, 'Y'],
    ['Chris Phillips', 16, 'N'], ['Lisa Demott', 17, 'Y'], ['Cindy Spurlin', 18, 'N'],
    ['Michael Lane Wear', 19, 'Y'], ['Kari Neal', 20, 'N'], ['Kimberly Johnson', 21, 'Y'],
    ['Jackson Edwards', 22, 'Y'], ['Erubey Rosario', 23, 'Y'], ['JJ Collins', 24, 'Y'],
    ['Linda Berl', 25, 'Y'], ['Alma Reyes', 26, 'Y'], ['Jana Wear', 27, 'Y'],
    ['Caroline Horne', 28, 'N'], ['Ciera Avera', 29, 'Y'], ['Melissa Miller', 30, 'N'],
    ['Jason Cox', 31, 'N'], ['Lacey Herndon', 32, 'Y'], ['Wanda Oliver', 33, 'N'],
    ['Angela Kiminas', 34, 'Y'], ['David Walden', 35, 'Y'], ['Jessie Guerrero', 36, 'N'],
    ['Griffin Dunn', 37, 'Y'], ['Bryan Gibson', 38, 'N'], ['Karen Susan Womble', 39, 'N'],
    ['Laura Bryson', 40, 'N'], ['Michele Rumbaugh', 41, 'N'], ['Donna Bennett', 42, 'N'],
    ['Jessica Mothershed', 43, 'N'], ['Tom Mothershed', 44, 'N'],
  ];
  for (const [name, rank, flag] of expected) {
    check(by[name].rank === rank, `${name} rank ${by[name].rank}, want ${rank}`);
    check(by[name].maxMvmt === flag, `${name} maxMvmt ${by[name].maxMvmt}, want ${flag}`);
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
  // No PLAYED player moves more than 5 from seed, and no sitter
  // moves up — no exceptions: the cap is absolute for played
  // players (Ciera seed 34 -> 29, Lacey 37 -> 32, Angela 39 -> 34,
  // David 40 -> 35, Griffin 42 -> 37 — each moved exactly 5 inside
  // their window). Sitters (played == 0) take leftover ranks in
  // seed order, so they can move DOWN more than 5 — that is the
  // rule (Seth seed 8 -> 11 is only 3, but Caroline seed 16 -> 28
  // and Jason seed 21 -> 31 moved further down into leftover ranks).
  for (const r of rows) {
    if (NIGHT1_ATTENDEES.has(r.person_id)) {
      check(Math.abs(r.rank - r.previous) <= 5,
        `${r.name} moved ${r.rank - r.previous}`);
    }
    if (!NIGHT1_ATTENDEES.has(r.person_id)) {
      check(r.rank >= r.previous, `sitter ${r.name} moved up (${r.previous} -> ${r.rank})`);
    }
  }
  // Flags are Yes or No only: 'Y' for moved exactly 5, 'N' otherwise.
  // Absent players and blocked players are 'N', not '*'.
  const flagOf = (r) => {
    if (!NIGHT1_ATTENDEES.has(r.person_id)) return 'N';
    const finalMove = r.rank - r.previous;
    if (Math.abs(finalMove) === 5) return 'Y';
    return 'N';
  };
  for (const r of rows) {
    check(r.maxMvmt === flagOf(r),
      `${r.name} maxMvmt ${r.maxMvmt}, want ${flagOf(r)}`);
  }
  const counts = { '*': 0, N: 0, Y: 0 };
  for (const r of rows) counts[r.maxMvmt]++;
  check(counts['*'] === 0 && counts.N === 21 && counts.Y === 23,
    `flag counts ${JSON.stringify(counts)}, want {"*":0,"N":21,"Y":23}`);
  // Spot checks on the three kinds of flag.
  check(by['Alan Cortez'].maxMvmt === 'Y', 'Alan moved exactly 5, flagged Y');
  check(by['Wilson Hulett'].maxMvmt === 'N', 'Wilson moved 0, flagged N');
  check(by['Griffin Dunn'].maxMvmt === 'Y', 'Griffin moved exactly 5 (seed 42 -> 37), flagged Y');
  check(by['JJ Collins'].maxMvmt === 'Y', 'JJ moved exactly 5, flagged Y');
  check(by['Karl Benzio'].maxMvmt === 'Y', 'Karl moved exactly 5 (2 -> 7), flagged Y');
  check(by['Michael Lane Wear'].maxMvmt === 'Y', 'Michael moved exactly 5 (24 -> 19), flagged Y');
  check(by['Kimberly Johnson'].maxMvmt === 'Y', 'Kimberly moved exactly 5 (26 -> 21), flagged Y');
  check(by['Dawn Smith'].maxMvmt === 'N', 'Dawn blocked (raw 19, final 9, seed 5), flagged N');
  check(by['Ciera Avera'].maxMvmt === 'Y', 'Ciera moved exactly 5 (seed 34 -> 29), flagged Y');
  check(by['Seth Berl'].maxMvmt === 'N', 'Seth sat out, flagged N');
  // Sitters (played == 0) take leftover ranks in seed order: Seth
  // (seed 8) lands 11th, Shana (seed 11) lands 14th, Chris (seed
  // 12) lands 16th — the best-ranked never-played player is highest
  // among them (Alan, 2026-12-10: "mika should be the highest with
  // out playing at the bottom").
  check(by['Seth Berl'].rank === 11, 'sitter Seth lands rank 11');
  check(by['Shana Murphy'].rank === 14, 'sitter Shana lands rank 14');
  check(by['Chris Phillips'].rank === 16, 'sitter Chris lands rank 16');
  // Fallback == explicit seed snapshot: identical output.
  const session = night1Session();
  const explicit = computeStandings({
    league: { id: 5, max_players: 36 },
    roster: NIGHT1_ROSTER,
    sessions: [session],
    prevSnapshot: new Map(Object.entries(NIGHT1_SEED).map(([k, v]) => [+k, v])),
    latestCompleted: session,
    latestCompletedAttendees: new Set(NIGHT1_ATTENDEES),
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
    prevSnapshot: prev, latestCompleted: week2, latestCompletedAttendees: null,
  });
  const by = byName(rows);
  const expected = [
    ['P1', 1], ['P2', 2], ['P3', 3], ['P4', 4], ['P5', 5], ['P6', 6],
    ['P7', 7], ['P8', 8], ['P11', 9], ['P12', 10], ['P9', 11], ['P10', 12],
  ];
  for (const [name, rank] of expected) {
    check(by[name].rank === rank, `${name} rank ${by[name].rank}, want ${rank}`);
  }
  for (const r of rows) {
    check(Math.abs(r.rank - r.previous) <= 2, `${r.name} moved ${r.rank - r.previous}`);
  }
  // Flags are Yes or No only: 'Y' for moved exactly 2, otherwise
  // 'N'. P1..P7 would each have dropped 2 but stayed put because
  // P11/P12 were capped below them, so they are 'N'.
  for (const r of rows) {
    const finalMove = r.rank - r.previous;
    const want = Math.abs(finalMove) === 2 ? 'Y' : 'N';
    check(r.maxMvmt === want, `${r.name} maxMvmt ${r.maxMvmt}, want ${want}`);
  }
  check(by['P12'].maxMvmt === 'Y', 'P12 moved exactly 2 (12 -> 10), flagged Y');
  check(by['P11'].maxMvmt === 'Y', 'P11 moved exactly 2, flagged Y');
  check(by['P1'].maxMvmt === 'N', 'P1 would have dropped 2 but stayed put, flagged N');
}

// ---- (c) Mid-season joiner: capped to the bottom, not free --------
// Same 12 players plus a joiner (13 opted in -> maxMove is 2). The
// joiner played and scored 100%, so on raw order she is 3rd — but she
// started at the bottom (no previous rank), so her window is
// [n - maxMove, n] = [11, 13]: at most 2 spots up from the bottom in
// her first night. She takes rank 13 — taking 11 or 12 would strand
// P9/P10 (their windows floor at 7 and 8 and the low ranks are all
// needed by capped players), so the feasibility check holds her at
// the bottom. Her Previous stays null (shown as "—") and her flag is
// measured from the bottom: she moved 0 spots from rank 13, so 'N'.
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
    prevSnapshot: prev, latestCompleted: week2, latestCompletedAttendees: null,
  });
  const by = byName(rows);
  const j = by['Joiner'];
  check(j.previous == null, 'joiner has no previous rank');
  check(j.maxMvmt === 'N', `joiner played but did not move the max from the bottom, flagged ${j.maxMvmt}`);
  check(j.rank === 13, `joiner takes rank 13 (bottom window [11,13], feasibility holds her there), got ${j.rank}`);
  check(by['P12'].rank === 10, `P12 rank ${by['P12'].rank}, want 10 (in window [10,13])`);
  check(by['P11'].rank === 9, `P11 rank ${by['P11'].rank}, want 9 (in window [9,13])`);
  for (const r of rows) {
    if (r.previous != null) {
      check(Math.abs(r.rank - r.previous) <= 2, `${r.name} moved ${r.rank - r.previous}`);
    }
  }
  // The joiner did NOT jump to the top on her 100%: her rank is inside
  // [11, 13] — at most maxMove spots up from the bottom (13).
  check(j.rank >= 11 && j.rank <= 13, `joiner rank ${j.rank} is inside the bottom window [11,13]`);
}

// ---- (c2) Aholiba: a played newcomer who scores well is capped -----
// Regression for Night 2 (Mon Dec 7, Session 10): Aholiba Dillard
// played her first league night, scored 53/60 (88.333%), had no
// previous rank and no starting rank — and the old code left her
// unconstrained, so she landed 3rd. She is anchored at the roster
// bottom ([51, 55]) and takes the smallest rank in it, 51. She must
// NOT be in the top 3, and her flag is measured from the bottom:
// 55 -> 51 is exactly maxMove 4, so Y. The 32 who sat out Night 2
// have played == 0 and take the leftover ranks in previous-rank
// order (P23 first among them).
{
  const mk = (id, name, dupr) => ({
    person_id: id, name, dupr_id: null, dupr_rating: dupr ?? null,
    joined_at: new Date('2026-11-01'), admin_penalty: 0,
  });
  const match = (a, b, s1, s2) => ({
    kind: 'match', team1_p1: a, team1_p2: null, team2_p1: b, team2_p2: null,
    score1: s1, score2: s2, target_score: 15,
  });
  // 55 players: 54 with a snapshot rank (prev 1..54) plus Aholiba
  // (no previous rank). Night 2: 23 opted in -> maxMove is 4.
  // Aholiba beats everyone on E/P (53/60) but is capped to [51, 55].
  const roster = [];
  for (let i = 1; i <= 54; i++) roster.push(mk(i, `P${i}`, 5 - i * 0.05));
  roster.push(mk(55, 'Aholiba Dillard', 3.0));
  const attendees = new Set();
  for (let i = 1; i <= 22; i++) attendees.add(i);
  attendees.add(55); // Aholiba played Night 2
  const matches = [];
  // Aholiba wins 53-7 across her games; the other 21 players split
  // low scores so their raw order stays behind hers on E/P.
  matches.push(match(55, 1, 15, 2), match(55, 2, 15, 2), match(55, 3, 15, 2), match(55, 4, 8, 1));
  for (let i = 5; i <= 21; i += 2) matches.push(match(i, i + 1, 10, 8));
  const week2 = {
    id: 10, date: '2026-12-07', status: 'completed',
    attendees, matches,
  };
  const prev = new Map();
  for (let i = 1; i <= 54; i++) prev.set(i, i);
  const rows = computeStandings({
    league: { id: 5, max_players: 36 }, roster, sessions: [week2],
    prevSnapshot: prev, latestCompleted: week2, latestCompletedAttendees: null,
  });
  const by = byName(rows);
  const a = by['Aholiba Dillard'];
  check(a.previous == null, 'Aholiba has no previous rank');
  check(a.rank === 51,
    `Aholiba rank ${a.rank}, want 51 (bottom anchor [51,55], smallest rank in it — not the top 3)`);
  check(a.rank !== 3, `Aholiba is not 3rd, got rank ${a.rank}`);
  check(a.maxMvmt === 'N' || a.maxMvmt === 'Y',
    `Aholiba flag is Y or N, got ${a.maxMvmt}`);
  // She moved from the bottom (55) to her rank: moved exactly 4
  // spots only if she landed on 51 — she landed on 51, so Y.
  check(a.maxMvmt === (a.rank === 51 ? 'Y' : 'N'),
    `Aholiba flag ${a.maxMvmt} matches her move from the bottom (rank ${a.rank})`);
  // Nobody who PLAYED moved more than 4 from their previous rank.
  // The never-played players (played == 0) take leftover ranks in
  // previous-rank order and are exempt from the cap.
  for (const r of rows) {
    if (r.previous != null && r.played >= 1) {
      check(Math.abs(r.rank - r.previous) <= 4, `${r.name} moved ${r.rank - r.previous}`);
    }
  }
  // The never-played players take the leftover ranks in
  // previous-rank order: P23 first among them, P54 last.
  const neverRanks = rows.filter((r) => r.played === 0).sort((x, y) => x.rank - y.rank);
  check(neverRanks[0].name === 'P23' && neverRanks[neverRanks.length - 1].name === 'P54',
    `never-played order: first ${neverRanks[0].name}, last ${neverRanks[neverRanks.length - 1].name}, want P23 first, P54 last`);
  for (let i = 1; i < neverRanks.length; i++) {
    check(neverRanks[i].previous > neverRanks[i - 1].previous,
      `never-played order: ${neverRanks[i - 1].name} (prev ${neverRanks[i - 1].previous}) ahead of ${neverRanks[i].name} (prev ${neverRanks[i].previous})`);
  }
  // Every flag is Y or N — no '*' and no null after the night.
  for (const r of rows) {
    check(r.maxMvmt === 'Y' || r.maxMvmt === 'N',
      `${r.name} maxMvmt ${r.maxMvmt}, want Y or N`);
  }
}

// ---- (c3) Bottom window widens so every bottom-group player fits -----
// maxMove is 0 (2 opted in) and two newcomers played. A single-rank
// window [n, n] cannot hold them both, so the fallback widens the
// anchor to [2, 3] (relaxedBy 1) and A and B take 2 and 3 in raw
// order. M, who sat out both sessions, is never-played
// (played == 0), so she takes the leftover rank — rank 1. That is a
// degenerate 3-player shape (maxMove 0): in a real league the anchor
// band is 5 wide and the leftover ranks sit below the played
// players, so a never-played player does not land on top. The point
// of this fixture is that the table computes instead of throwing.
// Two completed sessions with an empty snapshot, so the seed baseline
// does not apply and all three players have no previous rank.
{
  const mk = (id, name) => ({
    person_id: id, name, dupr_id: null, dupr_rating: null,
    joined_at: new Date('2026-11-01'), admin_penalty: 0,
  });
  const match = (a, b, s1, s2) => ({
    kind: 'match', team1_p1: a, team1_p2: null, team2_p1: b, team2_p2: null,
    score1: s1, score2: s2, target_score: 15,
  });
  const roster = [mk(1, 'A'), mk(2, 'B'), mk(3, 'M')];
  const sessions = [
    {
      id: 1, date: '2026-11-07', status: 'completed',
      attendees: new Set([1, 2]),
      matches: [match(1, 2, 15, 5)],
    },
    {
      id: 2, date: '2026-11-14', status: 'completed',
      attendees: new Set([1, 2]),
      matches: [match(1, 2, 15, 5)],
    },
  ];
  const rows = computeStandings({
    league: { id: 1, max_players: 36 }, roster, sessions,
    prevSnapshot: new Map(), latestCompleted: sessions[1],
    latestCompletedAttendees: new Set([1, 2]),
  });
  const by = byName(rows);
  check(by['A'].previous == null && by['B'].previous == null && by['M'].previous == null,
    'all three have no previous rank (empty snapshot, no seed baseline)');
  // No throw, ranks are a permutation of 1..3. The fallback widened
  // the newcomer anchor from [3, 3] to [2, 3] (relaxedBy 1) so A
  // and B fit in raw order, and M takes the leftover rank 1.
  check(rows.map((r) => r.rank).sort().join(',') === '1,2,3',
    `ranks are 1..3, got ${rows.map((r) => r.rank).sort().join(',')}`);
  check(by['A'].rank === 2 && by['B'].rank === 3 && by['M'].rank === 1,
    `A=${by['A'].rank}, B=${by['B'].rank}, M=${by['M'].rank}, want A=2, B=3, M=1 (anchor widened, M takes the leftover rank)`);
  check(rows.relaxedBy === 1 && rows.dropSkipped === true,
    `c3 fallback: relaxedBy ${rows.relaxedBy}, dropSkipped ${rows.dropSkipped}, want 1/true (anchor widened to fit two newcomers)`);
  for (const r of rows) {
    check(r.maxMvmt === 'Y' || r.maxMvmt === 'N',
      `${r.name} maxMvmt ${r.maxMvmt}, want Y or N`);
  }
}

// ---- (c4) Bottom band pinned by start-rank sitters: JJ Collins -----
// Regression for the live failure on 2026-12-08 22:24 EST: the
// standings endpoint threw "No rank within the 4-spot cap for JJ
// Collins — standings cannot be computed." Root cause: three played
// newcomers (Aholiba, Patti, Rose) share the bottom window [54, 58]
// with three sitters placed by hand at the very bottom (Frank
// start_rank 56, Alberto 57, Jezer 58) — six players confined to a
// five-rank band, so no complete matching exists and the greedy
// throws at the first player it processes (JJ, first in raw order
// on 100% E/P). The Dec 8 fix widened the newcomer window just
// enough ([53, 58]) that the band holds all six. 58 on the roster,
// 22 played on Night 2 -> maxMove is 4.
// Updated 2026-12-10 for the absolute cap: the played newcomers
// (Aholiba, Patti, Rose) stay in their anchor [54, 58] — Aholiba
// 54, Rose 55, Patti 56, in raw order — and the never-played
// players take the leftover ranks in previous-rank order (F20 20,
// Frank 46, Alberto 47, Jezer 48, N0..N6 49-53, 57, 58). F20 never
// played (played == 0), so he takes the smallest leftover rank
// instead of his old enforced drop to 24 — and JJ, whose window is
// [20, 28], stays at 24.
{
  const mk = (id, name, dupr, opts) => ({
    person_id: id, name, dupr_id: null, dupr_rating: dupr ?? null,
    joined_at: new Date((opts && opts.joined) || '2026-11-01'),
    admin_penalty: 0,
    start_rank: (opts && opts.start_rank) || null,
  });
  const match = (a, b, s1, s2) => ({
    kind: 'match', team1_p1: a, team1_p2: null, team2_p1: b, team2_p2: null,
    score1: s1, score2: s2, target_score: 10,
  });
  // Snapshot ranks 1..45 except 24 (JJ). Fillers get person_ids 101+.
  const roster = [];
  const prev = new Map();
  const fillerByRank = new Map();
  for (let r = 1; r <= 45; r++) {
    if (r === 24) continue;
    const id = 100 + r;
    roster.push(mk(id, `F${r}`, 3.0));
    prev.set(id, r);
    fillerByRank.set(r, id);
  }
  roster.push(mk(39, 'JJ Collins', 3.3));
  prev.set(39, 24);
  // Played newcomers (no previous rank; joined before Night 2).
  roster.push(mk(55, 'Aholiba Dillard', 3.0, { joined: '2026-12-07' }));
  roster.push(mk(60, 'Patti Merdian', 2.477, { joined: '2026-12-04' }));
  roster.push(mk(64, 'Rose Schwartz', 3.592, { joined: '2026-12-07' }));
  // Bottom start-rank sitters (joined after Night 2). Under the
  // miss rule (Alan, 2026-12-10: every completed session not played
  // counts, whenever they joined), they missed BOTH nights, so they
  // carry a 2.5 penalty and the enforced drop applies from their
  // start rank: Frank 56 -> 58, Alberto 57 -> 58 (taken, so 57),
  // Jezer 58 -> 58 (taken twice, so 56 — the Pass 1 collision rule
  // takes the next free rank BELOW the target).
  roster.push(mk(65, 'Frank Jacob-Morales', 3.0, { joined: '2026-12-08', start_rank: 56 }));
  roster.push(mk(66, 'Alberto Lopez', 2.5, { joined: '2026-12-08', start_rank: 57 }));
  roster.push(mk(67, 'Jezer', 3.0, { joined: '2026-12-08', start_rank: 58 }));
  // Sat-out newcomers (no previous rank, joined after Night 2).
  for (let i = 0; i < 7; i++) {
    roster.push(mk(200 + i, `N${i}`, 2.5, { joined: '2026-12-08' }));
  }
  check(roster.length === 58, `roster is 58, got ${roster.length}`);
  // Night 1 (2026-12-03): JJ + fillers prev 21..23, 25..45 (25 players).
  // JJ wins 6x 10-0 -> 60/60, 6 wins, E/P 100% (first in raw order).
  // Filler F20 sits out BOTH nights (missed 2) so it enforced-drops
  // to rank 24 in Pass 1 — the live Caroline Horne, whose drop to 24
  // is why JJ lands on 25 instead of 24.
  const n1Fillers = [21, 22, 23];
  for (let r = 25; r <= 45; r++) n1Fillers.push(r);
  const n1Matches = [];
  for (const r of [25, 26, 27, 28, 29, 30]) {
    n1Matches.push(match(39, fillerByRank.get(r), 10, 0));
  }
  // The other Night 1 fillers split 10-7 games so nobody else is 100%.
  const n1Rest = n1Fillers.filter((r) => r < 25 || r > 30);
  for (let i = 0; i + 1 < n1Rest.length; i += 2) {
    n1Matches.push(match(fillerByRank.get(n1Rest[i]), fillerByRank.get(n1Rest[i + 1]), 10, 7));
  }
  const night1 = {
    id: 9, date: '2026-12-03', status: 'completed',
    attendees: new Set([39, ...n1Fillers.map((r) => fillerByRank.get(r))]),
    matches: n1Matches,
  };
  // Night 2 (2026-12-07): Aholiba, Patti, Rose + fillers prev 1..19 (22 players).
  const n2Fillers = [];
  for (let r = 1; r <= 19; r++) n2Fillers.push(fillerByRank.get(r));
  const n2Matches = [];
  // Aholiba 53/60 (88.3%): wins 10-7 five times, loses 3-10 once.
  const ahOpp = n2Fillers.slice(0, 6);
  for (let i = 0; i < 5; i++) n2Matches.push(match(55, ahOpp[i], 10, 7));
  n2Matches.push(match(55, ahOpp[5], 3, 10));
  // Patti and Rose: 3 wins, 3 losses each (51/60, 85%).
  const paOpp = n2Fillers.slice(6, 12);
  for (let i = 0; i < 3; i++) n2Matches.push(match(60, paOpp[i], 10, 7));
  for (let i = 3; i < 6; i++) n2Matches.push(match(60, paOpp[i], 7, 10));
  const roOpp = n2Fillers.slice(12, 18);
  for (let i = 0; i < 3; i++) n2Matches.push(match(64, roOpp[i], 10, 7));
  for (let i = 3; i < 6; i++) n2Matches.push(match(64, roOpp[i], 7, 10));
  // The last filler plays one 10-7 game so everyone has a result.
  n2Matches.push(match(n2Fillers[18], n2Fillers[0], 10, 7));
  const night2 = {
    id: 10, date: '2026-12-07', status: 'completed',
    attendees: new Set([55, 60, 64, ...n2Fillers]),
    matches: n2Matches,
  };
  // This threw on the old code ("No rank within the 4-spot cap for
  // JJ Collins"). With the fix it must compute.
  let rows;
  try {
    rows = computeStandings({
      league: { id: 5, max_players: 36 }, roster, sessions: [night1, night2],
      prevSnapshot: prev, latestCompleted: night2,
      latestCompletedAttendees: night2.attendees,
    });
  } catch (e) {
    check(false, `standings must compute (JJ Collins regression), threw: ${e.message}`);
    rows = [];
  }
  check(rows.length === 58, `58 standings rows, got ${rows.length}`);
  const by = byName(rows);
  check(by['JJ Collins'].rank >= 20 && by['JJ Collins'].rank <= 28,
    `JJ Collins rank ${by['JJ Collins'].rank} is inside his window [20,28]`);
  check(by['JJ Collins'].rank === 24,
    `JJ Collins rank ${by['JJ Collins'].rank}, want 24 (previous rank, inside his window)`);
  check(by['F20'].rank === 20,
    `F20 (never played) rank ${by['F20'].rank}, want 20 (smallest leftover rank, first among the never-played players — not the old enforced drop to 24)`);
  // The played newcomers stay in their anchor [54, 58] in raw order
  // (Aholiba 54, Rose 55, Patti 56) — not mid-table on their high
  // Night 2 scores. The never-played players take the leftover ranks
  // in previous-rank order (F20 20, Frank 46, Alberto 47, Jezer 48,
  // N0..N4 49-53, N5 57, N6 58) — interleaved with the played
  // newcomers wherever the windows fall.
  for (const n of ['Aholiba Dillard', 'Patti Merdian', 'Rose Schwartz']) {
    check(by[n].rank >= 54 && by[n].rank <= 58,
      `played newcomer ${n} rank ${by[n].rank} is inside the bottom anchor [54,58]`);
  }
  check(by['Aholiba Dillard'].rank === 54,
    `Aholiba rank ${by['Aholiba Dillard'].rank}, want 54 (first in raw order, smallest rank in the anchor)`);
  check(by['Rose Schwartz'].rank === 55,
    `Rose rank ${by['Rose Schwartz'].rank}, want 55 (second in raw order)`);
  check(by['Patti Merdian'].rank === 56,
    `Patti rank ${by['Patti Merdian'].rank}, want 56 (third in raw order)`);

  check(by['Frank Jacob-Morales'].rank === 46,
    `Frank rank ${by['Frank Jacob-Morales'].rank}, want 46 (never played, ordered by start_rank 56)`);
  check(by['Alberto Lopez'].rank === 47,
    `Alberto rank ${by['Alberto Lopez'].rank}, want 47 (never played, ordered by start_rank 57)`);
  check(by['Jezer'].rank === 48,
    `Jezer rank ${by['Jezer'].rank}, want 48 (never played, ordered by start_rank 58)`);
  const newcomerRanks = [49, 50, 51, 52, 53, 57, 58];
  for (let i = 0; i <= 6; i++) {
    check(by[`N${i}`].rank === newcomerRanks[i],
      `sat-out newcomer N${i} rank ${by[`N${i}`].rank}, want ${newcomerRanks[i]} (never played, no previous rank, last in DUPR/name order)`);
  }
  // Ranks are a permutation of 1..58 and every flag is Y or N.
  check(rows.map((r) => r.rank).sort((a, b) => a - b).join(',') ===
    Array.from({ length: 58 }, (_, i) => i + 1).join(','),
    'ranks are a permutation of 1..58');
  for (const r of rows) {
    check(r.maxMvmt === 'Y' || r.maxMvmt === 'N',
      `${r.name} maxMvmt ${r.maxMvmt}, want Y or N`);
  }
  // Nobody who PLAYED moved more than maxMove (4), and no sitter
  // moved up. Never-played players take leftover ranks in
  // previous-rank order and are exempt from the cap — they can move
  // more than maxMove either way (Frank 56 -> 46, Alberto 57 -> 47,
  // Jezer 58 -> 48 all moved up into leftover ranks; F20 20 -> 20
  // stayed put).
  for (const r of rows) {
    if (r.previous != null && r.played >= 1) {
      check(Math.abs(r.rank - r.previous) <= 4,
        `${r.name} moved ${r.rank - r.previous} (prev ${r.previous})`);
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
    latestCompleted: s1, latestCompletedAttendees: null,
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
  check(by['A'].maxMvmt === 'N', 'A sat out, flagged N (absent players CANNOT move up)');
}

// ---- (e) Greedy + feasibility: a player only keeps their window rank
// when the rest can still be matched ---------------------------------
// 5 players, 5 opted in -> maxMove is 1. A (prev 1, raw last) keeps
// rank 1: B cannot take rank 1 without stranding A (A's window is
// [1,2] and 2 is taken by C), so the feasibility check holds B back.
// C (raw 1, prev 3) takes rank 2, B rank 3, D rank 4, E rank 5 —
// everyone inside their window, raw order preserved where the windows
// allow (E and D, both 100%, stay below C because their windows floor
// at 4 and 5).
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
    latestCompleted: week, latestCompletedAttendees: null,
  });
  const by = byName(rows);
  check(by['A'].rank === 1, `A rank ${by['A'].rank}, want 1 (kept: B taking 1 would strand A)`);
  check(by['C'].rank === 2, `C rank ${by['C'].rank}, want 2`);
  check(by['B'].rank === 3, `B rank ${by['B'].rank}, want 3`);
  check(by['D'].rank === 4, `D rank ${by['D'].rank}, want 4`);
  check(by['E'].rank === 5, `E rank ${by['E'].rank}, want 5`);
  check(by['A'].maxMvmt === 'N', 'A blocked (raw 5, final 1, prev 1), flagged N');
  check(by['C'].maxMvmt === 'Y', 'C moved 1 with maxMove 1, flagged Y');
  check(by['B'].maxMvmt === 'Y', 'B moved 1 with maxMove 1, flagged Y');
  check(by['D'].maxMvmt === 'N', 'D blocked (raw 2, final 4, prev 4), flagged N');
  check(by['E'].maxMvmt === 'N', 'E blocked (raw 3, final 5, prev 5), flagged N');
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
    latestCompleted: s1, latestCompletedAttendees: null,
  });
  const by = byName(rows);
  check(by['A'].rank === 1, `A stays 1 with cap 0, got ${by['A'].rank}`);
  check(by['B'].rank === 2, `B stays 2 with cap 0, got ${by['B'].rank}`);
  check(by['P'].rank === 3, `P stays 3 with cap 0, got ${by['P'].rank}`);
}

// ---- (g) Miss Cur Game Day ------------------------------------------
// "Miss Cur Game Day" is read against the latest COMPLETED game day,
// not the upcoming one: a player who played it shows false, a player
// who sat out shows true. A player who joined the roster after that
// night still shows true — they did not play it (Alan, 2026-12-10:
// every completed session not played counts, whenever they joined).
// Before any night completes, it is false for everyone.
{
  const rows = night1Rows();
  for (const r of rows) {
    const want = !NIGHT1_ATTENDEES.has(r.person_id);
    check(r.missCurGameDay === want,
      `${r.name} missCurGameDay ${r.missCurGameDay}, want ${want}`);
  }
  const played = rows.filter((r) => !r.missCurGameDay).length;
  const missed = rows.filter((r) => r.missCurGameDay).length;
  check(played === 27 && missed === 17,
    `Night 1 missCurGameDay: ${played} played / ${missed} sat out, want 27 / 17`);
}
{
  const mk = (id, name, joined) => ({
    person_id: id, name, dupr_id: null, dupr_rating: null,
    joined_at: new Date(joined), admin_penalty: 0,
  });
  const match = (a, b, s1, s2) => ({
    kind: 'match', team1_p1: a, team1_p2: null, team2_p1: b, team2_p2: null,
    score1: s1, score2: s2, target_score: 15,
  });
  // Week 1 completed 2026-12-03 with A and B playing; C sat out;
  // Jeff joined the roster 2026-12-04, after the night — under the
  // miss rule he still missed it (1 miss, first miss free).
  const roster = [
    mk(1, 'A', '2026-11-01'), mk(2, 'B', '2026-11-01'),
    mk(3, 'C', '2026-11-01'), mk(4, 'Jeff', '2026-12-04'),
  ];
  const week1 = {
    id: 1, date: '2026-12-03', status: 'completed',
    attendees: new Set([1, 2]), matches: [match(1, 2, 15, 5)],
  };
  const rows = computeStandings({
    league: { id: 1, max_players: 36 }, roster, sessions: [week1],
    prevSnapshot: new Map(), latestCompleted: week1,
    latestCompletedAttendees: new Set([1, 2]),
  });
  const by = byName(rows);
  check(by['A'].missCurGameDay === false, 'A played, missCurGameDay false');
  check(by['B'].missCurGameDay === false, 'B played, missCurGameDay false');
  check(by['C'].missCurGameDay === true, 'C sat out, missCurGameDay true');
  check(by['C'].missed === 1, 'C has 1 miss');
  check(by['Jeff'].missCurGameDay === true,
    'Jeff joined after the night, missCurGameDay true (he did not play it)');
  check(by['Jeff'].missed === 1, 'Jeff has 1 miss (joined after the night — still counts)');
}
{
  const mk = (id, name) => ({
    person_id: id, name, dupr_id: null, dupr_rating: null,
    joined_at: new Date('2026-11-01'), admin_penalty: 0,
  });
  const rows = computeStandings({
    league: { id: 1, max_players: 36 },
    roster: [mk(1, 'A'), mk(2, 'B')],
    sessions: [],
    prevSnapshot: new Map(), latestCompleted: null,
    latestCompletedAttendees: null,
  });
  for (const r of rows) {
    check(r.missCurGameDay === false,
      `${r.name} missCurGameDay false before any night completes`);
  }
}

// ---- (h) Frozen seed: a finished night's table must not drift --------
// Night 1's "Previous" is the seed order. It was recomputed live from
// the current roster/ratings on every read, so after Night 1 Angela
// Kiminas's DUPR changed 2.8 -> 3.0 (seed 39 -> 33) and Jeff Dowell
// joined the roster (44 -> 45 players), and the finished table moved:
// JJ Collins dropped 24th -> 33rd, flag counts 25/14/5 -> 24/13/8 —
// for winning 60 points. The fix freezes the seed at finish time
// (seed_snapshots) and reads the stored seed back: with the frozen seed
// the table is identical even after the rating change and the joiner.
{
  const frozenSeed = new Map(Object.entries(NIGHT1_SEED).map(([k, v]) => [+k, v]));
  // The roster as it stands now: Angela's rating changed to 3.0 and
  // Jeff Dowell joined the roster after Night 1 (2026-12-04).
  const mutated = NIGHT1_ROSTER.map((p) =>
    p.person_id === 20 ? { ...p, dupr_rating: 3.0 } : { ...p });
  mutated.push({
    person_id: 11, name: 'Jeff Dowell', dupr_id: 'L7KXYJ', dupr_rating: 2.5,
    joined_at: new Date('2026-12-04'), admin_penalty: 0,
  });
  const session = night1Session();
  // Without the frozen seed the mutated roster still drifts — the
  // finished table moves: Angela's previous moves 39 -> 33 and her
  // rank 16 -> 28 (her window [28, 38] no longer starts at 39, so
  // she takes its smallest rank), Jeff lands 43rd with a previous
  // rank, and the tail (ranks 28-45) shifts throughout. (Under the
  // old matching the drift also dropped Kimberly 21 -> 29 and JJ
  // 24th -> 33rd; the order-preserving assignment holds JJ at 24
  // even unfrozen, and the cap holds Kimberly at 21 — she no longer
  // drops when a sitter's seed moves — so the drift now shows in
  // Angela and the tail, not the top.)
  const drifted = computeStandings({
    league: { id: 5, max_players: 36 }, roster: mutated, sessions: [session],
    prevSnapshot: new Map(), latestCompleted: session,
    latestCompletedAttendees: new Set(NIGHT1_ATTENDEES),
  });
  const driftedBy = byName(drifted);
  check(driftedBy['Angela Kiminas'].previous === 33,
    `unfrozen Angela previous ${driftedBy['Angela Kiminas'].previous}, want 33 (the drift)`);
  check(driftedBy['Angela Kiminas'].rank === 28,
    `unfrozen Angela rank ${driftedBy['Angela Kiminas'].rank}, want 28 (was 16 frozen — window [28,38] after the drift, takes its smallest rank)`);
  check(driftedBy['Kimberly Johnson'].rank === 21 && driftedBy['Kimberly Johnson'].maxMvmt === 'Y',
    `unfrozen Kimberly ${driftedBy['Kimberly Johnson'].rank}[${driftedBy['Kimberly Johnson'].maxMvmt}], want 21[Y] (the cap holds her there; the old drift to 29[N] is gone)`);
  check(driftedBy['Jeff Dowell'].rank === 43 && driftedBy['Jeff Dowell'].previous === 43,
    `unfrozen Jeff ${driftedBy['Jeff Dowell'].rank}, prev ${driftedBy['Jeff Dowell'].previous}, want 43/43 (was 45/null frozen)`);
  check(driftedBy['Jessica Mothershed'].rank === 44 && driftedBy['Tom Mothershed'].rank === 45,
    `unfrozen tail Jessica ${driftedBy['Jessica Mothershed'].rank} / Tom ${driftedBy['Tom Mothershed'].rank}, want 44/45 (was 43/44 frozen — Jeff's insertion shifts the tail)`);
  // With the frozen seed the 22:07 table comes back exactly, on the
  // mutated roster: same rank, previous, flag, missCurGameDay and missed
  // for all 44 — and Jeff takes the lowest rank, with no previous.
  const frozen = computeStandings({
    league: { id: 5, max_players: 36 }, roster: mutated, sessions: [session],
    prevSnapshot: new Map(), latestCompleted: session,
    latestCompletedAttendees: new Set(NIGHT1_ATTENDEES),
    seedSnapshot: frozenSeed,
  });
  const base = byName(night1Rows());
  const frozenBy = byName(frozen);
  for (const p of NIGHT1_ROSTER) {
    for (const f of ['rank', 'previous', 'maxMvmt', 'missCurGameDay', 'missed']) {
      check(frozenBy[p.name][f] === base[p.name][f],
        `frozen ${p.name}.${f} ${frozenBy[p.name][f]}, want ${base[p.name][f]}`);
    }
  }
  check(frozenBy['JJ Collins'].rank === 24 && frozenBy['JJ Collins'].maxMvmt === 'Y',
    'frozen JJ is 24th, flagged Y');
  check(frozenBy['Griffin Dunn'].rank === 37 && frozenBy['Griffin Dunn'].maxMvmt === 'Y',
    'frozen Griffin is 37th, flagged Y (seed 42 -> 37, smallest rank in his window [37,42])');
  check(frozenBy['Stew Merdian'].rank === 10 && frozenBy['Stew Merdian'].maxMvmt === 'Y',
    'frozen Stew is 10th, flagged Y');
  check(frozenBy['Alan Cortez'].rank === 12 && frozenBy['Alan Cortez'].maxMvmt === 'Y',
    'frozen Alan is 12th, flagged Y');
  const frozenCounts = { '*': 0, N: 0, Y: 0 };
  for (const r of frozen) if (r.maxMvmt) frozenCounts[r.maxMvmt]++;
  check(frozenCounts['*'] === 0 && frozenCounts.N === 22 && frozenCounts.Y === 23,
    `frozen flag counts ${JSON.stringify(frozenCounts)}, want {"*":0,"N":22,"Y":23} (21 Night 1 + Jeff)`);
  // Jeff Dowell: joined after the night, not in the frozen seed — no
  // previous, flagged N (he did not play), lowest rank, 1 miss and
  // missCurGameDay true (he did not play Night 1 — joining after the
  // night no longer excuses the miss) — and he shifts nobody else's rank.
  const jeff = frozenBy['Jeff Dowell'];
  check(jeff.rank === 45, `Jeff rank ${jeff.rank}, want 45`);
  check(jeff.previous == null, 'Jeff has no previous rank');
  check(jeff.maxMvmt === 'N', 'Jeff did not play, flagged N');
  check(jeff.missCurGameDay === true, 'Jeff missed Night 1 (joined after it — still counts)');
  check(jeff.missed === 1, 'Jeff has 1 miss');
  check(
    frozen.map((r) => r.rank).sort((a, b) => a - b).join(',') ===
      Array.from({ length: 45 }, (_, i) => i + 1).join(','),
    'frozen ranks are 1..45'
  );
  // Backfill: the explicit frozen seed on the original roster reproduces
  // the Night 1 table exactly — the same path the stored seed_snapshots
  // rows feed. And the seed order helper derives the same map from the
  // fixture roster, so the migration's VALUES are the true Night-1 seed.
  const { seedOrder } = require('../server/lib/standings');
  const derived = seedOrder(NIGHT1_ROSTER);
  check(JSON.stringify([...derived.entries()].sort()) ===
    JSON.stringify([...frozenSeed.entries()].sort()),
    'seedOrder(fixture roster) == NIGHT1_SEED (the backfilled seed)');
  const explicit = night1Rows({ seedSnapshot: frozenSeed });
  check(JSON.stringify(explicit) === JSON.stringify(night1Rows()),
    'explicit frozen seed == live seed fallback on the Night 1 roster');
}

// ---- (i) Raw order is preserved wherever the windows allow ---------
// Sydnee (raw 12, 80%) finishes ahead of Dawn (raw 19, 63.3%) — same
// court, Sydnee outscored Dawn — and Dawn finishes behind Zell,
// Justin, Oscar, Parker, Sydnee and Ryley. Dawn ahead of Stew is the
// one exception, and it is forced by the windows: Dawn's window is
// [1,10] and Stew's is [10,20], so Dawn's rank is always <= 10 <=
// Stew's rank and no feasible assignment puts Stew ahead of Dawn.
// The property test proves it generally: every inversion of raw order
// in the Night 1 table is forced in the pairwise sense — for each
// inverted pair (A ahead of B in the final table, B better raw), the
// two cannot simply trade ranks; swapping them would put one of them
// outside their window, so fixing the inversion would require
// displacing a third player.
{
  const rows = night1Rows();
  const by = byName(rows);
  check(by['Sydnee Dalton'].rank < by['Dawn Smith'].rank,
    `Sydnee ${by['Sydnee Dalton'].rank} must finish ahead of Dawn ${by['Dawn Smith'].rank}`);
  for (const name of ['Zell Ellerson', 'Justin Johnson', 'Oscar Godinez', 'Parker Goss', 'Sydnee Dalton', 'Ryley McCoy']) {
    check(by[name].rank < by['Dawn Smith'].rank,
      `${name} ${by[name].rank} must finish ahead of Dawn ${by['Dawn Smith'].rank}`);
  }
  // Forced-inversion property test. "Forced" here means the pair cannot
  // simply trade ranks: swapping the two players, everyone else fixed,
  // would put one of them outside their window — fixing the inversion
  // would require displacing a third player. That is the sense in which
  // the windows force the inversion, and it is what the examples above
  // show (Karl's window caps at 7; Stew's floor is 10).
  //   NOTE: the stronger reading — "no complete matching at all orders
  //   the pair by raw" — is NOT satisfiable by any assignment, including
  //   the min-cost one: e.g. Ryley 6 / Karl 7 IS a complete matching
  //   (verified by hand), so Karl ahead of Ryley is not forced in that
  //   sense. What is true, and what this test proves, is that no single
  //   swap fixes any inversion: every one is locked in by the two
  //   players' own windows. (The count was 198 under the old shared
  //   bottom band, 120 under the strict split — which clipped played
  //   windows to 1..P and deferred players to free ranks — and is 198
  //   again under the absolute cap: played windows run over 1..N, the
  //   never-played players are fixed singletons, and the played players
  //   sitting in the 28..44 range add inversions against the sitters
  //   above them.)
  const MAXMOVE = 5;
  const N = rows.length;
  const P = rows.filter((r) => r.played >= 1).length; // 27 played
  const windowOf = (r) => {
    if (r.played === 0) {
      // Never played: placed by leftover order, fixed at their rank.
      // A swap between two never-played players is not feasible under
      // this model, but there are no inversions inside the group
      // (they are ordered by previous rank, and raw order among them
      // is previous rank too), and a played player's window never
      // reaches a never-played player's rank unless that rank is
      // inside the played player's own window — which is exactly
      // what the swap test below checks.
      return [r.rank];
    }
    if (r.previous == null) {
      // Played newcomer: bottom anchor [N - MAXMOVE, N].
      const out = [];
      for (let x = Math.max(1, N - MAXMOVE); x <= N; x++) out.push(x);
      return out;
    }
    const played = NIGHT1_ATTENDEES.has(r.person_id);
    if (!played && r.missed >= 2) {
      // Enforced drop (missed 2+): a singleton at the drop target
      // (previous + MAXMOVE, capped at N). (No Night 1 player has
      // missed >= 2, so this branch does not fire here.)
      return [Math.min(N, r.previous + MAXMOVE)];
    }
    const lo = played ? Math.max(1, r.previous - MAXMOVE) : r.previous;
    const hi = Math.min(N, r.previous + MAXMOVE);
    const out = [];
    for (let x = lo; x <= hi; x++) out.push(x);
    return out;
  };
  const winSet = (r) => new Set(windowOf(r));
  const rawOf = (r) => LIVE_UNCAPPED_RANK[r.person_id];
  const finalSorted = [...rows].sort((a, b) => a.rank - b.rank);
  let inversions = 0;
  const swappable = [];
  for (let i = 0; i < finalSorted.length; i++) {
    for (let j = i + 1; j < finalSorted.length; j++) {
      const ahead = finalSorted[i];
      const behind = finalSorted[j];
      if (rawOf(ahead) > rawOf(behind)) {
        inversions++;
        // Swap feasible iff each can take the other's rank.
        if (winSet(ahead).has(behind.rank) && winSet(behind).has(ahead.rank)) {
          swappable.push(`${behind.name} (raw ${rawOf(behind)}, final ${behind.rank}) <-> ${ahead.name} (raw ${rawOf(ahead)}, final ${ahead.rank})`);
        }
      }
    }
  }
  check(inversions === 198, `Night 1 inversions ${inversions}, want 198`);
  check(swappable.length === 0,
    `swappable (unforced) inversions: ${swappable.slice(0, 5).join('; ')}${swappable.length > 5 ? ` (+${swappable.length - 5} more)` : ''}`);
  // Spot-check the forced pairs Alan named. Karl/Ryley: Karl's window
  // caps at 7, so Karl cannot take Ryley's rank 8. Dawn/Stew: Stew's
  // window floor is 10, so Stew cannot take Dawn's rank 9 — and this
  // one is forced even globally, since Dawn's rank is always <= 10 <=
  // Stew's rank. JJ/Wilson: JJ's window starts at 24, so JJ cannot
  // take Wilson's rank 1.
  const karl = by['Karl Benzio'], ryley = by['Ryley McCoy'];
  check(!winSet(ryley).has(karl.rank) || !winSet(karl).has(ryley.rank),
    'Karl ahead of Ryley is forced (Karl window caps at 7)');
  const dawn = by['Dawn Smith'], stew = by['Stew Merdian'];
  check(!winSet(stew).has(dawn.rank) || !winSet(dawn).has(stew.rank),
    'Dawn ahead of Stew is forced (Stew window floor is 10)');
  check(Math.max(...windowOf(dawn)) <= Math.min(...windowOf(stew)),
    'Dawn ahead of Stew is forced globally (Dawn rank <= 10 <= Stew rank)');
  const jj = by['JJ Collins'], wilson = by['Wilson Hulett'];
  check(!winSet(jj).has(wilson.rank) || !winSet(wilson).has(jj.rank),
    'JJ below Wilson is forced (JJ window starts at 24)');
}

// ---- (j) Starting rank: a placed newcomer starts where Alan put them -
// 12 players with a snapshot (prev 1..12), one completed night, 12 opted
// in -> maxMove is 2. Two newcomers joined after the night and have not
// played: Placed Pam (start_rank 4) and Bottom Bob (no start_rank).
// Pam's Previous is her start rank, and she sorts ahead of Bob in raw
// order despite both scoring 0 — start_rank beats a null previous
// (Infinity) as the raw tie-break. BUT neither has played yet, so both
// join the bottom group (played == 0): Pam ranks in the bottom band
// [12, 14], ordered by her start rank ahead of Bob — she does NOT rank
// at her start rank 4 until she plays a night. (Alan, 2026-12-10: put
// everyone who has not played at the bottom. The start rank still sets
// Previous, and once she plays it is consumed and her earned rank
// takes over.)
{
  const mk = (id, name, dupr, startRank) => ({
    person_id: id, name, dupr_id: null, dupr_rating: dupr ?? null,
    joined_at: new Date('2026-11-01'), admin_penalty: 0, start_rank: startRank ?? null,
  });
  const match = (a, b, s1, s2) => ({
    kind: 'match', team1_p1: a, team1_p2: null, team2_p1: b, team2_p2: null,
    score1: s1, score2: s2, target_score: 15,
  });
  const roster = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((i) => mk(i, `P${i}`, 5 - i * 0.1));
  roster.push(mk(13, 'Placed Pam', 3.6, 4));
  roster.push(mk(14, 'Bottom Bob', 3.6, null));
  roster[12].joined_at = new Date('2026-12-05');
  roster[13].joined_at = new Date('2026-12-05');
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
  const base = {
    league: { id: 1, max_players: 36 }, roster, sessions: [week2],
    prevSnapshot: prev, latestCompleted: week2, latestCompletedAttendees: null,
  };
  const rows = computeStandings(base);
  const by = byName(rows);
  const pam = by['Placed Pam'], bob = by['Bottom Bob'];
  check(pam.previous === 4, `placed newcomer Previous is start_rank 4, got ${pam.previous}`);
  check(bob.previous == null, 'unplaced newcomer has no previous rank');
  check(pam.maxMvmt === 'N', 'placed newcomer sat out the latest night, flagged N');
  check(bob.maxMvmt === 'N', 'unplaced newcomer did not play, flagged N');
  check(pam.rank >= 12 && pam.rank <= 14,
    `placed newcomer (never played) ranks inside the bottom band [12,14], got ${pam.rank}`);
  check(pam.rank < bob.rank,
    `placed newcomer (${pam.rank}) ranks ahead of unplaced newcomer (${bob.rank})`);
  for (const r of rows) {
    if (r.previous != null && r.name !== 'Placed Pam') {
      check(Math.abs(r.rank - r.previous) <= 2, `${r.name} moved ${r.rank - r.previous}`);
    }
  }
  // start_rank beats a snapshot: Pam in the snapshot at 9 with
  // start_rank 4 still reads Previous 4 — a set placement moves any
  // rostered player, it is not ignored.
  const withSnap = computeStandings({
    ...base,
    prevSnapshot: new Map([...prev, [13, 9]]),
  });
  check(byName(withSnap)['Placed Pam'].previous === 4,
    'start_rank beats snapshot rank for Previous');
  // start_rank beats the frozen seed: first completed night, empty
  // snapshot, stored seed has Pam at 7 with start_rank 4 — Previous is
  // 4. Bob is in neither the seed nor a snapshot, so he stays null.
  const seed = new Map([[1, 1], [2, 2], [3, 3], [4, 4], [5, 5], [6, 6],
    [7, 7], [8, 8], [9, 9], [10, 10], [11, 11], [12, 12], [13, 7]]);
  const withSeed = computeStandings({
    ...base, prevSnapshot: new Map(), seedSnapshot: seed,
  });
  check(byName(withSeed)['Placed Pam'].previous === 4,
    'start_rank beats frozen seed rank for Previous');
  check(byName(withSeed)['Bottom Bob'].previous == null,
    'newcomer in neither seed nor snapshot has no previous rank');
  // Laura-style move: Pam's frozen seed rank is 36 and Alan set her
  // starting rank to 14 — Previous is 14. She still has not played,
  // so she joins the bottom group (band [12, 14]) ordered by that
  // start rank, ahead of Bob — she does not rank at 14-16 until she
  // plays.
  const lauraRoster = roster.map((p) => (p.person_id === 13 ? { ...p, start_rank: 14 } : p));
  const lauraSeed = new Map([[1, 1], [2, 2], [3, 3], [4, 4], [5, 5], [6, 6],
    [7, 7], [8, 8], [9, 9], [10, 10], [11, 11], [12, 12], [13, 36]]);
  const laura = computeStandings({
    ...base, roster: lauraRoster, prevSnapshot: new Map(), seedSnapshot: lauraSeed,
  });
  const lauraPam = byName(laura)['Placed Pam'];
  check(lauraPam.previous === 14,
    `seed-36 player with start_rank 14 reads Previous 14, got ${lauraPam.previous}`);
  check(lauraPam.rank >= 12 && lauraPam.rank <= 14,
    `seed-36 player placed at 14 (never played) ranks inside the bottom band [12,14], got ${lauraPam.rank}`);
  check(lauraPam.rank < byName(laura)['Bottom Bob'].rank,
    'placed newcomer ranks ahead of unplaced newcomer in the bottom group');
}

// ---- (k) Enforced drop: a 2nd miss costs 2.5 points AND a 4-place drop -
// Alan, 2026-12-07: missing should cost the 2.5 points AND an enforced
// rank drop. An absent player carrying a miss penalty (missed 2 or
// more) drops at least maxMove places — window [previous + maxMove, n]
// — on top of the points penalty. A first miss stays free (window
// [previous, previous + maxMove], no enforced drop). A player who
// PLAYED the latest night keeps [previous - maxMove, previous +
// maxMove] even with missed >= 2 from earlier nights.
{
  const mk = (id, name, dupr) => ({
    person_id: id, name, dupr_id: null, dupr_rating: dupr ?? null,
    joined_at: new Date('2026-11-01'), admin_penalty: 0,
  });
  const match = (a, b, s1, s2) => ({
    kind: 'match', team1_p1: a, team1_p2: null, team2_p1: b, team2_p2: null,
    score1: s1, score2: s2, target_score: 15,
  });
  // Fixture 1 (maxMove 4): 24 players, 3 completed sessions, latest
  // has 20 attendees -> maxMove is 4. Sitter2 (prev 10) played
  // session 1 (4 wins, 15-0, E/P 100%) and missed sessions 2 and 3
  // — missed 2, absent in the latest night, so the enforced drop
  // applies: window [14, 24]. Her raw score (97.5) is the best in
  // the room, so without the enforced drop she would take rank 10;
  // with it she takes 14. Sitter1 (prev 12) played sessions 1 and 2
  // and missed only session 3 — missed 1, first miss free, window
  // [12, 16], NOT forced to 16.
  const roster = [];
  for (let i = 1; i <= 24; i++) {
    roster.push(mk(i, i === 10 ? 'Sitter2' : i === 12 ? 'Sitter1' : `F${i}`, null));
  }
  const s1 = {
    id: 1, date: '2026-12-03', status: 'completed',
    attendees: new Set([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24]),
    matches: [
      match(10, 1, 15, 0), match(10, 2, 15, 0), match(10, 3, 15, 0), match(10, 4, 15, 0),
    ],
  };
  const s2 = {
    id: 2, date: '2026-12-07', status: 'completed',
    attendees: new Set([1, 2, 3, 4, 5, 6, 7, 8, 9, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24]),
    matches: [],
  };
  const s3 = {
    id: 3, date: '2026-12-10', status: 'completed',
    attendees: new Set([1, 2, 3, 4, 5, 6, 7, 8, 9, 11, 13, 14, 15, 16, 17, 18, 19, 20, 23, 24]),
    matches: [],
  };
  const prev = new Map();
  for (let i = 1; i <= 24; i++) prev.set(i, i);
  const rows = computeStandings({
    league: { id: 5, max_players: 36 }, roster, sessions: [s1, s2, s3],
    prevSnapshot: prev, latestCompleted: s3, latestCompletedAttendees: null,
  });
  const by = byName(rows);
  // (a) Sitter2: 2nd miss, absent, prev 10 -> rank 14 (prev + maxMove).
  const s2r = by['Sitter2'];
  check(s2r.missed === 2, `Sitter2 missed ${s2r.missed}, want 2`);
  check(s2r.missPenalty === 2.5, `Sitter2 missPenalty ${s2r.missPenalty}, want 2.5`);
  check(s2r.score === 97.5, `Sitter2 score ${s2r.score}, want 97.5 (100 E/P - 2.5 penalty)`);
  check(s2r.rank === 14, `Sitter2 rank ${s2r.rank}, want 14 (prev 10 + maxMove 4, enforced drop)`);
  check(s2r.maxMvmt === 'Y', `Sitter2 dropped exactly 4, flagged ${s2r.maxMvmt}, want Y`);
  // (b) Sitter1: 1st miss, free, prev 12 -> stays at 12, NOT forced to 16.
  const s1r = by['Sitter1'];
  check(s1r.missed === 1, `Sitter1 missed ${s1r.missed}, want 1`);
  check(s1r.missPenalty === 0, `Sitter1 missPenalty ${s1r.missPenalty}, want 0 (first miss free)`);
  check(s1r.rank === 12, `Sitter1 rank ${s1r.rank}, want 12 (first miss, NOT forced to 16)`);
  check(s1r.maxMvmt === 'N', `Sitter1 stayed put, flagged ${s1r.maxMvmt}, want N`);
  // (e) Every flag is Y or N.
  for (const r of rows) {
    check(r.maxMvmt === 'Y' || r.maxMvmt === 'N',
      `${r.name} maxMvmt ${r.maxMvmt}, want Y or N`);
  }
}
{
  // (c) A player who PLAYED the latest night keeps the played window
  // even with missed >= 2 from earlier nights — no enforced drop.
  // 12 players, 3 completed sessions, latest has 10 attendees ->
  // maxMove is 2. Played2 (prev 8) missed sessions 1 and 2 and
  // played session 3 (4 wins, 15-0, E/P 100%, score 97.5 after the
  // 2.5 penalty). His window is [6, 10]; the enforced window would
  // have been [10, 12]. He takes rank 6 — he moved UP, which the
  // enforced drop forbids — proving no enforced drop applied.
  const mk = (id, name) => ({
    person_id: id, name, dupr_id: null, dupr_rating: null,
    joined_at: new Date('2026-11-01'), admin_penalty: 0,
  });
  const match = (a, b, s1, s2) => ({
    kind: 'match', team1_p1: a, team1_p2: null, team2_p1: b, team2_p2: null,
    score1: s1, score2: s2, target_score: 15,
  });
  const roster = [];
  for (let i = 1; i <= 12; i++) {
    roster.push(mk(i, i === 8 ? 'Played2' : `F${i}`));
  }
  const s1 = {
    id: 1, date: '2026-12-03', status: 'completed',
    attendees: new Set([1, 2, 3, 4, 5, 6, 7, 9, 10, 11, 12]),
    matches: [],
  };
  const s2 = {
    id: 2, date: '2026-12-07', status: 'completed',
    attendees: new Set([1, 2, 3, 4, 5, 6, 7, 9, 10, 11, 12]),
    matches: [],
  };
  const s3 = {
    id: 3, date: '2026-12-10', status: 'completed',
    attendees: new Set([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]),
    matches: [
      match(8, 1, 15, 0), match(8, 2, 15, 0), match(8, 3, 15, 0), match(8, 4, 15, 0),
    ],
  };
  const prev = new Map();
  for (let i = 1; i <= 12; i++) prev.set(i, i);
  const rows = computeStandings({
    league: { id: 1, max_players: 36 }, roster, sessions: [s1, s2, s3],
    prevSnapshot: prev, latestCompleted: s3, latestCompletedAttendees: null,
  });
  const by = byName(rows);
  const p2 = by['Played2'];
  check(p2.missed === 2, `Played2 missed ${p2.missed}, want 2`);
  check(p2.missPenalty === 2.5, `Played2 missPenalty ${p2.missPenalty}, want 2.5`);
  check(p2.score === 97.5, `Played2 score ${p2.score}, want 97.5 (100 E/P - 2.5 penalty)`);
  check(p2.rank >= 6 && p2.rank <= 10,
    `Played2 rank ${p2.rank} is inside the played window [6,10]`);
  check(p2.rank < 10,
    `Played2 rank ${p2.rank} is below the enforced floor 10 — no enforced drop (he moved up)`);
  check(p2.maxMvmt === 'Y', `Played2 moved exactly 2, flagged ${p2.maxMvmt}, want Y`);
  for (const r of rows) {
    check(r.maxMvmt === 'Y' || r.maxMvmt === 'N',
      `${r.name} maxMvmt ${r.maxMvmt}, want Y or N`);
  }
}
{
  // (k2) Low-score enforced drop: the drop is EXACTLY maxMove even
  // when the absent player carries the lowest raw score and the
  // greedy would process them last. Regression for Night 2 live
  // (2026-12-07): a wide window [previous + maxMove, n] let Seth
  // Berl (prev 11, E/P 0, score -2.5) fall to 40th instead of 15th,
  // because the greedy processes the lowest score last and the
  // smallest free rank in that wide window was the bottom of the
  // table. The enforced drop is placed FIRST, at exactly previous +
  // maxMove, so a low score cannot drag it down. LowSitter (prev 10)
  // has no matches at all (E/P 0, score -2.5, processed last) and
  // must still land at 14 — not the bottom. Without the first pass
  // she would land near the bottom (a filler with prev 18 takes
  // rank 14 before she is processed).
  const mk = (id, name) => ({
    person_id: id, name, dupr_id: null, dupr_rating: null,
    joined_at: new Date('2026-11-01'), admin_penalty: 0,
  });
  const roster = [];
  for (let i = 1; i <= 24; i++) {
    roster.push(mk(i, i === 10 ? 'LowSitter' : `F${i}`));
  }
  const s1 = {
    id: 1, date: '2026-12-03', status: 'completed',
    attendees: new Set([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24]),
    matches: [],
  };
  const s2 = {
    id: 2, date: '2026-12-07', status: 'completed',
    attendees: new Set([1, 2, 3, 4, 5, 6, 7, 8, 9, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24]),
    matches: [],
  };
  const s3 = {
    id: 3, date: '2026-12-10', status: 'completed',
    attendees: new Set([1, 2, 3, 4, 5, 6, 7, 8, 9, 11, 13, 14, 15, 16, 17, 18, 19, 20, 23, 24]),
    matches: [],
  };
  const prev = new Map();
  for (let i = 1; i <= 24; i++) prev.set(i, i);
  const rows = computeStandings({
    league: { id: 5, max_players: 36 }, roster, sessions: [s1, s2, s3],
    prevSnapshot: prev, latestCompleted: s3, latestCompletedAttendees: null,
  });
  const by = byName(rows);
  const low = by['LowSitter'];
  check(low.missed === 2, `LowSitter missed ${low.missed}, want 2`);
  check(low.missPenalty === 2.5, `LowSitter missPenalty ${low.missPenalty}, want 2.5`);
  check(low.score === -2.5, `LowSitter score ${low.score}, want -2.5 (E/P 0 - 2.5 penalty)`);
  check(low.rank === 14, `LowSitter rank ${low.rank}, want 14 (prev 10 + maxMove 4, exact drop — not the bottom)`);
  check(low.maxMvmt === 'Y', `LowSitter dropped exactly 4, flagged ${low.maxMvmt}, want Y`);
  check(
    rows.map((r) => r.rank).sort((a, b) => a - b).join(',') ===
      Array.from({ length: 24 }, (_, i) => i + 1).join(','),
    'ranks are a permutation of 1..24'
  );
  for (const r of rows) {
    check(r.maxMvmt === 'Y' || r.maxMvmt === 'N',
      `${r.name} maxMvmt ${r.maxMvmt}, want Y or N`);
  }
}
// ---- (k3) Misses count every completed session, regardless of join date -
// Alan, 2026-12-10: "all who have missed 3 night should have a 5.0
// penalty" and "i dont care if they just joined." The old rule counted
// only sessions on/after the day the player joined the roster, so a
// player who joined after Night 1 and never played showed 2 misses /
// 2.5 (Mika Matteo, Li Zhang, Michael Schwarz, Juan cacho, John
// Rumbaugh, Marvin Powell, Dion Brown — live, all 2 / 2.5 before the
// change). Now every completed session the player did not play counts:
// they are 3 misses / 5.0. A player who played Night 1 and missed
// Nights 2-3 is still 2 / 2.5 (Karl Benzio, Chris Phillips), and a
// player who joined the morning of Night 3 and never played is 3 /
// 5.0 too (Keith Blalock, Jett Kiminas, Joseph Aracri) — the literal
// rule, join date no longer excuses any night.
{
  const mk = (id, name, joined, prevRank) => ({
    person_id: id, name, dupr_id: null, dupr_rating: 3.0,
    joined_at: new Date(joined), admin_penalty: 0, start_rank: null,
  });
  const match = (a, b, s1, s2) => ({
    kind: 'match', team1_p1: a, team1_p2: null, team2_p1: b, team2_p2: null,
    score1: s1, score2: s2, target_score: 15,
  });
  // 10 players, 3 completed nights. Night 3 has 5 attendees -> maxMove 1.
  const roster = [
    mk(1, 'Alan', '2026-11-01', 1),      // played all 3
    mk(2, 'Karl', '2026-11-01', 2),      // played Night 1 only
    mk(3, 'Seth', '2026-11-01', 3),      // never played
    mk(4, 'F1', '2026-11-01', 4),        // played all 3
    mk(5, 'Patti', '2026-12-04', 5),     // played Night 2 only
    mk(6, 'F2', '2026-11-01', 6),        // played all 3
    mk(7, 'Mika', '2026-12-05', 7),      // never played (joined after Night 1)
    mk(8, 'Aholiba', '2026-12-07', 8),   // played Nights 2-3
    mk(9, 'Jezer', '2026-12-08', null),  // played Night 3 only
    mk(10, 'Keith', '2026-12-10', null), // never played (joined the morning of Night 3)
  ];
  const prev = new Map([[1, 1], [2, 2], [3, 3], [4, 4], [5, 5], [6, 6], [7, 7], [8, 8]]);
  const n1 = {
    id: 1, date: '2026-12-03', status: 'completed',
    attendees: new Set([1, 2, 4, 6]),
    matches: [match(1, 2, 15, 5), match(4, 6, 15, 10)],
  };
  const n2 = {
    id: 2, date: '2026-12-07', status: 'completed',
    attendees: new Set([1, 4, 5, 6, 8]),
    matches: [match(1, 5, 15, 5), match(4, 6, 15, 10), match(8, 4, 15, 5)],
  };
  const n3 = {
    id: 3, date: '2026-12-10', status: 'completed',
    attendees: new Set([1, 4, 6, 8, 9]),
    matches: [match(1, 4, 15, 5), match(8, 6, 15, 10), match(9, 1, 15, 5)],
  };
  const rows = computeStandings({
    league: { id: 5, max_players: 36 }, roster, sessions: [n1, n2, n3],
    prevSnapshot: prev, latestCompleted: n3, latestCompletedAttendees: n3.attendees,
  });
  const by = byName(rows);
  // Miss counts and penalties under the new rule.
  const want = {
    Alan: [0, 0], Karl: [2, 2.5], Seth: [3, 5], F1: [0, 0],
    Patti: [2, 2.5], F2: [0, 0], Mika: [3, 5], Aholiba: [1, 0],
    Jezer: [2, 2.5], Keith: [3, 5],
  };
  for (const [name, [m, p]] of Object.entries(want)) {
    check(by[name].missed === m, `${name} missed ${by[name].missed}, want ${m}`);
    check(by[name].missPenalty === p, `${name} missPenalty ${by[name].missPenalty}, want ${p}`);
  }
  // The 2nd/3rd-miss sitters who PLAYED a night (Karl, Patti) keep
  // their enforced drop — the fixture needs no fallback
  // (relaxedBy 0, dropSkipped false): Karl 2 -> 3, Patti 5 -> 6
  // (enforced drop, prev + maxMove 1). The played players take
  // their windows (Alan 1, F1 4, F2 5, Aholiba 7, Jezer 9 — the
  // played newcomer's anchor [9, 10]). Seth and Mika never played
  // at all, so they are never-played players and take the leftover
  // ranks in previous-rank order: Seth 2 (the smallest leftover
  // rank — above Karl, who played Night 1; that interleaving is the
  // accepted consequence of the absolute cap), Mika 8, and Keith
  // 10. The miss counts and penalties above are the point of this
  // test and are unaffected by the assignment.
  check(rows.relaxedBy === 0 && rows.dropSkipped === false,
    `no fallback for this fixture (relaxedBy ${rows.relaxedBy}, dropSkipped ${rows.dropSkipped}), want 0/false`);
  check(by['Seth'].rank === 2, `Seth rank ${by['Seth'].rank}, want 2 (never played, first in leftover order — takes the smallest leftover rank)`);
  check(by['Patti'].rank === 6, `Patti rank ${by['Patti'].rank}, want 6 (enforced drop, prev 5 + maxMove 1)`);
  check(by['Mika'].rank === 8, `Mika rank ${by['Mika'].rank}, want 8 (never played, second in leftover order)`);
  check(by['Karl'].rank === 3, `Karl rank ${by['Karl'].rank}, want 3 (played Night 1, sitter window)`);
  // A newcomer with no previous rank gets no enforced drop (there is
  // no previous rank to drop from) — Keith's score is -5 on 3 misses,
  // and he takes the last leftover rank (10, last among the
  // never-played players by DUPR/name). Jezer, who played the latest
  // night, is a played newcomer: his anchor is [9, 10] and he takes
  // its smallest rank, 9 — not the top of the table.
  check(by['Keith'].previous == null, 'Keith has no previous rank, so no enforced drop');
  check(by['Keith'].score === -5, `Keith score ${by['Keith'].score}, want -5 (E/P 0 - 5.0 penalty)`);
  check(by['Keith'].rank === 10,
    `Keith rank ${by['Keith'].rank}, want 10 (never played, no previous rank, last leftover)`);
  check(by['Jezer'].rank === 9,
    `Jezer rank ${by['Jezer'].rank}, want 9 (played newcomer, anchor [9,10], smallest rank in it)`);
  check(
    rows.map((r) => r.rank).sort((a, b) => a - b).join(',') ===
      Array.from({ length: 10 }, (_, i) => i + 1).join(','),
    'ranks are a permutation of 1..10'
  );
  for (const r of rows) {
    check(r.maxMvmt === 'Y' || r.maxMvmt === 'N',
      `${r.name} maxMvmt ${r.maxMvmt}, want Y or N`);
  }
}
{
  // (d) Night 1 played players. Night 1 has a single completed
  // session, so no player can have missed >= 2 and the enforced drop
  // cannot fire. Section (a) already asserts the full Night 1 table;
  // here we spot-check the played players' ranks against it — most
  // are unchanged, but Jamie moved up 22 -> 15 into a spot freed by
  // the bottom-group sitters.
  const rows = night1Rows();
  const by = byName(rows);
  for (const r of rows) {
    check(r.missed <= 1, `${r.name} missed ${r.missed}, want <= 1 (Night 1, one session)`);
  }
  const playedRanks = {
    'Wilson Hulett': 1, 'Zell Ellerson': 2, 'Oscar Godinez': 3, 'Justin Johnson': 4,
    'Parker Goss': 5, 'Sydnee Dalton': 6, 'Karl Benzio': 7, 'Ryley McCoy': 8,
    'Dawn Smith': 9, 'Stew Merdian': 10, 'Alan Cortez': 12, 'Bryan Pantoja': 13,
    'Lisa Demott': 17, 'Michael Lane Wear': 19, 'Kimberly Johnson': 21,
    'Jamie Lowery': 15, 'JJ Collins': 24, 'Griffin Dunn': 37,
  };
  for (const [name, rank] of Object.entries(playedRanks)) {
    check(by[name].rank === rank,
      `Night 1 ${name} rank ${by[name].rank}, want ${rank}`);
  }
}

// ---- (c5) Night 3 rained out: the live failure, 2026-12-09 21:11 EST ----
// Regression for the second standings break. Night 3 (Session 11, Wed
// Dec 9) was rained out — 14 opted in, no games played — but the clock
// passed 6:30 PM, so it became in_progress and the old derivation made
// it the standings basis: maxMove shrank 4 -> 2, "played" became the
// Night 3 opt-in list, and "Previous" became the Night 2 snapshots.
// The strict windows then admit no complete matching (F20's enforced
// drop to 26 lands in the already-full band [26, 58]) and the old code
// threw "No rank within the 2-spot cap for JJ Collins" for everyone.
// The fix has two layers: (1) the basis is the latest night with
// scored matches, so a rained-out night never shrinks the cap — the
// strict Night 2 table (c4) is what the live endpoint returns; (2)
// when the strict windows are still infeasible (a genuinely small
// night), the enforced drop is skipped for that night so the table
// still computes, with the cap and sitter rule intact. This block
// tests layer (2) directly on computeStandings with the
// broken-derivation inputs (it threw on the old code); the live
// endpoint (layer 1) is verified against the real app after deploy.
function night3Base() {
  const mk = (id, name, dupr, opts) => ({
    person_id: id, name, dupr_id: null, dupr_rating: dupr ?? null,
    joined_at: new Date((opts && opts.joined) || '2026-11-01'),
    admin_penalty: 0,
    start_rank: (opts && opts.start_rank) || null,
  });
  const match = (a, b, s1, s2) => ({
    kind: 'match', team1_p1: a, team1_p2: null, team2_p1: b, team2_p2: null,
    score1: s1, score2: s2, target_score: 10,
  });
  const roster = [];
  const prev = new Map();
  const fillerByRank = new Map();
  for (let r = 1; r <= 45; r++) {
    if (r === 24) continue;
    const id = 100 + r;
    roster.push(mk(id, `F${r}`, 3.0));
    prev.set(id, r);
    fillerByRank.set(r, id);
  }
  roster.push(mk(39, 'JJ Collins', 3.3));
  prev.set(39, 24);
  roster.push(mk(55, 'Aholiba Dillard', 3.0, { joined: '2026-12-07' }));
  roster.push(mk(60, 'Patti Merdian', 2.477, { joined: '2026-12-04' }));
  roster.push(mk(64, 'Rose Schwartz', 3.592, { joined: '2026-12-07' }));
  roster.push(mk(65, 'Frank Jacob-Morales', 3.0, { joined: '2026-12-08', start_rank: 56 }));
  roster.push(mk(66, 'Alberto Lopez', 2.5, { joined: '2026-12-08', start_rank: 57 }));
  roster.push(mk(67, 'Jezer', 3.0, { joined: '2026-12-08', start_rank: 58 }));
  for (let i = 0; i < 7; i++) {
    roster.push(mk(200 + i, `N${i}`, 2.5, { joined: '2026-12-08' }));
  }
  const n1Fillers = [21, 22, 23];
  for (let r = 25; r <= 45; r++) n1Fillers.push(r);
  const n1Matches = [];
  for (const r of [25, 26, 27, 28, 29, 30]) {
    n1Matches.push(match(39, fillerByRank.get(r), 10, 0));
  }
  const n1Rest = n1Fillers.filter((r) => r < 25 || r > 30);
  for (let i = 0; i + 1 < n1Rest.length; i += 2) {
    n1Matches.push(match(fillerByRank.get(n1Rest[i]), fillerByRank.get(n1Rest[i + 1]), 10, 7));
  }
  const night1 = {
    id: 9, date: '2026-12-03', status: 'completed',
    attendees: new Set([39, ...n1Fillers.map((r) => fillerByRank.get(r))]),
    matches: n1Matches,
  };
  const n2Fillers = [];
  for (let r = 1; r <= 19; r++) n2Fillers.push(fillerByRank.get(r));
  const n2Matches = [];
  const ahOpp = n2Fillers.slice(0, 6);
  for (let i = 0; i < 5; i++) n2Matches.push(match(55, ahOpp[i], 10, 7));
  n2Matches.push(match(55, ahOpp[5], 3, 10));
  const paOpp = n2Fillers.slice(6, 12);
  for (let i = 0; i < 3; i++) n2Matches.push(match(60, paOpp[i], 10, 7));
  for (let i = 3; i < 6; i++) n2Matches.push(match(60, paOpp[i], 7, 10));
  const roOpp = n2Fillers.slice(12, 18);
  for (let i = 0; i < 3; i++) n2Matches.push(match(64, roOpp[i], 10, 7));
  for (let i = 3; i < 6; i++) n2Matches.push(match(64, roOpp[i], 7, 10));
  n2Matches.push(match(n2Fillers[18], n2Fillers[0], 10, 7));
  const night2 = {
    id: 10, date: '2026-12-07', status: 'completed',
    attendees: new Set([55, 60, 64, ...n2Fillers]),
    matches: n2Matches,
  };
  // Night 2 table (the c4 result) -> the Night 2 snapshots.
  const n2rows = computeStandings({
    league: { id: 5, max_players: 36 }, roster, sessions: [night1, night2],
    prevSnapshot: prev, latestCompleted: night2,
    latestCompletedAttendees: night2.attendees,
  });
  const snap2 = new Map(n2rows.map((r) => [r.person_id, r.rank]));
  return { roster, fillerByRank, night1, night2, snap2, n2rows };
}
// Invariants every computed table must satisfy, whatever maxMove is:
// ranks are a permutation, no PLAYED player moved more than the cap,
// no played sitter moved up, and Max Mvmt is Y or N only. prevOf maps
// person_id to the previous rank (snapshot or start_rank); playedSet
// is the latest night's attendees. Never-played players (played == 0)
// are exempt from the cap and the no-move-up rule: they take leftover
// ranks in previous-rank order, which can be more than maxMove in one
// night and can land above their previous rank. Under the absolute
// cap there is NO deferred exemption for played players: every
// player who played at least one match stays inside their window
// (played-latest [prev - maxMove, prev + maxMove], sitter
// [prev, prev + maxMove] or the enforced drop to exactly
// prev + maxMove), so no played player moves more than maxMove.
// The cap checks below only run when the table computed without the
// widening fallback (relaxedBy 0) — the fallback exists precisely to
// break the cap rather than throw, and its use is reported.
function assertTableInvariants(rows, maxMove, prevOf, playedSet, label) {
  const n = rows.length;
  check(rows.map((r) => r.rank).sort((a, b) => a - b).join(',') ===
    Array.from({ length: n }, (_, i) => i + 1).join(','),
    `${label}: ranks are a permutation of 1..${n}`);
  for (const r of rows) {
    const previous = prevOf.get(r.person_id);
    if (previous != null && r.played >= 1 && rows.relaxedBy === 0) {
      check(Math.abs(r.rank - previous) <= maxMove,
        `${label}: ${r.name} moved ${r.rank - previous} (prev ${previous}), cap is ${maxMove}`);
      if (!playedSet.has(r.person_id)) {
        check(r.rank >= previous,
          `${label}: sitter ${r.name} moved up ${previous} -> ${r.rank}`);
      }
    }
    check(r.maxMvmt === 'Y' || r.maxMvmt === 'N',
      `${label}: ${r.name} maxMvmt ${r.maxMvmt}, want Y or N`);
  }
}
{
  const { roster, fillerByRank, night1, night2, snap2, n2rows } = night3Base();
  // The strict Night 2 table (what the live endpoint must return once
  // the basis is fixed) uses no fallback.
  check(n2rows.relaxedBy === 0 && n2rows.dropSkipped === false,
    `Night 2 strict table: relaxedBy ${n2rows.relaxedBy}, dropSkipped ${n2rows.dropSkipped}, want 0/false`);
  check(byName(n2rows)['JJ Collins'].rank === 24, `Night 2 JJ rank ${byName(n2rows)['JJ Collins'].rank}, want 24 (previous rank, inside his window)`);
  check(byName(n2rows)['F20'].rank === 20, `Night 2 F20 rank ${byName(n2rows)['F20'].rank}, want 20 (never played, smallest leftover rank — not the old enforced drop to 24)`);
  // Night 3 rained out: 14 opted in (the live spread), no matches.
  // Old code threw "No rank within the 2-spot cap for JJ Collins".
  const n3Optins = [1, 4, 8, 16, 21, 23, 30, 31, 34, 37, 42, 44, 45].map((r) => fillerByRank.get(r));
  n3Optins.push(67); // Jezer
  const night3 = {
    id: 11, date: '2026-12-09', status: 'in_progress',
    attendees: new Set(n3Optins), matches: [],
  };
  let rows;
  try {
    rows = computeStandings({
      league: { id: 5, max_players: 36 }, roster, sessions: [night1, night2, night3],
      prevSnapshot: snap2, latestCompleted: night3,
      latestCompletedAttendees: night2.attendees,
    });
  } catch (e) {
    check(false, `Night 3 rained-out table must compute, threw: ${e.message}`);
    rows = [];
  }
  check(rows.length === 58, `Night 3 rained-out table has 58 rows, got ${rows.length}`);
  // The table now computes cleanly with NO fallback: F20 never played,
  // so he takes a leftover rank instead of enforcing a drop to 26
  // into the full band [26, 58] — the collision that forced the
  // fallback on 2026-12-09 is gone. (The fallback is still there as a
  // safety net; it just does not engage here.)
  check(rows.dropSkipped === false,
    `Night 3 rained-out table: dropSkipped ${rows.dropSkipped}, want false (no fallback — F20 takes a leftover rank, no enforced drop to skip)`);
  check(rows.relaxedBy === 0,
    `Night 3 rained-out table: relaxedBy ${rows.relaxedBy}, want 0 (cap not widened)`);
  const prevOf = new Map();
  for (const p of roster) {
    prevOf.set(p.person_id, p.start_rank != null ? p.start_rank : (snap2.has(p.person_id) ? snap2.get(p.person_id) : null));
  }
  assertTableInvariants(rows, 2, prevOf, night3.attendees, 'Night 3 rained out (maxMove 2)');
  const by = byName(rows);
  check(by['JJ Collins'].rank >= 22 && by['JJ Collins'].rank <= 26,
    `Night 3 JJ rank ${by['JJ Collins'].rank}, want inside his window [22,26]`);
  check(by['JJ Collins'].rank === 24,
    `Night 3 JJ rank ${by['JJ Collins'].rank}, want 24 (previous rank)`);
}

// ---- (c6) General case: the assignment is feasible for any maxMove ----
// Same Night 3 setup as (c5), varying the opt-in count so maxMove runs
// 0, 1, 2, 4, 5. Every case must compute with the cap and sitter rule
// intact — the fix is general, not a re-widening for one value.
{
  const { roster, fillerByRank, night1, night2, snap2 } = night3Base();
  const prevOf = new Map();
  for (const p of roster) {
    prevOf.set(p.person_id, p.start_rank != null ? p.start_rank : (snap2.has(p.person_id) ? snap2.get(p.person_id) : null));
  }
  const fillerIds = [];
  for (let r = 1; r <= 45; r++) { if (r !== 24) fillerIds.push(fillerByRank.get(r)); }
  const cases = [
    { k: 4, ids: [fillerIds[0], fillerIds[1], fillerIds[2], 67] },
    { k: 5, ids: [fillerIds[0], fillerIds[1], fillerIds[2], fillerIds[3], 67] },
    { k: 10, ids: [...fillerIds.slice(0, 9), 67] },
    { k: 14, ids: [1, 4, 8, 16, 21, 23, 30, 31, 34, 37, 42, 44, 45].map((r) => fillerByRank.get(r)).concat([67]).flat() },
    { k: 20, ids: [...fillerIds.slice(0, 19), 67] },
    { k: 25, ids: [...fillerIds.slice(0, 24), 67] },
  ];
  for (const c of cases) {
    const maxMove = Math.floor(c.k * 0.2);
    const night3 = {
      id: 11, date: '2026-12-09', status: 'in_progress',
      attendees: new Set(c.ids), matches: [],
    };
    let rows;
    try {
      rows = computeStandings({
        league: { id: 5, max_players: 36 }, roster, sessions: [night1, night2, night3],
        prevSnapshot: snap2, latestCompleted: night3,
        latestCompletedAttendees: night2.attendees,
      });
    } catch (e) {
      check(false, `maxMove ${maxMove} (${c.k} opt-ins) must compute, threw: ${e.message}`);
      continue;
    }
    check(rows.length === 58, `maxMove ${maxMove}: 58 rows, got ${rows.length}`);
    assertTableInvariants(rows, maxMove, prevOf, night3.attendees, `maxMove ${maxMove} (${c.k} opt-ins)`);
    check(rows.relaxedBy === 0,
      `maxMove ${maxMove}: relaxedBy ${rows.relaxedBy}, want 0 (cap not widened)`);
  }
  // maxMove 0 (4 opt-ins): the table is exactly the previous ranking —
  // every played player stays at their previous rank (singleton
  // windows), and the never-played players take the leftover ranks
  // in previous-rank order, which are exactly their own previous
  // ranks.
  {
    const night3 = {
      id: 11, date: '2026-12-09', status: 'in_progress',
      attendees: new Set([fillerIds[0], fillerIds[1], fillerIds[2], 67]), matches: [],
    };
    const rows = computeStandings({
      league: { id: 5, max_players: 36 }, roster, sessions: [night1, night2, night3],
      prevSnapshot: snap2, latestCompleted: night3,
      latestCompletedAttendees: night2.attendees,
    });
    const by = byName(rows);
    check(by['JJ Collins'].rank === 24, `maxMove 0: JJ rank ${by['JJ Collins'].rank}, want 24 (previous rank)`);
    check(by['F20'].rank === 20, `maxMove 0: F20 rank ${by['F20'].rank}, want 20 (never played, smallest leftover rank — his own previous rank)`);
  }
}

// ---- (c7) Completed small nights (correct basis) at maxMove 1 and 2 ----
// A night that actually played with few attendees must compute too —
// the fallback is not only for the rained-out derivation. Same base
// as (c5)/(c6), but Night 3 is completed with matches among its
// attendees.
{
  const { roster, fillerByRank, night1, night2, snap2 } = night3Base();
  const prevOf = new Map();
  for (const p of roster) {
    prevOf.set(p.person_id, p.start_rank != null ? p.start_rank : (snap2.has(p.person_id) ? snap2.get(p.person_id) : null));
  }
  const mkMatch = (a, b, s1, s2) => ({
    kind: 'match', team1_p1: a, team1_p2: null, team2_p1: b, team2_p2: null,
    score1: s1, score2: s2, target_score: 10,
  });
  for (const k of [14, 5]) {
    const ids = k === 14
      ? [1, 4, 8, 16, 21, 23, 30, 31, 34, 37, 42, 44, 45].map((r) => fillerByRank.get(r)).concat([67])
      : [fillerByRank.get(1), fillerByRank.get(2), fillerByRank.get(3), fillerByRank.get(4), 67];
    const ms = [];
    for (let i = 0; i + 1 < ids.length; i += 2) {
      ms.push(mkMatch(ids[i], ids[i + 1], 10, 7));
      ms.push(mkMatch(ids[i], ids[i + 1], 7, 10));
    }
    const maxMove = Math.floor(k * 0.2);
    const night3 = {
      id: 11, date: '2026-12-09', status: 'completed',
      attendees: new Set(ids), matches: ms,
    };
    let rows;
    try {
      rows = computeStandings({
        league: { id: 5, max_players: 36 }, roster, sessions: [night1, night2, night3],
        prevSnapshot: snap2, latestCompleted: night3,
        latestCompletedAttendees: night3.attendees,
      });
    } catch (e) {
      check(false, `completed Night 3 with ${k} attendees (maxMove ${maxMove}) must compute, threw: ${e.message}`);
      continue;
    }
    check(rows.length === 58, `completed ${k} attendees: 58 rows, got ${rows.length}`);
    assertTableInvariants(rows, maxMove, prevOf, night3.attendees, `completed Night 3, ${k} attendees (maxMove ${maxMove})`);
    check(rows.relaxedBy === 0,
      `completed ${k} attendees: relaxedBy ${rows.relaxedBy}, want 0 (cap not widened)`);
  }
}

// ---- (c8) Pass 1 collision: two enforced drops capping at the bottom ----
// Two absent players with missed >= 2 whose drop targets both cap at
// rank n must not throw: the later one takes the next free rank BELOW
// the target (the comment always said below; the code went above and
// ran past the bottom). 10 on the roster, 8 played the latest night
// (maxMove 1), the two bottom players (prev 9, 10) played an earlier
// night and sat out the last two (missed 2, so the enforced drop
// applies). They must have PLAYED once — players who never played at
// all join the bottom group instead of the enforced drop (Alan,
// 2026-12-10), so the fixture gives them an earlier session.
{
  const mk = (id, name, prevRank) => ({
    person_id: id, name, dupr_id: null, dupr_rating: 3.0,
    joined_at: new Date('2026-11-01'), admin_penalty: 0, start_rank: null,
  });
  const match = (a, b, s1, s2) => ({
    kind: 'match', team1_p1: a, team1_p2: null, team2_p1: b, team2_p2: null,
    score1: s1, score2: s2, target_score: 10,
  });
  const roster = [];
  const prev = new Map();
  for (let i = 1; i <= 10; i++) {
    roster.push(mk(i, `P${i}`, i));
    prev.set(i, i);
  }
  const mkSession = (id, date, attendees) => {
    const ms = [];
    const list = [...attendees];
    for (let i = 0; i + 1 < list.length; i += 2) ms.push(match(list[i], list[i + 1], 10, 7));
    return {
      id, date, status: 'completed',
      attendees: new Set(attendees), matches: ms,
    };
  };
  // s0: everyone plays (so P9/P10 have played >= 1). s1, s2: only
  // P1-P8 play, so P9/P10 sat out the last two nights (missed 2)
  // and the enforced drop applies to both.
  const s0 = mkSession(0, '2026-11-28', [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  const s1 = mkSession(1, '2026-12-03', [1, 2, 3, 4, 5, 6, 7, 8]);
  const s2 = mkSession(2, '2026-12-07', [1, 2, 3, 4, 5, 6, 7, 8]);
  let rows;
  try {
    rows = computeStandings({
      league: { id: 5, max_players: 36 }, roster, sessions: [s0, s1, s2],
      prevSnapshot: prev, latestCompleted: s2,
      latestCompletedAttendees: s2.attendees,
    });
  } catch (e) {
    check(false, `two enforced drops capping at n must compute, threw: ${e.message}`);
    rows = [];
  }
  check(rows.length === 10, `Pass 1 collision: 10 rows, got ${rows.length}`);
  const by = byName(rows);
  const bottom = [by['P9'].rank, by['P10'].rank].sort((a, b) => a - b);
  check(bottom.join(',') === '9,10',
    `Pass 1 collision: P9/P10 ranks ${by['P9'].rank}/${by['P10'].rank}, want 9 and 10 (one at n, one just below)`);
  check(by['P9'].rank === 10 && by['P10'].rank === 9,
    `Pass 1 collision: P9 rank ${by['P9'].rank} (want 10, first in raw order), P10 rank ${by['P10'].rank} (want 9)`);
}

// ---- (l) Never-played players go to the bottom, ordered by ranking ----
// Alan, 2026-12-10: "put everyone who has not played by their ranking
// at the bottom." Regression for the live bug where Keith Blalock (11th),
// Joseph Aracri (14th) and Jett Kiminas (16th) sat above Chris Phillips
// (100%, 4-0) on 0 points: sat-out newcomers with no previous rank had
// unconstrained windows, so the greedy gave them the smallest free
// ranks. Now every player with played == 0 joins the bottom group,
// ordered by previous rank ascending, no previous rank last (DUPR desc
// then name). Played players keep their normal windows and do not move
// down. In this fixture the played players all have low previous ranks,
// so the bottom group lands strictly below every played player.
{
  const mk = (id, name, dupr, prevRank) => ({
    person_id: id, name, dupr_id: null, dupr_rating: dupr ?? null,
    joined_at: new Date('2026-11-01'), admin_penalty: 0, start_rank: null,
  });
  const match = (a, b, s1, s2) => ({
    kind: 'match', team1_p1: a, team1_p2: null, team2_p1: b, team2_p2: null,
    score1: s1, score2: s2, target_score: 15,
  });
  // 10 played players (prev 1..10), 5 never-played with a previous
  // rank (prev 11..15), 5 never-played newcomers (no previous rank,
  // DUPR descending so the raw order among them is fixed).
  const roster = [];
  const prev = new Map();
  for (let i = 1; i <= 10; i++) {
    roster.push(mk(i, `P${i}`, 5 - i * 0.1, i));
    prev.set(i, i);
  }
  for (let i = 11; i <= 15; i++) {
    roster.push(mk(i, `S${i}`, 3.0, i));
    prev.set(i, i);
  }
  const newcomerDupr = [4.5, 4.0, 3.5, 3.0, 2.5];
  for (let i = 0; i < 5; i++) {
    roster.push(mk(20 + i, `N${i}`, newcomerDupr[i], null));
  }
  const mkSession = (id, date) => {
    const ms = [];
    for (let i = 1; i + 1 <= 10; i += 2) ms.push(match(i, i + 1, 15, 5));
    return {
      id, date, status: 'completed',
      attendees: new Set([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]), matches: ms,
    };
  };
  const s1 = mkSession(1, '2026-12-03');
  const s2 = mkSession(2, '2026-12-07');
  const rows = computeStandings({
    league: { id: 5, max_players: 36 }, roster, sessions: [s1, s2],
    prevSnapshot: prev, latestCompleted: s2,
    latestCompletedAttendees: s2.attendees,
  });
  const by = byName(rows);
  check(rows.length === 20, `bottom-group fixture: 20 rows, got ${rows.length}`);
  check(rows.map((r) => r.rank).sort((a, b) => a - b).join(',') ===
    Array.from({ length: 20 }, (_, i) => i + 1).join(','),
    'bottom-group fixture: ranks are a permutation of 1..20');
  check(rows.relaxedBy === 0 && rows.dropSkipped === false,
    `bottom-group fixture: clean table (relaxedBy ${rows.relaxedBy}, dropSkipped ${rows.dropSkipped}), want 0/false`);
  // Every played player is above every never-played player.
  for (let i = 1; i <= 10; i++) {
    check(by[`P${i}`].rank <= 10,
      `played P${i} rank ${by[`P${i}`].rank}, want <= 10 (above the bottom group)`);
  }
  for (let i = 11; i <= 15; i++) {
    check(by[`S${i}`].rank >= 11,
      `never-played S${i} rank ${by[`S${i}`].rank}, want >= 11 (in the bottom group)`);
  }
  for (let i = 0; i < 5; i++) {
    check(by[`N${i}`].rank >= 11,
      `never-played newcomer N${i} rank ${by[`N${i}`].rank}, want >= 11 (in the bottom group, not mid-table)`);
  }
  // The bottom group is ordered by previous rank ascending: S11..S15
  // take 11..15 in order, then the no-previous newcomers take 16..20
  // in DUPR order (N0 highest DUPR first).
  for (let i = 11; i <= 15; i++) {
    check(by[`S${i}`].rank === i,
      `never-played S${i} (prev ${i}) rank ${by[`S${i}`].rank}, want ${i} (ordered by previous rank)`);
  }
  for (let i = 0; i < 5; i++) {
    check(by[`N${i}`].rank === 16 + i,
      `never-played newcomer N${i} (DUPR ${newcomerDupr[i]}) rank ${by[`N${i}`].rank}, want ${16 + i} (no previous rank, last, DUPR desc)`);
  }
  // Played players stayed within their cap windows (moved at most
  // maxMove 2 from previous). They can move down on performance
  // (the match losers drop, the winners rise) — the rule only pins
  // the never-played players to the bottom; it does not freeze the
  // played players in place.
  for (let i = 1; i <= 10; i++) {
    check(Math.abs(by[`P${i}`].rank - i) <= 2,
      `played P${i} rank ${by[`P${i}`].rank}, prev ${i}, moved ${by[`P${i}`].rank - i} (cap is 2)`);
  }
  // A played player with a high previous rank stays inside their
  // window: add a played player with prev 18 who played both nights
  // — their window is [16, 20], so they take its smallest rank, 16.
  // They do NOT jump to the bottom of the played group (11) — the
  // cap is absolute — and they land interleaved with the
  // never-played players (S11..S15 at 11..15, N0..N4 at 17..21).
  // That interleaving is the accepted consequence of enforcing the
  // cap; the never-played players still take the leftover ranks in
  // previous-rank order.
  {
    const roster2 = [...roster];
    roster2.push(mk(30, 'HighPrev', 3.0, 18));
    const prev2 = new Map(prev);
    prev2.set(30, 18);
    const s1b = mkSession(1, '2026-12-03');
    const s2b = mkSession(2, '2026-12-07');
    s1b.attendees.add(30);
    s2b.attendees.add(30);
    s1b.matches.push(match(30, 1, 10, 10));
    s2b.matches.push(match(30, 1, 10, 10));
    const rows2 = computeStandings({
      league: { id: 5, max_players: 36 }, roster: roster2, sessions: [s1b, s2b],
      prevSnapshot: prev2, latestCompleted: s2b,
      latestCompletedAttendees: s2b.attendees,
    });
    const by2 = byName(rows2);
    check(by2['HighPrev'].rank === 16,
      `played HighPrev (prev 18) rank ${by2['HighPrev'].rank}, want 16 (smallest rank in their window [16,20] — the cap is absolute, no jump to 11)`);
    check(rows2.map((r) => r.rank).sort((a, b) => a - b).join(',') ===
      Array.from({ length: 21 }, (_, i) => i + 1).join(','),
      'HighPrev fixture: ranks are a permutation of 1..21');
  }
}

// ---- (m) Live-like 63-player split: the Dec 10 Night 3 table --------
// Alan, 2026-12-10: "mika should be the highest with out playing at
// the bottom." 63 on the roster, 39 played at least one night, 24
// never played. Under the absolute cap the played players stay in
// their windows — Jessica 43 ([43, 51]), Tom 44 ([44, 52]), Aholiba
// 47 ([47, 55]), Jezer 59 (anchor [59, 63]), Patti 56 and Rose 57
// (enforced drops, prev + 4) — and the 24 never-played players take
// the leftover ranks in previous-rank order: Mika first at 16,
// Seth 18, Li 20, Shana 23, Cindy 24, Kari 25, Caroline 26,
// Melissa 27, Wanda 32, Karen 45, Michael Schwarz 46, Michele 48,
// Donna 49, Juan 50, John 51, Marvin 52, Dion 53, then the
// no-previous newcomers in DUPR order (Keith 54, Joseph 55, Jett
// 58, Frank 60, Tammy 61, Alberto 62, Baer 63). The two groups
// interleave wherever the played players' windows fall (P40..P42
// at 40..42, Patti/Rose at 56/57, Jezer at 59) — that interleaving
// is the accepted consequence of enforcing the cap.
{
  const mk = (id, name, dupr, prevRank) => ({
    person_id: id, name, dupr_id: null, dupr_rating: dupr ?? null,
    joined_at: new Date('2026-11-01'), admin_penalty: 0, start_rank: null,
  });
  const match = (a, b, s1, s2) => ({
    kind: 'match', team1_p1: a, team1_p2: null, team2_p1: b, team2_p2: null,
    score1: s1, score2: s2, target_score: 15,
  });
  // Previous ranks are a permutation of 1..55 for the 55
  // previous-rank holders; 8 players (Jezer + 7 never-played
  // newcomers) have no previous rank. The never-played players keep
  // their live previous ranks (Mika 14, Seth 15, Li 16, Shana 18,
  // Cindy 20, Kari 22, Caroline 24, Melissa 27, Wanda 32, Karen 43,
  // Michael Schwarz 44, Michele 45, Donna 46, Juan 49, John 50,
  // Marvin 54, Dion 55); the played players take the rest.
  const prevOf = new Map();
  const roster = [];
  let pid = 0;
  const addPlayed = (name, dupr, prevRank) => {
    pid++;
    roster.push(mk(pid, name, dupr, prevRank));
    if (prevRank != null) prevOf.set(pid, prevRank);
    return pid;
  };
  const addNever = (name, dupr, prevRank) => {
    pid++;
    roster.push(mk(pid, name, dupr, prevRank));
    if (prevRank != null) prevOf.set(pid, prevRank);
    return pid;
  };
  // 33 regular played players (prev 1..13, 17, 19, 21, 23, 25, 26,
  // 28..31, 33..42).
  const regularPrev = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 17, 19, 21, 23, 25, 26, 28, 29, 30, 31, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42];
  const regularIds = regularPrev.map((pr) => addPlayed(`P${pr}`, 4.0 - pr * 0.02, pr));
  // The five overridden played players (high previous ranks).
  const jessica = addPlayed('Jessica Mothershed', 3.0, 47);
  const tom = addPlayed('Tom Mothershed', 3.0, 48);
  const aholiba = addPlayed('Aholiba Dillard', 3.0, 51);
  const patti = addPlayed('Patti Merdian', 2.477, 52);
  const rose = addPlayed('Rose Schwartz', 3.592, 53);
  // Jezer: played once, no previous rank, highest Night 3 score.
  const jezer = addPlayed('Jezer Reyes', 3.0, null);
  // The 17 never-played players with a previous rank.
  const neverPrev = [
    ['Mika Matteo', 3.0, 14], ['Seth Berl', 3.0, 15], ['Li Zhang', 3.0, 16],
    ['Shana Murphy', 4.0, 18], ['Cindy Spurlin', 3.955, 20], ['Kari Neal', 3.9, 22],
    ['Caroline Horne', 3.675, 24], ['Melissa Miller', 3.0, 27], ['Wanda Oliver', 3.0, 32],
    ['Karen Susan Womble', 3.0, 43], ['Michael Schwarz', 3.0, 44],
    ['Michele Rumbaugh', 2.945, 45], ['Donna Bennett', 3.0, 46],
    ['Juan cacho', 3.0, 49], ['John Rumbaugh', 3.0, 50],
    ['Marvin Powell', 3.0, 54], ['Dion Brown', 3.0, 55],
  ];
  const neverIds = neverPrev.map(([n, d, pr]) => addNever(n, d, pr));
  // The 7 never-played newcomers (no previous rank, DUPR desc).
  const newcomerDupr = [
    ['Keith Blalock', 3.647], ['Joseph Aracri', 3.5], ['Jett Kiminas', 3.419],
    ['Frank Jacob-Morales', 3.0], ['Tammy Leigh Merritt', 3.0],
    ['Alberto Lopez', 2.5], ['Michael Baer', 2.5],
  ];
  const newcomerIds = newcomerDupr.map(([n, d]) => addNever(n, d, null));
  check(roster.length === 63, `63-player fixture: roster ${roster.length}, want 63`);
  const playedIds = [...regularIds, jessica, tom, aholiba, patti, rose, jezer];
  check(playedIds.length === 39, `63-player fixture: played ${playedIds.length}, want 39`);
  // Sessions: Night 1 (all 39 played attend), Night 2 (37 attend —
  // everyone except Patti and Rose, who miss Nights 2 and 3), Night 3
  // latest (23 attend, so maxMove is 4). The never-played players
  // attend none. Patti and Rose carry missed 2, so the enforced drop
  // applies (prev + 4 = 56/57); Tom, Jessica, Aholiba and Jezer
  // played Night 3.
  const s3Ids = [...regularIds.slice(0, 19), jessica, tom, aholiba, jezer];
  check(s3Ids.length === 23, `63-player fixture: Night 3 attendees ${s3Ids.length}, want 23`);
  const s2Ids = [...s3Ids, ...regularIds.slice(19)];
  const mkSession = (id, date, attendees, jezerWins) => {
    const ms = [];
    const list = [...attendees];
    for (let i = 0; i + 1 < list.length; i += 2) {
      // Jezer wins his game 15-5 (highest Night 3 score); everyone
      // else splits 10-7 so raw order stays near previous rank.
      if (jezerWins && (list[i] === jezer || list[i + 1] === jezer)) {
        ms.push(match(jezer, list[i] === jezer ? list[i + 1] : list[i], 15, 5));
      } else {
        ms.push(match(list[i], list[i + 1], 10, 7));
      }
    }
    return { id, date, status: 'completed', attendees: new Set(attendees), matches: ms };
  };
  const s1 = mkSession(1, '2026-12-03', playedIds, false);
  const s2 = mkSession(2, '2026-12-07', s2Ids, false);
  const s3 = mkSession(3, '2026-12-10', s3Ids, true);
  const rows = computeStandings({
    league: { id: 5, max_players: 36 }, roster, sessions: [s1, s2, s3],
    prevSnapshot: prevOf, latestCompleted: s3,
    latestCompletedAttendees: s3.attendees,
  });
  const by = byName(rows);
  check(rows.length === 63, `63-player table: ${rows.length} rows, want 63`);
  check(rows.relaxedBy === 0 && rows.dropSkipped === false,
    `63-player table: clean (relaxedBy ${rows.relaxedBy}, dropSkipped ${rows.dropSkipped}), want 0/false`);
  check(rows.map((r) => r.rank).sort((a, b) => a - b).join(',') ===
    Array.from({ length: 63 }, (_, i) => i + 1).join(','),
    '63-player table: ranks are a permutation of 1..63');
  // Every played player with a previous rank moved at most 4 from
  // it; the played newcomer (Jezer, no previous rank) is in the
  // bottom anchor [59, 63]. The never-played players take the
  // leftover ranks in previous-rank order (checked below).
  for (const id of playedIds) {
    const r = rows.find((x) => x.person_id === id);
    if (r.previous != null) {
      check(Math.abs(r.rank - r.previous) <= 4,
        `played ${r.name} rank ${r.rank}, prev ${r.previous}, moved ${r.rank - r.previous} (cap is 4)`);
    } else {
      check(r.rank >= 59 && r.rank <= 63,
        `played newcomer ${r.name} rank ${r.rank}, want in the bottom anchor [59,63]`);
    }
  }
  // The never-played players take the leftover ranks in
  // previous-rank order: Mika first (prev 14) at 16, then Seth 18,
  // Li 20, Shana 23, Cindy 24, Kari 25, Caroline 26, Melissa 27,
  // Wanda 32, Karen 45, Michael Schwarz 46, Michele 48, Donna 49,
  // Juan 50, John 51, Marvin 52, Dion 53, then the no-previous
  // newcomers in DUPR order (Keith 54, Joseph 55, Jett 58, Frank
  // 60, Tammy 61, Alberto 62, Baer 63).
  const neverOrder = [
    ['Mika Matteo', 16], ['Seth Berl', 18], ['Li Zhang', 20],
    ['Shana Murphy', 23], ['Cindy Spurlin', 24], ['Kari Neal', 25],
    ['Caroline Horne', 26], ['Melissa Miller', 27], ['Wanda Oliver', 32],
    ['Karen Susan Womble', 45], ['Michael Schwarz', 46],
    ['Michele Rumbaugh', 48], ['Donna Bennett', 49], ['Juan cacho', 50],
    ['John Rumbaugh', 51], ['Marvin Powell', 52], ['Dion Brown', 53],
    ['Keith Blalock', 54], ['Joseph Aracri', 55], ['Jett Kiminas', 58],
    ['Frank Jacob-Morales', 60], ['Tammy Leigh Merritt', 61],
    ['Alberto Lopez', 62], ['Michael Baer', 63],
  ];
  neverOrder.forEach(([name, rank]) => {
    check(by[name].rank === rank,
      `never-played ${name} rank ${by[name].rank}, want ${rank} (leftover ranks in previous-rank order)`);
  });
  // Mika is the highest-ranked never-played player.
  const neverRanks = rows.filter((r) => r.played === 0).map((r) => r.rank);
  check(by['Mika Matteo'].rank === Math.min(...neverRanks),
    `Mika rank ${by['Mika Matteo'].rank} is the highest among the never-played players (min ${Math.min(...neverRanks)})`);
  // The six high-previous played players stay in their windows.
  check(by['Jessica Mothershed'].rank === 43,
    `Jessica rank ${by['Jessica Mothershed'].rank}, want 43 (smallest rank in her window [43,51])`);
  check(by['Tom Mothershed'].rank === 44,
    `Tom rank ${by['Tom Mothershed'].rank}, want 44 (smallest rank in his window [44,52])`);
  check(by['Aholiba Dillard'].rank === 47,
    `Aholiba rank ${by['Aholiba Dillard'].rank}, want 47 (smallest rank in her window [47,55])`);
  check(by['Jezer Reyes'].rank === 59,
    `Jezer rank ${by['Jezer Reyes'].rank}, want 59 (smallest rank in his anchor [59,63] — not mid-table on his high score)`);
  // Patti and Rose are sitters with missed 2 — the enforced drop
  // applies (their targets 56/57 are inside the table now, not
  // past a played group).
  check(by['Patti Merdian'].missed === 2, `Patti missed ${by['Patti Merdian'].missed}, want 2`);
  check(by['Rose Schwartz'].missed === 2, `Rose missed ${by['Rose Schwartz'].missed}, want 2`);
  check(by['Patti Merdian'].rank === 56,
    `Patti rank ${by['Patti Merdian'].rank}, want 56 (enforced drop, prev 52 + maxMove 4)`);
  check(by['Rose Schwartz'].rank === 57,
    `Rose rank ${by['Rose Schwartz'].rank}, want 57 (enforced drop, prev 53 + maxMove 4)`);
  for (const r of rows) {
    check(r.maxMvmt === 'Y' || r.maxMvmt === 'N',
      `${r.name} maxMvmt ${r.maxMvmt}, want Y or N`);
  }
}

// ---- (n) Bottleneck fixture: the old Stage 1.5 case, no deferral ---
// The strict assignment can be infeasible even when every individual
// window reaches into the played group: too many played players with
// high previous ranks crowd the top ranks. Live Night 3: Ciera
// (prev 40, played Night 3, window [36,39]), Bryan Gibson (41,
// [37,39]) and Jeff Dowell (42, [38,39]) plus David Walden (prev 39,
// a sitter, window [39,39] — a singleton pinned to the bottom of the
// played group) and the enforced drops (Linda -> 32, Jana -> 33,
// Jackson -> 37) left 7 players for the 6 ranks [34,39] (and 10 for
// the 9 ranks [31,39]). The first fix (2026-12-10, commit b6c5a8c1)
// added Stage 1.5, which deferred the players ranked below the
// played group (prev > P) and the sitter pinned to its bottom rank
// (prev == P) to the bottom of the played group — but that moved
// them more than the cap (Bryan Gibson 41 -> 14) and Alan chose the
// cap instead (2026-12-10 23:02). Stage 1.5 is REMOVED: under the
// absolute cap the played players simply stay in their windows
// (which run over 1..N now, not 1..P), and the never-played players
// take the leftover ranks — the bottleneck resolves with relaxedBy
// 0, dropSkipped false, and no deferral.
// This fixture reproduces that bottleneck at a smaller scale: P = 18
// played, maxMove = 2 (14 attend the latest night), and the players
// with prev 19/20/21 who played the latest night plus the sitter
// with prev 18 == P crowd the top ranks [17,18] with the enforced
// drops.
{
  const mk = (id, name, dupr, prevRank) => ({
    person_id: id, name, dupr_id: null, dupr_rating: dupr ?? null,
    joined_at: new Date('2026-11-01'), admin_penalty: 0, start_rank: null,
  });
  const match = (a, b, s1, s2) => ({
    kind: 'match', team1_p1: a, team1_p2: null, team2_p1: b, team2_p2: null,
    score1: s1, score2: s2, target_score: 15,
  });
  const prevOf = new Map();
  const roster = [];
  let pid = 0;
  const add = (name, dupr, prevRank, played) => {
    pid++;
    roster.push(mk(pid, name, dupr, prevRank));
    if (prevRank != null) prevOf.set(pid, prevRank);
    return pid;
  };
  // 12 regular played players, prev 1..12, attend every night.
  const regularIds = [];
  for (let pr = 1; pr <= 12; pr++) regularIds.push(add(`Reg${pr}`, 4.0 - pr * 0.02, pr, true));
  // Two sitters, prev 13 and 14: attend Nights 1-2, sit out Night 3
  // (missed 1, no enforced drop). Windows [13,16] and [14,17].
  const sit13 = add('Sit13', 3.0, 13, true);
  const sit14 = add('Sit14', 3.0, 14, true);
  // Enforced-drop sitter: prev 6 is taken by a regular, so use prev
  // 7's slot — instead, an enforced sitter with prev 10 who attended
  // only Night 1 (missed 2, enforced to 13). Reuse the prev-10
  // regular's place: make Reg10 the enforced sitter.
  // (Reg10 attends Night 1 only; its window is the enforced target.)
  // Sitter pinned to the bottom of the played group: prev 18 == P,
  // attends Nights 1-2, sits out Night 3. Window [18,18].
  const pinned = add('Pinned18', 3.0, 18, true);
  // Three above-P players who played the latest night: prev 19, 20,
  // 21. Windows [16,18], [17,18], [18,18] — all in the top ranks.
  const above19 = add('Above19', 3.0, 19, true);
  const above20 = add('Above20', 3.0, 20, true);
  const above21 = add('Above21', 3.0, 21, true);
  // Never-played: prev 22, 23, 24 (3) + 2 newcomers (null).
  const neverIds = [];
  neverIds.push(add('Never22', 3.0, 22, false));
  neverIds.push(add('Never23', 3.0, 23, false));
  neverIds.push(add('Never24', 3.0, 24, false));
  neverIds.push(add('NewcA', 3.5, null, false));
  neverIds.push(add('NewcB', 3.0, null, false));
  check(roster.length === 23, `fallback fixture: roster ${roster.length}, want 23`);
  const playedIds = [...regularIds, sit13, sit14, pinned, above19, above20, above21];
  check(playedIds.length === 18, `fallback fixture: played ${playedIds.length}, want 18`);
  // Sessions: Night 1 (all 18 played attend), Night 2 (all except
  // Reg10, who misses Nights 2-3), Night 3 latest (14 attend: the
  // 11 regulars except Reg10, plus Above19/20/21 — the sitters
  // Sit13, Sit14, Pinned18 sit out). So maxMove = floor(14 * 0.2) = 2
  // and Reg10 is a sitter with missed 2, enforced to 10 + 2 = 12.
  const s3Ids = [...regularIds.filter((id) => id !== regularIds[9]), above19, above20, above21];
  check(s3Ids.length === 14, `fallback fixture: Night 3 attendees ${s3Ids.length}, want 14`);
  const s2Ids = [...playedIds.filter((id) => id !== regularIds[9])];
  const mkSession = (id, date, attendees) => {
    const ms = [];
    const list = [...attendees];
    for (let i = 0; i + 1 < list.length; i += 2) ms.push(match(list[i], list[i + 1], 10, 7));
    return { id, date, status: 'completed', attendees: new Set(attendees), matches: ms };
  };
  const s1 = mkSession(1, '2026-12-03', playedIds);
  const s2 = mkSession(2, '2026-12-07', s2Ids);
  const s3 = mkSession(3, '2026-12-10', s3Ids);
  const rows = computeStandings({
    league: { id: 5, max_players: 36 }, roster, sessions: [s1, s2, s3],
    prevSnapshot: prevOf, latestCompleted: s3,
    latestCompletedAttendees: s3.attendees,
  });
  const by = byName(rows);
  check(rows.length === 23, `bottleneck table: ${rows.length} rows, want 23`);
  // The bottleneck resolves WITHOUT deferral, WITHOUT widening
  // windows and WITHOUT skipping the enforced drop.
  check(rows.relaxedBy === 0 && rows.dropSkipped === false,
    `bottleneck table: clean (relaxedBy ${rows.relaxedBy}, dropSkipped ${rows.dropSkipped}), want 0/false`);
  check(rows.map((r) => r.rank).sort((a, b) => a - b).join(',') ===
    Array.from({ length: 23 }, (_, i) => i + 1).join(','),
    'bottleneck table: ranks are a permutation of 1..23');
  // Every played player moved at most maxMove 2 from their previous
  // rank — no exceptions, no deferral.
  for (const id of playedIds) {
    const r = rows.find((x) => x.person_id === id);
    check(Math.abs(r.rank - r.previous) <= 2,
      `played ${r.name} rank ${r.rank}, prev ${r.previous}, moved ${r.rank - r.previous} (cap is 2)`);
  }
  // The above-P players and the pinned sitter stay in their windows
  // instead of being deferred to the bottom of the played group:
  // Above19 17 ([17,21]), Above20 18 ([18,22]), Above21 20
  // ([19,23]), Pinned18 19 (sitter window [18,20] — rank 18 was
  // taken by Above20 first in raw order). They land interleaved
  // with the never-played players (Never22 15, Never23 16).
  check(by['Above19'].rank === 17,
    `Above19 rank ${by['Above19'].rank}, want 17 (smallest rank in their window [17,21])`);
  check(by['Above20'].rank === 18,
    `Above20 rank ${by['Above20'].rank}, want 18 (smallest rank in their window [18,22])`);
  check(by['Above21'].rank === 20,
    `Above21 rank ${by['Above21'].rank}, want 20 (inside their window [19,23])`);
  check(by['Pinned18'].rank === 19,
    `Pinned18 rank ${by['Pinned18'].rank}, want 19 (sitter window [18,20], rank 18 taken by Above20)`);
  // The enforced drop is intact: Reg10 (prev 10, missed 2) is at 12.
  check(by['Reg10'].rank === 12,
    `Reg10 rank ${by['Reg10'].rank}, want 12 (enforced drop prev 10 + 2)`);
  check(by['Reg10'].maxMvmt === 'Y',
    `Reg10 maxMvmt ${by['Reg10'].maxMvmt}, want Y (moved exactly maxMove)`);
  // The never-played players take the leftover ranks in
  // previous-rank order (Never22 15, Never23 16, Never24 21,
  // newcomers 22/23 in DUPR order) — interleaved with the played
  // players wherever the windows fall.
  check(by['Never22'].rank === 15 && by['Never23'].rank === 16 && by['Never24'].rank === 21,
    `never-played with prev: ranks ${by['Never22'].rank},${by['Never23'].rank},${by['Never24'].rank}, want 15,16,21 (leftover ranks in previous-rank order)`);
  check(by['NewcA'].rank === 22 && by['NewcB'].rank === 23,
    `newcomers: ranks ${by['NewcA'].rank},${by['NewcB'].rank}, want 22,23 (DUPR desc)`);
}

console.log(`\n${count} STANDINGS CHECKS PASSED`);
process.exit(0);
