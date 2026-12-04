// Member Edit form — only one open at a time.
//
// The form uses fixed IDs (me-leagues, me-history, me-name, ...), so two
// open forms would share those IDs and the second form's fetches
// (document.getElementById) would update the first form's elements,
// leaving the second stuck on "Loading…" forever. Alan hit this on
// 2026-12-04: Patti's form was already open when he opened Juan's and
// John's, and both stayed on loading. Opening a form now closes the
// others first, so the IDs stay unique and the fetches always update the
// form on screen.
//
// Client (public/app.js): closeOtherMemberEdits clears every mem-edit-*
// slot except the one being opened. It is called in the member Edit
// button handler before the form is rendered.
// Run: node scripts/test-member-edit-form.js
const assert = require('assert');
const fs = require('fs');

let count = 0;
function check(cond, label) {
  count++;
  assert.ok(cond, label);
}

const appJs = fs.readFileSync(require.resolve('../public/app.js'), 'utf8');
const block = appJs.match(/\/\/ ---------- Member Edit form — one open at a time ----------[\s\S]*?\/\/ ---------- \/Member Edit form — one open at a time ----------/);
assert.ok(block, 'Member Edit form block must exist in public/app.js');
const fns = eval(`(function () { ${block[0]}\n; return { closeOtherMemberEdits }; })()`);

function makeSlot(id, html) {
  return { id, innerHTML: html, className: 'edit-slot' };
}

// --- closeOtherMemberEdits clears every mem-edit-* slot except the one given ---
{
  const realDocument = global.document;
  const patti = makeSlot('mem-edit-57', '<div class="card">Patti form</div>');
  const juan = makeSlot('mem-edit-55', '');
  const john = makeSlot('mem-edit-56', '<div class="card">John form</div>');
  const playerSlot = makeSlot('p-edit-58', '<div class="card">Player form</div>');
  const slots = [patti, juan, john, playerSlot];
  const documentStub = {
    querySelectorAll(sel) {
      if (sel === '.edit-slot[id^="mem-edit-"]') return slots.filter((s) => s.id.startsWith('mem-edit-'));
      return [];
    },
  };
  try {
    global.document = documentStub;
    // Opening Juan's form closes Patti's and John's, leaves Juan's alone.
    fns.closeOtherMemberEdits(juan);
    check(patti.innerHTML === '', "opening Juan's form closes Patti's open form");
    check(john.innerHTML === '', "opening Juan's form closes John's open form");
    check(juan.innerHTML === '', "Juan's own slot is untouched (it was empty before render)");
    check(playerSlot.innerHTML !== '', 'a Players edit slot is left alone');
    // Opening Patti's form now (with content) closes Juan's.
    patti.innerHTML = '<div class="card">Patti form</div>';
    juan.innerHTML = '<div class="card">Juan form</div>';
    fns.closeOtherMemberEdits(patti);
    check(juan.innerHTML === '', "opening Patti's form closes Juan's open form");
    check(patti.innerHTML !== '', "Patti's own slot is untouched");
  } finally {
    global.document = realDocument;
  }
}

// --- the Edit button handler calls it before rendering the form ---
{
  const handlerIdx = appJs.indexOf("button[data-mem-edit]");
  check(handlerIdx !== -1, 'member Edit buttons are wired');
  const callIdx = appJs.indexOf('closeOtherMemberEdits(slot);', handlerIdx);
  check(callIdx !== -1, 'Edit handler closes other member Edit forms');
  const renderIdx = appJs.indexOf('slot.innerHTML = `<div class="card">', callIdx);
  check(renderIdx !== -1 && callIdx < renderIdx, 'other forms close before this form renders');
  // Only one call site: the member Edit handler.
  const calls = appJs.split('closeOtherMemberEdits(slot)').length - 1;
  check(calls === 1, 'exactly one call site (the member Edit handler)');
}

console.log(`test-member-edit-form: ${count} checks passed`);
