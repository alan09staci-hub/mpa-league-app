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
//   free. A player who has not played any night in the computation
//   window goes to the bottom, ordered by their ranking: they take a
//   rank inside [n - maxMove, n] — at most maxMove spots up from the
//   bottom — widened only so every bottom-group player fits when there
//   are more of them than the window holds, and widened the same way
//   when other players are pinned to the bottom band (a sitter placed
//   by hand at n-2, n-1 or n, or an enforced drop landing there) so
//   the band holds them all. A newcomer with no previous rank who HAS
//   played is capped the same way ([n - maxMove, n]). (Alan,
//   2026-12-10: "put everyone who has not played by their ranking at
//   the bottom" — the old rule left never-played players mid-table,
//   e.g. Keith Blalock 11th on 0 points, and enforced-dropped sitters
//   at prev+4.)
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
  // windows allow. Greedy in raw order: each player takes the smallest
  // rank inside their window that still leaves a complete matching for
  // the players after them (Kuhn feasibility over the remaining
  // windows). Played players window [previous - maxMove, previous +
  // maxMove]; sat-out players window [previous, previous + maxMove] —
  // absent players CANNOT move up — unless they carry a miss penalty
  // (missed 2 or more), in which case the enforced drop applies: they
  // are placed FIRST, each at exactly previous + maxMove (capped at
  // the roster bottom n), before the greedy loop runs for everyone
  // else. The drop is exactly maxMove places — not "at least maxMove,
  // possibly to the bottom." A wide window [previous + maxMove, n]
  // does NOT do this: an absent player carries the lowest raw score
  // (E/P 0 minus the penalty), so the greedy processes them last and
  // the smallest free rank in that wide window is the bottom of the
  // table, not previous + maxMove (Seth Berl, prev 11, landed 40th
  // instead of 15th on Night 2). A first miss keeps [previous,
  // previous + maxMove] and stays free. A player who has not played
  // any night in the window (played == 0) goes to the bottom: their
  // window is [n - maxMove, n] — the bottom band, widened just enough
  // to hold every bottom-group player plus every played player pinned
  // there (see computeBottomLo) — ordered within the band by previous
  // rank ascending, no previous rank last. This replaces both the old
  // unconstrained window for no-prev newcomers and the enforced drop
  // (prev+maxMove) for sitters who never played: a never-played player
  // does not sit mid-table at prev+4 anymore. A newcomer with no
  // previous rank who HAS played is capped the same way ([n -
  // maxMove, n]). A joiner placed by hand has a previous rank (their
  // start rank), so if they have played their window anchors there
  // instead; if they have not played yet they join the bottom group,
  // ordered by that start rank. Because each
  // choice is kept only when the rest can still be matched, the result
  // is always a complete matching — and an inversion of raw order
  // happens only when the windows force it. If no matching exists
  // under the strict windows — an enforced drop can inject a player
  // into a rank band that is already exactly full, and a small
  // maxMove leaves no played player able to escape below the band
  // (live 2026-12-09: maxMove 2, the drop to 26 landed in the full
  // band [26, 58]) — the assignment falls back in stages instead of
  // failing the whole page: first the enforced drop is skipped for
  // that night (those players become ordinary sitters, so the identity
  // assignment is always available and the cap and sitter rule stay
  // intact; the points penalty still applies), and only as a last
  // resort are the windows widened. The fallback is recorded as
  // relaxedBy / dropSkipped on the returned rows, so a relaxed table
  // is visible, never silent. It is never silently placed outside the
  // window in the normal case.
  const n = rows.length;
  const playedLatest = latestCompleted ? latestCompleted.attendees : null;
  // The bottom group all anchors at the bottom (rank n) and shares
  // the bottom window [bottomLo, n]. Who is in the group: a newcomer
  // with no previous rank who HAS played (their first night), and
  // every player who has not played any night in the window (played
  // == 0), whether they have a previous rank or not — Alan,
  // 2026-12-10: "put everyone who has not played by their ranking at
  // the bottom". That window holds maxMove + 1 ranks, so when the
  // bottom group is bigger than it fits, widen it to hold them all —
  // otherwise the matching cannot place them and throws. (maxMove is
  // 0 with fewer than 5 opted in, so a 0-cap night with two bottom
  // group players needs [n - 1, n], not [n, n].) The same widening
  // must also make room for any other player whose whole window lies
  // inside the bottom band — a sitter placed by hand at the very
  // bottom (a start_rank of n-2, n-1 or n) or an enforced drop landing
  // there. Those players cannot move up, so their windows cannot
  // widen; the bottom window is the only one with room above the band,
  // so it widens just enough that the band holds the bottom group
  // plus every bottom-anchored player. (Live 2026-12-08: three played
  // newcomers plus Frank, Alberto and Jezer, placed by start_rank at
  // 56/57/58, needed six ranks in the five-rank band [54, 58] and the
  // standings threw for JJ Collins, the first player the greedy
  // processed.) Take the largest L whose band fits, so the widening
  // is minimal.
  const bottomWindowCount = rows.filter(
    (r) => r.played === 0 || r.previous == null
  ).length;
  // Effective cap for the assignment windows. Normally maxMove. The
  // fallback below (retry loop) widens it by the minimum needed when
  // the strict windows admit no complete matching; the enforced drop
  // itself never widens (it stays exactly previous + maxMove).
  let windowMove = maxMove;
  // Whether the enforced drop applies. Normally true. The fallback
  // below turns it off (enforced players become ordinary sitters) when
  // the strict assignment is infeasible — the drop is a penalty, and
  // skipping it on an infeasible night keeps the cap and the
  // sitter rule intact, where widening the windows would not.
  let useEnforcedDrop = true;
  // Lower bound of a non-bottom-group player's window (bottom-group
  // players are counted separately and never reach this helper).
  // Enforced players are anchored to their drop target (original
  // maxMove); everyone else uses the effective windowMove.
  const fixedLoOf = (r) => {
    if (r.previous == null || r.played === 0) return null;
    const played = playedLatest ? playedLatest.has(r.person_id) : false;
    if (useEnforcedDrop && !played && r.missed >= 2) return Math.min(n, r.previous + maxMove);
    return played ? Math.max(1, r.previous - windowMove) : r.previous;
  };
  // Lower bound of the bottom-group window [bottomLo, n]: the
  // largest L whose band holds the bottom group plus every
  // bottom-anchored player, so the widening is minimal. Recomputed
  // for each retry (a wider windowMove confines fewer players).
  let bottomLo = 1;
  const computeBottomLo = () => {
    for (let L = Math.max(1, n - windowMove); L >= 1; L--) {
      const confined = rows.filter((r) => {
        const lo = fixedLoOf(r);
        return lo != null && lo >= L;
      }).length;
      if (n - L + 1 >= bottomWindowCount + confined) return L;
    }
    return 1;
  };
  bottomLo = computeBottomLo();
  const windowOf = (r) => {
    const played = playedLatest ? playedLatest.has(r.person_id) : false;
    if (r.played === 0 || r.previous == null) {
      // Bottom group: has not played any night in the window, or a
      // newcomer with no previous rank who HAS played. Window
      // [bottomLo, n] — at most maxMove spots up from the bottom,
      // widened only so every bottom-group player fits (see
      // computeBottomLo). This replaces the old unconstrained window
      // for sat-out newcomers and the enforced drop (prev+maxMove)
      // for sitters who never played: a never-played player does not
      // sit mid-table anymore. Ordered within the band by raw order
      // (previous rank ascending, no previous rank last — see the
      // raw sort above). Displayed Previous stays as-is.
      const cands = [];
      for (let x = bottomLo; x <= n; x++) cands.push(x);
      return cands;
    }
    if (useEnforcedDrop && !played && r.missed >= 2) {
      // Enforced drop: an absent player carrying a miss penalty
      // (2nd miss or later, so missPenalty > 0) drops exactly
      // maxMove places — their rank is exactly previous + maxMove
      // (capped at the roster bottom). They are placed in a first
      // pass before the greedy loop (see below); this window is
      // the single target rank so the feasibility check treats it
      // as fixed. The drop never widens, even when the fallback
      // below widens the other windows. When the fallback turns the
      // drop off, these players fall through to the ordinary sitter
      // window below instead.
      return [Math.min(n, r.previous + maxMove)];
    }
    const lo = played ? Math.max(1, r.previous - windowMove) : r.previous;
    const hi = Math.min(n, r.previous + windowMove);
    const cands = [];
    for (let x = lo; x <= hi; x++) cands.push(x);
    return cands;
  };
  // Kuhn matching: can these players be matched to these free ranks?
  const canMatch = (players, freeRanks) => {
    const matchRank = new Map(); // rank -> index into players
    const tryPlayer = (pi, seen) => {
      for (const rank of windowOf(players[pi])) {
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
  // Pass 1 — enforced drop. An absent player carrying a miss penalty
  // (missed 2 or more) is placed FIRST, each at exactly previous +
  // maxMove (capped at the roster bottom), before the greedy loop.
  // Previous ranks are unique, so the targets are unique too —
  // except when two players both cap at the bottom rank n, in which
  // case the later one takes the next free rank below the target.
  // Reserving these ranks up front keeps higher-raw players from
  // taking them, which is what the wide window could not do: an
  // absent player carries the lowest raw score, so the greedy
  // processes them last and the smallest free rank in [previous +
  // maxMove, n] is the bottom of the table.
  const isEnforced = (r) => {
    const played = playedLatest ? playedLatest.has(r.person_id) : false;
    // Never-played players are in the bottom group, not enforced:
    // they have no prev+maxMove drop (the bottom band replaces it).
    return useEnforcedDrop && r.previous != null && r.played >= 1 && !played && r.missed >= 2;
  };
  // Assign ranks (Pass 1 enforced, Pass 2 greedy). Throws when no
  // complete matching exists under the current windowMove; the caller
  // retries with a wider window. Ranks are reset at the start so a
  // retry starts from a clean slate.
  const assignRanks = () => {
    for (const r of rows) r.rank = null;
    const taken = new Set();
    for (const r of rows) {
      if (!isEnforced(r)) continue;
      let target = Math.min(n, r.previous + maxMove);
      // Collision (two players capping at n): take the next free rank
      // BELOW the target, as the comment above says — going above
      // would exceed the cap and can run past the bottom and throw.
      while (target >= 1 && taken.has(target)) target--;
      if (target < 1) {
        throw new Error(
          `No rank within the ${maxMove}-spot cap for ${r.name} — standings cannot be computed.`
        );
      }
      r.rank = target;
      taken.add(target);
    }
    // Pass 2 — greedy in raw order for everyone else.
    for (let i = 0; i < rows.length; i++) {
      // rows are in raw order here.
      const r = rows[i];
      if (r.rank != null) continue; // placed in Pass 1
      const rest = rows.slice(i + 1).filter((x) => x.rank == null);
      let placed = false;
      for (const rank of windowOf(r)) {
        if (taken.has(rank)) continue;
        const free = new Set();
        for (let x = 1; x <= n; x++) if (!taken.has(x) && x !== rank) free.add(x);
        if (canMatch(rest, free)) {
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
  };
  // Normally the strict windows (windowMove = maxMove, enforced drop
  // on) admit a complete matching and this runs once. When they do
  // not — an enforced drop can inject a player into a rank band that
  // is already exactly full, and a smaller maxMove leaves no played
  // player able to escape below the band (live 2026-12-09: maxMove 2,
  // F20's drop to 26 landed in the full band [26, 58] and the
  // standings threw for JJ Collins, the first player the greedy
  // processed) — fall back in stages instead of failing the whole
  // page. Stage 1 is the strict table. Stage 2 turns the enforced
  // drop off (those players become ordinary sitters, window
  // [previous, previous + maxMove]): without the forced singleton
  // targets the identity assignment — everyone at their previous
  // rank — is always a complete matching, so this stage is
  // guaranteed to compute, and it keeps the cap and the sitter rule
  // intact; the points penalty still applies, only the extra rank
  // drop is skipped on that night. Stage 3 (last resort) widens the
  // windows as well. relaxedBy records how many extra spots the
  // windows were widened by (0 in the normal case); dropSkipped
  // records whether the enforced drop was skipped.
  let relaxedBy = 0;
  let dropSkipped = false;
  let assigned = false;
  let lastError = null;
  const attempts = [{ enforced: true, move: maxMove }];
  attempts.push({ enforced: false, move: maxMove });
  for (let move = maxMove + 1; move <= n; move++) attempts.push({ enforced: false, move });
  for (const att of attempts) {
    useEnforcedDrop = att.enforced;
    windowMove = att.move;
    bottomLo = computeBottomLo();
    try {
      assignRanks();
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
  // band, so they usually show N. There is no asterisk and no blank.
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
