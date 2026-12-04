'use strict';
// Registration stripes + over-cap waiters on the Members tab (Dec 2026
// refinement of the league threshold).
//
// Alan's screenshot showed the Admin Registrations section with the
// red-and-white frame and "1 waiting" — Donna Bennett, waiting past a
// full league. He said the stripes mean "1 over", and the one over
// should move to the Members tab with the "1 waiting" warning for him
// to decide — from then on only new members show up under Members.
// And the frames follow state now:
//   - Members: red-white frame + "⚠ N waiting" while over-cap people wait there.
//   - Registration (green switch): red-white frame when registration is
//     CLOSED or the roster is OVER its limit, plain green otherwise —
//     the frame is the over-limit warning now that closing is Alan's
//     choice only (2026-12-03, auto-close removed).
//   - Registrations (pink): red-white frame + "⚠ N waiting" when open and
//     someone waits there; YELLOW-white frame when closed (badge still
//     shows anyone waiting there); plain pink when open and nobody waits.
// The move is a display filter, recomputed live from roster count vs
// max_players: nothing is deleted, and a waiter moves back to
// Registrations the moment a spot opens. A waiter whose person is not
// a member stays in Registrations (the Members-page add needs a member
// record, so there is nowhere on Members to decide them).
//
// Stubs ../db + ../lib/auth before the routers load, then exercises the
// real waiting endpoint against an in-memory pool, and checks the real
// client helpers in app.js / styles.css.
// Run: node scripts/test-registration-stripes.js
const assert = require('assert');
const express = require('express');
const fs = require('fs');

let count = 0;
function check(cond, label) {
  count++;
  assert.ok(cond, label);
}

const appJs = fs.readFileSync(require.resolve('../public/app.js'), 'utf8');
const css = fs.readFileSync(require.resolve('../public/styles.css'), 'utf8');

// --- Extract the real helpers and run them ---
const blockSrc = appJs.match(/\/\/ ---------- League threshold — over-cap waiters ----------[\s\S]*?\/\/ ---------- \/League threshold — over-cap waiters ----------/);
assert.ok(blockSrc, 'over-cap waiters block must exist in public/app.js');
const badgeSrc = appJs.match(/\/\/ ---------- Registrations waiting badge ----------[\s\S]*?\/\/ ---------- \/Registrations waiting badge ----------/);
assert.ok(badgeSrc, 'Registrations waiting badge block must exist in public/app.js');
const updaterSrc = appJs.match(/function updateRegsBadge\(registrations\) \{[\s\S]*?\n\}/);
assert.ok(updaterSrc, 'updateRegsBadge must exist in public/app.js');
const alertsSrc = appJs.match(/\/\/ ---------- Admin alerts — new-member \/ new-sign-up badges ----------[\s\S]*?\/\/ ---------- \/Admin alerts — new-member \/ new-sign-up badges ----------/);
assert.ok(alertsSrc, 'Admin alerts block must exist in public/app.js');
const fns = eval(`(function () { ${badgeSrc[0]}\n${updaterSrc[0]}\n${blockSrc[0]}\n${alertsSrc[0]}\n; return { waitingRegistrations, regsBadgeHtml, updateRegsBadge, isMemberPerson, visibleRegistrations, overCapWaitingRegs, waitingLeagueNamesForMember, waitingMemberCount, membersBadgeHtml, adminStripeClasses, updateMembersBadge, setSectionStripe, updateAdminAlertStates, totalBadgeHtml, membersTotalBadgeHtml, playersTotalBadgeHtml, regsTotalBadgeHtml, updateTotalBadge }; })()`);
const {
  waitingRegistrations, isMemberPerson, visibleRegistrations, overCapWaitingRegs,
  waitingLeagueNamesForMember, waitingMemberCount, membersBadgeHtml,
  adminStripeClasses, updateMembersBadge, setSectionStripe, updateAdminAlertStates,
} = fns;
for (const [name, fn] of Object.entries(fns)) check(typeof fn === 'function', `${name} is a function`);

// --- visibleRegistrations: full-league waiters move, the rest stay ---
const members = [
  { id: 32, person_id: 32, name: 'Donna Bennett' },
  { id: 1, person_id: 1, name: 'Alan Cortez' },
  { id: 2, person_id: 2, name: 'Kari Neal' },
];
const donnaPending = { id: 1, person_id: 32, name: 'Donna Bennett', league_id: 5, status: 'pending' };
const donnaConfirmed = { ...donnaPending, id: 2, status: 'confirmed' };
const donnaAdded = { ...donnaPending, id: 3, status: 'added' };
const strangerPending = { id: 4, person_id: 99, name: 'No Member', league_id: 5, status: 'pending' };
const smallPending = { id: 5, person_id: 2, name: 'Kari Neal', league_id: 6, status: 'pending' };

check(visibleRegistrations([], true, members).length === 0, 'empty list stays empty when full');
check(visibleRegistrations(null, true, members).length === 0, 'null stays empty when full');
check(visibleRegistrations([donnaPending], false, members).length === 1, 'not full: a pending sign-up stays in Registrations');
check(visibleRegistrations([donnaPending], true, members).length === 0, 'full: a pending sign-up moves to Members');
check(visibleRegistrations([donnaConfirmed], true, members).length === 0, 'full: a confirmed sign-up moves to Members too');
check(visibleRegistrations([donnaAdded], true, members).length === 1, 'full: an added row stays — it is already on the roster');
check(visibleRegistrations([strangerPending], true, members).length === 1, 'full: a waiter who is not a member stays in Registrations');
check(visibleRegistrations([donnaPending, donnaAdded, strangerPending], true, members).length === 2,
  'full: only the member waiter moves, added + non-member rows stay');
check(visibleRegistrations([{ id: 6, person_id: null, name: 'donna bennett', league_id: 5, status: 'pending' }], true, members).length === 0,
  'name fallback matches a member when the registration has no person_id');

// --- overCapWaitingRegs: only full-league rows ---
const waitingRows = [
  { id: 1, league_full: true, league_name: 'Test League' },
  { id: 2, league_full: false, league_name: 'Small League' },
  { id: 3, league_full: true, league_name: 'Test League' },
];
check(overCapWaitingRegs(waitingRows).length === 2, 'two of three waiting rows are over-cap');
check(overCapWaitingRegs(waitingRows).every((r) => r.league_full), 'moved rows are all full-league');
check(overCapWaitingRegs([]).length === 0, 'empty waiting list moves nobody');
check(overCapWaitingRegs(null).length === 0, 'null waiting list moves nobody');

// --- waitingLeagueNamesForMember + waitingMemberCount ---
const moved = [
  { person_id: 32, name: 'Donna Bennett', league_name: 'Test League Night\'s' },
  { person_id: 32, name: 'Donna Bennett', league_name: 'Test League Night\'s' },
  { person_id: 2, name: 'Kari Neal', league_name: 'Small League' },
];
check(waitingLeagueNamesForMember(members[0], moved).join(',') === 'Test League Night\'s',
  'Donna waits for the test league, named once despite two rows');
check(waitingLeagueNamesForMember(members[1], moved).length === 0, 'Alan waits for nothing');
check(waitingLeagueNamesForMember({ id: 9, person_id: null, name: 'donna bennett' }, moved).join(',') === 'Test League Night\'s',
  'name fallback tags a member whose person_id is missing');
check(waitingMemberCount(members, moved) === 2, 'two distinct members wait (Donna + Kari), not three rows');
check(waitingMemberCount(members, []) === 0, 'nobody waits when nothing moved');
check(waitingMemberCount([], moved) === 0, 'no members means no waiters');
check(isMemberPerson({ person_id: 32, name: 'Donna Bennett' }, members), 'person_id match is a member');
check(isMemberPerson({ person_id: null, name: 'DONNA BENNETT' }, members), 'name match is case-insensitive');
check(!isMemberPerson({ person_id: 99, name: 'No Member' }, members), 'unknown person is not a member');

// --- membersBadgeHtml: triangle + count, nothing when clear ---
check(membersBadgeHtml(0) === '', 'no badge at all when nobody waits on Members');
check(membersBadgeHtml(null) === '', 'no badge for a null count');
const oneMember = membersBadgeHtml(1);
check(oneMember.includes('⚠'), 'Members badge carries the warning triangle');
check(oneMember.includes('1 waiting'), 'singular count: "1 waiting"');
check(oneMember.includes('id="members-waiting-badge"'), 'Members badge carries its own id');
check(oneMember.includes('class="regs-badge"'), 'Members badge reuses the red badge style');
check(oneMember.includes('Edit form'), 'Members badge says where to decide them');
check(membersBadgeHtml(2).includes('⚠ 2 waiting'), 'plural count: "⚠ 2 waiting"');

// --- adminStripeClasses: the whole state matrix ---
const plain = adminStripeClasses({ registrationOpen: true, regsVisibleWaiting: 0, membersWaiting: 0 });
check(plain.registration === '' && plain.registrations === '' && plain.members === '',
  'open, nobody waiting anywhere: all three sections plain');
const regsWaits = adminStripeClasses({ registrationOpen: true, regsVisibleWaiting: 1, membersWaiting: 0 });
check(regsWaits.registrations === 'stripe-red', 'open + someone waits in Registrations: red-white there');
check(regsWaits.registration === '' && regsWaits.members === '', 'open + Registrations waits: the other two stay plain');
const membersWaits = adminStripeClasses({ registrationOpen: true, regsVisibleWaiting: 0, membersWaiting: 1 });
check(membersWaits.members === 'stripe-red', 'open + over-cap waiter on Members: red-white there');
check(membersWaits.registration === '' && membersWaits.registrations === '',
  'open + Members waits only: Registrations is plain (its waiter moved)');
const liveCase = adminStripeClasses({ registrationOpen: true, regsVisibleWaiting: 0, membersWaiting: 1 });
check(JSON.stringify(liveCase) === JSON.stringify({ registration: '', registrations: '', members: 'stripe-red' }),
  'live case (league 5 full at 36/36 — full, not over — registration open, Donna waiting): only Members is striped');
const overLimitOpen = adminStripeClasses({ registrationOpen: true, regsVisibleWaiting: 0, membersWaiting: 0, overLimit: true });
check(overLimitOpen.registration === 'stripe-red', 'open but over the limit: the Registration switch gets the red-white frame');
check(overLimitOpen.registrations === '' && overLimitOpen.members === '', 'open + over limit: the other two stay plain');
const overLimitClosed = adminStripeClasses({ registrationOpen: false, regsVisibleWaiting: 0, membersWaiting: 0, overLimit: true });
check(overLimitClosed.registration === 'stripe-red', 'closed and over the limit: Registration stays red-white');
const overLimitClear = adminStripeClasses({ registrationOpen: true, regsVisibleWaiting: 0, membersWaiting: 0, overLimit: false });
check(overLimitClear.registration === '' && overLimitClear.registrations === '' && overLimitClear.members === '',
  'open and not over the limit: all three sections plain');
const closedWaits = adminStripeClasses({ registrationOpen: false, regsVisibleWaiting: 1, membersWaiting: 1 });
check(closedWaits.registration === 'stripe-red', 'closed: the Registration switch gets the red-white frame');
check(closedWaits.registrations === 'stripe-yellow', 'closed + someone waits in Registrations: yellow-white there');
check(closedWaits.members === 'stripe-red', 'closed + Members waits: Members stays red-white');
const closedClear = adminStripeClasses({ registrationOpen: false, regsVisibleWaiting: 0, membersWaiting: 0 });
check(closedClear.registration === 'stripe-red' && closedClear.registrations === 'stripe-yellow' && closedClear.members === '',
  'closed and nobody waiting anywhere: Registration red, Registrations yellow, Members plain');

// --- updateMembersBadge + setSectionStripe: badge/class-only DOM patches ---
const realDocument = global.document;
function withDocument(stub, fn) {
  global.document = stub;
  try { fn(); } finally { global.document = realDocument; }
}
function makeHeadStub() {
  // inserted keeps the latest insert (older single-insert assertions); the
  // list keeps every insert — the tick now inserts the waiting badge AND
  // the total badge into the same header.
  const calls = { inserted: null, insertPos: null, insertedList: [] };
  const chev = { insertAdjacentHTML(pos, html) { calls.inserted = html; calls.insertPos = pos; calls.insertedList.push(html); } };
  return {
    calls,
    head: {
      querySelector(sel) { return sel === '.chev' ? chev : null; },
      insertAdjacentHTML(pos, html) { calls.inserted = html; calls.insertPos = pos; calls.insertedList.push(html); },
    },
  };
}
function makeBadgeStub({ badgePresent = true } = {}) {
  const calls = { outerHtml: null, removed: false };
  const badge = { remove() { calls.removed = true; } };
  Object.defineProperty(badge, 'outerHTML', { set(v) { calls.outerHtml = v; }, get() { return ''; } });
  return { calls, badge: badgePresent ? badge : null };
}
function makeSectionStub() {
  const classes = new Set(['admin-section']);
  return {
    classes,
    el: {
      classList: {
        add(c) { classes.add(c); },
        remove(...cs) { cs.forEach((c) => classes.delete(c)); },
        has(c) { return classes.has(c); },
      },
    },
  };
}
{
  const { calls, badge } = makeBadgeStub({ badgePresent: true });
  const { head } = makeHeadStub();
  withDocument({ querySelector: () => head, getElementById: () => badge }, () => updateMembersBadge(2));
  check(calls.outerHtml && calls.outerHtml.includes('⚠ 2 waiting'), 'existing Members badge is replaced in place');
  check(calls.outerHtml && calls.outerHtml.includes('id="members-waiting-badge"'), 'replacement keeps the Members badge id');
  check(!calls.removed, 'replace does not remove the badge');
}
{
  const { calls, badge } = makeBadgeStub({ badgePresent: true });
  const { head } = makeHeadStub();
  withDocument({ querySelector: () => head, getElementById: () => badge }, () => updateMembersBadge(0));
  check(calls.removed, 'Members badge is removed once nobody waits there');
}
{
  const { calls } = makeBadgeStub({ badgePresent: false });
  const headStub = makeHeadStub();
  withDocument({ querySelector: () => headStub.head, getElementById: () => null }, () => updateMembersBadge(1));
  check(headStub.calls.inserted && headStub.calls.inserted.includes('⚠ 1 waiting'), 'Members badge is inserted when a first waiter moves there');
  check(headStub.calls.insertPos === 'beforebegin', 'insert goes right before the chevron');
}
{
  const { el, classes } = makeSectionStub();
  withDocument({ querySelector: () => el, getElementById: () => null }, () => setSectionStripe('members', 'stripe-red'));
  check(classes.has('stripe-red'), 'setSectionStripe adds the frame class');
  withDocument({ querySelector: () => el, getElementById: () => null }, () => setSectionStripe('members', 'stripe-yellow'));
  check(classes.has('stripe-yellow') && !classes.has('stripe-red'), 'switching frames drops the old one');
  withDocument({ querySelector: () => el, getElementById: () => null }, () => setSectionStripe('members', ''));
  check(!classes.has('stripe-red') && !classes.has('stripe-yellow'), 'empty class clears the frame');
  let threw = null;
  withDocument({ querySelector: () => null, getElementById: () => null }, () => { try { setSectionStripe('members', 'stripe-red'); } catch (e) { threw = e; } });
  check(!threw, 'missing section does not throw');
}

// --- updateAdminAlertStates: the tick's workhorse, end to end on stubs ---
{
  const regsHead = makeHeadStub();
  const memHead = makeHeadStub();
  const regsBadge = makeBadgeStub({ badgePresent: true });
  const memBadge = makeBadgeStub({ badgePresent: false });
  const secReg = makeSectionStub();
  const secRegs = makeSectionStub();
  const secMem = makeSectionStub();
  const doc = {
    querySelector(sel) {
      if (sel === '.admin-section.sec-registrations > button.head') return regsHead.head;
      if (sel === '.admin-section.sec-members > button.head') return memHead.head;
      if (sel === '.admin-section.sec-registration') return secReg.el;
      if (sel === '.admin-section.sec-registrations') return secRegs.el;
      if (sel === '.admin-section.sec-members') return secMem.el;
      return null;
    },
    getElementById(id) {
      if (id === 'regs-waiting-badge') return regsBadge.badge;
      if (id === 'members-waiting-badge') return memBadge.badge;
      return null;
    },
  };
  const league = { id: 5, name: 'Test League', max_players: 36 };
  const roster = Array.from({ length: 36 }, (_, i) => ({ person_id: 100 + i }));
  const regs = [{ id: 1, person_id: 32, name: 'Donna Bennett', status: 'pending' }];
  const waiting = [{ id: 1, person_id: 32, name: 'Donna Bennett', league_name: 'Test League', league_full: true, status: 'pending' }];
  withDocument(doc, () => updateAdminAlertStates({
    registrations: regs, roster, waiting, members,
    league, leagueDetail: { registrationOpen: true },
  }));
  check(regsBadge.calls.removed, 'live case: the Registrations badge is removed (its waiter moved)');
  check(memHead.calls.insertedList.some((h) => h.includes('⚠ 1 waiting')),
    'live case: the Members badge lights up with the moved waiter');
  check(memHead.calls.insertedList.some((h) => h.includes('3 members')),
    'live case: the Members total badge lands alongside the waiting badge');
  check(regsHead.calls.insertedList.some((h) => h.includes('1 sign-up')),
    'live case: the Registrations total badge lands even though its waiting badge was removed');
  check(!secReg.classes.has('stripe-red'), 'live case: Registration stays plain while open');
  check(!secRegs.classes.has('stripe-red') && !secRegs.classes.has('stripe-yellow'),
    'live case: Registrations is plain once its waiter moved');
  check(secMem.classes.has('stripe-red'), 'live case: Members gets the red-white frame');
  // Same state, registration closed by hand: Registration goes red,
  // Registrations goes yellow, Members stays red.
  withDocument(doc, () => updateAdminAlertStates({
    registrations: regs, roster, waiting, members,
    league, leagueDetail: { registrationOpen: false },
  }));
  check(secReg.classes.has('stripe-red'), 'closed: the Registration switch gets the red-white frame');
  check(secRegs.classes.has('stripe-yellow'), 'closed: Registrations goes yellow-white');
  check(secMem.classes.has('stripe-red'), 'closed: Members keeps the red-white frame');
  // Same state, roster over the limit (37/36) with registration open:
  // the green tab warns with the red-white frame.
  const overRoster = Array.from({ length: 37 }, (_, i) => ({ person_id: 100 + i }));
  withDocument(doc, () => updateAdminAlertStates({
    registrations: regs, roster: overRoster, waiting, members,
    league, leagueDetail: { registrationOpen: true },
  }));
  check(secReg.classes.has('stripe-red'), 'over the limit + open: the Registration switch gets the red-white frame');
  check(secMem.classes.has('stripe-red'), 'over the limit + open: Members keeps the red-white frame');
  check(!secRegs.classes.has('stripe-red') && !secRegs.classes.has('stripe-yellow'),
    'over the limit + open: Registrations stays plain once its waiter moved');
}

// --- Static pins: the render wires the new states ---
check(appJs.includes("api('/api/admin/registrations/waiting')"), 'renderAdminBody fetches the cross-league waiting list');
check(appJs.includes('Waiting for ${esc(wl.join'), 'member rows carry a "Waiting for {league}" tag');
check(appJs.includes('membersBadgeHtml(membersWaitingN) + membersNewBadgeHtml(alerts.newMembers) + membersTotalBadgeHtml(members.length), stripes.members'), 'Members section gets the waiting badge, the new-member badge, the total-members badge, and the stripe class');
check(appJs.includes("section('registration', 'Registration', 'Open or close league sign-ups.', regHtml, '', stripes.registration)"),
  'Registration section gets its stripe class from adminStripeClasses');
check(appJs.includes('overLimit: league ? roster.length > (league.max_players || 36) : false'),
  'render passes the over-limit state into adminStripeClasses');
check(appJs.includes('overLimit: !!league && (roster || []).length > (league.max_players || 36)'),
  'the 30-second tick passes the over-limit state into adminStripeClasses');
check(appJs.includes("section('registrations', 'Registrations', 'People who signed up: confirm them, waive a fee, or add them to a league.', regsHtml, regsBadgeHtml(regsWaiting) + regsTotalBadgeHtml(registrations.length), stripes.registrations)"),
  'Registrations section gets its stripe class from adminStripeClasses, with the total sign-ups badge alongside the waiting badge');
check(appJs.includes('Sign-ups for this league are waiting on the Members tab'),
  'empty Registrations list says where the waiters went when the league is full');
check(appJs.includes('updateAdminAlertStates({'), '30-second tick refreshes badges + stripes through updateAdminAlertStates');
check(appJs.includes('waitingLeagueNamesForMember(m, movedRegs)'), 'member rows are tagged from the moved waiters');
check(css.includes('.admin-section.stripe-red'), 'styles.css has the red-white frame rule');
check(css.includes('.admin-section.stripe-yellow'), 'styles.css has the yellow-white frame rule');
check(css.includes('repeating-linear-gradient(45deg, #d92b2b 0 12px, #ffffff 12px 24px)'), 'red frame is red-and-white');
check(css.includes('repeating-linear-gradient(45deg, #f0b429 0 12px, #ffffff 12px 24px)'), 'yellow frame is yellow-and-white');
check(css.includes('.waiting-tag'), 'styles.css has the waiting-tag rule');
check(/\.waiting-tag \{[^}]*color: #d92b2b/.test(css), 'waiting tag is red');
const peopleJs = fs.readFileSync(require.resolve('../server/routes/people.js'), 'utf8');
const alertsJs = fs.readFileSync(require.resolve('../server/lib/alerts.js'), 'utf8');
check(peopleJs.includes("router.get('/admin/registrations/waiting'"), 'waiting endpoint exists');
check(peopleJs.includes('getWaitingRows(pool)'), 'waiting endpoint delegates to the shared waiting query — one source of truth with the alerts dot');
check(alertsJs.includes('league_full: r.roster_count >= r.max_players'), 'the shared query attaches the full flag per row');
check(alertsJs.includes('NOT EXISTS (SELECT 1 FROM player_leagues pl'), 'the shared query excludes waiters already on the roster');
check(!appJs.includes("leagueFull ? 'league-full' : ''"), 'the old full-league striped class is gone from the render');

// --- Server: the waiting endpoint, live recompute ---------------------------
// In-memory state: league 5 is 36/36 (full), league 6 is 2/4, league 8 is
// deleted. Donna waits on league 5; Kari waits on league 6; one rostered
// person has a stale pending sign-up on league 5; one sign-up is added;
// one waits on the deleted league; one waiter is not a member.
const leaguesDb = new Map([
  [5, { id: 5, name: 'Test League', max_players: 36, deleted_at: null }],
  [6, { id: 6, name: 'Small League', max_players: 4, deleted_at: null }],
  [8, { id: 8, name: 'Deleted League', max_players: 36, deleted_at: '2026-12-01T00:00:00.000Z' }],
]);
const playerLeaguesDb = [];
for (let i = 0; i < 36; i++) playerLeaguesDb.push({ person_id: 100 + i, league_id: 5, fee_waived: false });
playerLeaguesDb.push({ person_id: 3, league_id: 6, fee_waived: false });
playerLeaguesDb.push({ person_id: 5, league_id: 6, fee_waived: false });
const registrationsDb = [
  { id: 1, person_id: 32, name: 'Donna Bennett', league_id: 5, dupr_id: null, dupr_rating: 2.5, membership_type: 'member', email: 'donna@example.com', phone: '2295550100', self_rated: true, status: 'pending', fee_waived: false, created_at: '2026-12-02T10:00:00.000Z' },
  { id: 2, person_id: 2, name: 'Kari Neal', league_id: 6, dupr_id: 'MEDK5G', dupr_rating: 3.9, membership_type: 'member', email: 'kari@example.com', phone: '2295550101', self_rated: false, status: 'confirmed', fee_waived: false, created_at: '2026-12-02T10:01:00.000Z' },
  { id: 3, person_id: 100, name: 'Rostered Ray', league_id: 5, dupr_id: null, dupr_rating: 3.0, membership_type: 'member', email: 'ray@example.com', phone: '2295550102', self_rated: true, status: 'pending', fee_waived: false, created_at: '2026-12-02T10:02:00.000Z' },
  { id: 4, person_id: 101, name: 'Added Amy', league_id: 5, dupr_id: null, dupr_rating: 3.0, membership_type: 'member', email: 'amy@example.com', phone: '2295550103', self_rated: true, status: 'added', fee_waived: false, created_at: '2026-12-02T10:03:00.000Z' },
  { id: 5, person_id: 4, name: 'Deleted Dan', league_id: 8, dupr_id: null, dupr_rating: 3.0, membership_type: 'member', email: 'dan@example.com', phone: '2295550104', self_rated: true, status: 'pending', fee_waived: false, created_at: '2026-12-02T10:04:00.000Z' },
  { id: 6, person_id: 99, name: 'No Member', league_id: 5, dupr_id: null, dupr_rating: 3.0, membership_type: 'member', email: 'nomem@example.com', phone: '2295550105', self_rated: true, status: 'pending', fee_waived: false, created_at: '2026-12-02T10:05:00.000Z' },
];
function norm(text) {
  return String(text).replace(/\s+/g, ' ').trim();
}
const pool = {
  async query(text, params = []) {
    const sql = norm(text);
    if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') return { rows: [], rowCount: 0 };
    if (sql.startsWith('SELECT r.*, l.name AS league_name')) {
      const rows = registrationsDb
        .filter((r) => (r.status === 'pending' || r.status === 'confirmed'))
        .filter((r) => {
          const l = leaguesDb.get(r.league_id);
          return l && !l.deleted_at;
        })
        .filter((r) => !playerLeaguesDb.some((x) => x.league_id === r.league_id && x.person_id === r.person_id))
        .map((r) => {
          const l = leaguesDb.get(r.league_id);
          const rosterCount = playerLeaguesDb.filter((x) => x.league_id === r.league_id).length;
          return { ...r, league_name: l.name, max_players: l.max_players, roster_count: rosterCount };
        });
      return { rows, rowCount: rows.length };
    }
    if (sql === 'DELETE FROM player_leagues WHERE league_id = $1 AND person_id = $2') {
      const i = playerLeaguesDb.findIndex((x) => x.league_id === +params[0] && x.person_id === +params[1]);
      if (i >= 0) playerLeaguesDb.splice(i, 1);
      return { rows: [], rowCount: 1 };
    }
    throw new Error('unhandled SQL in stub pool: ' + sql);
  },
  async connect() {
    return { query: (t, p) => pool.query(t, p), release: () => {} };
  },
};
const dbPath = require.resolve('../server/db');
require.cache[dbPath] = { exports: { pool } };
const authPath = require.resolve('../server/lib/auth');
const realAuth = require(authPath);
require.cache[authPath] = {
  exports: {
    ...realAuth,
    requireAdmin: (req, res, next) => next(),
    isAdmin: async () => true,
  },
};
const app = express();
app.use(express.json());
app.use('/api', require('../server/routes/api'));
app.use('/api', require('../server/routes/people'));

let server;
async function req(method, path, body) {
  const res = await fetch(`http://127.0.0.1:${server.address().port}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, body: data };
}

(async () => {
  server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.on('listening', r));

  // --- waiting endpoint: only true waiters, with the full flag --------------
  let r = await req('GET', '/api/admin/registrations/waiting');
  check(r.status === 200, 'waiting endpoint is 200, got ' + r.status + ' ' + JSON.stringify(r.body));
  const waiting = r.body.waiting || [];
  check(waiting.length === 3, 'three true waiters, got ' + waiting.length + ' ' + JSON.stringify(waiting.map((x) => x.name)));
  const donna = waiting.find((x) => x.name === 'Donna Bennett');
  check(!!donna, 'Donna Bennett is waiting');
  check(donna.league_full === true, 'Donna waits on a full league (36/36)');
  check(donna.league_name === 'Test League', 'Donna waits for the Test League');
  const kari = waiting.find((x) => x.name === 'Kari Neal');
  check(!!kari, 'Kari Neal is waiting');
  check(kari.league_full === false, 'Kari waits on a non-full league (2/4)');
  check(kari.league_name === 'Small League', 'Kari waits for the Small League');
  const noMember = waiting.find((x) => x.name === 'No Member');
  check(!!noMember, 'a waiter with no member record is still returned (the client decides where to show them)');
  check(noMember.league_full === true, 'the non-member waiter is also over-cap');
  check(!waiting.find((x) => x.name === 'Rostered Ray'), 'a pending sign-up for someone already on the roster is not waiting');
  check(!waiting.find((x) => x.name === 'Added Amy'), 'an added sign-up is not waiting');
  check(!waiting.find((x) => x.name === 'Deleted Dan'), 'a sign-up on a deleted league is not waiting');

  // --- moves back: a spot opens and Donna is no longer over-cap ------------
  r = await req('DELETE', '/api/admin/leagues/5/players/100');
  check(r.status === 200, 'roster remove is 200, got ' + r.status + ' ' + JSON.stringify(r.body));
  r = await req('GET', '/api/admin/registrations/waiting');
  const donnaAfter = (r.body.waiting || []).find((x) => x.name === 'Donna Bennett');
  check(!!donnaAfter, 'Donna is still waiting after a spot opens');
  check(donnaAfter.league_full === false, 'Donna is no longer over-cap once the roster drops to 35/36');
  // And the client filter shows her in Registrations again.
  check(visibleRegistrations([{ id: 1, person_id: 32, name: 'Donna Bennett', status: 'pending' }], false, members).length === 1,
    'client filter lists her in Registrations again once the league is not full');

  server.close();
  console.log(`\nAll registration-stripes tests passed (${count} assertions).`);
  process.exit(0);
})().catch((e) => {
  console.error(e);
  try { server.close(); } catch { /* already closed */ }
  process.exit(1);
});
