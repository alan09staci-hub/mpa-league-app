// Landing page Contact League section — below the Members / My Leagues
// row on the front page, a "Contact League" header with an "email" tab
// and, next to it, a "phone/text" tab. The phone tab appears only when a
// league has a contact phone set (same rule as the league page); tapping
// it reveals Call and Text side by side. No number is ever in the code:
// the Admin field starts empty, the tab stays email-only until Alan types
// one in, and the tests below use the fictional 555-0100 range only
// (Alan, 2026-12-04).
//
// Client (public/app.js): landingContactLeague picks the number — the
// viewer's first league with one set, else the first league in the list
// with one set, else none. landingContactHtml builds the section — email
// always, phone/text tab only when a number is set, Call (tel:,
// digits-only) and Text (sms: via the existing smsHref helper,
// digits-only) hidden until the tab is tapped. bindLandingContact wires
// the toggle.
// Run: node scripts/test-landing-contact.js
const assert = require('assert');
const fs = require('fs');

let count = 0;
function check(cond, label) {
  count++;
  assert.ok(cond, label);
}

const FAKE = '(555) 555-0100';
const FAKE_DIGITS = '5555550100';
const OTHER = '(555) 555-0200';
const OTHER_DIGITS = '5555550200';

// ---------------------------------------------------------------- client
const appJs = fs.readFileSync(require.resolve('../public/app.js'), 'utf8');
const smsBlock = appJs.match(/\/\/ ---------- sms: links \(shared\) ----------[\s\S]*?\/\/ ---------- \/sms: links ----------/);
assert.ok(smsBlock, 'smsHref block must exist in public/app.js');
const contactBlock = appJs.match(/\/\/ ---------- Contact League row \(league page\) ----------[\s\S]*?\/\/ ---------- \/Contact League row ----------/);
assert.ok(contactBlock, 'Contact League row block must exist in public/app.js');
const landingBlock = appJs.match(/\/\/ ---------- Landing page Contact League section ----------[\s\S]*?\/\/ ---------- \/Landing page Contact League section ----------/);
assert.ok(landingBlock, 'Landing page Contact League section block must exist in public/app.js');
const fns = eval(`(function () { ${smsBlock[0]}\n${contactBlock[0]}\n${landingBlock[0]}\n; return { contactPhoneDigits, smsHref, landingContactLeague, landingContactHtml, bindLandingContact }; })()`);

// --- the section always has the header and the email tab ---
const emailOnly = fns.landingContactHtml([], []);
check(emailOnly.includes('<h2>Contact League</h2>'), 'header renders with no leagues at all');
check(emailOnly.includes('>email<'), 'email tab is labeled email');
check(emailOnly.includes('mailto:moultriepickleball@gmail.com?subject=MPA%20league%20question'), 'email tab uses the same mailto as the league page');
check(!emailOnly.includes('phone/text'), 'no phone anywhere: no phone/text tab');
check(!emailOnly.includes('tel:'), 'no phone anywhere: no Call link');
check(!emailOnly.includes('sms:'), 'no phone anywhere: no Text link');

// --- the phone/text tab appears only when a league has a number ---
const withPhone = fns.landingContactHtml([], [{ contact_phone: FAKE }]);
check(withPhone.includes('<h2>Contact League</h2>'), 'with phone: header still there');
check(withPhone.includes('>email<'), 'with phone: email tab still first');
check(withPhone.includes('id="landing-phone-tab"'), 'with phone: phone/text tab renders');
check(withPhone.includes('>phone/text<'), 'phone/text tab is labeled phone/text');
check(withPhone.includes(`href="tel:${FAKE_DIGITS}"`), 'Call link dials digits-only');
check(withPhone.includes(`href="sms:${FAKE_DIGITS}?&body=`), 'Text link texts digits-only via smsHref');
check(withPhone.includes('>Call<'), 'Call link is labeled Call');
check(withPhone.includes('>Text<'), 'Text link is labeled Text');
check(withPhone.indexOf('>email<') < withPhone.indexOf('>phone/text<'), 'email comes before phone/text in the row');
check(!withPhone.includes('(555)') && !withPhone.includes('555-0100'), 'no formatted number anywhere in the section HTML');
// Call / Text start hidden until the tab is tapped.
check(withPhone.includes('hidden>Call<'), 'Call starts hidden until the tab is tapped');
check(withPhone.includes('hidden>Text<'), 'Text starts hidden until the tab is tapped');
// Blank / missing phone is the same as no phone.
check(!fns.landingContactHtml([], [{ contact_phone: '' }]).includes('phone/text'), 'blank phone: no phone/text tab');
check(!fns.landingContactHtml([], [{}]).includes('phone/text'), 'missing contact_phone field: no phone/text tab');
check(!fns.landingContactHtml([], [{ contact_phone: null }]).includes('phone/text'), 'null phone: no phone/text tab');

// --- which league's number: viewer's league first, then any league ---
check(fns.landingContactLeague([{ contact_phone: FAKE }], [{ contact_phone: OTHER }]).contact_phone === FAKE, "viewer's league with a number wins over another league's");
check(fns.landingContactLeague([{ contact_phone: null }], [{ contact_phone: OTHER }]).contact_phone === OTHER, "viewer's league has none: falls back to a league in the list");
check(fns.landingContactLeague([], [{ contact_phone: OTHER }]).contact_phone === OTHER, 'no viewer leagues: uses a league in the list');
check(fns.landingContactLeague([{ contact_phone: null }], [{ contact_phone: null }]) === null, 'nobody has a number: none');
check(fns.landingContactLeague(null, null) === null, 'null lists: none');
const picked = fns.landingContactHtml([{ contact_phone: FAKE }], [{ contact_phone: OTHER }]);
check(picked.includes(`tel:${FAKE_DIGITS}`) && !picked.includes(OTHER_DIGITS), "the row dials the viewer's league number, not the other league's");

// --- the toggle: tapping phone/text reveals Call and Text, tapping again hides them ---
{
  const realDocument = global.document;
  const choices = [
    { hidden: true },
    { hidden: true },
  ];
  const btn = {};
  const documentStub = {
    getElementById(id) { return id === 'landing-phone-tab' ? btn : null; },
    querySelectorAll(sel) { return sel === '.landing-phone-choice' ? choices : []; },
  };
  try {
    global.document = documentStub;
    fns.bindLandingContact();
    check(typeof btn.onclick === 'function', 'phone/text tab gets a click handler');
    btn.onclick();
    check(choices.every((c) => c.hidden === false), 'first tap reveals Call and Text');
    btn.onclick();
    check(choices.every((c) => c.hidden === true), 'second tap hides Call and Text again');
  } finally {
    global.document = realDocument;
  }
}
{
  // No phone tab on the page: binding is a no-op, not a crash.
  const realDocument = global.document;
  const documentStub = {
    getElementById() { return null; },
    querySelectorAll() { return []; },
  };
  try {
    global.document = documentStub;
    fns.bindLandingContact();
    check(true, 'no phone tab present: bind is a no-op');
  } finally {
    global.document = realDocument;
  }
}

// --- the landing page uses the section, in the right place ---
check(appJs.includes('${landingContactHtml(mineFull, leagues)}'), 'renderLanding renders the contact section');
{
  const btnrowIdx = appJs.indexOf('landing-btn-leagues');
  const contactIdx = appJs.indexOf('${landingContactHtml(mineFull, leagues)}');
  check(btnrowIdx !== -1 && contactIdx > btnrowIdx, 'contact section sits below the Members / My Leagues row');
  check(appJs.indexOf('bindLandingContact();', contactIdx) !== -1, 'renderLanding binds the phone/text toggle');
}

console.log(`test-landing-contact: ${count} checks passed`);
