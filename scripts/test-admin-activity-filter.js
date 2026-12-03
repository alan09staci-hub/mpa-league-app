'use strict';
// Admin activity — one tab per name.
//
// The Admin activity section lists every admin sign-in, newest first.
// The list is long and mostly one name, so each name gets its own tab:
// "All" first (open by default), then one tab per distinct name, each
// showing its count ("All (34)", "Alan Cortez (12)"). Clicking a tab
// drops it down to show that person's sign-ins; clicking the open tab
// again collapses it; only one tab is open at a time (accordion). The
// open tab is module state, so the 30-second auto-refresh keeps it
// instead of resetting to All. Names come from the fetched entries —
// never hardcoded — so a new admin gets a tab the moment they sign in.
//
// Runs the real client filter helpers (extracted from public/app.js)
// and pins the tab wiring statically. No server change: the tabs are
// client-side over the /api/admin/activity payload.
// Run: node scripts/test-admin-activity-filter.js
const assert = require('assert');
const fs = require('fs');

let count = 0;
function check(cond, label) {
  count++;
  assert.ok(cond, label);
}

(async () => {
  const appJs = fs.readFileSync(require.resolve('../public/app.js'), 'utf8');

  // --- client: the pure helpers (the real code, extracted) -------------------
  const hStart = appJs.indexOf('// ---------- admin activity tabs ----------');
  const hEnd = appJs.indexOf('// ---------- /admin activity tabs ----------');
  check(hStart !== -1 && hEnd > hStart, 'activity tabs helper block is marked for extraction');
  const helpers = new Function(`${appJs.slice(hStart, hEnd)}; return { activityNames, activityFilter, activityCountLabel };`)();
  check(typeof helpers.activityNames === 'function', 'activityNames extracts as a function');
  check(typeof helpers.activityFilter === 'function', 'activityFilter extracts as a function');
  check(typeof helpers.activityCountLabel === 'function', 'activityCountLabel extracts as a function');
  const { activityNames, activityFilter, activityCountLabel } = helpers;

  const entries = [
    { name: 'Alan Cortez', action: 'sign-in', created_at: '2026-11-30T18:13:00.000Z' },
    { name: 'Alan Cortez', action: 'sign-in', created_at: '2026-11-30T15:05:00.000Z' },
    { name: 'Zell Ellerson', action: 'sign-in', created_at: '2026-11-30T14:00:00.000Z' },
    { name: 'Alan Cortez', action: 'sign-in', created_at: '2026-11-29T13:44:00.000Z' },
    { name: 'Kari Neal', action: 'sign-in', created_at: '2026-11-29T12:00:00.000Z' },
    { name: null, action: 'sign-in', created_at: '2026-11-28T10:00:00.000Z' },
  ];

  // --- activityNames: distinct, alphabetical, missing name falls back -------
  check(activityNames(entries).join('|') === 'Admin|Alan Cortez|Kari Neal|Zell Ellerson',
    'names are distinct and alphabetical, got ' + activityNames(entries).join('|'));
  check(activityNames([]).length === 0 && activityNames(null).length === 0,
    'empty input has no names');
  check(activityNames([{ name: 'Alan Cortez' }]).join('|') === 'Alan Cortez',
    'a single name lists alone (today: only Alan is an admin)');

  // --- activityFilter: All keeps order, a name keeps only their rows ---------
  // These counts back the tab headers: "All (6)", "Alan Cortez (3)", ...
  check(activityFilter(entries, '').length === 6,
    'All tab would show 6 sign-ins');
  check(activityFilter(entries, '').map((e) => e.created_at).join('|') ===
    '2026-11-30T18:13:00.000Z|2026-11-30T15:05:00.000Z|2026-11-30T14:00:00.000Z|2026-11-29T13:44:00.000Z|2026-11-29T12:00:00.000Z|2026-11-28T10:00:00.000Z',
    'All keeps newest-first order');
  check(activityFilter(entries, 'Alan Cortez').length === 3,
    'Alan tab would show his 3 sign-ins');
  check(activityFilter(entries, 'Zell Ellerson').length === 1,
    'Zell tab would show her 1 sign-in');
  check(activityFilter(entries, 'Nobody Here').length === 0,
    'an unknown name matches nothing');
  check(activityFilter(entries, 'Admin').length === 1,
    'a nameless entry filters under Admin');
  check(activityFilter(null, 'Alan Cortez').length === 0,
    'null entries filter to nothing');

  // --- activityCountLabel: "Name — N sign-ins", singular handled --------------
  // The full label rides in each tab header's title attribute.
  check(activityCountLabel(entries, '') === 'All — 6 sign-ins',
    'All count reads "All — 6 sign-ins", got ' + activityCountLabel(entries, ''));
  check(activityCountLabel(entries, 'Alan Cortez') === 'Alan Cortez — 3 sign-ins',
    'Alan count reads "Alan Cortez — 3 sign-ins", got ' + activityCountLabel(entries, 'Alan Cortez'));
  check(activityCountLabel(entries, 'Zell Ellerson') === 'Zell Ellerson — 1 sign-in',
    'a single sign-in reads "1 sign-in", got ' + activityCountLabel(entries, 'Zell Ellerson'));
  check(activityCountLabel([], '') === 'All — 0 sign-ins',
    'empty list reads "All — 0 sign-ins"');

  // --- client: the section renders one tab per name, All first ---------------
  check(appJs.includes("section('activity', 'Admin activity', 'Who signed in, and when. Refreshes every 30 seconds while you are on this page.'"),
    'section description is unchanged');
  check(appJs.includes('<div id="admin-activity">${activitySectionHtml(activity, activityOpenTab)}</div>'),
    'section renders through activitySectionHtml with the kept open tab');
  check(appJs.includes('function activitySectionHtml(entries, openName)'),
    'activitySectionHtml builds the tabs and the open tab\'s rows');
  check(appJs.includes("const tabs = [{ name: '', label: 'All' }].concat(names.map((n) => ({ name: n, label: n })));"),
    'All tab is first, then one tab per distinct name');
  check(appJs.includes('class="activity-tab') && appJs.includes('data-act-name="${esc(t.name)}"'),
    'each tab is an .activity-tab with its name on the header button');
  check(appJs.includes('${esc(t.label)} (${count})'),
    'tab header shows the name and its count, e.g. "All (34)"');
  check(appJs.includes('title="${esc(activityCountLabel(list, t.name))}"'),
    'the full count label rides in the header title');
  check(appJs.includes('activityNames(list)') && appJs.includes('activityFilter(list, t.name)') &&
    appJs.includes('activityCountLabel(list, t.name)'),
    'tabs use the pure helpers for the names, rows, and count');
  check(appJs.includes("openName === null ? null : (openName && names.includes(openName) ? openName : '')"),
    'a vanished open tab falls back to All, and null means every tab collapsed');
  check(appJs.includes("activityRowsHtml(activityFilter(list, t.name))"),
    'rows render filtered, through the unchanged row helper');
  check(appJs.includes("function activityRowsHtml(entries)"),
    'activityRowsHtml itself is untouched');
  check(appJs.includes("? 'signed in' : esc(e.action)} · ${esc(fmtActivityTime(e.created_at))}"),
    'row format is unchanged (Name / signed in · date time)');

  // --- client: accordion — only the open tab shows rows ----------------------
  check(appJs.includes("${isOpen ? `<div class=\"body\">${activityRowsHtml(activityFilter(list, t.name))}</div>` : ''}"),
    'only the open tab renders its rows beneath it');
  check(appJs.includes("${isOpen ? '▾' : '▸'}"),
    'the open tab shows ▾, a closed tab ▸');
  check(appJs.includes("activityOpenTab = activityOpenTab === name ? null : name;"),
    'clicking a tab opens it, clicking the open tab collapses it (accordion)');
  check(appJs.includes("document.querySelectorAll('#admin-activity .activity-tab > button.head')"),
    'clicks are wired on the tab header buttons');

  // --- client: the open tab survives re-renders and the 30-second refresh ---
  check(appJs.includes("let activityOpenTab = '';"),
    'open tab is module-level state, defaulting to All open');
  check(appJs.includes('let lastActivityEntries = [];'),
    'last fetched entries are kept so the tabs re-render without a fetch');
  check(appJs.includes('wireActivityTabs();'),
    'tab click handler is wired when the Admin body renders');
  check(appJs.includes('function renderActivitySection()'),
    'one re-render helper serves both the tab clicks and the refresh');
  check(appJs.includes("const wrap = document.getElementById('admin-activity');"),
    'refresh targets the section wrapper, not just the row list');
  const intervalAt = appJs.indexOf('refreshTimer = setInterval(async () => {', appJs.indexOf('// ---- admin activity: refresh every 30 seconds'));
  check(intervalAt !== -1, 'the 30-second activity interval still exists');
  const intervalBlock = appJs.slice(intervalAt, intervalAt + 2000); // window covers the longer tick body (badges + stripes refresh, Dec 2026)
  check(intervalBlock.includes("lastActivityEntries = fresh;") && intervalBlock.includes('renderActivitySection();'),
    'each refresh stores the fresh entries and re-renders with the kept open tab');
  check(intervalBlock.includes('}, 30000);'), 'the interval is still every 30 seconds');
  check(intervalBlock.includes('if (wrap) {') && !intervalBlock.includes('if (!wrap) return;'),
    'activity refresh is skipped while the section is closed (guarded by if (wrap), no early return — the Registrations badge refresh below must still run)');
  check(!intervalBlock.includes("list.innerHTML = activityRowsHtml(fresh);"),
    'refresh no longer writes raw rows (that reset the tabs)');
  check(appJs.includes('lastActivityEntries = activity;'),
    'the first fetch stores the entries for the tabs');

  // --- client: no dropdown remains, no names are hardcoded -------------------
  check(!appJs.includes('activity-name') && !appJs.includes('activityFilterName') &&
    !appJs.includes('wireActivityFilter') && !appJs.includes('class="activity-filter"'),
    'no dropdown id, state, wiring, or class remains in app.js');
  check(!appJs.includes("activityNames(['Alan Cortez'])") &&
    !/activityFilter\(entries, 'Alan Cortez'\)/.test(appJs),
    'no admin name is hardcoded in the tabs');
  check(appJs.includes("GET /api/admin/activity") || appJs.includes("api('/api/admin/activity')"),
    'entries still come from /api/admin/activity (no server change)');

  // --- styles ------------------------------------------------------------------
  const css = fs.readFileSync(require.resolve('../public/styles.css'), 'utf8');
  check(css.includes('.activity-tab'), 'activity-tab rule exists');
  check(css.includes('.activity-tab.open > button.head'), 'open tab header rule exists');
  check(css.includes('.activity-tab .body'), 'tab body rule exists');
  check(!css.includes('.activity-filter'), 'dead dropdown styles are gone');

  console.log(`\nAll admin-activity-filter tests passed (${count} assertions).`);
  process.exit(0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
