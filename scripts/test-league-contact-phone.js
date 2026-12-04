// League contact phone — the Contact League tab gains Call / Text buttons
// next to the email button, but ONLY when the organizer set a contact
// phone on the league (Admin league create/edit form). No number is ever
// in the code: the Admin field starts empty, the tab stays email-only
// until Alan types one in, and the tests below use the fictional
// 555-0100 range only (Alan, 2026-12-04).
//
// Server (server/lib/league.js + server/routes/people.js): cleanContactPhone
// trims and turns a blank into NULL; create stores it, PATCH accepts it,
// normalizeLeague passes it through on league reads.
// Client (public/app.js): contactRowHtml builds the row — email always,
// Call (tel:, digits-only) and Text (sms: via the existing smsHref helper,
// digits-only) only when a number is set.
// Migration 029 adds the nullable contact_phone column (no default).
// Run: node scripts/test-league-contact-phone.js
const assert = require('assert');
const fs = require('fs');

let count = 0;
function check(cond, label) {
  count++;
  assert.ok(cond, label);
}

const FAKE = '(555) 555-0100';
const FAKE_DIGITS = '5555550100';

// ---------------------------------------------------------------- server
const { cleanContactPhone, createLeagueWithSessions, normalizeLeague } = require('../server/lib/league');

// --- cleanContactPhone: blank means "email only" ---
check(cleanContactPhone(null) === null, 'null stays null');
check(cleanContactPhone(undefined) === null, 'undefined stays null');
check(cleanContactPhone('') === null, 'empty string becomes null');
check(cleanContactPhone('   ') === null, 'whitespace-only becomes null');
check(cleanContactPhone('  (555) 555-0100  ') === FAKE, 'trims the value');
check(cleanContactPhone(FAKE) === FAKE, 'stores the number exactly as typed (formatting kept)');
check(cleanContactPhone('x'.repeat(40)).length === 32, 'caps at 32 chars');

// --- normalizeLeague passes contact_phone through on league reads ---
check(normalizeLeague({ contact_phone: FAKE, start_date: '2026-12-03', stop_date: '2027-01-21', game_dates: [] }).contact_phone === FAKE, 'league read returns the stored phone');
check(normalizeLeague({ contact_phone: null, start_date: '2026-12-03', stop_date: '2027-01-21', game_dates: [] }).contact_phone === null, 'league read returns null when no phone is set');

// --- createLeagueWithSessions stores the phone (fake client records SQL) ---
const DATES = ['2026-12-03', '2026-12-04', '2026-12-07', '2026-12-10', '2026-12-11', '2026-12-18', '2026-12-25', '2027-01-01'];
function makeClient() {
  const seen = [];
  return {
    seen,
    async query(sql, params = []) {
      seen.push({ sql, params });
      if (sql.includes('INSERT INTO leagues')) return { rows: [{ id: 99 }] };
      return { rows: [] };
    },
  };
}
const BASE_FIELDS = {
  name: 'Test League', type: 'Open', skill: 'Open', day: 'Saturday',
  time: '18:30', startDate: '2026-12-03', stopDate: '2027-01-01', gameDates: DATES,
};
(async () => {
  {
    const client = makeClient();
    await createLeagueWithSessions(client, { ...BASE_FIELDS, contactPhone: FAKE });
    const ins = client.seen.find((q) => q.sql.includes('INSERT INTO leagues'));
    check(ins, 'create inserts into leagues');
    check(ins.sql.includes('contact_phone'), 'create INSERT names the contact_phone column');
    check(ins.params[ins.params.length - 1] === FAKE, 'create stores the phone as typed');
  }
  {
    const client = makeClient();
    await createLeagueWithSessions(client, { ...BASE_FIELDS });
    const ins = client.seen.find((q) => q.sql.includes('INSERT INTO leagues'));
    check(ins.params[ins.params.length - 1] === null, 'create with no phone stores NULL (email only)');
  }
  {
    const client = makeClient();
    await createLeagueWithSessions(client, { ...BASE_FIELDS, contactPhone: '   ' });
    const ins = client.seen.find((q) => q.sql.includes('INSERT INTO leagues'));
    check(ins.params[ins.params.length - 1] === null, 'create with a blank phone stores NULL');
  }

  // ---------------------------------------------------------------- routes
  const peopleJs = fs.readFileSync(require.resolve('../server/routes/people.js'), 'utf8');
  check(peopleJs.includes("if (b.contactPhone !== undefined) push('contact_phone', cleanContactPhone(b.contactPhone));"), 'PATCH /admin/leagues/:id accepts contactPhone and cleans it');
  check(peopleJs.includes('cleanContactPhone,'), 'people.js imports cleanContactPhone from lib/league');

  // ---------------------------------------------------------------- migration
  const mig = fs.readFileSync(require.resolve('../server/migrations/029_league_contact_phone.sql'), 'utf8');
  const alterLine = mig.split('\n').find((l) => /ALTER TABLE/i.test(l)) || '';
  check(/ADD COLUMN IF NOT EXISTS contact_phone TEXT/i.test(alterLine), 'migration 029 adds the contact_phone column');
  check(!/DEFAULT/i.test(alterLine), 'migration 029 sets no default on the column (existing leagues get NULL)');

  // ---------------------------------------------------------------- client
  const appJs = fs.readFileSync(require.resolve('../public/app.js'), 'utf8');
  const smsBlock = appJs.match(/\/\/ ---------- sms: links \(shared\) ----------[\s\S]*?\/\/ ---------- \/sms: links ----------/);
  assert.ok(smsBlock, 'smsHref block must exist in public/app.js');
  const contactBlock = appJs.match(/\/\/ ---------- Contact League row \(league page\) ----------[\s\S]*?\/\/ ---------- \/Contact League row ----------/);
  assert.ok(contactBlock, 'Contact League row block must exist in public/app.js');
  const fns = eval(`(function () { ${smsBlock[0]}\n${contactBlock[0]}\n; return { contactPhoneDigits, contactRowHtml, smsHref }; })()`);

  // --- contactPhoneDigits: digits only, nothing else survives ---
  check(fns.contactPhoneDigits(FAKE) === FAKE_DIGITS, 'digits-only strips parens, space and dash');
  check(fns.contactPhoneDigits(null) === '', 'null digits to empty');
  check(fns.contactPhoneDigits('') === '', 'empty digits to empty');
  check(fns.contactPhoneDigits('5550100') === '5550100', 'already-digits passes through');

  // --- contactRowHtml: email always, phone buttons only when a number is set ---
  const emailOnly = fns.contactRowHtml({ contact_phone: null });
  check(emailOnly.includes('Email the league'), 'no phone: email button still there');
  check(emailOnly.includes('mailto:moultriepickleball@gmail.com'), 'no phone: mailto unchanged');
  check(!emailOnly.includes('tel:'), 'no phone: no Call button');
  check(!emailOnly.includes('sms:'), 'no phone: no Text button');
  check(!emailOnly.includes('Call') && !emailOnly.includes('Text'), 'no phone: no phone labels at all');
  check(fns.contactRowHtml({}).includes('mailto:'), 'missing contact_phone field: email only');
  check(fns.contactRowHtml({ contact_phone: '' }).includes('mailto:'), 'blank phone: email only');
  check(!fns.contactRowHtml({ contact_phone: '' }).includes('tel:'), 'blank phone: no Call button');

  const withPhone = fns.contactRowHtml({ contact_phone: FAKE });
  check(withPhone.includes('Email the league'), 'with phone: email button still first');
  check(withPhone.includes(`href="tel:${FAKE_DIGITS}"`), 'Call button dials digits-only');
  check(withPhone.includes(`href="sms:${FAKE_DIGITS}?&body=`), 'Text button texts digits-only via smsHref');
  check(withPhone.includes('>Call<'), 'Call button is labeled Call');
  check(withPhone.includes('>Text<'), 'Text button is labeled Text');
  check(!withPhone.includes('(555)') && !withPhone.includes('555-0100'), 'no formatted number anywhere in the row HTML');
  check(withPhone.indexOf('Email the league') < withPhone.indexOf('>Call<'), 'email comes before Call in the row');

  // --- the league page uses the row; the old single button is gone ---
  check(appJs.includes('${contactRowHtml(league)}'), 'league page renders the contact row');
  check(!appJs.includes('>Contact League</a>'), 'old single "Contact League" mailto button is gone');

  // --- Admin forms: field, label, prefill, payload ---
  check(appJs.includes('id="cl-phone"'), 'create form has the Contact phone field');
  check(appJs.includes('id="el-phone"'), 'edit form has the Contact phone field');
  check(appJs.includes('Shown on the Contact League tab — the number players will see. Leave blank for email only.'), 'both forms explain the field the same way');
  check(appJs.includes("document.getElementById('el-phone').value = l.contact_phone || '';"), 'edit form prefills from the stored value');
  check(appJs.includes("contactPhone: document.getElementById('cl-phone').value.trim(),"), 'create sends contactPhone');
  check(appJs.includes("contactPhone: document.getElementById('el-phone').value.trim(),"), 'edit save sends contactPhone');

  console.log(`test-league-contact-phone: ${count} checks passed`);
})().catch((e) => { console.error(e); process.exit(1); });
