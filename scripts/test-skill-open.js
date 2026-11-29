// "Open" Type and Skill (2026-11-28).
//
// Alan wanted an "Open" choice in the Create-a-League Type and Skill
// dropdowns (and the edit-league ones) for leagues open to every rating,
// instead of borrowing the 50+ age band as a never-gates workaround.
// "Open" never gates on rating, client and server, exactly like 50+.
// Run: node scripts/test-skill-open.js
const assert = require('assert');
const fs = require('fs');

let count = 0;
function check(cond, label) {
  count++;
  assert.ok(cond, label);
}

const appJs = fs.readFileSync(require.resolve('../public/app.js'), 'utf8');
const leagueJs = fs.readFileSync(require.resolve('../server/lib/league.js'), 'utf8');

// --- Extract the real gate from both sources and run it ---
function extractSkillGate(src, file) {
  const m = src.match(/function skillRangeError\(skill, rating, label = 'DUPR rating'\) \{[\s\S]*?\n\}/);
  assert.ok(m, `skillRangeError must exist in ${file}`);
  return eval(`(function () { ${m[0]}\n; return skillRangeError; })()`);
}
const clientGate = extractSkillGate(appJs, 'public/app.js');
const serverGate = extractSkillGate(leagueJs, 'server/lib/league.js');

for (const [name, gate] of [['client', clientGate], ['server', serverGate]]) {
  check(gate('Open', 2.0) === null, `${name}: Open never gates a 2.0`);
  check(gate('Open', 5.0) === null, `${name}: Open never gates a 5.0`);
  check(gate('50+', 2.0) === null, `${name}: 50+ still never gates`);
  check(gate('3.5-4.49', 2.0) !== null, `${name}: 3.5-4.49 still gates a 2.0 out`);
  check(gate('3.5-4.49', 4.0) === null, `${name}: 3.5-4.49 still lets a 4.0 in`);
  check(gate('5.0-ABOVE', 4.5) !== null, `${name}: 5.0-ABOVE still gates a 4.5 out`);
}

// --- The dropdowns offer Open in all four places ---
const opens = appJs.match(/<option>Open<\/option>/g) || [];
check(opens.length === 4, `exactly 4 Open options in app.js (got ${opens.length})`);
for (const id of ['cl-type', 'cl-skill', 'el-type', 'el-skill']) {
  const sel = appJs.match(new RegExp(`<select id="${id}">[\\s\\S]*?</select>`));
  assert.ok(sel, `${id} select must exist`);
  check(sel[0].includes('<option>Open</option>'), `${id} offers Open`);
}

// --- The database allows Open too (migration 018) ---
// The dropdowns and the gate were not enough on their own: the original
// CHECK constraints in 001_init.sql rejected 'Open' at INSERT time
// ("violates check constraint leagues_skill_check"), so creating an Open
// league failed even though the form offered it. Migration 018 widens
// both constraints; the old values must all survive the rewrite.
const mig018 = fs.readFileSync(
  require.resolve('../server/migrations/018_open_league_type_skill.sql'),
  'utf8'
);
for (const [name, list] of [
  ['skill', ['2.5-2.99', '3.0-3.49', '3.5-4.49', '5.0-ABOVE', '50+']],
  ['type', ['Intermediate', 'Intermediate/Advanced', 'Advanced', 'Elite', "Women''s"]],
]) {
  const re = new RegExp(`ADD CONSTRAINT leagues_${name}_check\\s*\\n?\\s*CHECK \\(\\s*${name} IN \\(([^)]+)\\)`, 'i');
  const m = mig018.match(re);
  assert.ok(m, `migration 018 re-adds leagues_${name}_check`);
  const values = m[1];
  check(values.includes("'Open'"), `migration 018 allows Open in ${name}`);
  for (const v of list) {
    check(values.includes(`'${v}'`), `migration 018 keeps '${v}' in ${name}`);
  }
  check(mig018.includes(`DROP CONSTRAINT IF EXISTS leagues_${name}_check`),
    `migration 018 drops the old leagues_${name}_check first`);
}

// --- Open's logo is purple (migration-free: code + the shield file) ---
// colorForLeague maps an Open type or skill to 'purple'; logoSrcFor maps
// 'purple' to /mpa-logo-purple.webp, which Alan uploaded to the repo's
// public/ folder by hand (images can't go through the connector push).
// The badge background comes from .mark.purple in styles.css.
function extractFn(src, name) {
  const m = src.match(new RegExp(`function ${name}\\([^)]*\\) \\{[\\s\\S]*?\\n\\}`));
  assert.ok(m, `${name} must exist in public/app.js`);
  return eval(`(function () { ${m[0]}\n; return ${name}; })()`);
}
const colorForLeague = extractFn(appJs, 'colorForLeague');
const logoSrcFor = extractFn(appJs, 'logoSrcFor');
check(colorForLeague({ type: 'Open', skill: '3.5-4.49' }) === 'purple', 'Open type -> purple');
check(colorForLeague({ type: 'Advanced', skill: 'Open' }) === 'purple', 'Open skill -> purple');
check(colorForLeague({ type: 'Open', skill: 'Open' }) === 'purple', 'Open type and skill -> purple');
check(colorForLeague({ type: 'Advanced', skill: '3.5-4.49' }) === 'blue', 'Advanced still blue');
check(colorForLeague({ type: 'Intermediate', skill: '50+' }) === 'red', '50+ still red');
check(colorForLeague(null) === 'black-yellow', 'no league still black-yellow');
check(logoSrcFor('purple') === '/mpa-logo-purple.webp', "purple -> '/mpa-logo-purple.webp'");
check(logoSrcFor('blue') === '/mpa-logo-blue.webp', 'blue still maps to its file');
check(logoSrcFor('black-yellow') === '/mpa-logo.webp', 'default still maps to the black-yellow shield');
const stylesCss = fs.readFileSync(require.resolve('../public/styles.css'), 'utf8');
check(/\.league-card \.mark\.purple \{ background: #8e44ad; \}/.test(stylesCss),
  '.mark.purple badge background is #8e44ad in styles.css');

// --- The edit-form PATCH accepts Open too ---
// The PATCH handler in server/routes/people.js validates type/skill
// against hardcoded lists that did not include 'Open' — saving the edit
// form with Type Open / Skill Open failed with 400 'Unknown league
// type.' even though the league was created fine (the create route has
// no such lists; the database CHECK constraints are the guard there).
const peopleJs = fs.readFileSync(require.resolve('../server/routes/people.js'), 'utf8');
// Run the handler's real validation lists (extracted, not retyped): the
// PATCH handler checks types.includes(b.type) / skills.includes(b.skill).
const typeList = peopleJs.match(/const types = \[([^\]]+)\]/);
assert.ok(typeList, 'PATCH type list must exist in server/routes/people.js');
const types = eval(`[${typeList[1]}]`);
check(types.includes('Open'), 'PATCH type list accepts Open');
check(!types.includes('Beginner'), 'PATCH type list still rejects an unknown type');
const skillList = peopleJs.match(/const skills = \[([^\]]+)\]/);
assert.ok(skillList, 'PATCH skill list must exist in server/routes/people.js');
const skills = eval(`[${skillList[1]}]`);
check(skills.includes('Open'), 'PATCH skill list accepts Open');
check(!skills.includes('Beginner'), 'PATCH skill list still rejects an unknown skill range');

console.log(`test-skill-open: ${count} assertions passed`);
