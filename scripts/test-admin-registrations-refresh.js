// Admin → Registrations — clicking a row button reset the page (2026-11-29).
//
// Alan reported "the page always resets when i hit any buttons here" on
// Admin → Registrations: after every Confirm / Add to league / Waive /
// Delete click he landed back at the top of the page and had to scroll
// down and find his place again. Cause: the four row handlers each called
// renderAdmin() after the POST, and renderAdmin() rebuilds the whole page
// via app.innerHTML = ..., which throws window scroll back to the top.
// The open-section state survived (module-level adminSections), so the
// section stayed open — only the scroll position was lost. The 30-second
// activity timer was not the cause (it only re-renders the activity list).
//
// The fix: the four handlers call refreshAdminBody(leagues, league, me)
// instead — a body-only re-render that records window.scrollY first and
// restores it after. renderAdminBody re-fetches the registrations, so the
// list still shows the new status. Toasts, the Delete confirm(), and what
// each button does to the data are unchanged. Scope is the four
// Registrations row buttons only: the edit-league save and the
// registration-open toggle still call renderAdmin().
// Run: node scripts/test-admin-registrations-refresh.js
const assert = require('assert');
const fs = require('fs');

let count = 0;
function check(cond, label) {
  count++;
  assert.ok(cond, label);
}

const appJs = fs.readFileSync(require.resolve('../public/app.js'), 'utf8');

// --- The helper exists and restores scroll ---
const helperSrc = appJs.match(/async function refreshAdminBody\(leagues, league, me\) \{[\s\S]*?\n\}/);
assert.ok(helperSrc, 'refreshAdminBody helper must exist in public/app.js');
check(helperSrc[0].includes('const y = window.scrollY;'), 'helper records window.scrollY before re-rendering');
check(helperSrc[0].includes('await renderAdminBody(leagues, league, me);'), 'helper re-renders the Admin body');
check(helperSrc[0].includes('window.scrollTo(0, y);'), 'helper restores the recorded scroll position after');

// Run the real helper with stubbed window + renderAdminBody.
const windowStub = {
  scrollY: 1234,
  scrollToCalls: [],
  scrollTo(x, y) { windowStub.scrollToCalls.push([x, y]); },
};
const window = windowStub; // eslint-disable-line no-unused-vars
let renderedArgs = null;
const renderAdminBody = async (...args) => {
  renderedArgs = args;
  windowStub.scrollY = 0; // the re-render throws scroll to the top, like the bug did
};
const refreshAdminBody = eval(`(function () { ${helperSrc[0]}\n; return refreshAdminBody; })()`);
check(typeof refreshAdminBody === 'function', 'refreshAdminBody is a function');

(async () => {
  const leagues = [{ id: 5 }];
  const league = { id: 5 };
  const me = { admin: true };
  await refreshAdminBody(leagues, league, me);
  check(Array.isArray(renderedArgs) && renderedArgs[0] === leagues && renderedArgs[1] === league && renderedArgs[2] === me,
    'helper passes (leagues, league, me) through to renderAdminBody');
  check(windowStub.scrollToCalls.length === 1 && windowStub.scrollToCalls[0][0] === 0 && windowStub.scrollToCalls[0][1] === 1234,
    'helper restores scroll to the pre-render position (0, 1234) after the re-render');

  // --- The four Registrations row handlers use the helper, not renderAdmin() ---
  const regsBlock = appJs.match(/\/\/ ---- registrations ----[\s\S]*?\/\/ ---- members \(edit \/ remove\) ----/);
  assert.ok(regsBlock, 'registrations handler block must exist in public/app.js');
  const regs = regsBlock[0];
  check(!regs.includes('renderAdmin()'), 'no Registrations handler calls renderAdmin()');
  check((regs.match(/refreshAdminBody\(leagues, league, me\);/g) || []).length === 4,
    'all four Registrations handlers refresh the Admin body');
  for (const attr of ['data-reg-confirm', 'data-reg-add', 'data-reg-waive', 'data-reg-del']) {
    check(regs.includes(`button[${attr}]`), `handler wired for ${attr}`);
  }

  // --- What each button does to the data is unchanged ---
  check(regs.includes("post(`/api/admin/registrations/${b.dataset.regConfirm}/status`, { status: 'confirmed' })"),
    'Confirm still POSTs status confirmed');
  check(regs.includes("post(`/api/admin/registrations/${b.dataset.regAdd}/status`, { status: 'added' })"),
    'Add to league still POSTs status added');
  check(regs.includes("post(`/api/admin/registrations/${b.dataset.regWaive}/waive`, { feeWaived: b.dataset.waived !== '1' })"),
    'Waive/undo still POSTs the flipped feeWaived');
  check(regs.includes("api(`/api/admin/registrations/${b.dataset.regDel}`, { method: 'DELETE' })"),
    'Delete still issues the DELETE');

  // --- Delete still asks first; toasts unchanged ---
  const delIdx = regs.indexOf('data-reg-del');
  const confirmIdx = regs.indexOf("confirm('Delete this registration?')");
  const delApiIdx = regs.indexOf("api(`/api/admin/registrations/${b.dataset.regDel}`");
  check(confirmIdx !== -1 && confirmIdx > delIdx && confirmIdx < delApiIdx,
    'Delete still asks confirm() before the DELETE');
  for (const t of ["toast('Registration confirmed.');",
    "toast(b.dataset.waived === '1' ? 'Fee waiver removed.' : 'Fee waived.');",
    "toast('Registration deleted.');"]) {
    check(regs.includes(t), `toast unchanged: ${t}`);
  }
  // The reg-add toast changed with the league threshold (Dec 2026): it
  // now says when the add filled the league and closed registration.
  // The plain 'Added to the league.' text survives as the non-full branch.
  check(regs.includes("toast(res.registrationClosed ? 'Added to the league. League is now full — registration closed automatically.' : 'Added to the league.');"),
    'reg-add toast says when the add filled the league');

  // --- renderAdminBody still re-fetches the registrations (fresh status) ---
  const bodyStart = appJs.indexOf('async function renderAdminBody');
  const fetchIdx = appJs.indexOf("api(`/api/admin/leagues/${league.id}/registrations`)");
  const regsHandlersIdx = appJs.indexOf('// ---- registrations ----');
  check(bodyStart !== -1 && fetchIdx > bodyStart && fetchIdx < regsHandlersIdx,
    'renderAdminBody re-fetches the registrations before wiring the handlers');

  // --- Scope: the other Admin handlers still call renderAdmin() ---
  check(appJs.includes("toast('League updated.');\n        renderAdmin();"),
    'edit-league save still calls renderAdmin() (out of scope, untouched)');
  check(appJs.includes("toast(l.registrationOpen ? 'Registration closed.' : 'Registration opened.');\n      renderAdmin();"),
    'registration-open toggle still calls renderAdmin() (out of scope, untouched)');

  console.log(`\nAll admin-registrations-refresh tests passed (${count} assertions).`);
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
