'use strict';
// Admin activity — name dropdown filter.
//
// The Admin activity section lists every admin sign-in, newest first.
// The list is long and mostly one name, so a dropdown at the top trims
// it to one person (or All names), with a count beside it. The choice is
// module state, so the 30-second auto-refresh keeps the filter instead
// of resetting it to All. Names come from the fetched entries — never
// hardcoded — so a new admin appears the moment they sign in.
//
// Runs the real client filter helpers (extracted from public/app.js)
// and pins the section wiring statically. No server change: the filter
// is client-side over the /api/admin/activity payload.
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
  const hStart = appJs.indexOf('// ---------- admin activity filter ----------');
  const hEnd = appJs.indexOf('// ---------- /admin activity filter ----------');
  check(hStart !== -1 && hEnd > hStart, 'activity filter helper block is marked for extraction');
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
  check(activityFilter(entries, '').length === 6,
    'All names keeps every entry');
  check(activityFilter(entries, '').map((e) => e.created_at).join('|') ===
    '2026-11-30T18:13:00.000Z|2026-11-30T15:05:00.000Z|2026-11-30T14:00:00.000Z|2026-11-29T13:44:00.000Z|2026-11-29T12:00:00.000Z|2026-11-28T10:00:00.000Z',
    'All keeps newest-first order');
  check(activityFilter(entries, 'Alan Cortez').length === 3,
    'Alan filter keeps only his 3 sign-ins');
  check(activityFilter(entries, 'Zell Ellerson').length === 1,
    'Zell filter keeps only her 1 sign-in');
  check(activityFilter(entries, 'Nobody Here').length === 0,
    'an unknown name matches nothing');
  check(activityFilter(entries, 'Admin').length === 1,
    'a nameless entry filters under Admin');
  check(activityFilter(null, 'Alan Cortez').length === 0,
    'null entries filter to nothing');

  // --- activityCountLabel: "Name — N sign-ins", singular handled --------------
  check(activityCountLabel(entries, '') === 'All — 6 sign-ins',
    'All count reads "All — 6 sign-ins", got ' + activityCountLabel(entries, ''));
  check(activityCountLabel(entries, 'Alan Cortez') === 'Alan Cortez — 3 sign-ins',
    'Alan count reads "Alan Cortez — 3 sign-ins", got ' + activityCountLabel(entries, 'Alan Cortez'));
  check(activityCountLabel(entries, 'Zell Ellerson') === 'Zell Ellerson — 1 sign-in',
    'a single sign-in reads "1 sign-in", got ' + activityCountLabel(entries, 'Zell Ellerson'));
  check(activityCountLabel([], '') === 'All — 0 sign-ins',
    'empty list reads "All — 0 sign-ins"');

  // --- client: the section renders the dropdown + count + filtered rows ------
  check(appJs.includes("section('activity', 'Admin activity', 'Who signed in, and when. Refreshes every 30 seconds while you are on this page.'"),
    'section description is unchanged');
  check(appJs.includes('<div id="admin-activity">${activitySectionHtml(activity, activityFilterName)}</div>'),
    'section renders through activitySectionHtml with the kept filter');
  check(appJs.includes('function activitySectionHtml(entries, selectedName)'),
    'activitySectionHtml builds the filter row and the list');
  check(appJs.includes('id="activity-name"') && appJs.includes('<option value="">All names</option>'),
    'dropdown has id activity-name and an All names first option');
  check(appJs.includes('activityNames(list)') && appJs.includes('activityFilter(list, sel)') &&
    appJs.includes('activityCountLabel(list, sel)'),
    'section uses the pure helpers for options, rows, and count');
  check(appJs.includes("names.includes(selectedName) ? selectedName : ''"),
    'a selected name that vanished falls back to All');
  check(appJs.includes("activityRowsHtml(activityFilter(list, sel))"),
    'rows render filtered, through the unchanged row helper');
  check(appJs.includes("function activityRowsHtml(entries)"),
    'activityRowsHtml itself is untouched');
  check(appJs.includes("? 'signed in' : esc(e.action)} · ${esc(fmtActivityTime(e.created_at))}"),
    'row format is unchanged (Name / signed in · date time)');

  // --- client: the filter survives re-renders and the 30-second refresh -----
  check(appJs.includes("let activityFilterName = '';"),
    'filter choice is module-level state (survives re-renders in the page session)');
  check(appJs.includes('let lastActivityEntries = [];'),
    'last fetched entries are kept so the dropdown re-renders without a fetch');
  check(appJs.includes('wireActivityFilter();'),
    'dropdown change handler is wired when the Admin body renders');
  check(appJs.includes("sel.onchange = () => {") && appJs.includes('activityFilterName = sel.value;'),
    'changing the dropdown stores the choice, then re-renders the section');
  check(appJs.includes('function renderActivitySection()'),
    'one re-render helper serves both the dropdown and the refresh');
  check(appJs.includes("const wrap = document.getElementById('admin-activity');"),
    'refresh targets the section wrapper, not just the row list');
  const intervalAt = appJs.indexOf('refreshTimer = setInterval(async () => {', appJs.indexOf('// ---- admin activity: refresh every 30 seconds'));
  check(intervalAt !== -1, 'the 30-second activity interval still exists');
  const intervalBlock = appJs.slice(intervalAt, intervalAt + 600);
  check(intervalBlock.includes("lastActivityEntries = fresh;") && intervalBlock.includes('renderActivitySection();'),
    'each refresh stores the fresh entries and re-renders with the kept filter');
  check(intervalBlock.includes('}, 30000);'), 'the interval is still every 30 seconds');
  check(intervalBlock.includes("if (!wrap) return;"),
    'refresh is skipped while the section is closed');
  check(!intervalBlock.includes("list.innerHTML = activityRowsHtml(fresh);"),
    'refresh no longer writes raw rows (that reset the dropdown)');
  check(appJs.includes('lastActivityEntries = activity;'),
    'the first fetch stores the entries for the dropdown');

  // --- client: no names are hardcoded ------------------------------------------
  check(!appJs.includes("activityNames(['Alan Cortez'])") &&
    !/activityFilter\(entries, 'Alan Cortez'\)/.test(appJs),
    'no admin name is hardcoded in the filter');
  check(appJs.includes("GET /api/admin/activity") || appJs.includes("api('/api/admin/activity')"),
    'entries still come from /api/admin/activity (no server change)');

  // --- styles ------------------------------------------------------------------
  const css = fs.readFileSync(require.resolve('../public/styles.css'), 'utf8');
  check(css.includes('.activity-filter'), 'activity-filter row rule exists');
  check(css.includes('.activity-filter select'), 'dropdown width rule exists');

  console.log(`\nAll admin-activity-filter tests passed (${count} assertions).`);
  process.exit(0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
