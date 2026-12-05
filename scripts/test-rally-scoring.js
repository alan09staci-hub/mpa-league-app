'use strict';
// Rally scoring for round robin nights (migration 030): a point on every
// rally, games to 15 or 21, win by 2, no freeze (the receiving team can
// score the game-winning point). Unit tests for the pure lib
// (scoreError, buildSchedule / buildRotationSchedule targets, rotating
// and fixed standings "possible") plus client source assertions for the
// scoring picker, target picker, and rule text. Run:
// node scripts/test-rally-scoring.js
const fs = require('fs');
const path = require('path');
const { scoreError, buildSchedule, computeStandings } = require('../server/lib/roundrobin');
const { buildRotationSchedule, computePlayerStandings } = require('../server/lib/rotation');

let passed = 0;
function check(cond, msg) {
  if (!cond) throw new Error(`CHECK FAILED: ${msg}`);
  passed++;
}

// ---- 1. scoreError: side-out keeps first-to-target-exactly ----
check(scoreError(11, 10, 11) === null, 'side-out 11-10 valid');
check(scoreError(11, 9, 11) === null, 'side-out 11-9 valid');
check(scoreError(12, 10, 11) != null, 'side-out 12-10 invalid (game ends at 11)');
check(scoreError(10, 10, 11) != null, 'side-out 10-10 tie invalid');
check(scoreError(9, 7, 11) != null, 'side-out 9-7 invalid (nobody reached 11)');
check(scoreError(11, 10, 11, 'sideout') === null, 'side-out explicit 11-10 valid');
check(scoreError(11, 10, 11, undefined) === null, 'side-out default (no scoring arg) 11-10 valid');

// ---- 2. scoreError: rally is win by 2, past the target ----
check(scoreError(15, 13, 15, 'rally') === null, 'rally 15-13 valid');
check(scoreError(15, 14, 15, 'rally') != null, 'rally 15-14 invalid (win by 2)');
check(/win by 2/i.test(scoreError(15, 14, 15, 'rally')), 'rally 15-14 error says win by 2');
check(scoreError(16, 14, 15, 'rally') === null, 'rally 16-14 valid (past target)');
check(scoreError(21, 19, 21, 'rally') === null, 'rally 21-19 valid');
check(scoreError(21, 20, 21, 'rally') != null, 'rally 21-20 invalid (win by 2)');
check(scoreError(22, 20, 21, 'rally') === null, 'rally 22-20 valid (past target)');
check(scoreError(14, 14, 15, 'rally') != null, 'rally 14-14 tie invalid');
check(scoreError(13, 15, 15, 'rally') === null, 'rally 13-15 valid (receiving side can win)');
check(scoreError(14, 12, 15, 'rally') != null, 'rally 14-12 invalid (nobody reached 15)');

// ---- 3. buildSchedule carries the target ----
{
  const s = buildSchedule([1, 2, 3, 4], 15);
  check(s.length === 6, 'fixed 4-team schedule has 6 matches');
  check(s.every((m) => m.target === 15), 'fixed schedule matches carry target 15');
  const d = buildSchedule([1, 2, 3, 4]);
  check(d.every((m) => m.target === 11), 'fixed schedule defaults to target 11');
}

// ---- 4. buildRotationSchedule carries the target ----
{
  const { matches } = buildRotationSchedule([1, 2, 3, 4, 5, 6, 7, 8], { target: 21 });
  check(matches.length > 0, 'rotating schedule builds with target 21');
  check(matches.every((m) => m.target === 21), 'rotating matches carry target 21');
  const d = buildRotationSchedule([1, 2, 3, 4, 5, 6, 7, 8]);
  check(d.matches.every((m) => m.target === 11), 'rotating schedule defaults to target 11');
}

// ---- 5. Rotating standings: possible is the winning score ----
// A rally game that runs past target must not push E/P over 100%.
{
  const players = [0, 1, 2, 3].map((i) => ({ id: i, name: `P${i}` }));
  const rows = computePlayerStandings(players, [
    { p1_id: 0, p2_id: 1, p3_id: 2, p4_id: 3, score1: 16, score2: 14 },
  ]);
  const byId = new Map(rows.map((r) => [r.player.id, r]));
  check(byId.get(0).possible === 16, 'rally winner possible is the winning score 16');
  check(byId.get(0).earned === 16 && byId.get(0).ep === 1, 'rally winner E/P is 100%');
  check(byId.get(2).earned === 14 && byId.get(2).possible === 16, 'rally loser possible is 16');
  check(rows.every((r) => r.ep <= 1), 'no rally E/P exceeds 100%');
  // Side-out is unchanged: a game ending exactly at 11 gives possible 11.
  const srows = computePlayerStandings(players, [
    { p1_id: 0, p2_id: 1, p3_id: 2, p4_id: 3, score1: 11, score2: 6 },
  ]);
  check(srows.every((r) => r.possible === 11), 'side-out possible is still 11 per game');
}

// ---- 6. Fixed standings: possible is the winning score (already the rule) ----
{
  const teams = [{ id: 1, player1: 'A', player2: 'B' }, { id: 2, player1: 'C', player2: 'D' }];
  const rows = computeStandings(teams, [
    { team1_id: 1, team2_id: 2, score1: 16, score2: 14 },
  ]);
  check(rows[0].possible === 16, 'fixed rally possible is the winning score 16');
  check(rows.every((r) => r.ep <= 1), 'no fixed rally E/P exceeds 100%');
}

// ---- 7. Client: scoring picker, target picker, rule text ----
{
  const appJs = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');
  check(/id="rrc-scoring"/.test(appJs), 'create form has a Scoring picker');
  check(/data-scoring="rally"/.test(appJs), 'Scoring picker offers Rally scoring');
  check(/id="rrc-target"/.test(appJs), 'create form has a game target picker');
  check(/<option value="21">21 points<\/option>/.test(appJs), 'target picker offers 21');
  check(/scoring: rrcScoring/.test(appJs), 'create body sends scoring');
  check(/body\.game_target = rrcTarget/.test(appJs), 'create body sends game_target for rally');
  check(/Rally scoring — first to \${t}, win by 2/.test(appJs), 'rule line shows rally text');
  check(/First to \${t}, win by 1/.test(appJs), 'rule line keeps side-out text');
  check(/Point on every rally/.test(appJs), 'score screen notes point on every rally');
  check(/rrScoreError\(n1, n2, m\.target_score, event/.test(appJs), 'score screens use the shared rally-aware validation');
  check(/Rally to \${ev\.game_target}/.test(appJs), 'events list labels rally nights');
  // Bracket is untouched: its card still says win by 1.
  check(/First to \${m\.target_score}, win by 1/.test(appJs), 'bracket card still says win by 1');
}

console.log(`\nAll rally scoring tests passed (${passed} assertions).`);
