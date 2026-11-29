'use strict';
// Pick-by-day game days (2026-11-28).
//
// The Create-a-League form offers two ways to set the 8 game days:
// "Same day every week" (pick a day, generate 8 weekly dates, edit any
// week — the original flow) and "Pick each day" (pick how many game days
// you want, 2–8, then choose each date yourself, so they can be different
// weekdays, e.g. Thu Dec 3, Fri Dec 4, Mon Dec 7, Thu Dec 10, Fri Dec 11).
// The picked days are padded to a full 8-date season, weekly from the
// last pick, and the padded weeks show read-only in the form — the server
// still needs exactly 8 dates. The Day dropdown stays as the league's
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

// --- Pick-each-day mode renders N editable inputs + the padded weeks ---
const pickHtml = clPickDatesHtml(); // default: 5
const pickInputs = pickHtml.match(/<input type="date" class="cl-date"/g) || [];
check(pickInputs.length === 5, `default pick mode renders 5 editable inputs (got ${pickInputs.length})`);
const pickAutos = pickHtml.match(/<input type="date" class="cl-date-auto"[^>]*disabled>/g) || [];
check(pickAutos.length === 3, `default pick mode renders 3 read-only padded weeks (got ${pickAutos.length})`);
for (let i = 1; i <= 5; i++) {
  check(pickHtml.includes(`Week ${i}</label>`), `pick mode labels editable Week ${i}`);
}
check(pickHtml.includes('Week 6 — filled in automatically'), 'padded weeks are labelled as filled in automatically');
check(!pickHtml.includes('value="2026'), 'pick mode inputs start empty (no prefilled dates)');

const twoHtml = clPickDatesHtml(2);
check((twoHtml.match(/<input type="date" class="cl-date"/g) || []).length === 2, 'count 2 renders 2 editable inputs');
check((twoHtml.match(/class="cl-date-auto"/g) || []).length === 6, 'count 2 renders 6 padded weeks');
const eightHtml = clPickDatesHtml(8);
check((eightHtml.match(/<input type="date" class="cl-date"/g) || []).length === 8, 'count 8 renders 8 editable inputs');
check(!eightHtml.includes('cl-date-auto'), 'count 8 needs no padding');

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

// --- The padded dates show read-only in the form ---
const filledHtml = clPickDatesHtml(5, five);
check(filledHtml.includes('value="2026-12-18"'), 'padded Dec 18 shows in the form');
check(filledHtml.includes('value="2026-12-25"'), 'padded Dec 25 shows in the form');
check(filledHtml.includes('value="2027-01-01"'), 'padded Jan 1 shows in the form');
check(filledHtml.includes('value="2026-12-03"'), 'picked Dec 3 keeps its value');
check(filledHtml.includes('class="cl-date-auto"'), 'padded rows use the read-only class');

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
check(appJs.includes("datesBox.addEventListener('input', refreshAuto)"), 'picked dates live-update the padded weeks');
check(appJs.includes('gameDates = padGameDates(dateInputs)'), 'submit pads the picked days to 8');
check(appJs.includes('startDate = gameDates[0];'), 'pick mode start follows the first picked date');
check(appJs.includes('stopDate = gameDates[gameDates.length - 1];'), 'pick mode stop follows the last padded date');
check(appJs.includes('clPickError(mode, clPickCount('), 'submit validates pick mode before creating');

// --- Server: weekday labels + create with a fake client ---
const { createLeagueWithSessions, weeklyDates, weekdayName } = require('../server/lib/league');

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

  console.log(`test-pick-by-day: ${count} assertions passed`);
})().catch((e) => { console.error(e); process.exit(1); });
