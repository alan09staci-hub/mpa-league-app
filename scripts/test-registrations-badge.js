// Admin → Registrations — red warning triangle on the section header (2026-11-30).
//
// Alan pointed at the pink Registrations header and asked for a red
// warning triangle letting him know someone has joined the league. The
// badge shows only when sign-ups are waiting for him — registrations
// with status 'pending' or 'confirmed' (signed up but not yet added to
// the roster). 'added' rows never count: they are already on the roster.
// Count 0 renders no badge at all.
//
// The badge is computed from the registrations renderAdminBody already
// fetches for the section — no extra endpoint, no server change. It
// renders with the section on every Admin body re-render (including
// after Confirm / Add to league / Waive / Delete via refreshAdminBody),
// and the 30-second Admin tick refreshes just the badge element, so a
// new sign-up landing while Alan sits on the Admin page lights the
// triangle up without a refresh — without resetting scroll, collapsing
// open sections, or rebuilding the Admin body.
// Run: node scripts/test-registrations-badge.js
const assert = require('assert');
const fs = require('fs');

let count = 0;
function check(cond, label) {
  count++;
  assert.ok(cond, label);
}

const appJs = fs.readFileSync(require.resolve('../public/app.js'), 'utf8');
const css = fs.readFileSync(require.resolve('../public/styles.css'), 'utf8');

// --- Extract the real helpers and run them ---
const blockSrc = appJs.match(/\/\/ ---------- Registrations waiting badge ----------[\s\S]*?\/\/ ---------- \/Registrations waiting badge ----------/);
assert.ok(blockSrc, 'Registrations waiting badge block must exist in public/app.js');
const updaterSrc = appJs.match(/function updateRegsBadge\(registrations\) \{[\s\S]*?\n\}/);
assert.ok(updaterSrc, 'updateRegsBadge must exist in public/app.js');
const fns = eval(`(function () { ${blockSrc[0]}\n${updaterSrc[0]}\n; return { waitingRegistrations, regsBadgeHtml, updateRegsBadge }; })()`);
const { waitingRegistrations, regsBadgeHtml, updateRegsBadge } = fns;
check(typeof waitingRegistrations === 'function', 'waitingRegistrations is a function');
check(typeof regsBadgeHtml === 'function', 'regsBadgeHtml is a function');
check(typeof updateRegsBadge === 'function', 'updateRegsBadge is a function');

// --- waitingRegistrations: only pending + confirmed count ---
check(waitingRegistrations([]).length === 0, 'empty list waits for nobody');
check(waitingRegistrations(null).length === 0, 'null waits for nobody');
check(waitingRegistrations(undefined).length === 0, 'undefined waits for nobody');
const mixed = [
  { name: 'A', status: 'pending' },
  { name: 'B', status: 'confirmed' },
  { name: 'C', status: 'added' },
  { name: 'D', status: 'pending' },
  { name: 'E', status: 'added' },
];
const waiting = waitingRegistrations(mixed);
check(waiting.length === 3, 'pending + confirmed count, added excluded (3 of 5)');
check(waiting.map((r) => r.name).join(',') === 'A,B,D', 'waiting rows are the pending/confirmed ones, in order');
check(waitingRegistrations([{ status: 'added' }]).length === 0, 'all added means nobody waiting');
check(waitingRegistrations([{ status: 'confirmed' }]).length === 1, 'a single confirmed row waits');
check(waitingRegistrations([{ status: 'weird' }]).length === 0, 'an unknown status never counts as waiting');

// --- regsBadgeHtml: triangle + count, nothing when clear ---
check(regsBadgeHtml([]) === '', 'no badge at all when nobody is waiting');
check(regsBadgeHtml(null) === '', 'no badge for null registrations');
check(regsBadgeHtml([{ status: 'added' }]) === '', 'no badge when every registration is added');
const one = regsBadgeHtml([{ status: 'pending' }]);
check(one.includes('⚠'), 'badge carries the warning triangle');
check(one.includes('1 waiting'), 'singular count: "1 waiting"');
check(!one.includes('1 waitings'), 'singular has no plural s');
check(one.includes('id="regs-waiting-badge"'), 'badge element carries the regs-waiting-badge id');
check(one.includes('class="regs-badge"'), 'badge element carries the regs-badge class');
check(one.includes('1 sign-up waiting'), 'title explains the count for one sign-up');
const three = regsBadgeHtml(mixed);
check(three.includes('⚠ 3 waiting'), 'plural count: "⚠ 3 waiting"');
check(three.includes('3 sign-ups waiting'), 'title explains the count for several sign-ups');
check(three.includes('confirm or add them to the league'), 'title says what Alan should do');

// --- updateRegsBadge: badge-only update, with a stubbed document ---
function makeStubs({ headPresent = true, badgePresent = true } = {}) {
  const calls = { outerHtml: null, removed: false, inserted: null, insertPos: null };
  const chev = {
    insertAdjacentHTML(pos, html) { calls.inserted = html; calls.insertPos = pos; },
  };
  const badge = {
    remove() { calls.removed = true; },
  };
  Object.defineProperty(badge, 'outerHTML', {
    set(v) { calls.outerHtml = v; },
    get() { return ''; },
  });
  const head = headPresent ? {
    querySelector(sel) { return sel === '.chev' ? chev : null; },
    insertAdjacentHTML(pos, html) { calls.inserted = html; calls.insertPos = pos; },
  } : null;
  const documentStub = {
    querySelector() { return head; },
    getElementById() { return badgePresent ? badge : null; },
  };
  return { calls, documentStub };
}
const realDocument = global.document;
function withDocument(stub, fn) {
  global.document = stub;
  try { fn(); } finally { global.document = realDocument; }
}

// Badge exists, still waiting: replaced in place with the fresh count.
{
  const { calls, documentStub } = makeStubs({ badgePresent: true });
  withDocument(documentStub, () => updateRegsBadge([{ status: 'pending' }, { status: 'confirmed' }]));
  check(calls.outerHtml && calls.outerHtml.includes('⚠ 2 waiting'), 'existing badge is replaced in place with the fresh count');
  check(calls.outerHtml && calls.outerHtml.includes('id="regs-waiting-badge"'), 'replacement badge keeps the id');
  check(!calls.removed && !calls.inserted, 'replace does not remove or insert a second badge');
}
// Badge exists, list cleared: removed, nothing left behind.
{
  const { calls, documentStub } = makeStubs({ badgePresent: true });
  withDocument(documentStub, () => updateRegsBadge([{ status: 'added' }]));
  check(calls.removed, 'badge is removed once nobody is waiting');
  check(!calls.outerHtml && !calls.inserted, 'removal adds no replacement badge');
}
// No badge yet, someone waiting: inserted before the chevron.
{
  const { calls, documentStub } = makeStubs({ badgePresent: false });
  withDocument(documentStub, () => updateRegsBadge([{ status: 'pending' }]));
  check(calls.inserted && calls.inserted.includes('⚠ 1 waiting'), 'badge is inserted when a first sign-up waits');
  check(calls.insertPos === 'beforebegin', 'insert goes right before the chevron');
}
// No badge, nobody waiting: nothing happens.
{
  const { calls, documentStub } = makeStubs({ badgePresent: false });
  withDocument(documentStub, () => updateRegsBadge([]));
  check(!calls.inserted && !calls.outerHtml && !calls.removed, 'no badge, nobody waiting: no DOM change');
}
// Admin page not rendered: no header, no throw, no DOM calls.
{
  const { calls, documentStub } = makeStubs({ headPresent: false });
  let threw = null;
  withDocument(documentStub, () => { try { updateRegsBadge([{ status: 'pending' }]); } catch (e) { threw = e; } });
  check(!threw, 'missing header does not throw');
  check(!calls.inserted && !calls.outerHtml && !calls.removed, 'missing header means no DOM change');
}

// --- Static pins: the header carries the badge ---
const sectionSrc = appJs.match(/function section\(key, title, desc, innerHtml[^)]*\) \{[\s\S]*?\n\}/);
assert.ok(sectionSrc, 'section() helper must exist in public/app.js');
check(sectionSrc[0].includes('badgeHtml = '), 'section() takes an optional badgeHtml parameter');
check(sectionSrc[0].includes('${badgeHtml}'), 'section() renders the badge inside the header button');
check(sectionSrc[0].indexOf('${badgeHtml}') < sectionSrc[0].indexOf('<span class="chev">'),
  'badge sits in the header before the chevron');
check(sectionSrc[0].includes('<span class="t">${title}</span>'), 'title rendering unchanged');
check(sectionSrc[0].includes("'Registrations'") === false, 'section() itself stays generic (no hardcoded section)');

const bodyStart = appJs.indexOf('async function renderAdminBody');
const fetchIdx = appJs.indexOf("api(`/api/admin/leagues/${league.id}/registrations`)");
check(bodyStart !== -1 && fetchIdx > bodyStart, 'renderAdminBody fetches the registrations');
check(appJs.includes('let regsWaiting = [];'), 'renderAdminBody declares regsWaiting');
check(appJs.indexOf('regsWaiting = visibleRegs;') > fetchIdx,
  'renderAdminBody keeps the VISIBLE registrations for the badge — over-cap waiters moved to Members never count here');
check(appJs.includes("section('registrations', 'Registrations', 'People who signed up: confirm them, waive a fee, or add them to a league.', regsHtml, regsBadgeHtml(regsWaiting) + regsTotalBadgeHtml(registrations.length), stripes.registrations)"),
  'Registrations section passes the badge from the fetched registrations, title and description unchanged (stripe class now comes from adminStripeClasses, Dec 2026); the total sign-ups badge rides alongside');

// --- Static pins: updateRegsBadge touches only the badge ---
check(!updaterSrc[0].includes('renderAdminBody'), 'updateRegsBadge never re-renders the Admin body');
check(!updaterSrc[0].includes('renderAdmin('), 'updateRegsBadge never calls renderAdmin()');
check(!updaterSrc[0].includes('scrollTo'), 'updateRegsBadge never touches scroll position');
check(updaterSrc[0].includes("getElementById('regs-waiting-badge')"), 'updateRegsBadge finds the badge by id');
check(updaterSrc[0].includes("querySelector('.admin-section.sec-registrations > button.head')"),
  'updateRegsBadge finds the Registrations header');

// --- Static pins: the 30-second tick refreshes the badge ---
// Five intervals share the refreshTimer shape (game day, RR, rotating,
// bracket, Admin) — pick the Admin one, the one that fetches activity.
const tickBlocks = [...appJs.matchAll(/refreshTimer = setInterval\(async \(\) => \{([\s\S]*?)\n  \}, 30000\)/g)];
const tickSrc = tickBlocks.map((m) => m[0]).find((b) => b.includes("api('/api/admin/activity')"));
assert.ok(tickSrc, '30-second Admin refresh tick must exist in public/app.js');
const tick = tickSrc;
check(tick.includes("api(`/api/admin/leagues/${league.id}/registrations`)"),
  'tick re-fetches the registrations for the current league');
check(tick.includes('updateAdminAlertStates({'), 'tick updates the alert states (badges + stripes) with the fresh data');
check(tick.includes("api('/api/admin/registrations/waiting')"), 'tick re-fetches the cross-league waiting list for the Members badge');
check(appJs.includes('updateRegsBadge(visibleRegs)'), 'the alert update passes the FILTERED registrations to the badge — moved waiters never re-light it');
check(tick.includes("api('/api/admin/activity')"), 'tick still refreshes the activity list');
check(!tick.includes('if (!wrap) return;'), 'tick no longer bails out before the badge refresh when the activity section is closed');
check(tick.includes('if (league) {'), 'badge refresh is guarded on a league being selected');

// --- Static pins: styles ---
check(css.includes('.regs-badge'), 'styles.css has a .regs-badge rule');
check(/\.regs-badge \{[^}]*color: #d92b2b/.test(css), 'badge is red (#d92b2b)');
check(/\.regs-badge \{[^}]*font-weight: 800/.test(css), 'badge is bold');
check(css.includes(".admin-section.sec-registrations > button.head { background: #f7c6dd; color: var(--black); }"),
  'Registrations header keeps its pink styling');

console.log(`\nAll registrations-badge tests passed (${count} assertions).`);
process.exit(0);
