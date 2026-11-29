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
const helpers = eval(`(function () { ${block[0]}\n; return { shouldReturnRefresh, userIsTyping }; })()`);
for (const name of ['shouldReturnRefresh', 'userIsTyping']) {
  check(typeof helpers[name] === 'function', `${name} is a function`);
}
const { shouldReturnRefresh, userIsTyping } = helpers;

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

// --- The return-to-tab wiring is in place ---
check(appJs.includes("document.addEventListener('visibilitychange'"), 'visibilitychange listener is wired');
check(appJs.includes("if (document.visibilityState === 'visible') handleReturnToTab();"), 'visibilitychange only acts when the tab becomes visible');
check(appJs.includes("window.addEventListener('focus', handleReturnToTab);"), 'window focus listener is wired (covers alt-tabbing back on desktop)');
check(appJs.includes('async function handleReturnToTab()'), 'handleReturnToTab exists');
check(appJs.includes("location.reload();"), 'handleReturnToTab reloads when the build changed');
check(appJs.includes('if (decision === \'refresh\')'), 'handleReturnToTab soft-refreshes on a refresh decision');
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
