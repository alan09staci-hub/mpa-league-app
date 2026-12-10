// Admin → Announce → Custom message — recipient picker split by phone
// type (Alan, 2026-12-10).
//
// Alan texts iPhone members from his desktop (iMessage) but Android
// members only from his iPhone, so the picker is divided into an
// iPhone group and an Android group, each with its own "All …" button.
// Grouping is by the stored phone_type, required at sign-up (join form
// picker 'j-phonetype', server-enforced), so a new member lands in the
// right group automatically with no extra code. A member with no or
// unknown phone type still shows, in their own small "No phone type"
// group, so nobody with a phone is ever hidden. Members with no phone
// stay unlisted, as before.
// Run: node scripts/test-custom-message-groups.js
const assert = require('assert');
const fs = require('fs');

let count = 0;
function check(cond, label) {
  count++;
  assert.ok(cond, label);
}

const appJs = fs.readFileSync(require.resolve('../public/app.js'), 'utf8');

// --- Extract the real grouping helper and run it ---
const groupSrc = appJs.match(/function groupMembersByPhoneType\(list\) \{[\s\S]*?\n\}/);
assert.ok(groupSrc, 'groupMembersByPhoneType must exist in public/app.js');
const groupMembersByPhoneType = eval(`(${groupSrc[0].replace('function groupMembersByPhoneType', 'function ')})`);
check(typeof groupMembersByPhoneType === 'function', 'groupMembersByPhoneType is a function');

const sample = [
  { name: 'Zoe I', phone_type: 'iphone' },
  { name: 'Andy A', phone_type: 'android' },
  { name: 'Ivy I', phone_type: 'iPhone' },
  { name: 'No Type', phone_type: null },
  { name: 'Mystery', phone_type: 'windows' },
  { name: 'Blank', phone_type: '' },
  { name: 'Drew A', phone_type: 'ANDROID' },
];
const g = groupMembersByPhoneType(sample);
check(g.iphone.length === 2, 'iPhone group holds both iPhone members (case-insensitive)');
check(g.iphone.map((m) => m.name).join(',') === 'Zoe I,Ivy I', 'iPhone group keeps input order');
check(g.android.length === 2, 'Android group holds both Android members (case-insensitive)');
check(g.android.map((m) => m.name).join(',') === 'Andy A,Drew A', 'Android group keeps input order');
check(g.unknown.length === 3, 'null, unknown, and blank phone types land in the unknown group');
check(g.unknown.map((m) => m.name).join(',') === 'No Type,Mystery,Blank', 'unknown group keeps input order');
check(g.iphone.length + g.android.length + g.unknown.length === sample.length,
  'every member lands in exactly one group — nobody is dropped');
{
  const empty = groupMembersByPhoneType([]);
  check(empty.iphone.length === 0 && empty.android.length === 0 && empty.unknown.length === 0,
    'empty list groups to three empty groups');
}
{
  // A realistic mix: the groups a new member joins automatically.
  const joined = groupMembersByPhoneType([
    { name: 'Keith Blalock', phone_type: 'iphone' },
    { name: 'Jett Kiminas', phone_type: 'android' },
  ]);
  check(joined.iphone.length === 1 && joined.iphone[0].name === 'Keith Blalock',
    'a new iPhone member lands in the iPhone group');
  check(joined.android.length === 1 && joined.android[0].name === 'Jett Kiminas',
    'a new Android member lands in the Android group');
}

// --- Static pins: the picker is built from the groups ---
check(appJs.includes('const cmGroups = groupMembersByPhoneType(cmMembers);'),
  'the picker groups the phone-having members by phone type');
check(appJs.includes("cmGroupHtml('iPhone', 'iphone', cmGroups.iphone)"),
  'the picker builds an iPhone section');
check(appJs.includes("cmGroupHtml('Android', 'android', cmGroups.android)"),
  'the picker builds an Android section');
check(appJs.includes("cmGroupHtml('No phone type', 'unknown', cmGroups.unknown)"),
  'the picker builds a No phone type section for members with no/unknown type');
check(appJs.includes('<strong>${title} (${list.length})</strong>'),
  'each group header shows its name and count');
check(appJs.includes('const cmListHtml = cmGroupHtml('),
  'the list is the three group sections joined together');

// --- Static pins: rows keep the same checkbox contract ---
const rowSrc = appJs.match(/const cmRowHtml = \(m, group\) => `[\s\S]*?`;/);
assert.ok(rowSrc, 'cmRowHtml builder must exist in public/app.js');
check(rowSrc[0].includes('class="cm-pick"'), 'rows still use the cm-pick class');
check(rowSrc[0].includes('data-group="${group}"'), 'each row carries its group for the per-group buttons');
check(rowSrc[0].includes('value="${esc(m.phone)}"'), 'each row still values the checkbox by phone number');
check(rowSrc[0].includes('data-pid="${m.person_id}"'), 'each row still carries the person id');
check(rowSrc[0].includes("data-me=\"${m.person_id === mePid ? '1' : '0'}\""),
  'each row still marks the signed-in admin for Just me');
check(!rowSrc[0].includes('checked'), 'rows are built with no checked state');
check(rowSrc[0].includes('phoneTypeTag(m.phone_type)'), 'rows still show the phone-type tag');

// --- Static pins: per-group buttons exist and are wired ---
check(appJs.includes('<button class="btn secondary small" id="cm-all-iphone" type="button">All iPhone</button>'),
  'All iPhone button exists in the picker');
check(appJs.includes('<button class="btn secondary small" id="cm-all-android" type="button">All Android</button>'),
  'All Android button exists in the picker');
const wiringSrc = appJs.match(/\/\/ ---- custom message: pick recipients, send by text ----[\s\S]*?\n  \}/);
assert.ok(wiringSrc, 'custom message wiring block must exist in public/app.js');
const wiring = wiringSrc[0];
check(wiring.includes("document.getElementById('cm-all-iphone').onclick"),
  'All iPhone button is wired');
check(wiring.includes("c.checked = c.dataset.group === 'iphone'"),
  'All iPhone checks exactly the iPhone group');
check(wiring.includes("document.getElementById('cm-all-android').onclick"),
  'All Android button is wired');
check(wiring.includes("c.checked = c.dataset.group === 'android'"),
  'All Android checks exactly the Android group');

// --- Static pins: everything else still works ---
check(appJs.includes('<button class="btn secondary small" id="cm-just-me" type="button">Just me</button>'),
  'Just me button still present');
check(appJs.includes('<button class="btn secondary small" id="cm-everyone" type="button">Everyone</button>'),
  'Everyone button still present');
check(appJs.includes('<button class="btn secondary small" id="cm-clear" type="button">Clear</button>'),
  'Clear button still present');
check(appJs.includes('<button class="btn" id="cm-send" type="button">Send by text</button>'),
  'Send by text button still present');
check(wiring.includes("document.getElementById('cm-everyone').onclick = () => { cmPicks().forEach((c) => { c.checked = true; }); cmUpdate(); };"),
  'Everyone still checks every box in both groups');
check(wiring.includes("document.getElementById('cm-clear').onclick = () => { cmPicks().forEach((c) => { c.checked = false; }); cmUpdate(); };"),
  'Clear still unchecks every box');
check(wiring.includes('location.href = smsHref(phones, text);'),
  'send still opens Messages with the picked numbers only');
check(appJs.includes('<p class="fineprint" id="cm-count">0 picked</p>'),
  'picked-count line still present');
check(appJs.includes('const cmNoPhone = members.length - cmMembers.length;'),
  'members with no phone are still counted separately');
check(appJs.includes('no phone on file and'),
  'the no-phone note still shows');
check(appJs.includes('const cmMembers = members.filter((m) => m.phone)'),
  'the listed set is still only members with a phone');

// --- New members land in the right group: the sign-up supplies phone_type ---
check(appJs.includes("phoneTypePickerHtml('j-phonetype'"),
  'the join form has the required phone-type picker that supplies phone_type');
check(appJs.includes('iPhone members can be texted from your desktop'),
  'the card explains why the picker is split');

console.log(`\nAll custom-message-groups tests passed (${count} assertions).`);
process.exit(0);
