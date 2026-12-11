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
//   free. The cap is ABSOLUTE for played players (Alan, 2026-12-10:
//   "the 4 spot gap has to be enforced", "players will ask to many
//   questions"): no played player is ever deferred, overridden, or
//   moved outside their window to make room for anyone else — a
//   played player whose window sits high (previous rank 40+) stays
//   there, even if that interleaves them with the never-played
//   players. A newcomer with no previous rank who HAS played is
//   anchored at the roster bottom ([n - maxMove, n]) — a high
//   first-night score cannot jump them mid-table (Jezer Reyes, 75.83
//   on one night, took 11th under the old shared bottom window and
//   29th under the strict split; he belongs in the bottom anchor
//   band, ~59th-60th). Players who have NOT played any night
//   (played == 0) take the ranks left over after the played players
//   are assigned, in previous-rank order (previous rank ascending,
//   no previous rank last by DUPR desc then name), so the
//   best-ranked never-played player is highest among them (Alan,
//   2026-12-10: "mika should be the highest with out playing at the
//   bottom") — Mika takes the lowest leftover rank. The
//   never-played players are therefore usually near the bottom, but
//   they interleave with high-previous played players wherever those
//   players' windows fall; that interleaving is the accepted
//   consequence of enforcing the cap (the strict split that forced
//   every played player into 1..P moved Bryan Gibson 41st -> 14th,
//   Ciera Avera 40th -> 11th, and eight others more than the cap to
//   fit, and was removed the same night).
//   Fallback (staged, strictest first): if the strict windows admit
//   no complete matching, the assignment retries in stages — first
//   skipping the enforced drop for that night (those players become
//   ordinary sitters, so the identity assignment is always available
//   and the cap and sitter rule stay intact; the points penalty
//   still applies), and only as a last resort widening the windows
//   by the minimum needed. The winning stage is recorded as
//   relaxedBy / dropSkipped on the returned rows, so a relaxed table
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
  // windows allow. Played players (played >= 1) are assigned first,
  // by the cap-window greedy below, over the FULL rank range 1..n —
  // their windows are never clipped and no played player is ever
  // deferred or overridden: a played player whose window sits high
  // (previous rank 40+) stays there (Alan, 2026-12-10: "the 4 spot
  // gap has to be enforced"). Never-played players (played == 0)
  // then take the ranks left over after the played players are
  // assigned, in previous-rank order, so the best-ranked
  // never-played player is highest among them (Alan, 2026-12-10:
  // "mika should be the highest with out playing at the bottom") —
  // Mika takes the lowest leftover rank. Greedy in raw order: each
  // played player takes the smallest rank inside their window that
  // still leaves a complete matching for the players after them
  // (Kuhn feasibility over the remaining windows). Played players
  // window [previous - maxMove, previous + maxMove]; sat-out players
  // window [previous, previous + maxMove] — absent players CANNOT
  // move up — unless they carry a miss penalty (missed 2 or more),
  // in which case the enforced drop applies: they are placed FIRST,
  // each at exactly previous + maxMove (capped at the roster bottom
  // n), before the greedy loop runs for everyone else — but only
  // when the drop is actually enforced (see the retry loop). A first
  // miss keeps [previous, previous + maxMove] and stays free. A
  // newcomer with no previous rank who HAS played is anchored at
  // the roster bottom ([n - maxMove, n]) and so stays near the
  // bottom however well they scored on their first night. A joiner
  // placed by hand has a previous rank (their start rank), so if
  // they have played their window anchors there instead; if they
  // have not played yet they join the never-played players, ordered
  // by that start rank. Because each choice is kept only when the
  // rest can still be matched, the result is always a complete
  // matching — and an inversion of raw order happens only when the
  // windows force it. If no matching exists under the strict windows
  // — the previous ranking and the new scores do not fit inside the
  // cap — the assignment falls back in stages instead of failing the
  // whole page: first the enforced drop is skipped for that night
  // (those players become ordinary sitters, so the identity
  // assignment is always available and the cap and sitter rule stay
  // intact; the points penalty still applies), and only as a last
  // resort are the windows widened. The fallback is recorded as
  // relaxedBy / dropSkipped on the returned rows, so a relaxed table
  // is visible, never silent. It is never silently placed outside
  // the window in the normal case.
  const n = rows.length;
  const playedLatest = latestCompleted ? latestCompleted.attendees : null;
  const playedRows = rows.filter((r) => r.played >= 1);
  const neverRows = rows.filter((r) => r.played === 0);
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
  // Window of a PLAYED player, over the full rank range 1..n — never
  // clipped, never deferred. The cap is absolute: a played player
  // whose window sits high stays high, interleaved with the
  // never-played players if that is where the windows fall. The
  // enforced-drop target uses the ORIGINAL maxMove (the drop never
  // widens, even when the fallback widens the other windows).
  const playedWindowOf = (r) => {
    const played = playedLatest ? playedLatest.has(r.person_id) : false;
    if (r.previous == null) {
      // Played newcomer, no previous rank: bottom anchor [n -
      // windowMove, n]. The anchor widens with the fallback's
      // windowMove, so several newcomers always fit.
      const lo = Math.max(1, n - windowMove);
      const cands = [];
      for (let x = lo; x <= n; x++) cands.push(x);
      return cands;
    }
    if (useEnforcedDrop && !played && r.missed >= 2) {
      // Enforced drop: exactly previous + maxMove (capped at n).
      return [Math.min(n, r.previous + maxMove)];
    }
    const lo = Math.max(1, played ? r.previous - windowMove : r.previous);
    const hi = Math.min(n, r.previous + windowMove);
    const cands = [];
    for (let x = lo; x <= hi; x++) cands.push(x);
    return cands;
  };
  // Kuhn matching over the full rank range 1..n: can these players be
  // matched to these free ranks? Every played player has a real
  // window now (no deferred players), so the check is over the
  // windows as they stand.
  const allRanks = Array.from({ length: n }, (_, i) => i + 1);
  const canMatchPlayed = (players, freeRanks) => {
    const matchRank = new Map();
    const tryPlayer = (pi, seen) => {
      const win = playedWindowOf(players[pi]);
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
  // Enforced drop: an absent played player carrying a miss penalty
  // (missed 2 or more). The drop target is exactly previous +
  // maxMove, capped at the roster bottom n — it is always enforced
  // when the stage says so, never deferred.
  const isEnforcedPlayed = (r) => {
    const played = playedLatest ? playedLatest.has(r.person_id) : false;
    return (
      useEnforcedDrop &&
      r.previous != null &&
      !played &&
      r.missed >= 2
    );
  };
  // Assign the played players' ranks over 1..n. Pass 1: enforced
  // drops. Pass 2: greedy in raw order (playedRows is in raw order —
  // rows was sorted above and filter preserves order). Every played
  // player has a real window — there is no deferral pass. Throws
  // when no complete matching exists under the current windowMove;
  // the caller retries with the drop skipped or a wider window.
  // Ranks are reset at the start so a retry starts from a clean slate.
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
      const rest = playedRows.slice(i + 1).filter((x) => x.rank == null);
      let placed = false;
      for (const rank of win) {
        if (taken.has(rank)) continue;
        const free = new Set();
        for (let x = 1; x <= n; x++) if (!taken.has(x) && x !== rank) free.add(x);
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
  // windows; (2) enforced drop skipped, strict windows; (3) widen
  // the windows by the minimum needed. relaxedBy / dropSkipped
  // record which stage won, so a relaxed table is visible, never
  // silent.
  const attempts = [
    { enforced: true, move: maxMove },
    { enforced: false, move: maxMove },
  ];
  for (let move = maxMove + 1; move <= n; move++) attempts.push({ enforced: false, move });
  for (const att of attempts) {
    useEnforcedDrop = att.enforced;
    windowMove = att.move;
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
  // Never group: the ranks left over after the played players are
  // assigned, in previous-rank order (neverOrdered). Mika takes the
  // lowest leftover rank — the best-ranked never-played player is
  // highest among them. The never-played players interleave with
  // high-previous played players wherever those players' windows
  // fall; that is the accepted consequence of enforcing the cap.
  const takenRanks = new Set(playedRows.map((r) => r.rank));
  const freeRanks = [];
  for (let x = 1; x <= n; x++) if (!takenRanks.has(x)) freeRanks.push(x);
  for (let i = 0; i < neverOrdered.length; i++) {
    neverOrdered[i].rank = freeRanks[i];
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


