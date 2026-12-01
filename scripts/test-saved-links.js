'use strict';
// Saved links — the "Links to send out" tab under Announce, grouped by
// category.
//
// Admin-only internal archive of links to send out for leagues. Saved
// links live in the database (migration 020 seeds the six starter links;
// migration 021 adds the category column, backfills the seeds, and seeds
// the How to opt in row; migration 022 seeds the What players see row)
// so they show on all of Alan's devices. The
// per-league join links are NOT stored — the Admin page generates those
// live from the leagues list and folds them into the Announcement links
// group.
//
// Stubs ../db + ../lib/auth before the router loads, then exercises the
// real saved-links endpoints against an in-memory pool, runs the real
// client grouping helper, and pins the client section statically.
// Run: node scripts/test-saved-links.js
const assert = require('assert');
const express = require('express');
const fs = require('fs');

// ---- in-memory state (as if migrations 020 + 021 had run) ------------------
const STARTERS = [
  { label: "Test League Night's announcement page", url: 'https://mpa-league-app.onrender.com/test-run.html', category: 'Announcement links' },
  { label: "Join Test League Night's", url: 'https://mpa-league-app.onrender.com/#/join/5', category: 'Announcement links' },
  { label: 'MPA app front page', url: 'https://mpa-league-app.onrender.com/', category: 'MPA tools' },
  { label: 'Players overview', url: 'https://mpa-league-app.onrender.com/overview.html', category: 'MPA tools' },
  { label: 'How joining MPA works', url: 'https://mpa-league-app.onrender.com/how-joining-works.html', category: 'MPA tools' },
  { label: 'League night flow', url: 'https://mpa-league-app.onrender.com/league-night-flow.html', category: 'MPA tools' },
];
const OPTIN = { label: 'How to opt in', url: 'https://mpa-league-app.onrender.com/opt-in.html', category: 'MPA tools' };
const SEED_ROWS = [...STARTERS, OPTIN].map((s, i) => ({
  id: i + 1, label: s.label, url: s.url, category: s.category,
  created_at: `2026-11-29T1${i}:00:00.000Z`,
}));
const links = SEED_ROWS.map((r) => ({ ...r }));
let nextId = 8;

// ---- stubbed db + auth -----------------------------------------------------
let adminOn = true;
function norm(text) {
  return String(text).replace(/\s+/g, ' ').trim();
}
function checkPlaceholders(sql, params) {
  const max = Math.max(0, ...(sql.match(/\$\d+/g) || []).map((m) => +m.slice(1)));
  assert.strictEqual(
    params.length, max,
    `placeholder mismatch (${params.length} params, SQL uses $${max}): ${sql}`
  );
}
const pool = {
  async query(text, params = []) {
    const sql = norm(text);
    checkPlaceholders(sql, params);

    if (sql === 'SELECT id, label, url, category, created_at FROM saved_links ORDER BY created_at DESC, id DESC') {
      const rows = [...links].sort((a, b) =>
        b.created_at.localeCompare(a.created_at) || b.id - a.id);
      return { rows, rowCount: rows.length };
    }
    if (sql === 'INSERT INTO saved_links (label, url, category) VALUES ($1, $2, $3) RETURNING id, label, url, category, created_at') {
      const row = { id: nextId++, label: params[0], url: params[1], category: params[2], created_at: new Date().toISOString() };
      links.push(row);
      return { rows: [row], rowCount: 1 };
    }
    if (sql === 'DELETE FROM saved_links WHERE id = $1 RETURNING id') {
      const idx = links.findIndex((l) => l.id === +params[0]);
      if (idx === -1) return { rows: [], rowCount: 0 };
      const [gone] = links.splice(idx, 1);
      return { rows: [{ id: gone.id }], rowCount: 1 };
    }
    throw new Error('unhandled SQL in stub pool: ' + sql);
  },
};
const dbPath = require.resolve('../server/db');
require.cache[dbPath] = { exports: { pool } };
const authPath = require.resolve('../server/lib/auth');
const realAuth = require(authPath);
require.cache[authPath] = {
  exports: {
    ...realAuth,
    requireAdmin: (req, res, next) =>
      (adminOn ? next() : res.status(401).json({ error: 'Admin sign-in required.' })),
    isAdmin: async () => adminOn,
  },
};

// ---- app -------------------------------------------------------------------
const app = express();
app.use(express.json());
app.use('/api', require('../server/routes/api'));

let server;
let count = 0;
function check(cond, label) {
  count++;
  assert.ok(cond, label);
}
async function req(method, path, body) {
  const res = await fetch(`http://127.0.0.1:${server.address().port}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, body: data };
}

(async () => {
  server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.on('listening', r));

  // --- list: seeded links, newest first --------------------------------------
  let r = await req('GET', '/api/admin/saved-links');
  check(r.status === 200, 'list returns 200, got ' + r.status);
  check(Array.isArray(r.body.links) && r.body.links.length === 7,
    'list has the 7 seeded links (6 starters + opt-in), got ' + JSON.stringify(r.body.links));
  check(r.body.links[0].label === 'How to opt in',
    'newest seeded link first, got ' + r.body.links[0].label);
  check(r.body.links[6].label === "Test League Night's announcement page",
    'oldest seeded link last, got ' + r.body.links[6].label);
  check(r.body.links.every((l) => l.id && l.label && l.url && l.category && l.created_at),
    'every listed link carries id, label, url, category, created_at');
  check(r.body.links.filter((l) => l.category === 'MPA tools').length === 5,
    'five seeded links are MPA tools');
  check(r.body.links.filter((l) => l.category === 'Announcement links').length === 2,
    'two seeded links are Announcement links');

  // --- create: valid save, category defaults to Other -------------------------
  r = await req('POST', '/api/admin/saved-links', {
    label: 'Spring sign-up page', url: 'https://example.com/spring',
  });
  check(r.status === 201, 'valid save is 201, got ' + r.status + ' ' + JSON.stringify(r.body));
  check(r.body.link && r.body.link.id === 8 && r.body.link.label === 'Spring sign-up page',
    'saved link returned with its new id');
  check(r.body.link.category === 'Other',
    'missing category defaults to Other, got ' + r.body.link.category);
  r = await req('GET', '/api/admin/saved-links');
  check(r.body.links.length === 8, 'saved link appears in the list');
  check(r.body.links[0].label === 'Spring sign-up page',
    'newest save is first in the list');

  // --- create: trims the inputs ----------------------------------------------
  r = await req('POST', '/api/admin/saved-links', {
    label: '  Padded label  ', url: '  https://example.com/padded  ',
  });
  check(r.status === 201, 'padded save is 201, got ' + r.status);
  check(r.body.link.label === 'Padded label' && r.body.link.url === 'https://example.com/padded',
    'label and url are trimmed on save');
  check(r.body.link.category === 'Other', 'padded save still defaults the category');

  // --- create: explicit category ----------------------------------------------
  r = await req('POST', '/api/admin/saved-links', {
    label: 'Tools link', url: 'https://example.com/tools', category: 'MPA tools',
  });
  check(r.status === 201, 'save with a category is 201, got ' + r.status);
  check(r.body.link.category === 'MPA tools',
    'explicit category is stored, got ' + r.body.link.category);
  r = await req('POST', '/api/admin/saved-links', {
    label: 'Blank category', url: 'https://example.com/blank-cat', category: '   ',
  });
  check(r.status === 201, 'save with a blank category is 201, got ' + r.status);
  check(r.body.link.category === 'Other',
    'blank category defaults to Other, got ' + r.body.link.category);
  r = await req('GET', '/api/admin/saved-links');
  check(r.body.links.length === 11, 'category saves appear in the list, got ' + r.body.links.length);

  // --- create: validation ------------------------------------------------------
  r = await req('POST', '/api/admin/saved-links', { url: 'https://example.com/no-label' });
  check(r.status === 400, 'missing label is 400, got ' + r.status);
  check(r.body.error === 'A label is required.', 'missing label message, got ' + JSON.stringify(r.body));
  r = await req('POST', '/api/admin/saved-links', { label: '   ', url: 'https://example.com/blank' });
  check(r.status === 400, 'blank label is 400, got ' + r.status);
  r = await req('POST', '/api/admin/saved-links', { label: 'No url' });
  check(r.status === 400, 'missing url is 400, got ' + r.status);
  check(r.body.error === 'The link must start with https://', 'missing url message');
  r = await req('POST', '/api/admin/saved-links', { label: 'Plain http', url: 'http://example.com/plain' });
  check(r.status === 400, 'http:// url is 400, got ' + r.status);
  check(r.body.error === 'The link must start with https://', 'http:// message');
  r = await req('POST', '/api/admin/saved-links', { label: 'No scheme', url: 'example.com/plain' });
  check(r.status === 400, 'scheme-less url is 400, got ' + r.status);
  r = await req('GET', '/api/admin/saved-links');
  check(r.body.links.length === 11, 'rejected saves insert nothing');

  // --- delete ------------------------------------------------------------------
  r = await req('DELETE', '/api/admin/saved-links/8');
  check(r.status === 200, 'delete of a saved link is 200, got ' + r.status);
  check(r.body.ok === true, 'delete returns ok');
  r = await req('GET', '/api/admin/saved-links');
  check(r.body.links.length === 10, 'deleted link leaves the list');
  check(!r.body.links.some((l) => l.id === 8), 'deleted id is gone');
  r = await req('DELETE', '/api/admin/saved-links/8');
  check(r.status === 404, 'deleting twice is 404, got ' + r.status);
  check(r.body.error === 'Link not found.', 'delete-404 message');
  r = await req('DELETE', '/api/admin/saved-links/999');
  check(r.status === 404, 'delete of an unknown id is 404, got ' + r.status);
  r = await req('DELETE', '/api/admin/saved-links/abc');
  check(r.status === 400, 'delete of a non-numeric id is 400, got ' + r.status);
  r = await req('GET', '/api/admin/saved-links');
  check(r.body.links.length === 10, 'failed deletes remove nothing');

  // --- Admin-only gating ---------------------------------------------------------
  adminOn = false;
  r = await req('GET', '/api/admin/saved-links');
  check(r.status === 401, 'signed-out list is 401, got ' + r.status);
  r = await req('POST', '/api/admin/saved-links', { label: 'X', url: 'https://example.com/x' });
  check(r.status === 401, 'signed-out save is 401, got ' + r.status);
  r = await req('DELETE', '/api/admin/saved-links/1');
  check(r.status === 401, 'signed-out delete is 401, got ' + r.status);
  r = await req('GET', '/api/admin/saved-links');
  check(r.status === 401, 'still 401 while signed out');
  adminOn = true;
  r = await req('GET', '/api/admin/saved-links');
  check(r.status === 200, 'list works again once signed in');
  check(r.body.links.length === 10, 'gating attempts changed nothing');

  // --- migration 020 ------------------------------------------------------------
  const migration020 = fs.readFileSync(require.resolve('../server/migrations/020_saved_links.sql'), 'utf8');
  check(migration020.includes('CREATE TABLE IF NOT EXISTS saved_links'),
    'migration 020 creates the saved_links table');
  check(migration020.includes('label TEXT NOT NULL') && migration020.includes('url TEXT NOT NULL'),
    'migration 020 has the label and url columns');
  for (const s of STARTERS) {
    check(migration020.includes(s.url), 'migration 020 seeds ' + s.url);
  }

  // --- migration 021: category column, backfill, opt-in seed --------------------
  const migration021 = fs.readFileSync(require.resolve('../server/migrations/021_saved_link_categories.sql'), 'utf8');
  check(migration021.includes('ALTER TABLE saved_links ADD COLUMN category TEXT NOT NULL DEFAULT'),
    'migration 021 adds the category column with a default');
  check(migration021.includes("'Other'"), 'migration 021 defaults the category to Other');
  check(migration021.includes("category = 'Announcement links'") &&
    migration021.includes('https://mpa-league-app.onrender.com/test-run.html') &&
    migration021.includes('https://mpa-league-app.onrender.com/#/join/5'),
    'migration 021 backfills the two announcement links');
  check(migration021.includes("category = 'MPA tools'") &&
    migration021.includes('https://mpa-league-app.onrender.com/') &&
    migration021.includes('https://mpa-league-app.onrender.com/overview.html') &&
    migration021.includes('https://mpa-league-app.onrender.com/how-joining-works.html') &&
    migration021.includes('https://mpa-league-app.onrender.com/league-night-flow.html'),
    'migration 021 backfills the four MPA tools links');
  check(migration021.includes("'How to opt in'") &&
    migration021.includes('https://mpa-league-app.onrender.com/opt-in.html') &&
    migration021.includes('NOT EXISTS'),
    'migration 021 seeds the How to opt in row, guarded against duplicates');

  // --- migration 022: seed the What players see link ---------------------------
  const migration022 = fs.readFileSync(require.resolve('../server/migrations/022_what_players_see_link.sql'), 'utf8');
  check(migration022.includes("'What players see'") &&
    migration022.includes('https://mpa-league-app.onrender.com/what-players-see.html') &&
    migration022.includes("'MPA tools'"),
    'migration 022 seeds the What players see row as MPA tools');
  check(migration022.includes('INSERT INTO saved_links (label, url, category)') &&
    migration022.includes('WHERE NOT EXISTS (SELECT 1 FROM saved_links WHERE url ='),
    'migration 022 inserts the row guarded against duplicates');

  // --- server: the routes sit behind requireAdmin -------------------------------
  const apiJs = fs.readFileSync(require.resolve('../server/routes/api.js'), 'utf8');
  check((apiJs.match(/router\.(get|post|delete)\('\/admin\/saved-links/g) || []).length === 3,
    'all three saved-links routes exist (GET, POST, DELETE)');
  check((apiJs.match(/router\.(get|post|delete)\('\/admin\/saved-links[^']*', auth\.requireAdmin/g) || []).length === 3,
    'all three saved-links routes use auth.requireAdmin');
  check(apiJs.includes('SELECT id, label, url, category, created_at FROM saved_links'),
    'list selects the category');
  check(apiJs.includes('INSERT INTO saved_links (label, url, category) VALUES ($1, $2, $3)'),
    'save inserts the category');

  // --- client: the grouping helper (the real code, extracted) --------------------
  const appJs = fs.readFileSync(require.resolve('../public/app.js'), 'utf8');
  const gStart = appJs.indexOf('// ---------- saved-links grouping ----------');
  const gEnd = appJs.indexOf('// ---------- /saved-links grouping ----------');
  check(gStart !== -1 && gEnd > gStart, 'grouping helper block is marked for extraction');
  const groupLinksRows = new Function(`${appJs.slice(gStart, gEnd)}; return groupLinksRows;`)();
  check(typeof groupLinksRows === 'function', 'groupLinksRows extracts as a function');

  // Seed rows, in API order (newest first), plus the auto join row.
  const seedApiOrder = [...SEED_ROWS].reverse();
  const seedJoins = [{ label: "Join Test League Night's", url: 'https://mpa-league-app.onrender.com/#/join/5' }];
  const seedGroups = groupLinksRows(seedApiOrder, seedJoins);
  check(seedGroups.map((g) => g.category).join('|') === 'MPA tools|Announcement links',
    'seed groups order MPA tools, then Announcement links, got ' + seedGroups.map((g) => g.category).join('|'));
  check(seedGroups[0].rows.map((r) => r.label).join('|') ===
    'MPA app front page|Players overview|How joining MPA works|League night flow|How to opt in',
    'MPA tools rows are oldest first, got ' + seedGroups[0].rows.map((r) => r.label).join('|'));
  check(seedGroups[1].rows.map((r) => r.label).join('|') ===
    "Join Test League Night's|Test League Night's announcement page|Join Test League Night's",
    'Announcement links rows are the auto join row, then the saved rows oldest first, got ' +
    seedGroups[1].rows.map((r) => r.label).join('|'));
  check(seedGroups[1].rows[0].savedId === null, 'auto join row carries no savedId (no Delete button)');
  check(seedGroups[1].rows[1].savedId === 1 && seedGroups[1].rows[2].savedId === 2,
    'saved rows carry their ids for Delete');

  // Other categories sort alphabetically after the two named groups.
  const mixed = groupLinksRows([
    { id: 3, label: 'Zebra link', url: 'https://example.com/z', category: 'Zebra', created_at: '2026-11-29T12:00:00.000Z' },
    { id: 2, label: 'Tools new', url: 'https://example.com/t2', category: 'MPA tools', created_at: '2026-11-29T15:00:00.000Z' },
    { id: 1, label: 'Tools old', url: 'https://example.com/t1', category: 'MPA tools', created_at: '2026-11-29T11:00:00.000Z' },
    { id: 5, label: 'Banner link', url: 'https://example.com/b', category: 'Banners', created_at: '2026-11-29T13:00:00.000Z' },
    { id: 4, label: 'No category link', url: 'https://example.com/n', category: null, created_at: '2026-11-29T14:00:00.000Z' },
    { id: 6, label: 'Announce saved', url: 'https://example.com/a', category: 'Announcement links', created_at: '2026-11-29T16:00:00.000Z' },
  ], seedJoins);
  check(mixed.map((g) => g.category).join('|') === 'MPA tools|Announcement links|Banners|Other|Zebra',
    'other categories sort alphabetically after the named groups, got ' + mixed.map((g) => g.category).join('|'));
  check(mixed[0].rows.map((r) => r.label).join('|') === 'Tools old|Tools new',
    'within a group, oldest first');
  check(mixed[3].rows[0].label === 'No category link',
    'a missing category lands in Other');
  check(groupLinksRows([], []).length === 0 && groupLinksRows(null, null).length === 0,
    'empty inputs group to nothing');

  // --- client: the section sits directly under Announce ---------------------------
  check(appJs.includes("section('links', 'Links to send out'"),
    'Links section rendered via the section() helper');
  const announceAt = appJs.indexOf("section('announce'");
  const linksAt = appJs.indexOf("section('links'");
  const registrationAt = appJs.indexOf("section('registration'");
  check(announceAt !== -1 && linksAt > announceAt && linksAt < registrationAt,
    'Links section sits directly under Announce (before Registration)');
  check(appJs.includes('groupLinksRows(savedLinks, joinLinks)'),
    'section renders through the grouping helper');
  check(appJs.includes('`${APP_URL}/#/join/${l.id}`'),
    'join links are generated live from the leagues list');
  check(appJs.includes('<h3>${esc(g.category)}</h3>'),
    'each group renders under its category heading');
  check(appJs.includes("${r.savedId ? `<button class=\"btn secondary small\" data-sl-del=\"${r.savedId}\">Delete</button>` : ''}"),
    'Delete appears only on saved rows, not on auto join rows');
  check(appJs.includes("api('/api/admin/saved-links')"),
    'saved links are fetched from the Admin endpoint');
  check(appJs.includes('id="sl-label"') && appJs.includes('id="sl-url"') && appJs.includes('id="sl-save"'),
    'add form has Label + URL + Save');
  check(appJs.includes('id="sl-cat"') && appJs.includes('list="sl-cats"') && appJs.includes('<datalist id="sl-cats">'),
    'add form has a Category field with a datalist of the existing groups');
  check(appJs.includes('Admin-only — players never see these links.'),
    'Admin-only fine print is in the section');
  check(appJs.includes("confirm('Delete this link?')"), 'delete asks first');
  check((appJs.match(/data-sl-copy/g) || []).length >= 2,
    'Copy buttons on the rows (template + handler)');
  check((appJs.match(/data-sl-del/g) || []).length >= 2,
    'Delete buttons are wired (row + handler)');
  check(appJs.includes("await navigator.clipboard.writeText(b.dataset.slCopy)"),
    'Copy writes the row URL to the clipboard');
  check(appJs.includes("post('/api/admin/saved-links', { label, url, category })"),
    'Save POSTs the new link with its category');
  check(appJs.includes('refreshAdminBody(leagues, league, me);'),
    'save/delete re-render via refreshAdminBody (page stays in place)');
  const saveBlock = appJs.slice(appJs.indexOf("document.getElementById('sl-save')"));
  check(!saveBlock.slice(0, 900).includes('renderAdmin();'),
    'save handler does not call bare renderAdmin() (no page reset)');

  // --- client: the section header color --------------------------------------------
  const css = fs.readFileSync(require.resolve('../public/styles.css'), 'utf8');
  check(css.includes('.admin-section.sec-links > button.head'),
    'sec-links header color rule exists (otherwise the title is invisible)');
  check(css.includes('#f0b429'), 'sec-links uses the preview gold accent');

  server.close();
  console.log(`\nAll saved-links tests passed (${count} assertions).`);
  process.exit(0);
})().catch((e) => {
  console.error(e);
  try { server.close(); } catch { /* already closed */ }
  process.exit(1);
});
