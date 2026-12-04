'use strict';
// Refresh on return (2026-11-28).
//
// Alan hit stale-tab problems twice in one evening: after a deploy his open
// tab kept running the old app.js, and after his roster status changed on
// the Admin tab his player-page tab still said "You are not in a league
// yet". The fix: when the tab comes back (visibilitychange to visible, or
// window focus), the app re-renders the current route from fresh data —
// and reloads outright when a deploy shipped new code meanwhile.
//
// The decision is a pure function, extracted and run as the real client
// code, following the scripts/test-player-matches.js pattern. The server
// /api/version endpoint is exercised live (mounted on express, no DB
// needed — the handler never touches the pool).
// Run: node scripts/test-refresh-on-return.js
const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');

let count = 0;
function check(cond, label) {
  count++;
  assert.ok(cond, label);
}

const appJs = fs.readFileSync(require.resolve('../public/app.js'), 'utf8');
const apiJs = fs.readFileSync(require.resolve('../server/routes/api.js'), 'utf8');

// --- Extract the real decision helpers from the client source and run them ---
const block = appJs.match(/\/\/ ---------- Refresh on return \(shared helpers\) ----------[\s\S]*?\/\/ ---------- \/Refresh on return ----------/);
assert.ok(block, 'refresh-on-return helper block must exist in public/app.js');
const helpers = eval(`(function () { ${block[0]}\n; return { shouldReturnRefresh, userIsTyping, snapshotFields, restoreFields }; })()`);
for (const name of ['shouldReturnRefresh', 'userIsTyping', 'snapshotFields', 'restoreFields']) {
  check(typeof helpers[name] === 'function', `${name} is a function`);
}
const { shouldReturnRefresh, userIsTyping, snapshotFields, restoreFields } = helpers;

const clean = { visible: true, typing: false, scoring: false, modalOpen: false, storedBuild: 'abc123', serverBuild: 'abc123' };

// --- The decision matrix ---
check(shouldReturnRefresh(clean) === 'refresh', 'visible + clean + same build → refresh');
check(shouldReturnRefresh({ ...clean, serverBuild: 'def456' }) === 'reload', 'visible + clean + new build → reload');
check(shouldReturnRefresh({ ...clean, typing: true }) === 'skip', 'typing → skip (never interrupt an entry)');
check(shouldReturnRefresh({ ...clean, scoring: true }) === 'skip', 'score view open → skip');
check(shouldReturnRefresh({ ...clean, modalOpen: true }) === 'skip', 'modal open → skip');
check(shouldReturnRefresh({ ...clean, visible: false }) === 'skip', 'hidden tab → skip');
check(shouldReturnRefresh({ ...clean, visible: false, serverBuild: 'def456' }) === 'skip', 'hidden tab + new build → still skip (reload waits for a visible return)');
check(shouldReturnRefresh({ ...clean, typing: true, serverBuild: 'def456' }) === 'skip', 'typing + new build → skip (reload waits until the user is not mid-entry)');
check(shouldReturnRefresh({ ...clean, scoring: true, serverBuild: 'def456' }) === 'skip', 'scoring + new build → skip');
check(shouldReturnRefresh({ ...clean, modalOpen: true, serverBuild: 'def456' }) === 'skip', 'modal + new build → skip');
check(shouldReturnRefresh({ ...clean, storedBuild: null, serverBuild: 'def456' }) === 'refresh', 'no stored build (boot fetch failed) → refresh, never reload without a baseline');
check(shouldReturnRefresh({ ...clean, serverBuild: null }) === 'refresh', 'no server build (version fetch failed) → refresh, the reload check just skips that time');
check(shouldReturnRefresh({ ...clean, storedBuild: null, serverBuild: null }) === 'refresh', 'both builds unknown → refresh');

// --- userIsTyping: focus in any field the user can type or pick in ---
global.document = { activeElement: null };
check(userIsTyping() === false, 'no focused element → not typing');
global.document = { activeElement: { tagName: 'INPUT', isContentEditable: false } };
check(userIsTyping() === true, 'focus in an input → typing');
global.document = { activeElement: { tagName: 'TEXTAREA', isContentEditable: false } };
check(userIsTyping() === true, 'focus in a textarea → typing');
global.document = { activeElement: { tagName: 'SELECT', isContentEditable: false } };
check(userIsTyping() === true, 'focus in a select → typing');
global.document = { activeElement: { tagName: 'DIV', isContentEditable: true } };
check(userIsTyping() === true, 'focus in a contenteditable element → typing');
global.document = { activeElement: { tagName: 'DIV', isContentEditable: false } };
check(userIsTyping() === false, 'focus on a plain div → not typing');
global.document = { activeElement: { tagName: 'BUTTON', isContentEditable: false } };
check(userIsTyping() === false, 'focus on a button → not typing');
delete global.document;

// --- snapshotFields / restoreFields: in-progress form state survives a re-render ---
// The bug (Alan, 2026-12-04): switching to another app and back rebuilt the
// page, wiping a box he was filling and jumping to the top — the typing
// guard only checks focus, which is already gone on app switch. The fix
// snapshots every field the user actually changed, then restores the values
// (plus focus/selection) into the new DOM. Fake document below: fresh field
// objects with the same ids stand in for the re-rendered DOM.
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
function fakeDoc(fields, activeElement) {
  return {
    _fields: fields,
    activeElement: activeElement || null,
    querySelectorAll() { return this._fields; },
    getElementById(id) { return this._fields.find((f) => f.id === id) || null; },
    querySelector(sel) {
      const nameMatch = sel.match(/\[name="([^"]+)"\]/);
      if (!nameMatch) return null;
      const valueMatch = sel.match(/\[value="([^"]+)"\]/);
      if (valueMatch) return this._fields.find((f) => f.name === nameMatch[1] && String(f.value) === valueMatch[1]) || null;
      return this._fields.find((f) => f.name === nameMatch[1]) || null;
    },
  };
}

// Only dirty fields are snapshotted; clean ones are left alone.
const cleanField = fakeField({ id: 'memQ', value: '', defaultValue: '' });
const dirtyText = fakeField({ id: 'cm-text', tag: 'TEXTAREA', value: 'hello players', defaultValue: '' });
const dirtyNum = fakeField({ id: 'cl-max', type: 'number', value: '20', defaultValue: '36' });
const dirtyCheck = fakeField({ id: 'waive-1', type: 'checkbox', checked: true, defaultChecked: false });
const radioDupr = fakeField({ name: 'mf-mode', type: 'radio', value: 'dupr', checked: false, defaultChecked: true });
const radioSelf = fakeField({ name: 'mf-mode', type: 'radio', value: 'self', checked: true, defaultChecked: false });
const dirtyDate = fakeField({ id: 'cl-date-0', type: 'date', value: '2026-12-03', defaultValue: '' });
const doc1 = fakeDoc([cleanField, dirtyText, dirtyNum, dirtyCheck, radioDupr, radioSelf, dirtyDate]);
const snap1 = snapshotFields(doc1);
check(snap1.fields.length === 6, `snapshot holds the 6 dirty fields, not the clean one (got ${snap1.fields.length})`);
check(snap1.fields.some((f) => f.by === 'id' && f.key === 'cm-text' && f.value === 'hello players'), 'dirty textarea snapshotted by id with its value');
check(snap1.fields.some((f) => f.by === 'id' && f.key === 'cl-max' && f.value === '20'), 'dirty number input snapshotted');
check(snap1.fields.some((f) => f.by === 'id' && f.key === 'waive-1' && f.checked === true), 'dirty checkbox snapshotted with checked=true');
check(snap1.fields.some((f) => f.by === 'name' && f.key === 'mf-mode' && f.value === 'self' && f.checked === true), 'radio group snapshotted by name+value (the newly checked button)');
check(snap1.fields.some((f) => f.by === 'name' && f.key === 'mf-mode' && f.value === 'dupr' && f.checked === false), 'radio group snapshotted by name+value (the newly unchecked button)');
check(snap1.fields.some((f) => f.by === 'id' && f.key === 'cl-date-0' && f.value === '2026-12-03'), 'dirty date input snapshotted by id');
check(snap1.focus === null, 'no focused element → no focus snapshot');

// Focus + selection are captured when a field still has focus.
const focusField = fakeField({ id: 'cm-text', tag: 'TEXTAREA', value: 'hello players', defaultValue: '', selectionStart: 5, selectionEnd: 5 });
const doc2 = fakeDoc([focusField], focusField);
const snap2 = snapshotFields(doc2);
check(snap2.focus && snap2.focus.by === 'id' && snap2.focus.key === 'cm-text', 'focus snapshot records the focused field id');
check(snap2.focus && snap2.focus.start === 5 && snap2.focus.end === 5, 'focus snapshot records the cursor position');

// Restore into a fresh DOM (new objects, same ids, default values).
const freshText = fakeField({ id: 'cm-text', tag: 'TEXTAREA', value: '', defaultValue: '' });
const freshNum = fakeField({ id: 'cl-max', type: 'number', value: '36', defaultValue: '36' });
const freshCheck = fakeField({ id: 'waive-1', type: 'checkbox', checked: false, defaultChecked: false });
const freshDupr = fakeField({ name: 'mf-mode', type: 'radio', value: 'dupr', checked: true, defaultChecked: true });
const freshSelf = fakeField({ name: 'mf-mode', type: 'radio', value: 'self', checked: false, defaultChecked: false });
const freshDate = fakeField({ id: 'cl-date-0', type: 'date', value: '', defaultValue: '' });
const freshClean = fakeField({ id: 'memQ', value: 'server-fresh', defaultValue: 'server-fresh' });
const doc3 = fakeDoc([freshText, freshNum, freshCheck, freshDupr, freshSelf, freshDate, freshClean]);
restoreFields(doc3, snap1);
check(freshText.value === 'hello players', 'restore puts the typed text back into the fresh textarea');
check(freshText._events.includes('input'), 'restore fires input on a restored text field so live filters re-apply');
check(freshNum.value === '20', 'restore puts the typed number back');
check(freshCheck.checked === true, 'restore re-checks the checkbox');
check(freshCheck._events.includes('change'), 'restore fires change on a restored checkbox');
check(freshSelf.checked === true && freshDupr.checked === false, 'restore switches the radio group to the snapshotted button');
check(freshDate.value === '2026-12-03', 'restore puts the picked date back');
check(freshClean.value === 'server-fresh', 'a field the user never touched keeps its fresh server value (dirty-only restore)');
check(freshClean._events.length === 0, 'no event fires for a field that was not restored');

// Restore skips fields that no longer exist, and restores focus + cursor.
const goneField = fakeField({ id: 'cm-text', tag: 'TEXTAREA', value: '', defaultValue: '' });
const doc4 = fakeDoc([goneField]);
restoreFields(doc4, { fields: [{ by: 'id', key: 'no-longer-there', tag: 'INPUT', type: 'text', value: 'x', checked: false }], focus: null });
check(goneField.value === '', 'restore skips a snapshotted field that no longer exists without throwing');
const freshFocus = fakeField({ id: 'cm-text', tag: 'TEXTAREA', value: '', defaultValue: '' });
const doc5 = fakeDoc([freshFocus]);
restoreFields(doc5, snap2);
check(freshFocus._focused === true, 'restore returns focus to the field that had it');
check(freshFocus.selectionStart === 5 && freshFocus.selectionEnd === 5, 'restore returns the cursor to where it was');

// A select is dirty when its selected option differs from the default one,
// and restores before text fields: its change handler may rebuild a
// dependent part of the form (the league date-mode select regenerates the
// date inputs), so the dependent fields must be restored after it.
const modeSelect = fakeField({
  id: 'cl-date-mode', tag: 'SELECT', type: '', value: 'pick', defaultValue: 'weekly',
  options: [
    { selected: false, defaultSelected: true },
    { selected: true, defaultSelected: false },
  ],
});
const depDate = fakeField({ id: 'cl-date-0', type: 'date', value: '2026-12-03', defaultValue: '' });
const doc6 = fakeDoc([modeSelect, depDate]);
const snap6 = snapshotFields(doc6);
check(snap6.fields.some((f) => f.by === 'id' && f.key === 'cl-date-mode' && f.value === 'pick'), 'a select whose choice changed is dirty and snapshotted');
const freshMode = fakeField({
  id: 'cl-date-mode', tag: 'SELECT', type: '', value: 'weekly', defaultValue: 'weekly',
  options: [
    { selected: true, defaultSelected: true },
    { selected: false, defaultSelected: false },
  ],
});
const doc7fields = [freshMode, fakeField({ id: 'cl-date-0', type: 'date', value: '', defaultValue: '' })];
const doc7 = fakeDoc(doc7fields);
// The change handler rebuilds the date inputs (fresh empty objects),
// as the real date-mode handler does.
freshMode.addEventListener('change', () => {
  doc7._fields[1] = fakeField({ id: 'cl-date-0', type: 'date', value: '', defaultValue: '' });
});
restoreFields(doc7, snap6);
check(freshMode.value === 'pick', 'restore puts the select choice back');
check(freshMode._events.includes('change'), 'restore fires change on a restored select');
check(doc7.getElementById('cl-date-0').value === '2026-12-03', 'a field rebuilt by a select change handler still gets its snapshotted value (selects restore first)');

// --- The return-to-tab wiring is in place ---
check(appJs.includes("document.addEventListener('visibilitychange'"), 'visibilitychange listener is wired');
check(appJs.includes("if (document.visibilityState === 'visible') handleReturnToTab();"), 'visibilitychange only acts when the tab becomes visible');
check(appJs.includes("window.addEventListener('focus', handleReturnToTab);"), 'window focus listener is wired (covers alt-tabbing back on desktop)');
check(appJs.includes('async function handleReturnToTab()'), 'handleReturnToTab exists');
check(appJs.includes("location.reload();"), 'handleReturnToTab reloads when the build changed');
check(appJs.includes('if (decision === \'refresh\')'), 'handleReturnToTab soft-refreshes on a refresh decision');
check(appJs.includes('function render() { clearInterval(refreshTimer); renderIdentity(); return route(); }'), 'render() returns the route promise so return-to-tab can await the new DOM');
check(appJs.includes('const snap = snapshotFields(document);'), 'return-to-tab snapshots form state before the render');
check(appJs.includes('try { await render(); } catch'), 'return-to-tab awaits the render before restoring');
check(appJs.includes('restoreFields(document, snap);'), 'return-to-tab restores form state into the new DOM');
check(appJs.includes('window.scrollTo(0, y);'), 'return-to-tab restores the scroll position after the render');
check(appJs.includes('id="${prefix}-date-${i}"'), 'league date inputs carry ids so the snapshot can match them after a rebuild');
check(appJs.includes('id="cl-date-${i}"'), 'create-league weekly date inputs carry ids');
check(appJs.includes('id="el-date-${i}"'), 'edit-league weekly date inputs carry ids');
check(appJs.includes("api('/api/version')"), 'client fetches /api/version');
check(appJs.includes("api('/api/version').then((v) => { currentBuild = v.build || null; })"), 'boot fetch stores the build id');
check(appJs.includes('scoreMatchId !== null'), 'return refresh uses the scoreMatchId guard, like the game-day refresh');
check(appJs.includes('modalOpen: !!modalRoot.innerHTML'), 'return refresh uses the modal guard, like the game-day refresh');
// The guards match the game-day auto-refresh's guards (public/app.js ~1546):
// typing (activeElement), score view open (scoreMatchId), modal open.
check(appJs.includes("if (ae && ae.tagName === 'INPUT') return;"), 'game-day refresh still guards on typing');
check(appJs.includes('if (scoreMatchId) return;'), 'game-day refresh still guards on an open score view');
check(appJs.includes('if (modalRoot.innerHTML) return;'), 'game-day refresh still guards on an open modal');

// --- The server /version endpoint: live, no DB, stable id, content-derived ---
const express = require('express');
const apiRouter = require('../server/routes/api');

function get(pathname, port) {
  return new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port, path: pathname }, (res) => {
      let body = '';
      res.on('data', (c) => { body += c; });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
    }).on('error', reject);
  });
}

(async () => {
  const app = express();
  app.use('/api', apiRouter);
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  try {
    const port = server.address().port;
    const first = await get('/api/version', port);
    check(first.status === 200, 'GET /api/version returns 200 with no auth');
    const firstBody = JSON.parse(first.body);
    check(typeof firstBody.build === 'string' && /^[0-9a-f]{12}$/.test(firstBody.build),
      `build id is a 12-char hex string (got ${firstBody.build})`);
    check(first.headers['cache-control'] === 'no-store', 'version response is no-store, so the browser never caches a stale build id');
    const second = await get('/api/version', port);
    check(JSON.parse(second.body).build === firstBody.build, 'build id is stable across calls for unchanged code');
    const expected = crypto.createHash('sha256').update(appJs).digest('hex').slice(0, 12);
    check(firstBody.build === expected, 'build id is the sha256 of public/app.js (first 12 hex chars)');
    const changed = crypto.createHash('sha256').update(appJs + '\n').digest('hex').slice(0, 12);
    check(changed !== firstBody.build, 'build id changes when app.js changes');
    check(apiJs.includes("router.get('/version'"), 'GET /version route is registered in server/routes/api.js');
    check(apiJs.includes("router.get('/health'"), 'health endpoint untouched');
    const health = await get('/api/health', port);
    check(health.status === 200 && JSON.parse(health.body).ok === true, 'health endpoint still answers');
  } finally {
    server.close();
  }
  console.log(`test-refresh-on-return: ${count} assertions passed`);
})().catch((e) => { console.error(e); process.exit(1); });
