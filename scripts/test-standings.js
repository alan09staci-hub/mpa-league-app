// Standings — Max Movement cap + never-played bottom block (spec):
//   maxMove is 20% of the players opted in for the latest night,
//   floored (5 for a 27-player night); before any night completes it
//   is 20% of the league cap. Two groups (Alan, 2026-12-11: "MIka,
//   Li, Shana, put them all to the bottom, but by their rankings is
//   how far on the bottom they will be", "Seth, Cindy, all of
//   them"): players who have NOT played any night (played == 0)
//   form a fixed bottom block below the assignment group, ordered
//   by previous rank ascending, no previous rank last (DUPR desc,
//   then name) — Mika Matteo is highest in the block (40th of 63
//   on the live Night 3 table) and no unplaced never-played player
//   interleaves with the assignment group. Exception (Alan,
//   2026-12-11): a never-played player Alan placed by hand
//   (start_rank set) joins the assignment group, starting rank as
//   previous rank, so Leo can sit just above Karl Benzio before
//   his first night. The assignment group takes ranks 1..A by an
//   exact minimum-cost assignment (Hungarian
//   algorithm): cost 0 inside the cap window, growing with the
//   square of the distance past the cap outside it, plus a small
//   flat charge for breaking the cap at all, so unavoidable
//   violations are spread thin and small instead of concentrated
//   (the greedy deferral that first put the block at the bottom
//   moved Bryan Gibson 41st -> 14th; the cap-only table that
//   followed put Mika 11th). Cap windows: played the latest night
//   [previous - maxMove, previous + maxMove]; sat out [previous,
//   previous + maxMove] — absent players CANNOT move up without
//   breaking the cap, and no sitter is forced to an exact landing
//   spot (Alan, 2026-12-12: enforced drop removed; sitters drift
//   down through miss points only). A first miss stays free. A
//   newcomer with no previous rank who HAS played is anchored at
//   the roster bottom ([n - maxMove, n]); players who cannot reach
//   1..P inside the cap settle as low in the played group as the
//   optimum allows. The assignment always produces a complete
//   permutation: relaxedBy and dropSkipped stay 0/false. Raw order
//   is E/P Diff% - Penalty desc, wins desc, previous rank asc, DUPR desc,
//   name asc. The Max Mvmt flag is 'Y' for a player who moved
//   exactly maxMove spots from their previous rank, otherwise 'N' —
//   a player who played and an absent player with a miss penalty
//   are both measured that way; a first-miss
//   absent player is N, as is a newcomer who sat out; a newcomer
//   who played is measured from the bottom (n). No '*' and no null
//   after a night completes.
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

// ---- (a) Night 1: the cap is 5 (27 opted in); the 17 who sat out
// form the bottom block ------------------------------------------
// Expected table under the bottom-block rule (Alan, 2026-12-11):
// the 27 played players take ranks 1..27 by minimum-cost
// assignment and the 17 who never played take the fixed bottom
// block 28..44 in seed order (Seth seed 8 highest in the block at
// 28, then Shana 29, Chris 30, Cindy 31, Kari 32, Caroline 33,
// Melissa 34, Jason 35, Wanda 36, Jessie 37, Bryan Gibson 38,
// Karen 39, Laura 40, Michele 41, Donna 42, Jessica 43, Tom 44).
// Compressing the played group into 1..27 means the high-seed
// played players jump more than the cap (Lisa seed 22 -> 11,
// Griffin seed 42 -> 27) — spread thin by the assignment instead
// of concentrated. Flag counts: 0 '*', 35 'N', 9 'Y' (moved
// exactly 5: Zell, Justin, Parker, Karl, Ryley, Stew, Alan, Bryan
// Pantoja, Jamie). Sydnee (raw 12, 80%) finishes ahead of Dawn
// (raw 19, 63.3%) — same court, Sydnee outscored Dawn — and Dawn
// finishes behind Zell, Justin, Oscar, Parker, Sydnee and Ryley.
{
  const rows = night1Rows();
  const by = byName(rows);
  const expected = [
    ['Wilson Hulett', 1, 'N'], ['Zell Ellerson', 2, 'Y'], ['Oscar Godinez', 3, 'N'],
    ['Justin Johnson', 4, 'Y'], ['Parker Goss', 5, 'Y'], ['Sydnee Dalton', 6, 'N'],
    ['Karl Benzio', 7, 'Y'], ['Ryley McCoy', 8, 'Y'], ['Dawn Smith', 9, 'N'],
    ['Stew Merdian', 10, 'Y'], ['Lisa Demott', 11, 'N'], ['Alan Cortez', 12, 'Y'],
    ['Bryan Pantoja', 13, 'Y'], ['Michael Lane Wear', 14, 'N'], ['Jamie Lowery', 15, 'Y'],
    ['Kimberly Johnson', 16, 'N'], ['Jackson Edwards', 17, 'N'], ['Erubey Rosario', 18, 'N'],
    ['JJ Collins', 19, 'N'], ['Linda Berl', 20, 'N'], ['Alma Reyes', 21, 'N'],
    ['Jana Wear', 22, 'N'], ['Ciera Avera', 23, 'N'], ['Lacey Herndon', 24, 'N'],
    ['Angela Kiminas', 25, 'N'], ['David Walden', 26, 'N'], ['Griffin Dunn', 27, 'N'],
    ['Seth Berl', 28, 'N'], ['Shana Murphy', 29, 'N'], ['Chris Phillips', 30, 'N'],
    ['Cindy Spurlin', 31, 'N'], ['Kari Neal', 32, 'N'], ['Caroline Horne', 33, 'N'],
    ['Melissa Miller', 34, 'N'], ['Jason Cox', 35, 'N'], ['Wanda Oliver', 36, 'N'],
    ['Jessie Guerrero', 37, 'N'], ['Bryan Gibson', 38, 'N'], ['Karen Susan Womble', 39, 'N'],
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
  // The two groups never interleave: every played player is in
  // 1..27 and every never-played player is in the bottom block
  // 28..44, in seed order. Compressing the played group means
  // high-seed played players jump more than the cap (Griffin seed
  // 42 -> 27) — the assignment spreads those jumps instead of
  // concentrating them, and nobody who could stay inside their
  // window at the top was pushed out of it (Wilson through Jamie
  // all moved at most 5).
  for (const r of rows) {
    if (NIGHT1_ATTENDEES.has(r.person_id)) {
      check(r.rank <= 27, `played ${r.name} rank ${r.rank}, want <= 27`);
    } else {
      check(r.rank >= 28, `never-played ${r.name} rank ${r.rank}, want >= 28 (bottom block)`);
      check(r.rank >= r.previous, `sitter ${r.name} moved up (${r.previous} -> ${r.rank})`);
    }
  }
  const block = rows.filter((r) => r.played === 0).sort((x, y) => x.rank - y.rank);
  for (let i = 1; i < block.length; i++) {
    check(block[i].previous > block[i - 1].previous,
      `bottom block order: ${block[i - 1].name} (seed ${block[i - 1].previous}) ahead of ${block[i].name} (seed ${block[i].previous})`);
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
  check(counts['*'] === 0 && counts.N === 35 && counts.Y === 9,
    `flag counts ${JSON.stringify(counts)}, want {"*":0,"N":35,"Y":9}`);
  // Spot checks on the three kinds of flag.
  check(by['Alan Cortez'].maxMvmt === 'Y', 'Alan moved exactly 5, flagged Y');
  check(by['Wilson Hulett'].maxMvmt === 'N', 'Wilson moved 0, flagged N');
  check(by['Griffin Dunn'].maxMvmt === 'N', 'Griffin jumped 15 (seed 42 -> 27, bottom of the played group), flagged N');
  check(by['JJ Collins'].maxMvmt === 'N', 'JJ jumped 10 (seed 29 -> 19), flagged N');
  check(by['Karl Benzio'].maxMvmt === 'Y', 'Karl moved exactly 5 (2 -> 7), flagged Y');
  check(by['Michael Lane Wear'].maxMvmt === 'N', 'Michael jumped 10 (24 -> 14), flagged N');
  check(by['Kimberly Johnson'].maxMvmt === 'N', 'Kimberly jumped 10 (26 -> 16), flagged N');
  check(by['Dawn Smith'].maxMvmt === 'N', 'Dawn blocked (raw 19, final 9, seed 5), flagged N');
  check(by['Ciera Avera'].maxMvmt === 'N', 'Ciera jumped 11 (seed 34 -> 23), flagged N');
  check(by['Seth Berl'].maxMvmt === 'N', 'Seth sat out, flagged N');
  // The never-played players form the bottom block in seed order:
  // Seth (seed 8) highest in the block at 28, Shana (seed 11) 29,
  // Chris (seed 12) 30 — the best-ranked never-played player is
  // highest among them (Alan, 2026-12-11: put them all to the
  // bottom, by their rankings).
  check(by['Seth Berl'].rank === 28, 'never-played Seth highest in the bottom block, rank 28');
  check(by['Shana Murphy'].rank === 29, 'never-played Shana lands rank 29');
  check(by['Chris Phillips'].rank === 30, 'never-played Chris lands rank 30');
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
// bottom ([51, 55]); with 23 played players taking ranks 1..23 she
// cannot reach her anchor inside the cap, so she settles at the
// bottom of the played group, 23rd — above the never-played block
// (she played), nowhere near the top 3. Her flag is measured from
// the bottom: 55 -> 23 is not maxMove 4, so N. The 32 who sat out
// Night 2 have played == 0 and form the bottom block 24..55 in
// previous-rank order (P23 first among them).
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
  check(a.rank === 23,
    `Aholiba rank ${a.rank}, want 23 (bottom of the played group — anchor [51,55] is past it, not the top 3)`);
  check(a.rank !== 3, `Aholiba is not 3rd, got rank ${a.rank}`);
  check(a.maxMvmt === 'N',
    `Aholiba flag ${a.maxMvmt}, want N (55 -> 23 is not exactly maxMove 4)`);
  // Nobody else who PLAYED moved more than 4 from their previous
  // rank, and the groups never interleave: played 1..23,
  // never-played the bottom block 24..55.
  for (const r of rows) {
    if (r.previous != null && r.played >= 1) {
      check(Math.abs(r.rank - r.previous) <= 4, `${r.name} moved ${r.rank - r.previous}`);
    }
    if (r.played >= 1) check(r.rank <= 23, `played ${r.name} rank ${r.rank}, want <= 23`);
    else check(r.rank >= 24, `never-played ${r.name} rank ${r.rank}, want >= 24 (bottom block)`);
  }
  // The never-played players form the bottom block in
  // previous-rank order: P23 first among them (24th), P54 last.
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

// ---- (c3) Degenerate small table: two played newcomers, one sitter --
// maxMove is 0 (2 opted in) and two newcomers played. A and B take
// the played ranks 1 and 2 in raw order; M, who sat out both
// sessions, is never-played (played == 0) and forms the one-player
// bottom block at rank 3. No fallback, no widening, no throw — the
// exact assignment always produces a complete permutation.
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
  // No throw, ranks are a permutation of 1..3: A and B take the
  // played ranks in raw order, M the bottom block.
  check(rows.map((r) => r.rank).sort().join(',') === '1,2,3',
    `ranks are 1..3, got ${rows.map((r) => r.rank).sort().join(',')}`);
  check(by['A'].rank === 1 && by['B'].rank === 2 && by['M'].rank === 3,
    `A=${by['A'].rank}, B=${by['B'].rank}, M=${by['M'].rank}, want A=1, B=2, M=3 (played group, then bottom block)`);
  check(rows.relaxedBy === 0 && rows.dropSkipped === false,
    `c3: relaxedBy ${rows.relaxedBy}, dropSkipped ${rows.dropSkipped}, want 0/false (no fallback)`);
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
// Updated 2026-12-11 for the bottom block, and again the same day
// for placed never-played players joining the assignment group:
// 47 played players plus Frank, Alberto and Jezer (never played,
// placed by hand at start_rank 56/57/58) take ranks 1..50, and the
// 8 unplaced never-played players form the bottom block 51..58 in
// previous-rank order (F20 51, N0..N6 52-58). The placed three
// settle at the bottom of the assignment group in start-rank
// order (Frank 48, Alberto 49, Jezer 50). The played newcomers
// (Aholiba,
// Patti, Rose) cannot reach their anchor [54, 58] inside the
// played group, so they settle at its bottom in raw order:
// Aholiba 45, Rose 46, Patti 47. JJ, whose window is [20, 28],
// stays at 24. The table
// computes — no throw, no widening.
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
  check(by['F20'].rank === 51,
    `F20 (never played, unplaced) rank ${by['F20'].rank}, want 51 (highest in the bottom block — not the old enforced drop to 24)`);
  // The played newcomers settle near the bottom of the assignment
  // group in raw order (Aholiba 45, Rose 46, Patti 47), above the
  // placed never-played three (Frank 48, Alberto 49, Jezer 50) —
  // not mid-table on their high Night 2 scores. The unplaced
  // never-played players form the bottom block 51..58 in
  // previous-rank order.
  for (const n of ['Aholiba Dillard', 'Patti Merdian', 'Rose Schwartz']) {
    check(by[n].rank >= 45 && by[n].rank <= 47,
      `played newcomer ${n} rank ${by[n].rank} is at the bottom of the played group [45,47]`);
  }
  check(by['Aholiba Dillard'].rank === 45,
    `Aholiba rank ${by['Aholiba Dillard'].rank}, want 45 (bottom of the played group, first in raw order)`);
  check(by['Rose Schwartz'].rank === 46,
    `Rose rank ${by['Rose Schwartz'].rank}, want 46`);
  check(by['Patti Merdian'].rank === 47,
    `Patti rank ${by['Patti Merdian'].rank}, want 47`);

  check(by['Frank Jacob-Morales'].rank === 48,
    `Frank rank ${by['Frank Jacob-Morales'].rank}, want 48 (placed never-played, assignment group, start_rank 56)`);
  check(by['Alberto Lopez'].rank === 49,
    `Alberto rank ${by['Alberto Lopez'].rank}, want 49 (placed never-played, assignment group, start_rank 57)`);
  check(by['Jezer'].rank === 50,
    `Jezer rank ${by['Jezer'].rank}, want 50 (placed never-played, assignment group, start_rank 58)`);
  const newcomerRanks = [52, 53, 54, 55, 56, 57, 58];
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
  // Nobody who PLAYED moved more than 5 from their previous rank
  // in this fixture (maxMove 4; the five fillers who lost to JJ on
  // Night 1 and sat out Night 2 jump exactly 5 under the
  // compression). Placed never-played players join the assignment
  // group (Frank 56 -> 48, Alberto 57 -> 49, Jezer 58 -> 50);
  // unplaced never-played players form the bottom block in
  // previous-rank order (F20 20 -> 51).
  for (const r of rows) {
    if (r.previous != null && r.played >= 1) {
      check(Math.abs(r.rank - r.previous) <= 5,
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
  // rank 25 -> 23, Kimberly moves 16 -> 16 but her flag flips,
  // Jeff lands 43rd with a previous rank, and the bottom block
  // (ranks 28-45) shifts throughout. The point stands either way:
  // an unfrozen seed lets a rating change and a joiner move a
  // finished table.
  const drifted = computeStandings({
    league: { id: 5, max_players: 36 }, roster: mutated, sessions: [session],
    prevSnapshot: new Map(), latestCompleted: session,
    latestCompletedAttendees: new Set(NIGHT1_ATTENDEES),
  });
  const driftedBy = byName(drifted);
  check(driftedBy['Angela Kiminas'].previous === 33,
    `unfrozen Angela previous ${driftedBy['Angela Kiminas'].previous}, want 33 (the drift)`);
  check(driftedBy['Angela Kiminas'].rank === 23,
    `unfrozen Angela rank ${driftedBy['Angela Kiminas'].rank}, want 23 (was 25 frozen — the seed drift moved her)`);
  check(driftedBy['Kimberly Johnson'].rank === 16 && driftedBy['Kimberly Johnson'].maxMvmt === 'N',
    `unfrozen Kimberly ${driftedBy['Kimberly Johnson'].rank}[${driftedBy['Kimberly Johnson'].maxMvmt}], want 16[N]`);
  check(driftedBy['Jeff Dowell'].rank === 43 && driftedBy['Jeff Dowell'].previous === 43,
    `unfrozen Jeff ${driftedBy['Jeff Dowell'].rank}, prev ${driftedBy['Jeff Dowell'].previous}, want 43/43 (was 45/null frozen)`);
  check(driftedBy['Jessica Mothershed'].rank === 44 && driftedBy['Tom Mothershed'].rank === 45,
    `unfrozen tail Jessica ${driftedBy['Jessica Mothershed'].rank} / Tom ${driftedBy['Tom Mothershed'].rank}, want 44/45 (was 43/44 frozen — Jeff's insertion shifts the tail)`);
  // With the frozen seed the Night 1 table comes back exactly, on the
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
  check(frozenBy['JJ Collins'].rank === 19 && frozenBy['JJ Collins'].maxMvmt === 'N',
    'frozen JJ is 19th, flagged N');
  check(frozenBy['Griffin Dunn'].rank === 27 && frozenBy['Griffin Dunn'].maxMvmt === 'N',
    'frozen Griffin is 27th, flagged N (seed 42 -> 27, bottom of the played group)');
  check(frozenBy['Stew Merdian'].rank === 10 && frozenBy['Stew Merdian'].maxMvmt === 'Y',
    'frozen Stew is 10th, flagged Y');
  check(frozenBy['Alan Cortez'].rank === 12 && frozenBy['Alan Cortez'].maxMvmt === 'Y',
    'frozen Alan is 12th, flagged Y');
  const frozenCounts = { '*': 0, N: 0, Y: 0 };
  for (const r of frozen) if (r.maxMvmt) frozenCounts[r.maxMvmt]++;
  check(frozenCounts['*'] === 0 && frozenCounts.N === 36 && frozenCounts.Y === 9,
    `frozen flag counts ${JSON.stringify(frozenCounts)}, want {"*":0,"N":36,"Y":9} (35 Night 1 + Jeff)`);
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
  //   players' own windows. (The count was 198 under the absolute cap,
  //   where played windows ran over 1..N and the never-played players
  //   interleaved as fixed singletons; under the bottom block the
  //   played group compresses into 1..27 and the count is 110.)
  const MAXMOVE = 5;
  const N = rows.length;
  const P = rows.filter((r) => r.played >= 1 || r.start_rank != null).length; // 27 played
  const windowOf = (r) => {
    if (r.played === 0) {
      // Never played: fixed in the bottom block at their rank. A
      // swap between two never-played players is not feasible under
      // this model, but there are no inversions inside the block
      // (ordered by previous rank, and raw order among them is
      // previous rank too).
      return [r.rank];
    }
    if (r.previous == null) {
      // Played newcomer: bottom anchor [N - MAXMOVE, N].
      const out = [];
      for (let x = Math.max(1, N - MAXMOVE); x <= N; x++) out.push(x);
      return out;
    }
    const played = NIGHT1_ATTENDEES.has(r.person_id);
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
  check(inversions === 110, `Night 1 inversions ${inversions}, want 110`);
  check(swappable.length === 0,
    `swappable (unforced) inversions: ${swappable.slice(0, 5).join('; ')}${swappable.length > 5 ? ` (+${swappable.length - 5} more)` : ''}`);
  // Spot-check the forced pairs Alan named. Karl/Ryley: Karl's window
  // caps at 7, so Karl cannot take Ryley's rank 8. Dawn/Stew: Stew's
  // window floor is 10, so Stew cannot take Dawn's rank 9 — and this
  // one is forced even globally, since Dawn's rank is always <= 10 <=
  // Stew's rank. JJ/Wilson: JJ's window starts at 24, so JJ cannot
  // take Wilson's rank 1 (JJ sits 19th, past his cap, because the
  // played group compresses into 1..27).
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
// (Infinity) as the raw tie-break. Pam has not played yet, but Alan
// placed her by hand, so she joins the assignment group with her
// start rank as previous (Alan, 2026-12-11: a placed never-played
// player can be lifted above the bottom block — Leo above Karl).
// One miss is free, so her sitter window is [4, 6] and she lands
// 6th. Bob, unplaced and never played, is the bottom block alone
// at 14th. The start rank sets Previous, and once she plays it is
// consumed and her earned rank takes over.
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
  check(pam.rank === 6,
    `placed newcomer (never played, start_rank 4) ranks in the assignment group at 6, got ${pam.rank}`);
  check(bob.rank === 14,
    `unplaced newcomer (never played) is the bottom block at 14, got ${bob.rank}`);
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
  // but the placement lifts her into the assignment group; her
  // window [14, 16] cannot reach it (ranks 1..13), so she settles
  // at its bottom, 13th, ahead of unplaced Bob at 14th.
  const lauraRoster = roster.map((p) => (p.person_id === 13 ? { ...p, start_rank: 14 } : p));
  const lauraSeed = new Map([[1, 1], [2, 2], [3, 3], [4, 4], [5, 5], [6, 6],
    [7, 7], [8, 8], [9, 9], [10, 10], [11, 11], [12, 12], [13, 36]]);
  const laura = computeStandings({
    ...base, roster: lauraRoster, prevSnapshot: new Map(), seedSnapshot: lauraSeed,
  });
  const lauraPam = byName(laura)['Placed Pam'];
  check(lauraPam.previous === 14,
    `seed-36 player with start_rank 14 reads Previous 14, got ${lauraPam.previous}`);
  check(lauraPam.rank === 13,
    `seed-36 player placed at 14 (never played) settles at the bottom of the assignment group, 13, got ${lauraPam.rank}`);
  check(lauraPam.rank < byName(laura)['Bottom Bob'].rank,
    'placed newcomer ranks ahead of unplaced newcomer in the bottom block');
}

// ---- (k) No enforced drop: a 2nd miss costs points, not an exact drop --
// Alan, 2026-12-12 (superseding 2026-12-07): the enforced drop to
// exactly previous + maxMove fought the bottom block and broke the
// cap. An absent player carrying a miss penalty keeps the sitter
// window [previous, previous + maxMove] and drifts down through the
// points penalty only. A first miss stays free. A player who PLAYED
// the latest night keeps [previous - maxMove, previous + maxMove]
// even with missed >= 2 from earlier nights.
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
  // — missed 2, absent in the latest night. Window [10, 14], no
  // exact landing: her raw score (97.5) is the best in the room, so
  // she holds rank 10 (she cannot move up as a sitter). Sitter1
  // (prev 12) missed only session 3 — first miss free, window
  // [12, 16], stays 12.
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
  // (a) Sitter2: 2nd miss, absent, prev 10 -> holds 10, no exact drop.
  const s2r = by['Sitter2'];
  check(s2r.missed === 2, `Sitter2 missed ${s2r.missed}, want 2`);
  check(s2r.missPenalty === 2.5, `Sitter2 missPenalty ${s2r.missPenalty}, want 2.5`);
  check(s2r.score === 97.5, `Sitter2 score ${s2r.score}, want 97.5 (100 E/P - 2.5 penalty)`);
  check(s2r.rank === 10, `Sitter2 rank ${s2r.rank}, want 10 (sitter window [10,14], no enforced drop)`);
  check(s2r.maxMvmt === 'N', `Sitter2 held her spot, flagged ${s2r.maxMvmt}, want N`);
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
  // even with missed >= 2 from earlier nights.
  // 12 players, 3 completed sessions, latest has 10 attendees ->
  // maxMove is 2. Played2 (prev 8) missed sessions 1 and 2 and
  // played session 3 (4 wins, 15-0, E/P 100%, score 97.5 after the
  // 2.5 penalty). His window is [6, 10]; a sitter window would
  // have been [10, 12]. He takes rank 6 — he moved UP, which the
  // sitter rule forbids.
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
    `Played2 rank ${p2.rank} is below 10 — he moved up as a played player`);
  check(p2.maxMvmt === 'Y', `Played2 moved exactly 2, flagged ${p2.maxMvmt}, want Y`);
  for (const r of rows) {
    check(r.maxMvmt === 'Y' || r.maxMvmt === 'N',
      `${r.name} maxMvmt ${r.maxMvmt}, want Y or N`);
  }
}
{
  // (k2) Low-score sitter: the sitter window [previous, previous +
  // maxMove] bounds the drift — a lowest raw score cannot drag her
  // to the bottom (the old wide window let Seth Berl fall to 40th
  // live on Night 2). LowSitter (prev 10, E/P 0, score -2.5) drifts
  // to the bottom of her window, 14 — by points, not by an exact
  // enforced landing.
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
  check(low.rank === 14, `LowSitter rank ${low.rank}, want 14 (bottom of sitter window [10,14] — not the table bottom)`);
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
  // sitter windows with no exact landing (relaxedBy 0, dropSkipped
  // false): Karl holds 2, Patti drifts 5 -> 6. Seven played players
  // take ranks 1..7 (Alan 1, Karl 2, Aholiba 3, F1 4, F2 5, Patti 6,
  // Jezer 7 — the played newcomer settles at the bottom of the
  // played group, his anchor [9, 10] being past it). Seth, Mika
  // and Keith never played at all, so they form the bottom block
  // 8..10 in previous-rank order: Seth 8, Mika 9, Keith 10. The
  // miss counts and penalties above are the point of this test and
  // are unaffected by the assignment.
  check(rows.relaxedBy === 0 && rows.dropSkipped === false,
    `no fallback for this fixture (relaxedBy ${rows.relaxedBy}, dropSkipped ${rows.dropSkipped}), want 0/false`);
  check(by['Seth'].rank === 8, `Seth rank ${by['Seth'].rank}, want 8 (never played, highest in the bottom block)`);
  check(by['Patti'].rank === 6, `Patti rank ${by['Patti'].rank}, want 6 (sitter window [5,6], drifts to 6)`);
  check(by['Mika'].rank === 9, `Mika rank ${by['Mika'].rank}, want 9 (never played, second in the bottom block)`);
  check(by['Karl'].rank === 2, `Karl rank ${by['Karl'].rank}, want 2 (played Night 1, sitter window [2,3], no exact drop)`);
  // A newcomer with no previous rank has no sitter window — Keith's
  // score is -5 on 3 misses,
  // and he takes the last rank of the bottom block (10, last among
  // the never-played players by DUPR/name). Jezer, who played the
  // latest night, is a played newcomer: his anchor is [9, 10], past
  // the played group, so he settles at its bottom, 7 — not the top
  // of the table.
  check(by['Keith'].previous == null, 'Keith has no previous rank');
  check(by['Keith'].score === -5, `Keith score ${by['Keith'].score}, want -5 (E/P 0 - 5.0 penalty)`);
  check(by['Keith'].rank === 10,
    `Keith rank ${by['Keith'].rank}, want 10 (never played, no previous rank, last in the bottom block)`);
  check(by['Jezer'].rank === 7,
    `Jezer rank ${by['Jezer'].rank}, want 7 (played newcomer, bottom of the played group)`);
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
  // here we spot-check the played players' ranks against it.
  const rows = night1Rows();
  const by = byName(rows);
  for (const r of rows) {
    check(r.missed <= 1, `${r.name} missed ${r.missed}, want <= 1 (Night 1, one session)`);
  }
  const playedRanks = {
    'Wilson Hulett': 1, 'Zell Ellerson': 2, 'Oscar Godinez': 3, 'Justin Johnson': 4,
    'Parker Goss': 5, 'Sydnee Dalton': 6, 'Karl Benzio': 7, 'Ryley McCoy': 8,
    'Dawn Smith': 9, 'Stew Merdian': 10, 'Alan Cortez': 12, 'Bryan Pantoja': 13,
    'Lisa Demott': 11, 'Michael Lane Wear': 14, 'Kimberly Johnson': 16,
    'Jamie Lowery': 15, 'JJ Collins': 19, 'Griffin Dunn': 27,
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
// Invariants every computed table must satisfy, whatever maxMove
// is: ranks are a permutation of 1..n; the assignment group (played
// players plus never-played players Alan placed by hand with a
// start_rank) occupies exactly ranks 1..A and the unplaced
// never-played players the fixed bottom block A+1..n in
// previous-rank order (no previous rank last, DUPR desc then name);
// Max Mvmt is Y or N only; relaxedBy is 0 (the
// exact assignment never widens the windows). Cap violations among
// played players are NOT invariant failures any more: compressing
// the played group above the bottom block makes some violations
// unavoidable, and the assignment minimizes them — the sections
// below pin the actual ranks where that matters. prevOf maps
// person_id to the previous rank (snapshot or start_rank);
// playedSet is the latest night's attendees (kept for signature
// compatibility; the block checks read each row's played count).
function assertTableInvariants(rows, maxMove, prevOf, playedSet, label) {
  const n = rows.length;
  const P = rows.filter((r) => r.played >= 1 || r.start_rank != null).length;
  check(rows.map((r) => r.rank).sort((a, b) => a - b).join(',') ===
    Array.from({ length: n }, (_, i) => i + 1).join(','),
    `${label}: ranks are a permutation of 1..${n}`);
  check(rows.relaxedBy === 0,
    `${label}: relaxedBy ${rows.relaxedBy}, want 0 (windows never widened)`);
  for (const r of rows) {
    if (r.played >= 1 || r.start_rank != null) {
      check(r.rank <= P,
        `${label}: assignment-group ${r.name} rank ${r.rank}, want <= ${P} (above the bottom block)`);
    } else {
      check(r.rank > P,
        `${label}: unplaced never-played ${r.name} rank ${r.rank}, want > ${P} (bottom block)`);
    }
    check(r.maxMvmt === 'Y' || r.maxMvmt === 'N',
      `${label}: ${r.name} maxMvmt ${r.maxMvmt}, want Y or N`);
  }
  const block = rows.filter((r) => r.played === 0 && r.start_rank == null).sort((a, b) => a.rank - b.rank);
  block.forEach((r, i) => {
    check(r.rank === P + 1 + i,
      `${label}: bottom block ${r.name} rank ${r.rank}, want ${P + 1 + i}`);
  });
  for (let i = 1; i < block.length; i++) {
    const pa = block[i - 1].previous == null ? Infinity : block[i - 1].previous;
    const pb = block[i].previous == null ? Infinity : block[i].previous;
    check(pa <= pb,
      `${label}: bottom block order ${block[i - 1].name} (prev ${block[i - 1].previous}) ahead of ${block[i].name} (prev ${block[i].previous})`);
  }
}
{
  const { roster, fillerByRank, night1, night2, snap2, n2rows } = night3Base();
  // The strict Night 2 table (what the live endpoint must return once
  // the basis is fixed) uses no fallback.
  // dropSkipped is true: Frank/Alberto/Jezer are placed
  // never-played players in the assignment group now, and their
  // enforced-drop targets (start_rank + 4, capped at 58) fall
  // below the group, so the targets are reported not held.
  check(n2rows.relaxedBy === 0 && n2rows.dropSkipped === false,
    `Night 2 strict table: relaxedBy ${n2rows.relaxedBy}, dropSkipped ${n2rows.dropSkipped}, want 0/false`);
  check(byName(n2rows)['JJ Collins'].rank === 24, `Night 2 JJ rank ${byName(n2rows)['JJ Collins'].rank}, want 24 (previous rank, inside his window)`);
  check(byName(n2rows)['F20'].rank === 51, `Night 2 F20 rank ${byName(n2rows)['F20'].rank}, want 51 (unplaced never played, highest in the bottom block — not the old enforced drop to 24)`);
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
  // The table computes cleanly with NO fallback: the exact
  // assignment always produces a complete permutation and F20 sits
  // in the bottom block. dropSkipped reports the placed
  // never-played players' enforced-drop targets falling below the
  // assignment group, as in the Night 2 table above.
  check(rows.dropSkipped === false,
    `Night 3 rained-out table: dropSkipped ${rows.dropSkipped}, want false (no enforced targets)`);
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

// ---- (c6) General case: the assignment computes for any maxMove ----
// Same Night 3 setup as (c5), varying the opt-in count so maxMove runs
// 0, 1, 2, 4, 5. Every case must compute a complete permutation with
// the bottom block intact — the exact assignment never throws and
// never widens the windows, whatever the cap.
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
  // maxMove 0 (4 opt-ins): JJ stays at his previous rank and F20
  // heads the bottom block (the 50-player assignment group — 48
  // played including Jezer's opt-in, plus placed Frank and Alberto
  // — takes 1..50, so the block starts at 51).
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
    check(by['F20'].rank === 51, `maxMove 0: F20 rank ${by['F20'].rank}, want 51 (unplaced never played, highest in the bottom block)`);
  }
}

// ---- (c7) Completed small nights (correct basis) at maxMove 1 and 2 ----
// A night that actually played with few attendees must compute too.
// Same base as (c5)/(c6), but Night 3 is completed with matches
// among its attendees. With maxMove 1 and dozens of enforced-drop
// sitters walling off the bottom of the played group, a cannot-reach
// player can be squeezed high (Jezer, prev 58 by start rank, lands
// 6th in the 5-attendee case) — the assignment still minimizes the
// total violation and the bottom block stays exact; that degenerate
// shape is pinned by the invariants, not by individual ranks.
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

// ---- (c8) Bottom sitters: no exact targets, no collision ----
// Two absent players with missed >= 2 at the bottom (prev 9, 10,
// maxMove 1) keep sitter windows [9,10] and [10,10] and settle 9/10
// with no target to collide over. They must have PLAYED once —
// players who never played join the bottom block instead.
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
  // (missed 2 each).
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
    check(false, `bottom sitters must compute, threw: ${e.message}`);
    rows = [];
  }
  check(rows.length === 10, `bottom sitters: 10 rows, got ${rows.length}`);
  const by = byName(rows);
  check(by['P10'].rank === 10,
    `bottom sitters: P10 rank ${by['P10'].rank}, want 10 (sitter window [10,10])`);
  check(by['P9'].rank === 9,
    `bottom sitters: P9 rank ${by['P9'].rank}, want 9 (sitter window [9,10], cannot move up)`);
  check(rows.dropSkipped === false,
    `bottom sitters: dropSkipped ${rows.dropSkipped}, want false (no enforced targets to collide)`);
  check(rows.relaxedBy === 0,
    `bottom sitters: relaxedBy ${rows.relaxedBy}, want 0`);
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
  // A played player with a high previous rank settles at the bottom
  // of the played group: add a played player with prev 18 who
  // played both nights — their window [16, 20] cannot reach the
  // played group (11 played, ranks 1..11), so they take its bottom
  // rank, 11, above the whole bottom block (S11..S15 at 12..16,
  // N0..N4 at 17..21). They do NOT interleave with the
  // never-played players, and they do not jump to the top.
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
    check(by2['HighPrev'].rank === 11,
      `played HighPrev (prev 18) rank ${by2['HighPrev'].rank}, want 11 (bottom of the played group, above the bottom block)`);
    check(by2['S11'].rank === 12 && by2['N4'].rank === 21,
      `bottom block S11 ${by2['S11'].rank} .. N4 ${by2['N4'].rank}, want 12..21`);
    check(rows2.map((r) => r.rank).sort((a, b) => a - b).join(',') ===
      Array.from({ length: 21 }, (_, i) => i + 1).join(','),
      'HighPrev fixture: ranks are a permutation of 1..21');
  }
}

// ---- (m) Live-like 63-player table: bottom block + minimum jumps --
// Alan, 2026-12-11: "MIka, Li, Shana, put them all to the bottom,
// but by their rankings is how far on the bottom they will be" and
// "Seth, Cindy, all of them." 63 on the roster, 39 played at least
// one night, 24 never played. The never-played players form the
// fixed bottom block 40..63 in previous-rank order — Mika Matteo
// 40th, Seth 41, Li 42, Shana 43, Cindy 44, Kari 45, Caroline 46,
// Melissa 47, Wanda 48, Karen 49, Michael Schwarz 50, Michele 51,
// Donna 52, Juan 53, John 54, Marvin 55, Dion 56, then the
// no-previous newcomers in DUPR order (Keith 57, Joseph 58, Jett
// 59, Frank 60, Tammy 61, Alberto 62, Baer 63) — and no
// never-played player sits in ranks 1..39. The 39 played players
// take ranks 1..39 by minimum-cost assignment: the six who cannot
// reach the played group inside the cap (Jessica prev 47, Tom 48,
// Aholiba 51, Patti 52, Rose 53, Jezer no previous) settle at its
// bottom (34..39), Patti's and Rose's enforced targets (56/57)
// fall inside the bottom block so dropSkipped reports them, and
// the largest jump is 15 — not the 25-31 spot jumps of the old
// greedy split (Bryan Gibson 41 -> 14) that got Alan phone calls.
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
    `63-player table: relaxedBy ${rows.relaxedBy}, dropSkipped ${rows.dropSkipped}, want 0/false`);
  check(rows.map((r) => r.rank).sort((a, b) => a - b).join(',') ===
    Array.from({ length: 63 }, (_, i) => i + 1).join(','),
    '63-player table: ranks are a permutation of 1..63');
  // The groups never interleave: played 1..39, never-played the
  // bottom block 40..63. Compressing the played group makes some
  // cap violations unavoidable; the assignment spreads them (the
  // largest jump among previous-rank holders is 15, and 16 of them
  // jump more than the cap — pinned here so a regression to the
  // greedy deferral, with its 25-31 spot jumps, fails loudly).
  for (const id of playedIds) {
    const r = rows.find((x) => x.person_id === id);
    check(r.rank <= 39, `played ${r.name} rank ${r.rank}, want <= 39 (above the bottom block)`);
  }
  const jumps = playedIds
    .map((id) => rows.find((x) => x.person_id === id))
    .filter((r) => r.previous != null)
    .map((r) => r.previous - r.rank);
  check(Math.max(...jumps) === 15,
    `largest played jump ${Math.max(...jumps)}, want 15 (not the old split's 25-31)`);
  check(jumps.filter((j) => j > 4).length === 21,
    `played players jumping more than the cap: ${jumps.filter((j) => j > 4).length}, want 21`);
  // The never-played players form the bottom block 40..63 in
  // previous-rank order: Mika first (prev 14) at 40, then Seth 41,
  // Li 42, Shana 43, Cindy 44, Kari 45, Caroline 46, Melissa 47,
  // Wanda 48, Karen 49, Michael Schwarz 50, Michele 51, Donna 52,
  // Juan 53, John 54, Marvin 55, Dion 56, then the no-previous
  // newcomers in DUPR order (Keith 57, Joseph 58, Jett 59, Frank
  // 60, Tammy 61, Alberto 62, Baer 63).
  const neverOrder = [
    ['Mika Matteo', 40], ['Seth Berl', 41], ['Li Zhang', 42],
    ['Shana Murphy', 43], ['Cindy Spurlin', 44], ['Kari Neal', 45],
    ['Caroline Horne', 46], ['Melissa Miller', 47], ['Wanda Oliver', 48],
    ['Karen Susan Womble', 49], ['Michael Schwarz', 50],
    ['Michele Rumbaugh', 51], ['Donna Bennett', 52], ['Juan cacho', 53],
    ['John Rumbaugh', 54], ['Marvin Powell', 55], ['Dion Brown', 56],
    ['Keith Blalock', 57], ['Joseph Aracri', 58], ['Jett Kiminas', 59],
    ['Frank Jacob-Morales', 60], ['Tammy Leigh Merritt', 61],
    ['Alberto Lopez', 62], ['Michael Baer', 63],
  ];
  neverOrder.forEach(([name, rank]) => {
    check(by[name].rank === rank,
      `never-played ${name} rank ${by[name].rank}, want ${rank} (bottom block in previous-rank order)`);
  });
  // Mika is the highest-ranked never-played player.
  const neverRanks = rows.filter((r) => r.played === 0).map((r) => r.rank);
  check(by['Mika Matteo'].rank === Math.min(...neverRanks),
    `Mika rank ${by['Mika Matteo'].rank} is the highest among the never-played players (min ${Math.min(...neverRanks)})`);
  // The six played players who cannot reach 1..39 inside the cap
  // settle at the bottom of the played group, in previous-rank
  // order — not at ranks 11-20.
  check(by['Jessica Mothershed'].rank === 34,
    `Jessica rank ${by['Jessica Mothershed'].rank}, want 34 (prev 47, bottom of the played group)`);
  check(by['Tom Mothershed'].rank === 35,
    `Tom rank ${by['Tom Mothershed'].rank}, want 35 (prev 48)`);
  check(by['Aholiba Dillard'].rank === 36,
    `Aholiba rank ${by['Aholiba Dillard'].rank}, want 36 (prev 51)`);
  check(by['Jezer Reyes'].rank === 39,
    `Jezer rank ${by['Jezer Reyes'].rank}, want 39 (played newcomer, bottom of the played group — not mid-table on his high score)`);
  // Patti and Rose are sitters with missed 2 — their enforced
  // targets (56/57) fall inside the bottom block, so they settle
  // with the cannot-reach group and dropSkipped reports it.
  check(by['Patti Merdian'].missed === 2, `Patti missed ${by['Patti Merdian'].missed}, want 2`);
  check(by['Rose Schwartz'].missed === 2, `Rose missed ${by['Rose Schwartz'].missed}, want 2`);
  check(by['Patti Merdian'].rank === 37,
    `Patti rank ${by['Patti Merdian'].rank}, want 37 (prev 52, target 56 inside the bottom block)`);
  check(by['Rose Schwartz'].rank === 38,
    `Rose rank ${by['Rose Schwartz'].rank}, want 38 (prev 53, target 57 inside the bottom block)`);
  for (const r of rows) {
    check(r.maxMvmt === 'Y' || r.maxMvmt === 'N',
      `${r.name} maxMvmt ${r.maxMvmt}, want Y or N`);
  }
}

// ---- (n) Bottleneck fixture: high-previous played players crowd
// the bottom of the played group -----------------------------------
// Live Night 3 shape at a smaller scale: P = 18 played, maxMove = 2
// (14 attend the latest night), and the players with prev 19/20/21
// who played the latest night plus the sitter with prev 18 == P
// crowd the bottom ranks of the played group. Under the bottom
// block the never-played players take ranks 19..23 and the played
// group compresses into 1..18: Above19 (window [17,21]) stays
// inside his cap at 17, Pinned18 (sitter window [18,20]) at 18,
// and Above20/Above21 — whose windows [18,22]/[19,23] barely
// reach or cannot reach the played group — settle just above them
// at 15/16 with the smallest jumps the optimum allows (5 each),
// instead of being deferred to the top of the table. Reg10 drifts
// to 12 by points, relaxedBy 0, dropSkipped false.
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
  // The bottleneck resolves WITHOUT deferral to the top, WITHOUT
  // widening windows and WITHOUT skipping the enforced drop.
  check(rows.relaxedBy === 0 && rows.dropSkipped === false,
    `bottleneck table: clean (relaxedBy ${rows.relaxedBy}, dropSkipped ${rows.dropSkipped}), want 0/false`);
  check(rows.map((r) => r.rank).sort((a, b) => a - b).join(',') ===
    Array.from({ length: 23 }, (_, i) => i + 1).join(','),
    'bottleneck table: ranks are a permutation of 1..23');
  // Every played player is above the bottom block, and only the
  // two above-P players jump more than maxMove 2 (5 each — the
  // minimum the compression allows).
  for (const id of playedIds) {
    const r = rows.find((x) => x.person_id === id);
    check(r.rank <= 18,
      `played ${r.name} rank ${r.rank}, want <= 18 (above the bottom block)`);
    if (r.name !== 'Above20' && r.name !== 'Above21') {
      check(Math.abs(r.rank - r.previous) <= 2,
        `played ${r.name} rank ${r.rank}, prev ${r.previous}, moved ${r.rank - r.previous} (cap is 2)`);
    }
  }
  check(by['Above19'].rank === 17,
    `Above19 rank ${by['Above19'].rank}, want 17 (inside their window [17,21])`);
  check(by['Above20'].rank === 15,
    `Above20 rank ${by['Above20'].rank}, want 15 (prev 20, smallest jump the optimum allows)`);
  check(by['Above21'].rank === 16,
    `Above21 rank ${by['Above21'].rank}, want 16 (prev 21, cannot reach 1..18 inside the cap)`);
  check(by['Pinned18'].rank === 18,
    `Pinned18 rank ${by['Pinned18'].rank}, want 18 (sitter window [18,20], bottom of the played group)`);
  // Reg10 (prev 10, missed 2) drifts to 12, bottom of [10,12].
  check(by['Reg10'].rank === 12,
    `Reg10 rank ${by['Reg10'].rank}, want 12 (sitter window [10,12])`);
  check(by['Reg10'].maxMvmt === 'Y',
    `Reg10 maxMvmt ${by['Reg10'].maxMvmt}, want Y (moved exactly maxMove)`);
  // The never-played players form the bottom block 19..23 in
  // previous-rank order (Never22 19, Never23 20, Never24 21,
  // newcomers 22/23 in DUPR order).
  check(by['Never22'].rank === 19 && by['Never23'].rank === 20 && by['Never24'].rank === 21,
    `never-played with prev: ranks ${by['Never22'].rank},${by['Never23'].rank},${by['Never24'].rank}, want 19,20,21 (bottom block in previous-rank order)`);
  check(by['NewcA'].rank === 22 && by['NewcB'].rank === 23,
    `newcomers: ranks ${by['NewcA'].rank},${by['NewcB'].rank}, want 22,23 (DUPR desc)`);
}


// ---- (o) Bottom block + minimum jumps: Bryan window, degenerate
// shapes ----------------------------------------------------------
// The live shape in miniature: a played player whose window reaches
// the played group (Bryan Gibson prev 41, window [37,45], P = 39)
// must land inside or beside the cap at the bottom of the played
// group — NOT deferred to the top of the table (41 -> 14 under the
// old greedy split). Here P = 10, maxMove 2: BryanAnalog (prev 11,
// window [9,13]) takes rank 10, inside his cap; CieraAnalog
// (prev 10, window [8,12]) takes 8; the never-played players form
// the bottom block 11..14 in previous-rank order, no-previous last.
{
  const mk = (id, name, dupr) => ({
    person_id: id, name, dupr_id: null, dupr_rating: dupr ?? null,
    joined_at: new Date('2026-11-01'), admin_penalty: 0, start_rank: null,
  });
  const match = (a, b, s1, s2) => ({
    kind: 'match', team1_p1: a, team1_p2: null, team2_p1: b, team2_p2: null,
    score1: s1, score2: s2, target_score: 15,
  });
  const roster = [];
  const prev = new Map();
  for (let i = 1; i <= 8; i++) { roster.push(mk(i, `P${i}`, 4 - i * 0.1)); prev.set(i, i); }
  roster.push(mk(9, 'CieraAnalog', 3.0)); prev.set(9, 10);
  roster.push(mk(10, 'BryanAnalog', 3.0)); prev.set(10, 11);
  roster.push(mk(11, 'Never9', 3.0)); prev.set(11, 9);
  roster.push(mk(12, 'Never12', 3.0)); prev.set(12, 12);
  roster.push(mk(13, 'Never13', 3.0)); prev.set(13, 13);
  roster.push(mk(14, 'NeverNew', 3.5));
  const attendees = new Set([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  const ms = [];
  for (let i = 1; i + 1 <= 10; i += 2) ms.push(match(i, i + 1, 10, 7));
  const s1 = { id: 1, date: '2026-12-03', status: 'completed', attendees, matches: ms };
  const s2 = { id: 2, date: '2026-12-07', status: 'completed', attendees, matches: ms };
  const rows = computeStandings({
    league: { id: 5, max_players: 36 }, roster, sessions: [s1, s2],
    prevSnapshot: prev, latestCompleted: s2, latestCompletedAttendees: attendees,
  });
  const by = byName(rows);
  check(by['BryanAnalog'].rank === 10,
    `BryanAnalog rank ${by['BryanAnalog'].rank}, want 10 (prev 11, window [9,13] — inside the cap, not deferred to the top)`);
  check(by['CieraAnalog'].rank === 8,
    `CieraAnalog rank ${by['CieraAnalog'].rank}, want 8 (prev 10, window [8,12])`);
  check(by['Never9'].rank === 11 && by['Never12'].rank === 12 &&
    by['Never13'].rank === 13 && by['NeverNew'].rank === 14,
    `bottom block ${by['Never9'].rank},${by['Never12'].rank},${by['Never13'].rank},${by['NeverNew'].rank}, want 11,12,13,14 (previous-rank order, no-previous last)`);
  for (const r of rows) {
    if (r.played >= 1) check(r.rank <= 10, `played ${r.name} rank ${r.rank}, want <= 10`);
    else check(r.rank >= 11, `never-played ${r.name} rank ${r.rank}, want >= 11 (bottom block)`);
  }
  check(rows.relaxedBy === 0 && rows.dropSkipped === false,
    `Bryan-window fixture: relaxedBy ${rows.relaxedBy}, dropSkipped ${rows.dropSkipped}, want 0/false`);
}
{
  // Nobody has played: the whole table is the bottom block, ordered
  // by previous rank, no-previous last by DUPR desc.
  const mk = (id, name, dupr) => ({
    person_id: id, name, dupr_id: null, dupr_rating: dupr,
    joined_at: new Date('2026-11-01'), admin_penalty: 0, start_rank: null,
  });
  const roster = [mk(1, 'A', 3.0), mk(2, 'B', 3.0), mk(3, 'C', 4.0), mk(4, 'D', 3.5)];
  const s1 = { id: 1, date: '2026-12-03', status: 'completed', attendees: new Set(), matches: [] };
  const rows = computeStandings({
    league: { id: 5, max_players: 36 }, roster, sessions: [s1],
    prevSnapshot: new Map([[1, 2], [2, 1]]), latestCompleted: s1,
    latestCompletedAttendees: new Set(),
  });
  check(rows.map((r) => r.name).join(',') === 'B,A,C,D',
    `nobody played: order ${rows.map((r) => r.name).join(',')}, want B,A,C,D (bottom block = whole table)`);
  check(rows.map((r) => r.rank).join(',') === '1,2,3,4',
    'nobody played: ranks are 1..4');
}
{
  // A snapshot rank past the roster size (roster shrank after a
  // finish) must not throw: the player settles at the bottom of
  // the played group.
  const mk = (id, name) => ({
    person_id: id, name, dupr_id: null, dupr_rating: 3.0,
    joined_at: new Date('2026-11-01'), admin_penalty: 0, start_rank: null,
  });
  const match = (a, b, s1, s2) => ({
    kind: 'match', team1_p1: a, team1_p2: null, team2_p1: b, team2_p2: null,
    score1: s1, score2: s2, target_score: 15,
  });
  const roster = [mk(1, 'A'), mk(2, 'B'), mk(3, 'Deep')];
  const attendees = new Set([1, 2, 3]);
  const s1 = {
    id: 1, date: '2026-12-03', status: 'completed', attendees,
    matches: [match(1, 2, 10, 7), match(3, 1, 10, 7)],
  };
  let rows;
  try {
    rows = computeStandings({
      league: { id: 5, max_players: 36 }, roster, sessions: [s1],
      prevSnapshot: new Map([[1, 1], [2, 2], [3, 99]]), latestCompleted: s1,
      latestCompletedAttendees: attendees,
    });
  } catch (e) {
    check(false, `prev past roster size must compute, threw: ${e.message}`);
    rows = [];
  }
  check(byName(rows)['Deep'].rank === 3,
    `Deep (prev 99, roster 3) rank ${byName(rows)['Deep'].rank}, want 3 (bottom of the played group, no throw)`);
}


// ---- (p) Placed never-played player lifts into the assignment group --
// Alan, 2026-12-11: Leo (Leandro Exposito) is being added before his
// first night and Alan wants him just above Karl Benzio, who is
// parked at the bottom of the assignment group by a hand-set
// start_rank (63 live; 30 here) directly above Mika Matteo, top of
// the never-played block. A never-played player WITH a start_rank
// joins the assignment group (starting rank as previous rank);
// without one he stays in the bottom block. Miniature of the live
// bottom: 10 regular played, Jezer (played newcomer, bottom
// anchor), Karl (played once, missed 2, start_rank 30), Leo (never
// played), Mika/Seth (never played, prev 11/13). Latest night 11
// attend, so maxMove is 2.
{
  const mk = (id, name, startRank) => ({
    person_id: id, name, dupr_id: null, dupr_rating: 3.0,
    joined_at: new Date('2026-11-01'), admin_penalty: 0,
    start_rank: startRank ?? null,
  });
  const match = (a, b, s1, s2) => ({
    kind: 'match', team1_p1: a, team1_p2: null, team2_p1: b, team2_p2: null,
    score1: s1, score2: s2, target_score: 15,
  });
  const build = (leoStart, includeLeo = true) => {
    const roster = [];
    const prev = new Map();
    for (let i = 1; i <= 10; i++) { roster.push(mk(i, `P${i}`)); prev.set(i, i); }
    roster.push(mk(11, 'Karl Benzio', 30));
    roster.push(mk(12, 'Jezer Reyes'));
    if (includeLeo) roster.push(mk(13, 'Leandro Exposito', leoStart));
    roster.push(mk(14, 'Mika Matteo')); prev.set(14, 11);
    roster.push(mk(15, 'Seth Berl')); prev.set(15, 13);
    const reg = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    const ms = [];
    for (let i = 0; i < 10; i += 2) ms.push(match(reg[i], reg[i + 1], 10, 7));
    const s1 = { id: 1, date: '2026-12-03', status: 'completed', attendees: new Set([...reg, 11]), matches: ms };
    const s2 = { id: 2, date: '2026-12-07', status: 'completed', attendees: new Set(reg), matches: ms };
    const s3 = { id: 3, date: '2026-12-10', status: 'completed', attendees: new Set([...reg, 12]), matches: [...ms, match(12, 1, 15, 5)] };
    return computeStandings({
      league: { id: 5, max_players: 36 }, roster, sessions: [s1, s2, s3],
      prevSnapshot: prev, latestCompleted: s3, latestCompletedAttendees: s3.attendees,
    });
  };
  // No Leo: Karl's hand placement parks him at the bottom of the
  // assignment group, directly above Mika (Jezer 11, Karl 12,
  // Mika 13, Seth 14) — the live Karl/Mika adjacency, preserved.
  const noLeo = byName(build(null, false));
  check(noLeo['Jezer Reyes'].rank === 11 && noLeo['Karl Benzio'].rank === 12 &&
    noLeo['Mika Matteo'].rank === 13 && noLeo['Seth Berl'].rank === 14,
    `no Leo: Jezer/Karl/Mika/Seth ${noLeo['Jezer Reyes'].rank}/${noLeo['Karl Benzio'].rank}/${noLeo['Mika Matteo'].rank}/${noLeo['Seth Berl'].rank}, want 11/12/13/14 (Karl parked above Mika)`);
  // Leo added with NO starting rank: he stays in the bottom block
  // below Mika and Seth (no previous rank, last), Karl/Mika unmoved.
  const leoUnplaced = byName(build(null));
  check(leoUnplaced['Karl Benzio'].rank === 12 && leoUnplaced['Mika Matteo'].rank === 13 &&
    leoUnplaced['Leandro Exposito'].rank === 15,
    `Leo unplaced: Karl/Mika/Leo ${leoUnplaced['Karl Benzio'].rank}/${leoUnplaced['Mika Matteo'].rank}/${leoUnplaced['Leandro Exposito'].rank}, want 12/13/15 (bottom block)`);
  // Leo placed at starting rank 12: he joins the assignment group
  // and lands directly above Karl, Mika directly below Karl —
  // Jezer 11, Leo 12, Karl 13, Mika 14, Seth 15. (Live scale, same
  // shape: entering 39 puts Leo 39th, Karl 40th, Mika 41st.)
  const leoPlaced = byName(build(12));
  check(leoPlaced['Leandro Exposito'].played === 0 && leoPlaced['Leandro Exposito'].previous === 12,
    `Leo placed: played ${leoPlaced['Leandro Exposito'].played}, previous ${leoPlaced['Leandro Exposito'].previous}, want 0/12`);
  check(leoPlaced['Jezer Reyes'].rank === 11 && leoPlaced['Leandro Exposito'].rank === 12 &&
    leoPlaced['Karl Benzio'].rank === 13 && leoPlaced['Mika Matteo'].rank === 14 &&
    leoPlaced['Seth Berl'].rank === 15,
    `Leo placed: Jezer/Leo/Karl/Mika/Seth ${leoPlaced['Jezer Reyes'].rank}/${leoPlaced['Leandro Exposito'].rank}/${leoPlaced['Karl Benzio'].rank}/${leoPlaced['Mika Matteo'].rank}/${leoPlaced['Seth Berl'].rank}, want 11/12/13/14/15 (Leo above Karl above Mika)`);
  check(leoPlaced['Mika Matteo'].rank === Math.min(
    ...Object.values(leoPlaced).filter((r) => r.played === 0 && r.start_rank == null).map((r) => r.rank)),
    'Mika remains top of the unplaced never-played block');
}


// ---- (q) Display-only Previous rank: fill Jezer's dash, move nobody --
// Alan, 2026-12-11: Jezer Reyes played his first night with no
// starting rank and no previous snapshot, so Previous showed a dash.
// Alan wanted "that slash out of his name" without moving Jezer
// ahead of Tom Mothershed (Tom earned 56/60 to Jezer's 47/60) or
// disturbing Leo/Karl/Mika. Every starting-rank value that filled
// the dash also moved Jezer, so previous_rank_display is display
// only: applied after assignment, only when there is no start_rank,
// snapshot, or seed previous, with Max Mvmt measured from the
// entered number. Live-shape 64-player fixture: 37 regular played,
// Jezer (played newcomer, no previous), Leo (never played, starting
// rank 39), Karl (starting rank 63), then the 24-player never-played
// block headed by Mika. Latest night 20 attend, so maxMove is 4.
{
  const mk = (id, name, opts = {}) => ({
    person_id: id, name, dupr_id: null, dupr_rating: 3.0,
    joined_at: new Date('2026-11-01'), admin_penalty: 0,
    start_rank: opts.start_rank ?? null,
    previous_rank_display: opts.previous_rank_display ?? null,
  });
  const match = (a, b, s1, s2, target = 15) => ({
    kind: 'match', team1_p1: a, team1_p2: null, team2_p1: b, team2_p2: null,
    score1: s1, score2: s2, target_score: target,
  });
  const build = (jezerDisplay) => {
    const roster = [];
    const prev = new Map();
    for (let i = 1; i <= 37; i++) {
      roster.push(mk(i, i === 31 ? 'Tom Mothershed' : `P${i}`,
        i === 1 ? { previous_rank_display: 1 } : {}));
      prev.set(i, i);
    }
    roster.push(mk(38, 'Jezer Reyes', { previous_rank_display: jezerDisplay }));
    roster.push(mk(39, 'leo Exposito', { start_rank: 39, previous_rank_display: 1 }));
    roster.push(mk(40, 'Karl Benzio', { start_rank: 63, previous_rank_display: 1 }));
    prev.set(40, 9);
    roster.push(mk(41, 'Mika Matteo')); prev.set(41, 14);
    roster.push(mk(42, 'Seth Berl')); prev.set(42, 15);
    roster.push(mk(43, 'Li Zhang')); prev.set(43, 16);
    for (let i = 0; i < 20; i++) {
      roster.push(mk(44 + i, `N${i + 1}`));
      prev.set(44 + i, 17 + i);
    }
    // A never-played player with no previous rank and a display
    // number: it fills Previous but must not lift or reorder him.
    roster.push(mk(64, 'No Previous', { previous_rank_display: 1 }));
    const regulars = Array.from({ length: 37 }, (_, i) => i + 1);
    const pairMatches = (ids) => {
      const ms = [];
      for (let i = 0; i + 1 < ids.length; i += 2) ms.push(match(ids[i], ids[i + 1], 10, 7));
      return ms;
    };
    const s1 = {
      id: 1, date: '2026-12-03', status: 'completed',
      attendees: new Set([...regulars, 40]), matches: pairMatches(regulars),
    };
    const s2 = {
      id: 2, date: '2026-12-07', status: 'completed',
      attendees: new Set(regulars), matches: pairMatches(regulars),
    };
    const latest = [...regulars.slice(0, 19), 38];
    const s3 = {
      id: 3, date: '2026-12-10', status: 'completed',
      attendees: new Set(latest),
      matches: [...pairMatches(regulars.slice(0, 18)), match(38, 19, 47, 51, 60)],
    };
    return computeStandings({
      league: { id: 5, max_players: 36 }, roster, sessions: [s1, s2, s3],
      prevSnapshot: prev, latestCompleted: s3,
      latestCompletedAttendees: s3.attendees,
    });
  };
  const rankMap = (rows) => Object.fromEntries(rows.map((r) => [r.name, r.rank]));
  const baseline = build(null);
  const baseBy = byName(baseline);
  check(baseline.length === 64, `display fixture has 64 rows, got ${baseline.length}`);
  // Under the 2026-12-12 no-enforced-drop rule this synthetic shape
  // settles Jezer 39 / Leo 38 (Leo's placed sitter window is [39,43];
  // the optimum trades his 1-spot break against Jezer's unavoidable
  // bottom-anchor violation). Karl/Mika adjacency is unchanged. The
  // live rebased table has 0 cap-breakers — see section (r).
  check(baseBy['Jezer Reyes'].rank === 39 && baseBy['leo Exposito'].rank === 38 &&
    baseBy['Karl Benzio'].rank === 40 && baseBy['Mika Matteo'].rank === 41,
    `baseline Jezer/Leo/Karl/Mika ${baseBy['Jezer Reyes'].rank}/${baseBy['leo Exposito'].rank}/${baseBy['Karl Benzio'].rank}/${baseBy['Mika Matteo'].rank}, want 39/38/40/41`);
  check(baseBy['Jezer Reyes'].previous == null,
    `baseline Jezer Previous is the dash (null), got ${baseBy['Jezer Reyes'].previous}`);
  check(baseBy['Tom Mothershed'].rank < baseBy['Jezer Reyes'].rank,
    'Tom stays ahead of Jezer in the baseline');
  // Entered 39 (Alan's logic: Jezer started 39th, above Mika): dash
  // filled, moved 0 spots, flag N, and every rank byte-identical.
  const entered39 = build(39);
  const by39 = byName(entered39);
  check(JSON.stringify(rankMap(entered39)) === JSON.stringify(rankMap(baseline)),
    'entering Previous 39 moves nobody (all 64 ranks identical)');
  check(by39['Jezer Reyes'].previous === 39 && by39['Jezer Reyes'].maxMvmt === 'N',
    `Jezer entered 39: Previous ${by39['Jezer Reyes'].previous}, flag ${by39['Jezer Reyes'].maxMvmt}, want 39/N (moved 0)`);
  // Entered 43: moved exactly maxMove 4, flag Y, ranks still identical.
  const entered42 = build(43);
  const by42 = byName(entered42);
  check(JSON.stringify(rankMap(entered42)) === JSON.stringify(rankMap(baseline)),
    'entering Previous 43 moves nobody (all 64 ranks identical)');
  check(by42['Jezer Reyes'].previous === 43 && by42['Jezer Reyes'].maxMvmt === 'Y',
    `Jezer entered 43: Previous ${by42['Jezer Reyes'].previous}, flag ${by42['Jezer Reyes'].maxMvmt}, want 43/Y (moved exactly 4)`);
  // Precedence: a real previous always wins over the display number.
  check(by39['leo Exposito'].previous === 39,
    `Leo Previous ${by39['leo Exposito'].previous}, want starting rank 39 (display 1 ignored)`);
  check(by39['Karl Benzio'].previous === 63,
    `Karl Previous ${by39['Karl Benzio'].previous}, want starting rank 63 (display 1 ignored)`);
  check(by39['P1'].previous === 1 && by39['P1'].rank === baseBy['P1'].rank,
    'snapshot Previous wins over a display number');
  // A display number never lifts a never-played player out of the
  // bottom block or reorders the block.
  check(by39['No Previous'].rank === 64 && by39['No Previous'].previous === 1,
    `No Previous rank/Previous ${by39['No Previous'].rank}/${by39['No Previous'].previous}, want 64/1 (dash filled, still last)`);
  check(by39['Mika Matteo'].rank === 41 && by39['Seth Berl'].rank === 42 && by39['Li Zhang'].rank === 43,
    'Mika/Seth/Li head the never-played block unchanged');
}



// ---- (r) Rebased Previous + no enforced drop + cancelled night ----
// Alan, 2026-12-12: Previous anchors are the last displayed table,
// sitters drift by miss points only, never-played block stays at the
// bottom with Mika on top, and a cancelled night counts for nothing
// (no miss, no played, no basis). 64 players, latest night 13 attend
// (maxMove 2), Previous = displayed ranks 1..64, raw order = Previous
// order. A missed-3 sitter at prev 10 holds 10 — NOT forced to 12.
{
  const roster = [];
  const prev = new Map();
  for (let i = 1; i <= 64; i++) {
    roster.push({
      person_id: i,
      name: i === 5 ? 'Alan Cortez' : i === 14 ? 'JJ Collins' : i === 17 ? 'Jessie Guerrero'
        : i === 44 ? 'Mika Matteo' : `P${i}`,
      dupr_id: null, dupr_rating: 3.0,
      joined_at: new Date('2026-11-01'),
      // Synthetic score bonus so raw order follows Previous order.
      admin_penalty: -(100 - i) - (i === 10 ? 20 : 0),
      start_rank: null, previous_rank_display: null,
    });
    prev.set(i, i);
  }
  const played43 = Array.from({ length: 43 }, (_, i) => i + 1);
  const noSitters = played43.filter((i) => i !== 10 && i !== 20);
  const latest13 = [1, 2, 3, 4, 5, 6, 7, 8, 9, 11, 12, 13, 14]; // P10 sat out
  const sess = (id, date, attendees, extra = {}) => ({
    id, date, status: 'completed', attendees: new Set(attendees), matches: [], ...extra,
  });
  const s1 = sess(1, '2026-12-03', played43);
  const s2 = sess(2, '2026-12-07', noSitters);
  const s3 = sess(3, '2026-12-10', noSitters);
  const s4 = sess(4, '2026-12-11', latest13);
  const rows = computeStandings({
    league: { id: 5, max_players: 36 }, roster, sessions: [s1, s2, s3, s4],
    prevSnapshot: prev, latestCompleted: s4, latestCompletedAttendees: s4.attendees,
  });
  const by = byName(rows);
  check(rows.length === 64, `rebased fixture: 64 rows, got ${rows.length}`);
  check(by['Alan Cortez'].rank === 5 && by['JJ Collins'].rank === 14 && by['Jessie Guerrero'].rank === 17,
    `rebased Alan/JJ/Jessie ${by['Alan Cortez'].rank}/${by['JJ Collins'].rank}/${by['Jessie Guerrero'].rank}, want 5/14/17`);
  check(by['Mika Matteo'].rank === 44 && by['Mika Matteo'].played === 0,
    `Mika rank ${by['Mika Matteo'].rank}, want 44 (top of never-played block)`);
  check(by['P10'].missed === 3 && by['P10'].rank === 10,
    `missed-3 sitter P10 rank ${by['P10'].rank}, want 10 (no enforced drop to 12)`);
  // 0 cap-breakers in the assignment group (played + placed): played
  // latest within +/-2, sitters within [prev, prev+2].
  let breakers = 0;
  for (const r of rows) {
    if (r.played === 0 && r.start_rank == null) continue;
    const playedLatest = latest13.includes(r.person_id);
    const lo = playedLatest ? r.previous - 2 : r.previous;
    const hi = r.previous + 2;
    if (r.rank < lo || r.rank > hi) breakers++;
  }
  check(breakers === 0, `rebased fixture cap-breakers ${breakers}, want 0`);
  check(rows.relaxedBy === 0 && rows.dropSkipped === false,
    `rebased fixture relaxedBy/dropSkipped ${rows.relaxedBy}/${rows.dropSkipped}, want 0/false`);
  // A cancelled night passed in anyway changes nothing: Mika does not
  // gain a played night or a 5th miss, nobody moves.
  const cancelled = sess(5, '2026-12-12', [44], {
    status: 'cancelled', cancelled_at: new Date('2026-12-12T00:00:00Z'),
    matches: [{ kind: 'match', team1_p1: 44, team1_p2: null, team2_p1: 1, team2_p2: null, score1: 15, score2: 0, target_score: 15 }],
  });
  const rows2 = computeStandings({
    league: { id: 5, max_players: 36 }, roster, sessions: [s1, s2, s3, s4, cancelled],
    prevSnapshot: prev, latestCompleted: s4, latestCompletedAttendees: s4.attendees,
  });
  const by2 = byName(rows2);
  check(by2['Mika Matteo'].played === 0 && by2['Mika Matteo'].missed === 4 && by2['Mika Matteo'].rank === 44,
    `cancelled night: Mika played/missed/rank ${by2['Mika Matteo'].played}/${by2['Mika Matteo'].missed}/${by2['Mika Matteo'].rank}, want 0/4/44`);
  check(JSON.stringify(rows2.map((r) => [r.person_id, r.rank])) === JSON.stringify(rows.map((r) => [r.person_id, r.rank])),
    'cancelled night moves nobody');
}


console.log(`\n${count} STANDINGS CHECKS PASSED`);
process.exit(0);
