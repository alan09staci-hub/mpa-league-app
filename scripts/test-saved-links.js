'use strict';
// Saved links — the "Links to send out" tab under Announce.
//
// Admin-only internal archive of links to send out for leagues. Saved
// links live in the database (migration 020 seeds the six starter links)
// so they show on all of Alan's devices. The per-league join links are
// NOT stored — the Admin page generates those live from the leagues list.
//
// Stubs ../db + ../lib/auth before the router loads, then exercises the
// real saved-links endpoints against an in-memory pool, and pins the
// client section statically. Run: node scripts/test-saved-links.js
const assert = require('assert');
const express = require('express');
const fs = require('fs');

// ---- in-memory state (as if migration 020 had run) -------------------------
const STARTERS = [
  { label: "Test League Night's announcement page", url: 'https://mpa-league-app.onrender.com/test-run.html' },
  { label: "Join Test League Night's", url: 'https://mpa-league-app.onrender.com/#/join/5' },
  { label: 'MPA app front page', url: 'https://mpa-league-app.onrender.com/' },
  { label: 'Players overview', url: 'https://mpa-league-app.onrender.com/overview.html' },
  { label: 'How joining MPA works', url: 'https://mpa-league-app.onrender.com/how-joining-works.html' },
  { label: 'League night flow', url: 'https://mpa-league-app.onrender.com/league-night-flow.html' },
];
const links = STARTERS.map((s, i) => ({
  id: i + 1, label: s.label, url: s.url,
  created_at: `2026-11-29T1${i}:00:00.000Z`,
}));
let nextId = 7;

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

    if (sql === 'SELECT id, label, url, created_at FROM saved_links ORDER BY created_at DESC, id DESC') {
      const rows = [...links].sort((a, b) =>
        b.created_at.localeCompare(a.created_at) || b.id - a.id);
      return { rows, rowCount: rows.length };
    }
    if (sql === 'INSERT INTO saved_links (label, url) VALUES ($1, $2) RETURNING id, label, url, created_at') {
      const row = { id: nextId++, label: params[0], url: params[1], created_at: new Date().toISOString() };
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
  check(Array.isArray(r.body.links) && r.body.links.length === 6,
    'list has the 6 seeded links, got ' + JSON.stringify(r.body.links));
  check(r.body.links[0].label === 'League night flow',
    'newest seeded link first, got ' + r.body.links[0].label);
  check(r.body.links[5].label === "Test League Night's announcement page",
    'oldest seeded link last, got ' + r.body.links[5].label);
  check(r.body.links.every((l) => l.id && l.label && l.url && l.created_at),
    'every listed link carries id, label, url, created_at');

  // --- create: valid save -----------------------------------------------------
  r = await req('POST', '/api/admin/saved-links', {
    label: 'Spring sign-up page', url: 'https://example.com/spring',
  });
  check(r.status === 201, 'valid save is 201, got ' + r.status + ' ' + JSON.stringify(r.body));
  check(r.body.link && r.body.link.id === 7 && r.body.link.label === 'Spring sign-up page',
    'saved link returned with its new id');
  r = await req('GET', '/api/admin/saved-links');
  check(r.body.links.length === 7, 'saved link appears in the list');
  check(r.body.links[0].label === 'Spring sign-up page',
    'newest save is first in the list');

  // --- create: trims the inputs ----------------------------------------------
  r = await req('POST', '/api/admin/saved-links', {
    label: '  Padded label  ', url: '  https://example.com/padded  ',
  });
  check(r.status === 201, 'padded save is 201, got ' + r.status);
  check(r.body.link.label === 'Padded label' && r.body.link.url === 'https://example.com/padded',
    'label and url are trimmed on save');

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
  check(r.body.links.length === 8, 'rejected saves insert nothing');

  // --- delete ------------------------------------------------------------------
  r = await req('DELETE', '/api/admin/saved-links/7');
  check(r.status === 200, 'delete of a saved link is 200, got ' + r.status);
  check(r.body.ok === true, 'delete returns ok');
  r = await req('GET', '/api/admin/saved-links');
  check(r.body.links.length === 7, 'deleted link leaves the list');
  check(!r.body.links.some((l) => l.id === 7), 'deleted id is gone');
  r = await req('DELETE', '/api/admin/saved-links/7');
  check(r.status === 404, 'deleting twice is 404, got ' + r.status);
  check(r.body.error === 'Link not found.', 'delete-404 message');
  r = await req('DELETE', '/api/admin/saved-links/999');
  check(r.status === 404, 'delete of an unknown id is 404, got ' + r.status);
  r = await req('DELETE', '/api/admin/saved-links/abc');
  check(r.status === 400, 'delete of a non-numeric id is 400, got ' + r.status);
  r = await req('GET', '/api/admin/saved-links');
  check(r.body.links.length === 7, 'failed deletes remove nothing');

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
  check(r.body.links.length === 7, 'gating attempts changed nothing');

  // --- migration 020 ------------------------------------------------------------
  const migration = fs.readFileSync(require.resolve('../server/migrations/020_saved_links.sql'), 'utf8');
  check(migration.includes('CREATE TABLE IF NOT EXISTS saved_links'),
    'migration 020 creates the saved_links table');
  check(migration.includes('label TEXT NOT NULL') && migration.includes('url TEXT NOT NULL'),
    'migration 020 has the label and url columns');
  for (const s of STARTERS) {
    check(migration.includes(s.url), 'migration 020 seeds ' + s.url);
  }

  // --- server: the routes sit behind requireAdmin -------------------------------
  const apiJs = fs.readFileSync(require.resolve('../server/routes/api.js'), 'utf8');
  check((apiJs.match(/router\.(get|post|delete)\('\/admin\/saved-links/g) || []).length === 3,
    'all three saved-links routes exist (GET, POST, DELETE)');
  check((apiJs.match(/router\.(get|post|delete)\('\/admin\/saved-links[^']*', auth\.requireAdmin/g) || []).length === 3,
    'all three saved-links routes use auth.requireAdmin');

  // --- client: the section sits directly under Announce ---------------------------
  const appJs = fs.readFileSync(require.resolve('../public/app.js'), 'utf8');
  check(appJs.includes("section('links', 'Links to send out'"),
    'Links section rendered via the section() helper');
  const announceAt = appJs.indexOf("section('announce'");
  const linksAt = appJs.indexOf("section('links'");
  const registrationAt = appJs.indexOf("section('registration'");
  check(announceAt !== -1 && linksAt > announceAt && linksAt < registrationAt,
    'Links section sits directly under Announce (before Registration)');
  check(appJs.includes('Join links by league'), 'join-links-by-league group exists');
  check(appJs.includes('`${APP_URL}/#/join/${l.id}`'),
    'join links are generated live from the leagues list');
  check(appJs.includes('Saved links'), 'saved-links group exists');
  check(appJs.includes("api('/api/admin/saved-links')"),
    'saved links are fetched from the Admin endpoint');
  check(appJs.includes('id="sl-label"') && appJs.includes('id="sl-url"') && appJs.includes('id="sl-save"'),
    'add form has Label + URL + Save');
  check(appJs.includes('Admin-only — players never see these links.'),
    'Admin-only fine print is in the section');
  check(appJs.includes("confirm('Delete this link?')"), 'delete asks first');
  check((appJs.match(/data-sl-copy/g) || []).length >= 2,
    'Copy buttons on the join rows and the saved rows');
  check((appJs.match(/data-sl-del/g) || []).length >= 2,
    'Delete buttons are wired (row + handler)');
  check(appJs.includes("await navigator.clipboard.writeText(b.dataset.slCopy)"),
    'Copy writes the row URL to the clipboard');
  check(appJs.includes("post('/api/admin/saved-links', { label, url })"),
    'Save POSTs the new link');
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
