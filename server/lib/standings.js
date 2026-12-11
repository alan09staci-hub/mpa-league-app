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
//   floored (5 for a 27-player night). No player moves more than that
//   many spots from their previous rank in one week — the rank is
//   capped, by an assignment over all players that preserves raw
//   (performance) order wherever the windows allow: players are placed
//   in raw order and each takes the smallest rank inside their window
//   that still leaves a complete matching for the players after them,
//   so an inversion of raw order happens only when the windows force
//   it (the better-raw player cannot take any rank above the other
//   player's rank without stranding someone). A player who played
//   takes a rank inside [previous - maxMove, previous + maxMove]. A
//   player who sat out takes a rank inside [previous, previous +
//   maxMove] — absent players CANNOT move up — unless they carry a
//   miss penalty (missed 2 or more nights), in which case the
//   enforced drop applies: they are placed first, each at exactly
//   previous + maxMove (capped at the roster bottom n), before the
//   greedy loop runs for everyone else — the drop is exactly maxMove
//   places, on top of the points penalty. A first miss (missed 1, no
//   points penalty) keeps [previous, previous + maxMove] and stays
//   free. The table splits in two: every player who HAS played at
//   least one night in the computation window takes a rank in 1..P
//   (P = how many of them there are), and every player who has NOT
//   played any night (played == 0) takes a rank in P+1..n — the
//   bottom group — ordered by their ranking (previous rank ascending,
//   no previous rank last), so the best-ranked never-played player
//   is highest in the group (Alan, 2026-12-10: "mika should be the
//   highest with out playing at the bottom"). A played player's
//   window is clipped to 1..P; a played player whose window does not
//   reach into 1..P (high previous rank, an enforced drop landing
//   past P, or a played newcomer anchored at the roster bottom) is
//   placed after the greedy at the bottom of the played group (the
//   largest remaining free ranks in 1..P), in previous-rank order —
//   so a played newcomer with a high
//   first-night score cannot jump mid-table (Jezer Reyes, 75.83 on
//   one night, took 11th under the old shared bottom window; he
//   belongs at the bottom of the played group). A newcomer with no
//   previous rank who HAS played is anchored at the roster bottom
//   ([n - maxMove, n]).
//   Fallback (staged, strictest first): if the strict windows admit
//   no complete matching, the assignment retries in stages — (1.5)
//   deferring played players ranked below the played group (prev >
//   P) and a sitter pinned to its bottom rank (prev == P, window a
//   singleton [P,P]) to the bottom of the played group, keeping the
//   enforced drops and the strict windows; (2) skipping the enforced
//   drop; (3) widening the windows by the minimum needed. The
//   winning stage is recorded as relaxedBy / dropSkipped on the
//   returned rows. Stage 1.5 exists because too many high-prev
//   played players can crowd the top ranks into infeasibility even
//   though every individual window reaches into the played group
//   (live 2026-12-10: Ciera 40, Bryan Gibson 41, Jeff 42, David
//   Walden pinned at 39 — widening every window by 7 to fix it
//   scrambled the whole table).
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
//              newcomer by hand) }]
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
  // "Previous" precedence: a manually set starting rank first, then the
  // rank snapshot from the last completed week, then the frozen seed
  // (first completed night only, when the seed has them), then null.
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

  // Assign final ranks with the cap, preserving raw order wherever the
  // windows allow. The table splits in two: played players (played
  // >= 1) take ranks 1..P (P = how many played), assigned by the
  // cap-window greedy below; never-played players (played == 0) take
  // ranks P+1..n — the bottom group — in previous-rank order, so the
  // best-ranked never-played player is highest in the group (Alan,
  // 2026-12-10: "mika should be the highest with out playing at the
  // bottom"). Greedy in raw order: each played player takes the
  // smallest rank inside their window that still leaves a complete
  // matching for the players after them (Kuhn feasibility over the
  // remaining windows). Played players window [previous - maxMove,
  // previous + maxMove]; sat-out players window [previous, previous +
  // maxMove] — absent players CANNOT move up — unless they carry a
  // miss penalty (missed 2 or more), in which case the enforced drop
  // applies: they are placed FIRST, each at exactly previous +
  // maxMove (capped at the roster bottom n), before the greedy loop
  // runs for everyone else — but only when the drop target still
  // lies inside 1..P; a target past P is deferred, not enforced. A
  // first miss keeps [previous, previous + maxMove] and stays free.
  // All played windows are clipped to 1..P, and a played player
  // whose window does not reach into 1..P (high previous rank, a
  // drop landing past P, or a played newcomer anchored at the roster
  // bottom) is deferred: placed after the greedy at the lowest
  // remaining free rank in 1..P, in previous-rank order. That is the
  // split, not a cap break — a played player can move more than
  // maxMove in one night when their window does not reach the played
  // group. A newcomer with no previous rank who HAS played is
  // anchored at the roster bottom ([n - maxMove, n]) and so is
  // normally deferred to the bottom of the played group, never
  // mid-table on a high first-night score. A joiner placed by hand
  // has a previous rank (their start rank), so if they have played
  // their window anchors there instead; if they have not played yet
  // they join the bottom group, ordered by that start rank. Because
  // each choice is kept only when the rest can still be matched, the
  // result is always a complete matching — and an inversion of raw
  // order happens only when the windows force it. If no matching
  // exists under the strict windows — the previous ranking and the
  // new scores do not fit inside the cap — the assignment falls back
  // in stages instead of failing the whole page: first the enforced
  // drop is skipped for that night (those players become ordinary
  // sitters, so the identity assignment is always available and the
  // cap and sitter rule stay intact; the points penalty still
  // applies), and only as a last resort are the windows widened. The
  // fallback is recorded as relaxedBy / dropSkipped on the returned
  // rows, so a relaxed table is visible, never silent. It is never
  // silently placed outside the window in the normal case.
  const n = rows.length;
  const playedLatest = latestCompleted ? latestCompleted.attendees : null;
  const playedRows = rows.filter((r) => r.played >= 1);
  const neverRows = rows.filter((r) => r.played === 0);
  const P = playedRows.length;
  // Never-group order: previous rank ascending; no previous rank last
  // (DUPR descending, then name) — the raw-order tie-breakers.
  const neverOrdered = [...neverRows].sort((a, b) => {
    const pa = a.previous == null ? Infinity : a.previous;
    const pb = b.previous == null ? Infinity : b.previous;
    if (pa !== pb) return pa - pb;
    const ra = a.dupr_rating == null ? -1 : a.dupr_rating;
    const rb = b.dupr_rating == null ? -1 : b.dupr_rating;
    if (rb !== ra) return rb - ra;
    return a.name.localeCompare(b.name);
  });
  // Effective cap for the played-group windows. Normally maxMove. The
  // fallback below (retry loop) widens it by the minimum needed when
  // the strict windows admit no complete matching; the enforced drop
  // itself never widens (it stays exactly previous + maxMove).
  let windowMove = maxMove;
  let useEnforcedDrop = true;
  // Fallback flag: when true, played players whose previous rank is
  // below the played group (prev > P) are deferred to the bottom of
  // the played group instead of squeezing into the top ranks on a
  // narrow window. Only set by the retry loop, as a fallback stage.
  let deferAboveP = false;
  // Window of a PLAYED player, clipped to the played-group ranks
  // 1..P. Returns null when the player cannot fit in 1..P under the
  // current settings — a played player whose window does not reach
  // into the played group (high previous rank, enforced drop landing
  // past P, or a played newcomer anchored at the roster bottom) is
  // deferred: placed after the greedy at the lowest remaining free
  // rank in 1..P, in previous-rank order (see assignPlayedRanks).
  // The enforced-drop target uses the ORIGINAL maxMove (the drop
  // never widens, even when the fallback widens the other windows).
  const playedWindowOf = (r) => {
    const played = playedLatest ? playedLatest.has(r.person_id) : false;
    if (r.previous == null) {
      // Played newcomer, no previous rank: bottom anchor [n -
      // windowMove, n], clipped to 1..P. Normally empty (the anchor
      // is at the roster bottom, above P) — the player is deferred
      // to the bottom of the played group instead of jumping
      // mid-table on a high first-night score.
      const lo = Math.max(1, n - windowMove);
      const hi = Math.min(P, n);
      if (lo > hi) return null;
      const cands = [];
      for (let x = lo; x <= hi; x++) cands.push(x);
      return cands;
    }
    if (deferAboveP && r.previous != null) {
      // Previous rank is below the played group (the player was
      // ranked worse than the number of played players), or the
      // player is a sitter pinned to its very bottom rank (prev ==
      // P, window a singleton [P,P]): they do not belong in the
      // played group by rank, so they are deferred to the bottom of
      // the played group instead of squeezing into the top ranks on
      // a narrow window. This is a FALLBACK stage only (see the
      // retry loop): it runs when the strict assignment is
      // infeasible, not on every table. (Live 2026-12-10: Ciera 40,
      // Bryan Gibson 41, Jeff 42 — their windows [36,39], [37,39],
      // [38,39] — plus David Walden, a sitter with prev 39 == P and
      // window [39,39]; together with the enforced drops they
      // crowded the top of the played group and made the strict
      // assignment infeasible. Deferring them let the strict windows
      // work with relaxedBy 0 and the enforced drops intact.)
      const isSitterPinned =
        !played && r.previous === P;
      if (r.previous > P || isSitterPinned) return null;
    }
    if (useEnforcedDrop && !played && r.missed >= 2) {
      const target = Math.min(n, r.previous + maxMove);
      if (target > P) return null; // deferred: drop lands past the played group
      return [target];
    }
    const lo = Math.max(1, played ? r.previous - windowMove : r.previous);
    const hi = Math.min(P, r.previous + windowMove);
    if (lo > hi) return null;
    const cands = [];
    for (let x = lo; x <= hi; x++) cands.push(x);
    return cands;
  };
  // Kuhn matching over the played group: can these players be matched
  // to these free ranks (ranks 1..P only)? A deferred player (window
  // null) can take any rank in 1..P, so they never block a matching.
  // (Their placement is by Pass 3, not by a window — a deferred
  // player's floor is a preference for Pass 3, not a hard constraint
  // for the matching: making it hard makes the matching infeasible
  // whenever an enforced drop takes the rank a deferred sitter needs,
  // and the fallback then widens the windows and breaks the cap for
  // players who had nothing to do with it.)
  const allPlayedRanks = Array.from({ length: P }, (_, i) => i + 1);
  const canMatchPlayed = (players, freeRanks) => {
    const matchRank = new Map();
    const tryPlayer = (pi, seen) => {
      const win = playedWindowOf(players[pi]) || allPlayedRanks;
      for (const rank of win) {
        if (!freeRanks.has(rank) || seen.has(rank)) continue;
        seen.add(rank);
        if (!matchRank.has(rank) || tryPlayer(matchRank.get(rank), seen)) {
          matchRank.set(rank, pi);
          return true;
        }
      }
      return false;
    };
    for (let pi = 0; pi < players.length; pi++) {
      if (!tryPlayer(pi, new Set())) return false;
    }
    return true;
  };
  // Enforced drop within the played group: an absent played player
  // carrying a miss penalty (missed 2 or more) whose drop target
  // (previous + maxMove) still lies inside 1..P. Targets past P are
  // deferred, not enforced (see playedWindowOf).
  const isEnforcedPlayed = (r) => {
    const played = playedLatest ? playedLatest.has(r.person_id) : false;
    return (
      useEnforcedDrop &&
      r.previous != null &&
      !played &&
      r.missed >= 2 &&
      Math.min(n, r.previous + maxMove) <= P
    );
  };
  // Assign the played group's ranks 1..P. Pass 1: enforced drops.
  // Pass 2: greedy in raw order (playedRows is in raw order — rows
  // was sorted above and filter preserves order), skipping deferred
  // players. Pass 3: deferred players — floored sitters first (each
  // takes the smallest free rank at or above their previous rank),
  // then everyone else (each takes the largest remaining free rank
  // in 1..P, the bottom of the played group, no-previous newcomers
  // first).
  // Throws when no complete matching exists under the current
  // windowMove; the caller retries with a wider window. Ranks are
  // reset at the start so a retry starts from a clean slate.
  const assignPlayedRanks = () => {
    for (const r of playedRows) r.rank = null;
    const taken = new Set();
    for (const r of playedRows) {
      if (!isEnforcedPlayed(r)) continue;
      let target = Math.min(n, r.previous + maxMove);
      while (target >= 1 && taken.has(target)) target--;
      if (target < 1) {
        throw new Error(
          `No rank within the ${maxMove}-spot cap for ${r.name} — standings cannot be computed.`
        );
      }
      r.rank = target;
      taken.add(target);
    }
    for (let i = 0; i < playedRows.length; i++) {
      const r = playedRows[i];
      if (r.rank != null) continue;
      const win = playedWindowOf(r);
      if (win == null) continue; // deferred: placed in Pass 3
      const rest = playedRows.slice(i + 1).filter((x) => x.rank == null);
      let placed = false;
      for (const rank of win) {
        if (taken.has(rank)) continue;
        const free = new Set();
        for (let x = 1; x <= P; x++) if (!taken.has(x) && x !== rank) free.add(x);
        if (canMatchPlayed(rest, free)) {
          r.rank = rank;
          taken.add(rank);
          placed = true;
          break;
        }
      }
      if (!placed) {
        throw new Error(
          `No rank within the ${maxMove}-spot cap for ${r.name} — standings cannot be computed.`
        );
      }
    }
    // Pass 3: deferred players. They belong at the BOTTOM of the
    // played group (their windows are above P), so they take the
    // largest remaining free ranks — the lowest free rank in the
    // group would move a high-previous sitter UP, which the sitter
    // rule forbids (live 2026-12-10: Rose Schwartz, prev 47, took
    // rank 2 from the smallest free rank). Two groups, in this
    // order: (1) deferred sitters whose previous rank is inside
    // 1..P — they may not move up, so each takes the smallest free
    // rank at or above their previous rank, largest previous first
    // (closest to where they were); if no such rank is free, the
    // largest free rank instead (the split overrides the sitter rule
    // for a deferred player — they must be in 1..P — and the largest
    // free rank is the least-bad place). (2) everyone else (played
    // players, sitters whose previous rank is above P, and
    // no-previous newcomers) — the split overrides their cap/sitter
    // rule, so they take the largest remaining free ranks (the bottom
    // of the played group), in previous-rank order with no-previous
    // newcomers last in raw order.
    // Throws when a floored sitter has no free rank at or above
    // their previous rank; the caller retries with a wider window
    // (the feasibility check in Pass 2 should have left one, so
    // this is a safety net, not the normal path).
    const deferred = playedRows.filter((r) => r.rank == null);
    const byPrevDesc = (a, b) => {
      const pa = a.previous == null ? Infinity : a.previous;
      const pb = b.previous == null ? Infinity : b.previous;
      if (pa !== pb) return pb - pa;
      return a.name.localeCompare(b.name);
    };
    const floored = deferred
      .filter((r) => {
        const played = playedLatest ? playedLatest.has(r.person_id) : false;
        return !played && r.previous != null && r.previous <= P;
      })
      .sort(byPrevDesc);
    const free = deferred.filter((r) => !floored.includes(r)).sort(byPrevDesc);
    for (const r of floored) {
      // Smallest free rank at or above their previous rank (closest
      // to where they were). If none is free — an enforced drop took
      // the ranks they needed — take the largest free rank instead:
      // the split overrides the sitter rule for a deferred player
      // (they must be in 1..P), and the largest free rank is the
      // least-bad place for them. Never throw for this; the fallback
      // must not widen the whole table's windows over one deferred
      // sitter.
      let rank = r.previous;
      while (rank <= P && taken.has(rank)) rank++;
      if (rank > P) {
        rank = P;
        while (rank >= 1 && taken.has(rank)) rank--;
      }
      if (rank < 1) {
        throw new Error(
          `No rank within the ${maxMove}-spot cap for ${r.name} — standings cannot be computed.`
        );
      }
      r.rank = rank;
      taken.add(rank);
    }
    // (2) everyone else (played players, sitters whose previous rank
    // is above P, and no-previous newcomers) — the split overrides
    // their cap/sitter rule, so they take the largest remaining free
    // ranks (the bottom of the played group), in the order they
    // should finish: previous rank ascending, no-previous newcomers
    // last in raw order (a newcomer with a high first-night score
    // still lands at the very bottom of the played group, e.g.
    // Jezer Reyes). The first in that order takes the smallest of
    // those largest ranks, the last takes the largest.
    const freeOrder = [...free].sort((a, b) => {
      const pa = a.previous == null ? Infinity : a.previous;
      const pb = b.previous == null ? Infinity : b.previous;
      if (pa !== pb) return pa - pb;
      // No previous rank: raw order (their order in playedRows,
      // which is raw order) — not name order.
      return playedRows.indexOf(a) - playedRows.indexOf(b);
    });
    const freeRanks = [];
    for (let x = 1; x <= P; x++) if (!taken.has(x)) freeRanks.push(x);
    if (freeRanks.length < freeOrder.length) {
      throw new Error(
        `No rank within the ${maxMove}-spot cap for ${freeOrder[0].name} — standings cannot be computed.`
      );
    }
    const bottomRanks = freeRanks.slice(freeRanks.length - freeOrder.length);
    for (let i = 0; i < freeOrder.length; i++) {
      freeOrder[i].rank = bottomRanks[i];
      taken.add(bottomRanks[i]);
    }
  };
  // Staged fallback (live 2026-12-09): if the strict assignment
  // fails — the previous ranking and the new scores do not fit inside
  // the cap — do not throw and fail the page. First try skipping the
  // enforced drop for that night (those players become ordinary
  // sitters, so the identity assignment is always available and the
  // cap and sitter rule stay intact; the points penalty still
  // applies), and only as a last resort widen the windows by the
  // minimum needed. The fallback is recorded as relaxedBy /
  // dropSkipped on the returned rows, so a relaxed table is visible,
  // never silent. It is never silently placed outside the cap.
  let relaxedBy = 0;
  let dropSkipped = false;
  let assigned = false;
  let lastError = null;
  // Staged fallback, strictest first: (1) enforced drop on, strict
  // windows; (1.5) enforced drop on, but played players ranked below
  // the played group (prev > P) deferred to its bottom — their narrow
  // top-of-group windows can crowd the strict assignment into
  // infeasibility even though every other window is fine (live
  // 2026-12-10); (2) enforced drop skipped, strict windows;
  // (2.5) enforced drop skipped, prev > P deferred; (3) widen the
  // windows by the minimum needed. relaxedBy / dropSkipped record
  // which stage won, so a relaxed table is visible, never silent.
  const attempts = [
    { enforced: true, move: maxMove, deferAboveP: false },
    { enforced: true, move: maxMove, deferAboveP: true },
    { enforced: false, move: maxMove, deferAboveP: false },
    { enforced: false, move: maxMove, deferAboveP: true },
  ];
  for (let move = maxMove + 1; move <= n; move++) attempts.push({ enforced: false, move, deferAboveP: true });
  for (const att of attempts) {
    useEnforcedDrop = att.enforced;
    windowMove = att.move;
    deferAboveP = att.deferAboveP;
    try {
      assignPlayedRanks();
      relaxedBy = att.move - maxMove;
      dropSkipped = !att.enforced;
      assigned = true;
      break;
    } catch (e) {
      lastError = e;
    }
  }
  if (!assigned) throw lastError;
  if (dropSkipped || relaxedBy > 0) {
    console.warn(
      `[standings] league ${league.id}: no complete matching under the ${maxMove}-spot cap; ` +
      (dropSkipped ? 'enforced drop skipped; ' : '') +
      (relaxedBy > 0 ? `windows widened by ${relaxedBy} spot(s); ` : '') +
      'table computed with the fallback'
    );
  }
  // Never group: fixed ranks P+1..n in previous-rank order.
  for (let i = 0; i < neverOrdered.length; i++) {
    neverOrdered[i].rank = P + 1 + i;
  }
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

  rows.sort((a, b) => a.rank - b.rank);
  // How many extra spots the windows were widened by (0 normally),
  // and whether the enforced drop was skipped to make the table
  // computable. Attached for the API / logs so a relaxed table is
  // visible, never silent.
  rows.relaxedBy = relaxedBy;
  rows.dropSkipped = dropSkipped;
  return rows;
}

module.exports = { computeStandings, maxMovement, seedOrder };


