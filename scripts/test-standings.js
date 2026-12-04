// Standings — Max Movement cap (spec):
//   maxMove is 20% of the players opted in for the latest night,
//   floored (5 for a 27-player night); before any night completes it
//   is 20% of the league cap. No player moves more than maxMove spots
//   from their previous rank in one week. Final ranks come from a
//   uniform bipartite matching over all players: a player who played
//   has the ranks inside [previous - maxMove, previous + maxMove],
//   nearest their raw rank first; a player who sat out has the ranks
//   inside [previous, previous + maxMove] — absent players CANNOT move
//   up — nearest their previous rank first (ties go to the lower rank).
//   Players with no previous rank (mid-season joiners) have no window:
//   every rank, nearest their raw rank. Played players match first, in
//   raw order, then joiners, then sitters, in raw order; a taken rank
//   is freed by reassigning its holder to their next preference
//   (augmenting path). Raw order is E/P Diff% - Penalty desc, wins
//   desc, previous rank asc, DUPR desc, name asc. The Max Mvmt flag is
//   '*' for a player who did not play the latest night, 'Y' for a
//   player who moved exactly maxMove spots, '*' for a player whose raw
//   rank was blocked short of the max by other players' caps (raw rank
//   further than the final rank in the same direction, raw movement
//   >= maxMove, final movement < maxMove), otherwise 'N'; null when
//   there is no previous rank.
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

// ---- (a) Night 1: the cap is 5 (27 opted in), matching, sitters
// cannot move up -------------------------------------------------------
// Expected table (Alan, 2026-12-03): Wilson 1, Dawn 2, Sydnee 3,
// Zell 4, Karl 5*, Justin 6, Oscar 7, Ryley 8 Y, Parker 9, Seth 10*
// (sat out), Shana 11* (sat out), Alan 12 Y, Bryan 13 Y, Cindy 14*
// (sat out), Chris 15* (sat out), Stew 16, Kari 17* (sat out),
// Caroline 18* (sat out), Melissa 19* (sat out), Michael 20*,
// Lisa 21, Kimberly 22*; JJ Collins 24 Y, Griffin Dunn 37 Y.
// Flag counts: 25 '*', 14 'N', 5 'Y'. Dawn at #2 on 63.3% E/P is a
// consequence of the caps + sitter windows interacting in the matching.
{
  const rows = night1Rows();
  const by = byName(rows);
  const expected = [
    ['Wilson Hulett', 1, 'N'], ['Dawn Smith', 2, 'N'], ['Sydnee Dalton', 3, 'N'],
    ['Zell Ellerson', 4, 'N'], ['Karl Benzio', 5, '*'], ['Justin Johnson', 6, 'N'],
    ['Oscar Godinez', 7, 'N'], ['Ryley McCoy', 8, 'Y'], ['Parker Goss', 9, 'N'],
    ['Seth Berl', 10, '*'], ['Shana Murphy', 11, '*'], ['Alan Cortez', 12, 'Y'],
    ['Bryan Pantoja', 13, 'Y'], ['Cindy Spurlin', 14, '*'], ['Chris Phillips', 15, '*'],
    ['Stew Merdian', 16, 'N'], ['Kari Neal', 17, '*'], ['Caroline Horne', 18, '*'],
    ['Melissa Miller', 19, '*'], ['Michael Lane Wear', 20, '*'], ['Lisa Demott', 21, 'N'],
    ['Kimberly Johnson', 22, '*'], ['JJ Collins', 24, 'Y'], ['Griffin Dunn', 37, 'Y'],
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
  // No player moves more than 5 from seed — played or sat out — and
  // no sitter moves up (sitter window is [previous, previous + 5]).
  for (const r of rows) {
    check(Math.abs(r.rank - r.previous) <= 5,
      `${r.name} moved ${r.rank - r.previous}`);
    if (!NIGHT1_ATTENDEES.has(r.person_id)) {
      check(r.rank >= r.previous, `sitter ${r.name} moved up (${r.previous} -> ${r.rank})`);
    }
  }
  // Flags follow the rule-box definition exactly: '*' for absent,
  // 'Y' for moved exactly 5, '*' for blocked (raw rank further than
  // the final rank in the direction the player would have moved —
  // same direction, or no final move at all — raw movement >= 5,
  // final movement < 5), otherwise 'N'.
  const flagOf = (r) => {
    if (!NIGHT1_ATTENDEES.has(r.person_id)) return '*';
    const rawRank = LIVE_UNCAPPED_RANK[r.person_id];
    const finalMove = r.rank - r.previous;
    if (Math.abs(finalMove) === 5) return 'Y';
    const rawMove = rawRank - r.previous;
    if (rawMove !== 0 && (finalMove === 0 || Math.sign(rawMove) === Math.sign(finalMove))
      && Math.abs(rawMove) > Math.abs(finalMove)
      && Math.abs(rawMove) >= 5 && Math.abs(finalMove) < 5) return '*';
    return 'N';
  };
  for (const r of rows) {
    check(r.maxMvmt === flagOf(r),
      `${r.name} maxMvmt ${r.maxMvmt}, want ${flagOf(r)}`);
  }
  const counts = { '*': 0, N: 0, Y: 0 };
  for (const r of rows) counts[r.maxMvmt]++;
  check(counts['*'] === 25 && counts.N === 14 && counts.Y === 5,
    `flag counts ${JSON.stringify(counts)}, want {"*":25,"N":14,"Y":5}`);
  // Spot checks on the three kinds of flag.
  check(by['Alan Cortez'].maxMvmt === 'Y', 'Alan moved exactly 5, flagged Y');
  check(by['Wilson Hulett'].maxMvmt === 'N', 'Wilson moved 0, flagged N');
  check(by['Griffin Dunn'].maxMvmt === 'Y', 'Griffin moved exactly 5, flagged Y');
  check(by['JJ Collins'].maxMvmt === 'Y', 'JJ moved exactly 5, flagged Y');
  check(by['Karl Benzio'].maxMvmt === '*', 'Karl blocked (raw 17, final 5, seed 2), flagged *');
  check(by['Michael Lane Wear'].maxMvmt === '*', 'Michael blocked (raw 14, final 20, seed 24), flagged *');
  check(by['Kimberly Johnson'].maxMvmt === '*', 'Kimberly blocked (raw 21, final 22, seed 26), flagged *');
  check(by['Dawn Smith'].maxMvmt === 'N', 'Dawn raw down / final up, not blocked, flagged N');
  check(by['Ciera Avera'].maxMvmt === '*', 'Ciera blocked from moving at all (raw 27, final 34, seed 34), flagged *');
  check(by['Seth Berl'].maxMvmt === '*', 'Seth sat out, flagged *');
  // Sitters are windowed [previous, previous + 5] and cannot move up:
  // Seth (seed 8, sat out) lands 10th, Shana (seed 11) lands 11th.
  check(by['Seth Berl'].rank === 10, 'sitter Seth lands rank 10');
  check(by['Shana Murphy'].rank === 11, 'sitter Shana lands rank 11');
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
    ['P7', 7], ['P9', 8], ['P11', 9], ['P8', 10], ['P12', 11], ['P10', 12],
  ];
  for (const [name, rank] of expected) {
    check(by[name].rank === rank, `${name} rank ${by[name].rank}, want ${rank}`);
  }
  for (const r of rows) {
    check(Math.abs(r.rank - r.previous) <= 2, `${r.name} moved ${r.rank - r.previous}`);
  }
  // Flags follow the rule-box definition: 'Y' for moved exactly 2,
  // '*' for blocked — raw rank further than the final rank in the
  // direction the player would have moved (same direction, or no final
  // move at all), raw movement >= 2, final movement < 2 — otherwise
  // 'N'. P1..P7 would each have dropped 2 but stayed put because
  // P11/P12 were capped below them, so they are '*'.
  const rawPosB = { P12: 1, P11: 2, P1: 3, P2: 4, P3: 5, P4: 6, P5: 7, P6: 8, P7: 9, P8: 10, P9: 11, P10: 12 };
  for (const r of rows) {
    const rawMove = rawPosB[r.name] - r.previous;
    const finalMove = r.rank - r.previous;
    const want = Math.abs(finalMove) === 2 ? 'Y'
      : rawMove !== 0 && (finalMove === 0 || Math.sign(rawMove) === Math.sign(finalMove))
        && Math.abs(rawMove) > Math.abs(finalMove)
        && Math.abs(rawMove) >= 2 && Math.abs(finalMove) < 2 ? '*' : 'N';
    check(r.maxMvmt === want, `${r.name} maxMvmt ${r.maxMvmt}, want ${want}`);
  }
  check(by['P12'].maxMvmt === '*', 'P12 blocked (raw 1, final 11, prev 12), flagged *');
  check(by['P11'].maxMvmt === 'Y', 'P11 moved exactly 2, flagged Y');
  check(by['P1'].maxMvmt === '*', 'P1 would have dropped 2 but stayed put, flagged *');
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
    prevSnapshot: prev, latestCompleted: week2, latestCompletedAttendees: null,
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
  check(by['A'].maxMvmt === '*', 'A sat out, flagged * (absent players CANNOT move up)');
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
    latestCompleted: week, latestCompletedAttendees: null,
  });
  const by = byName(rows);
  check(by['B'].rank === 1, `B rank ${by['B'].rank}, want 1`);
  check(by['A'].rank === 2, `A rank ${by['A'].rank}, want 2 (in window [1,2])`);
  check(by['C'].rank === 3, `C rank ${by['C'].rank}, want 3`);
  check(by['D'].rank === 4, `D rank ${by['D'].rank}, want 4`);
  check(by['E'].rank === 5, `E rank ${by['E'].rank}, want 5`);
  check(by['A'].maxMvmt === 'Y', 'A moved 1 with maxMove 1, flagged Y');
  check(by['B'].maxMvmt === 'Y', 'B moved 1 with maxMove 1, flagged Y');
  check(by['C'].maxMvmt === '*', 'C blocked (raw 1 on the previous tie-break, final 3, prev 3), flagged *');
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
// night (Jeff Dowell, live: played 0, missed 0) shows false — they did
// not miss a night they were not rostered for. Before any night
// completes, it is false for everyone.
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
  // Jeff joined the roster 2026-12-04, after the night.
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
  check(by['Jeff'].missCurGameDay === false,
    'Jeff joined after the night, missCurGameDay false');
  check(by['Jeff'].missed === 0, 'Jeff has 0 misses (joined after the night)');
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
  // Without the frozen seed the mutated roster drifts: JJ drops to 33rd
  // and Angela's previous moves to 33 — the bug, reproduced.
  const drifted = computeStandings({
    league: { id: 5, max_players: 36 }, roster: mutated, sessions: [session],
    prevSnapshot: new Map(), latestCompleted: session,
    latestCompletedAttendees: new Set(NIGHT1_ATTENDEES),
  });
  const driftedBy = byName(drifted);
  check(driftedBy['JJ Collins'].rank === 33,
    `unfrozen JJ rank ${driftedBy['JJ Collins'].rank}, want 33 (the drift)`);
  check(driftedBy['Angela Kiminas'].previous === 33,
    `unfrozen Angela previous ${driftedBy['Angela Kiminas'].previous}, want 33`);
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
    'frozen Griffin is 37th, flagged Y');
  check(frozenBy['Stew Merdian'].rank === 16 && frozenBy['Stew Merdian'].maxMvmt === 'N',
    'frozen Stew is 16th, flagged N');
  check(frozenBy['Alan Cortez'].rank === 12 && frozenBy['Alan Cortez'].maxMvmt === 'Y',
    'frozen Alan is 12th, flagged Y');
  const frozenCounts = { '*': 0, N: 0, Y: 0 };
  for (const r of frozen) if (r.maxMvmt) frozenCounts[r.maxMvmt]++;
  check(frozenCounts['*'] === 25 && frozenCounts.N === 14 && frozenCounts.Y === 5,
    `frozen flag counts ${JSON.stringify(frozenCounts)}, want {"*":25,"N":14,"Y":5}`);
  // Jeff Dowell: joined after the night, not in the frozen seed — no
  // previous, no flag, lowest rank, did not miss the night, 0 misses —
  // and he shifts nobody else's rank.
  const jeff = frozenBy['Jeff Dowell'];
  check(jeff.rank === 45, `Jeff rank ${jeff.rank}, want 45`);
  check(jeff.previous == null, 'Jeff has no previous rank');
  check(jeff.maxMvmt == null, 'Jeff has no maxMvmt flag');
  check(jeff.missCurGameDay === false, 'Jeff did not miss Night 1');
  check(jeff.missed === 0, 'Jeff has 0 misses');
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

console.log(`\n${count} STANDINGS CHECKS PASSED`);
process.exit(0);
