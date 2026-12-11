// Check-in sheet replaces the old Print Court Sheet (Alan, 2026-12-04:
// "thats the one i want on the app instead of the other").
//
// Client (public/app.js): the Game Day Tools "Print Court Sheet" button
// (gt-sheet) now opens /check-in-sheet.html?league={leagueId}&session={sid}
// in a new tab. The old matches sheet — renderCourtSheet and its
// #/league/{id}/game/{sid}/sheet route, which printed court numbers plus
// every match with score blanks — is gone entirely.
//
// Page (public/check-in-sheet.html): the sheet prefers the server's stored
// schedule (data.groups) whenever it exists — the stored schedule is the
// source of truth and reflects rebuilds and walk-ins — and only falls back
// to a local split when groups is empty (schedule not built yet). The local
// split mirrors the server's current Court-1-top-5 rule (Court 1 = top 5,
// rest even with extras on the LAST courts). The sheet shows names and
// check-off boxes only — no DUPR ratings, no games or scores.
// Run: node scripts/test-check-in-sheet.js
const assert = require('assert');
const fs = require('fs');

let count = 0;
function check(cond, label) {
  count++;
  assert.ok(cond, label);
}

const appJs = fs.readFileSync(require.resolve('../public/app.js'), 'utf8');
const sheetHtml = fs.readFileSync(require.resolve('../public/check-in-sheet.html'), 'utf8');
const serverSchedule = require('../server/lib/schedule.js');

// --- the Sheet courts block is extractable and gives both functions ---
const block = sheetHtml.match(/\/\/ ---------- Sheet courts ----------[\s\S]*?\/\/ ---------- \/Sheet courts ----------/);
assert.ok(block, 'Sheet courts block must exist in public/check-in-sheet.html');
const fns = eval(`(function () { ${block[0]}\n; return { partitionCourts, sheetCourts, blankWriteInHtml, WRITEIN_COURTS, WRITEIN_SLOTS, isSheetLoaded }; })()`);

// --- (a) the Print Court Sheet button opens the check-in sheet in a new tab ---
check(appJs.includes('<button class="btn secondary" id="gt-sheet">Print Court Sheet</button>'), 'Game Day Tools keeps the Print Court Sheet button with that label');
check(!appJs.includes('gt-checkin'), 'no second check-in button was added');
{
  const handler = appJs.match(/getElementById\('gt-sheet'\)\.onclick = \(\) => \{[\s\S]*?\};/);
  assert.ok(handler, 'gt-sheet has a click handler');
  check(handler[0].includes("window.open(`/check-in-sheet.html?league=${league.id}&session=${sid()}`"), 'gt-sheet opens /check-in-sheet.html with the league and the selected session');
  check(handler[0].includes("'_blank'"), 'gt-sheet opens in a new tab');
  check(!handler[0].includes('/sheet'), 'gt-sheet no longer navigates to the old sheet route');
}
check(appJs.includes('The Court Sheet prints the check-in sheet'), 'tools fine print says the Court Sheet prints the check-in sheet');

// --- (b) the old matches sheet is gone ---
check(!appJs.includes('renderCourtSheet'), 'renderCourtSheet is gone');
check(!appJs.includes("parts[4] === 'sheet'"), 'the #/sheet route is gone');
check(!appJs.includes('/sheet'), 'no /sheet path is left anywhere in the app');
check(!appJs.includes('sheet-match'), 'no match rows with score blanks are rendered');
check(!appJs.includes('court-sheet'), 'no old court-sheet class is rendered');

// --- (c) the sheet uses data.groups when present ---
const playing = Array.from({ length: 10 }, (_, i) => ({ person_id: i + 1, name: `P${i + 1}`, rank: i + 1 }));
{
  // Groups arrive out of order and carry no rank — the sheet sorts by
  // court and looks the rank up from the opted-in list.
  const groups = [
    { court: 2, players: [{ person_id: 6, name: 'P6' }, { person_id: 7, name: 'P7' }, { person_id: 8, name: 'P8' }, { person_id: 9, name: 'P9' }, { person_id: 10, name: 'P10' }] },
    { court: 1, players: [{ person_id: 1, name: 'P1' }, { person_id: 2, name: 'P2' }, { person_id: 3, name: 'P3' }, { person_id: 4, name: 'P4' }, { person_id: 5, name: 'P5' }] },
  ];
  const { courts, warnings } = fns.sheetCourts(playing, groups);
  check(courts.length === 2, 'groups: two courts');
  check(courts[0].map((p) => p.name).join(',') === 'P1,P2,P3,P4,P5', 'groups: Court 1 is the first court even when it arrives second');
  check(courts[1].map((p) => p.name).join(',') === 'P6,P7,P8,P9,P10', 'groups: Court 2 follows');
  check(courts[0][0].rank === 1 && courts[1][4].rank === 10, 'groups: ranks are looked up from the opted-in list');
  check(warnings.length === 0, 'groups: no fallback warnings');
  // A stored schedule that is NOT the even split is honored as-is: the
  // Night 1 sheet is 5-5-5-6-6, which the old local split got wrong.
  const night1 = Array.from({ length: 27 }, (_, i) => ({ person_id: i + 1, name: `P${i + 1}`, rank: i + 1 }));
  const night1Groups = [
    { court: 1, players: night1.slice(0, 5) },
    { court: 2, players: night1.slice(5, 10) },
    { court: 3, players: night1.slice(10, 15) },
    { court: 4, players: night1.slice(15, 21) },
    { court: 5, players: night1.slice(21, 27) },
  ];
  const stored = fns.sheetCourts(night1, night1Groups);
  check(stored.courts.map((c) => c.length).join(',') === '5,5,5,6,6', 'groups: the stored 5-5-5-6-6 schedule is used as-is');
}
// --- (c) when groups is empty it falls back to the updated local split ---
{
  const twentySeven = Array.from({ length: 27 }, (_, i) => ({ person_id: i + 1, name: `P${i + 1}`, rank: i + 1 }));
  for (const groups of [null, undefined, []]) {
    const { courts } = fns.sheetCourts(twentySeven, groups);
    check(courts.map((c) => c.length).join(',') === '5,5,5,6,6', `fallback (${groups === null ? 'null' : groups === undefined ? 'undefined' : 'empty'} groups): 27 splits 5-5-5-6-6`);
    check(courts[0][0].name === 'P1' && courts[4][5].name === 'P27', 'fallback: courts follow standings order');
  }
  const twentyThree = Array.from({ length: 23 }, (_, i) => ({ person_id: i + 1, name: `P${i + 1}`, rank: i + 1 }));
  check(fns.sheetCourts(twentyThree, []).courts.map((c) => c.length).join(',') === '5,6,6,6', 'fallback: 23 splits 5-6-6-6 (extras on the last courts)');
  check(fns.sheetCourts(Array.from({ length: 3 }, (_, i) => ({ person_id: i + 1 })), []).courts.length === 0, 'fallback: fewer than 4 opted in builds no courts');
}
// --- the local split mirrors the server's current rule exactly ---
{
  const sizes = (players) => fns.partitionCourts(players).courts.map((c) => c.length).join(',');
  const serverSizes = (players) => serverSchedule.partitionCourts(players).courts.map((c) => c.length).join(',');
  for (const n of [4, 5, 6, 7, 8, 12, 18, 23, 24, 27, 30, 36]) {
    const players = Array.from({ length: n }, (_, i) => i + 1);
    check(sizes(players) === serverSizes(players), `local split matches the server for ${n} players (${serverSizes(players)})`);
  }
  check(sizes(Array.from({ length: 27 }, (_, i) => i + 1)) !== '6,6,5,5,5', 'the old even split (extras on the first courts) is gone');
}
check(sheetHtml.includes('sheetCourts(playing, data.groups)'), 'the page loads its courts from sheetCourts(playing, data.groups)');

// --- (d) names + checkboxes only ---
check(!sheetHtml.includes('dupr_rating'), 'the sheet never shows a DUPR rating');
check(!sheetHtml.includes('self-rated'), 'the sheet never shows a self-rated tag');
check(!sheetHtml.includes('sheet-match') && !sheetHtml.includes('Matches'), 'the sheet never renders matches');
check(!sheetHtml.includes('Round '), 'the sheet never renders rounds or scores');
check(sheetHtml.includes('<span class="name">') && sheetHtml.includes('<span class="box"></span>'), 'each row is a name with a check-off box');
check(sheetHtml.includes('window.print()'), 'the Print button is still there');
check(sheetHtml.includes('?league=${esc(leagueId)}&session=${esc(s.id)}'), 'the night links are still there');
check(sheetHtml.includes('Draft — opt-in closes') && sheetHtml.includes('Final — opt-in closed'), 'the Draft / Final note is still there');
check(sheetHtml.includes('YMCA, 601 26th Ave SE, Moultrie, GA 31768'), 'the YMCA address is still there');
check(sheetHtml.includes('Not enough players opted in to build courts yet'), 'the not-enough-players warning is still there');

// --- (e) two blank write-in courts at the end of the sheet ---
// Alan, 2026-12-04: "needs to be a tab for extra blank sheets, or add to
// exsisting" — added to the existing page (no tab), so the blank courts
// print along with the sheet. Spec is the Night 1 print sheet's page 4:
// two blank courts, six empty slots each, "Court" with a blank line for
// the number, each slot a write-in line with a check-off box.
{
  check(fns.WRITEIN_COURTS === 2 && fns.WRITEIN_SLOTS === 6, 'blank: exactly two blank courts with six slots each');
  const blank = fns.blankWriteInHtml();
  check((blank.match(/<div class="court">/g) || []).length === 2, 'blank: two blank courts');
  check((blank.match(/<span class="writeline"><\/span>/g) || []).length === 12, 'blank: twelve write-in lines (six per court)');
  check((blank.match(/<span class="box"><\/span>/g) || []).length === 12, 'blank: twelve check-off boxes (one per slot)');
  check((blank.match(/<h2>Court <span class="num-blank"><\/span><\/h2>/g) || []).length === 2, 'blank: each court header is "Court" with a blank number line and no printed number');
  check(!blank.includes('class="name"') && !blank.includes('class="rank"'), 'blank: no names or ranks in the blank section');
  check(!blank.includes('dupr') && !blank.includes('self-rated'), 'blank: no ratings in the blank section');
  check(!blank.includes('Matches') && !blank.includes('Round '), 'blank: no games or scores in the blank section');
  check(blank.includes('Write-in courts'), 'blank: a Write-in courts label introduces the section');
  const rows = blank.match(/<div class="row">[\s\S]*?<\/div>/g) || [];
  check(rows.length === 12 && rows.every((r) => r.includes('class="writeline"') && r.includes('class="box"')), 'blank: every slot is a write-in line with a check box');
  const courtsAt = sheetHtml.indexOf('courts.forEach');
  const blankAt = sheetHtml.indexOf('blankWriteInHtml();');
  const footerAt = sheetHtml.indexOf('class="footer"');
  check(courtsAt > -1 && blankAt > courtsAt && footerAt > blankAt, 'blank: the write-in section is inserted after the courts loop and before the footer');
  check(sheetHtml.includes('.writein { break-before: page; page-break-before: always; }'), 'blank: the write-in section starts on a fresh printed page');
  check(sheetHtml.includes('.row .writeline { flex: 1; border-bottom: 1.5px solid #999; height: 26px; }'), 'blank: the write-in line renders as a horizontal line');
  check(sheetHtml.includes('.court h2 .num-blank { display: inline-block; min-width: 64px; border-bottom: 2px solid #111; height: 20px; vertical-align: bottom; }'), 'blank: the court-number blank renders as a horizontal line');
  check(sheetHtml.includes('<span class="rank">${esc(p.rank)}</span><span class="name">${esc(p.name)}</span><span class="box"></span>'), 'real courts: each row is still rank + name + check-off box');
}

// --- (f) print reliability: the blank page was the loading state ---
// Alan, 2026-12-04 (reported twice): printing the sheet produced only
// one blank page. Diagnosis (verified): the page takes ~30 seconds to load
// on a cold start and he printed while it still said "Loading the
// check-in sheet…" — a print-to-PDF of the FULLY LOADED page came out 2
// pages with all courts/names + the blank write-in courts, so the loaded
// page prints fine. The page's own Print button only renders after load,
// but the browser's print (Cmd/Ctrl+P) can be hit before load finishes.
{
  // (a) the loading text tells him to wait for the names before printing,
  // so an early print says what to do instead of looking blank.
  check(sheetHtml.includes('<p class="loading">Loading the check-in sheet… Please wait for the names to appear before printing.</p>'), 'loading text tells him to wait for the names before printing');
  check(!sheetHtml.includes('<p class="loading">Loading the check-in sheet…</p>'), 'the bare loading text is gone');

  // (b) isSheetLoaded is true only once court blocks have rendered.
  check(typeof fns.isSheetLoaded === 'function', 'isSheetLoaded is extracted and callable');
  check(fns.isSheetLoaded('<p class="loading">Loading the check-in sheet… Please wait for the names to appear before printing.</p>') === false, 'loaded check: the loading placeholder is not loaded');
  check(fns.isSheetLoaded('') === false, 'loaded check: empty sheet is not loaded');
  check(fns.isSheetLoaded(null) === false && fns.isSheetLoaded(undefined) === false, 'loaded check: a missing sheet is not loaded');
  check(fns.isSheetLoaded('<p class="error">Could not load the sheet (league 500). The app can take about 30 seconds to wake up — wait a moment and refresh.</p>') === false, 'loaded check: the fetch-error state is not loaded');
  check(fns.isSheetLoaded('<h1>League — Check-in</h1><div class="court"><h2>Court 1</h2></div>') === true, 'loaded check: a rendered court is loaded');
  check(fns.isSheetLoaded(fns.blankWriteInHtml()) === true, 'loaded check: the write-in courts alone count as loaded (they render even when fewer than 4 opted in)');
  const loadedSample = '<h1>League — Check-in</h1><div class="toolbar"><button onclick="window.print()">Print this sheet</button></div><div class="court"><h2>Court 1</h2><div class="row"><span class="rank">1</span><span class="name">P1</span><span class="box"></span></div></div>' + fns.blankWriteInHtml() + '<p class="footer">5 opted in</p>';
  check(fns.isSheetLoaded(loadedSample) === true, 'loaded check: a fully rendered sheet (courts + write-in + footer) is loaded');

  // (c) the beforeprint guard is wired up and warns only when not loaded.
  check(sheetHtml.includes("window.addEventListener('beforeprint'"), 'beforeprint guard is wired up');
  const guard = sheetHtml.match(/window\.addEventListener\('beforeprint', \(\) => \{[\s\S]*?\}\);/);
  assert.ok(guard, 'the beforeprint handler exists');
  check(guard[0].includes('isSheetLoaded'), 'beforeprint guard checks whether the sheet has loaded');
  check(guard[0].includes("alert('The check-in sheet is still loading — please wait for the names to appear before printing.')"), 'beforeprint guard alerts him to wait for the names when the sheet has not loaded');
  check(guard[0].includes("document.getElementById('sheet')"), 'beforeprint guard reads the #sheet element');
  check(sheetHtml.indexOf("window.addEventListener('beforeprint'") < sheetHtml.indexOf('load();'), 'beforeprint guard is registered before load() starts');

  // (d) the loaded page's print output is unchanged: courts + names +
  // blank write-in courts, with the same print CSS.
  check(sheetHtml.includes('@media print'), 'print CSS is still there');
  check(sheetHtml.includes('.toolbar, .note.draft { display: none !important; }'), 'print still hides only the toolbar and the draft note');
  check(sheetHtml.includes('.writein { break-before: page; page-break-before: always; }'), 'print still starts the write-in section on a fresh page');
  check(sheetHtml.includes('.court { margin: 0 0 22px; page-break-inside: avoid; }'), 'print still keeps each court on one page');
  check(sheetHtml.includes('courts.forEach') && sheetHtml.includes('blankWriteInHtml();'), 'the loaded sheet still renders the real courts and then the write-in courts');
  check((sheetHtml.match(/display: none/g) || []).length === 1, 'nothing else is hidden in print');
  // (e) Safari blank-print hardening (Alan, 2026-12-11): preview was
  // correct but physical pages were blank. Force light, black-on-white
  // print output and table rows instead of flex rows in print.
  check(sheetHtml.includes('<meta name="color-scheme" content="light">'), 'print: page declares a light color scheme');
  check(sheetHtml.includes(':root { color-scheme: light; }'), 'print: CSS forces the light color scheme');
  check(sheetHtml.includes('@page { size: Letter portrait; margin: 0.45in; }'), 'print: Letter portrait page setup is explicit');
  check(sheetHtml.includes('html, body { background: #fff !important; color: #000 !important; }'), 'print: body is forced black on white');
  check(sheetHtml.includes('#sheet, #sheet * {'), 'print: sheet descendants are forced to print colors');
  check(sheetHtml.includes('color: #000 !important;'), 'print: sheet text is forced black');
  check(sheetHtml.includes('-webkit-print-color-adjust: exact;'), 'print: Safari print color adjustment is exact');
  check(sheetHtml.includes('print-color-adjust: exact;'), 'print: standard print color adjustment is exact');
  check(sheetHtml.includes('visibility: visible !important;'), 'print: sheet visibility is forced visible');
  check(sheetHtml.includes('opacity: 1 !important;'), 'print: sheet opacity is forced opaque');
  check(sheetHtml.includes('.row {\n      display: table;'), 'print: player rows use table layout instead of flex');
}

console.log(`test-check-in-sheet: ${count} checks passed`);
