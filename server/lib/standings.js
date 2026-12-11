'use strict';
// Standings math (spec):
//   E/P Diff% = Earned / Possible * 100. Rank by E/P Diff% − Penalty.
//   Tie-break: Match Wins, then higher ranked previous week.
//   Miss penalty (automatic): 1st miss free, 2nd 2.5, 3rd 5.0, each
//   further +2.5. Every completed session the player did not play
//   counts as a miss, whenever they joined the roster (Alan,
//   2026-12-10: "i dont care if they just joined"). Admin can add a
//   manual adjustment on top.
//   Max Movement Rule: 20% of the players opted in for the latest night,
//   floored (5 for a 27-player night). Two groups (Alan, 2026-12-11:
//   "MIka, Li, Shana, put them all to the bottom, but by their rankings
//   is how far on the bottom they will be", "Seth, Cindy, all of
//   them"): players who have NOT played any night (played == 0) form a
//   fixed bottom block below the assignment group, ordered by
//   previous rank ascending with no previous rank last (DUPR desc,
//   then name) — the best-ranked never-played player is highest in
//   the block ("mika should be the highest with out playing at the
//   bottom"). One exception (Alan, 2026-12-11, placing Leo just
//   above Karl Benzio before Leo's first night): a never-played
//   player Alan has placed by hand (start_rank set) joins the
//   assignment group instead, with the starting rank as their
//   previous rank for cap-window / enforced-drop purposes, so the
//   entered number can lift them above the block. Unplaced
//   never-played players never interleave with the assignment group.
//   The assignment group (played players plus any placed
//   never-played players) takes ranks 1..A, assigned by an exact
//   minimum-cost
//   assignment (Hungarian algorithm) that keeps every jump as small
//   as possible: the cost of a rank inside the player's cap window is
//   zero, and outside the window it grows with the square of how far
//   past the cap the rank sits (plus a small flat charge for
//   breaking the cap at all, so a player who can stay inside their
//   window is not pushed out of it to shave someone else's
//   violation), so unavoidable violations are spread thin and
//   small
//   instead of concentrated on a few players. (The greedy deferral
//   that first put the never-played block at the bottom moved Bryan
//   Gibson 41st -> 14th and Ciera Avera 40th -> 11th and got Alan
//   phone calls; the cap-only table that followed put Mika Matteo
//   11th. This assignment is the middle Alan asked for: bottom block
//   AND jumps as small as the arithmetic allows.) Cap windows: a
//   player who played the latest night [previous - maxMove, previous
//   + maxMove]; a player who sat out [previous, previous + maxMove] —
//   absent players CANNOT move up without breaking the cap — unless
//   they carry a miss penalty (missed 2 or more nights), in which
//   case the enforced drop applies: exactly previous + maxMove
//   (capped at the roster bottom n), held by a penalty so large the
//   assignment only misses the target when it cannot be reached
//   inside 1..A or targets collide. A first miss (missed 1, no points
//   penalty) keeps [previous, previous + maxMove] and stays free. A
//   newcomer with no previous rank who HAS played is anchored at the
//   roster bottom ([n - maxMove, n]) — a high first-night score
//   cannot jump them mid-table; when the bottom block pushes that
//   anchor above rank P they land as low in the played group as the
//   optimum allows. Ties in cost break toward raw (performance)
//   order for players whose window reaches the played group, and
//   toward previous-rank order for players who cannot reach it, so
//   the cannot-reach players settle at the bottom of the played
//   group in ranking order instead of being pulled up by a high raw
//   score. The assignment always produces a complete permutation —
//   it never throws and never widens the windows; relaxedBy stays 0
//   and dropSkipped reports whether any enforced-drop player is not
//   sitting exactly on their target (e.g. the target falls inside
//   the never-played block), so a table where the drop did not apply
//   is visible, never silent.
//   The Max Mvmt flag is Y for a player who moved exactly maxMove
//   spots from their previous rank, otherwise N. A player who played
//   and an absent player who was enforced-dropped (missed 2 or more)
//   are both measured that way — an absent player who drops the full
//   maxMove shows Y. A first-miss absent player is N, as is a
//   newcomer who sat out. A newcomer who played is measured from the
//   bottom (n): moved exactly maxMove spots up from the bottom is Y,
//   otherwise N. With fewer than 5 opted in, maxMove is 0 and the
//   standings are exactly the previous ranking.
//   First game night seeding: by DUPR rating, highest to lowest, until
//   the first session is completed; then E/P governs. The seed order is
//   also the "Previous" rank for the first completed night (there is no
//   earlier snapshot), so the cap measures against it from week one.
//
// Inputs:
//   league: { id, max_players }
//   roster: [{ person_id, name, dupr_id, dupr_rating, joined_at (Date),
//              admin_penalty, start_rank (null unless Alan placed the
//              newcomer by hand), previous_rank_display (null unless
//              Alan filled the Previous column by hand; display only) }]
//   sessions: [{ id, date (YYYY-MM-DD), status ('completed'|'in_progress'),
//                attendees: Set<person_id>,
//                matches: [{ kind, team1_p1, team1_p2, team2_p1, team2_p2,
//                            score1, score2, target_score }] }]
//     Only sessions that have started (completed or in_progress) are passed.
//   prevSnapshot: Map<person_id, rank> from the completed session BEFORE
//     the latest completed one (that is what "Previous" reads).
//   seedSnapshot: Map<person_id, seedRank> — the FROZEN seed order for
//     the first completed night, read from seed_snapshots when one was
//     stored at finish time. A finished night's "Previous" must come
//     from that stored seed, never from a live recomputation over the
//     current roster/ratings: a rating change or a new roster player
//     after the night would otherwise shift every cap window and move
//     a finished table (JJ Collins dropped 24th -> 33rd on 2026-12-03
//     when Angela Kiminas's DUPR changed 2.8 -> 3.0 and Jeff Dowell
//     joined the roster). When no stored seed is passed, the seed is
//     computed live from the roster — the fallback for a night that
//     finished before seed snapshots existed.
//   latestCompleted: the most recent completed session { attendees } or null.
//   latestCompletedAttendees: Set<person_id> who played the latest
//     completed game day, or null when no session has completed.
//
// Standings are computed from scored matches in completed or in-progress
// sessions, so they move live during a night and are final once finished.

function maxMovement(maxPlayers) {
  return Math.floor(maxPlayers * 0.2);
}

// Seed order for a league's first night: DUPR rating highest to lowest,
// name ascending for ties; unrated below. Extracted so the finish path
// (server/lib/league.js) and the standings math share the one order.
function seedOrder(roster) {
  const seedRank = new Map();
  [...roster]
    .sort((a, b) => {
      const ra = a.dupr_rating == null ? -1 : a.dupr_rating;
      const rb = b.dupr_rating == null ? -1 : b.dupr_rating;
      return rb - ra || a.name.localeCompare(b.name);
    })
    .forEach((p, i) => seedRank.set(p.person_id, i + 1));
  return seedRank;
}

// Exact minimum-cost assignment (Hungarian / Jonker-Volgenant
// shortest-augmenting-path, O(P^3)): cost[i][j] is the cost of
// giving player i rank j+1; returns the rank assigned to each
// player. Costs must be non-negative. Used for the played group so
// cap violations are minimized globally instead of by a greedy that
// dumps deferred players at the top of the table.
function hungarianAssign(cost) {
  const size = cost.length;
  const u = new Array(size + 1).fill(0);
  const v = new Array(size + 1).fill(0);
  const p = new Array(size + 1).fill(0); // p[j] = player at rank j (1-based), 0 = free
  const way = new Array(size + 1).fill(0);
  for (let i = 1; i <= size; i++) {
    p[0] = i;
    let j0 = 0;
    const minv = new Array(size + 1).fill(Infinity);
    const used = new Array(size + 1).fill(false);
    do {
      used[j0] = true;
      const i0 = p[j0];
      let delta = Infinity;
      let j1 = -1;
      for (let j = 1; j <= size; j++) {
        if (used[j]) continue;
        const cur = cost[i0 - 1][j - 1] - u[i0] - v[j];
        if (cur < minv[j]) {
          minv[j] = cur;
          way[j] = j0;
        }
        if (minv[j] < delta) {
          delta = minv[j];
          j1 = j;
        }
      }
      for (let j = 0; j <= size; j++) {
        if (used[j]) {
          u[p[j]] += delta;
          v[j] -= delta;
        } else {
          minv[j] -= delta;
        }
      }
      j0 = j1;
    } while (p[j0] !== 0);
    do {
      const j1 = way[j0];
      p[j0] = p[j1];
      j0 = j1;
    } while (j0 !== 0);
  }
  const assigned = new Array(size);
  for (let j = 1; j <= size; j++) {
    if (p[j] !== 0) assigned[p[j] - 1] = j;
  }
  return assigned;
}

function computeStandings({ league, roster, sessions, prevSnapshot, latestCompleted, latestCompletedAttendees, seedSnapshot }) {
  const hasCompleted = sessions.some((s) => s.status === 'completed');
  const completedCount = sessions.filter((s) => s.status === 'completed').length;
  // maxMove is 20% of the players opted in for the latest night. Before
  // any night completes it is 20% of the league cap, as displayed.
  const maxMove =
    hasCompleted && latestCompleted && latestCompleted.attendees
      ? Math.floor(latestCompleted.attendees.size * 0.2)
      : maxMovement(league.max_players || 36);

  // Seed positions — the first-night order, and the "Previous" rank for
  // the first completed night, when no snapshot exists. A stored seed
  // (seedSnapshot, frozen at finish time) wins over a live recomputation
  // so a finished night's table cannot drift.
  const seedRank = seedSnapshot || seedOrder(roster);
  // Seed baseline applies only when the snapshot is empty and exactly one
  // session is completed (the first night). Later weeks read the snapshot.
  const useSeedBaseline =
    (!prevSnapshot || prevSnapshot.size === 0) && completedCount === 1;
  // Assignment "Previous" precedence: a manually set starting rank
  // first, then the rank snapshot from the last completed week, then
  // the frozen seed (first completed night only, when the seed has
  // them), then null. A hand-entered previous_rank_display is NOT an
  // assignment previous: it only fills the displayed Previous column
  // (and the Max Mvmt measurement) when this precedence yields null,
  // after ranks are assigned, so entering it can never move anyone
  // (Alan, 2026-12-11: Jezer Reyes had a dash for Previous; filling
  // it must not move Jezer ahead of Tom Mothershed or disturb
  // Leo/Karl/Mika). A real start_rank, snapshot, or seed therefore
  // always wins over the display number — Leo's Previous stays his
  // starting rank 39 and Karl's stays 63.
  // A set start_rank MOVES any rostered player — it overrides their Night
  // 1 rank or seed, so Alan can move a player who already has a rank
  // (Laura Bryson: seed 36, start_rank 14 → Previous 14). It places them
  // for the next night: their cap window anchors there and court
  // assignment follows it. The finish endpoint clears start_rank once the
  // player has a snapshot in the finished session, so the earned rank
  // takes over after; until then the placement holds.
  const previousOf = (p) => {
    if (p.start_rank != null) return p.start_rank;
    if (prevSnapshot && prevSnapshot.has(p.person_id)) return prevSnapshot.get(p.person_id);
    if (useSeedBaseline && seedRank.has(p.person_id)) return seedRank.get(p.person_id);
    return null;
  };

  const rows = roster.map((p) => {
    let earned = 0;
    let against = 0;
    let possible = 0;
    let wins = 0;
    let losses = 0;
    let played = 0;
    for (const s of sessions) {
      const optedIn = s.attendees.has(p.person_id);
      if (optedIn) played += 1;
      for (const m of s.matches) {
        if (m.kind !== 'match') continue;
        if (m.score1 == null || m.score2 == null) continue;
        const onT1 = m.team1_p1 === p.person_id || m.team1_p2 === p.person_id;
        const onT2 = m.team2_p1 === p.person_id || m.team2_p2 === p.person_id;
        if (!onT1 && !onT2) continue;
        const mine = onT1 ? m.score1 : m.score2;
        const theirs = onT1 ? m.score2 : m.score1;
        earned += mine;
        against += theirs;
        possible += m.target_score;
        if (mine > theirs) wins += 1;
        else if (mine < theirs) losses += 1;
      }
    }

    // A miss is any completed session the player did not play —
    // whenever they joined the roster (Alan, 2026-12-10: "i dont care
    // if they just joined"). No join-date filter.
    let missed = 0;
    for (const s of sessions) {
      if (s.status !== 'completed') continue;
      if (!s.attendees.has(p.person_id)) missed += 1;
    }
    const missPenalty = Math.max(0, missed - 1) * 2.5;
    const penalty = missPenalty + Number(p.admin_penalty || 0);
    const epDiff = possible > 0 ? (earned / possible) * 100 : 0;

    return {
      person_id: p.person_id,
      name: p.name,
      dupr_id: p.dupr_id,
      dupr_rating: p.dupr_rating == null ? null : Number(p.dupr_rating),
      earned,
      against,
      possible,
      wins,
      losses,
      played,
      missed,
      missPenalty,
      penalty,
      epDiff,
      score: epDiff - penalty,
      previous: previousOf(p),
      start_rank: p.start_rank == null ? null : Number(p.start_rank),
      previous_rank_display:
        p.previous_rank_display == null ? null : Number(p.previous_rank_display),
      // "Miss Cur Game Day" is read against the latest COMPLETED game
      // day: true when the player did not play it, whenever they
      // joined the roster (same rule as the missed count above).
      // False for everyone when no session has completed yet.
      missCurGameDay: latestCompletedAttendees
        ? !latestCompletedAttendees.has(p.person_id)
        : false,
      rank: null,
      maxMvmt: null,
    };
  });

  if (!hasCompleted) {
    // First-night seeding: DUPR rating highest to lowest; unrated below.
    rows.sort((a, b) => {
      const ra = a.dupr_rating == null ? -1 : a.dupr_rating;
      const rb = b.dupr_rating == null ? -1 : b.dupr_rating;
      return rb - ra || a.name.localeCompare(b.name);
    });
    rows.forEach((r, i) => {
      r.rank = i + 1;
      r.maxMvmt = null;
      // Display-only Previous fill (see previousOf comment): the seed
      // order above never reads it, so it cannot move anyone.
      if (r.previous == null && r.previous_rank_display != null) {
        r.previous = r.previous_rank_display;
      }
    });
    return rows;
  }

  // Raw order: score desc, wins desc, previous rank asc, DUPR desc, name.
  rows.sort((a, b) => {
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

  // Assign final ranks. Unplaced never-played players (played == 0
  // and no start_rank) form the fixed bottom block, ranks A+1..n
  // (A = assignment-group count), in previous-rank order — Mika
  // Matteo is highest in the block, and no unplaced never-played
  // player interleaves with the assignment group (Alan,
  // 2026-12-11). A never-played player WITH a start_rank Alan set
  // by hand joins the assignment group (Alan, 2026-12-11: Leo,
  // placed just above Karl Benzio before his first night), their
  // starting rank serving as previous rank for the cap window /
  // enforced drop below. The assignment group takes ranks 1..A by
  // an exact minimum-cost assignment (Hungarian algorithm over an
  // A x A cost
  // matrix) that keeps every jump as small as possible: cost 0
  // inside the cap window, growing with the square of the distance
  // past the cap outside it, plus a small flat charge for breaking
  // the cap at all. A naive greedy that defers played players whose windows
  // sit below the played group dumps them at the top of the table
  // (Bryan Gibson 41st -> 14th under the first strict split); the
  // exact assignment spreads the unavoidable violations thin and
  // small instead. Windows: played the latest night [previous -
  // maxMove, previous + maxMove]; sat out [previous, previous +
  // maxMove] (absent players cannot move up without breaking the
  // cap); sat out with a miss penalty (missed 2 or more) the
  // enforced drop, exactly previous + maxMove capped at n, held by
  // a penalty so large the assignment misses the target only when it
  // falls outside 1..A (inside the never-played block) or targets
  // collide; played newcomer with no previous rank anchored at the
  // roster bottom [n - maxMove, n]. A joiner placed by hand has a
  // previous rank (their start rank), so their window anchors there
  // and they are assigned with the group even before their first
  // night. Cost ties break toward raw order for players
  // whose window reaches 1..A, and toward previous-rank order for
  // players who cannot reach it, so the cannot-reach players settle
  // at the bottom of the played group in ranking order. The result
  // is always a complete permutation of 1..n: no staged fallback, no
  // widened windows, no throw. relaxedBy therefore stays 0;
  // dropSkipped is true when any enforced-drop player is not sitting
  // exactly on their target, so that table is visible, never silent.
  const n = rows.length;
  const playedLatest = latestCompleted ? latestCompleted.attendees : null;
  const playedRows = rows.filter(
    (r) => r.played >= 1 || r.start_rank != null
  );
  const neverRows = rows.filter(
    (r) => r.played === 0 && r.start_rank == null
  );
  const P = playedRows.length;
  // Bottom-block order: previous rank ascending; no previous rank
  // last (DUPR descending, then name) — the raw-order tie-breakers.
  const neverOrdered = [...neverRows].sort((a, b) => {
    const pa = a.previous == null ? Infinity : a.previous;
    const pb = b.previous == null ? Infinity : b.previous;
    if (pa !== pb) return pa - pb;
    const ra = a.dupr_rating == null ? -1 : a.dupr_rating;
    const rb = b.dupr_rating == null ? -1 : b.dupr_rating;
    if (rb !== ra) return rb - ra;
    return a.name.localeCompare(b.name);
  });
  neverOrdered.forEach((r, i) => {
    r.rank = P + 1 + i;
  });

  const playedLatestNight = (r) =>
    playedLatest ? playedLatest.has(r.person_id) : false;
  // Enforced drop: absent the latest night with a miss penalty
  // (missed 2 or more). Target is exactly previous + maxMove,
  // capped at the roster bottom n.
  const enforcedTargetOf = (r) =>
    r.previous != null && !playedLatestNight(r) && r.missed >= 2
      ? Math.min(n, r.previous + maxMove)
      : null;
  // Lowest rank of the player's cap window (the enforced target for
  // an enforced drop, the bottom anchor for a played newcomer).
  const windowLoOf = (r) => {
    const target = enforcedTargetOf(r);
    if (target != null) return target;
    if (r.previous == null) return n - maxMove;
    return playedLatestNight(r) ? r.previous - maxMove : r.previous;
  };
  // How far past the cap a rank sits, in jump terms: 0 inside the
  // window. A sitter without a points penalty breaks the cap by the
  // full amount of any move up; everyone else by the amount beyond
  // maxMove from their previous rank (the bottom anchor for a played
  // newcomer, measured from n).
  const jumpBeyondOf = (r, rank) => {
    if (r.previous == null) return Math.max(0, n - rank - maxMove);
    if (!playedLatestNight(r) && r.missed < 2 && rank < r.previous) {
      return r.previous - rank;
    }
    return Math.max(0, Math.abs(rank - r.previous) - maxMove);
  };
  // Distance outside the cap window (0 inside; for an enforced drop,
  // distance from the target). Used only for the flat
  // breaking-the-cap charge.
  const violationOf = (r, rank) => {
    const target = enforcedTargetOf(r);
    if (target != null) return Math.abs(rank - target);
    if (r.previous == null) return Math.max(0, n - maxMove - rank);
    const lo = playedLatestNight(r) ? r.previous - maxMove : r.previous;
    const hi = r.previous + maxMove;
    return Math.max(0, lo - rank, rank - hi);
  };

  let dropSkipped = false;
  if (P > 0) {
    // Integer costs: main cost scaled so the tie-break term can
    // never outweigh one unit of it. playedRows is in raw order
    // (rows was sorted above and filter preserves order), so the
    // index is the raw position.
    const SCALE = (n + 1) * (n + 1) * (n + 1);
    const ENFORCED_PENALTY = 10000000 * SCALE;
    const cost = playedRows.map((r, rawIdx) => {
      const target = enforcedTargetOf(r);
      const cannotReach = windowLoOf(r) > P;
      const prevEff = r.previous == null ? n : r.previous;
      const row = new Array(P);
      for (let rank = 1; rank <= P; rank++) {
        const jb = jumpBeyondOf(r, rank);
        let c = (jb * jb + (violationOf(r, rank) > 0 ? 25 : 0)) * SCALE;
        // A player who cannot reach the assignment group inside the
        // cap settles as low in it as possible, rather than being
        // pulled up to shave a tier-mate's violation. A player Alan
        // placed by hand with a start_rank past the group (Karl
        // Benzio, start_rank 63, parked directly above Mika) pulls
        // harder toward the bottom than an unplaced cannot-reach
        // player (Jezer Reyes's newcomer anchor), so the hand
        // placement holds the last assignment rank.
        if (cannotReach) {
          c += (r.start_rank != null ? 100 : 10) * (P - rank) * SCALE;
        }
        if (target != null && target <= P && rank !== target) {
          c += ENFORCED_PENALTY;
        }
        // Tie-break, always smaller than one main-cost unit:
        // raw order for players who can reach the played group;
        // previous-rank order (then raw order) for players who
        // cannot, so they settle at the bottom of the played group
        // in ranking order.
        c += cannotReach
          ? rank * (n + 1 - prevEff) * (P + 1) + rank * (P - rawIdx)
          : rank * (P - rawIdx) * (P + 1);
        row[rank - 1] = c;
      }
      return row;
    });
    const assignedRank = hungarianAssign(cost);
    playedRows.forEach((r, i) => {
      r.rank = assignedRank[i];
    });
    for (const r of playedRows) {
      const target = enforcedTargetOf(r);
      if (target != null && r.rank !== target) {
        dropSkipped = true;
        if (target <= P) {
          // The target was reachable but not held (colliding
          // targets) — log it; a target inside the never-played
          // block is the expected bottom-block arithmetic and is
          // reported through dropSkipped alone.
          console.warn(
            `[standings] league ${league.id}: enforced drop for ${r.name} ` +
            `target ${target} not held (rank ${r.rank})`
          );
        }
      }
    }
  }
  const relaxedBy = 0;

  // Max Mvmt flag — Yes or No only. 'Y' when the player moved exactly
  // maxMove spots from their previous rank; 'N' otherwise. A player
  // who played and an absent player who was enforced-dropped (missed
  // 2 or more) are both measured that way — an absent player who
  // drops the full maxMove shows Y. A first-miss absent player is
  // always N (the enforced drop does not apply and a coincidental
  // full-maxMove drift is not credited), as is a never-played player
  // with no previous rank. A newcomer with no previous rank who
  // played is measured from the bottom (roster size n): climbed
  // exactly maxMove spots up from the bottom is 'Y', otherwise 'N'.
  // A never-played player WITH a previous rank is measured from that
  // rank — they usually move more than maxMove getting to the bottom
  // group, so they usually show N. There is no asterisk and no blank.
  for (const r of rows) {
    const played = playedLatest ? playedLatest.has(r.person_id) : false;
    if (r.previous == null) {
      // Newcomer: played -> measured from the bottom (n); sat out -> N.
      if (!played) {
        r.maxMvmt = 'N';
        continue;
      }
      r.maxMvmt = Math.abs(r.rank - n) === maxMove ? 'Y' : 'N';
      continue;
    }
    if (!played && r.missed < 2) {
      // First miss (free): absent players are N, as before.
      r.maxMvmt = 'N';
      continue;
    }
    // Played, or absent with an enforced drop (missed >= 2): Y when
    // the rank moved exactly maxMove spots from the previous rank.
    r.maxMvmt = Math.abs(r.rank - r.previous) === maxMove ? 'Y' : 'N';
  }

  // Display-only Previous fill, applied only after every rank is
  // assigned: a hand-entered previous_rank_display replaces the dash
  // when there is no assignment previous (no start_rank, snapshot, or
  // seed), and Max Mvmt is then measured from the entered number
  // (Jezer Reyes rank 38, entered 39 -> moved 1 -> N; entered 42 ->
  // moved exactly maxMove 4 -> Y). It never enters raw order, cap
  // windows, enforced-drop targets, bottom-block order, or Hungarian
  // cost, so the ranks are byte-identical with or without it. The
  // first-miss absent rule still applies: a free first miss is N.
  for (const r of rows) {
    if (r.previous != null || r.previous_rank_display == null) continue;
    r.previous = r.previous_rank_display;
    const played = playedLatest ? playedLatest.has(r.person_id) : false;
    r.maxMvmt = !played && r.missed < 2
      ? 'N'
      : (Math.abs(r.rank - r.previous) === maxMove ? 'Y' : 'N');
  }

  rows.sort((a, b) => a.rank - b.rank);
  // relaxedBy stays 0: the exact assignment never widens the cap
  // windows. dropSkipped is true when an enforced-drop player is not
  // sitting exactly on their target (e.g. the target falls inside
  // the never-played block). Attached for the API / logs so such a
  // table is visible, never silent.
  rows.relaxedBy = relaxedBy;
  rows.dropSkipped = dropSkipped;
  return rows;
}

module.exports = { computeStandings, maxMovement, seedOrder };


