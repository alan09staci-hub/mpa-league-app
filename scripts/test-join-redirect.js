// Join page redirect — a player who is already on the league's roster
// never sees the join form again: a home-screen shortcut or an old join
// link landing on #/join/{id} sends them straight to their league page,
// where the opt-in banner and the Current Game Day button live
// (Alan, 2026-12-04 — players complained the app always opened to the
// join page and they had to look up their name to opt in).
//
// Client (public/app.js): joinRedirectTarget(identity, leagueId,
// myLeaguesList) is the pure decision — it returns the hash to go to, or
// null to show the join form as usual. renderJoinPage calls it right
// after reading the identity, before the prefill fetch, using the
// existing myLeagues helper (no new endpoint).
// Run: node scripts/test-join-redirect.js
const assert = require('assert');
const fs = require('fs');

let count = 0;
function check(cond, label) {
  count++;
  assert.ok(cond, label);
}

// ---------------------------------------------------------------- client
const appJs = fs.readFileSync(require.resolve('../public/app.js'), 'utf8');
const block = appJs.match(/\/\/ ---------- Join page redirect \(already rostered\) ----------[\s\S]*?\/\/ ---------- \/Join page redirect ----------/);
assert.ok(block, 'Join page redirect block must exist in public/app.js');
const fns = eval(`(function () { ${block[0]}\n; return { joinRedirectTarget }; })()`);

const ME = { personId: 1, name: 'Alan' };
const MINE = [{ id: 5, name: "Test League Night's" }, { id: 7, name: 'Other League' }];

// (a) identified + on this league's roster → their league page
check(fns.joinRedirectTarget(ME, 5, MINE) === '#/league/5', 'on this roster: redirects to the league page');
check(fns.joinRedirectTarget(ME, 7, MINE) === '#/league/7', 'on the other roster: redirects to that league page');

// (b) identified + NOT on this league's roster → join form renders
check(fns.joinRedirectTarget(ME, 9, MINE) === null, 'not on this roster: no redirect, join form renders');
check(fns.joinRedirectTarget(ME, 5, []) === null, 'empty my-leagues list: no redirect');
check(fns.joinRedirectTarget(ME, 5, null) === null, 'null my-leagues list: no redirect');

// (c) no identity → join form renders
check(fns.joinRedirectTarget(null, 5, MINE) === null, 'no identity: no redirect, join form renders');
check(fns.joinRedirectTarget(undefined, 5, MINE) === null, 'undefined identity: no redirect');
check(fns.joinRedirectTarget({}, 5, MINE) === null, 'identity without personId: no redirect');

// (d) identified + on a DIFFERENT league's roster but not this one → join form
check(fns.joinRedirectTarget(ME, 9, [{ id: 7, name: 'Other League' }]) === null, 'on a different league only: no redirect for this league — they are joining a new league');
check(fns.joinRedirectTarget(ME, 5, [{ id: 7 }]) === null, 'roster list without this league id: no redirect');

// The redirect can only fire for a real league id.
check(fns.joinRedirectTarget(ME, null, MINE) === null, 'no league id: no redirect');
check(fns.joinRedirectTarget(ME, undefined, MINE) === null, 'undefined league id: no redirect');

// --- renderJoinPage wires it in, in the right place ---
{
  const fnStart = appJs.indexOf('async function renderJoinPage');
  assert.ok(fnStart !== -1, 'renderJoinPage must exist');
  const fnBody = appJs.slice(fnStart, appJs.indexOf('\nasync function ', fnStart + 1) === -1 ? undefined : appJs.indexOf('\nasync function ', fnStart + 1));
  check(fnBody.includes('joinRedirectTarget(id, league.id, await myLeagues(id.personId)'), 'renderJoinPage checks the roster via myLeagues before showing the form');
  check(fnBody.includes('location.hash = target; return;'), 'a redirect target sets the hash and returns early');
  const redirectIdx = fnBody.indexOf('joinRedirectTarget(id, league.id');
  const prefillIdx = fnBody.indexOf('prefill = await api(');
  check(redirectIdx !== -1 && prefillIdx !== -1 && redirectIdx < prefillIdx, 'the redirect check runs before the prefill fetch, so no wasted call');
  const formIdx = fnBody.indexOf('id="j-league"');
  check(redirectIdx < formIdx, 'the redirect check runs before any join-form HTML is rendered');
  check(fnBody.includes('.catch(() => [])'), 'a myLeagues failure falls back to no redirect, not a crash');
}

// --- the redirect cannot loop: the league page never navigates anyone back to join ---
{
  const leagueStart = appJs.indexOf('async function renderLeague(');
  assert.ok(leagueStart !== -1, 'renderLeague must exist');
  const leagueBody = appJs.slice(leagueStart, appJs.indexOf('\nasync function ', leagueStart + 1));
  check(!/location\.hash\s*=\s*['"`]#\/join/.test(leagueBody), 'renderLeague never navigates anyone back to the join page (its Join button is a voluntary link, and tapping it just redirects a rostered player straight back)');
  check(appJs.includes("if (parts[0] === 'league' && parts[1]) return renderLeague(+parts[1]);"), "the '#/league/{id}' hash routes to the league page");
}

console.log(`test-join-redirect: ${count} checks passed`);
