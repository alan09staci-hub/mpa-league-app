'use strict';
// Quiet auto-refresh (2026-11-29).
//
// Alan reported the Current Game Day page (Test League Night's, Session 1,
// RSVPs tab) visibly flickering about every 30 seconds. Cause: the 30s
// auto-refresh in renderGameDay rebuilt the whole page on every tick,
// even when nothing had changed — same flaw in the round-robin fixed,
// rotating, and bracket night pages. The fix: each tick fetches the
// page's data first, compares it with the payload the page was last
// rendered from, and skips the re-render entirely when nothing changed.
// When the data DID change, the re-render keeps the user's place (scroll
// position + the RSVP search boxes).
//
// The helpers are extracted and run as the real client code, following
// the scripts/test-refresh-on-return.js pattern.
// Run: node scripts/test-quiet-refresh.js
const assert = require('assert');
const fs = require('fs');

let count = 0;
function check(cond, label) {
  count++;
  assert.ok(cond, label);
}

const appJs = fs.readFileSync(require.resolve('../public/app.js'), 'utf8');

// --- Extract the real helpers from the client source and run them ---
const block = appJs.match(/\/\/ ---------- Quiet auto-refresh ----------[\s\S]*?\/\/ ---------- \/Quiet auto-refresh ----------/);
assert.ok(block, 'quiet-refresh helper block must exist in public/app.js');
// The URL helpers call getIdentity/viewerQs, which live outside the
// block — stub them in the eval scope so the real helpers can run.
const helpers = eval(`(function () {
  const getIdentity = () => global.__testIdentity || null;
  const viewerQs = () => global.__testIdentity ? '?viewer=' + global.__testIdentity.personId : '';
  ${block[0]}
  ; return { refreshPayloadKey, noteRenderedData, isFreshData, refreshRender, quietRefresh, gameDayUrl, rrEventUrl, brEventUrl };
})()`);
for (const name of ['refreshPayloadKey', 'noteRenderedData', 'isFreshData', 'refreshRender', 'quietRefresh', 'gameDayUrl', 'rrEventUrl', 'brEventUrl']) {
  check(typeof helpers[name] === 'function', `${name} is a function`);
}
const { refreshPayloadKey, noteRenderedData, isFreshData, refreshRender, quietRefresh, gameDayUrl, rrEventUrl, brEventUrl } = helpers;

// --- Payload comparison: the data, not the rendered HTML ---
const gdPayload = {
  league: { name: "Test League Night's" },
  session: { session_number: 1, status: 'scheduled', starts_at: '2026-12-03T23:30:00.000Z' },
  window: { deadlineAt: '2026-12-03T20:30:00.000Z', isRevealed: false },
  counts: { playing: 5, notPlaying: 6, total: 11 },
  playing: [
    { person_id: 1, name: 'Wilson Hulett', opted_in_at: '2026-11-29T20:45:00.000Z' },
    { person_id: 2, name: 'Sydnee Dalton', opted_in_at: '2026-11-29T20:56:00.000Z' },
  ],
  notPlaying: [{ person_id: 3, name: 'Kari Neal' }],
  matches: [{ id: 1, score1: null, score2: null }],
  groups: [],
};
const clone = (o) => JSON.parse(JSON.stringify(o));

check(refreshPayloadKey(gdPayload) === refreshPayloadKey(clone(gdPayload)),
  'identical payloads (a fresh fetch of unchanged data) have the same key');
check(refreshPayloadKey(gdPayload) !== refreshPayloadKey({ ...gdPayload, counts: { playing: 6, notPlaying: 5, total: 11 } }),
  'a changed count has a different key');

// A re-fetch of unchanged data is not fresh — this is the flicker fix.
noteRenderedData('gd:5:9', gdPayload);
check(isFreshData('gd:5:9', clone(gdPayload)) === false, 'same game-day payload again → not fresh, tick skips the re-render');
check(isFreshData('gd:5:9', gdPayload) === false, 'same object again → not fresh');

// Real changes are fresh: a new opt-in, a changed score, a player added.
const optedIn = clone(gdPayload);
optedIn.playing.push({ person_id: 3, name: 'Kari Neal', opted_in_at: '2026-11-29T21:05:00.000Z' });
optedIn.notPlaying = [];
optedIn.counts = { playing: 6, notPlaying: 5, total: 11 };
check(isFreshData('gd:5:9', optedIn) === true, 'a new opt-in → fresh, tick re-renders');
const scored = clone(gdPayload);
scored.matches = [{ id: 1, score1: 15, score2: 9 }];
check(isFreshData('gd:5:9', scored) === true, 'a changed score → fresh, tick re-renders');
const added = clone(gdPayload);
added.notPlaying.push({ person_id: 4, name: 'Zell Ellerson' });
added.counts = { playing: 5, notPlaying: 7, total: 12 };
check(isFreshData('gd:5:9', added) === true, 'a player added to the roster → fresh, tick re-renders');

// A different page is always fresh, even with identical data.
check(isFreshData('gd:5:10', clone(gdPayload)) === true, 'a different session → fresh even with identical data');
check(isFreshData('rr:7', clone(gdPayload)) === true, 'a different page kind → fresh even with identical data');

// The deadline countdown is computed client-side and is not in the
// payload, so it can never count as a change.
check(!block[0].includes('countdownTo'), 'the comparison never looks at the countdown text');
// After a render with the new data, the next identical tick is quiet again.
noteRenderedData('gd:5:9', optedIn);
check(isFreshData('gd:5:9', clone(optedIn)) === false, 'after re-rendering the new data, the next identical tick is quiet');

// --- URL helpers: the tick fetches the same URL the page renders from ---
global.__testIdentity = null;
check(gameDayUrl(5, 9) === '/api/leagues/5/sessions/9', 'game-day URL without identity has no viewer param');
global.__testIdentity = { personId: 42, name: 'Alan Cortez' };
check(gameDayUrl(5, 9) === '/api/leagues/5/sessions/9?viewer=42', 'game-day URL carries the viewer id when identified');
check(rrEventUrl(7, false) === '/api/round-robin/events/7?viewer=42', 'RR live URL carries the viewer id');
check(rrEventUrl(7, true) === '/api/admin/archive/rr/7', 'RR archived URL is the archive endpoint');
check(brEventUrl(3, false) === '/api/bracket/events/3?viewer=42', 'bracket live URL carries the viewer id');
check(brEventUrl(3, true) === '/api/admin/archive/bracket/3', 'bracket archived URL is the archive endpoint');
global.__testIdentity = null;
check(rrEventUrl(7, false) === '/api/round-robin/events/7', 'RR live URL without identity has no viewer param');
delete global.__testIdentity;

// --- quietRefresh: fetch, compare, render only on change ---
// refreshRender touches window/document — stub them before any call.
global.window = { scrollY: 0, scrollTo: () => {} };
global.document = { getElementById: () => null };
(async () => {
  let renders = 0;
  // The stub render notes the data it renders, exactly as the real
  // renderers do (noteRenderedData inside renderGameDay et al).
  const renderFn = async (fresh) => { renders++; noteRenderedData('gd:5:9', fresh); return fresh; };
  const same = async () => clone(gdPayload);

  noteRenderedData('gd:5:9', gdPayload);
  check(await quietRefresh('gd:5:9', same, renderFn) === false, 'quietRefresh with unchanged data → false, no re-render');
  check(renders === 0, 'renderFn not called when nothing changed');
  check(await quietRefresh('gd:5:9', async () => optedIn, renderFn) === true, 'quietRefresh with changed data → true');
  check(renders === 1, 'renderFn called once when the data changed');
  check(await quietRefresh('gd:5:9', async () => clone(optedIn), renderFn) === false, 'after the change-render, the next identical tick is quiet');
  check(renders === 1, 'still one render — the second identical tick skipped');
  check(await quietRefresh('gd:5:9', async () => { throw new Error('network down'); }, renderFn) === false,
    'a failed fetch skips the cycle (next tick retries), no re-render');
  check(renders === 1, 'failed fetch did not render');
  check(await quietRefresh('gd:5:9', async () => scored, async () => { throw new Error('render broke'); }) === false,
    'a failed render returns false instead of an unhandled rejection');
  check(await quietRefresh('gd:5:9', async () => scored, renderFn) === true,
    'after a failed render the key was not advanced, so the next tick retries the change');
  check(renders === 2, 'the retry rendered');

  // --- refreshRender: the user's place survives a re-render ---
  if (typeof global.Event !== 'function') {
    global.Event = class Event { constructor(type) { this.type = type; } };
  }
  const dispatched = [];
  const makeInput = (value) => ({
    value,
    dispatchEvent(e) { dispatched.push(e.type); },
  });
  const searchP = makeInput('wil');
  const searchN = makeInput('');
  const elements = { searchP, searchN };
  let scrollRestoredTo = null;
  global.window = { scrollY: 640, scrollTo: (x, y) => { scrollRestoredTo = y; } };
  global.document = { getElementById: (id) => elements[id] || null };
  let renderRan = false;
  await refreshRender(async () => {
    renderRan = true;
    // Simulate the re-render rebuilding the inputs (fresh, empty elements).
    elements.searchP = makeInput('');
    elements.searchN = makeInput('');
  });
  check(renderRan, 'refreshRender awaits the render');
  check(elements.searchP.value === 'wil', 'the RSVP Playing search value survives the re-render');
  check(elements.searchN.value === '', 'an empty search stays empty');
  check(dispatched.includes('input'), 'an input event re-applies the search filter after the restore');
  check(scrollRestoredTo === 640, 'scroll position is restored after the re-render');
  delete global.window;
  delete global.document;

  // --- The wiring is in place in public/app.js ---
  check((appJs.match(/noteRenderedData\(/g) || []).length === 5,
    'noteRenderedData is called once per renderer (game day + 3 night pages) plus its definition');
  check(appJs.includes('await quietRefresh(`gd:${leagueId}:${sessionId}`'), 'game-day tick goes through quietRefresh');
  check(appJs.includes('await quietRefresh(`rr:${id}`'), 'fixed round-robin tick goes through quietRefresh');
  check(appJs.includes('await quietRefresh(`rr-rot:${id}`'), 'rotating tick goes through quietRefresh');
  check(appJs.includes('await quietRefresh(`br:${id}`'), 'bracket tick goes through quietRefresh');
  check(appJs.includes('async function renderGameDay(leagueId, sessionId, opts = {})'), 'renderGameDay takes the quiet/data opts');
  check(appJs.includes('if (!opts.quiet) app.innerHTML = `<p class="muted">Loading game day…</p>`;'),
    'a quiet game-day refresh does not flash the Loading line');
  check(appJs.includes('opts.data || await api(gameDayUrl(leagueId, sessionId))'), 'game-day render reuses tick-fetched data');
  check(appJs.includes('opts.data || await api(rrEventUrl(id, archived))'), 'fixed round-robin render reuses tick-fetched data');
  check(appJs.includes('opts.data || await api(brEventUrl(id, archived))'), 'bracket render reuses tick-fetched data');
  check(appJs.includes('(fresh) => renderGameDay(leagueId, sessionId, { quiet: true, data: fresh })'),
    'game-day tick passes the fresh payload into the render');
  check(appJs.includes('(fresh) => renderRREvent(id, { ...opts, data: fresh })'), 'RR tick passes the fresh payload into the render');
  check(appJs.includes('(fresh) => renderRotEvent(id, fresh, opts)'), 'rotating tick passes the fresh payload into the render');
  check(appJs.includes('(fresh) => renderBrEvent(id, { ...opts, data: fresh })'), 'bracket tick passes the fresh payload into the render');
  // The old unconditional re-renders are gone from the four intervals.
  check(!appJs.includes('      renderGameDay(leagueId, sessionId);\n    }, 30000);'),
    'game-day interval no longer re-renders unconditionally');
  check(!appJs.includes("      renderRREvent(id, opts);\n    }, 30000);"), 'RR interval no longer re-renders unconditionally');
  check(!appJs.includes("    if (document.getElementById('rr-join-box')) renderRotEvent(id);\n  }, 30000);"),
    'rotating interval no longer re-renders unconditionally');
  check(!appJs.includes("      renderBrEvent(id);\n    }, 30000);"), 'bracket interval no longer re-renders unconditionally');
  // The guards that already existed still stand.
  check(appJs.includes("if (ae && ae.tagName === 'INPUT') return;"), 'game-day tick still skips while typing');
  check(appJs.includes('if (scoreMatchId) return;'), 'game-day tick still skips while a score view is open');
  check(appJs.includes('if (modalRoot.innerHTML) return;'), 'game-day tick still skips while a modal is open');
  check(appJs.includes("if (ae && ae.closest && ae.closest('#rr-join-box')) return;"), 'RR tick still skips while typing in the join box');
  check(appJs.includes("if (ae && ae.closest && ae.closest('#br-join-box')) return;"), 'bracket tick still skips while typing in the join box');
  check(appJs.includes("if (!document.getElementById('rr-join-box')) return;"),
    'rotating tick still only refreshes the join view — and now also skips while typing there');
  check(appJs.includes('function render() { clearInterval(refreshTimer); renderIdentity(); return route(); }'),
    'route changes still clear the refresh timer (and re-sync the header identity chip) — and return the route promise');
  check(appJs.includes('refreshTimer = setInterval(async () => {'), 'the four intervals are async (fetch-then-compare)');
  console.log(`test-quiet-refresh: ${count} assertions passed`);
})().catch((e) => { console.error(e); process.exit(1); });
