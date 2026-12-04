// Landing page Contact League section — below the Members / My Leagues
// row on the front page, a "Contact League" header with an "email" tab
// and, next to it, Call and Text tabs. The Call / Text tabs appear only
// when a league has a contact phone set (same rule as the league page).
// No "phone/text" toggle — it was a redundant third tab that only
// revealed Call and Text (Alan, 2026-12-04). No number is ever in the
// code: the Admin field starts empty, the tabs stay email-only until Alan
// types one in, and the tests below use the fictional 555-0100 range only
// (Alan, 2026-12-04).
//
// Client (public/app.js): landingContactLeague picks the number — the
// viewer's first league with one set, else the first league in the list
// with one set, else none. landingContactHtml builds the section — email
// always, Call (tel:, digits-only) and Text (sms: via the existing
// smsHref helper, digits-only) shown directly when a number is set.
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
const fns = eval(`(function () { ${smsBlock[0]}\n${contactBlock[0]}\n${landingBlock[0]}\n; return { contactPhoneDigits, smsHref, landingContactLeague, landingContactHtml }; })()`);

// --- the section always has the header and the email tab ---
const emailOnly = fns.landingContactHtml([], []);
check(emailOnly.includes('<h2>Contact League</h2>'), 'header renders with no leagues at all');
check(emailOnly.includes('>email<'), 'email tab is labeled email');
check(emailOnly.includes('mailto:moultriepickleball@gmail.com?subject=MPA%20league%20question'), 'email tab uses the same mailto as the league page');
check(!emailOnly.includes('phone/text'), 'no phone anywhere: no phone/text tab');
check(!emailOnly.includes('tel:'), 'no phone anywhere: no Call link');
check(!emailOnly.includes('sms:'), 'no phone anywhere: no Text link');

// --- the Call / Text tabs appear only when a league has a number ---
const withPhone = fns.landingContactHtml([], [{ contact_phone: FAKE }]);
check(withPhone.includes('<h2>Contact League</h2>'), 'with phone: header still there');
check(withPhone.includes('>email<'), 'with phone: email tab still first');
check(!withPhone.includes('phone/text'), 'no phone/text toggle tab — Call and Text show directly');
check(!withPhone.includes('landing-phone-tab'), 'no phone/text toggle button id');
check(withPhone.includes(`href="tel:${FAKE_DIGITS}"`), 'Call link dials digits-only');
check(withPhone.includes(`href="sms:${FAKE_DIGITS}?&body=`), 'Text link texts digits-only via smsHref');
check(withPhone.includes('>Call<'), 'Call link is labeled Call');
check(withPhone.includes('>Text<'), 'Text link is labeled Text');
check(withPhone.indexOf('>email<') < withPhone.indexOf('>Call<'), 'email comes before Call in the row');
check(!withPhone.includes('(555)') && !withPhone.includes('555-0100'), 'no formatted number anywhere in the section HTML');
// Call / Text show directly — no hidden toggle step.
check(!withPhone.includes('hidden'), 'Call and Text are visible, not hidden behind a toggle');
check(!withPhone.includes('landing-phone-choice'), 'no hidden toggle-choice class');
// Blank / missing phone is the same as no phone.
check(!fns.landingContactHtml([], [{ contact_phone: '' }]).includes('tel:'), 'blank phone: no Call link');
check(!fns.landingContactHtml([], [{}]).includes('tel:'), 'missing contact_phone field: no Call link');
check(!fns.landingContactHtml([], [{ contact_phone: null }]).includes('tel:'), 'null phone: no Call link');

// --- which league's number: viewer's league first, then any league ---
check(fns.landingContactLeague([{ contact_phone: FAKE }], [{ contact_phone: OTHER }]).contact_phone === FAKE, "viewer's league with a number wins over another league's");
check(fns.landingContactLeague([{ contact_phone: null }], [{ contact_phone: OTHER }]).contact_phone === OTHER, "viewer's league has none: falls back to a league in the list");
check(fns.landingContactLeague([], [{ contact_phone: OTHER }]).contact_phone === OTHER, 'no viewer leagues: uses a league in the list');
check(fns.landingContactLeague([{ contact_phone: null }], [{ contact_phone: null }]) === null, 'nobody has a number: none');
check(fns.landingContactLeague(null, null) === null, 'null lists: none');
const picked = fns.landingContactHtml([{ contact_phone: FAKE }], [{ contact_phone: OTHER }]);
check(picked.includes(`tel:${FAKE_DIGITS}`) && !picked.includes(OTHER_DIGITS), "the row dials the viewer's league number, not the other league's");

// --- the landing page uses the section, in the right place ---
check(appJs.includes('${landingContactHtml(mineFull, leagues)}'), 'renderLanding renders the contact section');
{
  const btnrowIdx = appJs.indexOf('landing-btn-leagues');
  const contactIdx = appJs.indexOf('${landingContactHtml(mineFull, leagues)}');
  check(btnrowIdx !== -1 && contactIdx > btnrowIdx, 'contact section sits below the Members / My Leagues row');
  check(!appJs.includes('bindLandingContact'), 'no phone/text toggle binding left in the app');
}

console.log(`test-landing-contact: ${count} checks passed`);
