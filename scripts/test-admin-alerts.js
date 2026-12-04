// Admin alerts — red dot on the header ADMIN tab, "N new" badges on the
// Members / Round Robin section headers, NEW tags on the new rows, and
// total counts on the Members / Players / Registrations headers
// (Alan, 2026-12-04).
//
// Server (server/lib/alerts.js, no DB): the waiting counts derive from
// the same query as GET /api/admin/registrations/waiting, so the header
// dot and the section badges can never disagree. A new member counts
// until the Members section is opened (seen marker), then stops.
// Client (public/app.js): badge HTML, the dot, badge-only patch
// updaters, and the row-tag rules — the same "unseen" set the counts
// come from.
// Run: node scripts/test-admin-alerts.js
const assert = require('assert');
const fs = require('fs');

let count = 0;
function check(cond, label) {
  count++;
  assert.ok(cond, label);
}

// ---------------------------------------------------------------- server
const alertsLib = require('../server/lib/alerts');
const {
  SEEN_KINDS,
  getWaitingRows,
  isMemberPersonServer,
  waitingCounts,
  alertCountsFrom,
  isNewMember,
  isNewRrSignup,
  getSeenAt,
  ensureSeenAt,
  markSeen,
  computeAlertCounts,
} = alertsLib;

// --- isMemberPersonServer: person_id match, or same name (case-insensitive) ---
check(isMemberPersonServer({ person_id: 5, name: 'X' }, { person_id: 5, name: 'Y' }), 'same person_id matches whatever the name');
check(isMemberPersonServer({ person_id: 5, name: 'Ann' }, { person_id: 9, name: 'ann' }), 'same name matches case-insensitively');
check(!isMemberPersonServer({ person_id: 5, name: 'Ann' }, { person_id: 9, name: 'Bob' }), 'different person, different name: no match');
check(!isMemberPersonServer({ person_id: null, name: 'Ann' }, { person_id: null, name: 'Bob' }), 'null person ids with different names: no match');
check(!isMemberPersonServer(null, { person_id: 1, name: 'Ann' }), 'null reg never matches');
check(!isMemberPersonServer({ person_id: 1, name: 'Ann' }, null), 'null member never matches');

// --- waitingCounts: moved rows live on Members, the rest in Registrations ---
const movedReg = { person_id: 7, name: 'Mia', league_full: true, status: 'pending' };
const openReg = { person_id: 8, name: 'Ned', league_full: false, status: 'confirmed' };
const movedNonMember = { person_id: 99, name: 'Zed', league_full: true, status: 'pending' };
const mems = [
  { person_id: 7, name: 'Mia' },
  { person_id: 8, name: 'Ned' },
  { person_id: 10, name: 'Pat' },
];
{
  const c = waitingCounts([movedReg, openReg, movedNonMember], mems);
  check(c.regsWaiting === 2, 'regsWaiting counts the open row plus the moved row whose person is not a member (2)');
  check(c.membersWaiting === 1, 'membersWaiting counts the one member with a moved row (1)');
}
check(waitingCounts([], mems).regsWaiting === 0 && waitingCounts([], mems).membersWaiting === 0, 'no waiting rows: both counts zero');
check(waitingCounts(null, null).regsWaiting === 0, 'null inputs: zero');
{
  // Name-only match: the moved row has no person_id, but the name matches a member.
  const c = waitingCounts([{ person_id: null, name: 'pat', league_full: true }], mems);
  check(c.membersWaiting === 1 && c.regsWaiting === 0, 'moved row matched by name alone moves to Members');
}

// --- alertCountsFrom: assembly + total ---
{
  const a = alertCountsFrom({ waitingRows: [movedReg, openReg], members: mems, newMembers: 2, rrNew: 3 });
  check(a.newMembers === 2, 'newMembers passes through');
  check(a.rrNew === 3, 'rrNew passes through');
  check(a.regsWaiting === 1 && a.membersWaiting === 1, 'waiting counts derived from the rows');
  check(a.total === 7, 'total is the sum (2 + 1 + 1 + 3 = 7)');
  check(a.membersSeenAt === null && a.rrSeenAt === null, 'missing markers serialize as null');
  const b = alertCountsFrom({ waitingRows: [], members: [], newMembers: 0, rrNew: 0, membersSeenAt: '2026-12-04T10:00:00.000Z', rrSeenAt: '2026-12-04T11:00:00.000Z' });
  check(b.total === 0, 'all clear: total zero');
  check(b.membersSeenAt === '2026-12-04T10:00:00.000Z', 'membersSeenAt passes through as ISO');
}

// --- isNewMember / isNewRrSignup: after the marker counts, before does not ---
{
  const seen = '2026-12-04T10:00:00.000Z';
  check(isNewMember({ joined_at: '2026-12-04T10:42:57.000Z' }, seen), 'joined after the marker: new');
  check(!isNewMember({ joined_at: '2026-12-04T09:00:00.000Z' }, seen), 'joined before the marker: not new');
  check(!isNewMember({ joined_at: '2026-12-04T10:00:00.000Z' }, seen), 'joined exactly at the marker: not new (strict >)');
  check(!isNewMember({ joined_at: '2026-12-04T10:42:57.000Z' }, null), 'null marker: nothing is new');
  check(!isNewMember({ joined_at: null }, seen), 'no joined_at: not new');
  check(!isNewMember(null, seen), 'null member: not new');
}
{
  const seen = '2026-12-04T10:00:00.000Z';
  check(isNewRrSignup({ person1_id: 5, person2_id: 6, created_at: '2026-12-04T11:00:00.000Z' }, seen), 'self-join team after the marker: new');
  check(isNewRrSignup({ person_id: 5, created_at: '2026-12-04T11:00:00.000Z' }, seen), 'solo after the marker: new');
  check(isNewRrSignup({ person_id: 5, created_at: '2026-12-04T11:00:00.000Z' }, seen), 'rotating player after the marker: new');
  check(!isNewRrSignup({ person1_id: null, person2_id: null, created_at: '2026-12-04T11:00:00.000Z' }, seen), 'hand-added name-only team: never new, even when recent');
  check(!isNewRrSignup({ person1_id: 5, created_at: '2026-12-04T09:00:00.000Z' }, seen), 'team before the marker: not new');
  check(!isNewRrSignup({ person_id: 5, created_at: '2026-12-04T11:00:00.000Z' }, null), 'null marker: nothing is new');
}

// --- getWaitingRows: same SQL shape as the waiting endpoint, league_full attached ---
async function fakePoolForWaiting() {
  return {
    async query(sql) {
      if (sql.includes('FROM registrations r JOIN leagues')) {
        return { rows: [
          { id: 1, person_id: 7, name: 'Mia', status: 'pending', roster_count: 36, max_players: 36 },
          { id: 2, person_id: 8, name: 'Ned', status: 'confirmed', roster_count: 3, max_players: 36 },
        ] };
      }
      throw new Error(`unexpected SQL: ${sql}`);
    },
  };
}

// --- markSeen / getSeenAt with an in-memory fake pool ---
function makeSeenPool() {
  const store = {};
  return {
    store,
    async query(sql, params) {
      if (sql.startsWith('SELECT seen_at FROM admin_seen')) {
        const v = store[params[0]];
        return { rows: v ? [{ seen_at: v }] : [] };
      }
      if (sql.startsWith('INSERT INTO admin_seen')) {
        store[params[0]] = '2026-12-04T12:00:00.000Z';
        return { rows: [{ seen_at: '2026-12-04T12:00:00.000Z' }] };
      }
      throw new Error(`unexpected SQL: ${sql}`);
    },
  };
}

(async () => {
  check(SEEN_KINDS.join(',') === 'members,rr', 'seen kinds are members and rr');
  {
    const pool = await fakePoolForWaiting();
    const rows = await getWaitingRows(pool);
    check(rows.length === 2, 'waiting rows come back');
    check(rows[0].league_full === true && rows[1].league_full === false, 'league_full attached per row (roster_count vs max_players)');
  }
  {
    const pool = makeSeenPool();
    check((await getSeenAt(pool, 'members')) === null, 'no marker row yet: seenAt is null');
    const at = await markSeen(pool, 'members');
    check(at === '2026-12-04T12:00:00.000Z', 'markSeen returns the new marker');
    check((await getSeenAt(pool, 'members')) === '2026-12-04T12:00:00.000Z', 'marker reads back');
    let threw = null;
    try { await markSeen(pool, 'nope'); } catch (e) { threw = e; }
    check(threw && /kind must be/.test(threw.message), 'bad kind is rejected');
  }
  // --- The initial-marker rule (Alan, 2026-12-04): a marker is first
  // created at the CURRENT time, never null and never the beginning of
  // time — only joins after the badges go live count as new. Marvin
  // Powell joined Nov 22 and was only discovered Dec 4: he sits before
  // the marker and must NOT light the badge.
  {
    const marker = '2026-12-04T12:00:00.000Z';
    check(!isNewMember({ joined_at: '2026-11-22T10:00:00.000Z' }, marker), 'Marvin Powell (joined Nov 22) is before the marker: not new');
    check(!isNewMember({ joined_at: '2026-12-04T10:42:57.000Z' }, marker), 'Juan cacho (joined 10:42, before the badges went live) is not new either');
    check(isNewMember({ joined_at: '2026-12-04T12:30:00.000Z' }, marker), 'a join after the marker counts as new');
  }
  {
    const mig027 = fs.readFileSync(require.resolve('../server/migrations/027_admin_seen.sql'), 'utf8');
    check(mig027.includes("VALUES ('members', now()), ('rr', now())"), 'migration 027 seeds both markers to now() — only joins after the deploy count');
    check(mig027.includes('ON CONFLICT (kind) DO NOTHING'), 'migration 027 never rewinds a marker on re-run');
  }
  // --- migration 028: rewind ONLY the members marker to the start of
  // today (2026-12-04), so Juan cacho — who joined today at 10:42 ET,
  // before the badges went live — shows as new. Idempotent: the UPDATE
  // only fires while the marker is after midnight today, so a re-run is
  // a no-op and the marker can never rewind twice.
  {
    const mig028 = fs.readFileSync(require.resolve('../server/migrations/028_members_marker_rewind.sql'), 'utf8');
    check(mig028.includes("UPDATE admin_seen SET seen_at = '2026-12-04T00:00:00-05:00'"), 'migration 028 rewinds the members marker to midnight today');
    check(mig028.includes("WHERE kind = 'members'"), 'migration 028 touches only the members marker');
    check(mig028.includes("AND seen_at > '2026-12-04T00:00:00-05:00'"), 'migration 028 only fires while the marker is after midnight today (idempotent)');
    const updateLine = mig028.split('\n').find((l) => l.trim().startsWith('UPDATE'));
    check(updateLine && !updateLine.includes("'rr'"), 'migration 028 leaves the rr marker alone');
    const midnightToday = '2026-12-04T05:00:00.000Z'; // 2026-12-04T00:00:00-05:00
    check(isNewMember({ joined_at: '2026-12-04T15:42:57.655Z' }, midnightToday), 'Juan cacho (joined today 10:42 ET) is new after the midnight rewind');
    check(!isNewMember({ joined_at: '2026-12-03T21:59:54.153Z' }, midnightToday), 'Michael Schwarz (joined Dec 3) stays not new after the rewind');
    check(!isNewMember({ joined_at: '2026-12-03T16:37:32.173Z' }, midnightToday), 'Karl Benzio (joined Dec 3) stays not new after the rewind');
  }
  // --- ensureSeenAt: a missing marker is created at now() on first read ---
  {
    const pool = makeSeenPool();
    let inserts = 0;
    const counting = { async query(sql, params) { if (sql.startsWith('INSERT INTO admin_seen')) inserts++; return pool.query(sql, params); } };
    check((await ensureSeenAt(counting, 'members')) === '2026-12-04T12:00:00.000Z', 'missing marker: first read creates it at now()');
    check(inserts === 1, 'missing marker: exactly one insert');
    check((await ensureSeenAt(counting, 'members')) === '2026-12-04T12:00:00.000Z', 'marker reads back the same value');
    check(inserts === 1, 'existing marker: no second insert');
  }
  {
    // Lost the race: the INSERT returns no rows (another writer won),
    // so the re-read picks up the winner's marker instead of failing.
    let calls = 0;
    const racy = {
      async query(sql, params) {
        if (sql.startsWith('SELECT seen_at FROM admin_seen')) {
          calls++;
          return { rows: calls >= 2 ? [{ seen_at: '2026-12-04T12:00:00.000Z' }] : [] };
        }
        if (sql.startsWith('INSERT INTO admin_seen')) return { rows: [] };
        throw new Error(`unexpected SQL: ${sql}`);
      },
    };
    check((await ensureSeenAt(racy, 'rr')) === '2026-12-04T12:00:00.000Z', 'lost INSERT race: re-read returns the winner’s marker');
  }
  // --- computeAlertCounts with a fake pool: new member counts until seen, then stops ---
  // Date-aware: the count queries count joins with a timestamp after the
  // marker ($1), so a "missing marker" case genuinely tests the flood —
  // the pool holds the whole history and the marker decides what counts.
  function makeAlertsPool({ membersSeenAt, rrSeenAt, memberJoins = [], rrJoins = {} }) {
    const seen = { members: membersSeenAt || null, rr: rrSeenAt || null };
    const NOW = '2026-12-04T12:00:00.000Z'; // the simulated "now()" for a first-read init
    return {
      seen,
      async query(sql, params = []) {
        if (sql.startsWith('SELECT seen_at FROM admin_seen')) {
          const v = seen[params[0]];
          return { rows: v ? [{ seen_at: v }] : [] };
        }
        if (sql.startsWith('INSERT INTO admin_seen')) {
          const kind = params[0];
          if (!seen[kind]) seen[kind] = NOW;
          return { rows: [{ seen_at: seen[kind] }] };
        }
        if (sql.includes('FROM members WHERE joined_at')) {
          return { rows: [{ n: memberJoins.filter((j) => j > params[0]).length }] };
        }
        if (sql.includes('FROM rr_teams')) {
          return { rows: [{ n: (rrJoins.teams || []).filter((j) => j > params[0]).length }] };
        }
        if (sql.includes('FROM rr_solos')) {
          return { rows: [{ n: (rrJoins.solos || []).filter((j) => j > params[0]).length }] };
        }
        if (sql.includes('FROM rr_rot_players')) {
          return { rows: [{ n: (rrJoins.rot || []).filter((j) => j > params[0]).length }] };
        }
        if (sql.includes('FROM registrations r JOIN leagues')) return { rows: [
          { person_id: 7, name: 'Mia', status: 'pending', roster_count: 36, max_players: 36 },
          { person_id: 8, name: 'Ned', status: 'confirmed', roster_count: 3, max_players: 36 },
        ] };
        if (sql.startsWith('SELECT person_id, name FROM members')) {
          return { rows: [{ person_id: 7, name: 'Mia' }, { person_id: 8, name: 'Ned' }] };
        }
        throw new Error(`unexpected SQL: ${sql}`);
      },
    };
  }
  {
    const pool = makeAlertsPool({
      membersSeenAt: '2026-12-04T10:00:00.000Z', rrSeenAt: '2026-12-04T10:00:00.000Z',
      memberJoins: ['2026-12-04T10:42:57.000Z', '2026-12-04T09:00:00.000Z'],
      rrJoins: { teams: ['2026-12-04T11:00:00.000Z', '2026-12-04T11:30:00.000Z'], solos: ['2026-12-04T11:15:00.000Z'], rot: [] },
    });
    const a = await computeAlertCounts(pool);
    check(a.newMembers === 1, 'one member joined after the marker: newMembers 1 (the 09:00 join does not count)');
    check(a.rrNew === 3, 'rrNew sums teams + solos + rotating players (2 + 1 + 0)');
    check(a.regsWaiting === 1 && a.membersWaiting === 1, 'waiting counts from the shared query');
    check(a.total === 6, 'total sums everything (1 + 1 + 1 + 3)');
    check(a.membersSeenAt === '2026-12-04T10:00:00.000Z', 'membersSeenAt rides along for row tagging');
  }
  {
    // No markers at all: the first read creates both at now() — the whole
    // history (Marvin Nov 22, a Dec 3 join, a Dec 4 11:00 join) stays
    // uncounted, and only joins after that moment count from then on.
    const memberJoins = ['2026-11-22T10:00:00.000Z', '2026-12-03T09:00:00.000Z', '2026-12-04T11:00:00.000Z'];
    const pool = makeAlertsPool({ membersSeenAt: null, rrSeenAt: null, memberJoins, rrJoins: { teams: ['2026-12-03T09:00:00.000Z'] } });
    const a = await computeAlertCounts(pool);
    check(a.newMembers === 0 && a.rrNew === 0, 'missing markers: first read initializes them at now(), so the whole history counts as zero — no flood');
    check(a.total === 2, 'only the waiting counts remain in the total');
    check(pool.seen.members === '2026-12-04T12:00:00.000Z' && pool.seen.rr === '2026-12-04T12:00:00.000Z', 'missing markers: both rows now exist at now()');
    check(a.membersSeenAt === '2026-12-04T12:00:00.000Z', 'the created marker rides along for row tagging');
    memberJoins.push('2026-12-04T12:30:00.000Z');
    const b = await computeAlertCounts(pool);
    check(b.newMembers === 1, 'a join after the initialized marker counts on the next read');
    check(pool.seen.members === '2026-12-04T12:00:00.000Z', 'the initialized marker is not re-created on later reads');
  }

  // ---------------------------------------------------------------- client
  const appJs = fs.readFileSync(require.resolve('../public/app.js'), 'utf8');
  const css = fs.readFileSync(require.resolve('../public/styles.css'), 'utf8');
  const blockSrc = appJs.match(/\/\/ ---------- Admin alerts — new-member \/ new-sign-up badges ----------[\s\S]*?\/\/ ---------- \/Admin alerts — new-member \/ new-sign-up badges ----------/);
  assert.ok(blockSrc, 'Admin alerts block must exist in public/app.js');
  const fns = eval(`(function () { ${blockSrc[0]}\n; return { newBadgeHtml, membersNewBadgeHtml, rrNewBadgeHtml, totalBadgeHtml, membersTotalBadgeHtml, playersTotalBadgeHtml, regsTotalBadgeHtml, alertTotal, isNewMemberRow, isNewRrRow, newTagHtml, updateAdminDot, updateMembersNewBadge, updateRrNewBadge, updateTotalBadge, updateAdminAlertBadges }; })()`);

  // --- badge HTML: 0 renders nothing, 1 singular, plural ---
  check(fns.membersNewBadgeHtml(0) === '', 'members new badge: nothing when clear');
  check(fns.membersNewBadgeHtml(1).includes('● 1 new'), 'members new badge: singular "● 1 new"');
  check(fns.membersNewBadgeHtml(1).includes('1 new member joined'), 'members new badge title explains it');
  check(fns.membersNewBadgeHtml(3).includes('● 3 new'), 'members new badge: plural');
  check(fns.membersNewBadgeHtml(2).includes('id="members-new-badge"'), 'members new badge carries its id');
  check(fns.membersNewBadgeHtml(2).includes('class="new-badge"'), 'members new badge carries the new-badge class');
  check(fns.rrNewBadgeHtml(0) === '', 'rr new badge: nothing when clear');
  check(fns.rrNewBadgeHtml(2).includes('● 2 new'), 'rr new badge: plural');
  check(fns.rrNewBadgeHtml(2).includes('id="rr-new-badge"'), 'rr new badge carries its id');
  check(fns.rrNewBadgeHtml(1).includes('1 new Round Robin sign-up'), 'rr new badge title is singular for one');

  // --- total badges: 0 renders nothing, labels pluralize ---
  check(fns.membersTotalBadgeHtml(0) === '', 'members total: nothing at zero');
  check(fns.membersTotalBadgeHtml(54).includes('54 members'), 'members total: "54 members"');
  check(fns.membersTotalBadgeHtml(1).includes('1 member') && !fns.membersTotalBadgeHtml(1).includes('1 members'), 'members total singular');
  check(fns.membersTotalBadgeHtml(54).includes('id="members-total-badge"'), 'members total carries its id');
  check(fns.playersTotalBadgeHtml(46).includes('46 players'), 'players total: "46 players"');
  check(fns.playersTotalBadgeHtml(1).includes('1 player'), 'players total singular');
  check(fns.regsTotalBadgeHtml(12).includes('12 sign-ups'), 'regs total: "12 sign-ups"');
  check(fns.regsTotalBadgeHtml(1).includes('1 sign-up'), 'regs total singular');

  // --- alertTotal: the dot's number ---
  check(fns.alertTotal(null) === 0, 'null alerts: total zero');
  check(fns.alertTotal({}) === 0, 'empty alerts: total zero');
  check(fns.alertTotal({ newMembers: 1, regsWaiting: 2, membersWaiting: 1, rrNew: 3 }) === 7, 'total sums the four counts');

  // --- row-tag rules: RR rows mirror the server (marker-based); member
  // rows use a rolling 24-hour window, so opening the Members section —
  // which clears the seen marker — does not erase the highlight from the
  // very row Alan opened it to find (Patti Merdian, 2026-12-04).
  {
    const seen = '2026-12-04T10:00:00.000Z';
    const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const twentyFiveHoursAgo = new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString();
    check(fns.isNewMemberRow({ joined_at: oneHourAgo }), 'member row joined 1 hour ago: new');
    check(!fns.isNewMemberRow({ joined_at: twentyFiveHoursAgo }), 'member row joined 25 hours ago: not new');
    check(!fns.isNewMemberRow({}), 'member row with no joined_at: not new');
    check(!fns.isNewMemberRow(null), 'null member row: not new');
    check(fns.isNewRrRow({ person1_id: 5, created_at: '2026-12-04T11:00:00.000Z' }, seen), 'rr team row after the marker: new');
    check(!fns.isNewRrRow({ person1_id: null, created_at: '2026-12-04T11:00:00.000Z' }, seen), 'rr hand-added team row: never new');
    check(fns.isNewRrRow({ person_id: 5, created_at: '2026-12-04T11:00:00.000Z' }, seen), 'rr solo / rotating row after the marker: new');
    check(!fns.isNewRrRow({ person_id: 5, created_at: '2026-12-04T09:00:00.000Z' }, seen), 'rr row before the marker: not new');
  }
  // --- the is-new row highlight reads the 24-hour rule: a row joined in
  // the last day gets the green row + green name, one joined earlier does
  // not — and the highlight does not depend on the seen marker, so it
  // survives opening the section (the Patti Merdian case).
  {
    const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const twentyFiveHoursAgo = new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString();
    check(fns.isNewMemberRow({ joined_at: oneHourAgo }), 'is-new: a join 1 hour ago gets the highlighted row');
    check(!fns.isNewMemberRow({ joined_at: twentyFiveHoursAgo }), 'is-new: a join 25 hours ago does not get the highlighted row');
  }
  check(fns.newTagHtml().includes('NEW') && fns.newTagHtml().includes('class="new-tag"'), 'new tag reads NEW with the new-tag class');

  // --- updateAdminDot: red dot with the count, never for non-admin ---
  function makeDotStubs({ linkHidden = false, dotPresent = true } = {}) {
    const calls = { inserted: null, removed: false };
    const dot = { remove() { calls.removed = true; } };
    const link = {
      hidden: linkHidden,
      insertAdjacentHTML(pos, html) { calls.inserted = html; },
    };
    const documentStub = {
      getElementById(id) {
        if (id === 'adminLink') return link;
        if (id === 'adminAlertDot') return dotPresent ? dot : null;
        return null;
      },
    };
    return { calls, documentStub };
  }
  const realDocument = global.document;
  function withDocument(stub, fn) {
    global.document = stub;
    try { fn(); } finally { global.document = realDocument; }
  }
  {
    const { calls, documentStub } = makeDotStubs({ dotPresent: false });
    withDocument(documentStub, () => fns.updateAdminDot(3));
    check(calls.inserted && calls.inserted.includes('id="adminAlertDot"'), 'dot is added to the Admin link');
    check(calls.inserted && calls.inserted.includes('>3<'), 'dot shows the total count');
    check(calls.inserted && calls.inserted.includes('class="admin-dot"'), 'dot carries the admin-dot class');
    check(!calls.removed, 'no old dot to remove');
  }
  {
    const { calls, documentStub } = makeDotStubs({ dotPresent: true });
    withDocument(documentStub, () => fns.updateAdminDot(0));
    check(calls.removed, 'total zero removes the dot');
    check(!calls.inserted, 'total zero adds nothing');
  }
  {
    const { calls, documentStub } = makeDotStubs({ dotPresent: true });
    withDocument(documentStub, () => fns.updateAdminDot(5));
    check(calls.removed && calls.inserted && calls.inserted.includes('>5<'), 'existing dot is replaced with the fresh count');
  }
  {
    const { calls, documentStub } = makeDotStubs({ linkHidden: true, dotPresent: true });
    withDocument(documentStub, () => fns.updateAdminDot(4));
    check(calls.removed, 'hidden link: any stale dot is removed');
    check(!calls.inserted, 'hidden link (non-admin): no dot is ever added');
  }
  {
    const { calls, documentStub } = makeDotStubs({ linkHidden: true, dotPresent: false });
    withDocument(documentStub, () => fns.updateAdminDot(4));
    check(!calls.inserted, 'hidden link with no dot: still nothing added');
  }

  // --- updateMembersNewBadge / updateRrNewBadge / updateTotalBadge: badge-only patches ---
  function makeHeadStubs({ headPresent = true, badgePresent = true, badgeId = 'members-new-badge' } = {}) {
    const calls = { outerHtml: null, removed: false, inserted: null, insertPos: null };
    const chev = { insertAdjacentHTML(pos, html) { calls.inserted = html; calls.insertPos = pos; } };
    const badge = { remove() { calls.removed = true; } };
    Object.defineProperty(badge, 'outerHTML', { set(v) { calls.outerHtml = v; }, get() { return ''; } });
    const head = headPresent ? {
      querySelector(sel) { return sel === '.chev' ? chev : null; },
      insertAdjacentHTML(pos, html) { calls.inserted = html; calls.insertPos = pos; },
    } : null;
    const documentStub = {
      querySelector(sel) {
        if (sel.startsWith('.admin-section.sec-')) return head;
        return null;
      },
      getElementById(id) { return (badgePresent && id === badgeId) ? badge : null; },
    };
    return { calls, documentStub };
  }
  {
    const { calls, documentStub } = makeHeadStubs({ badgePresent: true });
    withDocument(documentStub, () => fns.updateMembersNewBadge(2));
    check(calls.outerHtml && calls.outerHtml.includes('● 2 new'), 'members new badge replaced in place with the fresh count');
    check(!calls.removed && !calls.inserted, 'replace adds no second badge');
  }
  {
    const { calls, documentStub } = makeHeadStubs({ badgePresent: true });
    withDocument(documentStub, () => fns.updateMembersNewBadge(0));
    check(calls.removed, 'members new badge removed once the section is opened (count zero)');
    check(!calls.outerHtml && !calls.inserted, 'removal adds no replacement');
  }
  {
    const { calls, documentStub } = makeHeadStubs({ badgePresent: false });
    withDocument(documentStub, () => fns.updateMembersNewBadge(1));
    check(calls.inserted && calls.inserted.includes('● 1 new'), 'members new badge inserted when a first member joins');
    check(calls.insertPos === 'beforebegin', 'insert goes right before the chevron');
  }
  {
    const { calls, documentStub } = makeHeadStubs({ badgePresent: false, badgeId: 'rr-new-badge' });
    withDocument(documentStub, () => fns.updateRrNewBadge(1));
    check(calls.inserted && calls.inserted.includes('● 1 new'), 'rr new badge inserted when a first sign-up lands');
  }
  {
    const { calls, documentStub } = makeHeadStubs({ badgePresent: true, badgeId: 'members-total-badge' });
    withDocument(documentStub, () => fns.updateTotalBadge('members', 'members-total-badge', fns.membersTotalBadgeHtml(54)));
    check(calls.outerHtml && calls.outerHtml.includes('54 members'), 'members total badge replaced in place');
  }
  {
    const { calls, documentStub } = makeHeadStubs({ badgePresent: false, badgeId: 'players-total-badge' });
    withDocument(documentStub, () => fns.updateTotalBadge('players', 'players-total-badge', fns.playersTotalBadgeHtml(46)));
    check(calls.inserted && calls.inserted.includes('46 players'), 'players total badge inserted');
  }
  {
    const { calls, documentStub } = makeHeadStubs({ headPresent: false });
    let threw = null;
    withDocument(documentStub, () => { try { fns.updateMembersNewBadge(1); } catch (e) { threw = e; } });
    check(!threw, 'missing header does not throw');
    check(!calls.inserted && !calls.outerHtml && !calls.removed, 'missing header means no DOM change');
  }

  // --- updateAdminAlertBadges: one payload refreshes dot + both new badges ---
  {
    const dotCalls = { inserted: null, removed: false };
    const headCalls = { insertedList: [] };
    const chev = { insertAdjacentHTML(pos, html) { headCalls.insertedList.push(html); } };
    const head = {
      querySelector(sel) { return sel === '.chev' ? chev : null; },
      insertAdjacentHTML(pos, html) { headCalls.insertedList.push(html); },
    };
    const documentStub = {
      getElementById(id) {
        if (id === 'adminLink') return { hidden: false, insertAdjacentHTML(pos, html) { dotCalls.inserted = html; } };
        if (id === 'adminAlertDot') return { remove() { dotCalls.removed = true; } };
        return null;
      },
      querySelector() { return head; },
    };
    withDocument(documentStub, () => fns.updateAdminAlertBadges({ newMembers: 1, regsWaiting: 0, membersWaiting: 0, rrNew: 2, total: 3 }));
    check(dotCalls.inserted && dotCalls.inserted.includes('>3<'), 'alert badges update refreshes the dot with the total');
    check(headCalls.insertedList.some((h) => h.includes('● 1 new')), 'alert badges update inserts the members new badge');
    check(headCalls.insertedList.some((h) => h.includes('● 2 new')), 'alert badges update inserts the rr new badge');
  }

  // --- wiring: the markers the suite extracts must actually be used ---
  check(appJs.includes("api('/api/admin/alerts')"), 'syncAdminLink / tick / Admin body fetch the alerts endpoint');
  check(appJs.includes("post('/api/admin/alerts/seen'"), 'opening a section posts the seen marker');
  check(appJs.includes('updateAdminAlertBadges(freshAlerts)'), 'the 30s tick refreshes the alerts badges');
  check(appJs.includes('membersNewBadgeHtml(alerts.newMembers)'), 'Members header shows the new-member badge');
  check(appJs.includes('rrNewBadgeHtml(alerts.rrNew)'), 'Round Robin header shows the new-sign-up badge');
  check(appJs.includes('membersTotalBadgeHtml(members.length)'), 'Members header shows the total member count');
  check(appJs.includes('playersTotalBadgeHtml(roster.length)'), 'Players header shows the total roster count');
  check(appJs.includes('regsTotalBadgeHtml(registrations.length)'), 'Registrations header shows the total sign-up count');
  check(appJs.includes('isNewMemberRow(m)'), 'member rows are tagged from the 24-hour rule, not the seen marker');
  check(!appJs.includes('isNewMemberRow(m, alerts.membersSeenAt)'), 'member rows no longer read the seen marker (it clears on open)');
  check(appJs.includes("person-row${isNew ? ' is-new' : ''}"), 'new member rows carry the is-new class on the row');
  check(appJs.includes('isNewRrRow(t, rrSeenAt)'), 'RR team rows are tagged from the seen marker');
  check(appJs.includes('isNewRrRow(s, rrSeenAt)'), 'RR solo rows are tagged from the seen marker');
  check(appJs.includes('isNewRrRow(p, rrSeenAt)'), 'rotating player rows are tagged from the seen marker');

  // --- CSS carries the new classes ---
  check(css.includes('.new-badge'), 'CSS has .new-badge');
  check(css.includes('.total-badge'), 'CSS has .total-badge');
  check(css.includes('.admin-dot'), 'CSS has .admin-dot');
  check(css.includes('.new-tag'), 'CSS has .new-tag');
  check(css.includes('.person-row.is-new'), 'CSS has .person-row.is-new');
  check(/\.person-row\.is-new \{[^}]*background: #e6f7ea/.test(css), 'new member row gets the light green wash');
  check(/\.person-row\.is-new \.nm \{[^}]*color: #1c7a33/.test(css), 'new member name goes green');
  check(css.includes('#adminLink'), 'CSS positions #adminLink for the dot');

  // --- Route paths: the router mounts at /api, so the routes are
  // registered relative — a doubled /api prefix 404d live (Dec 2026) ---
  const apiJs = fs.readFileSync(require.resolve('../server/routes/api.js'), 'utf8');
  check(apiJs.includes("router.get('/admin/alerts'"), 'alerts endpoint is registered relative to the /api mount');
  check(apiJs.includes("router.post('/admin/alerts/seen'"), 'seen endpoint is registered relative to the /api mount');
  check(!apiJs.includes("router.get('/api/admin/alerts'"), 'no doubled /api prefix on the alerts endpoint');
  check(!apiJs.includes("router.post('/api/admin/alerts/seen'"), 'no doubled /api prefix on the seen endpoint');

  console.log(`test-admin-alerts: ${count} checks passed`);
})();
