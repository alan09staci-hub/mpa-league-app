'use strict';
// Admin place (2026-12-10).
//
// Alan opens a member Edit form, switches to Muse to type something,
// switches back, and finds the page at the top with the form closed — he
// has to scroll down and click Edit again every time. Two paths lose his
// place: the soft return re-render (module state never held the open
// panel) and a full reload on a new build (all module state wiped). The
// fix persists the Admin place — open sections, open panel, scroll
// position, dirty form values — to sessionStorage and restores it on
// Admin render, after the panel reopens (so the scroll lands right).
//
// The pure helpers are extracted and run as the real client code,
// following the scripts/test-refresh-on-return.js pattern. The restore
// flow is exercised against a fake DOM, including a simulated full
// reload: save → serialize → fresh parse → reopen the panel → restore
// the typed values into it.
// Run: node scripts/test-admin-place.js
const assert = require('assert');
const fs = require('fs');

let count = 0;
function check(cond, label) {
  count++;
  assert.ok(cond, label);
}

const appJs = fs.readFileSync(require.resolve('../public/app.js'), 'utf8');

// --- Extract the real admin-place helpers from the client source ---
const block = appJs.match(/\/\/ ---------- Admin place \(persist across returns \+ reloads\) ----------[\s\S]*?\/\/ ---------- \/Admin place ----------/);
assert.ok(block, 'admin-place helper block must exist in public/app.js');
const refreshBlock = appJs.match(/\/\/ ---------- Refresh on return \(shared helpers\) ----------[\s\S]*?\/\/ ---------- \/Refresh on return ----------/);
assert.ok(refreshBlock, 'refresh-on-return helper block must exist in public/app.js');
const refreshHelpers = eval(`(function () { ${refreshBlock[0]}\n; return { shouldReturnRefresh, snapshotFields, restoreFields }; })()`);
const { shouldReturnRefresh, snapshotFields, restoreFields } = refreshHelpers;

// --- Fake storage / DOM for the place helpers ---
function fakeStorage() {
  const s = {};
  return {
    getItem(k) { return Object.prototype.hasOwnProperty.call(s, k) ? s[k] : null; },
    setItem(k, v) { s[k] = String(v); },
    removeItem(k) { delete s[k]; },
    _raw: s,
  };
}
function makeSlot(id, innerHTML) { return { id, innerHTML: innerHTML || '' }; }
function makeButton(attrs, onclick) {
  return { id: attrs.id || '', dataset: attrs.dataset || {}, onclick: onclick || null };
}
function makeAdminDoc(opts) {
  const o = opts || {};
  const doc = {
    _slots: o.slots || [],
    _buttons: o.buttons || [],
    _fields: o.fields || [],
    activeElement: o.activeElement || null,
    querySelectorAll(sel) {
      if (sel.indexOf('edit-slot') !== -1) {
        return this._slots.filter((s) => /^mem-edit-\d+$/.test(s.id) || /^p-edit-\d+$/.test(s.id));
      }
      if (sel === 'input, textarea, select') return this._fields;
      return [];
    },
    getElementById(id) {
      return this._slots.find((s) => s.id === id) || this._fields.find((f) => f.id === id) || null;
    },
    querySelector(sel) {
      const m = sel.match(/^button\[data-([a-z-]+)="([^"]+)"\]$/);
      if (m) {
        const camel = m[1].replace(/-([a-z])/g, (_, c) => c.toUpperCase());
        return this._buttons.find((b) => b.dataset && String(b.dataset[camel]) === m[2]) || null;
      }
      if (sel === '#mem-add-btn') return this._buttons.find((b) => b.id === 'mem-add-btn') || null;
      const nm = sel.match(/\[name="([^"]+)"\]/);
      if (nm) {
        const vm = sel.match(/\[value="([^"]+)"\]/);
        if (vm) return this._fields.find((f) => f.name === nm[1] && String(f.value) === vm[1]) || null;
        return this._fields.find((f) => f.name === nm[1]) || null;
      }
      return null;
    },
  };
  return doc;
}
function fakeField(opts) {
  const el = {
    tagName: opts.tag || 'INPUT',
    type: opts.type || 'text',
    id: opts.id || '',
    name: opts.name || '',
    value: opts.value !== undefined ? opts.value : '',
    defaultValue: opts.defaultValue !== undefined ? opts.defaultValue : (opts.value !== undefined ? opts.value : ''),
    checked: !!opts.checked,
    defaultChecked: !!opts.defaultChecked,
    options: opts.options || null,
    selectionStart: opts.selectionStart != null ? opts.selectionStart : null,
    selectionEnd: opts.selectionEnd != null ? opts.selectionEnd : null,
    _handlers: {},
    _focused: false,
    _events: [],
    focus() { this._focused = true; },
    setSelectionRange(s, e) { this.selectionStart = s; this.selectionEnd = e; },
    addEventListener(t, fn) { (this._handlers[t] = this._handlers[t] || []).push(fn); },
    dispatchEvent(ev) {
      this._events.push(ev.type);
      for (const fn of (this._handlers[ev.type] || [])) fn.call(this, ev);
      return true;
    },
  };
  return el;
}

// Load the block into a scope with fake module state + globals.
function loadPlaceHelpers(env) {
  const body = 'let adminSections = env.adminSections;\n'
    + 'let adminLeagueId = env.adminLeagueId;\n'
    + 'const sessionStorage = env.storage;\n'
    + 'let document = env.document;\n'
    + 'const window = env.window;\n'
    + block[0] + '\n'
    + 'return { parseAdminPlace, serializeAdminPlace, readAdminPlace, writeAdminPlace, clearAdminPlace, adminPanelSection, adminPanelFromSlot, adminPanelFromDom, adminPanelButtonSelector, saveAdminPlace, saveAdminScroll, clearSavedAdminPanel, consumeAdminPlaceFields, restoreAdminPanel, ADMIN_PLACE_KEY, _setDoc(d) { document = d; }, _setSections(s) { adminSections = s; }, _setLeagueId(id) { adminLeagueId = id; }, _setScrollY(y) { window.scrollY = y; } };';
  return new Function('env', body)(env);
}

const storage = fakeStorage();
const emptyDoc = makeAdminDoc({});
const win = { scrollY: 0, scrollTo() {} };
const H = loadPlaceHelpers({
  adminSections: {},
  adminLeagueId: null,
  storage,
  document: emptyDoc,
  window: win,
});
for (const name of ['parseAdminPlace', 'serializeAdminPlace', 'readAdminPlace', 'writeAdminPlace', 'clearAdminPlace', 'adminPanelSection', 'adminPanelFromSlot', 'adminPanelFromDom', 'adminPanelButtonSelector', 'saveAdminPlace', 'saveAdminScroll', 'clearSavedAdminPanel', 'consumeAdminPlaceFields', 'restoreAdminPanel']) {
  check(typeof H[name] === 'function', `${name} is a function`);
}
check(H.ADMIN_PLACE_KEY === 'mpa_admin_place', 'storage key is mpa_admin_place');

// --- parseAdminPlace / serializeAdminPlace ---
const full = {
  sections: { members: true, players: true },
  panel: { kind: 'mem-edit', id: 5 },
  scrollY: 1234,
  leagueId: 5,
  fields: { fields: [{ by: 'id', key: 'me-first', tag: 'INPUT', type: 'text', value: 'Al', checked: false }], focus: null },
};
const roundTripped = H.parseAdminPlace(H.serializeAdminPlace(full));
check(JSON.stringify(roundTripped) === JSON.stringify(full), 'serialize → parse round-trips the full place');
check(H.parseAdminPlace('not json') === null, 'malformed JSON → null');
check(H.parseAdminPlace('') === null, 'empty string → null');
check(H.parseAdminPlace('[]') === null, 'array → null');
check(H.parseAdminPlace('{"sections": "nope"}').sections && Object.keys(H.parseAdminPlace('{"sections": "nope"}').sections).length === 0, 'non-object sections → empty sections, not a crash');
check(H.parseAdminPlace('{"panel": {"kind": "bogus", "id": 1}}').panel === null, 'unknown panel kind → panel null');
check(H.parseAdminPlace('{"panel": {"kind": "mem-edit", "id": "x"}}').panel === null, 'non-integer panel id → panel null');
check(H.parseAdminPlace('{"panel": {"kind": "mem-add", "id": null}}').panel.kind === 'mem-add', 'mem-add panel has a null id');
check(H.parseAdminPlace('{"scrollY": -5}').scrollY === 0, 'negative scrollY → 0');
check(H.parseAdminPlace('{"scrollY": "abc"}').scrollY === 0, 'non-numeric scrollY → 0');
check(H.parseAdminPlace('{"leagueId": "5"}').leagueId === null, 'non-integer leagueId → null');
check(H.parseAdminPlace('{"fields": {"fields": "nope"}}').fields === null, 'fields without a fields array → null');
check(H.parseAdminPlace('{"fields": {"fields": [], "focus": null}}').fields !== null, 'a well-formed field snapshot is kept');

// --- adminPanelSection ---
check(H.adminPanelSection('mem-edit') === 'members', 'mem-edit lives in Members');
check(H.adminPanelSection('mem-add') === 'members', 'mem-add lives in Members');
check(H.adminPanelSection('p-edit') === 'players', 'p-edit lives in Players');
check(H.adminPanelSection('p-name') === 'players', 'p-name lives in Players');
check(H.adminPanelSection('p-startrank') === 'players', 'p-startrank lives in Players');
check(H.adminPanelSection('p-prevrank') === 'players', 'p-prevrank lives in Players');
check(H.adminPanelSection('bogus') === null, 'unknown kind → no section');

// --- adminPanelFromSlot ---
check(JSON.stringify(H.adminPanelFromSlot(makeSlot('mem-edit-5', '<div class="card">form</div>'))) === JSON.stringify({ kind: 'mem-edit', id: 5 }), 'filled mem-edit slot → mem-edit panel');
check(H.adminPanelFromSlot(makeSlot('mem-edit-5', '')) === null, 'empty mem-edit slot → no panel');
check(JSON.stringify(H.adminPanelFromSlot(makeSlot('p-edit-7', '<input id="pe-dupr">'))) === JSON.stringify({ kind: 'p-edit', id: 7 }), 'p-edit slot with DUPR fields → p-edit panel');
check(JSON.stringify(H.adminPanelFromSlot(makeSlot('p-edit-7', '<input id="pn-name">'))) === JSON.stringify({ kind: 'p-name', id: 7 }), 'p-edit slot with rename field → p-name panel');
check(JSON.stringify(H.adminPanelFromSlot(makeSlot('p-edit-7', '<input id="ps-rank">'))) === JSON.stringify({ kind: 'p-startrank', id: 7 }), 'p-edit slot with rank field → p-startrank panel');
check(JSON.stringify(H.adminPanelFromSlot(makeSlot('p-edit-7', '<input id="pp-rank">'))) === JSON.stringify({ kind: 'p-prevrank', id: 7 }), 'p-edit slot with Previous-rank field → p-prevrank panel');
check(H.adminPanelFromSlot(makeSlot('p-edit-7', '<div></div>')) === null, 'p-edit slot with no known form → no panel');
check(H.adminPanelFromSlot(makeSlot('other-1', 'x')) === null, 'unrelated slot id → no panel');
check(H.adminPanelFromSlot(null) === null, 'null slot → no panel');

// --- adminPanelFromDom ---
check(JSON.stringify(H.adminPanelFromDom(makeAdminDoc({ slots: [makeSlot('mem-edit-5', '<div>form</div>'), makeSlot('p-edit-7', '')] }))) === JSON.stringify({ kind: 'mem-edit', id: 5 }), 'DOM scan finds the open mem-edit panel');
check(JSON.stringify(H.adminPanelFromDom(makeAdminDoc({ slots: [makeSlot('p-edit-7', '<input id="ps-rank">')] }))) === JSON.stringify({ kind: 'p-startrank', id: 7 }), 'DOM scan finds the open starting-rank panel');
check(JSON.stringify(H.adminPanelFromDom(makeAdminDoc({ slots: [makeSlot('mem-add-slot', '<div>Add</div>')] }))) === JSON.stringify({ kind: 'mem-add', id: null }), 'DOM scan finds the open Add member panel');
check(H.adminPanelFromDom(makeAdminDoc({ slots: [makeSlot('mem-edit-5', ''), makeSlot('mem-add-slot', '')] })) === null, 'no open panel → null');
check(H.adminPanelFromDom(makeAdminDoc({})) === null, 'empty DOM → null');

// --- adminPanelButtonSelector ---
check(H.adminPanelButtonSelector({ kind: 'mem-edit', id: 5 }) === 'button[data-mem-edit="5"]', 'mem-edit button selector');
check(H.adminPanelButtonSelector({ kind: 'p-edit', id: 7 }) === 'button[data-p-edit="7"]', 'p-edit button selector');
check(H.adminPanelButtonSelector({ kind: 'p-name', id: 7 }) === 'button[data-p-name="7"]', 'p-name button selector');
check(H.adminPanelButtonSelector({ kind: 'p-startrank', id: 7 }) === 'button[data-p-startrank="7"]', 'p-startrank button selector');
check(H.adminPanelButtonSelector({ kind: 'p-prevrank', id: 7 }) === 'button[data-p-prevrank="7"]', 'p-prevrank button selector');
check(H.adminPanelButtonSelector({ kind: 'mem-add', id: null }) === '#mem-add-btn', 'mem-add button selector');
check(H.adminPanelButtonSelector(null) === null, 'null panel → null selector');
check(H.adminPanelButtonSelector({ kind: 'bogus', id: 1 }) === null, 'unknown kind → null selector');

// --- save / read / clear with fake storage ---
H._setSections({ members: true });
H._setLeagueId(5);
H._setScrollY(1234);
const openDoc = makeAdminDoc({ slots: [makeSlot('mem-edit-5', '<div>form</div>')] });
H._setDoc(openDoc);
H.saveAdminPlace();
let saved = H.readAdminPlace();
check(saved && saved.sections.members === true, 'save stores the open sections');
check(saved && JSON.stringify(saved.panel) === JSON.stringify({ kind: 'mem-edit', id: 5 }), 'save stores the open panel from the DOM');
check(saved && saved.scrollY === 1234, 'save stores the scroll position');
check(saved && saved.leagueId === 5, 'save stores the league id');
check(saved && saved.fields === null, 'no field snapshot unless one is passed');
H.saveAdminPlace({ fields: { fields: [{ by: 'id', key: 'me-first', tag: 'INPUT', type: 'text', value: 'Al', checked: false }], focus: null } });
saved = H.readAdminPlace();
check(saved && saved.fields && saved.fields.fields[0].value === 'Al', 'a passed field snapshot is stored');
H.saveAdminPlace();
saved = H.readAdminPlace();
check(saved && saved.fields && saved.fields.fields[0].value === 'Al', 'a plain save keeps a pending field snapshot');
H._setScrollY(2000);
H.saveAdminScroll();
saved = H.readAdminPlace();
check(saved && saved.scrollY === 2000, 'scroll-only save updates the scroll position');
check(saved && JSON.stringify(saved.panel) === JSON.stringify({ kind: 'mem-edit', id: 5 }), 'scroll-only save leaves the panel alone');
check(saved && saved.fields !== null, 'scroll-only save leaves a pending field snapshot alone');
H.consumeAdminPlaceFields();
saved = H.readAdminPlace();
check(saved && saved.fields === null, 'consuming clears the field snapshot');
check(saved && saved.panel !== null, 'consuming leaves the panel alone');
H.clearSavedAdminPanel();
saved = H.readAdminPlace();
check(saved && saved.panel === null, 'clearing forgets the panel');
check(saved && saved.sections.members === true && saved.scrollY === 2000, 'clearing keeps sections and scroll');
H.clearAdminPlace();
check(H.readAdminPlace() === null, 'clearing the whole place removes it');

// --- restoreAdminPanel ---
(async () => {
  // Reopen a member Edit form.
  const slot5 = makeSlot('mem-edit-5', '');
  let opened = false;
  const btn5 = makeButton({ dataset: { memEdit: '5' } }, async () => { opened = true; slot5.innerHTML = '<div class="card">form</div>'; });
  const docA = makeAdminDoc({ slots: [slot5], buttons: [btn5] });
  check(await H.restoreAdminPanel({ panel: { kind: 'mem-edit', id: 5 }, leagueId: 5 }, docA, 5) === true, 'restore reopens the saved member Edit form');
  check(opened === true && slot5.innerHTML !== '', 'restore invokes the panel button, which fills the slot');
  check(await H.restoreAdminPanel({ panel: { kind: 'mem-edit', id: 5 }, leagueId: 5 }, docA, 5) === false, 'restore does not re-click a panel that is already open');

  // League mismatch, missing button, missing slot, null state.
  const slot6 = makeSlot('mem-edit-6', '');
  let opened6 = false;
  const btn6 = makeButton({ dataset: { memEdit: '6' } }, async () => { opened6 = true; slot6.innerHTML = 'x'; });
  const docB = makeAdminDoc({ slots: [slot6], buttons: [btn6] });
  check(await H.restoreAdminPanel({ panel: { kind: 'mem-edit', id: 6 }, leagueId: 5 }, docB, 9) === false, 'restore skips a panel from another league');
  check(opened6 === false, 'league mismatch does not invoke the button');
  check(await H.restoreAdminPanel({ panel: { kind: 'mem-edit', id: 99 }, leagueId: 5 }, docB, 5) === false, 'restore skips a panel whose button is gone');
  check(await H.restoreAdminPanel({ panel: { kind: 'mem-edit', id: 6 }, leagueId: null }, docB, 5) === false, 'restore skips a panel with no league id');
  check(await H.restoreAdminPanel(null, docB, 5) === false, 'restore with no saved state → false');
  check(await H.restoreAdminPanel({ panel: null, leagueId: 5 }, docB, 5) === false, 'restore with no saved panel → false');

  // Add member panel.
  const addSlot = makeSlot('mem-add-slot', '');
  const addBtn = makeButton({ id: 'mem-add-btn' }, async () => { addSlot.innerHTML = '<div>Add</div>'; });
  const docC = makeAdminDoc({ slots: [addSlot], buttons: [addBtn] });
  check(await H.restoreAdminPanel({ panel: { kind: 'mem-add', id: null }, leagueId: 5 }, docC, 5) === true, 'restore reopens the Add member panel');
  check(addSlot.innerHTML !== '', 'Add member slot filled by restore');

  // Starting rank panel (shares the p-edit slot with the other player panels).
  const slot9 = makeSlot('p-edit-9', '');
  const srBtn = makeButton({ dataset: { pStartrank: '9' } }, async () => { slot9.innerHTML = '<input id="ps-rank">'; });
  const docD = makeAdminDoc({ slots: [slot9], buttons: [srBtn] });
  check(await H.restoreAdminPanel({ panel: { kind: 'p-startrank', id: 9 }, leagueId: 5 }, docD, 5) === true, 'restore reopens the Starting rank panel');
  check(H.adminPanelFromSlot(slot9).kind === 'p-startrank', 'reopened slot derives back to the starting-rank kind');

  // --- Simulated full reload: save → fresh parse → reopen → restore typed values ---
  const firstField = fakeField({ id: 'me-first', value: 'Al', defaultValue: 'Alan' });
  const lastField = fakeField({ id: 'me-last', value: 'Cortez', defaultValue: 'Cortez' });
  const doc1 = makeAdminDoc({
    slots: [makeSlot('mem-edit-1', '<div class="card">form</div>')],
    fields: [firstField, lastField],
  });
  const H2 = loadPlaceHelpers({
    adminSections: { members: true },
    adminLeagueId: 5,
    storage: fakeStorage(),
    document: doc1,
    window: { scrollY: 1234, scrollTo() {} },
  });
  const snap = snapshotFields(doc1);
  check(snap.fields.some((f) => f.key === 'me-first' && f.value === 'Al'), 'reload simulation: the typed first name is snapshotted (dirty only)');
  check(!snap.fields.some((f) => f.key === 'me-last'), 'reload simulation: the untouched last name is not snapshotted');
  H2.saveAdminPlace({ fields: snap });
  // The reload: a fresh page load reads the same storage bytes.
  const rawAfterReload = H2.readAdminPlace();
  check(rawAfterReload && rawAfterReload.sections.members === true, 'reload simulation: sections survive the reload');
  check(rawAfterReload && JSON.stringify(rawAfterReload.panel) === JSON.stringify({ kind: 'mem-edit', id: 1 }), 'reload simulation: the open panel survives the reload');
  check(rawAfterReload && rawAfterReload.scrollY === 1234, 'reload simulation: the scroll position survives the reload');
  check(rawAfterReload && rawAfterReload.leagueId === 5, 'reload simulation: the league id survives the reload');
  check(rawAfterReload && rawAfterReload.fields && rawAfterReload.fields.fields[0].value === 'Al', 'reload simulation: the typed values survive the reload');
  // Fresh DOM: the slot is empty, the button reopens it with server values.
  const slot1 = makeSlot('mem-edit-1', '');
  const freshFirst = fakeField({ id: 'me-first', value: 'Alan', defaultValue: 'Alan' });
  const freshLast = fakeField({ id: 'me-last', value: 'Cortez', defaultValue: 'Cortez' });
  const btn1 = makeButton({ dataset: { memEdit: '1' } }, async () => { slot1.innerHTML = '<div class="card">form</div>'; });
  const doc2 = makeAdminDoc({ slots: [slot1], buttons: [btn1], fields: [freshFirst, freshLast] });
  check(await H2.restoreAdminPanel(rawAfterReload, doc2, 5) === true, 'reload simulation: the panel reopens on the fresh page');
  restoreFields(doc2, rawAfterReload.fields);
  check(freshFirst.value === 'Al', 'reload simulation: the typed first name is restored into the reopened form, not overwritten by the server value');
  check(freshLast.value === 'Cortez', 'reload simulation: an untouched field keeps its server value');
  H2.consumeAdminPlaceFields();
  check(H2.readAdminPlace().fields === null, 'reload simulation: the field snapshot is consumed after applying (one-shot)');
  check(H2.readAdminPlace().panel !== null, 'reload simulation: consuming fields does not forget the panel');

  // --- The return-to-tab guards still skip while typing / scoring / modal ---
  const clean = { visible: true, typing: false, scoring: false, modalOpen: false, storedBuild: 'abc123', serverBuild: 'abc123' };
  check(shouldReturnRefresh(clean) === 'refresh', 'guards: visible + clean + same build → refresh');
  check(shouldReturnRefresh({ ...clean, serverBuild: 'def456' }) === 'reload', 'guards: new build → reload');
  check(shouldReturnRefresh({ ...clean, typing: true }) === 'skip', 'guards: typing → skip');
  check(shouldReturnRefresh({ ...clean, scoring: true }) === 'skip', 'guards: score view open → skip');
  check(shouldReturnRefresh({ ...clean, modalOpen: true }) === 'skip', 'guards: modal open → skip');
  check(shouldReturnRefresh({ ...clean, visible: false }) === 'skip', 'guards: hidden tab → skip');

  // --- Wiring: the place is saved, restored, and forgotten in the right spots ---
  check(appJs.includes('saveAdminPlace({ fields: snapshotFields(document) });'), 'return-to-tab saves the place + dirty values before a reload');
  check(appJs.includes('await renderAdminBody(leagues, league, me);'), 'renderAdmin awaits the body so the panel restore runs against wired buttons');
  check(appJs.includes('const panelRestored = await restoreAdminPanel(savedPlace, document, adminLeagueId);'), 'renderAdmin restores the saved panel');
  check(appJs.includes('if (panelRestored && savedPlace && savedPlace.fields)'), 'renderAdmin restores saved dirty values into the reopened panel');
  check(appJs.includes('consumeAdminPlaceFields();'), 'renderAdmin consumes the field snapshot after applying it');
  check(appJs.includes("if (adminPlaceWasBoot && savedPlace && typeof savedPlace.scrollY === 'number')"), 'renderAdmin restores scroll on the first render of a page load');
  check(appJs.includes('adminLeagueId = savedPlace.leagueId;'), 'renderAdmin adopts the saved league tab on boot');
  check(appJs.includes('adminSections[sec] = true;'), 'renderAdmin forces the saved panel section open before the body renders');
  check(appJs.includes("window.addEventListener('scroll'"), 'a scroll listener keeps the saved scroll position fresh');
  check(appJs.includes('saveAdminScroll();'), 'the scroll listener saves the scroll position');
  check(appJs.includes("if (document.visibilityState === 'hidden' && document.getElementById('adminBody')) saveAdminPlace();"), 'switching away saves the place');
  check(appJs.includes("window.addEventListener('pagehide'"), 'unloading the tab saves the place');
  check((appJs.match(/saveAdminPlace\(\);/g) || []).length >= 7, 'saveAdminPlace runs on section toggle and every panel open');
  check((appJs.match(/clearSavedAdminPanel\(\);/g) || []).length >= 9, 'clearSavedAdminPanel runs on toggle-close and every panel save/cancel');
  check(appJs.includes('clearAdminPlace();'), 'signing out clears the saved place');
  check(appJs.includes("toast('Member saved.');\n          clearSavedAdminPanel();"), 'member save forgets its panel before re-rendering');
  check(appJs.includes("toast('DUPR saved.');\n          clearSavedAdminPanel();"), 'DUPR save forgets its panel before re-rendering');
  check(appJs.includes("toast('Name updated.');\n          clearSavedAdminPanel();"), 'rename save forgets its panel before re-rendering');
  check(appJs.includes("toast(value == null ? 'Starting rank cleared.' : 'Starting rank saved.');\n          clearSavedAdminPanel();"), 'starting-rank save forgets its panel before re-rendering');
  check(appJs.includes("toast(`Added ${member.name} as a member.`);\n        clearSavedAdminPanel();"), 'add-member save forgets its panel before re-rendering');
  check(appJs.includes("slot.innerHTML = ''; clearSavedAdminPanel();"), 'add-member cancel forgets its panel');
  check(appJs.includes('function render() { clearInterval(refreshTimer); renderIdentity(); return route(); }'), 'render() still returns the route promise so return-to-tab awaits the new DOM');

  console.log(`test-admin-place: ${count} assertions passed`);
})().catch((e) => { console.error(e); process.exit(1); });
