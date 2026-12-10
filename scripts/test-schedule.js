// Schedule generation — court-size builds (spec):
//   4 on a court = 3 games to 20, no byes (only 3 distinct pairings)
//   5 on a court = 5 games to 15, 1 bye per game
//   6 on a court = 9 games to 10, 2 byes per game
// Every player reaches 60 possible points per session.
// Pure unit tests on server/lib/schedule.js — no DB, no HTTP.
// Run: node scripts/test-schedule.js
const assert = require('assert');
const { partitionCourts, courtMatches, generateSchedule } = require('../server/lib/schedule');

let count = 0;
function check(cond, label) {
  count++;
  assert.ok(cond, label);
}

function teamKey(m) {
  return [m.team1, m.team2].map((t) => [...t].sort().join('+')).sort().join(' vs ');
}

function possiblePerPlayer(players, matches) {
  const out = {};
  for (const p of players) {
    out[p] = matches
      .filter((m) => m.kind === 'match' && (m.team1.includes(p) || m.team2.includes(p)))
      .reduce((s, m) => s + m.target, 0);
  }
  return out;
}

// --- 4-player court ---
const four = ['A', 'B', 'C', 'D'];
const m4 = courtMatches(four, 1);
const g4 = m4.filter((m) => m.kind === 'match');
check(g4.length === 3, '4 players -> 3 games');
check(g4.every((m) => m.target === 20), '4-player games are to 20');
check(m4.filter((m) => m.kind === 'bye').length === 0, '4 players -> no byes');
check(new Set(g4.map((m) => teamKey(m))).size === 3, '4-player games are 3 distinct pairings (no repeat)');
check(teamKey(g4[2]) !== teamKey(g4[0]), '4-player Game 3 is not a repeat of Game 1');
// First 3 games: every player partners every other player exactly once.
const pairs = {};
for (const m of g4.slice(0, 3)) {
  for (const t of [m.team1, m.team2]) {
    const k = [...t].sort().join('+');
    pairs[k] = (pairs[k] || 0) + 1;
  }
}
check(Object.keys(pairs).length === 6 && Object.values(pairs).every((n) => n === 1),
  '4-player first 3 games cover all 6 partnerships exactly once');
const poss4 = possiblePerPlayer(four, m4);
check(Object.values(poss4).every((p) => p === 60), '4-player court: 60 possible per player');

// --- 5-player court ---
const five = ['A', 'B', 'C', 'D', 'E'];
const m5 = courtMatches(five, 1);
const g5 = m5.filter((m) => m.kind === 'match');
check(g5.length === 5, '5 players -> 5 games');
check(g5.every((m) => m.target === 15), '5-player games are to 15');
const byes5 = m5.filter((m) => m.kind === 'bye');
check(byes5.length === 5, '5 players -> 5 bye rows (1 per game)');
check(new Set(byes5.map((m) => m.bye)).size === 5, '5-player: every player BYEs exactly once');
const poss5 = possiblePerPlayer(five, m5);
check(Object.values(poss5).every((p) => p === 60), '5-player court: 60 possible per player');
// 5-player pairings (fixed 2026-12-03 — Alan found every player played the
// same partner twice): the old rest[0]+rest[2] vs rest[1]+rest[3] only ever
// paired cyclically-adjacent players, so each partnership appeared twice
// and half never happened. rest[0]+rest[3] vs rest[1]+rest[2] covers all
// 10 distinct partnerships exactly once — every player partners all 4
// others once.
const pairs5 = {};
for (const m of g5) {
  for (const t of [m.team1, m.team2]) {
    const k = [...t].sort().join('+');
    pairs5[k] = (pairs5[k] || 0) + 1;
  }
}
check(Object.keys(pairs5).length === 10 && Object.values(pairs5).every((n) => n === 1),
  '5-player: all 10 partnerships exactly once, no repeats');
const partners5 = {};
for (const p of five) partners5[p] = new Set();
for (const k of Object.keys(pairs5)) {
  const [a, b] = k.split('+');
  partners5[a].add(b);
  partners5[b].add(a);
}
check(Object.values(partners5).every((s) => s.size === 4),
  '5-player: every player partners all 4 others once');
check(JSON.stringify(g5.map((m) => teamKey(m))) === JSON.stringify([
  'B+E vs C+D', 'A+C vs D+E', 'A+E vs B+D', 'A+B vs C+E', 'A+D vs B+C',
]), '5-player: exact corrected pairings (G1 B+E/C+D, G2 C+A/D+E, G3 D+B/E+A, G4 E+C/A+B, G5 A+D/B+C)');

// --- 6-player court ---
const six = ['A', 'B', 'C', 'D', 'E', 'F'];
const m6 = courtMatches(six, 1);
const g6 = m6.filter((m) => m.kind === 'match');
check(g6.length === 9, '6 players -> 9 games');
check(g6.every((m) => m.target === 10), '6-player games are to 10');
const byes6 = m6.filter((m) => m.kind === 'bye');
check(byes6.length === 18, '6 players -> 18 bye rows (2 per game)');
const played6 = {};
for (const p of six) {
  played6[p] = g6.filter((m) => m.team1.includes(p) || m.team2.includes(p)).length;
}
check(Object.values(played6).every((n) => n === 6), '6-player: every player plays 6 games');
const poss6 = possiblePerPlayer(six, m6);
check(Object.values(poss6).every((p) => p === 60), '6-player court: 60 possible per player');

// --- partition + full schedule ---
check(JSON.stringify(partitionCourts(four).courts) === JSON.stringify([four]),
  '4 players -> 1 court of 4');
check(partitionCourts(Array.from({ length: 10 }, (_, i) => i)).courts.map((c) => c.length).join() === '5,5',
  '10 players -> 2 courts of 5');
// Court 1 rule (Alan, 2026-11-29; live 2026-12-03): Court 1 is always the
// top 5, extras on the LAST courts; the even split is only the fallback
// where 5 can't split (4, 6, 7, 8, 12, 36 — and 18, 24, 30).
check(partitionCourts(Array.from({ length: 23 }, (_, i) => i)).courts.map((c) => c.length).join() === '5,6,6,6',
  '23 players -> 5,6,6,6 (Court 1 = top 5)');
check(partitionCourts(Array.from({ length: 27 }, (_, i) => i)).courts.map((c) => c.length).join() === '5,5,5,6,6',
  '27 players -> 5,5,5,6,6');
check(partitionCourts(Array.from({ length: 11 }, (_, i) => i)).courts.map((c) => c.length).join() === '5,6',
  '11 players -> 5,6');
check(partitionCourts(Array.from({ length: 16 }, (_, i) => i)).courts.map((c) => c.length).join() === '5,5,6',
  '16 players -> 5,5,6');
check(partitionCourts(Array.from({ length: 25 }, (_, i) => i)).courts.map((c) => c.length).join() === '5,5,5,5,5',
  '25 players -> 5 courts of 5');
check(partitionCourts(Array.from({ length: 4 }, (_, i) => i)).courts.map((c) => c.length).join() === '4',
  '4 players -> 1 court of 4 (Court-1=5 exception)');
check(partitionCourts(Array.from({ length: 6 }, (_, i) => i)).courts.map((c) => c.length).join() === '6',
  '6 players -> 1 court of 6 (Court-1=5 exception)');
check(partitionCourts(Array.from({ length: 8 }, (_, i) => i)).courts.map((c) => c.length).join() === '4,4',
  '8 players -> 4,4 (Court-1=5 exception)');
check(partitionCourts(Array.from({ length: 12 }, (_, i) => i)).courts.map((c) => c.length).join() === '6,6',
  '12 players -> 6,6 (Court-1=5 exception)');
check(partitionCourts(Array.from({ length: 36 }, (_, i) => i)).courts.map((c) => c.length).join() === '6,6,6,6,6,6',
  '36 players -> 6 courts of 6 (Court-1=5 exception)');
const seven = partitionCourts(Array.from({ length: 7 }, (_, i) => i));
check(seven.courts.map((c) => c.length).join() === '4,3' && seven.warnings.length === 1,
  '7 players -> 4,3 + warning (Court-1=5 exception)');
const g23 = generateSchedule(Array.from({ length: 23 }, (_, i) => i));
check(g23.matches.filter((m) => m.kind === 'match').length === 32,
  '23-player schedule: 32 games (3x9 + 5)');
check(g23.warnings.length === 0, '23-player schedule: no warnings');
const g27 = generateSchedule(Array.from({ length: 27 }, (_, i) => i));
check(g27.matches.filter((m) => m.kind === 'match').length === 33,
  '27-player schedule: 33 games (3x5 + 2x9)');
check(g27.warnings.length === 0, '27-player schedule: no warnings');
const poss27 = possiblePerPlayer(Array.from({ length: 27 }, (_, i) => i), g27.matches);
check(Object.values(poss27).every((p) => p === 60), '27-player schedule: 60 possible per player');
// Every 5-player court in the 27-player schedule covers all 10
// partnerships exactly once (the 2026-12-03 fix); the 6-player courts
// keep the greedy build.
for (const court of [1, 2, 3]) {
  const cm = g27.matches.filter((m) => m.court === court && m.kind === 'match');
  const cp = {};
  for (const m of cm) {
    for (const t of [m.team1, m.team2]) {
      const k = [...t].sort((a, b) => a - b).join('+');
      cp[k] = (cp[k] || 0) + 1;
    }
  }
  check(Object.keys(cp).length === 10 && Object.values(cp).every((n) => n === 1),
    `27-player schedule: Court ${court} (5 players) covers all 10 partnerships exactly once`);
}
const small = partitionCourts(['A', 'B', 'C']);
check(small.courts.length === 0 && small.warnings.length > 0, '3 players -> no court + warning');

console.log(`\nALL SCHEDULE TESTS PASSED (${count} checks)`);
