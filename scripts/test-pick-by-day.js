'use strict';
// Pick-by-day game days (2026-11-28).
//
// The Create-a-League form offers two ways to set the 8 game days:
// "Same day every week" (pick a day, generate 8 weekly dates, edit any
// week — the original flow) and "Pick each day" (pick how many game days
// you want, 2–8, then choose each date yourself, so they can be different
// weekdays, e.g. Thu Dec 3, Fri Dec 4, Mon Dec 7, Thu Dec 10, Fri Dec 11).
// The picked days are padded to a full 8-date season, weekly from the
// last pick, behind the scenes — the server still needs exactly 8 dates —
// but the form shows only the N picked inputs, never the padded weeks. The Day dropdown stays as the league's
// nominal day in both modes. Sessions are labeled by their own date's
// weekday, so a mixed-weekday league reads Thursday Night /
// Friday Night / Monday Night as the dates fall. Run:
//   node scripts/test-pick-by-day.js
const assert = require('assert');
const fs = require('fs');

let count = 0;
function check(cond, label) {
  count++;
  assert.ok(cond, label);
}

const appJs = fs.readFileSync(require.resolve('../public/app.js'), 'utf8');

// --- Extract the real helpers from the client source and run them ---
const block = appJs.match(/\/\/ ---------- Create-a-league game days ----------[\s\S]*?\/\/ ---------- \/Create-a-league game days ----------/);
assert.ok(block, 'game-days helper block must exist in public/app.js');
const { weeklyGameDates, clPickDatesHtml, clPickError, padGameDates, clPickCount } = eval(
  `(function () { ${block[0]}\n; return { weeklyGameDates, clPickDatesHtml, clPickError, padGameDates, clPickCount }; })()`);

// --- Same-day mode still generates 8 weekly dates ---
const thurs = weeklyGameDates('2026-11-30', 'Thursday');
check(thurs.length === 8, `weekly mode generates 8 dates (got ${thurs.length})`);
check(thurs[0] === '2026-12-03', `first Thursday on/after Mon Nov 30 is Dec 3 (got ${thurs[0]})`);
check(thurs[7] === '2027-01-21', `eighth Thursday is Jan 21 (got ${thurs[7]})`);
check(thurs.every((d) => new Date(d + 'T12:00:00Z').getUTCDay() === 4), 'all 8 weekly dates are Thursdays');
check(weeklyGameDates('2026-12-03', 'Thursday')[0] === '2026-12-03', 'start on the day itself keeps that day');
check(weeklyGameDates('2026-12-03', 'Monday')[0] === '2026-12-07', 'Monday after Thu Dec 3 is Mon Dec 7');

// --- "How many game days?" clamps to 2–8, default 5 ---
check(clPickCount(5) === 5, 'count 5 stays 5');
check(clPickCount() === 5, 'no count defaults to 5');
check(clPickCount('') === 5, 'blank count defaults to 5');
check(clPickCount(1) === 2, 'count 1 clamps up to 2');
check(clPickCount(9) === 8, 'count 9 clamps down to 8');
check(clPickCount('3') === 3, 'count "3" parses to 3');

// --- Pick-each-day mode renders exactly N editable inputs, nothing more ---
const pickHtml = clPickDatesHtml(); // default: 5
const pickInputs = pickHtml.match(/<input type="date" id="cl-date-\d+" class="cl-date"/g) || [];
check(pickInputs.length === 5, `default pick mode renders 5 editable inputs (got ${pickInputs.length})`);
check(!pickHtml.includes('cl-date-auto'), 'pick mode shows no auto-filled rows — 5 picked means 5 inputs');
check(!pickHtml.includes('filled in automatically'), 'pick mode shows no filled-in labels');
for (let i = 1; i <= 5; i++) {
  check(pickHtml.includes(`Week ${i}</label>`), `pick mode labels editable Week ${i}`);
}
check(!pickHtml.includes('Week 6'), 'pick mode shows no Week 6 when 5 are picked');
check(!pickHtml.includes('value="2026'), 'pick mode inputs start empty (no prefilled dates)');

const twoHtml = clPickDatesHtml(2);
check((twoHtml.match(/<input type="date" id="cl-date-\d+" class="cl-date"/g) || []).length === 2, 'count 2 renders 2 editable inputs');
check(!twoHtml.includes('cl-date-auto'), 'count 2 shows no auto-filled rows');
const threeHtml = clPickDatesHtml(3);
check((threeHtml.match(/<input type="date" id="cl-date-\d+" class="cl-date"/g) || []).length === 3, 'count 3 renders 3 editable inputs');
check(!threeHtml.includes('Week 4'), 'count 3 shows no Week 4');
const eightHtml = clPickDatesHtml(8);
check((eightHtml.match(/<input type="date" id="cl-date-\d+" class="cl-date"/g) || []).length === 8, 'count 8 renders 8 editable inputs');
check(!eightHtml.includes('cl-date-auto'), 'count 8 shows no auto-filled rows either');

// --- Padding: weekly from the last pick, same weekday ---
const five = ['2026-12-03', '2026-12-04', '2026-12-07', '2026-12-10', '2026-12-11'];
const padded = padGameDates(five);
check(padded.length === 8, `5 picks pad to 8 (got ${padded.length})`);
check(padded.slice(5).join(',') === '2026-12-18,2026-12-25,2027-01-01',
  `5 picks ending Fri Dec 11 pad to Dec 18, Dec 25, Jan 1 (got ${padded.slice(5).join(',')})`);
check(padded.slice(0, 5).join(',') === five.join(','), 'padding keeps the picked dates first, in order');
check(padGameDates(five.slice(0, 2)).join(',') ===
  '2026-12-03,2026-12-04,2026-12-11,2026-12-18,2026-12-25,2027-01-01,2027-01-08,2027-01-15',
  '2 picks pad weekly from the last pick (Dec 4)');
check(padGameDates(['2026-12-03', '2026-12-04', '2026-12-07', '2026-12-10', '2026-12-11', '2026-12-17', '2026-12-18', '2026-12-21']).length === 8, '8 picks need no padding');
check(padGameDates([]).length === 0, 'no picks pad to nothing (no crash)');

// --- The padded dates never show in the form — only the picks do ---
const filledHtml = clPickDatesHtml(5, five);
check(filledHtml.includes('value="2026-12-03"'), 'picked Dec 3 keeps its value');
check(filledHtml.includes('value="2026-12-11"'), 'picked Dec 11 keeps its value');
check(!filledHtml.includes('value="2026-12-18"'), 'padded Dec 18 does not show in the form');
check(!filledHtml.includes('value="2026-12-25"'), 'padded Dec 25 does not show in the form');
check(!filledHtml.includes('value="2027-01-01"'), 'padded Jan 1 does not show in the form');
check((filledHtml.match(/<input type="date" id="cl-date-\d+" class="cl-date"/g) || []).length === 5, 'filled form shows exactly the 5 picked inputs');
check(!filledHtml.includes('cl-date-auto'), 'filled form has no auto-filled rows');

// --- Pick mode errors only on an empty shown date, naming the count ---
check(clPickError('pick', 5, 3) === 'Fill in all 5 game days before creating the league.',
  'pick mode with 3 of 5 dates errors, naming the count');
check(clPickError('pick', 5, 0) !== null, 'pick mode with no dates errors');
check(clPickError('pick', 5, 5) === null, 'pick mode with all 5 dates passes — fewer than 8 is fine');
check(clPickError('pick', 2, 2) === null, 'pick mode with all 2 dates passes');
check(clPickError('pick', 8, 8) === null, 'pick mode with all 8 dates passes');
check(clPickError('weekly', 5, 0) === null, 'weekly mode with no dates generated passes (server fills them in)');
check(clPickError('weekly', 3, 0) === null, 'weekly mode with edited dates passes');
check(!appJs.includes('Pick all 8 game days'), 'the old "pick all 8" error is gone');

// --- The form wires the mode choice to the helpers ---
check(appJs.includes('<select id="cl-date-mode">'), 'form has the date-mode select');
check(appJs.includes('<option value="weekly" selected>Same day every week</option>'), 'weekly is the default mode');
check(appJs.includes('<option value="pick">Pick each day</option>'), 'pick-each-day is the other mode');
check(appJs.includes('id="cl-pick-count"'), 'form has the how-many-game-days control');
check(appJs.includes('value="5" min="2" max="8"'), 'count control defaults to 5, min 2, max 8');
check(appJs.includes('id="cl-pick-count-wrap" style="display:none"'), 'count control is hidden until pick mode');
check(appJs.includes("if (countWrap) countWrap.style.display = '';"), 'pick mode shows the count control');
check(appJs.includes("if (countWrap) countWrap.style.display = 'none';"), 'weekly mode hides the count control');
check(appJs.includes('datesBox.innerHTML = clPickDatesHtml(pickCount(), pickDates())'), 'pick mode renders N inputs, keeping entered dates');
check(appJs.includes('countInput.onchange'), 'changing the count re-renders the inputs');
check(appJs.includes("datesBox.addEventListener('input', refreshAuto)"), 'picked dates keep the season start/stop in step');
check(appJs.includes('gameDates = padGameDates(dateInputs)'), 'submit pads the picked days to 8');
check(appJs.includes('startDate = gameDates[0];'), 'pick mode start follows the first picked date');
check(appJs.includes('stopDate = gameDates[gameDates.length - 1];'), 'pick mode stop follows the last padded date');
check(appJs.includes('clPickError(mode, clPickCount('), 'submit validates pick mode before creating');

// --- The 'el' prefix generalizes the pick-dates renderer for the edit form ---
const elHtml = clPickDatesHtml(5, five, 'el');
check((elHtml.match(/<input type="date" id="el-date-\d+" class="el-date"/g) || []).length === 5, 'el prefix renders 5 editable el-date inputs');
check(!elHtml.includes('el-date-auto'), 'el prefix shows no auto-filled rows — edit shows only the picked nights');
check(!elHtml.includes('value="2026-12-18"'), 'el prefix does not show the padded Dec 18 value');
check(elHtml.includes('value="2026-12-03"'), 'el prefix keeps the picked Dec 3 value');
const elDefault = clPickDatesHtml(5, five);
check(elDefault.includes('class="cl-date"'), 'no prefix still renders cl-date inputs (create unchanged)');

// --- visibleSessions: player-facing lists show only picked nights ---
const visFn = appJs.match(/function visibleSessions\(sessions\) \{[\s\S]*?\n\}/);
assert.ok(visFn, 'visibleSessions helper must exist in public/app.js');
const visibleSessions = eval(`(function () { ${visFn[0]}\n; return visibleSessions; })()`);
const allSessions = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => ({ session_number: n, auto_filled: n > 5 }));
check(visibleSessions(allSessions).length === 5, 'visibleSessions drops the 3 filled weeks, keeps 5');
check(visibleSessions(allSessions).every((s) => !s.auto_filled), 'visibleSessions keeps only non-filled sessions');
check(visibleSessions([]).length === 0, 'visibleSessions handles no sessions');
check(visibleSessions(null).length === 0, 'visibleSessions handles null sessions');
check(visibleSessions(allSessions.slice(0, 5)).length === 5, 'visibleSessions keeps all 5 when none are filled');

// --- The player-facing lists use visibleSessions; Admin tools keep all ---
check(appJs.includes('const shown = visibleSessions(sessions);'), 'league page next line uses visibleSessions');
check(appJs.includes('for (const s of visibleSessions(sessions))'), 'schedule tab lists only visible sessions');
check(appJs.includes('${visibleSessions(sessions).map((s) =>'), 'all-days modal lists only visible sessions');
check(appJs.includes('const shown = [...visibleSessions(sessions)].sort('), 'announce draft builds from visible sessions only (fillers dropped, sorted)');
check(appJs.includes('const dayLines = shown.map((s) => {'), 'announce draft game days list only visible sessions');
check((appJs.match(/s\.auto_filled \? ' · filled in automatically' : ''/g) || []).length === 2,
  'Admin game-day tools mark filled sessions in both pickers');

// --- The edit form mirrors the create form ---
for (const id of ['el-max', 'el-date-mode', 'el-pick-count', 'el-gen-dates', 'el-dates']) {
  check(appJs.includes(`id="${id}"`), `edit form has ${id}`);
}
check(appJs.includes("clPickDatesHtml(picked.length, picked, 'el')"), 'edit form prefills picked dates with the el prefix');
check(appJs.includes("clPickDatesHtml(elPickCount(), elPickDates(), 'el')"), 'edit pick mode renders with the el prefix');
check(appJs.includes("maxPlayers: +document.getElementById('el-max').value || 36"), 'edit save sends maxPlayers');
check(appJs.includes('body.gameDates = gameDates;'), 'edit save sends gameDates when dates changed');
check(appJs.includes('body.pickedCount = pickedCount;'), 'edit save sends pickedCount when dates changed');
check(appJs.includes("gameDates.join(',') !== editOriginalDates.join(',')"), 'edit save only sends dates when they changed');
check(appJs.includes("document.getElementById('el-max').value = l.max_players || 36"), 'edit form prefills Max players from the league');

// --- Server: the session payload and lists carry the flag ---
const apiJs = fs.readFileSync(require.resolve('../server/routes/api.js'), 'utf8');
check(apiJs.includes('auto_filled: Boolean(s.auto_filled),'), 'league detail sessions carry auto_filled');
check(apiJs.includes("!s.auto_filled && !isCancelled(s) && effectiveStatus(s, now) !== 'completed'"), 'league detail current skips filled and cancelled weeks');
check(apiJs.includes('SELECT league_id, date FROM sessions WHERE auto_filled = TRUE'), 'leagues list fetches filled weeks to filter game_dates');
check(apiJs.includes('nl.game_dates = nl.game_dates.filter((d) => !f.has(d))'), 'leagues list drops filled weeks from game_dates');
const leagueJs = fs.readFileSync(require.resolve('../server/lib/league.js'), 'utf8');
check(leagueJs.includes("!s.auto_filled && !isCancelled(s) && effectiveStatus(s, now) !== 'completed'"), 'standings current session skips filled and cancelled weeks');
check(leagueJs.includes('INSERT INTO sessions (league_id, session_number, date, starts_at, label, auto_filled)'), 'session inserts write auto_filled');
const peopleJs = fs.readFileSync(require.resolve('../server/routes/people.js'), 'utf8');
check(peopleJs.includes('auto_filled: Boolean(s.auto_filled),'), 'announce sessions carry auto_filled');
check(peopleJs.includes("push('max_players', maxPlayers)"), 'PATCH handler accepts maxPlayers');
check(peopleJs.includes('await regenerateSessions(client, league, newDates, newPickedCount'), 'PATCH handler regenerates sessions on date change');
check(peopleJs.includes("Game days can't be changed — "), 'PATCH handler rejects date changes once play has started');

// --- Migration 019: the flag + league 5 backfill ---
const mig019 = fs.readFileSync(require.resolve('../server/migrations/019_auto_filled_sessions.sql'), 'utf8');
check(/ADD COLUMN IF NOT EXISTS auto_filled BOOLEAN NOT NULL DEFAULT FALSE/.test(mig019), 'migration 019 adds auto_filled to sessions');
check(mig019.includes('UPDATE sessions SET auto_filled = TRUE'), 'migration 019 backfills filled sessions');
check(mig019.includes("league_id = 5 AND date > '2026-12-11'"), "migration 019 backfills league 5's Dec 18, Dec 25, Jan 1 sessions");

// --- Misses: filled weeks can never count (they never complete) ---
const standingsJs = fs.readFileSync(require.resolve('../server/lib/standings.js'), 'utf8');
check(standingsJs.includes("if (s.status !== 'completed') continue;"), 'miss count skips non-completed sessions, so auto-filled weeks never count as misses');

// --- Create sends pickedCount so the server can mark the fillers ---
check(appJs.includes('payload.pickedCount = pickedCount;'), 'create payload sends pickedCount');

// --- Server: weekday labels + create with a fake client ---
const { createLeagueWithSessions, weeklyDates, weekdayName, canChangeGameDays, regenerateSessions } = require('../server/lib/league');

check(weekdayName('2026-12-03') === 'Thursday', 'Dec 3 2026 is Thursday');
check(weekdayName('2026-12-04') === 'Friday', 'Dec 4 2026 is Friday');
check(weekdayName('2026-12-07') === 'Monday', 'Dec 7 2026 is Monday');

async function createWithFakeClient(fields) {
  const calls = [];
  const fakeClient = {
    query: async (text, params) => {
      calls.push({ text, params });
      if (text.includes('INSERT INTO leagues')) return { rows: [{ id: 99 }] };
      return { rows: [] };
    },
  };
  await createLeagueWithSessions(fakeClient, fields);
  return calls.filter((c) => c.text.includes('INSERT INTO sessions'));
}

(async () => {
  const mixed = ['2026-12-03', '2026-12-04', '2026-12-07', '2026-12-10',
    '2026-12-11', '2026-12-17', '2026-12-18', '2026-12-21'];
  const base = {
    name: 'Test League', type: 'Open', skill: 'Open', format: 'Coed Doubles',
    day: 'Thursday', time: '18:30', startDate: '2026-12-03', stopDate: '2027-01-21',
  };
  const mixedCalls = await createWithFakeClient({ ...base, gameDates: mixed });
  check(mixedCalls.length === 8, `mixed-weekday league creates 8 sessions (got ${mixedCalls.length})`);
  check(mixedCalls.map((c) => c.params[4]).join('|') ===
    'Thursday Night|Friday Night|Monday Night|Thursday Night|Friday Night|Thursday Night|Friday Night|Monday Night',
    `mixed-weekday labels follow each date: ${mixedCalls.map((c) => c.params[4]).join(', ')}`);
  check(mixedCalls.map((c) => c.params[1]).join(',') === '1,2,3,4,5,6,7,8', 'sessions numbered 1..8');
  check(mixedCalls.map((c) => c.params[2]).join(',') === mixed.join(','), 'session dates are the picked dates');

  // Same-day league: all 8 labels are the same weekday (existing behavior).
  const sameDay = weeklyDates('2026-12-03', 8);
  check(sameDay.length === 8 && sameDay[0] === '2026-12-03', 'server weeklyDates starts on the start date');
  const sameCalls = await createWithFakeClient({ ...base, gameDates: sameDay });
  check(sameCalls.every((c) => c.params[4] === 'Thursday Night'),
    'same-day league labels every session Thursday Night');

  // The exactly-8 rule is unchanged.
  let threw = null;
  try {
    await createWithFakeClient({ ...base, gameDates: mixed.slice(0, 5) });
  } catch (e) { threw = e; }
  check(threw && threw.status === 400, '5 game dates still rejected with a 400');

  // pickedCount marks the padded weeks auto-filled at creation.
  const pick5Calls = await createWithFakeClient({ ...base, gameDates: padded, pickedCount: 5 });
  check(pick5Calls.length === 8, 'pickedCount 5 still creates 8 sessions');
  check(pick5Calls.map((c) => c.params[5]).join(',') === 'false,false,false,false,false,true,true,true',
    `pickedCount 5 marks sessions 6-8 auto-filled, 1-5 not (got ${pick5Calls.map((c) => c.params[5]).join(',')})`);
  const weeklyCalls = await createWithFakeClient({ ...base, gameDates: weeklyDates('2026-12-03', 8) });
  check(weeklyCalls.every((c) => c.params[5] === false), 'weekly mode (no pickedCount) marks nothing auto-filled');
  const pick8Calls = await createWithFakeClient({ ...base, gameDates: mixed, pickedCount: 8 });
  check(pick8Calls.every((c) => c.params[5] === false), 'pickedCount 8 marks nothing auto-filled');

  // --- Edit date-change guard: only before play starts ---
  function countsClient({ started = 0, scored = 0, opted = 0 }) {
    return {
      query: async (text) => {
        if (text.includes('FROM session_players')) return { rows: [{ n: opted }] };
        if (text.includes('FROM matches')) return { rows: [{ n: scored }] };
        if (text.includes('FROM sessions')) return { rows: [{ n: started }] };
        return { rows: [] };
      },
    };
  }
  const fresh = await canChangeGameDays(countsClient({}), 5);
  check(fresh.ok === true && fresh.blockers.length === 0, 'fresh league (nothing played, scored or opted in) allows date changes');
  const played = await canChangeGameDays(countsClient({ started: 1 }), 5);
  check(played.ok === false && played.blockers.length === 1, 'a played/started game day blocks date changes');
  const scored = await canChangeGameDays(countsClient({ scored: 3 }), 5);
  check(scored.ok === false, 'scored matches block date changes');
  const opted = await canChangeGameDays(countsClient({ opted: 4 }), 5);
  check(opted.ok === false, 'opted-in players block date changes');
  const allBlocked = await canChangeGameDays(countsClient({ started: 2, scored: 1, opted: 3 }), 5);
  check(allBlocked.ok === false && allBlocked.blockers.length === 3, 'all three blockers are reported together');

  // --- Regeneration: delete + re-insert from the new dates ---
  const regenCalls = [];
  const regenClient = {
    query: async (text, params) => { regenCalls.push({ text, params }); return { rows: [] }; },
  };
  await regenerateSessions(regenClient, { id: 5, time: '18:30' }, padded, 5, '18:30');
  check(regenCalls[0].text.startsWith('DELETE FROM sessions'), 'regeneration deletes the old sessions first');
  const regenInserts = regenCalls.filter((c) => c.text.includes('INSERT INTO sessions'));
  check(regenInserts.length === 8, `regeneration re-inserts 8 sessions (got ${regenInserts.length})`);
  check(regenInserts.map((c) => c.params[5]).join(',') === 'false,false,false,false,false,true,true,true',
    'regeneration marks sessions 6-8 auto-filled for pickedCount 5');
  check(regenInserts.map((c) => c.params[4]).join('|') ===
    'Thursday Night|Friday Night|Monday Night|Thursday Night|Friday Night|Friday Night|Friday Night|Friday Night',
    `regeneration labels follow each new date's weekday: ${regenInserts.map((c) => c.params[4]).join(', ')}`);
  const regenUpdate = regenCalls.find((c) => c.text.includes('UPDATE leagues SET game_dates'));
  assert.ok(regenUpdate, 'regeneration updates the league game_dates');
  check(regenUpdate.params[1] === '2026-12-03' && regenUpdate.params[2] === '2027-01-01',
    'regeneration sets start/stop from the new dates');

  console.log(`test-pick-by-day: ${count} assertions passed`);
})().catch((e) => { console.error(e); process.exit(1); });
