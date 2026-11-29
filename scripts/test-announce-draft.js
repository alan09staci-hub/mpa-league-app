// Announce drafts for one league — the draft wording follows the nights
// the players actually see (visibleSessions: filler weeks dropped), and
// a "Free league" checkbox leaves the fee out.
//
// Covered: nights label (8 -> "8 weeks", 5 -> "5 nights", 1 -> "1 night"),
// weekday word (one shared weekday keeps it, mixed weekdays drop it),
// date range ending at the last visible night, free on (no $20/$40 and
// no ReClique anywhere in either draft; free lines present), free off
// (the standard 8-week draft is byte-identical to the golden captured
// from the pre-change code). All-open-leagues / Join MPA drafts and the
// Custom message card are untouched by this build.
// Run: node scripts/test-announce-draft.js
const assert = require('assert');
const fs = require('fs');

let count = 0;
function check(cond, label) {
  count++;
  assert.ok(cond, label);
}

const appJs = fs.readFileSync(require.resolve('../public/app.js'), 'utf8');

// --- Extract one top-level function, skipping strings/templates/comments
// and regex literals so braces inside them don't throw off the match. ---
function extractFunction(src, name) {
  const start = src.search(new RegExp(`function ${name}\\s*\\(`));
  assert.ok(start >= 0, `${name} must exist in public/app.js`);
  // The body brace is the "{" after the parameter list's closing ")".
  // (The first "{" after the name can be a destructured parameter.)
  const sig = /\)\s*\{/.exec(src.slice(start));
  assert.ok(sig, `${name}: no body brace`);
  const bodyOpen = start + sig.index + sig[0].length - 1;
  // frames: {kind:'code', depth} | {kind:'sq'|'dq'|'tpl'}
  const frames = [{ kind: 'code', depth: 0 }];
  let j = bodyOpen;
  for (; j < src.length; j++) {
    const c = src[j];
    const f = frames[frames.length - 1];
    if (f.kind === 'sq') { if (c === '\\') j++; else if (c === "'") frames.pop(); continue; }
    if (f.kind === 'dq') { if (c === '\\') j++; else if (c === '"') frames.pop(); continue; }
    if (f.kind === 'tpl') {
      if (c === '\\') { j++; continue; }
      if (c === '`') { frames.pop(); continue; }
      if (c === '$' && src[j + 1] === '{') { frames.push({ kind: 'code', depth: 0 }); j++; continue; }
      continue;
    }
    if (c === "'") { frames.push({ kind: 'sq' }); continue; }
    if (c === '"') { frames.push({ kind: 'dq' }); continue; }
    if (c === '`') { frames.push({ kind: 'tpl' }); continue; }
    if (c === '/' && src[j + 1] === '/') { j = src.indexOf('\n', j); if (j < 0) j = src.length; continue; }
    if (c === '/' && src[j + 1] === '*') { const e = src.indexOf('*/', j + 2); j = e < 0 ? src.length : e + 1; continue; }
    if (c === '/') {
      let k = j + 1; let cls = false;
      while (k < src.length) {
        const ch = src[k];
        if (ch === '\\') { k += 2; continue; }
        if (ch === '[') cls = true; else if (ch === ']') cls = false;
        else if (ch === '/' && !cls) break;
        else if (ch === '\n') break;
        k++;
      }
      j = k; continue;
    }
    if (c === '{') { f.depth++; continue; }
    if (c === '}') {
      if (f.depth === 0) { frames.pop(); continue; }
      f.depth--;
      if (f.depth === 0 && frames.length === 1) return src.slice(start, j + 1);
      continue;
    }
  }
  throw new Error(`${name}: unterminated function`);
}

// --- Extract the real draft code from the client source and run it ---
const block = appJs.match(/\/\/ ---------- Announce draft helpers \(extracted by test-announce-draft\.js\) ----------[\s\S]*?\/\/ ---------- \/Announce draft helpers ----------/);
assert.ok(block, 'announce draft helper block must exist in public/app.js');
const consts = ['DUPR_SIGNUP_URL', 'APP_URL', 'RECLIQUE_URL'].map((n) => {
  const m = appJs.match(new RegExp(`const ${n} = '([^']+)'`));
  assert.ok(m, `${n} const must exist in public/app.js`);
  return `const ${n} = '${m[1]}';`;
});
const deps = ['esc', 'asLocalDate', 'fmtDateShort', 'fmtClock', 'visibleSessions', 'smsHref']
  .map((n) => extractFunction(appJs, n));
const { announceDraft, announceHtml, announceNightsLabel, announceDayLabel, announceDateRange } =
  eval(`(function () {\n${consts.join('\n')}\n${deps.join('\n')}\n${block[0]}\n; return { announceDraft, announceHtml, announceNightsLabel, announceDayLabel, announceDateRange }; })()`);
check(typeof announceDraft === 'function', 'announceDraft is a function');
check(typeof announceHtml === 'function', 'announceHtml is a function');

// --- Fixtures ---
const STD_LEAGUE = {
  id: 1, name: 'Monday Test League', type: 'Advanced', skill: '3.5-4.49',
  format: 'Coed Doubles', day: 'Monday', time: '18:30', season: 'Winter 2026',
  start_date: '2026-11-09', stop_date: '2026-12-28',
};
const STD_SESSIONS = [
  '2026-11-09', '2026-11-16', '2026-11-23', '2026-11-30',
  '2026-12-07', '2026-12-14', '2026-12-21', '2026-12-28',
].map((date, i) => ({ id: i + 1, date, auto_filled: false }));

const RUN_LEAGUE = {
  id: 5, name: "Test League Night's", type: 'Open', skill: 'Open',
  format: 'Coed Doubles', day: 'Saturday', time: '18:30', season: 'Winter 2026',
  start_date: '2026-12-03', stop_date: '2027-01-01',
};
const RUN_SESSIONS = [
  { date: '2026-12-03', auto_filled: false },
  { date: '2026-12-04', auto_filled: false },
  { date: '2026-12-07', auto_filled: false },
  { date: '2026-12-10', auto_filled: false },
  { date: '2026-12-11', auto_filled: false },
  { date: '2026-12-18', auto_filled: true },
  { date: '2026-12-25', auto_filled: true },
  { date: '2027-01-01', auto_filled: true },
].map((s, i) => ({ id: i + 1, ...s }));

const EMPTY = { league: STD_LEAGUE, sessions: [], members: [], memberCount: 0, withEmail: 0, withPhone: 0 };
const TWO_MEMBERS = [
  { name: 'Alan Cortez', email: 'alan@example.test', phone: '(229) 555-0100' },
  { name: 'Dawn Smith', email: 'dawn@example.test', phone: '(229) 555-0101' },
];

// The standard 8-week draft, captured from the pre-change announceHtml
// (see /tmp/capture-golden.js — same fixture, members: []). Any change
// to the fee wording, dates or layout for a normal league fails here.
const GOLDEN_8WEEK = `
    <div class="card"><h3>Email draft</h3>
      <label>Subject</label><input type="text" id="an-subject" value="New MPA league: Monday Test League — join now" readonly>
      <div class="btnrow"><button class="btn secondary small" id="an-copy-subject">Copy subject</button>
      <button class="btn small" id="an-copy-email">Copy email</button></div>
      <div class="draft" id="an-email-body"><p><strong>A new MPA league is open: Monday Test League</strong></p><p>Advanced · Skill 3.5-4.49 · Coed Doubles<br>Mondays at 6:30 PM · Season Winter 2026 · Nov 9, 2026 – Dec 28, 2026<br>At the YMCA, 601 26th Ave SE, Moultrie, GA 31768</p><p><strong>Game days:</strong><br>• Monday, November 9, 2026 at 6:30 PM<br>• Monday, November 16, 2026 at 6:30 PM<br>• Monday, November 23, 2026 at 6:30 PM<br>• Monday, November 30, 2026 at 6:30 PM<br>• Monday, December 7, 2026 at 6:30 PM<br>• Monday, December 14, 2026 at 6:30 PM<br>• Monday, December 21, 2026 at 6:30 PM<br>• Monday, December 28, 2026 at 6:30 PM</p><p>Joining costs $20 (YMCA member) / $40 (non-member), paid on ReClique: <a href="https://moultrie.recliquecore.com/">https://moultrie.recliquecore.com/</a></p><p><strong>Three steps to join:</strong><br>1. Get a free DUPR account: <a href="https://dashboard.dupr.com/signup">https://dashboard.dupr.com/signup</a><br>2. Become a free MPA member<br>3. Join the league — sign up here: <a href="https://mpa-league-app.onrender.com/#/join/1">https://mpa-league-app.onrender.com/#/join/1</a></p><p><em>Tip: if the DUPR link won't open from your email or text, copy it and paste it into Safari.</em></p><p>Moultrie Pickleball Association</p></div>
      <p class="fineprint">Copy keeps the links clickable when pasted into email.</p>
    </div>
    <div class="card"><h3>Text message draft</h3>
      <pre class="draft-text" id="an-text-body">New MPA league: Monday Test League — Coed Doubles, Mondays 6:30 PM at the YMCA in Moultrie.
Starts Nov 9, 2026, 8 weeks. $20 member / $40 non-member.
Sign up (about 2 minutes): https://mpa-league-app.onrender.com/#/join/1
Need a DUPR account first (free): https://dashboard.dupr.com/signup
Tip: if the DUPR link won&#39;t open from your email or text, copy it and paste it into Safari.
— Moultrie Pickleball Association</pre>
      <div class="btnrow"><button class="btn small" id="an-copy-text">Copy text</button></div>
    </div>
    <div class="card"><h3>Who it goes to — MPA members (0)</h3>
      <p class="muted small">0 with an email on file · 0 with a phone number</p>
      <div class="btnrow">
        <button class="btn secondary small" id="an-copy-emails" disabled>Copy email addresses</button>
        <button class="btn secondary small" id="an-copy-phones" disabled>Copy phone numbers</button>
      </div>
      <p class="fineprint">Nothing is sent by the app — copy the drafts and send them from your own email or phone.</p>
    </div>
    <div id="an-data" data-emails="" data-phones="" data-email-text="A new MPA league is open: Monday Test League

Advanced · Skill 3.5-4.49 · Coed Doubles
Mondays at 6:30 PM · Season Winter 2026 · Nov 9, 2026 – Dec 28, 2026
At the YMCA, 601 26th Ave SE, Moultrie, GA 31768

Game days:
• Monday, November 9, 2026 at 6:30 PM
• Monday, November 16, 2026 at 6:30 PM
• Monday, November 23, 2026 at 6:30 PM
• Monday, November 30, 2026 at 6:30 PM
• Monday, December 7, 2026 at 6:30 PM
• Monday, December 14, 2026 at 6:30 PM
• Monday, December 21, 2026 at 6:30 PM
• Monday, December 28, 2026 at 6:30 PM

Joining costs $20 (YMCA member) / $40 (non-member), paid on ReClique: https://moultrie.recliquecore.com/

Three steps to join:
1. Get a free DUPR account: https://dashboard.dupr.com/signup
2. Become a free MPA member
3. Join the league — sign up here: https://mpa-league-app.onrender.com/#/join/1

Tip: if the DUPR link won&#39;t open from your email or text, copy it and paste it into Safari.

Moultrie Pickleball Association" hidden></div>`;

// --- Pure helpers ---
check(announceNightsLabel(8) === '8 weeks', 'nights label: 8 -> "8 weeks"');
check(announceNightsLabel(5) === '5 nights', 'nights label: 5 -> "5 nights"');
check(announceNightsLabel(1) === '1 night', 'nights label: 1 -> "1 night"');
check(announceNightsLabel(2) === '2 nights', 'nights label: 2 -> "2 nights"');
check(announceNightsLabel(3) === '3 nights', 'nights label: 3 -> "3 nights"');
check(announceDayLabel(STD_SESSIONS) === 'Mondays', 'day label: 8 Mondays -> "Mondays"');
check(announceDayLabel(RUN_SESSIONS.filter((s) => !s.auto_filled)) === null, 'day label: mixed Thu/Fri/Mon -> null (no day word)');
check(announceDayLabel([]) === null, 'day label: no sessions -> null');
check(announceDayLabel([{ date: '2026-12-04' }, { date: '2026-12-11' }, { date: '2026-12-18' }]) === 'Fridays', 'day label: 3 Fridays -> "Fridays"');
const stdRange = announceDateRange(STD_SESSIONS, STD_LEAGUE);
check(stdRange.start === '2026-11-09' && stdRange.end === '2026-12-28', 'date range: 8-week league runs start_date -> stop_date');
const runRange = announceDateRange(RUN_SESSIONS.filter((s) => !s.auto_filled), RUN_LEAGUE);
check(runRange.start === '2026-12-03' && runRange.end === '2026-12-11', 'date range: test run ends at the last picked night, Dec 11 — not the Jan 1 filler');
const emptyRange = announceDateRange([], STD_LEAGUE);
check(emptyRange.start === '2026-11-09' && emptyRange.end === '2026-12-28', 'date range: no sessions falls back to start/stop');

// --- Regression: the standard 8-week draft is byte-identical ---
const stdOut = announceHtml({ league: STD_LEAGUE, sessions: STD_SESSIONS, members: [], memberCount: 0, withEmail: 0, withPhone: 0 });
check(stdOut === GOLDEN_8WEEK, 'standard 8-week league + fee draft is byte-identical to the pre-change golden');
check(stdOut.includes('Mondays at 6:30 PM'), 'standard draft keeps "Mondays at 6:30 PM" in the email header');
check(stdOut.includes('Starts Nov 9, 2026, 8 weeks. $20 member / $40 non-member.'), 'standard text draft keeps "8 weeks" and the fee');
check(stdOut.includes('New MPA league: Monday Test League — join now'), 'subject line unchanged');

// --- Test run, fee on (checkbox unchecked): nights + dates fixed, fee stays ---
const runPaid = announceDraft({ league: RUN_LEAGUE, sessions: RUN_SESSIONS, free: false });
check(runPaid.emailText.includes('6:30 PM · Season Winter 2026 · Dec 3, 2026 – Dec 11, 2026'), 'test run email header: no day word, range ends Dec 11, 2026');
check(!runPaid.emailText.includes('Saturday'), 'test run email header: no "Saturday" anywhere (nights span Thu/Fri/Mon)');
check(!runPaid.emailText.includes('Jan 1'), 'test run email: the Jan 1 filler date never appears');
check(runPaid.emailText.includes('Joining costs $20 (YMCA member) / $40 (non-member), paid on ReClique:'), 'test run, fee on: fee line still present in the email');
check(runPaid.textDraft.includes('New MPA league: Test League Night\'s — Coed Doubles, 6:30 PM at the YMCA in Moultrie.'), 'test run text line 1: no day word, just the time');
check(runPaid.textDraft.includes('Starts Dec 3, 2026, 5 nights. $20 member / $40 non-member.'), 'test run text line 2: "5 nights" with the fee');
check(runPaid.emailText.includes('• Thursday, December 3, 2026 at 6:30 PM'), 'test run game-days list still shows the picked nights');
check(runPaid.emailText.includes('• Friday, December 11, 2026 at 6:30 PM'), 'test run game-days list ends Dec 11');
check(!runPaid.emailText.includes('December 18') && !runPaid.emailText.includes('December 25') && !runPaid.emailText.includes('January 1'), 'test run game-days list has no filler dates');
check(runPaid.subject === "New MPA league: Test League Night's — join now", 'test run subject line unchanged');

// --- Test run, free on: no money anywhere, free lines present ---
const runFree = announceDraft({ league: RUN_LEAGUE, sessions: RUN_SESSIONS, free: true });
check(runFree.emailText.includes("It's free — nothing to pay for this league."), 'free email: free line present in plain text');
check(runFree.emailBodyHtml.includes("<p>It's free — nothing to pay for this league.</p>"), 'free email: free line present in HTML body');
check(runFree.textDraft.includes('Starts Dec 3, 2026, 5 nights. Free.'), 'free text draft: "5 nights. Free."');
for (const [name, s] of [['email text', runFree.emailText], ['email HTML', runFree.emailBodyHtml], ['text draft', runFree.textDraft]]) {
  check(!s.includes('$20') && !s.includes('$40'), `free ${name}: no $20/$40 anywhere`);
  check(!s.includes('ReClique') && !s.includes('recliquecore'), `free ${name}: no ReClique anywhere`);
}
const runFreeHtml = announceHtml({ league: RUN_LEAGUE, sessions: RUN_SESSIONS, members: TWO_MEMBERS, memberCount: 2, withEmail: 2, withPhone: 2, free: true });
check(!runFreeHtml.includes('$20') && !runFreeHtml.includes('$40'), 'free full draft HTML (incl. mailto/sms links): no $20/$40 anywhere');
check(!runFreeHtml.includes('recliquecore'), 'free full draft HTML: no ReClique link anywhere');
check(runFreeHtml.includes("It's free — nothing to pay for this league."), 'free full draft HTML: free line present');
check(runFreeHtml.includes('mailto:'), 'free full draft HTML: Send by email link still present');
check(runFreeHtml.includes('sms:/open?addresses='), 'free full draft HTML: Send by text link still present');

// --- One night, same-weekday pick, empty sessions ---
const oneNight = announceDraft({ league: { ...STD_LEAGUE, start_date: '2026-12-04', stop_date: '2026-12-04' }, sessions: [{ id: 1, date: '2026-12-04', auto_filled: false }], free: false });
check(oneNight.textDraft.includes('Starts Dec 4, 2026, 1 night.'), '1 visible session -> "1 night"');
check(oneNight.textDraft.includes('Fridays 6:30 PM'), '1 Friday session keeps the "Fridays" word');
const threeFri = announceDraft({ league: { ...STD_LEAGUE, start_date: '2026-12-04', stop_date: '2026-12-18' }, sessions: [{ id: 1, date: '2026-12-04' }, { id: 2, date: '2026-12-11' }, { id: 3, date: '2026-12-18' }], free: false });
check(threeFri.textDraft.includes('Starts Dec 4, 2026, 3 nights.'), '3 visible sessions -> "3 nights"');
check(threeFri.emailText.includes('Fridays at 6:30 PM · Season Winter 2026 · Dec 4, 2026 – Dec 18, 2026'), '3 Fridays: header keeps "Fridays" and the picked range');
const noSessions = announceDraft({ league: STD_LEAGUE, sessions: [], free: false });
check(noSessions.textDraft.includes('Starts Nov 9, 2026, 8 weeks.'), 'no sessions: falls back to "8 weeks"');
check(noSessions.emailText.includes('Mondays at 6:30 PM · Season Winter 2026 · Nov 9, 2026 – Dec 28, 2026'), 'no sessions: falls back to the nominal day and stored dates');

// --- The checkbox and wiring exist in the client ---
check(appJs.includes('id="an-free"'), 'Announce section has the #an-free checkbox');
check(appJs.includes('Free league — leave the fee out of this announcement'), 'checkbox label is exact');
check(appJs.includes('let announceFreeLeague = false;'), 'free state lives in a module-level variable, default off');
check(appJs.includes('lastAnnounce = { mode, data };'), 'last fetched announcement is kept for re-render');
check(appJs.includes('announceHtml({ ...data, free: announceFreeLeague })'), 'Write the announcement passes the checkbox state to the draft');
check(appJs.includes('announceHtml({ ...lastAnnounce.data, free: announceFreeLeague })'), 'flipping the checkbox re-renders the shown draft');
check(appJs.includes("lastAnnounce.mode === 'one'"), 'checkbox re-render only touches the single-league draft');
check(appJs.includes("document.getElementById('an-email-body')"), 'checkbox re-render only fires when a draft is on screen');

// --- Untouched: all-leagues / Join MPA drafts, custom message, fee constants ---
check(!appJs.includes('announceAllHtml(data, free') && !appJs.includes('announceJoinHtml(data, free'), 'all-leagues and Join MPA drafts take no free flag');
check((appJs.match(/Joining costs \$20 \(YMCA member\) \/ \$40 \(non-member\), paid on ReClique:/g) || []).length === 4, 'fee line appears exactly 4 times — single-league draft text+HTML and all-leagues draft text+HTML, nothing added or removed');
check((appJs.match(/\$20/g) || []).length === 7, 'fee constants still present elsewhere (Admin registrations, all-leagues draft) — count unchanged');
check(appJs.includes('Custom message — pick who it goes to'), 'custom message card untouched');

console.log(`\nAll announce draft tests passed (${count} assertions).`);
process.exit(0);
