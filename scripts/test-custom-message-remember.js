// Admin → Announce → Custom message — remember the last message (2026-12-02).
//
// Alan asked why the custom message box resets itself to blank every
// time: the text only lived in the textarea on the page, and the Admin
// body rebuilds on every render (coming back from Messages after
// sending, tab switches, full reloads), so the box came back empty.
// Now the last message text is kept in localStorage under
// 'mpa_last_custom_message' and the box is prefilled with it whenever
// the card renders. It is saved as he types (input event) and on send,
// so even a message typed but not yet sent survives a re-render.
// Deleting all the text clears the stored value, so the box comes
// back empty. Only the text is remembered — the recipient picks still
// reset every time, so Alan can't accidentally re-text the same group.
// Run: node scripts/test-custom-message-remember.js
const assert = require('assert');
const fs = require('fs');

let count = 0;
function check(cond, label) {
  count++;
  assert.ok(cond, label);
}

const appJs = fs.readFileSync(require.resolve('../public/app.js'), 'utf8');

// --- Extract the real helpers and run them against a stubbed localStorage ---
const blockSrc = appJs.match(/\/\/ ---------- Custom message remembered text ----------[\s\S]*?\/\/ ---------- \/Custom message remembered text ----------/);
assert.ok(blockSrc, 'Custom message remembered text block must exist in public/app.js');
function makeStore(initial = {}) {
  const data = { ...initial };
  return {
    data,
    getItem(k) { return k in data ? data[k] : null; },
    setItem(k, v) { data[k] = String(v); },
    removeItem(k) { delete data[k]; },
  };
}
const realLocalStorage = global.localStorage;
function withStore(store, fn) {
  global.localStorage = store;
  try { fn(); } finally { global.localStorage = realLocalStorage; }
}
const fns = eval(`(function () { ${blockSrc[0]}\n; return { CM_TEXT_KEY, loadCustomMessageText, saveCustomMessageText }; })()`);
const { CM_TEXT_KEY, loadCustomMessageText, saveCustomMessageText } = fns;
check(typeof loadCustomMessageText === 'function', 'loadCustomMessageText is a function');
check(typeof saveCustomMessageText === 'function', 'saveCustomMessageText is a function');
check(CM_TEXT_KEY === 'mpa_last_custom_message', 'storage key is mpa_last_custom_message');

// --- load: empty store, stored text, round-trip ---
withStore(makeStore(), () => {
  check(loadCustomMessageText() === '', 'nothing stored loads as an empty string');
});
withStore(makeStore({ mpa_last_custom_message: 'Hello league' }), () => {
  check(loadCustomMessageText() === 'Hello league', 'stored text loads back');
});
withStore(makeStore(), () => {
  saveCustomMessageText('Night 1 is Thursday');
  check(loadCustomMessageText() === 'Night 1 is Thursday', 'save then load round-trips the text');
});

// --- save: stores text, preserves newlines, clears on empty ---
{
  const store = makeStore();
  withStore(store, () => {
    saveCustomMessageText('Line one\nLine two — 6:30 PM');
    check(store.data.mpa_last_custom_message === 'Line one\nLine two — 6:30 PM', 'multi-line text is stored as typed');
    saveCustomMessageText('A newer message');
    check(store.data.mpa_last_custom_message === 'A newer message', 'a newer message replaces the old one');
    saveCustomMessageText('');
    check(!('mpa_last_custom_message' in store.data), 'saving an empty string clears the stored value');
    check(loadCustomMessageText() === '', 'after clearing, load returns empty');
  });
}
{
  const store = makeStore({ mpa_last_custom_message: 'keep me' });
  withStore(store, () => {
    saveCustomMessageText('   ');
    check(!('mpa_last_custom_message' in store.data), 'whitespace-only text clears the stored value');
  });
}
{
  const store = makeStore();
  withStore(store, () => {
    saveCustomMessageText('  padded text  ');
    check(store.data.mpa_last_custom_message === '  padded text  ', 'typed text is stored as-is, not trimmed');
  });
}

// --- save/load never throw when storage is unavailable ---
{
  const brokenStore = {
    getItem() { throw new Error('denied'); },
    setItem() { throw new Error('denied'); },
    removeItem() { throw new Error('denied'); },
  };
  let threw = null;
  withStore(brokenStore, () => {
    try {
      check(loadCustomMessageText() === '', 'load with broken storage returns empty, not a throw');
      saveCustomMessageText('anything');
      saveCustomMessageText('');
    } catch (e) { threw = e; }
  });
  check(!threw, 'save with broken storage does not throw');
}

// --- Static pins: the card prefills the textarea from storage ---
check(appJs.includes('<textarea id="cm-text" rows="4" style="width:100%" placeholder="Type your message here">${esc(loadCustomMessageText())}</textarea>'),
  'textarea is prefilled from the remembered text (escaped) on render');
check(appJs.includes('placeholder="Type your message here"'),
  'textarea placeholder is unchanged');

// --- Static pins: the wiring saves on input and on send ---
const wiringSrc = appJs.match(/\/\/ ---- custom message: pick recipients, send by text ----[\s\S]*?\n  \}/);
assert.ok(wiringSrc, 'custom message wiring block must exist in public/app.js');
const wiring = wiringSrc[0];
check(wiring.includes("cmTextEl.addEventListener('input', () => saveCustomMessageText(cmTextEl.value))"),
  'input event saves the text as Alan types it');
check(wiring.includes('saveCustomMessageText(text);'),
  'send handler saves the text when sending');
check(wiring.indexOf("saveCustomMessageText(text);") < wiring.indexOf('location.href = smsHref(phones, text);'),
  'send saves the text before opening Messages');
check(wiring.includes("const text = document.getElementById('cm-text').value.trim();"),
  'send still reads the textarea value for the message');
check(wiring.includes('location.href = smsHref(phones, text);'),
  'send still opens Messages with the text and the picked numbers only');

// --- Static pins: picks are NOT remembered ---
check(!appJs.includes('mpa_last_custom_picks'), 'no storage key exists for recipient picks');
check(!wiring.includes('localStorage'), 'the custom message wiring never touches localStorage directly (only the text helpers do)');
const cardSrc = appJs.match(/<div class="card"><h3>Custom message — pick who it goes to<\/h3>[\s\S]*?<\/div>`;/);
assert.ok(cardSrc, 'custom message card HTML must exist in public/app.js');
check(cardSrc[0].split('loadCustomMessageText').length - 1 === 1,
  'the only storage use in the card is the single textarea prefill, never a pick');
// The recipient checkboxes are built by cmRowHtml (grouped by phone
// type since 2026-12-10) — they must carry no remembered checked state.
const cmListLine = appJs.match(/const cmRowHtml = \(m, group\) => `[\s\S]*?`;/);
assert.ok(cmListLine, 'cmRowHtml builder must exist in public/app.js');
check(!cmListLine[0].includes('checked'), 'recipient checkboxes are built with no checked state');
check(cmListLine[0].includes('class="cm-pick"'), 'recipient checkboxes are still plain inputs');
check(cardSrc[0].includes('Type any message and choose who gets it'),
  'card wording is unchanged');

// --- Static pins: announce drafts untouched by this build ---
check(appJs.includes("function announceDraft({ league, sessions, free })") || appJs.includes('announceDraft('),
  'announce draft code still present');
check(!blockSrc[0].includes('announce'), 'the remembered-text block never touches the announce drafts');

console.log(`\nAll custom-message-remember tests passed (${count} assertions).`);
process.exit(0);
