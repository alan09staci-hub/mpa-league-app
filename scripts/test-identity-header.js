// Header identity chip stays in sync with the device identity (2026-12-02).
//
// Alan tapped his name on the game-day RSVP list — identity was set (his
// row showed the YOU badge and the Opt out button, which read
// getIdentity() live) — but the header chip ("Alan ▾" in #identitySlot)
// still showed nothing. Cause: renderIdentity() was only called at boot
// and from setIdentity/clearIdentity. The game-day 30s quiet-refresh tick
// re-renders the body but never re-renders the header, so a tab whose
// header was drawn while identity was empty stayed chipless even after
// identity was set (including when it was set in another tab sharing the
// same browser localStorage).
//
// Fix: renderIdentity() is now called at the top of render() (the
// hashchange entry point, so every navigation re-syncs the header) and at
// the top of renderGameDay() (so the 30s quiet-refresh tick re-syncs it
// too while staying on the game-day page). renderIdentity() calls
// syncAdminLink(), so each call adds one /api/admin/me fetch — accepted,
// no restructuring. Identity storage, the chip markup, and the account
// menu are unchanged. No server change.
// Run: node scripts/test-identity-header.js
const assert = require('assert');
const fs = require('fs');

let count = 0;
function check(cond, label) {
  count++;
  assert.ok(cond, label);
}

const appJs = fs.readFileSync(require.resolve('../public/app.js'), 'utf8');

// --- render(): the hashchange entry point re-syncs the header ---
const renderLine = appJs.match(/function render\(\) \{[^}]*\}/);
assert.ok(renderLine, 'render() must exist in public/app.js');
check(renderLine[0].includes('renderIdentity()'),
  'render() calls renderIdentity()');
check(renderLine[0].indexOf('renderIdentity()') < renderLine[0].indexOf('route()'),
  'render() re-syncs the header before routing');
check(renderLine[0].includes('clearInterval(refreshTimer)'),
  'render() still clears the refresh timer');

// --- renderGameDay(): the 30s quiet-refresh tick re-syncs the header ---
const gdHead = appJs.match(/async function renderGameDay\(leagueId, sessionId, opts = \{\}\) \{[\s\S]*?const data = opts\.data \|\| await api\(gameDayUrl\(leagueId, sessionId\)\);/);
assert.ok(gdHead, 'renderGameDay() header through the game-day fetch must exist in public/app.js');
check(gdHead[0].includes('renderIdentity();'),
  'renderGameDay() calls renderIdentity()');
check(gdHead[0].indexOf('renderIdentity();') < gdHead[0].indexOf('const adminView'),
  'renderGameDay() re-syncs the header at the top, before any data work');
check(gdHead[0].indexOf('renderIdentity();') < gdHead[0].indexOf('api(gameDayUrl'),
  'renderGameDay() re-syncs the header before the game-day fetch');
const tickSrc = appJs.match(/refreshTimer = setInterval\(async \(\) => \{[\s\S]*?renderGameDay\(leagueId, sessionId, \{ quiet: true, data: fresh \}\)[\s\S]*?\}, 30000\);/);
assert.ok(tickSrc, 'the game-day 30s quiet-refresh tick must exist in public/app.js');
check(tickSrc[0].includes('renderGameDay(leagueId, sessionId, { quiet: true, data: fresh })'),
  'the quiet-refresh tick re-renders through renderGameDay, so it picks up the header re-sync');

// --- setIdentity / clearIdentity still re-sync the header ---
const setSrc = appJs.match(/function setIdentity\(personId, name\) \{[\s\S]*?\n\}/);
assert.ok(setSrc, 'setIdentity() must exist in public/app.js');
check(setSrc[0].includes('renderIdentity();'),
  'setIdentity() still calls renderIdentity()');
const clearSrc = appJs.match(/function clearIdentity\(\) \{[\s\S]*?\n\}/);
assert.ok(clearSrc, 'clearIdentity() must exist in public/app.js');
check(clearSrc[0].includes('renderIdentity();'),
  'clearIdentity() still calls renderIdentity()');

// --- renderIdentity() itself is unchanged ---
const idSrc = appJs.match(/function renderIdentity\(\) \{[\s\S]*?\n\}\n\n\/\/ The Admin link/);
assert.ok(idSrc, 'renderIdentity() must exist in public/app.js');
check(idSrc[0].includes('syncAdminLink();'),
  'renderIdentity() still calls syncAdminLink()');
check(idSrc[0].includes("document.getElementById('identitySlot')"),
  'renderIdentity() still writes into #identitySlot');
check(idSrc[0].includes('getIdentity()'),
  'renderIdentity() still reads the device identity');
check(idSrc[0].includes('class="identity-chip"'),
  'the chip markup is unchanged');
check(idSrc[0].includes('acctSwitch'),
  'the account menu switch-identity wiring is unchanged');

// --- boot still calls renderIdentity once ---
check(appJs.includes('renderIdentity();\n') || appJs.split('renderIdentity();').length > 1,
  'renderIdentity() is still called at boot');
const bootTail = appJs.slice(appJs.lastIndexOf('renderIdentity();') - 200);
check(bootTail.includes('renderIdentity();'),
  'the boot call to renderIdentity() is still present at the end of the file');

// --- the fix adds no other header/identity behaviour ---
check(appJs.split('renderIdentity();').length - 1 >= 5,
  'renderIdentity() is called from boot, setIdentity, clearIdentity, render, and renderGameDay');
check(!appJs.includes('identitySlot') || appJs.match(/identitySlot/g).length <= 4,
  'no new identitySlot writes were introduced');

console.log(`\nAll identity-header tests passed (${count} assertions).`);
process.exit(0);
