// Admin panels — click once to open, click again to close.
//
// The member Edit form and the player Starting rank / Previous rank
// cards use fixed IDs (me-leagues, me-history, me-first, ... ps-rank,
// pp-rank), so two open panels
// would share those IDs and the second panel's fetches
// (document.getElementById) would update the first panel's elements,
// leaving the second stuck on "Loading…" forever. Alan hit this on
// 2026-12-04: Patti's form was already open when he opened Juan's and
// John's, and both stayed on loading. Only one Admin panel is open at a
// time — a member Edit form, the Add member form, a Starting rank
// card, or a Previous rank card — and each button toggles its own
// panel closed on a second click
// (Alan, 2026-12-04).
//
// Client (public/app.js): closeOtherAdminPanels clears every other
// panel slot (mem-edit-*, p-edit-*, mem-add-slot) and cancels any
// in-flight open (the opening marker). panelToggleClose closes a panel
// that is already open or still loading, and says whether the click
// closed something. The four button handlers call both before opening.
// Run: node scripts/test-member-edit-form.js
const assert = require('assert');
const fs = require('fs');

let count = 0;
function check(cond, label) {
  count++;
  assert.ok(cond, label);
}

const appJs = fs.readFileSync(require.resolve('../public/app.js'), 'utf8');
const block = appJs.match(/\/\/ ---------- Admin panels — one open at a time ----------[\s\S]*?\/\/ ---------- \/Admin panels — one open at a time ----------/);
assert.ok(block, 'Admin panels block must exist in public/app.js');
// panelToggleClose now also forgets the saved Admin place (2026-12-10),
// so the sandbox stubs that helper and counts its calls.
let clearSavedCalls = 0;
const fns = eval(`(function () { function clearSavedAdminPanel() { clearSavedCalls++; } ${block[0]}\n; return { closeOtherAdminPanels, panelToggleClose }; })()`);

function makeSlot(id, html, opening) {
  return { id, innerHTML: html, className: 'edit-slot', dataset: opening ? { opening: '1' } : {} };
}

// --- closeOtherAdminPanels clears every other panel, leaves the given one ---
{
  const realDocument = global.document;
  const patti = makeSlot('mem-edit-57', '<div class="card">Patti form</div>');
  const juan = makeSlot('mem-edit-55', '');
  const john = makeSlot('mem-edit-56', '<div class="card">John form</div>');
  const rankA = makeSlot('p-edit-58', '<div class="card">Rank card</div>');
  const rankB = makeSlot('p-edit-59', '');
  const addSlot = { id: 'mem-add-slot', innerHTML: '<div class="card">Add member form</div>', dataset: {} };
  const slots = [patti, juan, john, rankA, rankB];
  const documentStub = {
    querySelectorAll(sel) {
      if (sel === '.edit-slot[id^="mem-edit-"]') return slots.filter((s) => s.id.startsWith('mem-edit-'));
      if (sel === '.edit-slot[id^="p-edit-"]') return slots.filter((s) => s.id.startsWith('p-edit-'));
      return [];
    },
    getElementById(id) { return id === 'mem-add-slot' ? addSlot : null; },
  };
  try {
    global.document = documentStub;
    // Opening Juan's form closes Patti's and John's, the open rank card,
    // and the Add member form; Juan's own slot is untouched.
    fns.closeOtherAdminPanels(juan);
    check(patti.innerHTML === '', "opening Juan's form closes Patti's open form");
    check(john.innerHTML === '', "opening Juan's form closes John's open form");
    check(rankA.innerHTML === '', "opening Juan's form closes an open rank card");
    check(addSlot.innerHTML === '', "opening Juan's form closes the Add member form");
    check(juan.innerHTML === '', "Juan's own slot is untouched (it was empty before render)");
    check(rankB.innerHTML === '', "an empty rank slot stays empty");
    // Opening markers on closed slots are cancelled too, so an in-flight
    // open never renders into a slot that was just closed.
    patti.innerHTML = '<div class="card">Patti form</div>';
    patti.dataset.opening = '1';
    juan.dataset.opening = '1';
    fns.closeOtherAdminPanels(juan);
    check(patti.innerHTML === '' && !patti.dataset.opening, "closing Patti's slot also cancels her in-flight open");
    check(juan.dataset.opening === '1', "the opening slot's own marker survives");
    // Opening the Add member form closes the member Edit forms and rank cards.
    patti.innerHTML = '<div class="card">Patti form</div>';
    rankA.innerHTML = '<div class="card">Rank card</div>';
    addSlot.innerHTML = '<div class="card">Add member form</div>';
    fns.closeOtherAdminPanels(addSlot);
    check(patti.innerHTML === '', 'opening Add member closes an open member Edit form');
    check(rankA.innerHTML === '', 'opening Add member closes an open rank card');
    check(addSlot.innerHTML !== '', 'the Add member slot itself is untouched');
  } finally {
    global.document = realDocument;
  }
}

// --- panelToggleClose: second click closes, first click opens ---
{
  const open = makeSlot('mem-edit-57', '<div class="card">Patti form</div>');
  check(fns.panelToggleClose(open) === true, 'click on an open panel closes it');
  check(open.innerHTML === '', 'closing empties the slot');
  check(clearSavedCalls === 1, 'closing a panel forgets the saved Admin place');
  const loading = makeSlot('mem-edit-55', '', true);
  check(fns.panelToggleClose(loading) === true, 'click while an open is still loading cancels it');
  check(!loading.dataset.opening, 'cancelling clears the opening marker');
  check(loading.innerHTML === '', 'cancelling leaves the slot empty');
  check(clearSavedCalls === 2, 'cancelling a loading panel also forgets the saved Admin place');
  const closed = makeSlot('mem-edit-56', '');
  check(fns.panelToggleClose(closed) === false, 'click on a closed panel opens it (no close)');
  check(closed.innerHTML === '' && !closed.dataset.opening, 'an opening click leaves the slot untouched');
  check(clearSavedCalls === 2, 'an opening click does not forget the saved place');
}

// --- wiring: the four button handlers toggle before any fetch ---
{
  // Member Edit: toggle + close-others + opening marker all run before
  // the /api/admin/members fetch; the marker is checked after it, so a
  // close during loading never renders; the form renders last.
  const memIdx = appJs.indexOf('button[data-mem-edit]');
  check(memIdx !== -1, 'member Edit buttons are wired');
  const memToggle = appJs.indexOf('if (panelToggleClose(slot)) return;', memIdx);
  const memClose = appJs.indexOf('closeOtherAdminPanels(slot);', memIdx);
  const memMark = appJs.indexOf("slot.dataset.opening = '1';", memIdx);
  const memFetch = appJs.indexOf("api('/api/admin/members')", memIdx);
  const memGuard = appJs.indexOf('if (!slot.dataset.opening) return;', memIdx);
  const memRender = appJs.indexOf('slot.innerHTML = `<div class="card">', memIdx);
  check(memToggle !== -1 && memToggle < memFetch, 'member Edit: toggle check runs before the fetch (closing costs no request)');
  check(memClose !== -1 && memClose < memFetch, 'member Edit: other panels close before the fetch');
  check(memMark !== -1 && memMark < memFetch, 'member Edit: opening marker is set before the fetch');
  check(memGuard !== -1 && memFetch < memGuard && memGuard < memRender, 'member Edit: a close during loading suppresses the render');
  // Add member: toggle + close-others before the form renders.
  const addIdx = appJs.indexOf("getElementById('mem-add-btn')");
  check(addIdx !== -1, 'Add member button is wired');
  const addToggle = appJs.indexOf('if (panelToggleClose(slot)) return;', addIdx);
  const addClose = appJs.indexOf('closeOtherAdminPanels(slot);', addIdx);
  const addRender = appJs.indexOf('slot.innerHTML = `<div class="card">', addIdx);
  check(addToggle !== -1 && addToggle < addRender, 'Add member: toggle check runs before the form renders');
  check(addClose !== -1 && addClose < addRender, 'Add member: other panels close before the form renders');
  check(!appJs.includes("if (slot.innerHTML) { slot.innerHTML = ''; return; }"), 'the old Add member toggle is replaced by the shared helper');
  // Starting rank: same toggle + close-others + opening guard around the
  // roster fetch.
  const rankIdx = appJs.indexOf('button[data-p-startrank]');
  check(rankIdx !== -1, 'Starting rank buttons are wired');
  const rankToggle = appJs.indexOf('if (panelToggleClose(slot)) return;', rankIdx);
  const rankClose = appJs.indexOf('closeOtherAdminPanels(slot);', rankIdx);
  const rankMark = appJs.indexOf("slot.dataset.opening = '1';", rankIdx);
  const rankFetch = appJs.indexOf("api(`/api/leagues/${league.id}/roster`)", rankIdx);
  const rankGuard = appJs.indexOf('if (!slot.dataset.opening) return;', rankIdx);
  const rankRender = appJs.indexOf('slot.innerHTML = `<div class="card">', rankIdx);
  check(rankToggle !== -1 && rankToggle < rankFetch, 'Starting rank: toggle check runs before the fetch (closing costs no request)');
  check(rankClose !== -1 && rankClose < rankFetch, 'Starting rank: other panels close before the fetch');
  check(rankMark !== -1 && rankMark < rankFetch, 'Starting rank: opening marker is set before the fetch');
  check(rankGuard !== -1 && rankFetch < rankGuard && rankGuard < rankRender, 'Starting rank: a close during loading suppresses the render');
  // Previous rank: same toggle + close-others + opening guard around
  // the roster fetch.
  const prevIdx = appJs.indexOf('button[data-p-prevrank]');
  check(prevIdx !== -1, 'Previous rank buttons are wired');
  const prevToggle = appJs.indexOf('if (panelToggleClose(slot)) return;', prevIdx);
  const prevClose = appJs.indexOf('closeOtherAdminPanels(slot);', prevIdx);
  const prevMark = appJs.indexOf("slot.dataset.opening = '1';", prevIdx);
  const prevFetch = appJs.indexOf("api(`/api/leagues/${league.id}/roster`)", prevIdx);
  const prevGuard = appJs.indexOf('if (!slot.dataset.opening) return;', prevIdx);
  const prevRender = appJs.indexOf('slot.innerHTML = `<div class="card">', prevIdx);
  check(prevToggle !== -1 && prevToggle < prevFetch, 'Previous rank: toggle check runs before the fetch (closing costs no request)');
  check(prevClose !== -1 && prevClose < prevFetch, 'Previous rank: other panels close before the fetch');
  check(prevMark !== -1 && prevMark < prevFetch, 'Previous rank: opening marker is set before the fetch');
  check(prevGuard !== -1 && prevFetch < prevGuard && prevGuard < prevRender, 'Previous rank: a close during loading suppresses the render');
  // Exactly four call sites each — one per panel button.
  check(appJs.split('closeOtherAdminPanels(slot);').length - 1 === 4, 'closeOtherAdminPanels has exactly four call sites (the four panel buttons)');
  check(appJs.split('if (panelToggleClose(slot)) return;').length - 1 === 4, 'panelToggleClose has exactly four call sites (the four panel buttons)');
  check(!appJs.includes('closeOtherMemberEdits'), 'the old member-only helper name is gone');
}

// --- the Admin section headers still toggle as before (no regression) ---
{
  check(appJs.includes('adminSections[k] = opening'), 'section headers still toggle via adminSections');
  check(appJs.includes("if (opening && (k === 'members' || k === 'roundrobin'))"), 'opening a section still marks its badge seen');
}

console.log(`test-member-edit-form: ${count} checks passed`);
