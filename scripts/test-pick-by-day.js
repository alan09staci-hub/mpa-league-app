'use strict';
// Pick-by-day game days (2026-11-28).
//
// The Create-a-League form offers two ways to set the 8 game days:
// "Same day every week" (pick a day, generate 8 weekly dates, edit any
// week — the original flow) and "Pick each day" (choose all 8 dates
// yourself, so they can be different weekdays, e.g. Thu Dec 3, Fri Dec 4,
// Mon Dec 7, Thu Dec 10, Fri Dec 11). The Day dropdown stays as the
// league's nominal day in both modes. Sessions are labeled by their own
// date's weekday, so a mixed-weekday league reads Thursday Night /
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
const { weeklyGameDates, clPickDatesHtml, clPickError } = eval(
  `(function () { ${block[0]}\n; return { weeklyGameDates, clPickDatesHtml, clPickError }; })()`);

// --- Same-day mode still generates 8 weekly dates ---
const thurs = weeklyGameDates('2026-11-30', 'Thursday');
check(thurs.length === 8, `weekly mode generates 8 dates (got ${thurs.length})`);
check(thurs[0] === '2026-12-03', `first Thursday on/after Mon Nov 30 is Dec 3 (got ${thurs[0]})`);
check(thurs[7] === '2027-01-21', `eighth Thursday is Jan 21 (got ${thurs[7]})`);
check(thurs.every((d) => new Date(d + 'T12:00:00Z').getUTCDay() === 4), 'all 8 weekly dates are Thursdays');
check(weeklyGameDates('2026-12-03', 'Thursday')[0] === '2026-12-03', 'start on the day itself keeps that day');
check(weeklyGameDates('2026-12-03', 'Monday')[0] === '2026-12-07', 'Monday after Thu Dec 3 is Mon Dec 7');

// --- Pick-each-day mode renders 8 empty date inputs ---
const pickHtml = clPickDatesHtml();
const pickInputs = pickHtml.match(/<input type="date" class="cl-date">/g) || [];
check(pickInputs.length === 8, `pick mode renders 8 date inputs (got ${pickInputs.length})`);
for (let i = 1; i <= 8; i++) {
  check(pickHtml.includes(`Week ${i}`), `pick mode labels Week ${i}`);
}
check(!pickHtml.includes('value="'), 'pick mode inputs start empty (no prefilled dates)');

// --- Pick mode needs all 8 dates; weekly mode never blocks on dates ---
check(clPickError('pick', 5) === 'Pick all 8 game days before creating the league.',
  'pick mode with 5 dates errors');
check(clPickError('pick', 0) !== null, 'pick mode with no dates errors');
check(clPickError('pick', 8) === null, 'pick mode with all 8 dates passes');
check(clPickError('weekly', 0) === null, 'weekly mode with no dates generated passes (server fills them in)');
check(clPickError('weekly', 3) === null, 'weekly mode with edited dates passes');

// --- The form wires the mode choice to the helpers ---
check(appJs.includes('<select id="cl-date-mode">'), 'form has the date-mode select');
check(appJs.includes('<option value="weekly" selected>Same day every week</option>'), 'weekly is the default mode');
check(appJs.includes('<option value="pick">Pick each day</option>'), 'pick-each-day is the other mode');
check(appJs.includes('datesBox.innerHTML = clPickDatesHtml()'), 'pick mode renders the 8 inputs');
check(appJs.includes('datesBox.innerHTML = weeklyHtml'), 'switching back restores the weekly placeholder');
check(appJs.includes('clPickError(modeEl'), 'submit validates pick mode before creating');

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
