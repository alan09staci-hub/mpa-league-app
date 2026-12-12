'use strict';
/* MPA League App — Phase 1 frontend (plain JS, mobile-first).
   Player identity is device-local: tap your name, it is remembered. */
const app = document.getElementById('app');
const modalRoot = document.getElementById('modalRoot');
const toastRoot = document.getElementById('toastRoot');

const YMCA_ADDR = 'YMCA, 601 26th Ave SE, Moultrie, GA 31768';
const MAPS_Q = encodeURIComponent(YMCA_ADDR);

function toast(msg) {
  toastRoot.innerHTML = `<div class="toast"></div>`;
  toastRoot.firstChild.textContent = msg;
  setTimeout(() => { toastRoot.innerHTML = ''; }, 2600);
}

async function api(path, opts = {}) {
  const res = await fetch(path, {
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
    ...opts,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}
const post = (p, body) => api(p, { method: 'POST', body: JSON.stringify(body || {}) });

// ---------- identity (device-local) ----------
function getIdentity() {
  try { return JSON.parse(localStorage.getItem('mpa_identity') || 'null'); } catch { return null; }
}
function setIdentity(personId, name) {
  localStorage.setItem('mpa_identity', JSON.stringify({ personId, name }));
  renderIdentity();
}
function clearIdentity() {
  localStorage.removeItem('mpa_identity');
  renderIdentity();
}
// Query string carrying the device's player identity to night endpoints,
// so the server can tell whether this viewer is part of the night.
function viewerQs() {
  const id = getIdentity();
  return id ? `?viewer=${id.personId}` : '';
}
// "View as player" — an Admin-only switch on night pages that hides the
// admin controls so Alan can check exactly what players see, without
// signing out of Admin. Stored per device; the server still decides what
// isAdmin is, and every admin route still requires the Admin sign-in —
// this only changes what this device renders.
const VIEW_AS_PLAYER_KEY = 'mpa_view_as_player';
function viewAsPlayer() {
  try { return localStorage.getItem(VIEW_AS_PLAYER_KEY) === '1'; } catch { return false; }
}
function setViewAsPlayer(v) {
  try { localStorage.setItem(VIEW_AS_PLAYER_KEY, v ? '1' : '0'); } catch {}
}
// ---------- Waving-flag medal cards ----------
// The flag is an inline SVG built by JS (13 stripes, blue canton, 50
// stars) and painted into each medal card's empty <svg class="flag-svg">
// after the night page renders — the cards are rebuilt from innerHTML on
// every render, so the SVG must be rebuilt each time. Ported from the
// medals-with-waving-flag-background preview; decorative only.
const FLAG_WRAP_HTML = `<div class="flag-wrap" aria-hidden="true"><svg class="flag-svg" viewBox="0 0 190 100" preserveAspectRatio="none"></svg><div class="flag-folds"></div><div class="flag-shine"></div><div class="flag-scrim"></div></div>`;
function flagPauseBtnHtml() {
  const paused = document.body.classList.contains('paused');
  return `<button class="flag-pause" id="flag-pause" aria-pressed="${paused}"><span class="flag-dot"></span><span>${paused ? 'Play the wave' : 'Pause the wave'}</span></button>`;
}
function buildFlagSvg(svg) {
  const NS = 'http://www.w3.org/2000/svg';
  const W = 190, H = 100, stripeH = H / 13;
  const el = (tag, attrs) => {
    const n = document.createElementNS(NS, tag);
    for (const k in attrs) n.setAttribute(k, attrs[k]);
    return n;
  };
  for (let i = 0; i < 13; i++) {
    svg.appendChild(el('rect', { x: 0, y: (i * stripeH).toFixed(2), width: W, height: (stripeH + 0.3).toFixed(2), fill: i % 2 === 0 ? '#b22234' : '#f4f1e8' }));
  }
  const cantonW = W * 0.4, cantonH = stripeH * 7;
  svg.appendChild(el('rect', { x: 0, y: 0, width: cantonW, height: cantonH.toFixed(2), fill: '#3c3b6e' }));
  const starPoints = (cx, cy, r) => {
    const pts = [];
    for (let i = 0; i < 10; i++) {
      const ang = -Math.PI / 2 + (i * Math.PI) / 5;
      const rad = i % 2 === 0 ? r : r * 0.42;
      pts.push((cx + rad * Math.cos(ang)).toFixed(2) + ',' + (cy + rad * Math.sin(ang)).toFixed(2));
    }
    return pts.join(' ');
  };
  for (let row = 0; row < 9; row++) {
    const n = row % 2 === 0 ? 6 : 5;
    const cy = (row + 0.5) * (cantonH / 9);
    for (let col = 0; col < n; col++) {
      const cx = (col + (n === 5 ? 1 : 0.5)) * (cantonW / 6);
      svg.appendChild(el('polygon', { points: starPoints(cx, cy, 2.5), fill: '#f4f1e8' }));
    }
  }
}
function paintFlags() {
  document.querySelectorAll('svg.flag-svg').forEach((svg) => {
    if (svg.childNodes.length) return;
    buildFlagSvg(svg);
  });
}
// ---------- Ribbon medals (shared SVG) ----------
// Ported from the ribbon-medals-preview artifact (approved 2026-11-25):
// a red-white-blue striped V-ribbon, a radial-gradient metal disc with a
// darker rim, a laurel wreath, small "MPA" lettering above the big place
// number. One helper serves every medal spot: night cards use detail
// 'mid' (disc 56px), Finished cards use 'small' (24px wide, laurel
// simplified). The champion banner's trophy is separate and untouched.
const MEDAL_METALS = {
  gold: { hi: '#ffe98a', mid: '#f6bd2e', rim: '#9a6b00', deep: '#7a5200', laurel: '#a87c0a', ring: '#c99700' },
  silver: { hi: '#ffffff', mid: '#ccd0d6', rim: '#787d85', deep: '#54585e', laurel: '#878c94', ring: '#9aa0a8' },
  bronze: { hi: '#ffc890', mid: '#d98e4a', rim: '#7c4a1e', deep: '#63380f', laurel: '#96601f', ring: '#a86a2c' },
};
const MEDAL_RIBBON = { red: '#c0272d', white: '#f4f1ea', blue: '#22408c' };
const MEDAL_KEYS = ['gold', 'silver', 'bronze'];
function medalStrapSlices(topL, topR, botL, botR, colors) {
  // Split a strap quad into 3 lengthwise stripes.
  let out = '';
  for (let i = 0; i < 3; i++) {
    const t0 = topL + (topR - topL) * i / 3, t1 = topL + (topR - topL) * (i + 1) / 3;
    const b0 = botL + (botR - botL) * i / 3, b1 = botL + (botR - botL) * (i + 1) / 3;
    out += '<polygon points="' + t0 + ',2 ' + t1 + ',2 ' + b1 + ',52 ' + b0 + ',52" fill="' + colors[i] + '"/>';
  }
  return out;
}
function medalLeaves(cx, cy, r, m, count, leafLen) {
  // Laurel leaves along two arcs, from the bottom of the disc up each side.
  let out = '';
  const sides = [
    { from: 100, to: 174 }, // left branch (degrees, y-down)
    { from: 80, to: 6 }, // right branch
  ];
  for (let s = 0; s < sides.length; s++) {
    const a0 = sides[s].from, a1 = sides[s].to;
    for (let i = 0; i < count; i++) {
      const t = count === 1 ? 0 : i / (count - 1);
      const deg = a0 + (a1 - a0) * t;
      const rad = deg * Math.PI / 180;
      const x = cx + r * Math.cos(rad), y = cy + r * Math.sin(rad);
      const tilt = deg + (s === 0 ? 38 : -38) + 90;
      out += '<ellipse cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" rx="' + leafLen + '" ry="' + (leafLen * 0.42).toFixed(1) +
        '" fill="' + m.laurel + '" opacity="0.9" transform="rotate(' + tilt.toFixed(0) + ' ' + x.toFixed(1) + ' ' + y.toFixed(1) + ')"/>';
    }
    // stem arc
    const r0 = a0 * Math.PI / 180, r1 = a1 * Math.PI / 180;
    const x0 = cx + r * Math.cos(r0), y0 = cy + r * Math.sin(r0);
    const x1 = cx + r * Math.cos(r1), y1 = cy + r * Math.sin(r1);
    const sweep = s === 0 ? 0 : 1;
    out += '<path d="M ' + x0.toFixed(1) + ' ' + y0.toFixed(1) + ' A ' + r + ' ' + r + ' 0 0 ' + sweep + ' ' +
      x1.toFixed(1) + ' ' + y1.toFixed(1) + '" fill="none" stroke="' + m.laurel + '" stroke-width="1.6" opacity="0.85"/>';
  }
  return out;
}
function medalSvg(place, detail) {
  const m = MEDAL_METALS[MEDAL_KEYS[(place || 1) - 1]] || MEDAL_METALS.gold;
  const num = place || 1;
  const gid = 'medal-' + (detail || 'mid') + '-' + num + '-' + Math.random().toString(36).slice(2, 7);
  const cx = 60, cy = 94, R = 37;
  const leafCount = detail === 'small' ? 3 : 5;
  const leafLen = detail === 'small' ? 4.6 : 5.6;
  const numSize = detail === 'small' ? 36 : 34;
  const mpaSize = detail === 'small' ? 10.5 : 11.5;
  const red = MEDAL_RIBBON.red, white = MEDAL_RIBBON.white, blue = MEDAL_RIBBON.blue;
  let s = '';
  s += '<svg viewBox="0 0 120 140" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">';
  s += '<defs><radialGradient id="g' + gid + '" cx="38%" cy="32%" r="80%">' +
    '<stop offset="0%" stop-color="' + m.hi + '"/><stop offset="55%" stop-color="' + m.mid + '"/>' +
    '<stop offset="100%" stop-color="' + m.rim + '"/></radialGradient></defs>';
  // Ribbon: left strap red-white-blue (outer to inner), right strap mirrored (inner to outer)
  s += medalStrapSlices(20, 50, 44, 62, [red, white, blue]);
  s += medalStrapSlices(70, 100, 58, 76, [blue, white, red]);
  // Ribbon fold shading
  s += '<polygon points="20,2 50,2 62,52 44,52" fill="rgba(0,0,0,0.10)"/>';
  s += '<polygon points="85,2 100,2 76,52 67,52" fill="rgba(0,0,0,0.16)"/>';
  s += '<polygon points="20,2 32,2 48,52 44,52" fill="rgba(255,255,255,0.10)"/>';
  // Ring joining ribbon to disc
  s += '<rect x="54" y="47" width="12" height="13" rx="4" fill="none" stroke="' + m.ring + '" stroke-width="3.4"/>';
  // Disc: darker rim + gradient face + inner line
  s += '<circle cx="' + cx + '" cy="' + cy + '" r="' + R + '" fill="' + m.rim + '"/>';
  s += '<circle cx="' + cx + '" cy="' + cy + '" r="' + (R - 3) + '" fill="url(#g' + gid + ')"/>';
  s += '<circle cx="' + cx + '" cy="' + cy + '" r="' + (R - 6.5) + '" fill="none" stroke="' + m.rim + '" stroke-width="1.1" opacity="0.55"/>';
  // Laurel
  s += medalLeaves(cx, cy, R - 10.5, m, leafCount, leafLen);
  // MPA lettering above the number, in the metal's dark shade
  s += '<text x="' + cx + '" y="' + (cy - 14) + '" text-anchor="middle" dominant-baseline="central" ' +
    'font-family="Barlow, system-ui, sans-serif" font-weight="700" letter-spacing="1.6" font-size="' + mpaSize + '" fill="' + m.deep + '">MPA</text>';
  // Number
  s += '<text x="' + cx + '" y="' + (cy + 9) + '" text-anchor="middle" dominant-baseline="central" ' +
    'font-family="Barlow, system-ui, sans-serif" font-weight="800" font-size="' + numSize + '" fill="' + m.deep + '">' + num + '</text>';
  // Highlight
  s += '<ellipse cx="' + (cx - 13) + '" cy="' + (cy - 16) + '" rx="13" ry="7" fill="#ffffff" opacity="0.20" transform="rotate(-24 ' + (cx - 13) + ' ' + (cy - 16) + ')"/>';
  s += '</svg>';
  return s;
}
// ---------- /Ribbon medals ----------
function renderIdentity() {
  syncAdminLink();
  const slot = document.getElementById('identitySlot');
  const id = getIdentity();
  if (!id) { slot.innerHTML = ''; return; }
  const first = id.name.split(' ')[0];
  const initial = (first[0] || '?').toUpperCase();
  slot.innerHTML = `<div class="acct">
    <button class="identity-chip" id="acctBtn" aria-haspopup="true"><span class="avatar">${initial}</span>${esc(first)} ▾</button>
    <div class="acct-menu" id="acctMenu" hidden>
      <a href="#/dashboard">My Dashboard</a>
      <a href="#/profile">My Profile</a>
      <a href="#/myleagues">My Leagues</a>
      <button id="acctSwitch">Switch identity</button>
    </div>
  </div>`;
  const menu = document.getElementById('acctMenu');
  document.getElementById('acctBtn').onclick = (e) => {
    e.stopPropagation();
    menu.hidden = !menu.hidden;
  };
  document.addEventListener('click', function closeMenu(e) {
    if (!e.target.closest('.acct')) { menu.hidden = true; }
  });
  menu.querySelectorAll('a').forEach((a) => { a.onclick = () => { menu.hidden = true; }; });
  document.getElementById('acctSwitch').onclick = () => {
    clearIdentity();
    myLeaguesCache = null;
    toast('Pick your name again to identify yourself.');
    render();
  };
}

// The Admin link in the header shows only while this device is signed
// in as Admin — players never see it. The sign-in link lives in the
// footer instead, so it is always findable without sitting in the
// header. (The archive lives on the Admin page, not in the header.)
async function syncAdminLink() {
  const link = document.getElementById('adminLink');
  if (!link) return;
  const me = await api('/api/admin/me').catch(() => ({ admin: false }));
  link.hidden = !me.admin;
  // Red dot on the ADMIN tab while anything is new/waiting for Alan —
  // Admin-only: the link is hidden for everyone else, and the alerts
  // fetch itself requires the Admin sign-in.
  if (me.admin) {
    try {
      const alerts = await api('/api/admin/alerts');
      updateAdminDot(alertTotal(alerts));
    } catch { updateAdminDot(0); }
  } else {
    updateAdminDot(0);
  }
}

// ---------- helpers ----------
function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// ---------- court sizes ----------
// Court sizes — manual split (Alan, 2026-12-07): the organizer types the
// court sizes (e.g. 5-5-6-6-6) and the opted-in players fill the courts
// in standings order, best players on Court 1 first. No player is moved
// by name; only the sizes are set. The messages mirror
// server/lib/schedule.js validateCourtSizes — keep them identical.
// Extracted by scripts/test-court-sizes.js — keep the markers.
// [court-sizes-start]
function parseCourtSizes(text) {
  const t = String(text || '').trim();
  if (!t) return null;
  if (!/^\d+([-\s,]+\d+)*$/.test(t)) return null;
  return t.split(/[-\s,]+/).map((x) => parseInt(x, 10));
}
// Auto-format as Alan types (2026-12-07): the iPhone keyboard has no dash
// on its main layout, so Alan types digits only and the dashes appear
// between them — typing 5566 becomes 5-5-6-6, with no dash after the last
// digit. Pasting a dashed value normalizes the same way, and deleting a
// digit re-formats what is left (no trailing dash).
function formatCourtSizes(text) {
  const digits = String(text || '').replace(/\D/g, '');
  return digits.split('').join('-');
}
// The automatic split, exactly as the server's partitionCourts: Court 1
// is exactly the top 5 when the rest can form courts of 4–6 (extras on
// the LAST courts); otherwise the even split (extras on the first courts).
function autoCourtSizes(n) {
  if (n < 4) return [];
  const courtCount = Math.ceil(n / 6);
  let sizes = [];
  if (courtCount > 1) {
    const rest = n - 5;
    const restCourts = courtCount - 1;
    if (rest >= 4 * restCourts && rest <= 6 * restCourts) {
      sizes.push(5);
      const base = Math.floor(rest / restCourts);
      const rem = rest % restCourts;
      for (let c = 0; c < restCourts; c++) sizes.push(base + (c >= restCourts - rem ? 1 : 0));
    }
  }
  if (!sizes.length) {
    const base = Math.floor(n / courtCount);
    const rem = n % courtCount;
    for (let c = 0; c < courtCount; c++) sizes.push(base + (c < rem ? 1 : 0));
  }
  return sizes;
}
function courtSizesError(sizes, playerCount) {
  if (!sizes || !sizes.length) return 'Enter the court sizes, e.g. 5-5-6-6-6.';
  if (sizes.length > 6) return 'At most 6 courts.';
  for (let i = 0; i < sizes.length; i++) {
    if (sizes[i] < 4) return `Court ${i + 1} has only ${sizes[i]} player(s) — courts need 4–6.`;
    if (sizes[i] > 6) return `Court ${i + 1} has ${sizes[i]} players — courts hold at most 6.`;
  }
  const total = sizes.reduce((a, b) => a + b, 0);
  if (total < playerCount) return `The sizes add up to ${total} but ${playerCount} players are opted in — ${playerCount - total} short.`;
  if (total > playerCount) return `The sizes add up to ${total} but only ${playerCount} players are opted in — ${total - playerCount} over.`;
  return null;
}
// Slice players in order by each size. Court 1 gets the first (best)
// players, then Court 2, and so on.
function sliceCourtsBySizes(players, sizes) {
  const courts = [];
  let i = 0;
  for (const size of sizes) { courts.push(players.slice(i, i + size)); i += size; }
  return courts;
}
// [court-sizes-end]
function fmtDateTime(iso) {
  const d = new Date(iso);
  return d.toLocaleString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
}
function asLocalDate(iso) {
  // Date-only strings ("2026-11-07") must not shift a day in US timezones.
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return new Date(iso + 'T12:00:00');
  return new Date(iso);
}
function fmtDateShort(iso) {
  const d = asLocalDate(iso);
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}
// ---------- Registration close (Alan, 2026-12-12) ----------
// A league closes when Alan flips the switch closed, the roster hits
// the max (36), or the Registration closes date passes — then the
// roster is locked, no one let in until the next league. The server
// computes the state (registration_state on league payloads,
// registrationState on the league detail); this mirrors it only as a
// fallback for payloads without it. Extracted by
// scripts/test-registration-close.js — keep the markers.
// ---------- Registration close helpers (extracted by test-registration-close.js) ----------
function registrationCloseLabel(closeDate) {
  if (!closeDate) return null;
  const d = new Date(String(closeDate).slice(0, 10) + 'T12:00:00Z');
  if (Number.isNaN(d.getTime())) return String(closeDate).slice(0, 10);
  return d.toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'long', month: 'short', day: 'numeric' });
}
function registrationStateOf(league, detail) {
  if (detail && detail.registrationState) return detail.registrationState;
  if (league && league.registration_state) return league.registration_state;
  const maxPlayers = (league && league.max_players) || 36;
  const rosterCount = league && league.player_count != null ? league.player_count : 0;
  const closeDate = league && league.registration_close_date
    ? String(league.registration_close_date).slice(0, 10) : null;
  const switchOpen = detail
    ? detail.registrationSwitchOpen !== false
    : !league || league.registration_open !== false;
  const todayNY = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date());
  const reason = rosterCount >= maxPlayers ? 'full'
    : closeDate && todayNY > closeDate ? 'date'
    : !switchOpen ? 'admin' : null;
  return {
    open: reason === null, reason, switchOpen, closeDate,
    closeDateLabel: registrationCloseLabel(closeDate),
    rosterCount, maxPlayers, spotsLeft: Math.max(0, maxPlayers - rosterCount),
  };
}
// Plain-words line for players: spots + close date while open, the
// reason once closed.
function registrationStatusLine(state) {
  if (!state) return '';
  if (state.open) {
    const spots = `${state.spotsLeft} spot${state.spotsLeft === 1 ? '' : 's'} left`;
    return state.closeDate
      ? `Registration closes ${state.closeDateLabel}, or when it fills at ${state.maxPlayers} — ${spots}.`
      : `${spots} — registration closes when it fills at ${state.maxPlayers}.`;
  }
  if (state.reason === 'full') return `This league is full (${state.rosterCount}/${state.maxPlayers}) — registration is closed.`;
  if (state.reason === 'date') return `Registration closed on ${state.closeDateLabel}.`;
  return 'Registration is closed.';
}
// ---------- /Registration close helpers ----------

function fmtTimeShort(iso) {
  const d = new Date(iso);
  return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
}
// "HH:MM" for a <input type="time">, in the league zone — the value for
// a night's start-time control (Admin → Game day tools, Alan 2026-12-09).
function timeInputValue(iso) {
  return new Date(iso).toLocaleTimeString('en-GB', { timeZone: 'America/New_York', hourCycle: 'h23', hour: '2-digit', minute: '2-digit' });
}
// "HH:MM" (24-hour, from a time input) -> plain 12-hour words, e.g.
// "18:30" -> "6:30 PM", "09:00" -> "9:00 AM". The native time input's
// AM/PM is small and easy to misread (Alan read 6:30 PM as AM, Dec 9),
// so the Start time control shows this big readout next to the input.
function fmtTimeInput(hhmm) {
  if (typeof hhmm !== 'string') return '';
  const m = hhmm.match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return '';
  const h24 = parseInt(m[1], 10);
  const mm = m[2];
  if (h24 < 0 || h24 > 23) return '';
  const ampm = h24 < 12 ? 'AM' : 'PM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${mm} ${ampm}`;
}
// Options for the Start time dropdown (Admin → Game day tools, Alan
// 2026-12-09): every 30 minutes, 6:00 AM–9:30 PM, each shown in plain
// 12-hour words so AM/PM is unmistakable. `selected` is the current
// "HH:MM" — if it is not on the 30-minute grid it is added so the
// dropdown still shows the night's real time.
function timeSelectOptions(selected) {
  const opts = [];
  for (let mins = 6 * 60; mins <= 21 * 60 + 30; mins += 30) {
    const hh = String(Math.floor(mins / 60)).padStart(2, '0');
    const mm = String(mins % 60).padStart(2, '0');
    opts.push(`${hh}:${mm}`);
  }
  if (selected && !opts.includes(selected)) opts.push(selected);
  opts.sort();
  return opts.map((v) => `<option value="${v}"${v === selected ? ' selected' : ''}>${fmtTimeInput(v)}</option>`).join('');
}
// Activity times render in the league timezone (America/New_York).
function fmtActivityTime(iso) {
  const d = new Date(iso);
  return d.toLocaleString('en-US', { timeZone: 'America/New_York', weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
}
function fmtClock(t) {
  const parts = String(t || '').split(':');
  const h = Number(parts[0]);
  const m = Number(parts[1] || 0);
  if (Number.isNaN(h)) return String(t || '');
  const ampm = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 || 12;
  return `${h12}:${String(m).padStart(2, '0')} ${ampm}`;
}
// Phone numbers display as (xxx) xxx-xxxx no matter how they were typed in.
// Anything that is not a 10-digit US number (after dropping a leading 1)
// displays exactly as stored — never mangled. Stored values are untouched.
function fmtPhone(v) {
  if (v == null) return '';
  const digits = String(v).replace(/\D/g, '');
  let d = digits;
  if (d.length === 11 && d[0] === '1') d = d.slice(1);
  if (d.length !== 10) return String(v);
  return `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`;
}
// ---------- sms: links (shared) ----------
// Build an sms: link for one or more recipients. Every number is reduced
// to digits only first: stored numbers can carry formatting like
// "(229) 555-1234" — only the Admin member-edit save strips to digits,
// the join / Become a Member forms store the number exactly as typed —
// and iOS drops every recipient after the first when the addresses in a
// plain sms: URL carry parens or dashes. Multiple recipients use Apple's
// documented sms:/open?addresses= form; a single recipient keeps the
// plain sms:{number}?&body=... shape. Callers only call with >= 1 number.
function smsHref(phones, text) {
  const nums = (Array.isArray(phones) ? phones : [phones])
    .map((p) => String(p ?? '').replace(/\D/g, ''))
    .filter(Boolean);
  const body = encodeURIComponent(text || '');
  if (nums.length > 1) return `sms:/open?addresses=${nums.join(',')}&body=${body}`;
  return `sms:${nums[0] || ''}?&body=${body}`;
}
// ---------- /sms: links ----------
// ---------- Contact League row (league page) ----------
// Email is always there; the Call / Text buttons appear only when the
// organizer set a contact phone on the league (Admin league form, stored
// as contact_phone, NULL when blank). The number is never rendered as
// text — only the dial links carry it, digits-only, so formatting in the
// stored value ("(229) 555-0100") cannot leak into a URL. Extracted by
// scripts/test-league-contact-phone.js — keep the markers.
function contactPhoneDigits(v) {
  return String(v ?? '').replace(/\D/g, '');
}
function contactRowHtml(league) {
  const email = '<a class="btn secondary" href="mailto:moultriepickleball@gmail.com?subject=MPA%20league%20question">Email the league</a>';
  const digits = contactPhoneDigits(league && league.contact_phone);
  if (!digits) return `<div class="btnrow">${email}</div>`;
  const call = `<a class="btn secondary" href="tel:${digits}">Call</a>`;
  const text = `<a class="btn secondary" href="${smsHref(digits, 'MPA league question')}">Text</a>`;
  return `<div class="btnrow">${email}${call}${text}</div>`;
}
// ---------- /Contact League row ----------
// ---------- Landing page Contact League section ----------
// Below the Members / My Leagues row on the front page: a "Contact League"
// header with an "email" tab and, next to it, Call and Text tabs. The
// Call / Text tabs appear only when a league has a contact phone set
// (same rule as the league page: the organizer types it in the Admin
// league form, stored as contact_phone, NULL when blank). No "phone/text"
// toggle — it was a redundant third tab that only revealed Call and Text
// (Alan, 2026-12-04). The number is never rendered as text — only the
// dial links carry it, digits-only.
// Which league's number: the viewer's first league with one set, else
// the first league in the list with one set, else none (email only).
// Extracted by scripts/test-landing-contact.js — keep the markers.
function landingContactLeague(mineFull, leagues) {
  const pick = (list) => (list || []).find((l) => contactPhoneDigits(l && l.contact_phone));
  return pick(mineFull) || pick(leagues) || null;
}
function landingContactHtml(mineFull, leagues) {
  const email = '<a class="btn secondary" href="mailto:moultriepickleball@gmail.com?subject=MPA%20league%20question">email</a>';
  const league = landingContactLeague(mineFull, leagues);
  if (!league) return `<h2>Contact League</h2><div class="btnrow">${email}</div>`;
  const digits = contactPhoneDigits(league.contact_phone);
  const call = `<a class="btn secondary" href="tel:${digits}">Call</a>`;
  const text = `<a class="btn secondary" href="${smsHref(digits, 'MPA league question')}">Text</a>`;
  return `<h2>Contact League</h2><div class="btnrow">${email}${call}${text}</div>`;
}
// ---------- /Landing page Contact League section ----------
// ---------- Phone type (iPhone / Android) ----------
// Recorded, never inferred: a phone number cannot say which it is, so
// the type is picked on the join / profile / Admin edit forms and stored
// on the person record. The tag shows only when the type is known —
// unknown players get no tag and no guess. Kept free of DOM access so
// scripts/test-phone-type.js can extract and run the real code.
function phoneTypeTag(phoneType) {
  const t = String(phoneType || '').toLowerCase();
  if (t === 'iphone') return ' <span class="phone-type iphone">iPhone</span>';
  if (t === 'android') return ' <span class="phone-type android">Android</span>';
  return '';
}
// Group members by phone type for the Custom message picker (Alan,
// 2026-12-10): he texts iPhone members from his desktop (iMessage)
// but Android members only from his iPhone, so the picker is split
// into an iPhone group and an Android group, each with its own
// "All …" button. Grouping is by the stored phone_type — required at
// sign-up — so a new member lands in the right group automatically.
// A member with no/unknown phone type goes in their own small group,
// so nobody with a phone is ever hidden from the picker. Kept free of
// DOM access so scripts/test-custom-message-groups.js can extract and
// run the real code.
function groupMembersByPhoneType(list) {
  const groups = { iphone: [], android: [], unknown: [] };
  for (const m of list) {
    const t = String(m.phone_type || '').toLowerCase();
    if (t === 'iphone') groups.iphone.push(m);
    else if (t === 'android') groups.android.push(m);
    else groups.unknown.push(m);
  }
  return groups;
}
function phoneTypePickerHtml(id, selected, required) {
  const sel = selected === 'iphone' || selected === 'android' ? selected : '';
  return `<label>Phone type${required ? ' <span class="req">*</span>' : ' (optional)'}</label><select id="${id}">
    <option value=""${sel === '' ? ' selected' : ''}>${required ? 'Pick one' : 'Not sure'}</option>
    <option value="iphone"${sel === 'iphone' ? ' selected' : ''}>iPhone</option>
    <option value="android"${sel === 'android' ? ' selected' : ''}>Android</option>
  </select>`;
}
// Quick tags for the Admin Members list: the tag plus two small buttons
// that set the type in place, so Alan can tag people without opening
// each person's Edit form. Tapping the button for the value already set
// clears it back to unknown. The current value lives on the wrapping
// span (data-pt-current) so the click handler can toggle without
// re-reading the server. Both helpers are free of document access except
// applyPhoneTypeQuick's wrap argument, so scripts/test-phone-type.js can
// extract and run the real code against a stub wrap.
function phoneTypeQuickHtml(mid, phoneType) {
  const t = String(phoneType || '').toLowerCase();
  const cur = t === 'iphone' || t === 'android' ? t : '';
  const btn = (v, label) => `<button type="button" class="phone-type pt-quick ${v}${cur === v ? ' active' : ''}" data-pt-quick="${mid}" data-pt-value="${v}" title="${cur === v ? 'Tap again to clear' : `Tag as ${label}`}">${label}</button>`;
  return `<span class="pt-quick-wrap" data-pt-wrap="${mid}" data-pt-current="${cur}">${phoneTypeTag(phoneType)}${btn('iphone', 'iPhone')}${btn('android', 'Android')}</span>`;
}
// Applies a new phone type to one quick-tag wrap in place: swaps the tag,
// marks the active button, updates data-pt-current. Returns false when
// the wrap is missing. Used after a successful PATCH; on failure the
// caller leaves the row untouched, so the old value stays shown.
function applyPhoneTypeQuick(wrap, next) {
  if (!wrap) return false;
  const t = String(next || '').toLowerCase();
  const cur = t === 'iphone' || t === 'android' ? t : '';
  const tag = wrap.querySelector('span.phone-type');
  if (cur) {
    if (tag) tag.outerHTML = phoneTypeTag(cur);
    else wrap.insertAdjacentHTML('afterbegin', phoneTypeTag(cur));
  } else if (tag) {
    tag.remove();
  }
  wrap.dataset.ptCurrent = cur;
  wrap.querySelectorAll('button[data-pt-quick]').forEach((x) => {
    const on = x.dataset.ptValue === cur;
    x.classList.toggle('active', on);
    x.title = on ? 'Tap again to clear' : `Tag as ${x.dataset.ptValue === 'iphone' ? 'iPhone' : 'Android'}`;
  });
  return true;
}
// ---------- /Phone type ----------
// Skill-range gate for joining (mirror of server/lib/league.js): the
// league's skill band is the qualifier. Returns an error message when the
// rating is outside the band, else null. '50+' is an age band, not a
// rating band, so it never gates on rating. 'Open' likewise never gates.
function skillRangeError(skill, rating, label = 'DUPR rating') {
  if (rating == null || Number.isNaN(Number(rating))) return null;
  const r = Number(rating);
  if (skill === '50+') return null;
  if (skill === 'Open') return null;
  if (skill === '5.0-ABOVE') {
    return r >= 5.0 ? null : `Your ${label} ${r} is below this league's skill range (5.0 and above).`;
  }
  const m = /^(\d+(?:\.\d+)?)-(\d+(?:\.\d+)?)$/.exec(String(skill || ''));
  if (!m) return null;
  const lo = Number(m[1]);
  const hi = Number(m[2]);
  if (r < lo || r > hi) return `Your ${label} ${r} is outside this league's skill range (${skill}).`;
  return null;
}
// ---------- Create-a-league game days ----------
// Same-day-every-week mode: the first `day` on or after `start`, then 7
// more weekly dates. Returns 8 YYYY-MM-DD strings.
function weeklyGameDates(start, day) {
  const dayNum = { Sunday: 0, Monday: 1, Tuesday: 2, Wednesday: 3, Thursday: 4, Friday: 5, Saturday: 6 }[day];
  const d = new Date(start + 'T12:00:00');
  while (d.getDay() !== dayNum) d.setDate(d.getDate() + 1);
  const dates = [];
  for (let i = 0; i < 8; i++) {
    const c = new Date(d.getTime() + i * 7 * 86400000);
    dates.push(`${c.getFullYear()}-${String(c.getMonth() + 1).padStart(2, '0')}-${String(c.getDate()).padStart(2, '0')}`);
  }
  return dates;
}
// "How many game days?" — clamp to the 2–8 the form allows (default 5).
function clPickCount(value) {
  return Math.min(8, Math.max(2, +value || 5));
}
function isoDate(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
// Pad picked dates to a full 8-date season: weekly dates after the last
// picked date, same weekday, +7 days each (e.g. 5 picks ending Fri Dec 11
// pad to Fri Dec 18, Dec 25, Jan 1). Already 8 → unchanged; none → [].
function padGameDates(picked) {
  const filled = (picked || []).filter(Boolean);
  if (!filled.length) return [];
  const out = filled.slice();
  const last = new Date(filled[filled.length - 1] + 'T12:00:00');
  while (out.length < 8) {
    last.setDate(last.getDate() + 7);
    out.push(isoDate(last));
  }
  return out;
}
// Pick-each-day mode: exactly `count` editable date inputs (Week 1..Week N)
// and nothing else — if the organizer picks 5 days, the form shows 5
// inputs, not the padded weeks. The padding to a full 8-week season still
// happens behind the scenes at submit (padGameDates), but it never shows
// in the form. `picked` is the values already entered (kept across
// re-renders when the count changes). `prefix` is the input class prefix —
// 'cl' for the create form, 'el' for the edit form.
function clPickDatesHtml(count, picked, prefix = 'cl') {
  const n = clPickCount(count);
  const values = picked || [];
  let html = `<p class="fineprint">Pick each game day — the days can be different weekdays.</p>`;
  for (let i = 0; i < n; i++) {
    html += `<label>Week ${i + 1}</label><input type="date" id="${prefix}-date-${i}" class="${prefix}-date" value="${values[i] || ''}">`;
  }
  return html;
}
// Pick-each-day mode needs every shown date filled (the count chosen,
// not 8). Weekly mode never blocks on dates — the server fills them in.
function clPickError(mode, count, filled) {
  if (mode !== 'pick') return null;
  const n = clPickCount(count);
  return filled < n ? `Fill in all ${n} game days before creating the league.` : null;
}
// ---------- /Create-a-league game days ----------
// Sessions the players see: auto-filled weeks (padded to a full 8-week
// season) are never played, so player-facing lists show only the nights
// the organizer picked. Admin game-day tools use the full list instead.
function visibleSessions(sessions) {
  return (sessions || []).filter((s) => !s.auto_filled);
}
// ---------- Opt-in reminder banner ----------
// Big reminder that opt-in is open for the next game night (2026-11-30).
// The banner shows on the league page under the Next Game Day line and as
// a card on the front page, for the next visible (not auto-filled) session
// the server sends as nextOptIn. States: 'open' (window open, viewer not
// opted in), 'in' (viewer opted in, deadline still ahead), 'in-closed'
// (viewer opted in and the deadline has passed — the card keeps the
// "You're in" line and adds the "Opt-in closed" line, so the deadline
// state is visible to everyone, not only to players who are not in),
// 'closed' (deadline passed, viewer not opted in, night not yet played).
// null means no banner: no upcoming night, window not open yet, or the
// night already started. The window is the same one the server computes
// in optInWindow (server/lib/league.js): opens 1 hour after the previous
// session starts (or at league creation for Night 1), deadline 3 hours
// before game time.
function optInBannerState({ now, nextOptIn, optedIn }) {
  if (!nextOptIn) return null;
  const t = now instanceof Date ? now : new Date(now);
  if (t >= new Date(nextOptIn.startsAt)) return null;
  if (optedIn) {
    if (t > new Date(nextOptIn.deadlineAt)) return 'in-closed';
    return 'in';
  }
  if (t < new Date(nextOptIn.opensAt)) return null;
  if (t <= new Date(nextOptIn.deadlineAt)) return 'open';
  return 'closed';
}
function optInBannerHtml({ leagueId, nextOptIn, state, leagueName, personId }) {
  const d = new Date(nextOptIn.startsAt);
  const weekday = d.toLocaleDateString('en-US', { weekday: 'long' });
  const dateShort = fmtDateShort(nextOptIn.startsAt).replace(/, \d{4}$/, '');
  const timeShort = fmtTimeShort(nextOptIn.startsAt);
  const deadlineShort = `${fmtTimeShort(nextOptIn.deadlineAt)} ${new Date(nextOptIn.deadlineAt).toLocaleDateString('en-US', { weekday: 'long' })}`;
  const url = `#/league/${leagueId}/game/${nextOptIn.sessionId}`;
  const nameLine = leagueName ? `<div class="optin-league">${esc(leagueName)}</div>` : '';
  if (state === 'in') {
    return `<div class="optin-banner in">${nameLine}
      <div class="optin-title">✓ You're in for Night ${nextOptIn.sessionNumber} — see you ${weekday} at ${timeShort}</div>
      <div class="btnrow"><a class="btn optin-btn" href="${url}">View game day</a></div></div>`;
  }
  if (state === 'in-closed') {
    return `<div class="optin-banner in">${nameLine}
      <div class="optin-title">✓ You're in for Night ${nextOptIn.sessionNumber} — see you ${weekday} at ${timeShort}</div>
      <div class="optin-sub">Opt-in closed — groups are set for Night ${nextOptIn.sessionNumber}</div>
      <div class="btnrow"><a class="btn optin-btn" href="${url}">View game day</a></div></div>`;
  }
  if (state === 'closed') {
    return `<div class="optin-banner closed">${nameLine}
      <div class="optin-title">Opt-in closed — groups are set for Night ${nextOptIn.sessionNumber}</div>
      <div class="btnrow"><a class="btn optin-btn" href="${url}">View game day</a></div></div>`;
  }
  // One-tap opt-in (Alan, 2026-12-10): the old link only went to the
  // game day page, where players landed, never tapped their name, and
  // walked away thinking they were in. An identified viewer gets a
  // real button that posts the opt-in right here; an unidentified
  // viewer keeps the link — there is no other way to know who they
  // are, and tapping their name there opts them in as today.
  const openBtn = personId
    ? `<button class="btn optin-btn" data-optin-now data-optin-league="${leagueId}" data-optin-session="${nextOptIn.sessionId}" data-optin-person="${personId}">Opt in now</button>`
    : `<a class="btn optin-btn" href="${url}">Opt in now</a>`;
  return `<div class="optin-banner">${nameLine}
    <div class="optin-title">Opt-in is OPEN for Night ${nextOptIn.sessionNumber} — ${weekday}, ${dateShort}, ${timeShort}</div>
    <div class="optin-sub">Opt in by ${deadlineShort}</div>
    <div class="btnrow">${openBtn}</div></div>`;
}
// ---------- /Opt-in reminder banner ----------
// ---------- Announcement banner ----------
// Admin → Game day tools → Announcement (Alan, 2026-12-06): a striped
// border around the whole landing page plus a message box in the "You're
// in" slot, with the organizer's own words — e.g. "Night 2 is cancelled
// due to rain". One setting per game day (session); the server sends the
// enabled one on the league as `announcement` (GET /leagues) and every
// saved one on the session (GET /leagues/:id). The templates are the
// preview's ready-made ones — tapping one fills border + box + headline +
// details + button, never the kicker — and they live here and in
// server/lib/announcement.js; the test pins the two copies together.
// Extracted by scripts/test-announcement.js — keep the markers.
const ANNOUNCEMENT_BORDERS = [
  { value: 'redwhite', label: 'Red & white' },
  { value: 'yellowblack', label: 'Yellow & black' },
  { value: 'greengold', label: 'Green & gold' },
  { value: 'bluewhite', label: 'Blue & white' },
  { value: 'orangeblack', label: 'Orange & black' },
  { value: 'purplegold', label: 'Purple & gold' },
  { value: 'solidred', label: 'Solid red' },
  { value: 'none', label: 'No border' },
];
const ANNOUNCEMENT_BOXES = [
  { value: 'red', label: 'Red — urgent' },
  { value: 'green', label: 'Green — good' },
  { value: 'gold', label: 'Gold — heads-up' },
  { value: 'blue', label: 'Blue — info' },
  { value: 'dark', label: 'Dark' },
  { value: 'purple', label: 'Purple' },
];
const ANNOUNCEMENT_LIMITS = { kicker: 60, headline: 90, details: 220, buttonText: 30 };
const ANNOUNCEMENT_TEMPLATES = {
  rain: { border: 'redwhite', box: 'red', headline: '🌧 Night 2 is cancelled due to rain', details: 'No games Monday, Dec 7. Night 2 moves to the next scheduled night — watch here for the new date.', buttonText: 'View game day' },
  delay: { border: 'yellowblack', box: 'gold', headline: '⏰ Delayed start — games begin at 7:30 PM', details: 'Courts need extra time to dry. Please arrive by 7:15 PM so we can start on time.', buttonText: 'View game day' },
  moved: { border: 'bluewhite', box: 'blue', headline: '📅 Night 3 has moved to Thursday', details: "The opt-in has been cleared — you'll need to opt in again for the new date. Same time, 6:30 PM, same courts at the YMCA.", buttonText: 'View game day' },
  reminder: { border: 'greengold', box: 'green', headline: '✅ Opt-in for Night 2 closes at 3:30 PM', details: 'Tap your name on the game day page to get in. Groups and courts are set once the deadline passes.', buttonText: 'Opt in now' },
  good: { border: 'greengold', box: 'green', headline: '🎉 We are playing tonight — see you at 6:30 PM', details: 'Weather cleared up and the courts are dry. Night 2 is on as scheduled at the YMCA.', buttonText: 'View game day' },
};
// Wording variations per template — the "Wording" dropdown in the
// Announcement tool. The first entry of each list is "Standard" and is
// exactly the template's own words (tapping a pill fills Standard), so
// a pill and its Standard wording always agree. Picking another
// variation fills headline + details + button (never the kicker) and
// applies the template's border + box. The night numbers are the
// templates' own hardcoded ones — Alan edits the night by hand, as
// with the templates themselves.
const ANNOUNCEMENT_WORDINGS = {
  rain: [
    { label: 'Standard', headline: ANNOUNCEMENT_TEMPLATES.rain.headline, details: ANNOUNCEMENT_TEMPLATES.rain.details, buttonText: ANNOUNCEMENT_TEMPLATES.rain.buttonText },
    { label: 'Short', headline: '🌧 Tonight is cancelled — rain', details: 'No games tonight. Watch here for the new date.', buttonText: 'View game day' },
    { label: 'Friendly', headline: '🌧 Rained out tonight — sorry, folks', details: "Courts are too wet to play. We'll post the new date here as soon as it's set.", buttonText: 'View game day' },
  ],
  delay: [
    { label: 'Standard', headline: ANNOUNCEMENT_TEMPLATES.delay.headline, details: ANNOUNCEMENT_TEMPLATES.delay.details, buttonText: ANNOUNCEMENT_TEMPLATES.delay.buttonText },
    { label: 'Short', headline: '⏰ Delayed start — 7:30 PM', details: 'Courts are drying. Arrive by 7:15 PM.', buttonText: 'View game day' },
    { label: 'Friendly', headline: "⏰ We're starting late tonight", details: 'Games begin at 7:30 PM so the courts can dry. Please arrive by 7:15 PM.', buttonText: 'View game day' },
  ],
  moved: [
    { label: 'Standard', headline: ANNOUNCEMENT_TEMPLATES.moved.headline, details: ANNOUNCEMENT_TEMPLATES.moved.details, buttonText: ANNOUNCEMENT_TEMPLATES.moved.buttonText },
    { label: 'Short', headline: '📅 Night 3 moved to Thursday', details: 'Opt-in is cleared — sign up again for the new date. Same time, 6:30 PM.', buttonText: 'View game day' },
    { label: 'Friendly', headline: '📅 New date for Night 3 — Thursday', details: "You'll need to opt in again for Thursday. Same time and place.", buttonText: 'View game day' },
  ],
  reminder: [
    { label: 'Standard', headline: ANNOUNCEMENT_TEMPLATES.reminder.headline, details: ANNOUNCEMENT_TEMPLATES.reminder.details, buttonText: ANNOUNCEMENT_TEMPLATES.reminder.buttonText },
    { label: 'Last call', headline: '⏰ Last call — opt-in closes at 3:30 PM', details: "Get in now for tonight at 6:30, or you'll miss it.", buttonText: 'Opt in now' },
    { label: 'Friendly', headline: '🎉 Night 3 is tonight — are you in?', details: 'Opt in by 3:30 PM to play at 6:30. Tap your name on the game day page.', buttonText: 'Count me in' },
    { label: 'Simple', headline: 'Night 3 opt-in is open', details: 'Tap your name to get in for tonight. Closes at 3:30 PM.', buttonText: 'Opt in' },
  ],
  good: [
    { label: 'Standard', headline: ANNOUNCEMENT_TEMPLATES.good.headline, details: ANNOUNCEMENT_TEMPLATES.good.details, buttonText: ANNOUNCEMENT_TEMPLATES.good.buttonText },
    { label: 'Short', headline: "🎉 We're playing tonight!", details: 'Courts are dry. See you at 6:30 PM.', buttonText: 'View game day' },
    { label: 'Friendly', headline: '🎉 Game on tonight — see you at 6:30', details: 'Weather cleared and the courts are dry. Night 2 is on as scheduled.', buttonText: 'View game day' },
  ],
};
// Which template a form state belongs to: the one the draft remembers,
// else the template whose words it matches exactly, else the one whose
// border + box it matches, else rain. Used to set the Wording dropdown
// when the form is rendered from a saved announcement or the defaults.
function announcementTemplateKeyFor(state) {
  if (!state) return 'rain';
  if (state.template && ANNOUNCEMENT_TEMPLATES[state.template]) return state.template;
  for (const key of Object.keys(ANNOUNCEMENT_TEMPLATES)) {
    const t = ANNOUNCEMENT_TEMPLATES[key];
    if (state.headline === t.headline && state.details === t.details && state.buttonText === t.buttonText) return key;
  }
  for (const key of Object.keys(ANNOUNCEMENT_TEMPLATES)) {
    const t = ANNOUNCEMENT_TEMPLATES[key];
    if (state.border === t.border && state.boxColor === t.box) return key;
  }
  return 'rain';
}
// Apply one wording variation to a form state (the shape readAnnForm
// returns). Border + box come from the template; the kicker is never
// touched. An unknown template or label falls back to that template's
// Standard wording. Returns a new object.
function announcementWithWording(state, tplKey, wordingLabel) {
  const t = ANNOUNCEMENT_TEMPLATES[tplKey];
  const list = ANNOUNCEMENT_WORDINGS[tplKey] || [];
  const w = list.find((x) => x.label === wordingLabel) || list[0];
  if (!t || !w) return state;
  return { ...state, template: tplKey, wording: w.label, border: t.border, boxColor: t.box, headline: w.headline, details: w.details, buttonText: w.buttonText };
}
// The form's starting point for a night that never had an announcement:
// ON, red & white border, red box, the rain-cancellation wording. The
// kicker is the league's name.
function announcementDefaults(leagueName) {
  const t = ANNOUNCEMENT_TEMPLATES.rain;
  return { enabled: true, border: t.border, boxColor: t.box, kicker: leagueName || '', headline: t.headline, details: t.details, buttonText: t.buttonText, showButton: true };
}
// The enabled announcement players see, or null. Normally the next
// opt-in night's; a cancelled night with no next night keeps its
// banner (server sends announcementSessionId for it), so cancelling
// the last night still tells players (Alan, 2026-12-12).
function announcementForLeague(league) {
  if (!league || !league.announcement || !league.announcement.enabled) return null;
  if (!league.nextOptIn && !league.announcementSessionId) return null;
  return league.announcement;
}
function announcementSessionIdFor(league) {
  if (!league) return null;
  return league.announcementSessionId || (league.nextOptIn ? league.nextOptIn.sessionId : null);
}
// The box itself, in the slot the "You're in" card occupies. The button
// goes to the game day for that session.
function announcementBoxHtml({ announcement, gameUrl }) {
  const a = announcement;
  return `<div class="announce" data-box="${esc(a.boxColor)}">
    ${a.kicker ? `<div class="ann-kicker">${esc(a.kicker)}</div>` : ''}
    <h3>${esc(a.headline)}</h3>
    ${a.details ? `<p>${esc(a.details)}</p>` : ''}
    ${a.showButton ? `<div class="btnrow"><a class="btn ann-btn" href="${esc(gameUrl)}">${esc(a.buttonText || 'View game day')}</a></div>` : ''}
  </div>`;
}
// Which card goes in the slot under the stats row for one rostered league:
// an enabled announcement for the next night REPLACES the opt-in card
// there, so a cancellation never sits beside a "see you Monday" card;
// otherwise the opt-in card as before (or nothing, when the front page
// stays quiet for that state).
function landingSlotCard(league, now, personId) {
  const ann = announcementForLeague(league);
  if (ann) {
    return announcementBoxHtml({ announcement: ann, gameUrl: `#/league/${league.id}/game/${announcementSessionIdFor(league)}` });
  }
  const st = optInBannerState({ now, nextOptIn: league.nextOptIn, optedIn: Boolean(league.optedIn) });
  if (!st || st === 'closed') return '';
  return optInBannerHtml({ leagueId: league.id, nextOptIn: league.nextOptIn, state: st, leagueName: league.name, personId: personId || null });
}
// ---------- Incomplete-profile red flag (front page) ----------
// Red flag for a member whose profile is missing required fields
// (Alan, 2026-12-08): sits directly under the stats row on the front
// page — above the announcement / opt-in card — lists exactly which
// fields are missing, and sends the member to their profile to fix it.
// Opt-in is blocked until it is fixed (the server gate). Only rendered
// when the viewer is missing something; complete profiles never see
// it. Pure (no DOM access) so scripts/test-profile-flag.js can run
// the real code. Extracted by scripts/test-profile-flag.js — keep the
// markers.
function profileFlagHtml(missing) {
  if (!missing || !missing.length) return '';
  return `<section class="profile-flag" aria-label="Incomplete profile warning">
    <h2>⚠️ Your profile is missing something</h2>
    <p class="missing">You&rsquo;re missing: ${esc(missing.join(', '))}.</p>
    <p>Fill it in to opt in for a game night.</p>
    <div class="btnrow"><a class="btn profile-flag-btn" href="#/profile">Fix my profile</a></div>
  </section>`;
}
// ---------- /Incomplete-profile red flag (front page) ----------
// ---------- Announcement draft (unsaved typing survives re-renders) ----------
// Same idea as the Custom message box: the Admin body re-renders when a
// section toggles or a game-day action finishes, which would wipe unsaved
// typing. The draft is kept in localStorage per game day and cleared on
// a successful Save; the saved server value is the fallback.
// Extracted by scripts/test-announcement.js — keep the markers.
function announcementDraftKey(sessionId) { return `mpa_announcement_draft_${sessionId}`; }
function loadAnnouncementDraft(sessionId) {
  try {
    const raw = localStorage.getItem(announcementDraftKey(sessionId));
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}
function saveAnnouncementDraft(sessionId, value) {
  try { localStorage.setItem(announcementDraftKey(sessionId), JSON.stringify(value)); } catch {}
}
function clearAnnouncementDraft(sessionId) {
  try { localStorage.removeItem(announcementDraftKey(sessionId)); } catch {}
}
// ---------- /Announcement draft ----------
// The Announcement tab in Game day tools. `saved` is the night's saved
// announcement from GET /leagues/:id (null when never set); an unsaved
// draft wins over it, and the rain template is the starting point when
// neither exists. The kicker prefills with the league's name.
function announcementToolsHtml(league, session) {
  if (!session) return '<p class="muted">Pick a game day above.</p>';
  const saved = session.announcement || null;
  const cur = loadAnnouncementDraft(session.id) || saved || announcementDefaults(league ? league.name : '');
  const on = cur.enabled !== false;
  const curTpl = announcementTemplateKeyFor(cur);
  const curWordings = ANNOUNCEMENT_WORDINGS[curTpl] || [];
  const curWording = (cur.wording && curWordings.some((w) => w.label === cur.wording)) ? cur.wording : (curWordings[0] ? curWordings[0].label : 'Standard');
  return `
  <div class="ann-tools">
    <div class="ann-switchrow">
      <div><b>Announcement</b><small>Shows the box + striped border to every player</small></div>
      <button type="button" class="ann-switch" id="ann-onoff" role="switch" aria-checked="${on ? 'true' : 'false'}" aria-label="Turn announcement on or off"></button>
    </div>
    <p class="fineprint" id="ann-state">Announcement is ${on ? 'ON' : 'OFF'} for Session ${session.session_number} — ${fmtDateShort(session.starts_at)}.</p>
    <div class="ann-group"><span class="ann-glabel">Start from a ready-made one</span>
      <div class="ann-templates">
        <button type="button" class="ann-tpl" data-ann-tpl="rain">🌧 Cancelled — rain</button>
        <button type="button" class="ann-tpl" data-ann-tpl="delay">⏰ Delayed start</button>
        <button type="button" class="ann-tpl" data-ann-tpl="moved">📅 Night moved</button>
        <button type="button" class="ann-tpl" data-ann-tpl="reminder">✅ Opt-in reminder</button>
        <button type="button" class="ann-tpl" data-ann-tpl="good">🎉 Good news</button>
      </div>
      <label class="ann-wording-label" for="ann-wording">Wording</label>
      <select id="ann-wording" data-ann-tpl="${curTpl}">
        ${curWordings.map((w) => `<option value="${esc(w.label)}"${w.label === curWording ? ' selected' : ''}>${esc(w.label)}</option>`).join('')}
      </select>
    </div>
    <div class="ann-group"><span class="ann-glabel">1 · Border stripe — around the whole page</span>
      <div class="ann-swatches">
        ${ANNOUNCEMENT_BORDERS.map((b) => `<button type="button" class="ann-swatch" data-ann-border="${b.value}" aria-pressed="${cur.border === b.value ? 'true' : 'false'}"><span class="ann-bar ann-bar-${b.value}"></span><span>${b.label}</span></button>`).join('')}
      </div>
    </div>
    <div class="ann-group"><span class="ann-glabel">2 · Box color</span>
      <div class="ann-swatches">
        ${ANNOUNCEMENT_BOXES.map((b) => `<button type="button" class="ann-swatch" data-ann-box="${b.value}" aria-pressed="${cur.boxColor === b.value ? 'true' : 'false'}"><span class="ann-bar ann-bar-box-${b.value}"></span><span>${b.label}</span></button>`).join('')}
      </div>
    </div>
    <div class="ann-group"><span class="ann-glabel">3 · Your words</span>
      <label>Small line on top</label>
      <input type="text" id="ann-kicker" value="${esc(cur.kicker)}" maxlength="${ANNOUNCEMENT_LIMITS.kicker}">
      <label>Big headline</label>
      <input type="text" id="ann-headline" value="${esc(cur.headline)}" maxlength="${ANNOUNCEMENT_LIMITS.headline}">
      <label>Details under it</label>
      <textarea id="ann-details" rows="3" maxlength="${ANNOUNCEMENT_LIMITS.details}">${esc(cur.details)}</textarea>
      <label>Button text</label>
      <input type="text" id="ann-button" value="${esc(cur.buttonText)}" maxlength="${ANNOUNCEMENT_LIMITS.buttonText}">
      <label class="checkline"><input type="checkbox" id="ann-show-button"${cur.showButton ? ' checked' : ''}> Show the button in the box</label>
    </div>
    <div class="btnrow"><button class="btn green" id="ann-save">Save announcement</button></div>
    <p class="fineprint" id="ann-msg">${saved ? (saved.enabled ? 'This announcement is live on the landing page.' : 'Saved, but switched off — players see the normal page.') : 'Not saved yet — save to show it to players.'}</p>
    <p class="fineprint">Saves with this night. Every player opening the league sees it right away. Flip it off here when the news is old.</p>
  </div>`;
}
// ---------- /Announcement banner ----------
// ---------- saved-links grouping ----------
// Groups the "Links to send out" tab: "MPA tools" first, then
// "Announcement links", then any other category alphabetically. Within a
// group, oldest first (creation order). The auto join-link rows fold into
// the Announcement links group, first in that group; they carry no
// savedId, so they get no Delete button (they are generated, not saved).
const LINKS_GROUP_ORDER = ['MPA tools', 'Announcement links'];
function groupLinksRows(savedLinks, joinLinks) {
  const groups = new Map();
  const add = (category, row) => {
    const cat = (category || 'Other').trim() || 'Other';
    if (!groups.has(cat)) groups.set(cat, []);
    groups.get(cat).push(row);
  };
  for (const j of joinLinks || []) {
    add('Announcement links', { label: j.label, url: j.url, savedId: null });
  }
  const sorted = [...(savedLinks || [])].sort((a, b) =>
    String(a.created_at || '').localeCompare(String(b.created_at || '')) || (a.id || 0) - (b.id || 0));
  for (const s of sorted) {
    add(s.category, { label: s.label, url: s.url, savedId: s.id });
  }
  const order = (a, b) => {
    const ia = LINKS_GROUP_ORDER.indexOf(a);
    const ib = LINKS_GROUP_ORDER.indexOf(b);
    if (ia !== -1 && ib !== -1) return ia - ib;
    if (ia !== -1) return -1;
    if (ib !== -1) return 1;
    return a.localeCompare(b);
  };
  return [...groups.keys()].sort(order).map((category) => ({ category, rows: groups.get(category) }));
}
// ---------- /saved-links grouping ----------
// A DUPR ID is exactly 6 letters and numbers (e.g. 7D6WR0). Blank is fine —
// self-rated members have no DUPR ID yet. Normalizes to uppercase so
// "pw5jnx" passes and is stored as "PW5JNX".
function normDuprId(v) {
  return (v || '').trim().toUpperCase();
}
function duprIdError(v, selfRateHint = true) {
  const id = normDuprId(v);
  if (!id) return null;
  if (/^[A-Z0-9]{6}$/.test(id)) return null;
  return selfRateHint
    ? 'That doesn\'t look like a DUPR ID — it\'s 6 letters and numbers. If you don\'t have one yet, choose \'I\'ll rate myself\' instead.'
    : 'That doesn\'t look like a DUPR ID — it\'s 6 letters and numbers.';
}
function countdownTo(iso) {
  const ms = new Date(iso) - Date.now();
  if (ms <= 0) return 'now';
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  const d = Math.floor(h / 24);
  if (d > 0) return `${d}d ${h % 24}h ${m}m`;
  return `${h}h ${m}m`;
}
const DUPR_SIGNUP_URL = 'https://dashboard.dupr.com/signup';
const APP_URL = 'https://mpa-league-app.onrender.com';
const RECLIQUE_URL = 'https://moultrie.recliquecore.com/';

// ---------- maps chooser (Google / Apple, remembered per device) ----------
function getMapApp() {
  try { return localStorage.getItem('mpa_map_app') || null; } catch { return null; }
}
function setMapApp(v) {
  try { localStorage.setItem('mpa_map_app', v); } catch { /* ignore */ }
}
function mapUrlFor(app, mode, kind) {
  if (kind === 'place') {
    return app === 'apple'
      ? `https://maps.apple.com/?q=${MAPS_Q}`
      : `https://www.google.com/maps/search/?api=1&query=${MAPS_Q}`;
  }
  const gModes = { car: 'driving', walk: 'walking', transit: 'transit', bike: 'bicycling' };
  if (app === 'apple') {
    // Apple Maps has no bicycling directions — fall back to driving.
    const flag = { car: 'd', walk: 'w', transit: 'r', bike: 'd' }[mode] || 'd';
    return `https://maps.apple.com/?daddr=${MAPS_Q}&dirflg=${flag}`;
  }
  return `https://www.google.com/maps/dir/?api=1&destination=${MAPS_Q}&travelmode=${gModes[mode] || 'driving'}`;
}
function openMap(mode, kind) {
  const pref = getMapApp();
  if (pref) {
    window.open(mapUrlFor(pref, mode, kind || 'dir'), '_blank', 'noopener');
    return;
  }
  // First tap: ask which map app, remember the choice.
  modalRoot.innerHTML = `
    <div class="modal-backdrop" id="backdrop"><div class="modal" role="dialog" aria-label="Choose your map app">
      <button class="x" id="modalX" aria-label="Close">&times;</button>
      <h2>Choose your map app</h2>
      <p class="muted">Your choice is remembered on this device. You can change it anytime from the "Map app" control.</p>
      <div class="btnrow">
        <button class="btn" id="mapGoogle">Google Maps</button>
        <button class="btn" id="mapApple">Apple Maps</button>
      </div>
    </div></div>`;
  const close = () => { modalRoot.innerHTML = ''; };
  document.getElementById('modalX').onclick = close;
  document.getElementById('backdrop').onclick = (e) => { if (e.target.id === 'backdrop') close(); };
  const pick = (app) => {
    setMapApp(app);
    close();
    window.open(mapUrlFor(app, mode, kind || 'dir'), '_blank', 'noopener');
    render();
  };
  document.getElementById('mapGoogle').onclick = () => pick('google');
  document.getElementById('mapApple').onclick = () => pick('apple');
}
function mapPrefControl() {
  const pref = getMapApp();
  const label = pref === 'apple' ? 'Apple Maps' : pref === 'google' ? 'Google Maps' : 'Not chosen yet';
  return `<span class="map-pref">Map app: ${label} · <button class="linkbtn" id="mapChange" type="button">Change</button></span>`;
}
// One delegated handler for every map link and "Change" control in the app.
document.addEventListener('click', (e) => {
  const a = e.target.closest('[data-map]');
  if (a) {
    e.preventDefault();
    openMap(a.dataset.map, a.dataset.mapKind || 'dir');
    return;
  }
  // "Opt in now" in the opt-in banner/card opts the identified viewer
  // in right here, one tap (Alan, 2026-12-10). Same endpoint and body
  // the game day page uses; the server gate (profile complete, window
  // open) still applies. On success the page re-renders and the banner
  // flips to "You're in". On failure the button comes back so it can
  // be retried, and the error is shown — it never looks like it
  // worked when it didn't.
  const ob = e.target.closest('[data-optin-now]');
  if (ob) {
    if (ob.disabled) return;
    ob.disabled = true;
    ob.textContent = 'Opting in…';
    const lid = ob.dataset.optinLeague, sid = ob.dataset.optinSession, pid = +ob.dataset.optinPerson;
    post(`/api/leagues/${lid}/sessions/${sid}/opt-in`, { personId: pid })
      .then(() => { toast('Opted in — you are checked in.'); render(); })
      .catch((err) => {
        ob.disabled = false;
        ob.textContent = 'Opt in now';
        toast(err.message);
      });
    return;
  }
  const ch = e.target.closest('#mapChange');
  if (ch) {
    try { localStorage.removeItem('mpa_map_app'); } catch { /* ignore */ }
    toast('Pick your map app on the next tap.');
    render();
  }
});

// ---------- favorites (per device) ----------
function favs() {
  try { return JSON.parse(localStorage.getItem('mpa_favorites') || '[]'); } catch { return []; }
}
function isFav(id) { return favs().includes(id); }
function toggleFav(id) {
  let list = favs();
  list = list.includes(id) ? list.filter((x) => x !== id) : [...list, id];
  try { localStorage.setItem('mpa_favorites', JSON.stringify(list)); } catch { /* ignore */ }
  render();
}

// ---------- cover flow state (device-local) ----------
function coverSteps() {
  try { return JSON.parse(localStorage.getItem('mpa_cover_steps') || '{}'); } catch { return {}; }
}
function setCoverStep(k) {
  const s = coverSteps();
  s[k] = true;
  try { localStorage.setItem('mpa_cover_steps', JSON.stringify(s)); } catch { /* ignore */ }
}
function coverEntered() {
  try { return localStorage.getItem('mpa_cover_entered') === '1'; } catch { return false; }
}
function setCoverEntered() {
  try { localStorage.setItem('mpa_cover_entered', '1'); } catch { /* ignore */ }
}
// Sync the step checkmarks from the person's real records (member record,
// DUPR on file, league roster) instead of resetting to "0 of 3 steps done".
async function syncCoverSteps(personId) {
  try {
    const prof = await api(`/api/people/${personId}/profile`);
    if (prof.person && prof.person.dupr_id) setCoverStep('dupr');
    if (prof.member) setCoverStep('member');
    if (prof.leagues && prof.leagues.length) setCoverStep('joined');
  } catch { /* ignore — steps stay as recorded */ }
}

// ---------- identity cache ----------
let myLeaguesCache = null; // { personId, leagues, registrations }
async function myLeaguesFull(personId) {
  if (myLeaguesCache && myLeaguesCache.personId === personId) return myLeaguesCache;
  const { leagues, registrations } = await api(`/api/people/${personId}/leagues`);
  myLeaguesCache = { personId, leagues, registrations: registrations || [] };
  return myLeaguesCache;
}
async function myLeagues(personId) {
  return (await myLeaguesFull(personId)).leagues;
}
// Registrations for leagues the person has signed up for but is not yet
// rostered in — the landing page shows these instead of a duplicate Join card.
async function myPendingRegistrations(personId) {
  const { leagues, registrations } = await myLeaguesFull(personId);
  const rostered = new Set(leagues.map((l) => l.id));
  return (registrations || []).filter((r) => !rostered.has(r.league_id));
}
function personName(map, id) { return map.get(id) || '—'; }
function initials(map, id) {
  const name = (map.get(id) || '').trim();
  if (!name || name === '—') return '—';
  const parts = name.split(/\s+/);
  const first = parts[0] ? parts[0][0] : '';
  const last = parts.length > 1 ? parts[parts.length - 1][0] : '';
  return (first + last).toUpperCase();
}


// ---------- router ----------
let refreshTimer = null;
function route() {
  const raw = location.hash.replace(/^#/, '') || '/';
  const h = raw.split('?')[0];
  const parts = h.split('/').filter(Boolean);
  if (parts[0] === 'admin') return renderAdmin();
  if (parts[0] === 'ambassadors') return renderAmbassadors();
  if (parts[0] === 'finished' && parts[1] === 'rr' && parts[2]) return renderRREvent(+parts[2], { archived: true });
  if (parts[0] === 'finished' && parts[1] === 'bracket' && parts[2]) return renderBrEvent(+parts[2], { archived: true });
  if (parts[0] === 'finished' && parts[1] === 'league' && parts[2]) return renderArchivedLeague(+parts[2]);
  if (parts[0] === 'finished') return renderFinished();
  if (parts[0] === 'members' && parts[1]) return renderMemberProfile(+parts[1]);
  if (parts[0] === 'members') return renderMembersPage();
  if (parts[0] === 'join') return renderJoinPage(parts[1] ? +parts[1] : null);
  if (parts[0] === 'roundrobin' && parts[1]) return renderRREvent(+parts[1]);
  if (parts[0] === 'roundrobin') return renderRRList();
  if (parts[0] === 'bracket' && parts[1]) return renderBrEvent(+parts[1]);
  if (parts[0] === 'bracket') return renderBrList();
  if (parts[0] === 'myleagues') return renderMyLeagues();
  if (parts[0] === 'dashboard') return renderDashboard();
  if (parts[0] === 'profile') return renderProfile();
  if (parts[0] === 'league' && parts[2] === 'game' && parts[3]) return renderGameDay(+parts[1], +parts[3]);
  if (parts[0] === 'league' && parts[1]) return renderLeague(+parts[1]);
  return renderRoot();
}
function render() { clearInterval(refreshTimer); renderIdentity(); return route(); } // Returns the route promise, so return-to-tab can await the new DOM before restoring form state.
window.addEventListener('hashchange', render);

// ---------- Refresh on return (shared helpers) ----------
// When the tab comes back — switching back to it, or alt-tabbing back to the
// browser — the page re-renders from fresh data. The landing page loads its
// data once when it opens, so without this it would still say "You are not
// in a league yet" after the roster changed on another tab. And when a
// deploy shipped new code meanwhile, the tab reloads instead, so it never
// keeps running the old app.js.
//
// The guards are the game-day auto-refresh's guards: never interrupt the
// user — skip while typing, while a score view is open, or while a modal is
// open. A skipped return just waits for the next return.
function shouldReturnRefresh({ visible, typing, scoring, modalOpen, storedBuild, serverBuild }) {
  if (!visible) return 'skip';
  if (typing || scoring || modalOpen) return 'skip';
  if (serverBuild && storedBuild && serverBuild !== storedBuild) return 'reload';
  return 'refresh';
}
// Typing = focus in any field the user can type or pick in.
function userIsTyping() {
  const ae = document.activeElement;
  if (!ae) return false;
  if (ae.isContentEditable) return true;
  return ['INPUT', 'TEXTAREA', 'SELECT'].includes(ae.tagName);
}
// ---------- Snapshot / restore of in-progress form state ----------
// The return-to-tab render rebuilds the whole page, which used to wipe
// anything typed into a box (Alan, 2026-12-04): the typing guard only
// checks document.activeElement, and focus is already gone by the time
// he switches back from another app. So the return render snapshots
// every field the user actually changed first, and puts the values back
// after the new DOM exists — plus scroll position and focus.
// Only "dirty" fields are snapshotted (value/checked different from the
// rendered default), so a refresh never overwrites fresh server values
// the user did not touch. Keyed by id, else by name (radios and
// checkboxes also by value, so a group restores the right button).
// Fields with neither id nor name cannot be matched after a rebuild and
// are skipped — the league date inputs carry ids for this reason.
// Pure functions of a document-like object, so the standalone suite can
// exercise them without a browser.
function fieldKey(el) {
  if (el.id) return { by: 'id', key: el.id };
  if (el.name) {
    const checkable = el.type === 'checkbox' || el.type === 'radio';
    return { by: 'name', key: el.name, name: el.name, value: el.value, checkable };
  }
  return null;
}
function findField(doc, f) {
  if (!f) return null;
  if (f.by === 'id') return doc.getElementById(f.key) || null;
  if (f.by === 'name') {
    const sel = f.checkable
      ? `input[name="${f.name}"][value="${f.value}"]`
      : `[name="${f.name}"]`;
    try { return doc.querySelector(sel) || null; } catch { return null; }
  }
  return null;
}
function isFieldDirty(el) {
  if (el.tagName === 'SELECT') {
    const opts = el.options || [];
    for (let i = 0; i < opts.length; i++) {
      if (!!opts[i].selected !== !!opts[i].defaultSelected) return true;
    }
    return false;
  }
  if (el.type === 'checkbox' || el.type === 'radio') return !!el.checked !== !!el.defaultChecked;
  return (el.value || '') !== (el.defaultValue || '');
}
function snapshotFields(doc) {
  const fields = [];
  const els = doc.querySelectorAll('input, textarea, select');
  els.forEach((el) => {
    if (el.type === 'file') return;
    const k = fieldKey(el);
    if (!k || !isFieldDirty(el)) return;
    fields.push({ ...k, tag: el.tagName, type: el.type || '', value: el.value, checked: !!el.checked });
  });
  let focus = null;
  const ae = doc.activeElement;
  if (ae && ['INPUT', 'TEXTAREA', 'SELECT'].includes(ae.tagName)) {
    const k = fieldKey(ae);
    if (k) {
      focus = { ...k };
      if (ae.tagName !== 'SELECT') {
        try { focus.start = ae.selectionStart; focus.end = ae.selectionEnd; } catch { /* e.g. date/number inputs */ }
      }
    }
  }
  return { fields, focus };
}
function restoreFields(doc, snap) {
  if (!snap) return;
  const list = snap.fields || [];
  // Pass 1 — selects first: a select's change handler can rebuild a
  // dependent part of the form (the league date-mode select regenerates
  // the date inputs), so it must run before the fields inside that part
  // are restored. Pass 2 — everything else.
  for (const pass of ['select', 'rest']) {
    for (const f of list) {
      const isSelect = f.tag === 'SELECT';
      if ((pass === 'select') !== isSelect) continue;
      const el = findField(doc, f);
      if (!el) continue;
      if (f.type === 'checkbox' || f.type === 'radio') {
        if (!!el.checked !== !!f.checked) { el.checked = f.checked; el.dispatchEvent(new Event('change')); }
      } else if (el.tagName === 'SELECT') {
        if (el.value !== f.value) { el.value = f.value; el.dispatchEvent(new Event('change')); }
      } else if (el.value !== f.value) {
        el.value = f.value;
        el.dispatchEvent(new Event('input'));
      }
    }
  }
  if (snap.focus) {
    const el = findField(doc, snap.focus);
    if (el && typeof el.focus === 'function') {
      el.focus();
      if (snap.focus.start != null && el.tagName !== 'SELECT') {
        try { el.setSelectionRange(snap.focus.start, snap.focus.end); } catch { /* not a text-like input */ }
      }
    }
  }
}
// ---------- /Snapshot / restore of in-progress form state ----------
// ---------- /Refresh on return ----------

// ---------- Quiet auto-refresh ----------
// The 30s auto-refresh on game days and night pages used to rebuild the
// whole page on every tick — so the page flickered and the scroll jumped
// even when nothing had changed (Alan reported it on the RSVPs tab,
// 2026-11-29). Now each tick fetches the page's data first, compares it
// with the payload the page was last rendered from, and skips the
// re-render entirely when nothing changed. The comparison is on the API
// data, not the rendered HTML: the deadline countdown is computed
// client-side and changes every minute, so it must never count as a
// change (it just goes stale until the next real change re-renders).
// When the data DID change, the re-render keeps the user's place: scroll
// position, and the RSVP search boxes (a refresh used to wipe a typed search).
let lastRefreshPage = null;
let lastRefreshKey = null;
function refreshPayloadKey(data) { return JSON.stringify(data); }
function noteRenderedData(page, data) { lastRefreshPage = page; lastRefreshKey = refreshPayloadKey(data); }
function isFreshData(page, data) { return lastRefreshPage !== page || lastRefreshKey !== refreshPayloadKey(data); }
// Re-render keeping the user's place: scroll position, plus the RSVP
// search boxes (restored value + an input event so the filter re-applies).
async function refreshRender(renderFn) {
  const y = window.scrollY;
  const searches = ['searchP', 'searchN'].map((id) => {
    const el = document.getElementById(id);
    return el ? { id, value: el.value } : null;
  }).filter(Boolean);
  await renderFn();
  searches.forEach(({ id, value }) => {
    const el = document.getElementById(id);
    if (el && value) { el.value = value; el.dispatchEvent(new Event('input')); }
  });
  window.scrollTo(0, y);
}
// Fetch fresh data for a page; re-render (keeping the user's place) only
// when the payload changed since that page was last rendered. A failed
// fetch — or a failed render — just skips this cycle; the next tick retries.
async function quietRefresh(page, fetchFn, renderFn) {
  let fresh;
  try { fresh = await fetchFn(); } catch { return false; }
  if (!isFreshData(page, fresh)) return false;
  try { await refreshRender(() => renderFn(fresh)); } catch { return false; }
  return true;
}
// One source of truth for the fetch URL each renderer (and its 30s tick)
// uses, so the tick always compares the same payload the page renders.
function gameDayUrl(leagueId, sessionId) {
  const id = getIdentity();
  return `/api/leagues/${leagueId}/sessions/${sessionId}${id ? `?viewer=${id.personId}` : ''}`;
}
function rrEventUrl(id, archived) {
  return archived ? `/api/admin/archive/rr/${id}` : `/api/round-robin/events/${id}${viewerQs()}`;
}
function brEventUrl(id, archived) {
  return archived ? `/api/admin/archive/bracket/${id}` : `/api/bracket/events/${id}${viewerQs()}`;
}
// ---------- /Quiet auto-refresh ----------

let currentBuild = null; // build id of the code this tab loaded (from /api/version at boot)
let returnRefreshRunning = false;
async function handleReturnToTab() {
  if (returnRefreshRunning) return;
  returnRefreshRunning = true;
  try {
    // Fresh-code check first (cheap, non-blocking): a failed fetch just
    // skips the reload check and the soft refresh below still runs.
    let serverBuild = null;
    try { serverBuild = (await api('/api/version')).build || null; } catch { /* ignore */ }
    const decision = shouldReturnRefresh({
      visible: document.visibilityState === 'visible',
      typing: userIsTyping(),
      scoring: scoreMatchId !== null,
      modalOpen: !!modalRoot.innerHTML,
      storedBuild: currentBuild,
      serverBuild,
    });
    if (decision === 'reload') {
      // Save the Admin place (and any dirty form values) before the
      // reload wipes the tab — otherwise the fresh tab has nothing to
      // restore, and Alan lands at the top with his Edit form closed
      // (2026-12-10). Only the Admin page keeps a place.
      if (document.getElementById('adminBody')) saveAdminPlace({ fields: snapshotFields(document) });
      location.reload(); return;
    }
    if (decision === 'refresh') {
      if (serverBuild) currentBuild = serverBuild;
      // Snapshot in-progress form state before the render rebuilds the
      // page: the typing guard only sees focus, which is already gone
      // when the user switches back from another app, so without this
      // the render would wipe anything typed into a box and jump to the
      // top (Alan, 2026-12-04). Await the render so the restore runs
      // against the new DOM, not the old one; a failed render leaves the
      // old DOM, and the restore still runs into whatever is there.
      const snap = snapshotFields(document);
      const y = window.scrollY;
      try { await render(); } catch { /* restore below still runs */ }
      restoreFields(document, snap);
      window.scrollTo(0, y);
    }
    // 'skip': do nothing; the next return tries again.
  } finally {
    returnRefreshRunning = false;
  }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') handleReturnToTab();
});
window.addEventListener('focus', handleReturnToTab);
// Fetch the build id once at boot so later returns can spot a new deploy.
api('/api/version').then((v) => { currentBuild = v.build || null; }).catch(() => {});

// ---------- Admin place (persist across returns + reloads) ----------
// Alan, 2026-12-10: he opens a member Edit form, switches to Muse to
// type something, switches back, and finds the page at the top with the
// form closed — he has to scroll down and click Edit again every time.
// Two paths lose his place: the soft return re-render rebuilds the DOM
// from module state that never held the open panel, and a full reload on
// a new build wipes all module state. So the Admin place — which sections
// are open, which panel is open, the scroll position, and any dirty form
// values — is saved to sessionStorage (per-tab, so it never leaks across
// tabs) and restored on Admin render. A panel the user deliberately
// closed or saved is cleared from storage first, so a save never
// resurrects its own form.
// Extracted by scripts/test-admin-place.js — keep the markers.
const ADMIN_PLACE_KEY = 'mpa_admin_place';
let adminPlaceBooted = false;
function parseAdminPlace(raw) {
  if (typeof raw !== 'string' || !raw) return null;
  let parsed;
  try { parsed = JSON.parse(raw); } catch { return null; }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  const sections = {};
  if (parsed.sections && typeof parsed.sections === 'object' && !Array.isArray(parsed.sections)) {
    for (const [k, v] of Object.entries(parsed.sections)) if (typeof k === 'string' && v) sections[k] = true;
  }
  let panel = null;
  if (parsed.panel && typeof parsed.panel === 'object') {
    const kinds = ['mem-edit', 'p-edit', 'p-name', 'p-startrank', 'p-prevrank', 'mem-add'];
    if (kinds.includes(parsed.panel.kind) && (parsed.panel.id == null || Number.isInteger(parsed.panel.id))) {
      panel = { kind: parsed.panel.kind, id: parsed.panel.id == null ? null : parsed.panel.id };
    }
  }
  const fields = parsed.fields && typeof parsed.fields === 'object' && Array.isArray(parsed.fields.fields) ? parsed.fields : null;
  return {
    sections,
    panel,
    scrollY: Number.isFinite(parsed.scrollY) && parsed.scrollY >= 0 ? parsed.scrollY : 0,
    leagueId: Number.isInteger(parsed.leagueId) ? parsed.leagueId : null,
    fields,
  };
}
function serializeAdminPlace(state) {
  return JSON.stringify({
    v: 1,
    sections: state.sections || {},
    panel: state.panel || null,
    scrollY: state.scrollY || 0,
    leagueId: state.leagueId == null ? null : state.leagueId,
    fields: state.fields || null,
  });
}
function readAdminPlace(storage) {
  try {
    const store = storage || (typeof sessionStorage !== 'undefined' ? sessionStorage : null);
    if (!store) return null;
    return parseAdminPlace(store.getItem(ADMIN_PLACE_KEY));
  } catch { return null; }
}
function writeAdminPlace(storage, state) {
  try {
    const store = storage || (typeof sessionStorage !== 'undefined' ? sessionStorage : null);
    if (!store) return;
    store.setItem(ADMIN_PLACE_KEY, serializeAdminPlace(state));
  } catch { /* storage unavailable (private mode) — place just won't persist */ }
}
function clearAdminPlace(storage) {
  try {
    const store = storage || (typeof sessionStorage !== 'undefined' ? sessionStorage : null);
    if (store) store.removeItem(ADMIN_PLACE_KEY);
  } catch { /* ignore */ }
}
// Which Admin section a panel lives in: member panels in Members,
// player panels in Players.
function adminPanelSection(kind) {
  if (kind === 'mem-edit' || kind === 'mem-add') return 'members';
  if (kind === 'p-edit' || kind === 'p-name' || kind === 'p-startrank' || kind === 'p-prevrank') return 'players';
  return null;
}
// Derive the open panel from a slot element: the Players slot
// p-edit-<id> is shared by Edit DUPR, Rename, Starting rank, and
// Previous rank, so the kind comes from the form inside it.
function adminPanelFromSlot(slot) {
  if (!slot || !slot.innerHTML) return null;
  const m = String(slot.id || '').match(/^(mem-edit|p-edit)-(\d+)$/);
  if (!m) return null;
  if (m[1] === 'mem-edit') return { kind: 'mem-edit', id: +m[2] };
  const html = slot.innerHTML;
  if (html.includes('id="pe-dupr"')) return { kind: 'p-edit', id: +m[2] };
  if (html.includes('id="pn-name"')) return { kind: 'p-name', id: +m[2] };
  if (html.includes('id="ps-rank"')) return { kind: 'p-startrank', id: +m[2] };
  if (html.includes('id="pp-rank"')) return { kind: 'p-prevrank', id: +m[2] };
  return null;
}
// The one open Admin panel right now, from the live DOM (panels are
// one-at-a-time by closeOtherAdminPanels). Null when none is open.
function adminPanelFromDom(doc) {
  const slots = doc.querySelectorAll('.edit-slot[id^="mem-edit-"], .edit-slot[id^="p-edit-"]');
  for (const slot of slots) {
    const p = adminPanelFromSlot(slot);
    if (p) return p;
  }
  const add = doc.getElementById('mem-add-slot');
  if (add && add.innerHTML) return { kind: 'mem-add', id: null };
  return null;
}
// The button that opens a panel again, as a selector.
function adminPanelButtonSelector(panel) {
  if (!panel) return null;
  if (panel.kind === 'mem-edit') return `button[data-mem-edit="${panel.id}"]`;
  if (panel.kind === 'p-edit') return `button[data-p-edit="${panel.id}"]`;
  if (panel.kind === 'p-name') return `button[data-p-name="${panel.id}"]`;
  if (panel.kind === 'p-startrank') return `button[data-p-startrank="${panel.id}"]`;
  if (panel.kind === 'p-prevrank') return `button[data-p-prevrank="${panel.id}"]`;
  if (panel.kind === 'mem-add') return '#mem-add-btn';
  return null;
}
// Save the current Admin place: sections from module state, the open
// panel from the live DOM, the scroll position, and — when extra.fields
// is passed (the reload branch) — the dirty form values. A previous
// pending field snapshot is kept unless a new one replaces it. Pass
// { panel: null, fields: null } to force-forget the panel (used when the
// user deliberately closed a section the panel lived in).
function saveAdminPlace(extra) {
  try {
    const prev = readAdminPlace() || {};
    writeAdminPlace(null, {
      sections: { ...adminSections },
      panel: extra && Object.prototype.hasOwnProperty.call(extra, 'panel') ? extra.panel : adminPanelFromDom(document),
      scrollY: typeof window !== 'undefined' ? window.scrollY : 0,
      leagueId: adminLeagueId,
      fields: extra && Object.prototype.hasOwnProperty.call(extra, 'fields') ? extra.fields : (prev.fields || null),
    });
  } catch { /* ignore */ }
}
// Scroll-only save, for the debounced scroll listener: never touches the
// panel or a pending field snapshot.
function saveAdminScroll() {
  try {
    const prev = readAdminPlace() || {};
    prev.scrollY = typeof window !== 'undefined' ? window.scrollY : 0;
    if (prev.sections == null) prev.sections = { ...adminSections };
    if (prev.leagueId == null) prev.leagueId = adminLeagueId;
    writeAdminPlace(null, prev);
  } catch { /* ignore */ }
}
// A panel the user deliberately closed or saved: forget it (and any
// pending field snapshot for it) so the next render doesn't reopen it.
function clearSavedAdminPanel() {
  try {
    const prev = readAdminPlace();
    if (!prev) return;
    prev.panel = null;
    prev.fields = null;
    writeAdminPlace(null, prev);
  } catch { /* ignore */ }
}
// One-shot field snapshot: consume it after applying, so a later render
// never re-applies stale typed values.
function consumeAdminPlaceFields() {
  try {
    const prev = readAdminPlace();
    if (!prev || !prev.fields) return;
    prev.fields = null;
    writeAdminPlace(null, prev);
  } catch { /* ignore */ }
}
// Reopen the saved panel after a render, by invoking its own button —
// the same opener the user clicked, so the fetch and the form build are
// identical. Only when the panel belongs to the current league, its
// button and slot exist, and the slot is empty (a panel that is already
// open is left alone). Returns true when a panel was reopened.
async function restoreAdminPanel(saved, doc, leagueId) {
  if (!saved || !saved.panel || saved.leagueId == null || saved.leagueId !== leagueId) return false;
  const sel = adminPanelButtonSelector(saved.panel);
  if (!sel) return false;
  const btn = doc.querySelector(sel);
  if (!btn || typeof btn.onclick !== 'function') return false;
  const slotId = saved.panel.kind === 'mem-add' ? 'mem-add-slot'
    : saved.panel.kind === 'mem-edit' ? `mem-edit-${saved.panel.id}` : `p-edit-${saved.panel.id}`;
  const slot = doc.getElementById(slotId);
  if (!slot || slot.innerHTML) return false;
  try {
    const out = btn.onclick();
    if (out && typeof out.then === 'function') await out;
    return true;
  } catch { return false; }
}
// ---------- /Admin place ----------

// Keep the saved Admin place fresh while Alan works: scroll position as
// he moves (debounced), and a full save when the tab hides or unloads —
// that is exactly when he switches to Muse, so the place is current
// when he comes back.
let adminPlaceScrollTimer = null;
window.addEventListener('scroll', () => {
  if (!document.getElementById('adminBody')) return;
  if (adminPlaceScrollTimer) return;
  adminPlaceScrollTimer = setTimeout(() => { adminPlaceScrollTimer = null; saveAdminScroll(); }, 250);
}, { passive: true });
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden' && document.getElementById('adminBody')) saveAdminPlace();
});
window.addEventListener('pagehide', () => {
  if (document.getElementById('adminBody')) saveAdminPlace();
});

// ---------- root: cover / recognition routing ----------
async function renderRoot() {
  const id = getIdentity();
  if (id) {
    // A recognized member skips the cover: sync the step checkmarks from
    // their real records, then route by league membership.
    await syncCoverSteps(id.personId);
    const mine = await myLeagues(id.personId).catch(() => []);
    return renderLanding(id, mine); // the landing is the front page for every member — with no league it shows "not in a league yet" plus the glimpse
  }
  const me = await api('/api/admin/me').catch(() => ({ admin: false }));
  if (me.admin) return renderHome(); // Admin sees all leagues
  if (coverEntered()) return renderFindLeague();
  return renderCover();
}

// ---------- home (Admin view: all leagues, stats, Members box) ----------
async function renderHome() {
  app.innerHTML = `<h1>Home of the Moultrie Pickleball League</h1>
    <p class="muted">At the YMCA in Moultrie, GA. Pick your league to see standings, schedule, and the current game day.</p>
    <div id="stats"><p class="muted">Loading…</p></div>
    <div class="btnrow"><a class="btn" href="#/members">Become a Member</a><a class="btn secondary" href="#/myleagues">My Leagues</a></div>
    <div id="leagues"><p class="muted">Loading leagues…</p></div>`;
  try {
    const [{ leagues }, { members }] = await Promise.all([
      api('/api/leagues'),
      api('/api/members').catch(() => ({ members: [] })),
    ]);
    document.getElementById('stats').innerHTML = `
      <div class="stat-row">
        <span class="stat"><strong>${members.length}</strong> Members</span>
        <span class="stat"><strong>0</strong> Tournaments</span>
        <span class="stat"><strong>${leagues.length}</strong> Leagues</span>
        <span class="stat"><strong>0</strong> Team Leagues</span>
      </div>
      <div class="card"><strong>Members</strong> — ${members.length} free MPA member(s).
        <div class="btnrow"><a class="btn secondary small" href="#/members">Open Members directory</a></div></div>
      <div class="card"><strong>Round Robin</strong> — one-off charity and money-ball nights with fixed teams, separate from leagues.
        <div class="btnrow"><a class="btn secondary small" href="#/roundrobin">Open Round Robin</a></div></div>
      <div class="card"><strong>Bracket</strong> — one-off double-elimination bracket nights with fixed teams, separate from leagues. Lose twice and you're out.
        <div class="btnrow"><a class="btn secondary small" href="#/bracket">Open Bracket</a></div></div>`;
    const el = document.getElementById('leagues');
    if (!leagues.length) {
      el.innerHTML = `<div class="card"><p>No leagues yet. An admin can create one from the Admin page.</p></div>`;
      return;
    }
    el.innerHTML = leagues.map(leagueCardHtml).join('');
    bindFavButtons();
  } catch (e) {
    document.getElementById('leagues').innerHTML = `<div class="banner warn">${esc(e.message)}</div>`;
  }
}

function colorForLeague(l) {
  if (!l) return 'black-yellow';
  if (l.skill === '50+') return 'red';
  if (l.skill === 'Open' || l.type === 'Open') return 'purple';
  if (l.type === 'Advanced') return 'blue';
  if (l.type === 'Intermediate/Advanced') return 'green';
  if (l.type === "Women's") return 'pink';
  if (l.type === 'Elite') return 'dark-gray';
  return 'black-yellow';
}

function logoSrcFor(color) {
  if (color === 'pink') return '/mpa-logo-pink.webp';
  if (color === 'blue') return '/mpa-logo-blue.webp';
  if (color === 'green') return '/mpa-logo-green.webp';
  if (color === 'red') return '/mpa-logo-red.webp';
  if (color === 'dark-gray') return '/mpa-logo-dark-gray.webp';
  if (color === 'purple') return '/mpa-logo-purple.webp';
  return '/mpa-logo.webp';
}

function leagueCardHtml(l) {
  return `
      <div class="card league-card">
        <span class="mark ${esc(colorForLeague(l))}"><img src="${logoSrcFor(colorForLeague(l))}" alt="MPA"></span>
        <span class="info">
          <span class="name">${esc(l.name)}</span><br>
          <span class="sub">${esc(l.type)} · ${esc(l.skill)} · ${esc(l.format)}<br>
          ${esc(l.day)}s ${esc(fmtClock(l.time))} · ${l.player_count ?? ''} player(s)${l.season ? ` · ${esc(l.season)}` : ''}</span>
        </span>
        <button class="btn secondary small" data-fav="${l.id}">${isFav(l.id) ? '★ Favorited' : '☆ Favorite'}</button>
        <a class="btn small" href="#/league/${l.id}">View</a>
      </div>`;
}

function bindFavButtons() {
  app.querySelectorAll('button[data-fav]').forEach((b) => {
    b.onclick = (e) => {
      e.preventDefault();
      toggleFav(+b.dataset.fav);
      toast(isFav(+b.dataset.fav) ? 'Added to favorites on this device.' : 'Removed from favorites.');
    };
  });
}

// ---------- "Your league" landing page ----------
async function renderLanding(id, mine) {
  const first = id.name.split(' ')[0];
  app.innerHTML = `<h1>Your league</h1><p class="muted">Loading…</p>`;
  try {
    const [{ leagues }, { members }, { events: rrEvents }, { events: brEvents }, { nights: myNights }] = await Promise.all([
      api(`/api/leagues?personId=${id.personId}`),
      api('/api/members').catch(() => ({ members: [] })),
      api('/api/round-robin/events').catch(() => ({ events: [] })),
      api('/api/bracket/events').catch(() => ({ events: [] })),
      api(`/api/my-nights?personId=${id.personId}`).catch(() => ({ nights: [] })),
    ]);
    const mineIds = new Set(mine.map((l) => l.id));
    const mineFull = leagues.filter((l) => mineIds.has(l.id));
    // Opt-in reminder cards, one per rostered league whose next night
    // has opt-in open (or the viewer is already in). The closed state
    // stays on the league page only — the front page stays quiet once
    // the deadline has passed for a viewer who is not in; an opted-in
    // viewer still sees their card, now with an "Opt-in closed" line.
    // One card per rostered league in the slot under the stats row — see
    // landingSlotCard: an enabled announcement replaces the opt-in card.
    const slotCards = mineFull.map((l) => landingSlotCard(l, new Date(), id.personId)).join('');
    // The striped frame wraps the whole landing page when any rostered
    // league has an announcement on — the first one's border wins. A
    // "No border" pick shows the box with no frame.
    const frameAnn = mineFull.map(announcementForLeague).find(Boolean) || null;
    const frameBorder = frameAnn && frameAnn.border && frameAnn.border !== 'none' ? frameAnn.border : null;
    // Pending signups: signed up but not yet on the roster — show the
    // signup instead of a duplicate Join card for the same league.
    const pending = await myPendingRegistrations(id.personId).catch(() => []);
    // Incomplete profile? The red flag names the missing fields (Alan,
    // 2026-12-08). Only the viewer's own list, labels only; a failed
    // fetch hides the flag rather than breaking the front page.
    let profileMissing = [];
    try { const r = await api(`/api/people/${id.personId}/missing`); profileMissing = r.missing || []; } catch { profileMissing = []; }
    const pendingIds = new Set(pending.map((r) => r.league_id));
    const newSeasons = leagues.filter((l) => !mineIds.has(l.id) && !pendingIds.has(l.id));
    const openNights = (rrEvents || []).filter((e) => e.published && e.status === 'setup');
    const openBrackets = (brEvents || []).filter((e) => e.published && e.status === 'setup');
    app.innerHTML = `
      <div class="landing-watermark" aria-hidden="true"></div>
      ${frameBorder ? `<div class="ann-frame" data-ann-border="${esc(frameBorder)}">` : ''}
      <div class="landing-view">
      <h1>Your league</h1>
      <p class="muted">Hi ${esc(first)} — here are the leagues you are part of.</p>
      <div class="stat-row">
        <span class="stat stat-members"><strong>${members.length}</strong> Members</span>
        <span class="stat stat-tournaments"><strong>0</strong> Tournaments</span>
        <span class="stat stat-leagues"><strong>${leagues.length}</strong> Leagues</span>
        <span class="stat stat-teams"><strong>0</strong> Team Leagues</span>
      </div>
      ${profileFlagHtml(profileMissing)}
      ${slotCards}
      <div id="myLeagueCards">${mineFull.map(leagueCardHtml).join('') || '<p class="muted">You are not in a league yet.</p>'}</div>
      ${pending.length ? pending.map((r) => `<div class="card"><strong>You're signed up for ${esc(r.name)}</strong><br><span class="muted small">The organizer will add you to the roster.</span></div>`).join('') : ''}
      ${myNights.length ? `<h2>Your nights</h2>
        ${myNights.map((n) => `<div class="card">
          <strong>${esc(n.name)}</strong><br>
          <span class="muted small">${esc(rrWhen(n))} · ${n.kind === 'bracket' ? 'Bracket · Double elimination' : n.format === 'rotating' ? 'Round Robin · Rotating partners' : 'Round Robin'} · ${rrStatusLabel(n.status)}${n.headline ? ` · ${esc(n.headline)}` : ''}</span>
          <div class="btnrow"><a class="btn small" href="#/${n.kind === 'bracket' ? 'bracket' : 'roundrobin'}/${n.id}">Open</a></div>
        </div>`).join('')}` : ''}
      ${newSeasons.length ? `<h2>A new season is open</h2>
        ${newSeasons.map((l) => { const rs = registrationStateOf(l); return `<div class="card new-season">
          <strong>${esc(l.name)}</strong><br>
          <span class="muted small">${esc(l.type)} · ${esc(l.skill)} · ${esc(l.format)} · ${esc(l.day)}s ${esc(fmtClock(l.time))} · ${esc(l.season || 'Season not set')}<br>${esc(registrationStatusLine(rs))}</span>
          ${rs.open ? `<div class="btnrow"><a class="btn green small" href="#/join/${l.id}">Join this league</a></div>` : ''}
        </div>`; }).join('')}` : ''}
      <div class="btnrow"><a class="btn landing-btn-members" href="#/members">Members</a><a class="btn landing-btn-leagues" href="#/myleagues">My Leagues</a></div>
      ${landingContactHtml(mineFull, leagues)}
      ${openNights.length ? `<h2>Round Robin — sign-ups open</h2>
        ${openNights.map((e) => `<div class="card">
          <strong>${esc(e.name)}</strong><br>
          <span class="muted small">${esc(rrWhen(e))} · ${e.format === 'rotating' ? 'Rotating partners · ' : ''}${rrKindLabel(e.kind)}${e.kind === 'money' ? ` · ${rrMoney(e.fee_cents)} per person` : ''} · ${rrFillLabel(e)}</span>
          <div class="btnrow"><a class="btn green small" href="#/roundrobin/${e.id}">Join this night</a></div>
        </div>`).join('')}` : ''}
      ${openBrackets.length ? `<h2>Bracket — sign-ups open</h2>
        ${openBrackets.map((e) => `<div class="card">
          <strong>${esc(e.name)}</strong><br>
          <span class="muted small">${esc(rrWhen(e))} · Double elimination · ${rrKindLabel(e.kind)}${e.kind === 'money' ? ` · ${rrMoney(e.fee_cents)} per person` : ''} · ${e.team_count} of ${e.max_teams || 12} teams filled${e.solo_count ? ` · ${e.solo_count} waiting to be paired` : ''}</span>
          <div class="btnrow"><a class="btn green small" href="#/bracket/${e.id}">Join this night</a></div>
        </div>`).join('')}` : ''}
      ${leagues.length === 0 ? `<div class="card"><h2>A glimpse of what's coming</h2>
        <p class="muted small">Here's what the app looks like once play starts. The samples below are from the completed test season, not live pages.</p>
        <div class="gl-phone">
          <div class="gl-phone-top"><span>MPA</span><span class="gl-pill">MEMBER</span></div>
          <div class="gl-check">✓</div>
          <h3>You're a member!</h3>
          <p>You're now a <strong>free MPA member</strong>. MPA ladder leagues are <strong>in the works</strong> at the YMCA in Moultrie, GA — join now and pick the league for your skill when play starts.</p>
          <div class="gl-works"><strong>Leagues in the works</strong><br>No league to join yet. We'll let you know when a league opens.</div>
          <p class="muted small">Step 1 was DUPR or self-rate 2.5–5.0 • Step 2 was name / email / phone<br>If you can't open DUPR, you can rate yourself instead when you join.</p>
        </div>
        <ul>
          <li><strong>No leagues open yet</strong> — nothing to join right now.</li>
          <li><strong>Your league home</strong> — your leagues, standings, and next game day, once you're in one.</li>
          <li><strong>Find your league</strong> — tap your name to see the leagues you're part of.</li>
          <li><strong>No game day yet</strong> — game days appear once a league starts.</li>
        </ul>
        <div class="gl-how"><strong>How scoring works</strong><br>Every player plays for <strong>60 points</strong> a night. How a court gets there depends on how many players are on it:<br>• <strong>4 players</strong> — 3 games to 20<br>• <strong>5 players</strong> — 5 games to 15, with 1 player sitting out (BYE) each game<br>• <strong>6 players</strong> — 9 games to 10, with 2 sitting out each game<br>First to the target, win by 1. Your standing is your points <strong>earned</strong> divided by your points <strong>possible</strong>.</div>
        <div class="gl-sample">
          <div class="gl-sample-head">SAMPLE — <span>WHAT A LEAGUE WILL LOOK LIKE</span> • NOT LIVE</div>
          <div class="gl-sample-title"><div><div class="gl-kicker">SAMPLE • EXAMPLE FROM THE COMPLETED TEST SEASON</div><h3>Matches — every game, in order</h3><p class="muted small">Sample only — no live match today. This is what they'll see on game night once a league is running.</p></div></div>
          <div class="gl-phone">
            <div class="gl-phone-top"><span>MATCHES</span><span class="gl-pill">COURT 1</span></div>
            <div class="gl-pills"><span class="gl-pill dark">SAMPLE</span><span class="gl-pill green">● NOW PLAYING</span></div>
            <div class="gl-match">
              <strong>First to 15, win by 1</strong><br><span class="muted small">Court 1 • Round 1</span>
              <div class="gl-team">Alan &amp; Stew</div>
              <div class="gl-vs">VS</div>
              <div class="gl-team">Justin &amp; Zell</div>
              <div class="gl-score-btn">Score Match</div>
            </div>
            <h4>Finished</h4>
            <div class="rr-team-win"><span>Laura &amp; Bryan</span><span class="rr-score">15</span></div>
            <div class="rr-team-lose"><span>Kim &amp; Justin</span><span class="rr-score">9</span></div>
            <p class="muted small">Before the night starts this tab reads: “Matches will show once the game day starts.”</p>
          </div>
          <ul class="gl-notes">
            <li><strong>Sample:</strong> names and scores are from the completed test season — shown so a new member can see how a league night works</li>
            <li>When a league is live, a player sees <strong>only their own court's games</strong> (including BYEs), and every game gets a Score Match tab</li>
          </ul>
        </div>
        <div class="gl-sample">
          <div class="gl-sample-head">SAMPLE — <span>WHAT A LEAGUE WILL LOOK LIKE</span> • NOT LIVE</div>
          <div class="gl-sample-title"><div><div class="gl-kicker">SAMPLE • EXAMPLE FROM THE COMPLETED TEST SEASON</div><h3>Enter score</h3><p class="muted small">Sample only — type the score, tap Save, and you're back on the list with the next match up.</p></div></div>
          <div class="gl-phone">
            <div class="gl-phone-top"><span>GAMES TO 15</span></div>
            <div class="gl-team">Alan &amp; Stew</div>
            <div class="gl-score-box">15</div>
            <div class="gl-vs">VS</div>
            <div class="gl-team">Justin &amp; Zell</div>
            <div class="gl-score-box">9</div>
            <div class="gl-score-btn">SAVE</div>
          </div>
          <ul class="gl-notes">
            <li><strong>Sample:</strong> plain boxes — no spinners, no “to 15” labels. First to 15, win by 1.</li>
          </ul>
        </div>
        <div class="gl-sample">
          <div class="gl-sample-head">SAMPLE — <span>WHAT A LEAGUE WILL LOOK LIKE</span> • NOT LIVE</div>
          <div class="gl-sample-title"><div><div class="gl-kicker">SAMPLE • EXAMPLE FROM THE COMPLETED TEST SEASON</div><h3>Members &amp; Dashboard</h3><p class="muted small">Sample only — the directory, your profile, and your results across your leagues.</p></div></div>
          <div class="gl-phone">
            <div class="gl-phone-top"><span>MEMBERS</span></div>
            <div class="gl-tiles">
              <div class="gl-tile"><span class="gl-avatar">A</span><strong>Alan Cortez</strong><br><span class="muted small">DUPR 3.608 • AMATEUR</span></div>
              <div class="gl-tile"><span class="gl-avatar">D</span><strong>Dawn Smith</strong><br><span class="muted small">AMATEUR</span></div>
            </div>
            <div class="gl-dash"><strong>My Dashboard</strong><br><span class="muted small">Your rank, your record, and every game you played — partner, opponents, score, result — per league.</span></div>
          </div>
          <ul class="gl-notes">
            <li><strong>Sample:</strong> email and phone are never shown here — only the admin sees them.</li>
          </ul>
        </div>
      </div>` : ''}</div>${frameBorder ? '</div>' : ''}`;
    bindFavButtons();
  } catch (e) {
    app.innerHTML = `<div class="banner warn">${esc(e.message)}</div>`;
  }
}

// ---------- find your league (cover entered, no name picked yet) ----------
async function renderFindLeague() {
  app.innerHTML = `<h1>Find your league</h1>
    <p class="muted">Tap your name to see the leagues you are part of.</p>
    <div class="searchrow"><input type="text" id="findQ" placeholder="Search your name…" autocomplete="off"></div>
    <div id="findList"><p class="muted">Type your name above.</p></div>
    <p class="muted">Not a member yet? <a href="#/members">Become a free MPA member</a> — or <button class="linkbtn" id="restartCover">start the welcome steps over</button>.</p>`;
  document.getElementById('restartCover').onclick = () => {
    try { localStorage.removeItem('mpa_cover_entered'); localStorage.removeItem('mpa_cover_steps'); } catch { /* ignore */ }
    render();
  };
  const listEl = document.getElementById('findList');
  const run = async () => {
    const q = document.getElementById('findQ').value.trim();
    if (q.length < 2) { listEl.innerHTML = '<p class="muted">Type your name above.</p>'; return; }
    const [{ people }, { members }] = await Promise.all([
      api(`/api/people/search?q=${encodeURIComponent(q)}`).catch(() => ({ people: [] })),
      api(`/api/members/search?q=${encodeURIComponent(q)}`).catch(() => ({ members: [] })),
    ]);
    const byId = new Map();
    for (const p of people) byId.set(p.id, p);
    for (const m of members) if (m.person_id && !byId.has(m.person_id)) byId.set(m.person_id, m);
    const rows = [...byId.values()];
    if (!rows.length) { listEl.innerHTML = '<p class="muted">No match — check the spelling, or become a member first.</p>'; return; }
    listEl.innerHTML = rows.map((p) => `<div class="person-row tappable" data-pid="${p.id}" data-name="${esc(p.name)}">
      <span class="who"><span class="nm">${esc(p.name)}</span>
      <div class="fp">${p.dupr_id ? `DUPR ${esc(p.dupr_id)} · ${p.dupr_rating ?? ''}` : (p.self_rated ? `Self-rated ${p.dupr_rating ?? ''}` : 'No DUPR on file')}</div></span></div>`).join('');
    listEl.querySelectorAll('.person-row').forEach((row) => {
      row.onclick = () => {
        setIdentity(+row.dataset.pid, row.dataset.name);
        toast(`Hi ${row.dataset.name} — welcome back.`);
        render();
      };
    });
  };
  document.getElementById('findQ').addEventListener('input', run);
}

// ---------- cover / welcome page ----------
let coverTab = 'welcome';
async function renderCover() {
  const steps = coverSteps();
  const done = ['dupr', 'member', 'joined'].filter((k) => steps[k]).length;
  app.innerHTML = `
    <h1>Home of the Moultrie Pickleball League</h1>
    <p>Home of the Moultrie Pickleball League at the YMCA in Moultrie, GA. Complete the three steps below to become a full member, and the league opens right here.</p>
    <div class="tabs">
      <button data-tab="welcome" class="${coverTab === 'welcome' ? 'active' : ''}">Welcome</button>
      <button data-tab="members" class="${coverTab === 'members' ? 'active' : ''}">Members</button>
    </div>
    <div id="coverBody"></div>`;
  app.querySelectorAll('.tabs button').forEach((b) => {
    b.onclick = () => { coverTab = b.dataset.tab; renderCover(); };
  });
  if (coverTab === 'members') {
    renderMembersDirectory(document.getElementById('coverBody'));
    return;
  }
  const body = document.getElementById('coverBody');
  const check = (k) => (steps[k] ? '✓ ' : '');
  body.innerHTML = `
    <p class="muted"><strong>${done} of 3 steps done</strong></p>
    <div class="card step ${steps.dupr ? 'done' : ''}">
      <h3>${check('dupr')}Step 1 — Get a DUPR account</h3>
      <p class="muted small">A DUPR account is the standard way to join MPA. It is free — and if you don't have one yet, you can rate yourself when you join.</p>
      <div class="btnrow">
        <a class="btn small" href="${DUPR_SIGNUP_URL}" target="_blank" rel="noopener">Create a DUPR account</a>
        <button class="btn secondary small" id="haveDupr">I have a DUPR account</button>
      </div>
    </div>
    <div class="card step ${steps.member ? 'done' : ''}">
      <h3>${check('member')}Step 2 — Become a free MPA member</h3>
      <p class="muted small">Free and unlimited. You'll need your DUPR ID and doubles rating — or your self-rating if you don't have a DUPR account yet.</p>
      <div class="btnrow"><button class="btn small" id="showMemberForm">Become a Member</button></div>
      <div id="memberFormSlot"></div>
      <p class="muted small">Already a member? <button class="linkbtn" id="showFindMe">I'm already a member — find my name</button></p>
      <div id="findMeSlot"></div>
    </div>
    <div class="card step ${steps.joined ? 'done' : ''}">
      <h3>${check('joined')}Step 3 — Join the league</h3>
      <p class="muted small">Pick a league and sign up.</p>
      <div id="joinPickSlot"><p class="muted">Loading leagues…</p></div>
    </div>
    ${done === 3 ? `<div class="btnrow"><button class="btn green" id="enterLeague">Enter the league →</button></div>` : ''}`;
  document.getElementById('haveDupr').onclick = () => { setCoverStep('dupr'); renderCover(); };
  document.getElementById('showMemberForm').onclick = () => {
    renderMemberForm(document.getElementById('memberFormSlot'), () => {
      setCoverStep('dupr');
      setCoverStep('member');
      renderCover();
    });
  };
  document.getElementById('showFindMe').onclick = () => {
    const slot = document.getElementById('findMeSlot');
    slot.innerHTML = `<div class="searchrow"><input type="text" id="findMeQ" placeholder="Search your name…" autocomplete="off"></div><div id="findMeList"></div>`;
    const run = async () => {
      const q = document.getElementById('findMeQ').value.trim();
      const listEl = document.getElementById('findMeList');
      if (q.length < 2) { listEl.innerHTML = ''; return; }
      const { members } = await api(`/api/members/search?q=${encodeURIComponent(q)}`).catch(() => ({ members: [] }));
      if (!members.length) { listEl.innerHTML = '<p class="muted">No match — check the spelling, or become a member with the form above.</p>'; return; }
      listEl.innerHTML = members.map((m) => `<div class="person-row tappable" data-pid="${m.person_id}" data-name="${esc(m.name)}">
        <span class="who"><span class="nm">${esc(m.name)}</span>
        <div class="fp">${m.dupr_id ? `DUPR ${esc(m.dupr_id)} · ${m.dupr_rating ?? ''}` : (m.self_rated ? `Self-rated ${m.dupr_rating ?? ''}` : '')}</div></span></div>`).join('');
      listEl.querySelectorAll('.person-row').forEach((row) => {
        row.onclick = () => {
          setIdentity(+row.dataset.pid, row.dataset.name);
          setCoverStep('dupr');
          setCoverStep('member');
          toast(`Welcome back, ${row.dataset.name}.`);
          render();
        };
      });
    };
    document.getElementById('findMeQ').addEventListener('input', run);
  };
  try {
    const { leagues } = await api('/api/leagues');
    const slot = document.getElementById('joinPickSlot');
    if (!slot) return;
    if (!leagues.length) {
      slot.innerHTML = '<p class="muted">No leagues are open yet.</p>';
      return;
    }
    slot.innerHTML = `<select id="joinPickLeague">${leagues.map((l) => `<option value="${l.id}">${esc(l.name)} — ${esc(l.day)}s ${esc(fmtClock(l.time))}${registrationStateOf(l).open ? '' : ' — registration closed'}</option>`).join('')}</select>
      <div class="btnrow"><button class="btn green small" id="joinPickGo">Join this league</button></div>`;
    document.getElementById('joinPickGo').onclick = () => {
      location.hash = `#/join/${document.getElementById('joinPickLeague').value}`;
    };
  } catch { /* join picker stays in its loading state */ }
  document.getElementById('enterLeague')?.addEventListener('click', () => {
    setCoverEntered();
    toast('Welcome to the league.');
    render();
  });
}

// ---------- members directory (shared) ----------
// Split "Alan Cortez" into first/last for the WRPA-style tile (bold last name).
function splitName(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length <= 1) return { first: parts[0] || '', last: '' };
  return { first: parts.slice(0, -1).join(' '), last: parts[parts.length - 1] };
}
function isUsa(country) {
  const c = String(country || '').trim().toLowerCase();
  return c === 'usa' || c === 'us' || c === 'united states' || c === 'united states of america';
}
function fmtRating(v) {
  return v == null || v === '' ? '—' : Number(v).toFixed(3);
}
function ratingInRange(v, range) {
  if (!range) return true;
  if (v == null || v === '') return false;
  const n = Number(v);
  if (range === '2') return n >= 2 && n < 3;
  if (range === '3') return n >= 3 && n < 3.5;
  if (range === '3.5') return n >= 3.5 && n < 5;
  if (range === '5') return n >= 5;
  return true;
}
function ageInRange(age, range) {
  if (!range) return true;
  if (age == null) return false;
  if (range === 'u30') return age < 30;
  if (range === '30') return age >= 30 && age < 50;
  if (range === '50') return age >= 50;
  return true;
}
function memberTileHtml(m) {
  const initial = (m.name[0] || '?').toUpperCase();
  const { first, last } = splitName(m.name);
  const flag = isUsa(m.country) ? ' 🇺🇸' : '';
  const nameLink = `<a href="#/members/${m.id}">${esc(first)}${last ? ` <strong>${esc(last)}</strong>` : ''}</a>`;
  return `<div class="member-tile" data-mid="${m.id}">
    <div class="tile-front">
      <button class="flip-btn" data-flip="${m.id}" title="Flip card">Flip ↻</button>
      ${m.photo_url ? `<img class="photo" src="${esc(m.photo_url)}" alt="">` : `<span class="avatar big">${initial}</span>`}
      <div class="tile-row">
        <span><span class="lbl">Resides</span><strong>${esc([m.resides, m.country].filter(Boolean).join(', ') || '—')}</strong></span>
        <span><span class="lbl">Age</span><strong>${m.age ?? '—'}</strong></span>
      </div>
      <div class="tile-name">${nameLink}${flag}</div>
      <div class="tile-am">AMATEUR</div>
    </div>
    <div class="tile-back">
      <button class="flip-btn" data-flip="${m.id}" title="Flip card">Flip ↻</button>
      <div class="tile-back-rows">
        <div><span class="lbl">DUPR ID</span><strong>${m.dupr_id ? esc(m.dupr_id) : '—'}</strong></div>
        <div><span class="lbl">Doubles${m.self_rated ? ' (self-rated)' : ''}</span><strong>${fmtRating(m.dupr_rating)}</strong></div>
        <div><span class="lbl">Singles</span><strong>${fmtRating(m.singles_rating)}</strong></div>
        <div><span class="lbl">Skinny Singles</span><strong>${fmtRating(m.skinny_rating)}</strong></div>
      </div>
      <div class="tile-name">${nameLink}</div>
    </div>
  </div>`;
}
function memberListRowHtml(m) {
  const initial = (m.name[0] || '?').toUpperCase();
  const { first, last } = splitName(m.name);
  const flag = isUsa(m.country) ? ' 🇺🇸' : '';
  const meta = [m.resides, m.age != null ? `Age ${m.age}` : null, m.country].filter(Boolean).join(' · ');
  return `<div class="member-list-row">
    ${m.photo_url ? `<img class="photo" src="${esc(m.photo_url)}" alt="">` : `<span class="avatar big">${initial}</span>`}
    <span class="info"><span class="nm"><a href="#/members/${m.id}">${esc(first)}${last ? ` <strong>${esc(last)}</strong>` : ''}</a>${flag}</span><br>
    <span class="sub">${m.dupr_id ? `DUPR ${esc(m.dupr_id)} · Rating ${fmtRating(m.dupr_rating)}` : (m.self_rated ? `Self-rated ${fmtRating(m.dupr_rating)}` : 'No DUPR on file')}</span>
    ${meta ? `<br><span class="sub">${esc(meta)}</span>` : ''}
    <br><span class="sub">AMATEUR</span></span>
  </div>`;
}

async function renderMembersDirectory(container) {
  container.innerHTML = `
    <p class="dupr-powered">Ratings powered by <strong>DUPR</strong></p>
    <div class="card filter-bar">
      <div class="filter-grid">
        <label>Search by Name<input type="text" id="memQ" placeholder="Name" autocomplete="off"></label>
        <label>Age<select id="memAge"><option value="">All</option><option value="u30">Under 30</option><option value="30">30–49</option><option value="50">50+</option></select></label>
        <label>Gender<select id="memGender"><option value="">All</option><option>Female</option><option>Male</option></select></label>
        <label>Country<select id="memCountry"><option value="">All</option></select></label>
        <label>Doubles<select id="memDbl"><option value="">All</option><option value="2">2.0–2.99</option><option value="3">3.0–3.49</option><option value="3.5">3.5–4.49</option><option value="5">5.0+</option></select></label>
        <label>Singles<select id="memSgl"><option value="">All</option><option value="2">2.0–2.99</option><option value="3">3.0–3.49</option><option value="3.5">3.5–4.49</option><option value="5">5.0+</option></select></label>
        <label>Skinny<select id="memSkin"><option value="">All</option><option value="2">2.0–2.99</option><option value="3">3.0–3.49</option><option value="3.5">3.5–4.49</option><option value="5">5.0+</option></select></label>
      </div>
      <div class="btnrow"><button class="btn" id="memSearchBtn">🔍 Search</button><button class="btn secondary" id="memClearBtn">Clear filters</button></div>
    </div>
    <div class="dir-head"><h2>Players</h2>
      <div class="view-toggle"><button id="memListBtn">☰ List View</button><button id="memTileBtn" class="active">▦ Tile View</button></div>
    </div>
    <div id="memTiles"><p class="muted">Loading members…</p></div>`;
  const { members } = await api('/api/members').catch(() => ({ members: [] }));
  const countrySel = document.getElementById('memCountry');
  [...new Set(members.map((m) => m.country).filter(Boolean))].sort().forEach((c) => {
    const o = document.createElement('option');
    o.textContent = c;
    countrySel.appendChild(o);
  });
  let view = 'tile';
  const draw = () => {
    const q = (document.getElementById('memQ').value || '').trim().toLowerCase();
    const age = document.getElementById('memAge').value;
    const gender = document.getElementById('memGender').value;
    const country = document.getElementById('memCountry').value;
    const dbl = document.getElementById('memDbl').value;
    const sgl = document.getElementById('memSgl').value;
    const skin = document.getElementById('memSkin').value;
    const list = members.filter((m) =>
      (!q || m.name.toLowerCase().includes(q)) &&
      ageInRange(m.age, age) &&
      (!gender || (m.gender || '').toLowerCase() === gender.toLowerCase()) &&
      (!country || m.country === country) &&
      ratingInRange(m.dupr_rating, dbl) &&
      ratingInRange(m.singles_rating, sgl) &&
      ratingInRange(m.skinny_rating, skin)
    );
    const el = document.getElementById('memTiles');
    if (!list.length) { el.innerHTML = '<p class="muted">No members match those filters.</p>'; return; }
    el.innerHTML = view === 'tile'
      ? `<div class="mem-grid">${list.map(memberTileHtml).join('')}</div>`
      : list.map(memberListRowHtml).join('');
    el.querySelectorAll('[data-flip]').forEach((b) => {
      b.onclick = (e) => { e.preventDefault(); b.closest('.member-tile').classList.toggle('flipped'); };
    });
  };
  draw();
  document.getElementById('memQ').addEventListener('input', draw);
  ['memAge', 'memGender', 'memCountry', 'memDbl', 'memSgl', 'memSkin'].forEach((id) => {
    document.getElementById(id).addEventListener('change', draw);
  });
  document.getElementById('memSearchBtn').onclick = draw;
  document.getElementById('memClearBtn').onclick = () => {
    ['memQ', 'memAge', 'memGender', 'memCountry', 'memDbl', 'memSgl', 'memSkin'].forEach((id) => {
      document.getElementById(id).value = '';
    });
    draw();
  };
  document.getElementById('memListBtn').onclick = () => {
    view = 'list';
    document.getElementById('memListBtn').classList.add('active');
    document.getElementById('memTileBtn').classList.remove('active');
    draw();
  };
  document.getElementById('memTileBtn').onclick = () => {
    view = 'tile';
    document.getElementById('memTileBtn').classList.add('active');
    document.getElementById('memListBtn').classList.remove('active');
    draw();
  };
}

// ---------- member profile (tapped from the directory) ----------
// Built only from what the member entered in the membership form — nothing
// is fetched live from DUPR. Email/phone are never shown here.
async function renderMemberProfile(memberId) {
  app.innerHTML = `<p><a href="#/members">← Members</a></p><p class="muted">Loading…</p>`;
  try {
    const { members } = await api('/api/members');
    const m = members.find((x) => x.id === memberId);
    if (!m) {
      app.innerHTML = `<div class="card"><h2>Member not found</h2><p class="muted">That member record does not exist.</p><p><a href="#/members">← Back to Members</a></p></div>`;
      return;
    }
    const initial = (m.name[0] || '?').toUpperCase();
    const dash = (v) => (v == null || v === '' ? '—' : esc(v));
    const leagues = m.leagues || [];
    app.innerHTML = `
      <p><a href="#/members">← Back to Members</a></p>
      <div class="profile-head">
        ${m.photo_url ? `<img class="photo big" src="${esc(m.photo_url)}" alt="">` : `<span class="avatar huge">${initial}</span>`}
        <h1>${esc(m.name)}</h1>
        <p class="muted">Amateur | ${esc(m.country || '—')}</p>
        ${m.self_rated ? '<p><span class="self-rated">Self-rated — no DUPR account on file yet</span></p>' : ''}
      </div>
      <div class="detail-strip">
        <div><span class="lbl">DUPR ID</span><strong>${dash(m.dupr_id)}</strong></div>
        <div><span class="lbl">Nickname</span><strong>${dash(m.nickname)}</strong></div>
        <div><span class="lbl">Age</span><strong>${m.age ?? '—'}</strong></div>
        <div><span class="lbl">Gender</span><strong>${dash(m.gender)}</strong></div>
        <div><span class="lbl">Height</span><strong>${dash(m.height)}</strong></div>
        <div><span class="lbl">Handed</span><strong>${dash(m.handed)}</strong></div>
      </div>
      <div class="stat-row">
        <button class="stat" id="profLeagues"><strong>${leagues.length}</strong> Leagues →</button>
        <span class="stat"><strong>0</strong> Tournaments</span>
      </div>
      <div id="profLeagueList"></div>
      <h2>Rating</h2>
      ${m.self_rated
        ? '<p class="dupr-powered">Self-rated — this rating is the member\'s own, not a DUPR rating</p>'
        : '<p class="dupr-powered">Ratings powered by <strong>DUPR</strong></p>'}
      <div class="rating-boxes">
        <div class="rating-box"><span class="lbl">Doubles${m.self_rated ? ' (self-rated)' : ''}</span><strong>${fmtRating(m.dupr_rating)}</strong></div>
        <div class="rating-box"><span class="lbl">Singles</span><strong>${fmtRating(m.singles_rating)}</strong></div>
        <div class="rating-box"><span class="lbl">Skinny Singles</span><strong>${fmtRating(m.skinny_rating)}</strong></div>
      </div>
      ${m.dupr_profile_url
        ? `<div class="btnrow"><a class="btn" href="${esc(m.dupr_profile_url)}" target="_blank" rel="noopener">View on DUPR</a></div>`
        : (m.self_rated
          ? '<p class="muted">No DUPR account on file yet — the member can add one from My Profile, or the admin can add it from Admin → Members → Edit.</p>'
          : `<p class="muted">DUPR ID ${esc(m.dupr_id || '—')} — the live rating and rating history live on DUPR behind its sign-in. Add a DUPR profile link to this member record to link out to it.</p>`)}
      <p class="fineprint">The ratings shown here are the ones this member entered when joining MPA. They only change when the member or admin updates them — there is no live DUPR sync.</p>
      <div class="btnrow"><a class="btn secondary" href="#/members">Back to Members</a></div>`;
    document.getElementById('profLeagues').onclick = () => {
      const el = document.getElementById('profLeagueList');
      el.innerHTML = leagues.length
        ? `<div class="card">${leagues.map((l) => `<div>${esc(l)}</div>`).join('')}</div>`
        : '<p class="muted">Not in a league yet.</p>';
    };
  } catch (e) {
    app.innerHTML = `<div class="banner warn">${esc(e.message)}</div><p><a href="#/members">← Back to Members</a></p>`;
  }
}

// ---------- become a member form (shared) ----------
function renderMemberForm(container, onDone) {
  container.innerHTML = `
    <div class="card">
      <h3>Become a free MPA member</h3>
      <div class="field-row">
        <div><label>First name <span class="req">*</span></label><input type="text" id="mf-first" autocomplete="given-name"></div>
        <div><label>Last name <span class="req">*</span></label><input type="text" id="mf-last" autocomplete="family-name"></div>
      </div>
      <div class="field-row">
        <div><label>Email <span class="req">*</span></label><input type="text" id="mf-email" autocomplete="email"></div>
        <div><label>Phone <span class="req">*</span></label><input type="text" id="mf-phone" autocomplete="tel"></div>
      </div>
      ${phoneTypePickerHtml('mf-phonetype', null, true)}
      <label>Your rating <span class="req">*</span></label>
      <label class="radio"><input type="radio" name="mf-mode" value="dupr" checked> I have a DUPR account</label><br>
      <label class="radio"><input type="radio" name="mf-mode" value="self"> I don't have one yet — I'll rate myself</label>
      <div id="mf-dupr-fields">
        <div class="field-row">
          <div><label>DUPR ID</label><input type="text" id="mf-dupr"><p class="fineprint">6 letters and numbers, like 7D6WR0.</p></div>
          <div><label>DUPR doubles rating</label><input type="number" step="0.001" id="mf-rating" placeholder="e.g. 3.643"></div>
        </div>
      </div>
      <div id="mf-self-fields" style="display:none">
        <label>Your level</label>
        <div class="level-pick" id="mf-levels">${[2.5, 3.0, 3.5, 4.0, 4.5, 5.0].map((lv) => `<button type="button" data-level="${lv}">${lv.toFixed(1)}</button>`).join('')}</div>
        <p class="fineprint">Pick the level you play at. You can add your DUPR account later and we'll swap it in.</p>
      </div>
      <label>DUPR profile link (optional)</label><input type="text" id="mf-profile" placeholder="https://…">
      <div class="field-row">
        <div><label>Resides (optional)</label><input type="text" id="mf-resides" placeholder="e.g. Norman Park, GA"></div>
        <div><label>Age (optional)</label><input type="number" id="mf-age"></div>
      </div>
      <div class="field-row">
        <div><label>Country (optional)</label><input type="text" id="mf-country" placeholder="e.g. USA"></div>
        <div><label>Profile photo URL (optional)</label><input type="text" id="mf-photo" placeholder="https://…"></div>
      </div>
      <div class="field-row">
        <div><label>Nickname (optional)</label><input type="text" id="mf-nick" placeholder="e.g. Al"></div>
        <div><label>Gender (optional)</label><select id="mf-gender"><option value="">—</option><option>Female</option><option>Male</option></select></div>
      </div>
      <div class="field-row">
        <div><label>Height (optional)</label><input type="text" id="mf-height" placeholder="e.g. 5'9&quot;"></div>
        <div><label>Handed (optional)</label><select id="mf-handed"><option value="">—</option><option>Right</option><option>Left</option></select></div>
      </div>
      <div class="field-row">
        <div><label>Singles rating (optional)</label><input type="number" step="0.001" id="mf-singles" placeholder="e.g. 3.500"></div>
        <div><label>Skinny Singles rating (optional)</label><input type="number" step="0.001" id="mf-skinny" placeholder="e.g. 3.200"></div>
      </div>
      <p class="fineprint">A DUPR account is the standard way to join MPA. <a href="${DUPR_SIGNUP_URL}" target="_blank" rel="noopener">Create one free</a>. Don't have one yet? Rate yourself above — you can add your DUPR account later. Your email and phone are only visible to the admin, never on public pages.</p>
      <div class="btnrow"><button class="btn" id="mf-submit">Become a Member</button></div>
      <p class="fineprint" id="mf-err"></p>
    </div>`;
  // Self-rating fallback: the level picker (2.5–5.0) and the DUPR / self-rate switch.
  let mfLevel = null;
  document.querySelectorAll('input[name="mf-mode"]').forEach((r) => {
    r.addEventListener('change', () => {
      const self = document.querySelector('input[name="mf-mode"]:checked').value === 'self';
      document.getElementById('mf-dupr-fields').style.display = self ? 'none' : '';
      document.getElementById('mf-self-fields').style.display = self ? '' : 'none';
      document.getElementById('mf-err').textContent = '';
    });
  });
  document.querySelectorAll('#mf-levels button').forEach((b) => {
    b.addEventListener('click', () => {
      document.querySelectorAll('#mf-levels button').forEach((x) => x.classList.remove('picked'));
      b.classList.add('picked');
      mfLevel = +b.dataset.level;
    });
  });
  document.getElementById('mf-submit').onclick = async () => {
    const err = document.getElementById('mf-err');
    try {
      const mode = document.querySelector('input[name="mf-mode"]:checked')?.value || 'dupr';
      const first = document.getElementById('mf-first').value.trim();
      const last = document.getElementById('mf-last').value.trim();
      const email = document.getElementById('mf-email').value.trim();
      const phone = document.getElementById('mf-phone').value.trim();
      const phoneType = document.getElementById('mf-phonetype').value || null;
      if (!first) { err.textContent = 'First name is required.'; return; }
      if (!last) { err.textContent = 'Last name is required.'; return; }
      if (!email || !email.includes('@')) { err.textContent = 'A valid email is required.'; return; }
      if (!phone) { err.textContent = 'A phone number is required.'; return; }
      if (!phoneType) { err.textContent = 'Phone type is required — pick iPhone or Android.'; return; }
      // Rating: one of the two paths must be complete. DUPR path needs
      // the ID and the doubles rating; self-rate path needs a level.
      let duprId = null;
      let duprRating = null;
      if (mode === 'self') {
        if (mfLevel == null) { err.textContent = 'Pick your level.'; return; }
      } else {
        duprId = normDuprId(document.getElementById('mf-dupr').value);
        duprRating = document.getElementById('mf-rating').value ? +document.getElementById('mf-rating').value : null;
        if (!duprId) { err.textContent = 'A DUPR ID is required — or rate yourself if you do not have a DUPR account yet.'; return; }
        const idErr = duprIdError(duprId, false);
        if (idErr) { err.textContent = idErr; return; }
        if (duprRating == null) { err.textContent = 'A DUPR doubles rating is required.'; return; }
      }
      const { member } = await api('/api/members', {
        method: 'POST',
        body: JSON.stringify({
          firstName: first,
          lastName: last,
          name: `${first} ${last}`,
          email,
          phone,
          phoneType,
          duprId,
          duprRating,
          selfRated: mode === 'self',
          selfRating: mode === 'self' ? mfLevel : null,
          duprProfileUrl: document.getElementById('mf-profile').value.trim() || null,
          resides: document.getElementById('mf-resides').value.trim() || null,
          age: document.getElementById('mf-age').value ? +document.getElementById('mf-age').value : null,
          country: document.getElementById('mf-country').value.trim() || null,
          photoUrl: document.getElementById('mf-photo').value.trim() || null,
          nickname: document.getElementById('mf-nick').value.trim() || null,
          gender: document.getElementById('mf-gender').value || null,
          height: document.getElementById('mf-height').value.trim() || null,
          handed: document.getElementById('mf-handed').value || null,
          singlesRating: document.getElementById('mf-singles').value ? +document.getElementById('mf-singles').value : null,
          skinnyRating: document.getElementById('mf-skinny').value ? +document.getElementById('mf-skinny').value : null,
        }),
      });
      setIdentity(member.person_id, member.name);
      toast(`Welcome to MPA, ${member.name}.`);
      if (onDone) onDone();
      else render();
    } catch (e) { err.textContent = e.message; }
  };
}

// ---------- league page ----------
let leagueTab = 'standings';
async function renderLeague(leagueId) {
  app.innerHTML = `<p class="muted">Loading league…</p>`;
  try {
    const id = getIdentity();
    const detail = await api(`/api/leagues/${leagueId}${id ? `?personId=${id.personId}` : ''}`);
    const { league, sessions, currentSessionId, registrationOpen, nextOptIn, optedIn, announcement, announcementSessionId } = detail;
    const regState = registrationStateOf(league, detail);
    // League visibility: a player sees only their own league(s); Admin sees all.
    const me = await api('/api/admin/me').catch(() => ({ admin: false }));
    if (id && !me.admin) {
      const mine = await myLeagues(id.personId).catch(() => []);
      if (!mine.some((l) => l.id === leagueId)) {
        app.innerHTML = `<div class="card"><h2>This isn't one of your leagues</h2>
          <p class="muted">You are not on the roster for ${esc(league.name)}. Players only see the leagues they are part of.</p>
          <div class="btnrow"><a class="btn" href="#/">← Your leagues</a></div></div>`;
        return;
      }
    }
    const cur = sessions.find((s) => s.id === currentSessionId) || null;
    const shown = visibleSessions(sessions);
    const next = shown.find((s) => s.status === 'upcoming') || null;
    const nextLine = !shown.length ? '' : next
      ? `Next Game Day: ${new Date(next.starts_at).toLocaleDateString('en-US', { weekday: 'short' })} ${fmtDateShort(next.starts_at).replace(/, \d{4}$/, '')}, ${fmtTimeShort(next.starts_at)}`
      : 'Season complete';
    const sessionLines = [
      cur ? `Viewing Session: ${cur.session_number}` : null,
      nextLine || null,
    ].filter(Boolean).join('<br>');
    // Big opt-in reminder under the Next Game Day line. Unidentified
    // viewers count as not opted in, so they see the open banner.
    const bannerState = optInBannerState({ now: new Date(), nextOptIn, optedIn: Boolean(id && optedIn) });
    // An enabled announcement (e.g. Night 5 cancelled) replaces the
    // opt-in banner, even when there is no next night.
    const bannerHtml = announcement && announcement.enabled
      ? announcementBoxHtml({ announcement, gameUrl: `#/league/${league.id}/game/${announcementSessionId}` })
      : bannerState ? optInBannerHtml({ leagueId: league.id, nextOptIn, state: bannerState, personId: id ? id.personId : null }) : '';
    app.innerHTML = `
      <p><a href="#/">${id ? '← Your leagues' : '← All leagues'}</a></p>
      <h1>${esc(league.name)}</h1>
      <button class="btn secondary small" data-fav-league="${league.id}">${isFav(league.id) ? '★ Favorited' : '♡ Add to favorites'}</button>
      <p class="muted">${esc(league.type)} · ${esc(league.skill)} · ${esc(league.format)} · ${esc(league.day)}s ${esc(fmtClock(league.time))}<br>
      <a href="#" data-map="place" data-map-kind="place">${esc(league.location)}</a><br>
      ${fmtDateShort(league.start_date)} – ${fmtDateShort(league.stop_date)}${sessionLines ? `<br>${sessionLines}` : ''}</p>
      ${bannerHtml}
      ${regState.open
        ? `<div class="card reg-open"><strong>✓ Registration Open — Join the League</strong><br>
           <span class="muted small">${esc(registrationStatusLine(regState))}</span>
           <div class="btnrow"><a class="btn green" href="#/join/${league.id}">Join the League</a></div></div>`
        : `<div class="card reg-closed"><strong>🔒 Registration Closed</strong><br>
           <span class="muted small">${esc(registrationStatusLine(regState))} No one can be added until the next league.</span></div>`}
      ${contactRowHtml(league)}
      ${currentSessionId ? `<div class="btnrow"><a class="btn" href="#/league/${league.id}/game/${currentSessionId}">Current Game Day</a>
        <button class="btn secondary" id="allDaysBtn">All Game Days</button></div>` : ''}
      <div class="tabs" role="tablist">
        <button data-tab="standings" class="${leagueTab === 'standings' ? 'active' : ''}">Standings</button>
        <button data-tab="schedule" class="${leagueTab === 'schedule' ? 'active' : ''}">Schedule</button>
        <button data-tab="info" class="${leagueTab === 'info' ? 'active' : ''}">Info</button>
      </div>
      <div id="tabBody"><p class="muted">Loading…</p></div>`;
    document.getElementById('allDaysBtn')?.addEventListener('click', () => openAllDays(league, sessions));
    document.querySelector('button[data-fav-league]')?.addEventListener('click', (e) => {
      const lid = +e.currentTarget.dataset.favLeague;
      toggleFav(lid);
      e.currentTarget.textContent = isFav(lid) ? '★ Favorited' : '♡ Add to favorites';
      toast(isFav(lid) ? 'Added to favorites on this device.' : 'Removed from favorites.');
    });
    app.querySelectorAll('.tabs button').forEach((b) => {
      b.onclick = () => { leagueTab = b.dataset.tab; renderLeague(leagueId); };
    });
    if (leagueTab === 'standings') await renderStandingsTab(league, sessions, currentSessionId, id);
    if (leagueTab === 'schedule') renderScheduleTab(league, sessions);
    if (leagueTab === 'info') renderInfoTab(league, registrationOpen, regState);
  } catch (e) {
    app.innerHTML = `<div class="banner warn">${esc(e.message)}</div><p><a href="#/">&larr; All leagues</a></p>`;
  }
}

async function renderStandingsTab(league, sessions, currentSessionId, id) {
  const body = document.getElementById('tabBody');
  const { standings, maxMove } = await api(`/api/leagues/${league.id}/standings`);
  // maxMove comes from the server (20% of the players who played the
  // latest night); fall back to 20% of the league cap if it is missing.
  const mm = maxMove ?? Math.floor((league.max_players || 36) * 0.2);
  const cols = [
    ['Rank', 'rank'], ['Previous', 'previous'], ['Max Mvmt', 'maxMvmt'], ['E/P Diff %', 'epDiff'],
    ['Penalty', 'penalty'], ['E/P Diff % - Penalty', 'score'], ['Earned', 'earned'],
    ['Against', 'against'], ['Possible', 'possible'], ['Wins', 'wins'], ['Losses', 'losses'],
    ['# Played', 'played'], ['# Missed', 'missed'], ['Miss Cur Game Day', 'missCurGameDay'],
  ];
  const fmt = (r, key) => {
    const v = r[key];
    if (key === 'epDiff' || key === 'score') return Number(v).toFixed(3) + '%';
    if (key === 'penalty') return Number(v).toFixed(1);
    if (key === 'previous') return v == null ? '—' : v;
    if (key === 'maxMvmt') return v == null ? '—' : v;
    if (key === 'missCurGameDay') return v ? 'Y' : '';
    return v;
  };
  body.innerHTML = `
    <div class="standings-wrap">
      <p class="scroll-hint">scroll left and right to see all columns</p>
      <div class="scroll-arrows">
        <button id="scrollL" aria-label="Scroll left">&lsaquo;</button>
        <button id="scrollR" aria-label="Scroll right">&rsaquo;</button>
      </div>
      <div class="table-scroll" id="standScroll">
        <table class="standings">
          <thead><tr><th class="name">Player</th>${cols.map(([label]) => `<th class="v"><span>${label}</span></th>`).join('')}</tr></thead>
          <tbody>
            ${standings.map((r) => `<tr class="${id && id.personId === r.person_id ? 'you' : ''}">
              <td class="name">${esc(r.name)}${id && id.personId === r.person_id ? '<span class="you-badge">YOU</span>' : ''}</td>
              ${cols.map(([, key]) => `<td>${fmt(r, key)}</td>`).join('')}
            </tr>`).join('') || '<tr><td colspan="15" class="muted">No players on the roster yet.</td></tr>'}
          </tbody>
        </table>
      </div>
    </div>
    <div class="rule-box">This league has a <strong>20%</strong> Max Movement Rule.<br>
      Max Movement per player this week is <strong>${mm}</strong>.<br>
      Absent players <strong>CANNOT</strong> move up.<br>
      A player who misses drifts down by their miss penalty — nobody is forced to an exact spot.<br>
      <span class="muted">Miss penalty: 1st miss free, 2nd miss 2.5 points off E/P Diff%, 3rd 5.0, each further miss +2.5.
      Only sessions after joining the roster count.</span></div>
    <div class="footer-box">
      <div class="transport">
        <a href="#" data-map="car" title="Drive">🚗</a>
        <a href="#" data-map="walk" title="Walk">🚶</a>
        <a href="#" data-map="transit" title="Transit">🚌</a>
        <a href="#" data-map="bike" title="Bike">🚲</a>
      </div>
      MPA ${esc(league.name)}<br>at<br>
      <a href="#" data-map="place" data-map-kind="place">${esc(league.location)}</a><br>
      ${mapPrefControl()}
    </div>`;
  const sc = document.getElementById('standScroll');
  document.getElementById('scrollL').onclick = () => sc.scrollBy({ left: -260, behavior: 'smooth' });
  document.getElementById('scrollR').onclick = () => sc.scrollBy({ left: 260, behavior: 'smooth' });
}

function renderScheduleTab(league, sessions) {
  const body = document.getElementById('tabBody');
  const byMonth = {};
  for (const s of visibleSessions(sessions)) {
    const key = new Date(s.starts_at).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
    (byMonth[key] = byMonth[key] || []).push(s);
  }
  body.innerHTML = Object.entries(byMonth).map(([month, list]) => `
    <div class="month-bar">${month}</div>
    ${list.map((s) => {
      const d = new Date(s.starts_at);
      const badge = s.status === 'completed'
        ? '<span class="badge completed">Completed</span>'
        : (s.status === 'cancelled' || s.cancelled)
          ? '<span class="badge completed">Cancelled</span>'
          : `<span class="badge optin">Opt In ${fmtDateShort(s.starts_at)} ${fmtTimeShort(s.starts_at)}</span>`;
      return `<div class="day-card" onclick="location.hash='#/league/${league.id}/game/${s.id}'">
        <span class="dateblock"><span class="dow">${d.toLocaleDateString('en-US', { weekday: 'short' })}</span><br><span class="num">${d.getDate()}</span></span>
        <span class="info"><span class="t">${esc(league.name)}</span><br>
        <span class="s">Moultrie Pickleball Association · Session ${s.session_number} · ${esc(s.label)}</span></span>
        ${badge}
      </div>`;
    }).join('')}`).join('') || '<p class="muted">No game days yet.</p>';
}

function renderInfoTab(league, registrationOpen, regState) {
  const body = document.getElementById('tabBody');
  body.innerHTML = `
    <div class="card"><h2>League Details</h2>
      <p><strong>Format:</strong> ${esc(league.format)} · <strong>Type:</strong> Ladder · <strong>Player Type:</strong> Scramble</p>
      <p><strong>Day/Time:</strong> ${esc(league.day)}s at ${esc(fmtClock(league.time))}</p>
      <p><strong>Season:</strong> ${esc(league.season || 'Not set')} · ${fmtDateShort(league.start_date)} – ${fmtDateShort(league.stop_date)}</p>
      <p><strong>Skill:</strong> ${esc(league.skill)} · <strong>Age:</strong> Any</p>
      <p><strong>Description:</strong> A ladder scramble league at the YMCA in Moultrie, GA. Courts are assigned by standings; players stay on the same court for the whole session.</p>
      <p><strong>Weather Policy:</strong> Play is outdoors on lighted courts. The organizer will announce any weather delay or cancellation.</p>
      <p><strong>Refund Policy:</strong> Contact the league organizer about refunds.</p>
    </div>
    <div class="card"><h2>Membership &amp; Participation</h2>
      <p>Membership in the Moultrie Pickleball Association is free and requires a DUPR account. Falsifying a DUPR rating or unsportsmanlike conduct may result in removal from the league.</p>
    </div>
    <div class="card"><h2>Session Details</h2>
      <p>Skill: ${esc(league.skill)} · Age: Any · Max Players Per Session: ${league.max_players} · Max Movement Rule: 0.20 · 1st Choice Group Size: 6 · 2nd Choice Group Size: 5</p>
    </div>
    <div class="card"><h2>Signup / Payment Type</h2>
      <p>Closed League. Registration is currently <strong>${regState && !regState.open ? 'Closed' : registrationOpen === false ? 'Closed' : 'Open'}</strong>.${regState ? ` ${esc(registrationStatusLine(regState))}` : ''}</p>
    </div>
    <div class="card"><h2>New Players Start</h2><p>At Rating — first-night seeding is by DUPR rating, highest to lowest.</p></div>
    <div class="card"><h2>Ranking Type</h2>
      <p>Percentage of Points — % Earned to Possible, then Match Wins; a tie goes to the higher ranked player from the previous week.</p>
      <p><strong>Miss penalty (automatic):</strong> 1st miss free, 2nd miss 2.5 points off E/P Diff%, 3rd 5.0, each further miss +2.5. Only sessions after joining the roster count.</p>
      <p><strong>Admin Adjustment penalties:</strong> Unsportsmanlike conduct — 2.5 points. DUPR falsification is not a points penalty (a DUPR account is required to become a free member); it is a removal matter under Membership &amp; Participation.</p>
      <p><strong>DUPR seeding:</strong> until the first session is completed, standings, RSVP rank, and court assignment run by DUPR rating, highest to lowest. Unrated players rank below rated players.</p>
    </div>
    <div class="card"><h2>Location Information</h2>
      <p><a href="#" data-map="place" data-map-kind="place">${esc(league.location)}</a></p>
      <p>Surface: Pickleball Hardcourt · Play Area: Outdoor Non-Covered · Net: Permanent · Ball: Franklin X40 · Courts: 12 · Parking: No Fee · Lighting: Lighted</p>
      <p>${mapPrefControl()}</p>
    </div>`;
}

// ---------- all game days modal ----------
function openAllDays(league, sessions) {
  modalRoot.innerHTML = `
    <div class="modal-backdrop" id="backdrop">
      <div class="modal" role="dialog" aria-label="All Game Days">
        <button class="x" id="modalX" aria-label="Close">&times;</button>
        <h2>Session — All Game Days</h2>
        <div class="tabs"><button class="active">Current</button><button id="pastTab">Past</button></div>
        <div id="modalList">
          ${visibleSessions(sessions).map((s) => `<button class="modal-row" data-sid="${s.id}">
            <span class="check">${s.status === 'completed' ? '✓' : ''}</span>
            <span><strong>Session ${s.session_number}</strong> — ${fmtDateTime(s.starts_at)}<br>
            <span class="muted small">${esc(s.label)} · ${s.status}</span></span></button>`).join('')}
        </div>
      </div>
    </div>`;
  const close = () => { modalRoot.innerHTML = ''; };
  document.getElementById('modalX').onclick = close;
  document.getElementById('backdrop').onclick = (e) => { if (e.target.id === 'backdrop') close(); };
  document.getElementById('pastTab').onclick = () => {
    document.getElementById('modalList').innerHTML = '<p class="muted">No past sessions available.</p>';
  };
  modalRoot.querySelectorAll('.modal-row').forEach((b) => {
    b.onclick = () => { close(); location.hash = `#/league/${league.id}/game/${b.dataset.sid}`; };
  });
  document.addEventListener('keydown', function escClose(e) {
    if (e.key === 'Escape') { close(); document.removeEventListener('keydown', escClose); }
  });
}

// ---------- game day ----------
let gdTab = 'rsvps';
let scoreMatchId = null; // id of the match open in the dedicated score view (pauses the 30s auto-refresh)
async function renderGameDay(leagueId, sessionId, opts = {}) {
  // The header identity chip lives outside the body, so re-sync it here
  // too: the 30s quiet-refresh tick re-renders the game day without a
  // navigation, and the chip would otherwise stay as drawn when the
  // identity was still empty (e.g. set on this tab or another tab after
  // the header first rendered).
  renderIdentity();
  const adminView = location.hash.includes('view=organizer');
  // A quiet refresh (the 30s tick) re-renders over the page that is
  // already showing — flashing "Loading game day…" would defeat the point.
  if (!opts.quiet) app.innerHTML = `<p class="muted">Loading game day…</p>`;
  try {
    const id = getIdentity();
    const data = opts.data || await api(gameDayUrl(leagueId, sessionId));
    noteRenderedData(`gd:${leagueId}:${sessionId}`, data);
    const { league, session, window: win, counts, playing, notPlaying, matches, groups, myCourt, warnings } = data;
    const rosterMap = new Map();
    [...playing, ...notPlaying].forEach((p) => rosterMap.set(p.person_id, p.name));

    const isFinished = session.status === 'completed';
    const isCancelledNight = session.status === 'cancelled' || session.cancelled;
    const revealed = win.isRevealed;
    app.innerHTML = `
      <p><a href="#/league/${leagueId}">&larr; Back to league</a> · <button class="linkbtn" id="allDaysBtn2">All Game Days</button></p>
      ${adminView && data.isAdmin ? `<div class="banner organizer"><strong>Organizer view</strong> — you see every court.
        <a href="#/admin">Back to Admin</a></div>` : ''}
      ${isFinished ? `<div class="banner finished">✓ This game day is finished. Scores are read-only — reopen it from Admin to change a score.</div>` : ''}
      ${isCancelledNight ? `<div class="banner warn"><strong>Night ${session.session_number} is cancelled.</strong> Opt-in is closed — no games this night.</div>` : ''}
      <h1>${esc(league.name)}</h1>
      <p class="muted">Session ${session.session_number} · ${esc(session.label)}<br>
      <a href="#" data-map="place" data-map-kind="place">${esc(league.location)}</a><br>
      ${fmtDateTime(session.starts_at)}<br>
      ${isCancelledNight ? 'Opt-in closed — night cancelled' : `Opt-in deadline: ${fmtDateTime(win.deadlineAt)} (${revealed ? 'passed' : 'in ' + countdownTo(win.deadlineAt)})`}</p>
      ${warnings && warnings.length ? `<div class="banner warn">${warnings.map(esc).join('<br>')}</div>` : ''}
      <div class="tabs">
        <button data-tab="rsvps" class="${gdTab === 'rsvps' ? 'active' : ''}">RSVPs</button>
        <button data-tab="groups" class="${gdTab === 'groups' ? 'active' : ''}">Groups</button>
        <button data-tab="matches" class="${gdTab === 'matches' ? 'active' : ''}">Matches</button>
      </div>
      <div id="gdBody"></div>`;
    document.getElementById('allDaysBtn2').onclick = async () => {
      const l = await api(`/api/leagues/${leagueId}`);
      openAllDays(l.league, l.sessions);
    };
    app.querySelectorAll('.tabs button').forEach((b) => {
      b.onclick = () => { gdTab = b.dataset.tab; scoreMatchId = null; renderGameDay(leagueId, sessionId); };
    });
    if (gdTab !== 'matches') scoreMatchId = null;
    if (gdTab === 'rsvps') renderRsvps(leagueId, sessionId, data, id);
    if (gdTab === 'groups') renderGroups(data, id);
    if (gdTab === 'matches') renderMatches(leagueId, sessionId, data, id);
  // Refresh quietly: fetch first, and re-render only when the data
  // actually changed — otherwise the page flickers for nothing. Never
  // while the player is typing a score.
  clearInterval(refreshTimer);
  refreshTimer = setInterval(async () => {
    const ae = document.activeElement;
    if (ae && ae.tagName === 'INPUT') return;
    if (scoreMatchId) return;
    if (modalRoot.innerHTML) return;
    await quietRefresh(`gd:${leagueId}:${sessionId}`,
      () => api(gameDayUrl(leagueId, sessionId)),
      (fresh) => renderGameDay(leagueId, sessionId, { quiet: true, data: fresh }));
  }, 30000);
  } catch (e) {
    clearInterval(refreshTimer);
    app.innerHTML = `<div class="banner warn">${esc(e.message)}</div><p><a href="#/league/${leagueId}">&larr; Back to league</a></p>`;
  }
}

function renderRsvps(leagueId, sessionId, data, id) {
  const adminView = location.hash.includes('view=organizer');
  const body = document.getElementById('gdBody');
  const { counts, playing, notPlaying } = data;
  const total = counts.total || 0;
  const pct = total ? Math.round((counts.playing / total) * 100) : 0;
  const circ = 2 * Math.PI * 34;
  const rowHtml = (p, isPlaying) => {
    const isMe = id && id.personId === p.person_id;
    const fp = isPlaying && p.opted_in_at
      ? `<div class="fp">Opted in ${new Date(p.opted_in_at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</div>` : '';
    const finished = data.session.status === 'completed' || data.session.status === 'cancelled' || data.session.cancelled;
    const btn = (adminView && data.isAdmin && !finished)
      ? (isPlaying
        ? `<button class="btn secondary small" data-act="admin-out" data-pid="${p.person_id}">Opt out</button>`
        : `<button class="btn green small" data-act="admin-in" data-pid="${p.person_id}">Opt in</button>`)
      : (isMe
        ? (isPlaying
          ? `<button class="btn secondary small" data-act="out" data-pid="${p.person_id}">Opt out</button>`
          : `<button class="btn green small" data-act="in" data-pid="${p.person_id}">Opt in</button>`)
        : '');
    return `<div class="person-row ${!id ? 'tappable' : ''}" data-pid="${p.person_id}">
      <span class="rank">${p.rank ?? '—'}</span>
      <span class="who"><span class="nm">${esc(p.name)}</span>${isMe ? '<span class="you-badge">YOU</span>' : ''}${fp}</span>
      ${btn}
    </div>`;
  };
  body.innerHTML = `
    <div class="card"><div class="donut-row">
      <svg width="90" height="90" viewBox="0 0 90 90">
        <circle cx="45" cy="45" r="34" fill="none" stroke="#e8e6e1" stroke-width="12"/>
        <circle cx="45" cy="45" r="34" fill="none" stroke="#1a7f37" stroke-width="12"
          stroke-dasharray="${(pct / 100) * circ} ${circ}" transform="rotate(-90 45 45)"/>
        <text x="45" y="50" text-anchor="middle" font-size="16" font-weight="700">${counts.playing}/${total}</text>
      </svg>
      <div class="donut-legend">
        <span class="dot" style="background:#1a7f37"></span>Playing: ${counts.playing}<br>
        <span class="dot" style="background:#e8e6e1"></span>Not Playing: ${counts.notPlaying}<br>
        <span class="dot" style="background:#f7c948"></span>Total: ${total}
      </div>
    </div></div>
    ${!id ? '<div class="banner">Tap your name below to identify yourself — then you can opt in and see your court.</div>' : ''}
    <div class="card"><h3>Playing (${counts.playing})</h3>
      <div class="searchrow"><input type="text" id="searchP" placeholder="Search players…"></div>
      <div id="playingList">${playing.map((p) => rowHtml(p, true)).join('') || '<p class="muted">Nobody opted in yet.</p>'}</div>
    </div>
    <div class="card"><h3>Not Playing (${counts.notPlaying})</h3>
      <div class="searchrow"><input type="text" id="searchN" placeholder="Search players…"></div>
      <div id="notPlayingList">${notPlaying.map((p) => rowHtml(p, false)).join('') || '<p class="muted">Everyone is playing.</p>'}</div>
    </div>`;
  const wire = (inputId, listId) => {
    const inp = document.getElementById(inputId);
    if (!inp) return;
    inp.oninput = () => {
      const q = inp.value.toLowerCase();
      document.getElementById(listId).querySelectorAll('.person-row').forEach((row) => {
        row.style.display = row.textContent.toLowerCase().includes(q) ? '' : 'none';
      });
    };
  };
  wire('searchP', 'playingList');
  wire('searchN', 'notPlayingList');
  body.querySelectorAll('.person-row.tappable').forEach((row) => {
    row.onclick = (e) => {
      if (e.target.tagName === 'BUTTON') return;
      const pid = +row.dataset.pid;
      const name = row.querySelector('.nm').textContent;
      setIdentity(pid, name);
      toast(`You are ${name}.`);
      renderGameDay(leagueId, sessionId);
    };
  });
  body.querySelectorAll('button[data-act]').forEach((b) => {
    b.onclick = async () => {
      const pid = +b.dataset.pid;
      const act = b.dataset.act;
      try {
        if (act === 'in') await post(`/api/leagues/${leagueId}/sessions/${sessionId}/opt-in`, { personId: pid });
        else if (act === 'out') await post(`/api/leagues/${leagueId}/sessions/${sessionId}/opt-out`, { personId: pid });
        else if (act === 'admin-in') await post(`/api/admin/leagues/${leagueId}/sessions/${sessionId}/opt-in`, { personId: pid });
        else await post(`/api/admin/leagues/${leagueId}/sessions/${sessionId}/opt-out`, { personId: pid });
        toast(act === 'in' ? 'Opted in — you are checked in.' : act === 'admin-in' ? 'Opted in by Admin.' : act === 'admin-out' ? 'Opted out by Admin.' : 'Opted out.');
        renderGameDay(leagueId, sessionId);
      } catch (e) { toast(e.message); }
    };
  });
}

function renderGroups(data, id) {
  const body = document.getElementById('gdBody');
  const { groups, window: win, isAdmin } = data;
  if ((data.session.status === 'cancelled' || data.session.cancelled) && !isAdmin) {
    body.innerHTML = `<div class="card"><p>This night is cancelled — no courts.</p></div>`;
    return;
  }
 if (!win.isRevealed && !isAdmin) {

    body.innerHTML = `<div class="card"><p>Groups will show once the opt-in deadline passes (${fmtDateTime(win.deadlineAt)}).</p></div>`;
    return;
  }
  if (!groups || !groups.length) {
    body.innerHTML = `<div class="card"><p>No schedule yet. ${isAdmin ? 'Build it from Admin → Game day tools.' : 'The organizer builds the schedule after the deadline.'}</p></div>`;
    return;
  }
  body.innerHTML = groups.map((g) => `
    <div class="court-card"><h3>Court ${g.court}</h3>
      ${g.players.map((p) => `<div class="person-row"><span class="who"><span class="nm">${esc(p.name)}</span>${id && id.personId === p.person_id ? '<span class="you-badge">YOU</span>' : ''}</span></div>`).join('')}
    </div>`).join('');
}

// ---------- Player matches view (shared helpers) ----------
// Pure helpers for the league game-day Matches tab (renderMatches /
// renderScoreView below). Kept free of DOM access so scripts/
// test-player-matches.js can extract and run the real code.
function courtMembersInOrder(playing, memberIds) {
  // The playing list is rank-ordered and courts are contiguous slices of
  // standings order, so filtering it to a court's members gives the
  // court's 1..N seating order. A member missing from the playing list
  // (should not happen — court members are opted in) is appended last.
  const set = new Set(memberIds);
  const ordered = (playing || []).filter((p) => set.has(p.person_id)).map((p) => p.person_id);
  memberIds.forEach((id) => { if (!ordered.includes(id)) ordered.push(id); });
  return ordered;
}
function courtNumbers(playing, memberIds) {
  const map = new Map();
  courtMembersInOrder(playing, memberIds).forEach((id, i) => map.set(id, i + 1));
  return map;
}
function courtMemberIds(groups, matches, court) {
  const g = (groups || []).find((x) => x.court === court);
  if (g && g.players && g.players.length) return g.players.map((p) => p.person_id);
  const ids = [];
  for (const m of matches || []) {
    if (m.court !== court) continue;
    const row = m.kind === 'bye' ? [m.bye_person_id] : [m.team1_p1, m.team1_p2, m.team2_p1, m.team2_p2];
    row.forEach((id) => { if (id && !ids.includes(id)) ids.push(id); });
  }
  return ids;
}
function firstUnscoredMatch(games) {
  return games.find((m) => m.score1 == null) || null;
}
function isLastMatch(games, m) {
  return games.length > 0 && games[games.length - 1].id === m.id;
}
function saveBarLabel(games, m) {
  return isLastMatch(games, m) ? 'SAVE — FINISH THE NIGHT' : 'SAVE — NEXT MATCH';
}
// Same messages the score view has always shown; null means valid.
function validateLeagueScores(s1, s2, target) {
  if (s1 == null || s2 == null) return 'Enter both scores.';
  if (!Number.isInteger(s1) || !Number.isInteger(s2) || s1 < 0 || s2 < 0 || s1 > 30 || s2 > 30) return 'Scores must be whole numbers from 0 to 30.';
  if (s1 === s2) return 'Scores cannot tie.';
  if (Math.max(s1, s2) !== target) return `One side must reach ${target} (games to ${target}).`;
  return null;
}
// ---------- /Player matches view ----------

function renderMatches(leagueId, sessionId, data, id) {
  const body = document.getElementById('gdBody');
  const { matches, window: win, isAdmin, session } = data;
 if (!win.isRevealed && !isAdmin) {

    body.innerHTML = `<div class="card"><p>Matches will show once the game day starts.</p></div>`;
    return;
  }
  if (!matches || !matches.length) {
    body.innerHTML = `<div class="card"><p>No matches yet. ${isAdmin ? 'Build the schedule from Admin → Game day tools.' : ''}</p></div>`;
    return;
  }
  const rosterMap = new Map();
  [...data.playing, ...data.notPlaying].forEach((p) => rosterMap.set(p.person_id, p.name));
  const finished = session.status === 'completed';
  const games = matches.filter((m) => m.kind === 'match');
  const byes = matches.filter((m) => m.kind === 'bye');
  const byesForRound = (court, round) => byes.filter((b) => b.court === court && b.round === round);
  const numbersForCourt = (court) => courtNumbers(data.playing, courtMemberIds(data.groups, matches, court));
  // A dedicated score view is open — show it instead of the list.
  if (scoreMatchId) {
    const open = games.find((g) => g.id === scoreMatchId);
    if (open) {
      const courtGames = games.filter((g) => g.court === open.court).sort((a, b) => a.round - b.round);
      const openNumbers = numbersForCourt(open.court);
      renderScoreView(leagueId, sessionId, id, open, rosterMap, {
        numbers: openNumbers,
        courtSize: openNumbers.size,
        byes: byesForRound(open.court, open.round),
        games: courtGames,
      });
      return;
    }
    scoreMatchId = null;
  }
  if (!games.length) {
    body.innerHTML = byes.map((m) => `<div class="bye-row">Court ${m.court} · Round ${m.round} — ${esc(personName(rosterMap, m.bye_person_id))} sits out (BYE)</div>`).join('');
    return;
  }
  const numName = (numbers, pid) => `${numbers.get(pid) ?? '–'}. ${esc(personName(rosterMap, pid))}`;
  const byeRowHtml = (numbers, b) => `<div class="match-bye"><span>${numName(numbers, b.bye_person_id)}</span><span>BYE</span></div>`;
  const teamLine = (label, names) => `<div class="teams"><span class="team-tag">${label}</span>${names}</div>`;
  const teamPanel = (names, won, score) =>
    `<div class="teams${won ? ' rr-team-win' : ' rr-team-lose'}"><span>${names}</span><span class="rr-score">${score}</span></div>`;
  const cardHtml = (m, numbers, upNow) => {
    const scored = m.score1 != null;
    const t1 = `${numName(numbers, m.team1_p1)} & ${numName(numbers, m.team1_p2)}`;
    const t2 = `${numName(numbers, m.team2_p1)} & ${numName(numbers, m.team2_p2)}`;
    const t1Win = scored && m.score1 > m.score2;
    const t2Win = scored && m.score2 > m.score1;
    return `<div class="match-card">
      <div class="match-head"><span class="match-title">Match ${m.round}</span>${upNow ? '<span class="up-badge">UP NOW</span>' : ''}${!finished ? `<button class="score-tab" data-score="${m.id}">Score Match</button>` : ''}</div>
      ${scored
        ? `${teamPanel(t1, t1Win, m.score1)}<div class="vs">VS</div>${teamPanel(t2, t2Win, m.score2)}`
        : `${teamLine('TEAM 1', t1)}<div class="vs">VS</div>${teamLine('TEAM 2', t2)}`}
      ${byesForRound(m.court, m.round).map((b) => byeRowHtml(numbers, b)).join('')}
    </div>`;
  };
  // Every match in order, grouped by court — the match now playing is
  // the first unscored one on its court and is marked UP NOW. A scored
  // match stays in its order position (winning team green, losing team
  // red) and its Score Match tab reopens it to correct the score.
  const courtIds = [...new Set(games.map((m) => m.court))].sort((a, b) => a - b);
  let html = '';
  if (!games.some((m) => m.score1 == null)) {
    html += `<div class="card"><p><strong>All matches scored</strong></p></div>`;
  }
  for (const court of courtIds) {
    const courtGames = games.filter((m) => m.court === court).sort((a, b) => a.round - b.round);
    const numbers = numbersForCourt(court);
    const up = firstUnscoredMatch(courtGames);
    html += `<h3>Court ${court} · ${numbers.size} Players</h3>` +
      courtGames.map((m) => cardHtml(m, numbers, up && m.id === up.id)).join('');
  }
  body.innerHTML = html;
  body.querySelectorAll('button[data-score]').forEach((b) => {
    b.onclick = () => { scoreMatchId = +b.dataset.score; renderGameDay(leagueId, sessionId); };
  });
}

// Dedicated one-match score screen, opened from the Matches list via
// Score Match. scoreMatchId tracks the open match so the 30s
// auto-refresh never kicks the player out mid-entry. Saving returns to
// the Matches list (never straight into the next score view); the next
// match up is marked UP NOW there.
function renderScoreView(leagueId, sessionId, id, m, rosterMap, opts = {}) {
  const body = document.getElementById('gdBody');
  const numbers = opts.numbers || new Map();
  const byes = opts.byes || [];
  const numName = (pid) => `${numbers.get(pid) ?? '–'}. ${esc(personName(rosterMap, pid))}`;
  const scored = m.score1 != null;
  body.innerHTML = `
    <div class="match-card">
      <div class="match-head"><span class="match-title">Match ${m.round}</span></div>
      <p class="muted">Court ${m.court}${opts.courtSize ? ` · ${opts.courtSize} Players` : ''}</p>
      <p class="match-sub">1 to ${m.target_score} by 1</p>
      <p class="team-label">Team 1</p>
      <p class="player">${numName(m.team1_p1)}</p>
      <p class="player">${numName(m.team1_p2)}</p>
      <div class="score-row">
        <input type="text" inputmode="numeric" id="sv-s1" value="${scored ? m.score1 : ''}" placeholder="—" aria-label="Team 1 score">
      </div>
      <div class="vs" style="text-align:center">VS</div>
      <p class="team-label">Team 2</p>
      <p class="player">${numName(m.team2_p1)}</p>
      <p class="player">${numName(m.team2_p2)}</p>
      <div class="score-row">
        <input type="text" inputmode="numeric" id="sv-s2" value="${scored ? m.score2 : ''}" placeholder="—" aria-label="Team 2 score">
      </div>
      ${byes.map((b) => `<div class="match-bye"><span>${numName(b.bye_person_id)}</span><span>BYE</span></div>`).join('')}
      <button class="save-bar" id="svSave">${saveBarLabel(opts.games || [], m)}</button>
      <div class="score-row">
        ${scored ? `<button class="btn secondary small" id="svClear">Clear</button>` : ''}
        <button class="btn secondary" id="svBack">Back</button>
      </div>
    </div>`;

  document.getElementById('svBack').onclick = () => { scoreMatchId = null; renderGameDay(leagueId, sessionId); };
  document.getElementById('svSave').onclick = async () => {
    const s1 = document.getElementById('sv-s1').value;
    const s2 = document.getElementById('sv-s2').value;
    const n1 = s1 === '' ? null : +s1;
    const n2 = s2 === '' ? null : +s2;
    const err = validateLeagueScores(n1, n2, m.target_score);
    if (err) { toast(err); return; }
    try {
      await post(`/api/leagues/${leagueId}/sessions/${sessionId}/matches/${m.id}/score`, {
        personId: id ? id.personId : null,
        score1: n1,
        score2: n2,
      });
      toast('Score saved.');
      scoreMatchId = null;
      renderGameDay(leagueId, sessionId);
    } catch (e) { toast(e.message); }
  };
  const clearBtn = document.getElementById('svClear');
  if (clearBtn) {
    clearBtn.onclick = async () => {
      try {
        await post(`/api/leagues/${leagueId}/sessions/${sessionId}/matches/${m.id}/score`, {
          personId: id ? id.personId : null, score1: null, score2: null,
        });
        toast('Score cleared.');
        scoreMatchId = null;
        renderGameDay(leagueId, sessionId);
      } catch (e) { toast(e.message); }
    };
  }
}

// ---------- admin ----------
let adminLeagueId = null;
let adminSections = {};
// Game day tools tabs (Admin → Game day tools): which of Game day /
// Courts & scores / Announcement is open, and which game day the picker
// has selected. Module state so both survive Admin re-renders within the
// page session; the tab defaults to Game day, the picker to the first
// uncompleted night (toolsSessionId null = that default).
let toolsTab = 'gameday';
let toolsSessionId = null;
// Court sizes draft (Admin → Game day tools → Courts & scores): what the
// organizer typed for each game day, kept across Admin re-renders within
// the page session so a re-render never wipes a half-typed split.
let courtSizesDraft = {};
async function renderAdmin() {
  clearInterval(refreshTimer);
  const me = await api('/api/admin/me').catch(() => ({ admin: false, passcodeConfigured: false }));
  if (!me.admin) {
    const list = await api('/api/admin/list').catch(() => ({ admins: [] }));
    const admins = list.admins || [];
    app.innerHTML = `
      <div class="admin-watermark" aria-hidden="true"></div>
      <div class="admin-view">
      <h1>Admin</h1>
      <p class="muted">ADMIN ONLY — pick your name and enter your passcode.</p>
      ${me.passcodeConfigured ? '' : '<div class="banner warn">No Admin passcode is configured on this server yet. Set ADMIN_PASSCODE in the environment.</div>'}
      <div class="card">
        ${admins.length ? `
        <label>Sign in as</label>
        <select id="loginAdmin">${admins.map((a) => `<option value="${a.person_id}">${esc(a.name)}</option>`).join('')}</select>
        <label>Admin passcode</label>
        <input type="password" id="passcode" autocomplete="current-password" placeholder="Passcode">
        <div class="btnrow"><button class="btn" id="loginBtn">Sign in</button></div>
        <p class="fineprint" id="loginErr"></p>
        <p class="fineprint">Each admin has their own passcode. Forgot yours? Ask an admin to set a new one for you.</p>`
        : '<p class="muted">No admins are flagged yet — flag one in Admin → Members → Edit. (You need to be signed in as Admin to do that.)</p>'}
      </div></div>`;
    const loginBtn = document.getElementById('loginBtn');
    if (loginBtn) {
      loginBtn.onclick = async () => {
        const personId = +document.getElementById('loginAdmin').value;
        const passcode = document.getElementById('passcode').value;
        try {
          const out = await post('/api/admin/login', { personId, passcode });
          toast(`Signed in as ${out.name || 'Admin'}.`);
          syncAdminLink();
          renderAdmin();
        } catch (e) {
          document.getElementById('loginErr').textContent = e.message;
        }
      };
      document.getElementById('passcode').addEventListener('keydown', (e) => {
        if (e.key === 'Enter') loginBtn.click();
      });
    }
    return;
  }

  const { leagues } = await api('/api/leagues');
  // Admin place (2026-12-10): restore where Alan was after a return or
  // a reload. On the first Admin render of this page load, take the
  // sections (and the league tab) from storage; later renders keep the
  // live module state. The saved panel's section is forced open before
  // the body renders so its slot exists to reopen into.
  const savedPlace = readAdminPlace();
  const adminPlaceWasBoot = !adminPlaceBooted;
  if (adminPlaceWasBoot) {
    adminPlaceBooted = true;
    if (savedPlace && savedPlace.sections) {
      for (const [k, v] of Object.entries(savedPlace.sections)) if (v) adminSections[k] = true;
    }
    if (savedPlace && savedPlace.leagueId != null && leagues.some((l) => l.id === savedPlace.leagueId)) {
      adminLeagueId = savedPlace.leagueId;
    }
  }
  if (!adminLeagueId && leagues.length) adminLeagueId = leagues[0].id;
  const league = leagues.find((l) => l.id === adminLeagueId);
  app.innerHTML = `
    <div class="admin-watermark" aria-hidden="true"></div>
    <div class="admin-view">
    <h1>Admin</h1><p class="muted">ADMIN ONLY</p>
    <p class="muted">Signed in as <strong>${esc(me.name || 'Admin')}</strong></p>
    <div class="btnrow"><button class="btn secondary small" id="logoutBtn">Sign out</button><a class="btn secondary small" href="#/roundrobin">Round Robin</a><a class="btn secondary small" href="#/bracket">Bracket</a></div>
    <div class="league-tabs">
      ${leagues.map((l) => `<button data-lid="${l.id}" class="${l.id === adminLeagueId ? 'active' : ''}">${esc(l.name)}</button>`).join('')}
    </div>
    <div id="adminBody"></div></div>`;
  document.getElementById('logoutBtn').onclick = async () => {
    await post('/api/admin/logout', {});
    syncAdminLink();
    clearAdminPlace();
    renderAdmin();
  };
  app.querySelectorAll('.league-tabs button').forEach((b) => {
    b.onclick = () => { adminLeagueId = +b.dataset.lid; renderAdmin(); };
  });
  if (savedPlace && savedPlace.panel && savedPlace.leagueId === adminLeagueId) {
    const sec = adminPanelSection(savedPlace.panel.kind);
    if (sec) adminSections[sec] = true;
  }
  try { await renderAdminBody(leagues, league, me); } catch { /* restore below still runs into whatever is there */ }
  // Reopen the saved panel (its own button does the fetch + build), then
  // put back any dirty values saved for it before a reload, and — on the
  // first render of this page load — the scroll position. On a soft
  // return handleReturnToTab scrolls after render() resolves, by which
  // time the panel is already open, so the same position lands right.
  const panelRestored = await restoreAdminPanel(savedPlace, document, adminLeagueId);
  if (panelRestored && savedPlace && savedPlace.fields) {
    restoreFields(document, savedPlace.fields);
    consumeAdminPlaceFields();
  }
  if (adminPlaceWasBoot && savedPlace && typeof savedPlace.scrollY === 'number') {
    window.scrollTo(0, savedPlace.scrollY);
  }
}

// ---------- ambassadors ----------
// Ambassadors sign in with their own passcode, separate from Admin: the
// tab sits in the header for everyone to see, the sign-in picks a flagged
// ambassador and checks the ambassador passcode only. An ambassador token
// never grants Admin access (separate cookie/table), and vice versa.
const AMBASSADOR_DUTIES = [
  'Teaching new players',
  'Hosting clinics',
  'Managing paddle racks or court flow',
  'Promoting programs on the court or online',
];

async function renderAmbassadors() {
  clearInterval(refreshTimer);
  const me = await api('/api/ambassador/me').catch(() => ({ ambassador: false }));
  if (!me.ambassador) {
    const list = await api('/api/ambassador/list').catch(() => ({ ambassadors: [] }));
    const ambassadors = list.ambassadors || [];
    app.innerHTML = `
      <div class="admin-watermark" aria-hidden="true"></div>
      <div class="admin-view">
      <h1>Ambassadors</h1>
      <p class="muted">Ambassadors only — pick your name and enter your passcode.</p>
      <div class="card">
        ${ambassadors.length ? `
        <label>Sign in as</label>
        <select id="loginAmb">${ambassadors.map((a) => `<option value="${a.person_id}">${esc(a.name)}</option>`).join('')}</select>
        <label>Ambassador passcode</label>
        <input type="password" id="ambPasscode" autocomplete="current-password" placeholder="Passcode">
        <div class="btnrow"><button class="btn" id="ambLoginBtn">Sign in</button></div>
        <p class="fineprint" id="ambLoginErr"></p>
        <p class="fineprint">Each ambassador has their own passcode. Forgot yours? Ask an admin to set a new one for you.</p>`
        : '<p class="muted">No ambassadors are flagged yet — an admin flags one in Admin → Members → Edit.</p>'}
      </div></div>`;
    const loginBtn = document.getElementById('ambLoginBtn');
    if (loginBtn) {
      loginBtn.onclick = async () => {
        const personId = +document.getElementById('loginAmb').value;
        const passcode = document.getElementById('ambPasscode').value;
        try {
          const out = await post('/api/ambassador/login', { personId, passcode });
          toast(`Signed in as ${out.name || 'Ambassador'}.`);
          renderAmbassadors();
        } catch (e) {
          document.getElementById('ambLoginErr').textContent = e.message;
        }
      };
      document.getElementById('ambPasscode').addEventListener('keydown', (e) => {
        if (e.key === 'Enter') loginBtn.click();
      });
    }
    return;
  }

  const appUrl = `${location.origin}/#/`;
  const joinUrl = `${location.origin}/how-joining-works.html`;
  app.innerHTML = `
    <div class="admin-watermark" aria-hidden="true"></div>
    <div class="admin-view">
    <p class="mission-head">Our mission is to promote the development and growth of pickleball within and around our surrounding communities.</p>
    <h1>Ambassadors</h1>
    <p class="muted">Signed in as <strong>${esc(me.name || 'Ambassador')}</strong></p>
    <div class="btnrow"><button class="btn secondary small" id="ambLogoutBtn">Sign out</button></div>
    <div class="card">
      <h2>Who you are</h2>
      <p><strong>${esc(me.name || 'Ambassador')}</strong>${me.duprRating != null ? ` · ${me.selfRated ? `Self-rated ${me.duprRating}` : `DUPR ${me.duprRating}`}` : ''}</p>
    </div>
    <div class="card">
      <h2>The Pickleball Ambassador helps expand the game by teaching, sharing expertise, providing feedback, and fostering community engagement, all while championing innovation and the love of Pickleball.</h2>
      <ul>${AMBASSADOR_DUTIES.map((d) => `<li>${esc(d)}</li>`).join('')}</ul>
    </div>
    <div class="card">
      <h2>Who you've brought in</h2>
      <p class="muted">Nobody yet — invite tracking isn't built yet.</p>
    </div>
    <div class="card">
      <h2>Your invite tools</h2>
      <p>Share the app with someone new — they join MPA from here.</p>
      <div class="btnrow"><button class="btn secondary small" id="ambCopyApp">Copy app link</button></div>
      <p class="fineprint">${esc(appUrl)}</p>
      <div class="btnrow"><button class="btn secondary small" id="ambCopyJoin">Copy how-joining link</button></div>
      <p class="fineprint">${esc(joinUrl)}</p>
      <p class="fineprint" id="ambCopyMsg"></p>
    </div></div>`;
  document.getElementById('ambLogoutBtn').onclick = async () => {
    await post('/api/ambassador/logout', {});
    renderAmbassadors();
  };
  const copyText = async (text, label) => {
    const msg = document.getElementById('ambCopyMsg');
    try {
      await navigator.clipboard.writeText(text);
      msg.textContent = `${label} copied.`;
    } catch {
      msg.textContent = `Copy didn't work — long-press the link above to copy it.`;
    }
  };
  document.getElementById('ambCopyApp').onclick = () => copyText(appUrl, 'App link');
  document.getElementById('ambCopyJoin').onclick = () => copyText(joinUrl, 'How-joining link');
}

function section(key, title, desc, innerHtml, badgeHtml = '', extraClass = '') {
  const open = !!adminSections[key];
  return `<div class="admin-section sec-${key}${extraClass ? ` ${extraClass}` : ''}">
    <button class="head" data-sec="${key}">
      <span><span class="t">${title}</span><br><span class="d">${desc}</span></span>
      ${badgeHtml}<span class="chev">${open ? '▾' : '▸'}</span>
    </button>
    ${open ? `<div class="body">${innerHtml}</div>` : ''}
  </div>`;
}

// ---------- admin activity tabs ----------
// The activity list is long and mostly one name, so each name gets its
// own tab: click it and it drops down to show that person's sign-ins.
// "All" is first and open by default. Names come from the fetched
// entries — never hardcoded — so a new admin gets a tab the moment they
// sign in.
// Extracted by scripts/test-admin-activity-filter.js — keep the markers.
function activityNames(entries) {
  const names = new Set();
  for (const e of entries || []) names.add(e.name || 'Admin');
  return [...names].sort((a, b) => a.localeCompare(b));
}
function activityFilter(entries, name) {
  if (!name) return entries || [];
  return (entries || []).filter((e) => (e.name || 'Admin') === name);
}
function activityCountLabel(entries, name) {
  const shown = activityFilter(entries, name).length;
  const who = name || 'All';
  return `${who} — ${shown} sign-in${shown === 1 ? '' : 's'}`;
}
// ---------- /admin activity tabs ----------

// Which Admin activity tab is open, and the last entries fetched from
// /api/admin/activity. Module state so the choice survives Admin
// re-renders and the 30-second refreshes within the page session;
// never persisted. '' = the All tab open (the default), a name = that
// person's tab open, null = every tab collapsed.
let activityOpenTab = '';
let lastActivityEntries = [];

// One tab per name — "All" first, then each distinct name, alphabetical.
// A tab header shows the name and its count, e.g. "All (34)" or
// "Alan Cortez (12)". Only the open tab shows its rows beneath it
// (accordion: opening one closes the others); the open name's full
// count label sits in the header's title. A selected name that is no
// longer in the entries falls back to All.
function activitySectionHtml(entries, openName) {
  const list = entries || [];
  const names = activityNames(list);
  const open = openName === null ? null : (openName && names.includes(openName) ? openName : '');
  const tabs = [{ name: '', label: 'All' }].concat(names.map((n) => ({ name: n, label: n })));
  return tabs.map((t) => {
    const isOpen = open === t.name;
    const count = activityFilter(list, t.name).length;
    return `<div class="activity-tab${isOpen ? ' open' : ''}">
      <button class="head" data-act-name="${esc(t.name)}" title="${esc(activityCountLabel(list, t.name))}"><span class="t">${esc(t.label)} (${count})</span><span class="chev">${isOpen ? '▾' : '▸'}</span></button>
      ${isOpen ? `<div class="body">${activityRowsHtml(activityFilter(list, t.name))}</div>` : ''}
    </div>`;
  }).join('');
}

// Re-render the activity section content from the last fetched entries,
// keeping the open tab. Used by the tab clicks and by the 30-second
// refresh.
function renderActivitySection() {
  const wrap = document.getElementById('admin-activity');
  if (!wrap) return;
  wrap.innerHTML = activitySectionHtml(lastActivityEntries, activityOpenTab);
  wireActivityTabs();
}

function wireActivityTabs() {
  document.querySelectorAll('#admin-activity .activity-tab > button.head').forEach((b) => {
    b.onclick = () => {
      const name = b.dataset.actName || '';
      activityOpenTab = activityOpenTab === name ? null : name;
      renderActivitySection();
    };
  });
}

// One row per admin activity entry: "{Name} signed in · {date/time}".
// The table only holds sign-ins in this build; any future action label
// renders as-is instead of "signed in".
function activityRowsHtml(entries) {
  if (!entries || !entries.length) return '<p class="muted">No admin sign-ins yet.</p>';
  return entries.map((e) => `
    <div class="person-row"><span class="who"><span class="nm">${esc(e.name || 'Admin')}</span>
      <div class="fp">${e.action === 'sign-in' ? 'signed in' : esc(e.action)} · ${esc(fmtActivityTime(e.created_at))}</div></span></div>`).join('');
}

// ---------- Registrations waiting badge ----------
// A red warning triangle on the Registrations section header when sign-ups
// are waiting for Alan — status 'pending' or 'confirmed' (signed up but
// not yet added to the roster). 'added' rows never count: they are
// already on the roster. Count 0 renders no badge at all, so a clear
// list shows a plain header.
// Extracted by scripts/test-registrations-badge.js — keep the markers.
function waitingRegistrations(registrations) {
  return (registrations || []).filter((r) => r.status === 'pending' || r.status === 'confirmed');
}
function regsBadgeHtml(registrations) {
  const n = waitingRegistrations(registrations).length;
  if (!n) return '';
  return `<span class="regs-badge" id="regs-waiting-badge" title="${n} sign-up${n === 1 ? '' : 's'} waiting — confirm or add them to the league">⚠ ${n} waiting</span>`;
}
// ---------- /Registrations waiting badge ----------

// ---------- League threshold — over-cap waiters ----------
// When a league is full, its pending/confirmed registrations move to the
// Members section: they are filtered out of the Registrations list and
// surface on the member rows instead, with a "⚠ N waiting" badge on the
// Members header. The rows stay in the database — the move is a display
// filter, recomputed live from roster count vs max_players, so a waiter
// moves back to Registrations the moment a spot opens. A waiter whose
// person is not a member stays in Registrations: the Members-page add
// needs a member record, so there is nowhere on Members to decide them.
// Extracted by scripts/test-registration-stripes.js — keep the markers.
function isMemberPerson(reg, members) {
  return (members || []).some((m) =>
    (reg.person_id != null && m.person_id != null && reg.person_id === m.person_id) ||
    String(reg.name || '').toLowerCase() === String(m.name || '').toLowerCase());
}
function visibleRegistrations(registrations, leagueFull, members) {
  return (registrations || []).filter((r) => {
    if (!leagueFull || (r.status !== 'pending' && r.status !== 'confirmed')) return true;
    return !isMemberPerson(r, members);
  });
}
function overCapWaitingRegs(waitingRegs) {
  return (waitingRegs || []).filter((r) => r.league_full);
}
function waitingLeagueNamesForMember(member, movedRegs) {
  const names = [];
  for (const r of movedRegs || []) {
    if (!isMemberPerson(r, [member])) continue;
    if (r.league_name && !names.includes(r.league_name)) names.push(r.league_name);
  }
  return names;
}
function waitingMemberCount(members, movedRegs) {
  return (members || []).filter((m) => waitingLeagueNamesForMember(m, movedRegs).length > 0).length;
}
function membersBadgeHtml(n) {
  if (!n) return '';
  return `<span class="regs-badge" id="members-waiting-badge" title="${n} member${n === 1 ? '' : 's'} waiting past a full league — open their Edit form to add them to a league">⚠ ${n} waiting</span>`;
}
// Stripe classes for the three Admin sections, from one place so the
// render and the 30-second tick agree. Registration (green): red-white
// when registration is closed OR the roster is over its limit — the
// frame is the over-limit warning now that closing is Alan's choice
// only (registration never closes itself, Alan 2026-12-03). Plain
// otherwise. Registrations (pink): red-white when open and someone
// waits there, yellow-white when closed (the badge still shows anyone
// waiting there), plain when open and nobody waits. Members: red-white
// when over-cap people wait there.
function adminStripeClasses({ registrationOpen, regsVisibleWaiting, membersWaiting, overLimit }) {
  return {
    registration: (!registrationOpen || overLimit) ? 'stripe-red' : '',
    registrations: !registrationOpen ? 'stripe-yellow' : (regsVisibleWaiting > 0 ? 'stripe-red' : ''),
    members: membersWaiting > 0 ? 'stripe-red' : '',
  };
}
function updateMembersBadge(n) {
  const head = document.querySelector('.admin-section.sec-members > button.head');
  if (!head) return;
  const html = membersBadgeHtml(n);
  const badge = document.getElementById('members-waiting-badge');
  if (badge) {
    if (html) badge.outerHTML = html;
    else badge.remove();
  } else if (html) {
    const chev = head.querySelector('.chev');
    if (chev) chev.insertAdjacentHTML('beforebegin', html);
    else head.insertAdjacentHTML('beforeend', html);
  }
}
function setSectionStripe(key, stripeClass) {
  const sec = document.querySelector(`.admin-section.sec-${key}`);
  if (!sec) return;
  sec.classList.remove('stripe-red', 'stripe-yellow');
  if (stripeClass) sec.classList.add(stripeClass);
}
// Keep the three alert states fresh while Alan sits on the Admin page:
// the Registrations + Members badges and the stripe frames on the
// Registration / Registrations / Members sections. Badge- and class-only
// patches — never a body re-render, so scroll and open sections stay put.
function updateAdminAlertStates({ registrations, roster, waiting, members, league, leagueDetail }) {
  const full = !!league && (roster || []).length >= (league.max_players || 36);
  const visibleRegs = visibleRegistrations(registrations, full, members);
  updateRegsBadge(visibleRegs);
  const moved = overCapWaitingRegs(waiting);
  const nWaiting = waitingMemberCount(members, moved);
  updateMembersBadge(nWaiting);
  const stripes = adminStripeClasses({
    registrationOpen: leagueDetail ? leagueDetail.registrationOpen : true,
    regsVisibleWaiting: waitingRegistrations(visibleRegs).length,
    membersWaiting: nWaiting,
    overLimit: !!league && (roster || []).length > (league.max_players || 36),
  });
  setSectionStripe('registration', stripes.registration);
  setSectionStripe('registrations', stripes.registrations);
  setSectionStripe('members', stripes.members);
  // Total counts on the section headers — same data, same tick, so the
  // numbers never go stale while Alan sits on the page.
  updateTotalBadge('registrations', 'regs-total-badge', regsTotalBadgeHtml((registrations || []).length));
  updateTotalBadge('players', 'players-total-badge', playersTotalBadgeHtml((roster || []).length));
  updateTotalBadge('members', 'members-total-badge', membersTotalBadgeHtml((members || []).length));
}
// ---------- /League threshold — over-cap waiters ----------

// ---------- Admin alerts — new-member / new-sign-up badges ----------
// Alan asked (2026-12-04) for a visible tell when something new lands:
// a red dot with a count on the header ADMIN tab, an "N new" badge on
// the Members and Round Robin section headers, and a NEW tag on the new
// rows themselves. The numbers come from GET /api/admin/alerts
// (server/lib/alerts.js): new members since the Members section was
// last opened, sign-ups waiting in Registrations, members waiting past
// a full league, and new Round Robin sign-ups since that section was
// last opened. The "new" counts clear only when Alan OPENS the section
// (POST /api/admin/alerts/seen) — never on page load while it is still
// collapsed. The waiting badges keep clearing by action, as before.
// Totals (Members → all members, Players → roster, Registrations → all
// sign-ups for the league) come from data the Admin page already
// fetches — they are not part of the alerts payload.
// Extracted by scripts/test-admin-alerts.js — keep the markers.
function newBadgeHtml(n, id, title) {
  if (!n) return '';
  return `<span class="new-badge" id="${id}" title="${title}">● ${n} new</span>`;
}
function membersNewBadgeHtml(n) {
  return newBadgeHtml(n, 'members-new-badge', `${n} new member${n === 1 ? '' : 's'} joined — open the Members section to see them`);
}
function rrNewBadgeHtml(n) {
  return newBadgeHtml(n, 'rr-new-badge', `${n} new Round Robin sign-up${n === 1 ? '' : 's'} — open the Round Robin section`);
}
// Total-count badges: there whenever the count is above zero, next to
// the waiting/new badges. Same "0 renders nothing" rule as the waiting
// badges — an empty section shows its empty-state text in the body.
function totalBadgeHtml(n, id, label) {
  if (!n) return '';
  return `<span class="total-badge" id="${id}">${n} ${label}</span>`;
}
function membersTotalBadgeHtml(n) { return totalBadgeHtml(n, 'members-total-badge', n === 1 ? 'member' : 'members'); }
function playersTotalBadgeHtml(n) { return totalBadgeHtml(n, 'players-total-badge', n === 1 ? 'player' : 'players'); }
function regsTotalBadgeHtml(n) { return totalBadgeHtml(n, 'regs-total-badge', n === 1 ? 'sign-up' : 'sign-ups'); }
// The red dot's number: the sum of everything new/waiting for Alan.
function alertTotal(a) {
  if (!a) return 0;
  return (a.newMembers || 0) + (a.regsWaiting || 0) + (a.membersWaiting || 0) + (a.rrNew || 0);
}
// Row-tag rules. The Round Robin rows use the same "unseen" set the badge
// counts come from (created after the section's seen marker). The MEMBER
// rows do NOT — they use a rolling 24-hour window instead. The seen
// marker is cleared the moment Alan opens the Members section, which used
// to erase the highlight from the very row he opened the section to find
// (Patti Merdian, joined 2026-12-04 14:21, showed "nothing" — Alan,
// 2026-12-04). A member who joined in the last 24 hours stays highlighted
// (green row + NEW tag) no matter how often the section is opened; the
// badge count still comes from the marker and still clears on open.
function isNewMemberRow(member) {
  if (!member || !member.joined_at) return false;
  return Date.now() - new Date(member.joined_at).getTime() < 24 * 60 * 60 * 1000;
}
function isNewRrRow(row, rrSeenAt) {
  if (!row || !rrSeenAt || !row.created_at) return false;
  if (new Date(row.created_at).getTime() <= new Date(rrSeenAt).getTime()) return false;
  // Teams joined through the app carry person1_id; hand-added name-only
  // teams keep it NULL and are Alan's own doing, never "new". Solos and
  // rotating players always carry person_id (only self-join creates
  // them with a person attached).
  if ('person1_id' in row) return row.person1_id != null;
  return row.person_id != null;
}
function newTagHtml() {
  return ` <span class="new-tag">NEW</span>`;
}
// Red dot on the header ADMIN tab — count only, zero removes it. Never
// shown to non-admin viewers: callers only call this after confirming
// Admin sign-in, and the link itself is hidden for everyone else.
function updateAdminDot(total) {
  const link = document.getElementById('adminLink');
  if (!link) return;
  const old = document.getElementById('adminAlertDot');
  if (old) old.remove();
  if (link.hidden || !total) return;
  link.insertAdjacentHTML('beforeend', `<span class="admin-dot" id="adminAlertDot" title="${total} new thing${total === 1 ? '' : 's'} for Admin — open the Admin page to see">${total}</span>`);
}
// Badge-only patches for the "N new" badges — same pattern as
// updateMembersBadge: replace in place, remove when clear, insert before
// the chevron when it appears. No body re-render.
function updateMembersNewBadge(n) {
  const head = document.querySelector('.admin-section.sec-members > button.head');
  if (!head) return;
  const html = membersNewBadgeHtml(n);
  const badge = document.getElementById('members-new-badge');
  if (badge) {
    if (html) badge.outerHTML = html;
    else badge.remove();
  } else if (html) {
    const chev = head.querySelector('.chev');
    if (chev) chev.insertAdjacentHTML('beforebegin', html);
    else head.insertAdjacentHTML('beforeend', html);
  }
}
function updateRrNewBadge(n) {
  const head = document.querySelector('.admin-section.sec-roundrobin > button.head');
  if (!head) return;
  const html = rrNewBadgeHtml(n);
  const badge = document.getElementById('rr-new-badge');
  if (badge) {
    if (html) badge.outerHTML = html;
    else badge.remove();
  } else if (html) {
    const chev = head.querySelector('.chev');
    if (chev) chev.insertAdjacentHTML('beforebegin', html);
    else head.insertAdjacentHTML('beforeend', html);
  }
}
// Generic badge-only patch for the total-count badges.
function updateTotalBadge(secKey, badgeId, html) {
  const head = document.querySelector(`.admin-section.sec-${secKey} > button.head`);
  if (!head) return;
  const badge = document.getElementById(badgeId);
  if (badge) {
    if (html) badge.outerHTML = html;
    else badge.remove();
  } else if (html) {
    const chev = head.querySelector('.chev');
    if (chev) chev.insertAdjacentHTML('beforebegin', html);
    else head.insertAdjacentHTML('beforeend', html);
  }
}
// One call to refresh the dot and both "N new" badges from an alerts
// payload. Totals ride on updateAdminAlertStates (it already has the
// underlying arrays); this handles only the alerts payload.
function updateAdminAlertBadges(a) {
  updateAdminDot(alertTotal(a));
  updateMembersNewBadge(a ? a.newMembers || 0 : 0);
  updateRrNewBadge(a ? a.rrNew || 0 : 0);
}
// ---------- /Admin alerts — new-member / new-sign-up badges ----------

// Update just the Registrations header badge from freshly fetched
// registrations — no body re-render, so scroll position, open sections,
// and anything typed on the page are untouched. If the header is not
// in the DOM (Admin page not rendered) there is nothing to update.
function updateRegsBadge(registrations) {
  const head = document.querySelector('.admin-section.sec-registrations > button.head');
  if (!head) return;
  const html = regsBadgeHtml(registrations);
  const badge = document.getElementById('regs-waiting-badge');
  if (badge) {
    if (html) badge.outerHTML = html;
    else badge.remove();
  } else if (html) {
    const chev = head.querySelector('.chev');
    if (chev) chev.insertAdjacentHTML('beforebegin', html);
    else head.insertAdjacentHTML('beforeend', html);
  }
}

// Re-render just the Admin body after a Registrations action, keeping the
// page where it is: renderAdmin() rebuilds the whole page and throws the
// scroll back to the top, so a click in Registrations landed Alan at the
// top of the page every time.
async function refreshAdminBody(leagues, league, me) {
  const y = window.scrollY;
  await renderAdminBody(leagues, league, me);
  window.scrollTo(0, y);
}

// ---------- Admin panels — one open at a time ----------
// Only one Admin panel is open at a time: a member Edit form, the Add
// member form, or a player Starting rank card. The member Edit form and
// the rank card use fixed IDs (me-leagues, me-history, me-first, ... and
// ps-rank), so two open panels would share those IDs and the second
// panel's fetches (document.getElementById) would update the first
// panel's elements, leaving the second stuck on "Loading…" forever
// (Alan, 2026-12-04: Patti's form was already open when he opened
// Juan's and John's, and both stayed on loading). Opening any panel
// closes the other two, and clicking the same button again closes its
// own panel (Alan, 2026-12-04). The Admin section headers toggle
// separately via adminSections and are untouched by this.
// Extracted by scripts/test-member-edit-form.js — keep the markers.
function closeOtherAdminPanels(exceptSlot) {
  document.querySelectorAll('.edit-slot[id^="mem-edit-"]').forEach((el) => {
    if (el !== exceptSlot) { el.innerHTML = ''; if (el.dataset) delete el.dataset.opening; }
  });
  document.querySelectorAll('.edit-slot[id^="p-edit-"]').forEach((el) => {
    if (el !== exceptSlot) { el.innerHTML = ''; if (el.dataset) delete el.dataset.opening; }
  });
  const addSlot = document.getElementById('mem-add-slot');
  if (addSlot && addSlot !== exceptSlot) addSlot.innerHTML = '';
}
// A click on a panel button toggles: when the panel is already open
// (content in the slot) or an open is still loading (opening marker),
// the click closes it instead — no fetch, no re-render. Returns true
// when the click closed something, false when the panel should open.
function panelToggleClose(slot) {
  if (slot.innerHTML) { slot.innerHTML = ''; clearSavedAdminPanel(); return true; }
  if (slot.dataset && slot.dataset.opening) { delete slot.dataset.opening; clearSavedAdminPanel(); return true; }
  return false;
}
// ---------- /Admin panels — one open at a time ----------

async function renderAdminBody(leagues, league, me) {
  const body = document.getElementById('adminBody');

  // ---- logo color for the current league (follows the league, no picker) ----
  let logoHtml = '';
  if (league) {
    logoHtml = `<div class="card"><strong>Logo color for ${esc(league.name)}:</strong> ${esc(colorForLeague(league))} — the logo color follows the league: Advanced blue, Intermediate/Advanced green, Women's pink, Elite dark gray, 50+ red, Open purple, anything else black and yellow.</div>`;
  }

  // ---- create a league (with per-week date editing) ----
  const createHtml = `
    <div class="rr-create-card">
      <h3>CREATE A LEAGUE <span class="rr-admin-badge">ADMIN</span></h3>
    <label>League Name</label><input type="text" id="cl-name" placeholder="e.g. Advanced 2026">
    <div class="field-row">
      <div><label>Type</label><select id="cl-type">
        <option>Intermediate</option><option>Intermediate/Advanced</option><option selected>Advanced</option><option>Elite</option><option>Women's</option><option>Open</option>
      </select></div>
      <div><label>Skill</label><select id="cl-skill">
        <option>2.5-2.99</option><option>3.0-3.49</option><option selected>3.5-4.49</option><option>5.0-ABOVE</option><option>50+</option><option>Open</option>
      </select></div>
    </div>
    <div class="field-row">
      <div><label>Format</label><select id="cl-format">
        <option selected>Coed Doubles</option><option>Women's Doubles</option><option>Men's Doubles</option>
      </select></div>
      <div><label>Logo color</label><p class="fineprint">Set by the league — Advanced blue, Intermediate/Advanced green, Women's pink, Elite dark gray, 50+ red, Open purple, anything else black and yellow.</p></div>
    </div>
    <div class="field-row">
      <div><label>Day</label><select id="cl-day">
        <option>Monday</option><option>Tuesday</option><option>Wednesday</option><option>Thursday</option><option>Friday</option><option selected>Saturday</option><option>Sunday</option>
      </select></div>
      <div><label>Time</label><select id="cl-time">
        <option>08:30</option><option>09:00</option><option>17:00</option><option selected>18:30</option><option>19:00</option>
      </select><p class="fineprint">YMCA, 601 26th Ave SE, Moultrie, GA 31768</p></div>
    </div>
    <div class="field-row">
      <div><label>Season start</label><input type="date" id="cl-start"></div>
      <div><label>Season stop</label><input type="date" id="cl-stop"></div>
    </div>
    <div class="field-row">
      <div><label>Season</label><select id="cl-season"><option value="">Not set</option><option>Winter 2026</option><option>Spring 2027</option><option>Summer 2027</option><option>Fall 2027</option></select></div>
      <div><label>Max players</label><input type="number" id="cl-max" value="36" min="4" max="36"><p class="fineprint">Max 36 players, max 6 courts.</p></div>
    </div>
    <div class="field-row">
      <div><label>Contact phone</label><input type="tel" id="cl-phone" placeholder="e.g. (229) 555-0100"><p class="fineprint">Shown on the Contact League tab — the number players will see. Leave blank for email only.</p></div>
      <div><label>Registration closes</label><input type="date" id="cl-reg-close"><p class="fineprint">Optional. Registration closes at the end of this day, or when the league fills — after that no one is let in until the next league. Leave blank for no date close.</p></div>
    </div>
    <div class="field-row">
      <div><label>Game days</label><select id="cl-date-mode">
        <option value="weekly" selected>Same day every week</option>
        <option value="pick">Pick each day</option>
      </select><p class="fineprint">Same day: pick the day above and generate 8 weekly dates. Pick each day: choose how many game days, then pick each date — the days can be different weekdays.</p></div>
      <div id="cl-pick-count-wrap" style="display:none"><label>How many game days?</label><input type="number" id="cl-pick-count" value="5" min="2" max="8"><p class="fineprint">2–8 game days. The rest of the season fills in automatically, weekly from your last pick.</p></div>
    </div>
    <div class="btnrow"><button class="btn secondary small" id="cl-gen-dates">Generate the 8 weekly dates</button></div>
    <div id="cl-dates"><p class="fineprint">Pick the start date and day above, then generate the 8 weekly game days. Each week's date can be edited — move a week that falls on a holiday or during school vacation.</p></div>
    <div class="btnrow"><button class="btn" id="cl-create">Create league</button></div>
    <p class="fineprint" id="cl-err"></p>
    </div>
    <h3>Edit an existing league</h3>
    <label>League</label><select id="el-league">${leagues.map((l) => `<option value="${l.id}" ${league && l.id === league.id ? 'selected' : ''}>${esc(l.name)}</option>`).join('')}</select>
    <label>League Name</label><input type="text" id="el-name">
    <div class="field-row">
      <div><label>Type</label><select id="el-type">
        <option>Intermediate</option><option>Intermediate/Advanced</option><option>Advanced</option><option>Elite</option><option>Women's</option><option>Open</option>
      </select></div>
      <div><label>Skill</label><select id="el-skill">
        <option>2.5-2.99</option><option>3.0-3.49</option><option>3.5-4.49</option><option>5.0-ABOVE</option><option>50+</option><option>Open</option>
      </select></div>
    </div>
    <div class="field-row">
      <div><label>Format</label><select id="el-format">
        <option>Coed Doubles</option><option>Women's Doubles</option><option>Men's Doubles</option>
      </select></div>
      <div><label>Season</label><select id="el-season"><option value="">Not set</option><option>Winter 2026</option><option>Spring 2027</option><option>Summer 2027</option><option>Fall 2027</option></select></div>
    </div>
    <div class="field-row">
      <div><label>Day</label><select id="el-day">
        <option>Monday</option><option>Tuesday</option><option>Wednesday</option><option>Thursday</option><option>Friday</option><option>Saturday</option><option>Sunday</option>
      </select></div>
      <div><label>Time</label><select id="el-time">
        <option>08:30</option><option>09:00</option><option>17:00</option><option>18:30</option><option>19:00</option>
      </select></div>
    </div>
    <div class="field-row">
      <div><label>Season start</label><input type="date" id="el-start"></div>
      <div><label>Season stop</label><input type="date" id="el-stop"></div>
    </div>
    <div class="field-row">
      <div><label>Max players</label><input type="number" id="el-max" value="36" min="4" max="36"><p class="fineprint">Max 36 players, max 6 courts.</p></div>
      <div><label>Game days</label><select id="el-date-mode">
        <option value="weekly" selected>Same day every week</option>
        <option value="pick">Pick each day</option>
      </select><p class="fineprint">Same day: pick the day above and generate 8 weekly dates. Pick each day: choose how many game days, then pick each date — the days can be different weekdays.</p></div>
    </div>
    <div class="field-row">
      <div><label>Contact phone</label><input type="tel" id="el-phone" placeholder="e.g. (229) 555-0100"><p class="fineprint">Shown on the Contact League tab — the number players will see. Leave blank for email only.</p></div>
      <div><label>Registration closes</label><input type="date" id="el-reg-close"><p class="fineprint">Optional. Registration closes at the end of this day, or when the league fills — after that the roster is locked. To reopen a closed league, extend or clear this date (and raise Max players if it filled).</p></div>
    </div>
    <div id="el-pick-count-wrap" style="display:none"><label>How many game days?</label><input type="number" id="el-pick-count" value="5" min="2" max="8"><p class="fineprint">2–8 game days. The rest of the season fills in automatically, weekly from your last pick.</p></div>
    <div class="btnrow"><button class="btn secondary small" id="el-gen-dates">Generate the 8 weekly dates</button></div>
    <div id="el-dates"><p class="fineprint">Pick the start date and day above, then generate the 8 weekly game days. Each week's date can be edited — move a week that falls on a holiday or during school vacation.</p></div>
    <p class="fineprint">Changing the time moves the start time of upcoming game days (same dates) so the opt-in deadline follows the new time. Game-day dates can be changed here before play starts; once a night is played or scored, move a single day under Game day tools instead.</p>
    <div class="btnrow"><button class="btn" id="el-save">Save league changes</button></div>
    <p class="fineprint" id="el-err"></p>`;

  // ---- per-league data for the sections below ----
  let regHtml = '<p class="muted">Pick a league above.</p>';
  let regsHtml = '<p class="muted">Pick a league above.</p>';
  let regsWaiting = [];
  let membersHtml = '<p class="muted">Pick a league above.</p>';
  let playersHtml = '<p class="muted">Pick a league above.</p>';
  let penaltiesHtml = '<p class="muted">Pick a league above.</p>';
  let toolsHtml = '<p class="muted">Pick a league above.</p>';
  // Hoisted so the section assembly and the add handlers below can see
  // them: the fetches happen inside the `if (league)` block, but the
  // Registrations full-state banner and the roster-add confirms need
  // the roster count, the registrations, and the league detail outside
  // that block. Defaults are the no-league state.
  let l = null;
  let registrations = [];
  let roster = [];
  let leagueFull = false;
  let membersWaitingN = 0;

  // Members are not tied to a league — the directory lists every free
  // member with Edit/Remove whether or not a league exists. (With no
  // leagues live this used to read "Pick a league above.")
  const { members } = await api('/api/admin/members');
  // Over-cap waiters: pending/confirmed sign-ups for full leagues live
  // on the Members tab, not in Registrations — fetched once here so the
  // rows can carry their "Waiting for …" tag and the header its badge.
  let waitingRegs = [];
  try { ({ waiting: waitingRegs } = await api('/api/admin/registrations/waiting')); } catch { waitingRegs = []; }
  const movedRegs = overCapWaitingRegs(waitingRegs);
  membersWaitingN = waitingMemberCount(members, movedRegs);
  // Admin alerts: the "N new" badges, the row NEW tags, and the header
  // dot all read from this one fetch. A failed fetch leaves every count
  // at zero, so no badge lights up by mistake.
  let alerts = { newMembers: 0, regsWaiting: 0, membersWaiting: 0, rrNew: 0, total: 0, membersSeenAt: null, rrSeenAt: null };
  try { alerts = await api('/api/admin/alerts'); } catch { /* alerts stay zeroed */ }
  membersHtml = members.map((m) => {
    const wl = waitingLeagueNamesForMember(m, movedRegs);
    const waitingTag = wl.length ? ` <span class="waiting-tag">Waiting for ${esc(wl.join(', '))}</span>` : '';
    const isNew = isNewMemberRow(m);
    const newTag = isNew ? newTagHtml() : '';
    return `
    <div class="person-row${isNew ? ' is-new' : ''}" data-mid="${m.id}"><span class="who"><span class="nm${m.is_admin ? ' admin-name' : ''}">${esc(m.name)}${newTag}${phoneTypeQuickHtml(m.id, m.phone_type)}${m.is_admin ? ' <span class="admin-badge">ADMIN</span>' : ''}${m.is_ambassador ? ' <span class="amb-badge">AMBASSADOR</span>' : ''}${waitingTag}</span>
      <div class="fp">${m.self_rated ? `Self-rated ${m.dupr_rating ?? ''}` : `DUPR ${esc(m.dupr_id || '—')} · ${m.dupr_rating ?? ''}`}${m.leagues && m.leagues.length ? ` · Leagues: ${m.leagues.map(esc).join(', ')}` : ''}</div>
      <div class="fp">${esc(m.email || '')}${m.email && m.phone ? ' · ' : ''}${esc(fmtPhone(m.phone))} · joined ${fmtDateShort(m.joined_at)}${m.updated_at ? ` · updated ${fmtDateShort(m.updated_at)}` : ''}${m.rating_changes ? ` · ${m.rating_changes} rating change${m.rating_changes === 1 ? '' : 's'}` : ''}</div></span>
      <span class="rowbtns">
        <button class="btn secondary small" data-mem-edit="${m.id}">Edit</button>
        <button class="btn secondary small" data-mem-del="${m.id}">Remove</button>
      </span></div>
    <div class="edit-slot" id="mem-edit-${m.id}"></div>`;
  }).join('') || '<p class="muted">No free members yet.</p>';
  if (membersWaitingN > 0) {
    membersHtml = `<p class="league-full-note"><strong>⚠ ${membersWaitingN} member${membersWaitingN === 1 ? '' : 's'} waiting past a full league — open their Edit form to add them to a league.</strong></p>` + membersHtml;
  }

  // Admin add-member: Alan can add a member by hand (a walk-in) instead
  // of the person signing themself up — same record as Become a Member.
  membersHtml = `<div class="btnrow"><button class="btn" id="mem-add-btn">Add member</button></div><div id="mem-add-slot"></div>` + membersHtml;

  // ---- admin passcodes (each admin signs in with their own) ----
  const { admins: passcodeAdmins } = await api('/api/admin/passcodes');
  const passcodesHtml = `
    <p class="fineprint">Each admin signs in with their own passcode. Alan's master passcode (the one set in the server) always works for him too. Only the scrambled form of a passcode is ever stored — nobody can look one up. Forgot yours? Another admin sets a new one for you here.</p>
    ${passcodeAdmins.map((a) => `
    <div class="person-row"><span class="who"><span class="nm">${esc(a.name)}</span>
      <div class="fp">${a.has_passcode ? 'Passcode set' : 'No passcode set yet'}</div></span>
      <span class="rowbtns">
        <input type="password" id="pc-${a.person_id}" placeholder="New passcode" autocomplete="new-password" style="width:140px">
        <button class="btn secondary small" data-pc-set="${a.person_id}">${a.has_passcode ? 'Change' : 'Set'}</button>
        ${a.has_passcode ? `<button class="btn secondary small" data-pc-del="${a.person_id}">Remove</button>` : ''}
      </span></div>`).join('') || '<p class="muted">No admins flagged yet.</p>'}
    <p class="fineprint" id="pc-msg"></p>`;

  // ---- ambassador passcodes (Admin sets each ambassador's own passcode) ----
  const { ambassadors: passcodeAmbassadors } = await api('/api/ambassador/passcodes');
  const ambPasscodesHtml = `
    <p class="fineprint">Each ambassador signs in on the Ambassadors tab with their own passcode. Only the scrambled form of a passcode is ever stored — nobody can look one up. Forgot yours? An admin sets a new one for you here.</p>
    ${passcodeAmbassadors.map((a) => `
    <div class="person-row"><span class="who"><span class="nm">${esc(a.name)}</span>
      <div class="fp">${a.has_passcode ? 'Passcode set' : 'No passcode set yet'}</div></span>
      <span class="rowbtns">
        <input type="password" id="apc-${a.person_id}" placeholder="New passcode" autocomplete="new-password" style="width:140px">
        <button class="btn secondary small" data-apc-set="${a.person_id}">${a.has_passcode ? 'Change' : 'Set'}</button>
        ${a.has_passcode ? `<button class="btn secondary small" data-apc-del="${a.person_id}">Remove</button>` : ''}
      </span></div>`).join('') || '<p class="muted">No ambassadors flagged yet.</p>'}
    <p class="fineprint" id="apc-msg"></p>`;

  // ---- admin activity (sign-ins; refreshes every 30 seconds below) ----
  const { activity } = await api('/api/admin/activity');
  lastActivityEntries = activity;
  const activityHtml = `<div id="admin-activity">${activitySectionHtml(activity, activityOpenTab)}</div>`;

  // ---- archive: finished + deleted leagues/nights, inline in this page ----
  // Same data as the Finished page (GET /api/admin/archive). Only fetched
  // while the section is open — the section toggle re-renders this body,
  // so opening it always loads fresh data.
  let archiveHtml = '';
  if (adminSections.archive) {
    try {
      const archiveData = await api('/api/admin/archive');
      archiveHtml = `<div class="fin-dark fin-in-admin">${finListHtml(archiveData.items || [])}</div>`;
    } catch (e) {
      archiveHtml = `<p>${esc(e.message || 'Could not load the archive.')}</p>`;
    }
  }

  // ---- links to send out: join links by league (live) + saved links ----
  // Same fetch pattern as the archive above: only fetched while the
  // section is open, so opening it always loads fresh data. The join
  // links are generated from the leagues list, not stored — a new league
  // gets its row automatically. The saved links come from the database,
  // so they show on all of Alan's devices.
  let linksHtml = '';
  if (adminSections.links) {
    let savedLinks = null;
    try {
      ({ links: savedLinks } = await api('/api/admin/saved-links'));
    } catch (e) {
      linksHtml = `<p>${esc(e.message || 'Could not load the saved links.')}</p>`;
    }
    if (savedLinks) {
      const joinLinks = leagues.filter((l) => !l.deleted_at).map((l) => ({
        label: `Join ${l.name}`, url: `${APP_URL}/#/join/${l.id}`,
      }));
      const groups = groupLinksRows(savedLinks, joinLinks);
      const groupHtml = groups.map((g) => `
        <h3>${esc(g.category)}</h3>
        ${g.rows.map((r) => `<div class="person-row"><span class="who"><span class="nm">${esc(r.label)}</span>
          <div class="fp"><a href="${esc(r.url)}" target="_blank" rel="noopener">${esc(r.url)}</a></div></span>
          <span class="rowbtns"><button class="btn secondary small" data-sl-copy="${esc(r.url)}">Copy</button>
          ${r.savedId ? `<button class="btn secondary small" data-sl-del="${r.savedId}">Delete</button>` : ''}</span></div>`).join('')}`).join('');
      const catOptions = [...new Set(savedLinks.map((s) => (s.category || 'Other').trim() || 'Other'))]
        .map((c) => `<option value="${esc(c)}">`).join('');
      linksHtml = `
        <p class="muted small">Every link you'd send to players, saved in one place. Tap <strong>Copy</strong>, then paste it into a text or email.</p>
        ${groups.length ? groupHtml : '<p class="muted">No links yet — save one below.</p>'}
        <h3>Save a new link</h3>
        <label>Label — what the link is</label><input type="text" id="sl-label" placeholder="e.g. Spring league sign-up page" autocomplete="off">
        <label>Category</label><input type="text" id="sl-cat" list="sl-cats" placeholder="MPA tools" autocomplete="off">
        <datalist id="sl-cats">${catOptions}</datalist>
        <label>Link (URL)</label><input type="text" id="sl-url" placeholder="https://…" autocomplete="off">
        <div class="btnrow"><button class="btn" id="sl-save">Save link</button></div>
        <p class="fineprint" id="sl-msg"></p>
        <p class="fineprint">Admin-only — players never see these links.</p>`;
    }
  }

  if (league) {
    l = await api(`/api/leagues/${league.id}`);
    const adminRegState = registrationStateOf(league, l);
    const switchOpen = l.registrationSwitchOpen !== false;
    regHtml = `
      <p>Registration for <strong>${esc(league.name)}</strong> is currently <strong>${adminRegState.open ? 'Open' : 'Closed'}</strong>. ${esc(registrationStatusLine(adminRegState))}</p>
      <p class="fineprint">Registration closes on its own when the roster fills at ${adminRegState.maxPlayers}${adminRegState.closeDate ? ` or at the end of ${esc(adminRegState.closeDateLabel)}` : ''} — after that the roster is locked and no one can be added by any path. To reopen deliberately: flip this switch open, extend or clear the Registration closes date in Edit league, and raise Max players if it filled. Reopening alone never admits anyone past the max.</p>
      <div class="btnrow"><button class="btn" id="rg-toggle">${switchOpen ? 'Close registration' : 'Open registration'}</button></div>`;

    // Roster first: fullness decides which sign-ups this section shows —
    // when the league is full, waiting sign-ups move to the Members tab.
    ({ roster } = await api(`/api/leagues/${league.id}/roster`));
    leagueFull = roster.length >= (league.max_players || 36);

    ({ registrations } = await api(`/api/admin/leagues/${league.id}/registrations`));
    const visibleRegs = visibleRegistrations(registrations, leagueFull, members);
    regsWaiting = visibleRegs;
    regsHtml = visibleRegs.map((r) => `
      <div class="person-row"><span class="who"><span class="nm">${esc(r.name)}</span>
        <div class="fp">${r.self_rated ? `Self-rated ${r.dupr_rating ?? ''}` : `DUPR ${esc(r.dupr_id || '—')} · ${r.dupr_rating ?? ''}`} · ${r.membership_type === 'member' ? 'YMCA member $20' : 'Non-member $40'} · ${r.status}${r.fee_waived ? ' · <span class="fee-waived">Fee waived</span>' : ''}</div>
        <div class="fp">${esc(r.email || '')}${r.email && r.phone ? ' · ' : ''}${esc(fmtPhone(r.phone))}</div></span>
        <span class="rowbtns">
          ${r.status === 'pending' ? `<button class="btn small" data-reg-confirm="${r.id}">Confirm</button>` : ''}
          ${r.status !== 'added' ? `<button class="btn green small" data-reg-add="${r.id}" ${adminRegState.open ? '' : 'disabled title="Registration closed — roster locked"'}>Add to league</button>` : ''}
          <button class="btn secondary small" data-reg-waive="${r.id}" data-waived="${r.fee_waived ? 1 : 0}">${r.fee_waived ? 'Undo fee waiver' : 'Waive fee'}</button>
          <button class="btn secondary small" data-reg-del="${r.id}">Delete</button>
        </span></div>`).join('') || (registrations.length > visibleRegs.length
      ? '<p class="muted">Sign-ups for this league are waiting on the Members tab — the league is full.</p>'
      : '<p class="muted">No sign-ups for this league yet.</p>');
    if (!adminRegState.open) {
      regsHtml = `<p class="league-full-note"><strong>Registration closed — roster locked. ${esc(registrationStatusLine(adminRegState))} Pending sign-ups cannot be added until you deliberately reopen the league.</strong></p>` + regsHtml;
    }
    regsHtml += `<p class="fineprint">Confirm moves a sign-up to confirmed; "Add to league" puts the person on the roster (carrying any fee waiver with them). Waiving a fee hides the ReClique Pay button for that person. Nothing here charges anyone — payment happens on ReClique.</p>`;
    playersHtml = `
      <label>Add a player</label>
      <input type="text" id="ap-name" placeholder="Full name" autocomplete="off">
      <div id="ap-suggest"></div>
      <div class="field-row">
        <div><label>DUPR ID</label><input type="text" id="ap-dupr"><p class="fineprint">6 letters and numbers, like 7D6WR0.</p></div>
        <div><label>DUPR doubles rating</label><input type="number" step="0.001" id="ap-rating" placeholder="e.g. 3.643"></div>
      </div>
      <label>DUPR profile link (optional)</label><input type="text" id="ap-profile" placeholder="https://…">
      <label>Starting rank (optional)</label><input type="number" min="1" id="ap-startrank" placeholder="e.g. 12">
      <p class="fineprint">Where a brand-new player starts instead of the bottom — their first night they play with players around this rank. Leave blank for the bottom. Only applies until they play their first night.</p>
      <div class="btnrow"><button class="btn" id="ap-add">Add to ${esc(league.name)}</button></div>
      <p class="fineprint" id="ap-err"></p>
      <h3>Roster (${roster.length} of ${league.max_players || '—'})${roster.length >= (league.max_players || Infinity) ? ' — league is full' : ''}</h3>
      ${roster.map((p) => `<div class="person-row"><span class="who"><span class="nm">${esc(p.name)}</span>
        <div class="fp">${p.dupr_id ? `DUPR ${esc(p.dupr_id)} · ${p.dupr_rating ?? ''}` : 'No DUPR on file'}${p.fee_waived ? ' · <span class="fee-waived">Fee waived</span>' : ''}${p.start_rank != null ? ` · Starting rank ${p.start_rank}` : ''}${p.previous_rank_display != null ? ` · Previous rank ${p.previous_rank_display}` : ''}</div></span>
        <span class="rowbtns">
          <button class="btn secondary small" data-p-waive="${p.person_id}" data-waived="${p.fee_waived ? 1 : 0}">${p.fee_waived ? 'Undo fee waiver' : 'Waive fee'}</button>
          <button class="btn secondary small" data-p-edit="${p.person_id}">Edit DUPR</button>
          <button class="btn secondary small" data-p-name="${p.person_id}">Edit name</button>
          <button class="btn secondary small" data-p-startrank="${p.person_id}">Starting rank</button>
          <button class="btn secondary small" data-p-prevrank="${p.person_id}">Previous rank</button>
          <button class="btn secondary small" data-remove="${p.person_id}">Remove</button>
        </span></div>
      <div class="edit-slot" id="p-edit-${p.person_id}"></div>`).join('') || '<p class="muted">No players yet.</p>'}`;

    const { standings } = await api(`/api/leagues/${league.id}/standings`);
    penaltiesHtml = `<p class="fineprint">Miss penalty is automatic: 1st miss free, 2nd miss 2.5 points off E/P Diff%, 3rd 5.0, each further miss +2.5. Only sessions after joining the roster count. The Admin adjustment is on top — extra penalty points for the defined penalties (see Info tab): unsportsmanlike conduct, 2.5 points.</p>` +
      standings.map((s) => `
      <div class="person-row"><span class="who"><span class="nm">${esc(s.name)}</span>
        <div class="fp">Missed ${s.missed} · Miss penalty ${Number(s.missPenalty).toFixed(1)} · Total penalty ${Number(s.penalty).toFixed(1)}</div></span>
        <span class="rowbtns"><label class="fineprint">Admin adjustment</label>
        <input type="number" step="0.5" min="0" class="adj-input" id="adj-${s.person_id}" value="${Number(s.penalty - s.missPenalty).toFixed(1)}">
        <button class="btn small" data-adj-save="${s.person_id}">Save</button></span></div>`).join('') || '<p class="muted">No players yet.</p>';

    const upcomingSessions = l.sessions.filter((s) => s.status !== 'completed' && s.status !== 'cancelled' && !s.cancelled);
    const curSession = l.sessions.find((s) => s.status !== 'completed' && s.status !== 'cancelled' && !s.cancelled) || l.sessions[l.sessions.length - 1];
    // The Game day picker is the shared context for all three tabs — it
    // stays above the tabs. toolsSessionId keeps the pick across
    // re-renders (a re-render used to jump it back to the first
    // uncompleted night).
    const toolsSession = (toolsSessionId && l.sessions.some((s) => s.id === toolsSessionId))
      ? l.sessions.find((s) => s.id === toolsSessionId) : curSession;
    const moveHtml = upcomingSessions.length ? `
      <label>Game day to move</label>
      <select id="gt-move-session">${upcomingSessions.map((s) => `<option value="${s.id}">Week ${s.session_number} — ${fmtDateShort(s.date)}${s.auto_filled ? ' · filled in automatically' : ''}</option>`).join('')}</select>
      <label>New date</label>
      <input type="date" id="gt-move-date">
      <div class="btnrow"><button class="btn" id="gt-move">Move game day</button></div>
      <p class="fineprint" id="gt-move-msg"></p>` : '<p class="muted">No upcoming game days to move.</p>';
    toolsHtml = `
      <label>Game day</label>
      <select id="gt-session">${l.sessions.map((s) => `<option value="${s.id}" ${toolsSession && s.id === toolsSession.id ? 'selected' : ''}>Session ${s.session_number} — ${fmtDateShort(s.starts_at)} (${s.status}${s.auto_filled ? ' · filled in automatically' : ''})</option>`).join('')}</select>
      <p class="fineprint" id="gt-msg"></p>
      <div class="tabs" role="tablist" aria-label="Game day tools">
        <button type="button" data-gt-tab="gameday" class="${toolsTab === 'gameday' ? 'active' : ''}">Game day</button>
        <button type="button" data-gt-tab="courts" class="${toolsTab === 'courts' ? 'active' : ''}">Courts &amp; scores</button>
        <button type="button" data-gt-tab="announce" class="${toolsTab === 'announce' ? 'active' : ''}">Announcement<span class="new-badge">NEW</span></button>
      </div>
      <div id="gt-panel-gameday"${toolsTab === 'gameday' ? '' : ' hidden'}>
        <div class="btnrow">
          <button class="btn green" id="gt-finish">Finish game day</button>
          <button class="btn secondary" id="gt-reopen">Reopen game day</button>
          <button class="btn secondary" id="gt-view">View as Organizer</button>
          <button class="btn secondary" id="gt-alldays">All Game Days</button>
        </div>
        <p class="fineprint">Finish asks "finish anyway?" if games are unscored. Reopen removes the rank snapshot so a finished night can be corrected and finished again.</p>
        <h3>Cancel a night</h3>
        ${toolsSession && (toolsSession.status === 'cancelled' || toolsSession.cancelled) ? `
        <p class="fineprint"><strong>Session ${toolsSession.session_number} is cancelled.</strong> Opt-in is closed and players see the cancelled banner. Restoring reopens opt-in if the deadline has not passed. The announcement banner stays on — turn it off in the Announcement tab when the news is old.</p>
        <div class="btnrow"><button class="btn green" id="gt-restore">Restore this night</button></div>` : `
        <p class="fineprint">Cancelling the picked night closes opt-in right away, turns the cancelled banner on for players, and the night never counts as a miss. You can restore it here.</p>
        <div class="btnrow"><button class="btn" id="gt-cancel" ${toolsSession && toolsSession.status === 'completed' ? 'disabled' : ''}>Cancel this night</button></div>
        ${toolsSession && toolsSession.status === 'completed' ? '<p class="fineprint">A finished night can\'t be cancelled.</p>' : ''}` }
        <h3>Move a game day</h3>
        ${moveHtml}
        <p class="fineprint">Moving a game day shifts that day and every game day after it by the same amount, so the season stays weekly — if a night is rained out, moving it a week pushes the whole rest of the season back a week. Opt-ins do not carry over: the move clears every opt-in on the moved night and on every night that shifts with it, so players opt in again for the new dates.</p>
        <h3>Start time</h3>
        ${toolsSession ? `
        <p class="fineprint">Set this night's start time on its own — the other nights keep theirs. The opt-in deadline moves with it (3 hours before game time).</p>
        <label>Start time for Session ${toolsSession.session_number} — ${fmtDateShort(toolsSession.starts_at)}</label>
        <select id="gt-time" ${toolsSession.status === 'completed' || toolsSession.status === 'cancelled' || toolsSession.cancelled ? 'disabled' : ''}>${timeSelectOptions(timeInputValue(toolsSession.starts_at))}</select>
        <p style="margin:6px 0 0;font-size:18px">That is <strong id="gt-time-readout">${fmtTimeInput(timeInputValue(toolsSession.starts_at))}</strong></p>
        <div class="btnrow"><button class="btn" id="gt-time-set" ${toolsSession.status === 'completed' || toolsSession.status === 'cancelled' || toolsSession.cancelled ? 'disabled' : ''}>Set start time</button></div>
        <p class="fineprint" id="gt-time-msg">${toolsSession.status === 'completed' ? 'A finished night\'s time can\'t change.' : ''}</p>` : '<p class="muted">No game days yet.</p>'}
      </div>
      <div id="gt-panel-courts"${toolsTab === 'courts' ? '' : ' hidden'}>
        <div class="btnrow">
          <button class="btn" id="gt-build">Build / Rebuild schedule</button>
          <button class="btn secondary" id="gt-sheet">Print Court Sheet</button>
        </div>
        <p class="fineprint">Rebuilding keeps scores where the same four players stay together. The Court Sheet prints the check-in sheet — each court with its players and a check-off box by every name, no games or scores — print it before the night.</p>
        <h3>Court sizes</h3>
        <p class="fineprint">Set the courts up by size — type the sizes and the best players fill Court 1 first, then Court 2, and so on. The sizes must add up to the number opted in, and every court needs 4–6 players.</p>
        <label for="gt-sizes">Court sizes</label>
        <input type="text" id="gt-sizes" inputmode="numeric" placeholder="e.g. 5-5-6-6-6" autocomplete="off">
        <p class="fineprint" id="gt-sizes-msg"></p>
        <div id="gt-sizes-preview"></div>
        <div class="btnrow">
          <button class="btn" id="gt-sizes-save" disabled>Save courts &amp; build schedule</button>
          <button class="btn secondary" id="gt-sizes-reset">Reset to auto split</button>
        </div>
      </div>
      <div id="gt-panel-announce"${toolsTab === 'announce' ? '' : ' hidden'}>
        ${announcementToolsHtml(league, toolsSession)}
      </div>`;
  }

  // ---------- Custom message remembered text ----------
  // The Admin → Announce → Custom message box used to forget what Alan
  // typed every time the Admin body re-rendered — coming back from
  // Messages after sending, tab switches, full reloads. The last
  // message text is kept in localStorage, so the box is prefilled with
  // it whenever the card renders. Only the text is remembered — the
  // recipient picks still reset every time, so Alan can't accidentally
  // re-text the same group. Deleting all the text clears the stored
  // value, so the box comes back empty.
  // Extracted by scripts/test-custom-message-remember.js — keep the markers.
  const CM_TEXT_KEY = 'mpa_last_custom_message';
  function loadCustomMessageText() {
    try { return localStorage.getItem(CM_TEXT_KEY) || ''; } catch { return ''; }
  }
  function saveCustomMessageText(text) {
    try {
      if (text && text.trim()) localStorage.setItem(CM_TEXT_KEY, text);
      else localStorage.removeItem(CM_TEXT_KEY);
    } catch {}
  }
  // ---------- /Custom message remembered text ----------

  // ---- custom message: type any text and pick who it goes to ----
  // Who "Just me" is: the signed-in admin, or the one flagged admin
  // when the sign-in is a legacy token with no person id.
  const flaggedAdmins = members.filter((m) => m.is_admin);
  const mePid = (me && me.personId) || (flaggedAdmins.length === 1 ? flaggedAdmins[0].person_id : null);
  const cmMembers = members.filter((m) => m.phone).slice().sort((a, b) => a.name.localeCompare(b.name));
  const cmNoPhone = members.length - cmMembers.length;
  // Picker split by phone type (Alan, 2026-12-10): iPhone members can
  // be texted from his desktop, Android members only from his iPhone,
  // so each group gets its own section with a count and an "All …"
  // button. Each checkbox carries data-group so the per-group buttons
  // can pick exactly that group; the class and value stay the same, so
  // the send/count logic below needs no changes.
  const cmGroups = groupMembersByPhoneType(cmMembers);
  const cmRowHtml = (m, group) => `
      <label style="display:block"><input type="checkbox" class="cm-pick" value="${esc(m.phone)}" data-pid="${m.person_id}" data-group="${group}" data-me="${m.person_id === mePid ? '1' : '0'}"> ${esc(m.name)}${phoneTypeTag(m.phone_type)}${m.person_id === mePid ? ' (you)' : ''} · ${esc(fmtPhone(m.phone))}</label>`;
  const cmGroupHtml = (title, group, list) => list.length ? `
      <p style="margin:8px 0 2px"><strong>${title} (${list.length})</strong></p>${list.map((m) => cmRowHtml(m, group)).join('')}` : '';
  const cmListHtml = cmGroupHtml('iPhone', 'iphone', cmGroups.iphone)
    + cmGroupHtml('Android', 'android', cmGroups.android)
    + cmGroupHtml('No phone type', 'unknown', cmGroups.unknown);

  // ---- announce a league (the drafts) ----
 const announceSectionHtml = `

    <label>Announce</label>
    <label class="radio"><input type="radio" name="an-mode" value="one" checked> One league</label><br>
    <label class="radio"><input type="radio" name="an-mode" value="all"> All open leagues</label><br>
    <label class="radio"><input type="radio" name="an-mode" value="join"> Join MPA</label>
    <label>League</label>
    <select id="an-league">${leagues.map((l) => `<option value="${l.id}" ${league && l.id === league.id ? 'selected' : ''}>${esc(l.name)}</option>`).join('')}</select>
    <div class="btnrow"><button class="btn" id="an-gen">Write the announcement</button></div>
    <label><input type="checkbox" id="an-free"${announceFreeLeague ? ' checked' : ''}> Free league — leave the fee out of this announcement</label>
    <div id="an-out"><p class="fineprint">Picks the league and writes an advertising email and a shorter text version from that league's saved record. Nothing is sent by the app — copy the drafts and send them from your own email or phone.</p></div>
    <div class="card"><h3>Custom message — pick who it goes to</h3>
      <p class="muted small">Type any message and choose who gets it — just yourself to test it, everyone, or pick names. iPhone members can be texted from your desktop; Android members need your iPhone — use All iPhone or All Android to pick one group. Nothing is sent by the app; it opens your Messages app with the message filled in and only the people you picked.</p>
      <label>Message</label>
      <textarea id="cm-text" rows="4" style="width:100%" placeholder="Type your message here">${esc(loadCustomMessageText())}</textarea>
      <label>Who gets it</label>
      <div class="btnrow">
        <button class="btn secondary small" id="cm-just-me" type="button">Just me</button>
        <button class="btn secondary small" id="cm-everyone" type="button">Everyone</button>
        <button class="btn secondary small" id="cm-clear" type="button">Clear</button>
        <button class="btn secondary small" id="cm-all-iphone" type="button">All iPhone</button>
        <button class="btn secondary small" id="cm-all-android" type="button">All Android</button>
      </div>
      <div id="cm-list" style="max-height:220px;overflow-y:auto">${cmListHtml}</div>
      ${cmNoPhone ? `<p class="fineprint">${cmNoPhone} member${cmNoPhone === 1 ? '' : 's'} ${cmNoPhone === 1 ? 'has' : 'have'} no phone on file and ${cmNoPhone === 1 ? 'is' : 'are'} not listed.</p>` : ''}
      <p class="fineprint" id="cm-count">0 picked</p>
      <div class="btnrow"><button class="btn" id="cm-send" type="button">Send by text</button></div>
      <p class="fineprint" id="cm-msg"></p>
    </div>`;

  // ---- create a round robin night (the preview's Step 1 card) ----
  const rrCreateHtml = `
    <div class="rr-create-card">
      <h3>STEP 1 — YOU CREATE THE NIGHT <span class="rr-admin-badge">ADMIN</span></h3>
      <p>Same as creating a night today, plus one new thing: a Publish button. Until you publish, members don't see it. Try switching between Free play and Money Ball — watch the member card change.</p>
      <label>Night name</label><input type="text" id="rrc-name" placeholder="e.g. Monday Money Ball" style="width:100%">
      <div class="field-row">
        <div><label>Date</label><input type="date" id="rrc-date"><p class="fineprint" id="rrc-date-label"></p></div>
        <div><label>Start time</label><input type="time" id="rrc-time" value="18:30"><p class="fineprint">YMCA, 601 26th Ave SE, Moultrie, GA 31768</p></div>
      </div>
      <div class="field-row">
        <div><label>Kind of night</label>
          <div class="level-pick" id="rrc-kind">
            <button type="button" data-kind="money" class="picked">Money Ball</button>
            <button type="button" data-kind="charity">Free play</button>
          </div>
          <p class="fineprint" id="rrc-kind-note">Money Ball is the default $10 a person.</p></div>
        <div id="rrc-fee-wrap"><label>Entry fee per person</label><input type="text" inputmode="decimal" id="rrc-fee" value="10" style="width:80px"><p class="fineprint">Pot grows with every player who joins.</p></div>
      </div>
      <div class="field-row">
        <div><label>Format</label>
          <div class="level-pick" id="rrc-format">
            <button type="button" data-format="fixed" class="picked">Fixed teams</button>
            <button type="button" data-format="rotating">Rotating partners</button>
          </div>
          <p class="fineprint" id="rrc-format-note">Fixed teams stay together all night — every team plays every other team once.</p></div>
        <div id="rrc-winner-wrap" hidden><label>Winner decided by</label>
          <select id="rrc-winner">${ROT_WINNER_RULES.map((r) => `<option value="${r.id}">${esc(r.label)} — ${esc(r.desc)}</option>`).join('')}</select>
          <p class="fineprint">Each player carries their own points — the winner is the top player, not the top team.</p></div>
      </div>
      <div class="field-row">
        <div><label>Scoring</label>
          <div class="level-pick" id="rrc-scoring">
            <button type="button" data-scoring="sideout" class="picked">Side-out</button>
            <button type="button" data-scoring="rally">Rally scoring</button>
          </div>
          <p class="fineprint" id="rrc-scoring-note">Traditional — only the serving side scores. Games to 11, win by 1.</p></div>
        <div id="rrc-target-wrap" hidden><label>Game target</label>
          <select id="rrc-target"><option value="15" selected>15 points</option><option value="21">21 points</option></select>
          <p class="fineprint">A point on every rally — win by 2.</p></div>
      </div>
      <div class="field-row" id="rrc-rot-row" hidden>
        <div><label>Max players</label><select id="rrc-max-players">${Array.from({ length: 23 }, (_, i) => i + 2).map((n) => `<option value="${n}"${n === 12 ? ' selected' : ''}>${n} players</option>`).join('')}</select><p class="fineprint" id="rrc-rot-note">Partners rotate every round — 5 rounds, games to 11.</p></div>
        <div><label>Main player + rotators</label><p class="fineprint">Pick them on the night page once players join — the main player rotates partners, the others take turns partnering the main.</p></div>
      </div>
      <div class="field-row">
        <div id="rrc-max-teams-wrap"><label>Max teams</label><select id="rrc-max">${Array.from({ length: 23 }, (_, i) => i + 2).map((n) => `<option value="${n}"${n === 6 ? ' selected' : ''}>${n} teams · ${Math.ceil(n / 2)} courts</option>`).join('')}</select><p class="fineprint">Signups close on their own when it fills.</p></div>
        <div><label>Signups close</label><select id="rrc-close"><option value="day-3h">Day of play, 3:30 PM</option><option value="fill">When it fills</option></select><p class="fineprint">You can also close them early by hand.</p></div>
      </div>
      <p id="rrc-payout-wrap"><label>Payout</label><select id="rrc-payout">${RR_PAYOUTS.map((p) => `<option value="${p.id}">${esc(p.label)}</option>`).join('')}</select></p>
      <div class="rr-publish-row"><button class="btn rr-publish-btn" id="rrc-publish">Published ✓ — tap to unpublish</button><span class="rr-publish-note" id="rrc-publish-note">Published — members can see this night and join.</span></div>
      <div class="btnrow"><button class="btn" id="rrc-create">Create night</button></div>
      <p class="fineprint" id="rrc-err"></p>
    </div>`;

  // ---- create a bracket night (same card shape as round robin) ----
  // A bracket only decides 1st, 2nd and 3rd, so the 4-place payout split
  // is not offered here — there is no 4th-place team to pay.
  const brCreateHtml = `
    <div class="rr-create-card">
      <h3>STEP 1 — YOU CREATE THE BRACKET NIGHT <span class="rr-admin-badge">ADMIN</span></h3>
      <p>A one-off double-elimination night: teams are seeded by combined doubles rating, the lowest seeds play first, losers drop to a second bracket — lose twice and you're out. The winners-bracket champion meets the losers-bracket champion in the grand final.</p>
      <label>Night name</label><input type="text" id="brc-name" placeholder="e.g. Friday Bracket Night" style="width:100%">
      <div class="field-row">
        <div><label>Date</label><input type="date" id="brc-date"><p class="fineprint" id="brc-date-label"></p></div>
        <div><label>Start time</label><input type="time" id="brc-time" value="18:30"><p class="fineprint">YMCA, 601 26th Ave SE, Moultrie, GA 31768</p></div>
      </div>
      <div class="field-row">
        <div><label>Kind of night</label>
          <div class="level-pick" id="brc-kind">
            <button type="button" data-kind="money" class="picked">Money Ball</button>
            <button type="button" data-kind="charity">Free play</button>
          </div>
          <p class="fineprint" id="brc-kind-note">Money Ball is the default $10 a person.</p></div>
        <div id="brc-fee-wrap"><label>Entry fee per person</label><input type="text" inputmode="decimal" id="brc-fee" value="10" style="width:80px"><p class="fineprint">Pot grows with every player who joins.</p></div>
      </div>
      <div class="field-row">
        <div><label>Teams</label><select id="brc-max">${[4, 6, 8, 10, 12, 16].map((n) => `<option value="${n}"${n === 12 ? ' selected' : ''}>${n} teams</option>`).join('')}</select><p class="fineprint">The bracket only comes in these sizes. Signups close on their own when it fills.</p></div>
        <div><label>Signups close</label><select id="brc-close"><option value="day-3h">Day of play, 3:30 PM</option><option value="fill">When it fills</option></select><p class="fineprint">You can also close them early by hand.</p></div>
      </div>
      <p id="brc-payout-wrap"><label>Payout</label><select id="brc-payout">${RR_PAYOUTS.filter((p) => p.id !== 'top-four-40-30-20-10').map((p) => `<option value="${p.id}">${esc(p.label)}</option>`).join('')}</select></p>
      <div class="rr-publish-row"><button class="btn rr-publish-btn" id="brc-publish">Published ✓ — tap to unpublish</button><span class="rr-publish-note" id="brc-publish-note">Published — members can see this night and join.</span></div>
      <div class="btnrow"><button class="btn" id="brc-create">Create night</button></div>
      <p class="fineprint" id="brc-err"></p>
    </div>`;

  // ---- delete a league (wipe it clean) ----
  const deleteHtml = `
    <label>League</label><select id="dl-league">${leagues.map((l) => `<option value="${l.id}">${esc(l.name)}</option>`).join('')}</select>
    <p class="fineprint">Deletes the league and everything in it — players, game days, matches, standings, and sign-ups. Free MPA members are NOT deleted. This cannot be undone.</p>
    <div class="btnrow"><button class="btn secondary small" id="dl-delete">Delete league</button></div>
    <p class="fineprint" id="dl-msg"></p>`;

  // League threshold — full state: the note says which (a reopened-
  // while-full league still turns new sign-ups away — the join flow's
  // full check is the backstop — so the note says so instead of
  // claiming it closed). The striped frames follow adminStripeClasses():
  // Registration goes red-white when closed OR the roster is over its
  // limit, Registrations goes red-white when open and someone waits
  // there (yellow-white when closed), Members goes red-white when
  // over-cap people wait there.
  if (leagueFull) {
    regsHtml = `<p class="league-full-note"><strong>League is full (${roster.length}/${league.max_players}) — registration closed, roster locked. No one can be added until the next league (or raise Max players in Edit league to deliberately reopen).</strong></p>` + regsHtml;
  }
  const stripes = adminStripeClasses({
    registrationOpen: l ? l.registrationOpen : true,
    regsVisibleWaiting: waitingRegistrations(regsWaiting).length,
    membersWaiting: membersWaitingN,
    overLimit: league ? roster.length > (league.max_players || 36) : false,
  });

  body.innerHTML = logoHtml +
    section('create', 'Create a league', 'Make a new league, or edit an existing one: name, type, skill, format, day, time, and season dates.', createHtml) +
    section('announce', 'Announce this league', 'Writes the email and text announcement for a league, with copy buttons.', announceSectionHtml) +
    section('links', 'Links to send out', 'Links to send to players — join links by league, plus saved links. Admin-only.', linksHtml) +
    section('registration', 'Registration', 'Open or close league sign-ups.', regHtml, '', stripes.registration) +
    section('registrations', 'Registrations', 'People who signed up: confirm them, waive a fee, or add them to a league.', regsHtml, regsBadgeHtml(regsWaiting) + regsTotalBadgeHtml(registrations.length), stripes.registrations) +
    section('players', 'Players', 'The league roster: add, edit, or remove players.', playersHtml, playersTotalBadgeHtml(roster.length)) +
    section('members', 'Members', 'Free MPA member directory, with DUPR ratings and an Edit button per member.', membersHtml, membersBadgeHtml(membersWaitingN) + membersNewBadgeHtml(alerts.newMembers) + membersTotalBadgeHtml(members.length), stripes.members) +
    section('tools', 'Game day tools', 'Finish a game day, build the schedule, print the court sheet, move a game day, and set a banner for the next night.', toolsHtml) +
    section('penalties', 'Standings penalties', 'Miss penalties and Admin adjustments per player.', penaltiesHtml) +
    section('roundrobin', 'Round Robin', 'Create a one-off round robin night — members join themselves once it is published.', rrCreateHtml, rrNewBadgeHtml(alerts.rrNew)) +
    section('bracket', 'Bracket', 'Create a one-off double-elimination bracket night — members join themselves once it is published.', brCreateHtml) +
    section('passcodes', 'Admin passcodes', 'Each admin signs in with their own passcode — set one, change one, or remove one.', passcodesHtml) +
    section('ambpasscodes', 'Ambassador passcodes', 'Each ambassador signs in with their own passcode — set one, change one, or remove one.', ambPasscodesHtml) +
    section('activity', 'Admin activity', 'Who signed in, and when. Refreshes every 30 seconds while you are on this page.', activityHtml) +
    section('delete', 'Delete a league', 'Wipe a league clean: players, game days, matches, and sign-ups go with it. Members stay.', deleteHtml) +
    section('archive', 'Archive', 'Finished leagues and nights — and deleted ones — live here. Restore one, or delete it forever.', archiveHtml);


  body.querySelectorAll('.admin-section > button.head').forEach((b) => {
    b.onclick = async () => {
      const k = b.dataset.sec;
      const opening = !adminSections[k];
      adminSections[k] = opening;
      // Closing a section closes any panel inside it — forget that panel
      // so a later return doesn't pop the section (and its form) back
      // open. Otherwise the place is saved as-is.
      const curPlace = readAdminPlace();
      const closingPanel = !opening && curPlace && curPlace.panel && adminPanelSection(curPlace.panel.kind) === k;
      saveAdminPlace(closingPanel ? { panel: null, fields: null } : undefined);
      // Opening the Members / Round Robin section means Alan has seen
      // what's new there — clear that section's "N new" badge via the
      // server-side seen marker. Await it so the re-render below reads
      // the cleared counts instead of racing the marker and re-lighting
      // the badge. Closing a section marks nothing, and opening any
      // other section leaves the markers alone.
      if (opening && (k === 'members' || k === 'roundrobin')) {
        try { await post('/api/admin/alerts/seen', { kind: k === 'members' ? 'members' : 'rr' }); } catch { /* marking seen is best-effort */ }
      }
      renderAdminBody(leagues, league, me);
    };
  });

  // ---- admin activity: the name tabs drop down to one person's sign-ins ----
  wireActivityTabs();

  // ---- archive actions: Restore / Delete forever re-render this page ----
  wireFinBar(() => renderAdminBody(leagues, league, me));

  // ---- admin passcodes: set/change and remove ----
  document.querySelectorAll('[data-pc-set]').forEach((b) => {
    b.onclick = async () => {
      const pid = +b.dataset.pcSet;
      const input = document.getElementById(`pc-${pid}`);
      const msg = document.getElementById('pc-msg');
      const passcode = input.value;
      if (passcode.length < 4) { msg.textContent = 'Passcode must be at least 4 characters.'; return; }
      try {
        await post('/api/admin/passcodes', { personId: pid, passcode });
        toast('Passcode saved.');
        renderAdmin();
      } catch (e) { msg.textContent = e.message; }
    };
  });
  document.querySelectorAll('[data-pc-del]').forEach((b) => {
    b.onclick = async () => {
      const pid = +b.dataset.pcDel;
      const msg = document.getElementById('pc-msg');
      if (!confirm('Remove this admin’s passcode? They won’t be able to sign in until a new one is set.')) return;
      try {
        await api(`/api/admin/passcodes/${pid}`, { method: 'DELETE' });
        toast('Passcode removed.');
        renderAdmin();
      } catch (e) { msg.textContent = e.message; }
    };
  });

  // ---- ambassador passcodes: set/change and remove ----
  document.querySelectorAll('[data-apc-set]').forEach((b) => {
    b.onclick = async () => {
      const pid = +b.dataset.apcSet;
      const input = document.getElementById(`apc-${pid}`);
      const msg = document.getElementById('apc-msg');
      const passcode = input.value;
      if (passcode.length < 4) { msg.textContent = 'Passcode must be at least 4 characters.'; return; }
      try {
        await post('/api/ambassador/passcodes', { personId: pid, passcode });
        toast('Passcode saved.');
        renderAdmin();
      } catch (e) { msg.textContent = e.message; }
    };
  });
  document.querySelectorAll('[data-apc-del]').forEach((b) => {
    b.onclick = async () => {
      const pid = +b.dataset.apcDel;
      const msg = document.getElementById('apc-msg');
      if (!confirm('Remove this ambassador’s passcode? They won’t be able to sign in until a new one is set.')) return;
      try {
        await api(`/api/ambassador/passcodes/${pid}`, { method: 'DELETE' });
        toast('Passcode removed.');
        renderAdmin();
      } catch (e) { msg.textContent = e.message; }
    };
  });

  // ---- delete a league ----
  const dlBtn = document.getElementById('dl-delete');
  if (dlBtn) {
    dlBtn.onclick = async () => {
      const sel = document.getElementById('dl-league');
      const lid = +sel.value;
      const name = sel.selectedOptions[0]?.textContent || 'this league';
      const msg = document.getElementById('dl-msg');
      if (!confirm(`Delete ${name} and everything in it — players, game days, matches, standings, and sign-ups? Members are NOT deleted. This cannot be undone.`)) return;
      try {
        const out = await api(`/api/admin/leagues/${lid}`, { method: 'DELETE' });
        msg.textContent = `Deleted ${out.deleted.name}.`;
        toast(`Deleted ${out.deleted.name}.`);
        adminLeagueId = null;
        renderAdmin();
      } catch (e) { msg.textContent = e.message; }
    };
  }

  // ---- create a round robin night ----
  const rrcCreateBtn = document.getElementById('rrc-create');
  if (rrcCreateBtn) {
    let rrcKind = 'money';
    let rrcFormat = 'fixed';
    let rrcScoring = 'sideout';
    let rrcPublished = true;
    const rrcDate = document.getElementById('rrc-date');
    const rrcDateLabel = document.getElementById('rrc-date-label');
    const rrcTime = document.getElementById('rrc-time');
    const rrcClose = document.getElementById('rrc-close');
    const rrcFeeWrap = document.getElementById('rrc-fee-wrap');
    const rrcPayoutWrap = document.getElementById('rrc-payout-wrap');
    const rrcKindNote = document.getElementById('rrc-kind-note');
    const rrcFormatNote = document.getElementById('rrc-format-note');
    const rrcWinnerWrap = document.getElementById('rrc-winner-wrap');
    const rrcRotRow = document.getElementById('rrc-rot-row');
    const rrcMaxTeamsWrap = document.getElementById('rrc-max-teams-wrap');
    const rrcPublishBtn = document.getElementById('rrc-publish');
    const rrcPublishNote = document.getElementById('rrc-publish-note');
    const rrcScoringNote = document.getElementById('rrc-scoring-note');
    const rrcTargetWrap = document.getElementById('rrc-target-wrap');
    const rrcTarget = document.getElementById('rrc-target');
    const rrcRotNote = document.getElementById('rrc-rot-note');
    const rrcSyncDate = () => {
      if (rrcDateLabel) {
        rrcDateLabel.textContent = rrcDate.value
          ? asLocalDate(rrcDate.value).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })
          : '';
      }
    };
    const rrcSyncClose = () => {
      const opt = rrcClose ? rrcClose.querySelector('option[value="day-3h"]') : null;
      if (opt) {
        const [h, m] = (rrcTime.value || '18:30').split(':').map(Number);
        const close = `${String((h - 3 + 24) % 24).padStart(2, '0')}:${String(m || 0).padStart(2, '0')}`;
        opt.textContent = `Day of play, ${fmtClock(close)}`;
      }
    };
    const rrcSyncPublish = () => {
      rrcPublishBtn.textContent = rrcPublished ? 'Published ✓ — tap to unpublish' : 'Not published — tap to publish';
      rrcPublishNote.textContent = rrcPublished
        ? 'Published — members can see this night and join.'
        : "Not published — members won't see this night until you publish it.";
      rrcPublishNote.classList.toggle('off', !rrcPublished);
    };
    if (rrcDate) rrcDate.onchange = rrcSyncDate;
    if (rrcTime) rrcTime.onchange = rrcSyncClose;
    rrcSyncClose();
    document.querySelectorAll('#rrc-kind button').forEach((b) => {
      b.onclick = () => {
        // Rotating nights are always free play — the server rejects
        // kind=money on them, so don't let the picker get there.
        if (rrcFormat === 'rotating') { toast('Rotating nights are always free play.'); return; }
        rrcKind = b.dataset.kind;
        document.querySelectorAll('#rrc-kind button').forEach((x) => x.classList.toggle('picked', x === b));
        const money = rrcKind === 'money';
        if (rrcFeeWrap) rrcFeeWrap.hidden = !money;
        if (rrcPayoutWrap) rrcPayoutWrap.hidden = !money;
        if (rrcKindNote) rrcKindNote.textContent = money ? 'Money Ball is the default $10 a person.' : 'Free play — no entry fee, no payouts. The Leaders card shows the top 3 teams instead.';
      };
    });
    // Format switch: rotating shows the winner-rule and max-players
    // pickers, hides the fixed-team cap, and forces free play.
    const rrcSyncFormat = () => {
      const rotating = rrcFormat === 'rotating';
      if (rrcWinnerWrap) rrcWinnerWrap.hidden = !rotating;
      if (rrcRotRow) rrcRotRow.hidden = !rotating;
      if (rrcMaxTeamsWrap) rrcMaxTeamsWrap.hidden = rotating;
      if (rrcFormatNote) rrcFormatNote.textContent = rotating ? 'Partners change every round — each player carries their own points, and the winner is the top player.' : 'Fixed teams stay together all night — every team plays every other team once.';
      if (rotating) {
        rrcKind = 'charity';
        document.querySelectorAll('#rrc-kind button').forEach((x) => x.classList.toggle('picked', x.dataset.kind === 'charity'));
        if (rrcFeeWrap) rrcFeeWrap.hidden = true;
        if (rrcPayoutWrap) rrcPayoutWrap.hidden = true;
        if (rrcKindNote) rrcKindNote.textContent = 'Rotating nights are always free play — no entry fee, no payouts.';
      } else {
        document.querySelectorAll('#rrc-kind button').forEach((x) => x.classList.toggle('picked', x.dataset.kind === rrcKind));
        const money = rrcKind === 'money';
        if (rrcFeeWrap) rrcFeeWrap.hidden = !money;
        if (rrcPayoutWrap) rrcPayoutWrap.hidden = !money;
        if (rrcKindNote) rrcKindNote.textContent = money ? 'Money Ball is the default $10 a person.' : 'Free play — no entry fee, no payouts. The Leaders card shows the top 3 teams instead.';
      }
    };
    document.querySelectorAll('#rrc-format button').forEach((b) => {
      b.onclick = () => {
        rrcFormat = b.dataset.format;
        document.querySelectorAll('#rrc-format button').forEach((x) => x.classList.toggle('picked', x === b));
        rrcSyncFormat();
      };
    });
    // Scoring switch: rally shows the 15/21 target picker; side-out is
    // fixed at 11. The rotating fine print follows the target.
    const rrcSyncScoring = () => {
      const rally = rrcScoring === 'rally';
      const target = rrcTarget ? +rrcTarget.value || 15 : 15;
      if (rrcTargetWrap) rrcTargetWrap.hidden = !rally;
      if (rrcScoringNote) rrcScoringNote.textContent = rally
        ? 'A point on every rally — one server per team. Games win by 2.'
        : 'Traditional — only the serving side scores. Games to 11, win by 1.';
      if (rrcRotNote) rrcRotNote.textContent = rally
        ? `Partners rotate every round — 5 rounds, games to ${target}, win by 2.`
        : 'Partners rotate every round — 5 rounds, games to 11.';
    };
    document.querySelectorAll('#rrc-scoring button').forEach((b) => {
      b.onclick = () => {
        rrcScoring = b.dataset.scoring;
        document.querySelectorAll('#rrc-scoring button').forEach((x) => x.classList.toggle('picked', x === b));
        rrcSyncScoring();
      };
    });
    if (rrcTarget) rrcTarget.onchange = rrcSyncScoring;
    if (rrcPublishBtn) rrcPublishBtn.onclick = () => { rrcPublished = !rrcPublished; rrcSyncPublish(); };
    rrcCreateBtn.onclick = async () => {
      const err = document.getElementById('rrc-err');
      const name = document.getElementById('rrc-name').value.trim();
      const date = rrcDate.value;
      if (!name) { err.textContent = 'Give the night a name.'; return; }
      if (!date) { err.textContent = 'Pick a date.'; return; }
      const body = {
        name,
        event_date: date,
        kind: rrcKind,
        start_time: rrcTime.value || '18:30',
        max_teams: +document.getElementById('rrc-max').value || 6,
        signup_close: rrcClose.value,
        published: rrcPublished,
        format: rrcFormat,
        scoring: rrcScoring,
      };
      if (rrcScoring === 'rally') {
        body.game_target = rrcTarget ? +rrcTarget.value || 15 : 15;
      }
      if (rrcFormat === 'rotating') {
        body.winner_rule = document.getElementById('rrc-winner').value;
        body.max_players = +document.getElementById('rrc-max-players').value || 12;
      }
      if (rrcKind === 'money') {
        const fee = parseFloat(document.getElementById('rrc-fee').value);
        if (Number.isNaN(fee) || fee < 0) { err.textContent = 'Entry fee must be $0 or more.'; return; }
        body.fee_cents = Math.round(fee * 100);
        body.payout = document.getElementById('rrc-payout').value;
      }
      try {
        const { event } = await post('/api/admin/round-robin/events', body);
        toast('Night created.');
        location.hash = `#/roundrobin/${event.id}`;
      } catch (e) { err.textContent = e.message; }
    };
  }

  // ---- create a bracket night ----
  const brcCreateBtn = document.getElementById('brc-create');
  if (brcCreateBtn) {
    let brcKind = 'money';
    let brcPublished = true;
    const brcDate = document.getElementById('brc-date');
    const brcDateLabel = document.getElementById('brc-date-label');
    const brcTime = document.getElementById('brc-time');
    const brcClose = document.getElementById('brc-close');
    const brcFeeWrap = document.getElementById('brc-fee-wrap');
    const brcPayoutWrap = document.getElementById('brc-payout-wrap');
    const brcKindNote = document.getElementById('brc-kind-note');
    const brcPublishBtn = document.getElementById('brc-publish');
    const brcPublishNote = document.getElementById('brc-publish-note');
    const brcSyncDate = () => {
      if (brcDateLabel) {
        brcDateLabel.textContent = brcDate.value
          ? asLocalDate(brcDate.value).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })
          : '';
      }
    };
    const brcSyncClose = () => {
      const opt = brcClose ? brcClose.querySelector('option[value="day-3h"]') : null;
      if (opt) {
        const [h, m] = (brcTime.value || '18:30').split(':').map(Number);
        const close = `${String((h - 3 + 24) % 24).padStart(2, '0')}:${String(m || 0).padStart(2, '0')}`;
        opt.textContent = `Day of play, ${fmtClock(close)}`;
      }
    };
    const brcSyncPublish = () => {
      brcPublishBtn.textContent = brcPublished ? 'Published ✓ — tap to unpublish' : 'Not published — tap to publish';
      brcPublishNote.textContent = brcPublished
        ? 'Published — members can see this night and join.'
        : "Not published — members won't see this night until you publish it.";
      brcPublishNote.classList.toggle('off', !brcPublished);
    };
    if (brcDate) brcDate.onchange = brcSyncDate;
    if (brcTime) brcTime.onchange = brcSyncClose;
    brcSyncClose();
    document.querySelectorAll('#brc-kind button').forEach((b) => {
      b.onclick = () => {
        brcKind = b.dataset.kind;
        document.querySelectorAll('#brc-kind button').forEach((x) => x.classList.toggle('picked', x === b));
        const money = brcKind === 'money';
        if (brcFeeWrap) brcFeeWrap.hidden = !money;
        if (brcPayoutWrap) brcPayoutWrap.hidden = !money;
        if (brcKindNote) brcKindNote.textContent = money ? 'Money Ball is the default $10 a person.' : 'Free play — no entry fee, no payouts. The Winners card shows the top 3 once the night is finished.';
      };
    });
    if (brcPublishBtn) brcPublishBtn.onclick = () => { brcPublished = !brcPublished; brcSyncPublish(); };
    brcCreateBtn.onclick = async () => {
      const err = document.getElementById('brc-err');
      const name = document.getElementById('brc-name').value.trim();
      const date = brcDate.value;
      if (!name) { err.textContent = 'Give the night a name.'; return; }
      if (!date) { err.textContent = 'Pick a date.'; return; }
      const body = {
        name,
        event_date: date,
        kind: brcKind,
        start_time: brcTime.value || '18:30',
        max_teams: +document.getElementById('brc-max').value || 12,
        signup_close: brcClose.value,
        published: brcPublished,
      };
      if (brcKind === 'money') {
        const fee = parseFloat(document.getElementById('brc-fee').value);
        if (Number.isNaN(fee) || fee < 0) { err.textContent = 'Entry fee must be $0 or more.'; return; }
        body.fee_cents = Math.round(fee * 100);
        body.payout = document.getElementById('brc-payout').value;
      }
      try {
        const { event } = await post('/api/admin/bracket/events', body);
        toast('Night created.');
        location.hash = `#/bracket/${event.id}`;
      } catch (e) { err.textContent = e.message; }
    };
  }

  // ---- create a league ----
  const genBtn = document.getElementById('cl-gen-dates');
  if (genBtn) {
    genBtn.onclick = () => {
      const start = document.getElementById('cl-start').value;
      const day = document.getElementById('cl-day').value;
      if (!start) { toast('Pick the season start date first.'); return; }
      const dates = weeklyGameDates(start, day);
      document.getElementById('cl-dates').innerHTML =
        `<p class="fineprint">The 8 weekly game days — edit any week (a holiday or school vacation) before creating the league.</p>` +
        dates.map((dt, i) => `<label>Week ${i + 1}</label><input type="date" id="cl-date-${i}" class="cl-date" value="${dt}">`).join('');
    };
  }
  // ---- create-a-league date mode: same day weekly vs pick each day ----
  const modeSel = document.getElementById('cl-date-mode');
  const datesBox = document.getElementById('cl-dates');
  const countWrap = document.getElementById('cl-pick-count-wrap');
  const countInput = document.getElementById('cl-pick-count');
  const pickCount = () => clPickCount(countInput && countInput.value);
  const pickDates = () => [...datesBox.querySelectorAll('.cl-date')].map((i) => i.value);
  // In pick mode the season start/stop follow the dates: first picked date
  // to the last date of the padded 8.
  const syncPickSeason = () => {
    if (!modeSel || modeSel.value !== 'pick') return;
    const full = padGameDates(pickDates());
    const startEl = document.getElementById('cl-start');
    const stopEl = document.getElementById('cl-stop');
    if (startEl && full.length) startEl.value = full[0];
    if (stopEl && full.length) stopEl.value = full[full.length - 1];
  };
  const renderPickDates = () => {
    datesBox.innerHTML = clPickDatesHtml(pickCount(), pickDates());
    syncPickSeason();
  };
  if (modeSel && datesBox) {
    const weeklyHtml = datesBox.innerHTML;
    modeSel.onchange = () => {
      if (modeSel.value === 'pick') {
        if (genBtn) genBtn.style.display = 'none';
        if (countWrap) countWrap.style.display = '';
        renderPickDates();
      } else {
        if (genBtn) genBtn.style.display = '';
        if (countWrap) countWrap.style.display = 'none';
        datesBox.innerHTML = weeklyHtml;
      }
    };
    if (countInput) countInput.onchange = () => { if (modeSel.value === 'pick') renderPickDates(); };
    // Keep the season start/stop following the picked dates, without
    // re-rendering the inputs being typed in.
    const refreshAuto = () => {
      if (modeSel.value !== 'pick') return;
      syncPickSeason();
    };
    datesBox.addEventListener('input', refreshAuto);
    datesBox.addEventListener('change', refreshAuto);
  }
  const createBtn = document.getElementById('cl-create');
  if (createBtn) {
    createBtn.onclick = async () => {
      const err = document.getElementById('cl-err');
      try {
        const modeEl = document.getElementById('cl-date-mode');
        const mode = modeEl ? modeEl.value : 'weekly';
        const dateInputs = [...document.querySelectorAll('.cl-date')].map((i) => i.value).filter(Boolean);
        let gameDates = dateInputs;
        let pickedCount = 8;
        let startDate = document.getElementById('cl-start').value;
        let stopDate = document.getElementById('cl-stop').value;
        if (mode === 'pick') {
          const countEl = document.getElementById('cl-pick-count');
          const pickErr = clPickError(mode, clPickCount(countEl && countEl.value), dateInputs.length);
          if (pickErr) { err.textContent = pickErr; return; }
          pickedCount = clPickCount(countEl && countEl.value);
          // Pad the picked days to a full 8-date season, weekly from the
          // last pick; the server still needs exactly 8 dates.
          gameDates = padGameDates(dateInputs);
          startDate = gameDates[0];
          stopDate = gameDates[gameDates.length - 1];
        }
        const payload = {
          name: document.getElementById('cl-name').value.trim(),
          type: document.getElementById('cl-type').value,
          skill: document.getElementById('cl-skill').value,
          format: document.getElementById('cl-format').value,
          day: document.getElementById('cl-day').value,
          time: document.getElementById('cl-time').value,
          season: document.getElementById('cl-season').value,
          startDate,
          stopDate,
          maxPlayers: +document.getElementById('cl-max').value || 36,
          contactPhone: document.getElementById('cl-phone').value.trim(),
          registrationCloseDate: document.getElementById('cl-reg-close').value || null,
          logoColor: colorForLeague({ type: document.getElementById('cl-type').value, skill: document.getElementById('cl-skill').value }),
        };
        if (gameDates.length) {
          payload.gameDates = gameDates;
          payload.pickedCount = pickedCount;
        }
        const { league: created } = await api('/api/admin/leagues', { method: 'POST', body: JSON.stringify(payload) });
        toast(`League "${created.name}" created with 8 game days.`);
        adminLeagueId = created.id;
        renderAdmin();
      } catch (e) { err.textContent = e.message; }
    };
  }

  // ---- edit an existing league ----
  const elLeague = document.getElementById('el-league');
  if (elLeague && leagues.length) {
    // The league's 8 session dates as last loaded, in session order — the
    // save only sends gameDates when the dates in the box differ from
    // these, so a season-only edit on a league already in play is never
    // blocked by the server's date-change guard.
    let editOriginalDates = [];
    const renderElWeeklyDates = (dates) => {
      const box = document.getElementById('el-dates');
      if (!box) return;
      box.innerHTML = dates && dates.length === 8
        ? `<p class="fineprint">The 8 weekly game days — edit any week (a holiday or school vacation) before saving.</p>` +
          dates.map((dt, i) => `<label>Week ${i + 1}</label><input type="date" id="el-date-${i}" class="el-date" value="${dt}">`).join('')
        : '<p class="fineprint">Pick the start date and day above, then generate the 8 weekly game days.</p>';
    };
    const fillEditDates = (sessions) => {
      const byNumber = (sessions || []).slice().sort((a, b) => a.session_number - b.session_number);
      const picked = byNumber.filter((s) => !s.auto_filled).map((s) => (s.date || '').slice(0, 10));
      editOriginalDates = byNumber.map((s) => (s.date || '').slice(0, 10));
      const modeEl = document.getElementById('el-date-mode');
      const datesBox = document.getElementById('el-dates');
      const countWrap = document.getElementById('el-pick-count-wrap');
      const countInput = document.getElementById('el-pick-count');
      const genBtn = document.getElementById('el-gen-dates');
      if (!modeEl || !datesBox) return;
      if (picked.length && picked.length < 8) {
        modeEl.value = 'pick';
        if (countInput) countInput.value = picked.length;
        if (countWrap) countWrap.style.display = '';
        if (genBtn) genBtn.style.display = 'none';
        datesBox.innerHTML = clPickDatesHtml(picked.length, picked, 'el');
      } else {
        modeEl.value = 'weekly';
        if (countWrap) countWrap.style.display = 'none';
        if (genBtn) genBtn.style.display = '';
        renderElWeeklyDates(editOriginalDates);
      }
    };
    const fillEdit = async () => {
      const l = leagues.find((x) => x.id === +elLeague.value);
      if (!l) return;
      document.getElementById('el-name').value = l.name || '';
      const setSel = (id, val) => {
        const sel = document.getElementById(id);
        if (val != null && ![...sel.options].map((o) => o.value).includes(val)) {
          const o = document.createElement('option');
          o.value = val; o.textContent = val; sel.appendChild(o);
        }
        sel.value = val ?? '';
      };
      setSel('el-type', l.type);
      setSel('el-skill', l.skill);
      setSel('el-format', l.format);
      setSel('el-season', l.season || '');
      setSel('el-day', l.day);
      setSel('el-time', String(l.time).slice(0, 5));
      document.getElementById('el-start').value = (l.start_date || '').slice(0, 10);
      document.getElementById('el-stop').value = (l.stop_date || '').slice(0, 10);
      document.getElementById('el-max').value = l.max_players || 36;
      document.getElementById('el-phone').value = l.contact_phone || '';
      document.getElementById('el-reg-close').value = (l.registration_close_date || '').slice(0, 10);
      // Game days come from the league's sessions: pick mode with the
      // picked nights when weeks were filled in, weekly otherwise.
      const id = l.id;
      try {
        const detail = await api(`/api/leagues/${id}`);
        if (+elLeague.value !== id) return; // picked another league meanwhile
        fillEditDates(detail.sessions || []);
      } catch { if (+elLeague.value === id) fillEditDates([]); }
    };
    elLeague.onchange = fillEdit;
    fillEdit();
    // ---- edit game days: same two modes as create ----
    const elModeSel = document.getElementById('el-date-mode');
    const elDatesBox = document.getElementById('el-dates');
    const elCountWrap = document.getElementById('el-pick-count-wrap');
    const elCountInput = document.getElementById('el-pick-count');
    const elGenBtn = document.getElementById('el-gen-dates');
    const elPickCount = () => clPickCount(elCountInput && elCountInput.value);
    const elPickDates = () => [...elDatesBox.querySelectorAll('.el-date')].map((i) => i.value);
    const syncElSeason = () => {
      if (!elModeSel || elModeSel.value !== 'pick') return;
      const full = padGameDates(elPickDates());
      const startEl = document.getElementById('el-start');
      const stopEl = document.getElementById('el-stop');
      if (startEl && full.length) startEl.value = full[0];
      if (stopEl && full.length) stopEl.value = full[full.length - 1];
    };
    const renderElPickDates = () => {
      elDatesBox.innerHTML = clPickDatesHtml(elPickCount(), elPickDates(), 'el');
      syncElSeason();
    };
    if (elModeSel && elDatesBox) {
      elModeSel.onchange = () => {
        if (elModeSel.value === 'pick') {
          if (elGenBtn) elGenBtn.style.display = 'none';
          if (elCountWrap) elCountWrap.style.display = '';
          renderElPickDates();
        } else {
          if (elGenBtn) elGenBtn.style.display = '';
          if (elCountWrap) elCountWrap.style.display = 'none';
          renderElWeeklyDates(editOriginalDates);
        }
      };
      if (elCountInput) elCountInput.onchange = () => { if (elModeSel.value === 'pick') renderElPickDates(); };
      // Keep the season start/stop following the picked dates, without
      // re-rendering the inputs being typed in.
      const refreshElAuto = () => {
        if (elModeSel.value !== 'pick') return;
        syncElSeason();
      };
      elDatesBox.addEventListener('input', refreshElAuto);
      elDatesBox.addEventListener('change', refreshElAuto);
    }
    if (elGenBtn) {
      elGenBtn.onclick = () => {
        const start = document.getElementById('el-start').value;
        const day = document.getElementById('el-day').value;
        if (!start) { toast('Pick the season start date first.'); return; }
        const dates = weeklyGameDates(start, day);
        elDatesBox.innerHTML =
          `<p class="fineprint">The 8 weekly game days — edit any week (a holiday or school vacation) before saving.</p>` +
          dates.map((dt, i) => `<label>Week ${i + 1}</label><input type="date" id="el-date-${i}" class="el-date" value="${dt}">`).join('');
      };
    }
    document.getElementById('el-save').onclick = async () => {
      const err = document.getElementById('el-err');
      try {
        const modeEl = document.getElementById('el-date-mode');
        const mode = modeEl ? modeEl.value : 'weekly';
        const dateInputs = [...document.querySelectorAll('.el-date')].map((i) => i.value).filter(Boolean);
        let gameDates;
        let pickedCount = 8;
        if (mode === 'pick') {
          const pickErr = clPickError(mode, clPickCount(elCountInput && elCountInput.value), dateInputs.length);
          if (pickErr) { err.textContent = pickErr; return; }
          pickedCount = clPickCount(elCountInput && elCountInput.value);
          gameDates = padGameDates(dateInputs);
        } else if (dateInputs.length === 8) {
          gameDates = dateInputs;
        }
        // Dates go to the server only when they changed — the server
        // refuses date changes once play has started, and a season-only
        // edit must never trip that guard.
        const datesChanged = gameDates && gameDates.length === 8 &&
          gameDates.join(',') !== editOriginalDates.join(',');
        const body = {
          name: document.getElementById('el-name').value.trim(),
          type: document.getElementById('el-type').value,
          skill: document.getElementById('el-skill').value,
          format: document.getElementById('el-format').value,
          day: document.getElementById('el-day').value,
          time: document.getElementById('el-time').value,
          season: document.getElementById('el-season').value,
          startDate: document.getElementById('el-start').value,
          stopDate: document.getElementById('el-stop').value,
          maxPlayers: +document.getElementById('el-max').value || 36,
          contactPhone: document.getElementById('el-phone').value.trim(),
          registrationCloseDate: document.getElementById('el-reg-close').value || null,
        };
        if (datesChanged) {
          body.gameDates = gameDates;
          body.pickedCount = pickedCount;
          body.startDate = gameDates[0];
          body.stopDate = gameDates[gameDates.length - 1];
        }
        await api(`/api/admin/leagues/${elLeague.value}`, {
          method: 'PATCH',
          body: JSON.stringify(body),
        });
        toast('League updated.');
        renderAdmin();
      } catch (e) { err.textContent = e.message; }
    };
  }

  // ---- registration switch ----
  const rgBtn = document.getElementById('rg-toggle');
  if (rgBtn) {
    rgBtn.onclick = async () => {
      const l = await api(`/api/leagues/${league.id}`);
      const switchOpen = l.registrationSwitchOpen !== false;
      const res = await post(`/api/admin/leagues/${league.id}/settings`, { registrationOpen: !switchOpen });
      toast(switchOpen ? 'Registration closed.'
        : res && res.registrationState && !res.registrationState.open
          ? 'Switch is open, but the league is still closed — extend the close date or raise Max players in Edit league.'
          : 'Registration opened.');
      renderAdmin();
    };
  }

  // ---- registrations ----
  body.querySelectorAll('button[data-reg-confirm]').forEach((b) => {
    b.onclick = async () => {
      await post(`/api/admin/registrations/${b.dataset.regConfirm}/status`, { status: 'confirmed' });
      toast('Registration confirmed.');
      refreshAdminBody(leagues, league, me);
    };
  });
  body.querySelectorAll('button[data-reg-add]').forEach((b) => {
    b.onclick = async () => {
      // Every roster add asks first — a stray tap used to put someone
      // straight on the roster (Bryan Gibson, Dec 2026). The confirm
      // also says when the add fills the league — filling it closes
      // registration and locks the roster (Alan, 2026-12-12).
      const r = registrations.find((x) => x.id === +b.dataset.regAdd);
      const fills = roster.length + 1 >= (league.max_players || 36);
      if (!confirm(`Add ${r ? r.name : 'this player'} to ${league.name}?${fills ? ` This fills the league (${roster.length + 1}/${league.max_players}) — registration will close and the roster will lock.` : ''}`)) return;
      try {
        const res = await post(`/api/admin/registrations/${b.dataset.regAdd}/status`, { status: 'added' });
        toast('Added to the league.');
        refreshAdminBody(leagues, league, me);
      } catch (e) { toast(e.message); }
    };
  });
  body.querySelectorAll('button[data-reg-waive]').forEach((b) => {
    b.onclick = async () => {
      await post(`/api/admin/registrations/${b.dataset.regWaive}/waive`, { feeWaived: b.dataset.waived !== '1' });
      toast(b.dataset.waived === '1' ? 'Fee waiver removed.' : 'Fee waived.');
      refreshAdminBody(leagues, league, me);
    };
  });
  body.querySelectorAll('button[data-reg-del]').forEach((b) => {
    b.onclick = async () => {
      if (!confirm('Delete this registration?')) return;
      await api(`/api/admin/registrations/${b.dataset.regDel}`, { method: 'DELETE' });
      toast('Registration deleted.');
      refreshAdminBody(leagues, league, me);
    };
  });

  // ---- members (edit / remove) ----
  // ---- members: add a member by hand (walk-in) ----
  // Same record as Become a Member — name + DUPR or self-rating, phone,
  // email, and the optional profile fields — but the admin fills it in
  // for the person. On success the Members list re-renders in place
  // (scroll kept); on failure the error shows in the form, never silent.
  const memAddBtn = document.getElementById('mem-add-btn');
  if (memAddBtn) memAddBtn.onclick = () => {
    const slot = document.getElementById('mem-add-slot');
    if (!slot) return;
    if (panelToggleClose(slot)) return;
    closeOtherAdminPanels(slot);
    slot.innerHTML = `<div class="card">
      <h3>Add a member</h3>
      <p class="fineprint">Add someone yourself — a walk-in at the YMCA, for example — instead of them signing up. Same record as Become a Member; their Edit form (including Add to league) works as normal after this.</p>
      <div class="field-row">
        <div><label>First name <span class="req">*</span></label><input type="text" id="na-first" autocomplete="given-name"></div>
        <div><label>Last name <span class="req">*</span></label><input type="text" id="na-last" autocomplete="family-name"></div>
      </div>
      <div class="field-row">
        <div><label>Email <span class="req">*</span></label><input type="text" id="na-email" autocomplete="email"></div>
        <div><label>Phone <span class="req">*</span></label><input type="text" id="na-phone" autocomplete="tel"></div>
      </div>
      ${phoneTypePickerHtml('na-phonetype', null, true)}
      <label>Their rating <span class="req">*</span></label>
      <label class="radio"><input type="radio" name="na-mode" value="dupr" checked> They have a DUPR account</label><br>
      <label class="radio"><input type="radio" name="na-mode" value="self"> No DUPR account yet — I'll rate them</label>
      <div id="na-dupr-fields">
        <div class="field-row">
          <div><label>DUPR ID</label><input type="text" id="na-dupr"><p class="fineprint">6 letters and numbers, like 7D6WR0.</p></div>
          <div><label>DUPR doubles rating</label><input type="number" step="0.001" id="na-rating" placeholder="e.g. 3.643"></div>
        </div>
      </div>
      <div id="na-self-fields" style="display:none">
        <label>Their level</label>
        <div class="level-pick" id="na-levels">${[2.5, 3.0, 3.5, 4.0, 4.5, 5.0].map((lv) => `<button type="button" data-level="${lv}">${lv.toFixed(1)}</button>`).join('')}</div>
        <p class="fineprint">Pick the level they play at. A DUPR account can be added later and we'll swap it in.</p>
      </div>
      <label>DUPR profile link (optional)</label><input type="text" id="na-profile" placeholder="https://…">
      <div class="field-row">
        <div><label>Resides (optional)</label><input type="text" id="na-resides" placeholder="e.g. Norman Park, GA"></div>
        <div><label>Age (optional)</label><input type="number" id="na-age"></div>
      </div>
      <div class="field-row">
        <div><label>Country (optional)</label><input type="text" id="na-country" placeholder="e.g. USA"></div>
        <div><label>Profile photo URL (optional)</label><input type="text" id="na-photo" placeholder="https://…"></div>
      </div>
      <div class="field-row">
        <div><label>Nickname (optional)</label><input type="text" id="na-nick" placeholder="e.g. Al"></div>
        <div><label>Gender (optional)</label><select id="na-gender"><option value="">—</option><option>Female</option><option>Male</option></select></div>
      </div>
      <div class="field-row">
        <div><label>Height (optional)</label><input type="text" id="na-height" placeholder="e.g. 5'9&quot;"></div>
        <div><label>Handed (optional)</label><select id="na-handed"><option value="">—</option><option>Right</option><option>Left</option></select></div>
      </div>
      <div class="field-row">
        <div><label>Singles rating (optional)</label><input type="number" step="0.001" id="na-singles" placeholder="e.g. 3.500"></div>
        <div><label>Skinny Singles rating (optional)</label><input type="number" step="0.001" id="na-skinny" placeholder="e.g. 3.200"></div>
      </div>
      <div class="btnrow"><button class="btn" id="na-submit">Add member</button><button class="btn secondary" id="na-cancel">Cancel</button></div>
      <p class="fineprint" id="na-err"></p>
    </div>`;
    saveAdminPlace();
    let naLevel = null;
    document.querySelectorAll('input[name="na-mode"]').forEach((r) => {
      r.addEventListener('change', () => {
        const self = document.querySelector('input[name="na-mode"]:checked').value === 'self';
        document.getElementById('na-dupr-fields').style.display = self ? 'none' : '';
        document.getElementById('na-self-fields').style.display = self ? '' : 'none';
        document.getElementById('na-err').textContent = '';
      });
    });
    document.querySelectorAll('#na-levels button').forEach((b) => {
      b.addEventListener('click', () => {
        document.querySelectorAll('#na-levels button').forEach((x) => x.classList.remove('picked'));
        b.classList.add('picked');
        naLevel = +b.dataset.level;
      });
    });
    const naPhone = document.getElementById('na-phone');
    if (naPhone) naPhone.addEventListener('input', () => { naPhone.value = fmtPhone(naPhone.value); });
    document.getElementById('na-cancel').onclick = () => { slot.innerHTML = ''; clearSavedAdminPanel(); };
    document.getElementById('na-submit').onclick = async () => {
      const err = document.getElementById('na-err');
      try {
        const mode = document.querySelector('input[name="na-mode"]:checked')?.value || 'dupr';
        const first = document.getElementById('na-first').value.trim();
        const last = document.getElementById('na-last').value.trim();
        const email = document.getElementById('na-email').value.trim();
        const phone = document.getElementById('na-phone').value.replace(/\D/g, '');
        const phoneType = document.getElementById('na-phonetype').value || null;
        if (!first) { err.textContent = 'First name is required.'; return; }
        if (!last) { err.textContent = 'Last name is required.'; return; }
        if (!email || !email.includes('@')) { err.textContent = 'A valid email is required.'; return; }
        if (!phone) { err.textContent = 'A phone number is required.'; return; }
        if (!phoneType) { err.textContent = 'Phone type is required — pick iPhone or Android.'; return; }
        // Rating: one of the two paths must be complete. DUPR path needs
        // the ID and the doubles rating; self-rate path needs a level.
        let duprId = null;
        let duprRating = null;
        if (mode === 'self') {
          if (naLevel == null) { err.textContent = 'Pick their level.'; return; }
        } else {
          duprId = normDuprId(document.getElementById('na-dupr').value);
          duprRating = document.getElementById('na-rating').value ? +document.getElementById('na-rating').value : null;
          if (!duprId) { err.textContent = 'A DUPR ID is required — or rate them if they do not have a DUPR account yet.'; return; }
          const idErr = duprIdError(duprId, false);
          if (idErr) { err.textContent = idErr; return; }
          if (duprRating == null) { err.textContent = 'A DUPR doubles rating is required.'; return; }
        }
        const { member } = await api('/api/admin/members', {
          method: 'POST',
          body: JSON.stringify({
            firstName: first,
            lastName: last,
            name: `${first} ${last}`,
            email: email || null,
            phone: phone || null,
            phoneType,
            duprId,
            duprRating,
            selfRated: mode === 'self',
            selfRating: mode === 'self' ? naLevel : null,
            duprProfileUrl: document.getElementById('na-profile').value.trim() || null,
            resides: document.getElementById('na-resides').value.trim() || null,
            age: document.getElementById('na-age').value ? +document.getElementById('na-age').value : null,
            country: document.getElementById('na-country').value.trim() || null,
            photoUrl: document.getElementById('na-photo').value.trim() || null,
            nickname: document.getElementById('na-nick').value.trim() || null,
            gender: document.getElementById('na-gender').value || null,
            height: document.getElementById('na-height').value.trim() || null,
            handed: document.getElementById('na-handed').value || null,
            singlesRating: document.getElementById('na-singles').value ? +document.getElementById('na-singles').value : null,
            skinnyRating: document.getElementById('na-skinny').value ? +document.getElementById('na-skinny').value : null,
          }),
        });
        toast(`Added ${member.name} as a member.`);
        clearSavedAdminPanel();
        refreshAdminBody(leagues, league, me);
      } catch (e) { err.textContent = e.message; }
    };
  };

  body.querySelectorAll('button[data-mem-edit]').forEach((b) => {
    b.onclick = async () => {
      const slot = document.getElementById(`mem-edit-${b.dataset.memEdit}`);
      if (!slot) return;
      // Toggle: a second click closes the form — checked before the
      // fetch, so closing is instant and costs no request. A click
      // while the first open is still loading cancels it instead of
      // opening a second copy (the opening marker).
      if (panelToggleClose(slot)) return;
      closeOtherAdminPanels(slot);
      slot.dataset.opening = '1';
      const { members } = await api('/api/admin/members');
      if (!slot.dataset.opening) return;
      delete slot.dataset.opening;
      const m = members.find((x) => x.id === +b.dataset.memEdit);
      if (!m) return;
      const v = (x) => (x == null ? '' : esc(x));
      // First + last name boxes, same as sign-up: split the stored name
      // on the first space, so "Karen Susan Womble" becomes first
      // "Karen", last "Susan Womble". A single-word name (Jezer) goes
      // in First name with Last name blank, and saves back unchanged.
      const meNameParts = (m.name || '').trim().split(/\s+/).filter(Boolean);
      const meFirst = meNameParts[0] || '';
      const meLast = meNameParts.slice(1).join(' ');
      const meLevels = [2.5, 3.0, 3.5, 4.0, 4.5, 5.0];
      slot.innerHTML = `<div class="card">
        <p class="fineprint">Member since ${fmtDateShort(m.joined_at)} · Last updated ${m.updated_at ? fmtDateShort(m.updated_at) : '—'}</p>
        <div class="field-row">
          <div><label>First name <span class="req">*</span></label><input type="text" id="me-first" value="${v(meFirst)}" autocomplete="given-name"></div>
          <div><label>Last name <span class="req">*</span></label><input type="text" id="me-last" value="${v(meLast)}" autocomplete="family-name"></div>
        </div>
        <div class="field-row">
          <div><label>Email <span class="req">*</span></label><input type="text" id="me-email" value="${v(m.email)}"></div>
          <div><label>Phone <span class="req">*</span></label><input type="text" id="me-phone" value="${esc(fmtPhone(m.phone))}"></div>
        </div>
        ${phoneTypePickerHtml('me-phonetype', m.phone_type, true)}
        <label>Rating <span class="req">*</span></label>
        <label class="radio"><input type="radio" name="me-mode" value="dupr" ${m.self_rated ? '' : 'checked'}> Has a DUPR account</label><br>
        <label class="radio"><input type="radio" name="me-mode" value="self" ${m.self_rated ? 'checked' : ''}> Self-rated — no DUPR account yet</label>
        <div id="me-dupr-fields" style="${m.self_rated ? 'display:none' : ''}">
          <div class="field-row">
            <div><label>DUPR ID</label><input type="text" id="me-dupr" value="${v(m.dupr_id)}"><p class="fineprint">6 letters and numbers, like 7D6WR0.</p></div>
            <div><label>DUPR doubles rating</label><input type="number" step="0.001" id="me-rating" value="${m.dupr_rating ?? ''}"></div>
          </div>
        </div>
        <div id="me-self-fields" style="${m.self_rated ? '' : 'display:none'}">
          <label>Level</label>
          <div class="level-pick" id="me-levels">${meLevels.map((lv) => `<button type="button" data-level="${lv}"${m.self_rated && Number(m.dupr_rating) === lv ? ' class="picked"' : ''}>${lv.toFixed(1)}</button>`).join('')}</div>
          <p class="fineprint">Pick the level they play at. A DUPR account can be added later and we'll swap it in.</p>
        </div>
        <label>DUPR profile link</label><input type="text" id="me-profile" value="${v(m.dupr_profile_url)}" placeholder="https://…">
        <div class="field-row">
          <div><label>Resides</label><input type="text" id="me-resides" value="${v(m.resides)}"></div>
          <div><label>Age</label><input type="number" id="me-age" value="${m.age ?? ''}"></div>
        </div>
        <div class="field-row">
          <div><label>Country</label><input type="text" id="me-country" value="${v(m.country)}"></div>
          <div><label>Profile photo URL</label><input type="text" id="me-photo" value="${v(m.photo_url)}"></div>
        </div>
        <div class="field-row">
          <div><label>Nickname</label><input type="text" id="me-nick" value="${v(m.nickname)}"></div>
          <div><label>Gender</label><select id="me-gender"><option value="">—</option><option ${m.gender === 'Female' ? 'selected' : ''}>Female</option><option ${m.gender === 'Male' ? 'selected' : ''}>Male</option></select></div>
        </div>
        <div class="field-row">
          <div><label>Height</label><input type="text" id="me-height" value="${v(m.height)}"></div>
          <div><label>Handed</label><select id="me-handed"><option value="">—</option><option ${m.handed === 'Right' ? 'selected' : ''}>Right</option><option ${m.handed === 'Left' ? 'selected' : ''}>Left</option></select></div>
        </div>
        <div class="field-row">
          <div><label>Singles rating</label><input type="number" step="0.001" id="me-singles" value="${m.singles_rating ?? ''}"></div>
          <div><label>Skinny Singles rating</label><input type="number" step="0.001" id="me-skinny" value="${m.skinny_rating ?? ''}"></div>
        </div>
        <label><input type="checkbox" id="me-admin" ${m.is_admin ? 'checked' : ''}> Make admin</label>
        <p class="fineprint">Admins show their name in red with an ADMIN badge on the Members list.</p>
        <label><input type="checkbox" id="me-ambassador" ${m.is_ambassador ? 'checked' : ''}> Make ambassador</label>
        <p class="fineprint">Ambassadors show an AMBASSADOR badge on the Members list, and sign in on the Ambassadors tab with their own passcode, set in Admin → Ambassador passcodes.</p>
        ${m.is_admin || m.is_ambassador ? `<p class="fineprint" style="margin-top:12px"><strong>Passcodes</strong> — stored as hashes, so they can't be read back. Reset one to give them a new one, and text it to them.</p>
        ${m.is_admin ? `<div>
          <label>Admin passcode — <span id="me-admin-pc-status">${m.has_admin_passcode ? 'Set' : 'Not set'}</span></label>
          <div class="field-row"><div><input type="password" id="me-admin-pc" placeholder="New passcode (at least 4 characters)" autocomplete="new-password"></div><div style="align-self:end"><button class="btn secondary small" id="me-admin-pc-reset">Reset &amp; text</button></div></div>
        </div>` : ''}
        ${m.is_ambassador ? `<div>
          <label>Ambassador passcode — <span id="me-amb-pc-status">${m.has_ambassador_passcode ? 'Set' : 'Not set'}</span></label>
          <div class="field-row"><div><input type="password" id="me-amb-pc" placeholder="New passcode (at least 4 characters)" autocomplete="new-password"></div><div style="align-self:end"><button class="btn secondary small" id="me-amb-pc-reset">Reset &amp; text</button></div></div>
        </div>` : ''}
        <p class="fineprint" id="me-pc-msg"></p>` : ''}
        <p class="fineprint" style="margin-top:12px"><strong>Add to league</strong></p>
        <p class="fineprint">The manual way into a league — the only way in once a league is full. The public join flow and the other Admin add buttons refuse a full league; this one goes through anyway, deliberately. Starting rank is where a brand-new player starts instead of the bottom — leave it blank for the bottom; it only applies until they play their first night.</p>
        <p class="fineprint" id="me-leagues">Loading leagues…</p>
        <div class="field-row" id="me-league-add-row" style="display:none">
          <div><select id="me-league-add"></select></div>
          <div><label>Starting rank (optional)</label><input type="number" min="1" id="me-start-rank" placeholder="e.g. 12"></div>
          <div style="align-self:end"><button class="btn small" id="me-league-add-btn">Add to league</button></div>
        </div>
        <p class="fineprint" id="me-league-msg"></p>
        <p class="fineprint" style="margin-top:12px"><strong>Rating history</strong></p>
        <div id="me-history"><p class="fineprint">Loading rating history…</p></div>
        <div class="btnrow"><button class="btn small" id="me-save">Save member</button></div>
        <p class="fineprint" id="me-err"></p></div>`;
      saveAdminPlace();
      // Phone formats as (xxx) xxx-xxxx while typing; the save strips it
      // back to digits, so the stored value stays digits-only.
      const mePhone = document.getElementById('me-phone');
      if (mePhone) mePhone.addEventListener('input', () => { mePhone.value = fmtPhone(mePhone.value); });
      // Rating: DUPR path or self-rate path, same as sign-up. The level
      // starts pre-picked from the stored rating when this member is
      // self-rated; an off-grid stored value leaves it unpicked and
      // Alan picks one before saving (the save blocks until he does).
      let meLevel = (m.self_rated && [2.5, 3.0, 3.5, 4.0, 4.5, 5.0].includes(Number(m.dupr_rating))) ? Number(m.dupr_rating) : null;
      document.querySelectorAll('input[name="me-mode"]').forEach((r) => {
        r.addEventListener('change', () => {
          const self = document.querySelector('input[name="me-mode"]:checked').value === 'self';
          document.getElementById('me-dupr-fields').style.display = self ? 'none' : '';
          document.getElementById('me-self-fields').style.display = self ? '' : 'none';
          document.getElementById('me-err').textContent = '';
        });
      });
      document.querySelectorAll('#me-levels button').forEach((b) => {
        b.addEventListener('click', () => {
          document.querySelectorAll('#me-levels button').forEach((x) => x.classList.remove('picked'));
          b.classList.add('picked');
          meLevel = +b.dataset.level;
        });
      });
      // Reset a passcode and text the new one to them. The old passcode
      // can't be read back (hashes only), so a forgotten one is replaced,
      // never recovered. Resetting also clears any lockout, so the new
      // passcode works right away.
      const pcReset = async (kind) => {
        const msg = document.getElementById('me-pc-msg');
        const input = document.getElementById(kind === 'admin' ? 'me-admin-pc' : 'me-amb-pc');
        if (!input || !msg) return;
        const passcode = input.value.trim();
        if (passcode.length < 4) { msg.textContent = 'Passcode must be at least 4 characters.'; return; }
        const phone = (document.getElementById('me-phone').value || '').replace(/\D/g, '');
        try {
          await post(kind === 'admin' ? '/api/admin/passcodes' : '/api/ambassador/passcodes', { personId: m.person_id, passcode });
          const status = document.getElementById(kind === 'admin' ? 'me-admin-pc-status' : 'me-amb-pc-status');
          if (status) status.textContent = 'Set';
          input.value = '';
          const first = (m.name || 'there').split(' ')[0];
          const label = kind === 'admin' ? 'Admin' : 'Ambassador';
          const tab = kind === 'admin' ? 'Admin' : 'Ambassadors';
          const text = `Hi ${first}, your MPA ${label} passcode is ${passcode}. Sign in on the ${tab} tab with it.`;
          if (phone) {
            msg.textContent = 'New passcode saved — your text app is opening. Send it when ready.';
            location.href = smsHref([phone], text);
          } else {
            msg.textContent = `New passcode saved: ${passcode} — no phone on file, so send it yourself.`;
          }
        } catch (e) { msg.textContent = e.message; }
      };
      document.getElementById('me-admin-pc-reset')?.addEventListener('click', () => pcReset('admin'));
      document.getElementById('me-amb-pc-reset')?.addEventListener('click', () => pcReset('ambassador'));
    // Rating history timeline, with a filter by rating type. The baseline
    // ('system') reads as "recorded as X" — it is the go-live starting
    // point, not a change. Past changes before tracking started are not
    // recoverable, so the timeline starts there.
    let meHist = [];
    let meHistFilter = 'all';
    const fmtHistR = (r) => (r == null ? '—' : Number(r).toFixed(3));
    function renderMeHist() {
      const el = document.getElementById('me-history');
      if (!el) return;
      const rows = meHist.filter((h) => meHistFilter === 'all' || h.rating_type === meHistFilter);
      const typeName = { doubles: 'Doubles', singles: 'Singles', skinny: 'Skinny Singles' };
      const whoName = { member: 'Member', admin: 'Admin', system: 'Tracking started' };
      const btn = (f, label) => `<button class="btn secondary small" data-hf="${f}" ${meHistFilter === f ? 'disabled' : ''}>${label}</button>`;
      el.innerHTML = `<div class="btnrow">${btn('all', 'All')}${btn('doubles', 'Doubles')}${btn('singles', 'Singles')}${btn('skinny', 'Skinny')}</div>` +
        (rows.length ? rows.map((h) => `<p class="fineprint">${fmtDateShort(h.created_at)} · ${typeName[h.rating_type] || h.rating_type} · ${h.changed_by === 'system' ? `recorded as ${fmtHistR(h.new_rating)}` : `${fmtHistR(h.old_rating)} → ${fmtHistR(h.new_rating)}`} · ${whoName[h.changed_by] || h.changed_by}</p>`).join('') : '<p class="fineprint">No rating changes yet.</p>');
      el.querySelectorAll('button[data-hf]').forEach((b) => { b.onclick = () => { meHistFilter = b.dataset.hf; renderMeHist(); }; });
    }
    api(`/api/admin/members/${m.id}/rating-history`).then((r) => { meHist = r.history || []; renderMeHist(); }).catch(() => {
      const el = document.getElementById('me-history');
      if (el) el.innerHTML = '<p class="fineprint">Rating history is not available.</p>';
    });
    // Add this member to a league by hand. Roster locked after close
    // (Alan, 2026-12-12): a full or date-closed league refuses here
    // exactly like every other add path — no override. The dropdown
    // lists only leagues they are not already on, with the roster
    // count and closed state visible.
    const meLeaguesEl = document.getElementById('me-leagues');
    const meLeagueRow = document.getElementById('me-league-add-row');
    const meLeagueSel = document.getElementById('me-league-add');
    const meLeagueBtn = document.getElementById('me-league-add-btn');
    const meLeagueMsg = document.getElementById('me-league-msg');
    let meLeagueList = [];
    api(`/api/people/${m.person_id}/profile`).then((prof) => {
      const mine = new Set((prof.leagues || []).map((x) => x.id));
      meLeagueList = (leagues || []).filter((x) => !mine.has(x.id));
      if (meLeaguesEl) {
        meLeaguesEl.textContent = (prof.leagues || []).length
          ? `In: ${(prof.leagues || []).map((x) => x.name).join(', ')}`
          : 'Not in any league yet.';
      }
      if (meLeagueList.length && meLeagueSel && meLeagueRow) {
        meLeagueSel.innerHTML = meLeagueList.map((x) => { const rs = registrationStateOf(x); return `<option value="${x.id}">${esc(x.name)} (${x.player_count ?? 0}/${x.max_players || 36})${rs.open ? '' : ' — registration closed'}</option>`; }).join('');
        meLeagueRow.style.display = '';
      }
    }).catch(() => {
      if (meLeaguesEl) meLeaguesEl.textContent = 'Leagues are not available.';
    });
    if (meLeagueBtn) meLeagueBtn.onclick = async () => {
      const lid = +meLeagueSel.value;
      const l = meLeagueList.find((x) => x.id === lid);
      if (!l) return;
      const startRankRaw = (document.getElementById('me-start-rank').value || '').trim();
      const startRank = startRankRaw === '' ? null : Number(startRankRaw);
      if (startRank !== null && (!Number.isInteger(startRank) || startRank < 1)) { if (meLeagueMsg) meLeagueMsg.textContent = 'Starting rank must be a whole number of 1 or more.'; return; }
      const rs = registrationStateOf(l);
      if (!rs.open) {
        if (meLeagueMsg) meLeagueMsg.textContent = `${l.name}: ${registrationStatusLine(rs)} The roster is locked — reopen the league in Edit league first if you deliberately want them in.`;
        return;
      }
      const fills = (l.player_count ?? 0) + 1 >= (l.max_players || 36);
      if (!confirm(`Add ${m.name} to ${l.name}?${fills ? ` This fills the league (${(l.player_count ?? 0) + 1}/${l.max_players}) — registration will close and the roster will lock.` : ''}`)) return;
      try {
        const res = await api(`/api/admin/members/${m.id}/leagues`, { method: 'POST', body: JSON.stringify({ leagueId: lid, startRank }) });
        toast(`Added to ${l.name}.`);
        clearSavedAdminPanel();
        renderAdmin();
      } catch (e) { if (meLeagueMsg) meLeagueMsg.textContent = e.message; }
    };
      document.getElementById('me-save').onclick = async () => {
        const err = document.getElementById('me-err');
        const first = document.getElementById('me-first').value.trim();
        const last = document.getElementById('me-last').value.trim();
        const email = document.getElementById('me-email').value.trim();
        const phone = document.getElementById('me-phone').value.replace(/\D/g, '');
        const phoneType = document.getElementById('me-phonetype').value || null;
        if (!first) { err.textContent = 'First name is required.'; return; }
        if (!email || !email.includes('@')) { err.textContent = 'A valid email is required.'; return; }
        if (!phone) { err.textContent = 'A phone number is required.'; return; }
        if (!phoneType) { err.textContent = 'Phone type is required — pick iPhone or Android.'; return; }
        // Rating: one of the two paths must be complete. Last name is
        // NOT blocked here: a genuinely single-word member (Jezer)
        // saves back unchanged — the combined name is just the first
        // name. The server enforces the same rule.
        const mode = document.querySelector('input[name="me-mode"]:checked')?.value || 'dupr';
        let duprId = null;
        let duprRating = null;
        if (mode === 'self') {
          if (meLevel == null) { err.textContent = 'Pick their level.'; return; }
        } else {
          duprId = normDuprId(document.getElementById('me-dupr').value);
          duprRating = document.getElementById('me-rating').value ? +document.getElementById('me-rating').value : null;
          if (!duprId) { err.textContent = 'A DUPR ID is required — or rate them if they do not have a DUPR account yet.'; return; }
          const idErr = duprIdError(duprId, false);
          if (idErr) { err.textContent = idErr; return; }
          if (duprRating == null) { err.textContent = 'A DUPR doubles rating is required.'; return; }
        }
        try {
          await api(`/api/admin/members/${m.id}`, {
            method: 'PATCH',
            body: JSON.stringify({
              firstName: first,
              lastName: last,
              name: last ? `${first} ${last}` : first,
              email: email || null,
              phone: phone || null,
              phoneType,
              duprId: duprId || null,
              duprRating,
              selfRated: mode === 'self',
              selfRating: mode === 'self' ? meLevel : null,
              duprProfileUrl: document.getElementById('me-profile').value.trim() || null,
              resides: document.getElementById('me-resides').value.trim() || null,
              age: document.getElementById('me-age').value ? +document.getElementById('me-age').value : null,
              country: document.getElementById('me-country').value.trim() || null,
              photoUrl: document.getElementById('me-photo').value.trim() || null,
              nickname: document.getElementById('me-nick').value.trim() || null,
              gender: document.getElementById('me-gender').value || null,
              height: document.getElementById('me-height').value.trim() || null,
              handed: document.getElementById('me-handed').value || null,
              singlesRating: document.getElementById('me-singles').value ? +document.getElementById('me-singles').value : null,
              skinnyRating: document.getElementById('me-skinny').value ? +document.getElementById('me-skinny').value : null,
              isAdmin: document.getElementById('me-admin').checked,
              isAmbassador: document.getElementById('me-ambassador').checked,
            }),
          });
          toast('Member saved.');
          clearSavedAdminPanel();
          renderAdmin();
        } catch (e) { err.textContent = e.message; }
      };
    };
  });
  body.querySelectorAll('button[data-mem-del]').forEach((b) => {
    b.onclick = async () => {
      if (!confirm('Remove this free member? (Their league roster spots are not affected.)')) return;
      await api(`/api/admin/members/${b.dataset.memDel}`, { method: 'DELETE' });
      toast('Member removed.');
      refreshAdminBody(leagues, league, me);
    };
  });

  // ---- members: quick phone-type tags (in place, no page rebuild) ----
  // Each Members row carries two small iPhone / Android buttons next to
  // the tag. Tapping one PATCHes just the phone type and updates that row
  // in place; tapping the one already set clears it back to unknown. The
  // row is only touched after the server confirms the save — a failed
  // PATCH leaves the old value shown and toasts the error.
  body.querySelectorAll('button[data-pt-quick]').forEach((b) => {
    b.onclick = async () => {
      const row = b.closest('.person-row');
      const wrap = row ? row.querySelector('[data-pt-wrap]') : null;
      if (!wrap) return;
      const mid = b.dataset.ptQuick;
      const current = wrap.dataset.ptCurrent || '';
      const want = b.dataset.ptValue;
      const next = want === current ? null : want;
      try {
        await api(`/api/admin/members/${mid}`, {
          method: 'PATCH',
          body: JSON.stringify({ phoneType: next }),
        });
        applyPhoneTypeQuick(wrap, next);
      } catch (e) { toast(e.message || 'Could not save the phone type.'); }
    };
  });

  // ---- players: autocomplete, add, waive, edit DUPR, remove ----
  const apName = document.getElementById('ap-name');
  let pickedPersonId = null;
  if (apName) {
    apName.addEventListener('input', async () => {
      const q = apName.value.trim();
      const slot = document.getElementById('ap-suggest');
      pickedPersonId = null;
      if (q.length < 2) { slot.innerHTML = ''; return; }
      const { results } = await api(`/api/admin/people/search?q=${encodeURIComponent(q)}&leagueId=${league.id}`).catch(() => ({ results: [] }));
      if (!results.length) { slot.innerHTML = ''; return; }
      slot.innerHTML = `<div class="suggest">` + results.map((r) => `
        <div class="suggest-row ${r.inLeague ? 'disabled' : ''}" data-pid="${r.person_id || ''}" data-name="${esc(r.name)}"
             data-dupr="${esc(r.dupr_id || '')}" data-rating="${r.dupr_rating ?? ''}" data-profile="${esc(r.dupr_profile_url || '')}">
          <span class="nm">${esc(r.name)}</span>
          <span class="sub">${r.inLeague ? 'Already in the league' : r.source === 'registration' ? `Signed up for ${esc(r.registrationLeague || '')}` : r.leagues && r.leagues.length ? `Also in: ${r.leagues.map(esc).join(', ')}` : 'Free member'}</span>
          <span class="sub">${r.dupr_id ? `DUPR ${esc(r.dupr_id)} · ${r.dupr_rating ?? ''}` : (r.self_rated ? `Self-rated ${r.dupr_rating ?? ''}` : '')}</span>
        </div>`).join('') + `</div>`;
      slot.querySelectorAll('.suggest-row:not(.disabled)').forEach((row) => {
        row.onclick = () => {
          pickedPersonId = row.dataset.pid ? +row.dataset.pid : null;
          apName.value = row.dataset.name;
          document.getElementById('ap-dupr').value = row.dataset.dupr;
          document.getElementById('ap-rating').value = row.dataset.rating;
          document.getElementById('ap-profile').value = row.dataset.profile;
          slot.innerHTML = '';
        };
      });
    });
  }
  const addBtn = document.getElementById('ap-add');
  if (addBtn) {
    addBtn.onclick = async () => {
      const err = document.getElementById('ap-err');
      const apNameVal = document.getElementById('ap-name').value.trim();
      if (!pickedPersonId) {
        const idErr = duprIdError(document.getElementById('ap-dupr').value, false);
        if (idErr) { err.textContent = idErr; return; }
      }
      if (!apNameVal) { err.textContent = 'Enter a name.'; return; }
      const startRankRaw = document.getElementById('ap-startrank').value.trim();
      const startRank = startRankRaw === '' ? null : Number(startRankRaw);
      if (startRank !== null && (!Number.isInteger(startRank) || startRank < 1)) { err.textContent = 'Starting rank must be a whole number of 1 or more.'; return; }
      // Every roster add asks first — a stray tap used to put someone
      // straight on the roster (Bryan Gibson, Dec 2026). The confirm
      // also says when the add fills the league — filling it closes
      // registration and locks the roster (Alan, 2026-12-12). A full
      // league refuses the add on the server (409) — the Members page
      // is the way in after that.
      const fills = roster.length + 1 >= (league.max_players || 36);
      if (!confirm(`Add ${apNameVal} to ${league.name}?${fills ? ` This fills the league (${roster.length + 1}/${league.max_players}) — registration will close and the roster will lock.` : ''}`)) return;
      try {
        const payload = pickedPersonId
          ? { personId: pickedPersonId, startRank }
          : {
              name: apNameVal,
              duprId: normDuprId(document.getElementById('ap-dupr').value) || null,
              duprRating: document.getElementById('ap-rating').value ? +document.getElementById('ap-rating').value : null,
              duprProfileUrl: document.getElementById('ap-profile').value.trim() || null,
              startRank,
            };
        const res = await api(`/api/admin/leagues/${league.id}/players`, { method: 'POST', body: JSON.stringify(payload) });
        toast('Player added.');
        renderAdmin();
      } catch (e) { err.textContent = e.message; }
    };
  }
  body.querySelectorAll('button[data-p-waive]').forEach((b) => {
    b.onclick = async () => {
      await api(`/api/admin/leagues/${league.id}/players/${b.dataset.pWaive}`, {
        method: 'PATCH', body: JSON.stringify({ feeWaived: b.dataset.waived !== '1' }),
      });
      toast(b.dataset.waived === '1' ? 'Fee waiver removed.' : 'Fee waived.');
      // Re-render keeping the page where it is — a bare renderAdmin()
      // rebuilds the whole page and throws the scroll back to the top
      // (Alan, Dec 10: Waive fee on a member deep in the list jumped
      // back to the top every time). Same helper the Registrations
      // actions already use.
      refreshAdminBody(leagues, league, me);
    };
  });
  body.querySelectorAll('button[data-p-edit]').forEach((b) => {
    b.onclick = async () => {
      const slot = document.getElementById(`p-edit-${b.dataset.pEdit}`);
      const { roster } = await api(`/api/leagues/${league.id}/roster`);
      const p = roster.find((x) => x.person_id === +b.dataset.pEdit);
      if (!p) return;
      const v = (x) => (x == null ? '' : esc(x));
      slot.innerHTML = `<div class="card">
        <div class="field-row">
          <div><label>DUPR ID</label><input type="text" id="pe-dupr" value="${v(p.dupr_id)}"><p class="fineprint">6 letters and numbers, like 7D6WR0.</p></div>
          <div><label>DUPR doubles rating</label><input type="number" step="0.001" id="pe-rating" value="${p.dupr_rating ?? ''}"></div>
        </div>
        <label>DUPR profile link</label><input type="text" id="pe-profile" value="${v(p.dupr_profile_url)}" placeholder="https://…">
        <div class="btnrow"><button class="btn small" id="pe-save">Save DUPR</button></div>
        <p class="fineprint" id="pe-err"></p></div>`;
      saveAdminPlace();
      document.getElementById('pe-save').onclick = async () => {
        const err = document.getElementById('pe-err');
        const duprId = normDuprId(document.getElementById('pe-dupr').value);
        const idErr = duprIdError(duprId, false);
        if (idErr) { err.textContent = idErr; return; }
        try {
          await api(`/api/admin/leagues/${league.id}/players/${p.person_id}`, {
            method: 'PATCH',
            body: JSON.stringify({
              duprId: duprId || null,
              duprRating: document.getElementById('pe-rating').value ? +document.getElementById('pe-rating').value : null,
              duprProfileUrl: document.getElementById('pe-profile').value.trim() || null,
            }),
          });
          toast('DUPR saved.');
          clearSavedAdminPanel();
          renderAdmin();
        } catch (e) { err.textContent = e.message; }
      };
    };
  });
  body.querySelectorAll('button[data-p-name]').forEach((b) => {
    b.onclick = async () => {
      const slot = document.getElementById(`p-edit-${b.dataset.pName}`);
      const { roster } = await api(`/api/leagues/${league.id}/roster`);
      const p = roster.find((x) => x.person_id === +b.dataset.pName);
      if (!p) return;
      slot.innerHTML = `<div class="card">
        <label>Player name</label><input type="text" id="pn-name" value="${esc(p.name)}">
        <p class="fineprint">Renames this player everywhere at once — roster, member directory, and registrations.</p>
        <div class="btnrow"><button class="btn small" id="pn-save">Save name</button></div>
        <p class="fineprint" id="pn-err"></p></div>`;
      saveAdminPlace();
      document.getElementById('pn-save').onclick = async () => {
        const err = document.getElementById('pn-err');
        const name = document.getElementById('pn-name').value.trim();
        if (!name) { err.textContent = 'Name cannot be empty.'; return; }
        const dup = roster.find((x) => x.person_id !== p.person_id && x.name.toLowerCase() === name.toLowerCase());
        if (dup && !confirm(`A player named ${name} is already on this roster. Rename anyway?`)) return;
        try {
          await api(`/api/admin/people/${p.person_id}/name`, { method: 'PATCH', body: JSON.stringify({ name }) });
          toast('Name updated.');
          clearSavedAdminPanel();
          renderAdmin();
        } catch (e) { err.textContent = e.message; }
      };
    };
  });
  body.querySelectorAll('button[data-p-startrank]').forEach((b) => {
    b.onclick = async () => {
      const slot = document.getElementById(`p-edit-${b.dataset.pStartrank}`);
      if (!slot) return;
      // Toggle: a second click closes the card — checked before the
      // fetch, so closing is instant and costs no request. A click
      // while the first open is still loading cancels it instead of
      // opening a second copy (the opening marker).
      if (panelToggleClose(slot)) return;
      closeOtherAdminPanels(slot);
      slot.dataset.opening = '1';
      const { roster } = await api(`/api/leagues/${league.id}/roster`);
      if (!slot.dataset.opening) return;
      delete slot.dataset.opening;
      const p = roster.find((x) => x.person_id === +b.dataset.pStartrank);
      if (!p) return;
      slot.innerHTML = `<div class="card">
        <label>Starting rank</label><input type="number" min="1" id="ps-rank" value="${p.start_rank ?? ''}" placeholder="Blank = bottom">
        <p class="fineprint">Where this player starts instead of the bottom — their first night they play with players around this rank. Only applies until they play their first night; after that, their results take over. Blank clears it back to the bottom.</p>
        <div class="btnrow"><button class="btn small" id="ps-save">Save starting rank</button><button class="btn secondary small" id="ps-clear">Clear</button></div>
        <p class="fineprint" id="ps-err"></p></div>`;
      saveAdminPlace();
      const save = async (value) => {
        const err = document.getElementById('ps-err');
        if (value !== null && (!Number.isInteger(value) || value < 1)) { err.textContent = 'Starting rank must be a whole number of 1 or more.'; return; }
        try {
          await api(`/api/admin/leagues/${league.id}/players/${p.person_id}`, {
            method: 'PATCH', body: JSON.stringify({ startRank: value }),
          });
          toast(value == null ? 'Starting rank cleared.' : 'Starting rank saved.');
          clearSavedAdminPanel();
          renderAdmin();
        } catch (e) { err.textContent = e.message; }
      };
      document.getElementById('ps-save').onclick = () => {
        const raw = document.getElementById('ps-rank').value.trim();
        save(raw === '' ? null : Number(raw));
      };
      document.getElementById('ps-clear').onclick = () => save(null);
    };
  });
  body.querySelectorAll('button[data-p-prevrank]').forEach((b) => {
    b.onclick = async () => {
      const slot = document.getElementById(`p-edit-${b.dataset.pPrevrank}`);
      if (!slot) return;
      // Toggle like the other player panels: a second click closes
      // the card; a click while the first open is still loading
      // cancels it instead of opening a second copy.
      if (panelToggleClose(slot)) return;
      closeOtherAdminPanels(slot);
      slot.dataset.opening = '1';
      const { roster } = await api(`/api/leagues/${league.id}/roster`);
      if (!slot.dataset.opening) return;
      delete slot.dataset.opening;
      const p = roster.find((x) => x.person_id === +b.dataset.pPrevrank);
      if (!p) return;
      slot.innerHTML = `<div class="card">
        <label>Previous rank</label><input type="number" min="1" id="pp-rank" value="${p.previous_rank_display ?? ''}" placeholder="Blank = dash">
        <p class="fineprint">Only fills the Previous column in the standings — it does not move this player. Use it when Previous shows a dash. Blank clears it back to the dash.</p>
        <div class="btnrow"><button class="btn small" id="pp-save">Save Previous rank</button><button class="btn secondary small" id="pp-clear">Clear</button></div>
        <p class="fineprint" id="pp-err"></p></div>`;
      saveAdminPlace();
      const save = async (value) => {
        const err = document.getElementById('pp-err');
        if (value !== null && (!Number.isInteger(value) || value < 1)) { err.textContent = 'Previous rank must be a whole number of 1 or more.'; return; }
        try {
          await api(`/api/admin/leagues/${league.id}/players/${p.person_id}`, {
            method: 'PATCH', body: JSON.stringify({ previousRankDisplay: value }),
          });
          toast(value == null ? 'Previous rank cleared.' : 'Previous rank saved.');
          clearSavedAdminPanel();
          renderAdmin();
        } catch (e) { err.textContent = e.message; }
      };
      document.getElementById('pp-save').onclick = () => {
        const raw = document.getElementById('pp-rank').value.trim();
        save(raw === '' ? null : Number(raw));
      };
      document.getElementById('pp-clear').onclick = () => save(null);
    };
  });
  body.querySelectorAll('button[data-remove]').forEach((b) => {
    b.onclick = async () => {
      if (!confirm('Remove this player from this league only?')) return;
      await api(`/api/admin/leagues/${league.id}/players/${b.dataset.remove}`, { method: 'DELETE' });
      toast('Player removed from this league.');
      refreshAdminBody(leagues, league, me);
    };
  });

  // ---- standings penalties ----
  body.querySelectorAll('button[data-adj-save]').forEach((b) => {
    b.onclick = async () => {
      const val = +document.getElementById(`adj-${b.dataset.adjSave}`).value || 0;
      await api(`/api/admin/leagues/${league.id}/players/${b.dataset.adjSave}`, {
        method: 'PATCH', body: JSON.stringify({ adminPenalty: val }),
      });
      toast('Adjustment saved.');
      renderAdmin();
    };
  });

  // ---- game day tools ----
  const buildBtn = document.getElementById('gt-build');
  if (buildBtn) {
    const sid = () => document.getElementById('gt-session').value;
    buildBtn.onclick = async () => {
      const msg = document.getElementById('gt-msg');
      try {
        const r = await post(`/api/admin/leagues/${league.id}/sessions/${sid()}/build`, {});
        msg.textContent = `Schedule built: ${r.matches.filter((m) => m.kind === 'match').length} games for ${r.playerCount} players.` + (r.warnings.length ? ' ' + r.warnings.join(' ') : '');
      } catch (e) { msg.textContent = e.message; }
    };
    document.getElementById('gt-finish').onclick = async () => {
      const msg = document.getElementById('gt-msg');
      try {
        await post(`/api/admin/leagues/${league.id}/sessions/${sid()}/finish`, {});
        msg.textContent = '✓ This game day is finished.';
        renderAdmin();
      } catch (e) {
        if (e.message.includes('unscored')) {
          if (confirm(`${e.message}\n\nFinish anyway?`)) {
            try {
              await post(`/api/admin/leagues/${league.id}/sessions/${sid()}/finish`, { force: true });
              msg.textContent = '✓ This game day is finished.';
              renderAdmin();
            } catch (e2) { msg.textContent = e2.message; }
          }
        } else { msg.textContent = e.message; }
      }
    };
    document.getElementById('gt-reopen').onclick = async () => {
      const msg = document.getElementById('gt-msg');
      if (!confirm('Reopen this game day? Its rank snapshot will be removed and scores can be changed. Finish it again to re-snapshot the ranks.')) return;
      try {
        await post(`/api/admin/leagues/${league.id}/sessions/${sid()}/reopen`, {});
        msg.textContent = 'Game day reopened — finish it again to re-snapshot the ranks.';
        renderAdmin();
      } catch (e) { msg.textContent = e.message; }
    };
    const gtCancel = document.getElementById('gt-cancel');
    if (gtCancel) {
      gtCancel.onclick = async () => {
        const msg = document.getElementById('gt-msg');
        const picked = l.sessions.find((x) => String(x.id) === String(sid()));
        const label = picked ? `Session ${picked.session_number} (${fmtDateShort(picked.starts_at)})` : 'this night';
        if (!confirm(`Cancel ${label}? Opt-in closes right away and players see the cancelled banner. You can restore it here.`)) return;
        try {
          toolsSessionId = +sid();
          await post(`/api/admin/leagues/${league.id}/sessions/${sid()}/cancel`, {});
          toast('Night cancelled — opt-in is closed.');
          await renderAdmin();
          const m2 = document.getElementById('gt-msg');
          if (m2) m2.textContent = '✓ This night is cancelled. Opt-in is closed and the cancelled banner is on for players.';
        } catch (e) { msg.textContent = e.message; }
      };
    }
    const gtRestore = document.getElementById('gt-restore');
    if (gtRestore) {
      gtRestore.onclick = async () => {
        const msg = document.getElementById('gt-msg');
        if (!confirm('Restore this night? Opt-in reopens if the deadline has not passed. The announcement banner stays on — turn it off in the Announcement tab.')) return;
        try {
          toolsSessionId = +sid();
          await post(`/api/admin/leagues/${league.id}/sessions/${sid()}/restore`, {});
          toast('Night restored.');
          await renderAdmin();
          const m2 = document.getElementById('gt-msg');
          if (m2) m2.textContent = '✓ Night restored. Turn the announcement banner off in the Announcement tab when you are ready.';
        } catch (e) { msg.textContent = e.message; }
      };
    }
    document.getElementById('gt-view').onclick = () => {
      location.hash = `#/league/${league.id}/game/${sid()}?view=organizer`;
    };
    document.getElementById('gt-sheet').onclick = () => {
      window.open(`/check-in-sheet.html?league=${league.id}&session=${sid()}`, '_blank');
    };
    // ---- court sizes: set the courts up by size (Alan, 2026-12-07) ----
    // Type the sizes (e.g. 5-5-6-6-6); the opted-in players for the
    // picked game day fill the courts in standings order, best players
    // on Court 1 first. Saving builds the schedule from those courts.
    // No player is moved by name — only the sizes are set.
    const sizesInput = document.getElementById('gt-sizes');
    if (sizesInput) {
      let csPlayers = null; // opted-in players for the picked session, rank order
      const csMsg = () => document.getElementById('gt-sizes-msg');
      const csPreview = () => document.getElementById('gt-sizes-preview');
      const csSave = () => document.getElementById('gt-sizes-save');
      const renderCs = () => {
        const input = document.getElementById('gt-sizes');
        const msgEl = csMsg();
        const prevEl = csPreview();
        const saveEl = csSave();
        if (!input || !msgEl || !prevEl || !saveEl) return;
        if (!csPlayers) { msgEl.textContent = 'Loading the opted-in players…'; prevEl.innerHTML = ''; saveEl.disabled = true; return; }
        if (!csPlayers.length) { msgEl.textContent = 'Nobody is opted in for this game day yet.'; prevEl.innerHTML = ''; saveEl.disabled = true; return; }
        const raw = input.value;
        const sizes = parseCourtSizes(raw);
        const err = raw.trim() && !sizes ? 'Use numbers separated by dashes, e.g. 5-5-6-6-6.' : courtSizesError(sizes, csPlayers.length);
        msgEl.textContent = err || `${csPlayers.length} opted in — sizes add up to ${sizes.reduce((a, b) => a + b, 0)}.`;
        saveEl.disabled = !!err;
        if (err || !sizes) { prevEl.innerHTML = ''; return; }
        const courts = sliceCourtsBySizes(csPlayers, sizes);
        prevEl.innerHTML = courts.map((members, ci) => {
          const best = ci === 0 ? ' · Best play' : '';
          return `<div class="cs-court"><h4>Court ${ci + 1} · ${members.length} players${best}</h4>` +
            members.map((p) => `<div class="cs-player"><span class="cs-rank">${p.rank ?? ''}</span> ${esc(p.name)}</div>`).join('') + '</div>';
        }).join('');
      };
      const loadCs = async () => {
        csPlayers = null;
        renderCs();
        try {
          const data = await api(`/api/leagues/${league.id}/sessions/${sid()}`);
          csPlayers = (data.playing || []).slice().sort((a, b) => (a.rank ?? 999) - (b.rank ?? 999));
          const input = document.getElementById('gt-sizes');
          if (input) {
            const draft = courtSizesDraft[sid()];
            input.value = draft != null ? formatCourtSizes(draft) : autoCourtSizes(csPlayers.length).join('-');
          }
          renderCs();
        } catch (e) {
          const msgEl = csMsg();
          if (msgEl) msgEl.textContent = e.message;
        }
      };
      sizesInput.oninput = () => {
        // Auto-format as Alan types: digits only in, dashes between them.
        const formatted = formatCourtSizes(sizesInput.value);
        if (formatted !== sizesInput.value) {
          sizesInput.value = formatted;
          try { sizesInput.setSelectionRange(formatted.length, formatted.length); } catch (e) {}
        }
        courtSizesDraft[sid()] = sizesInput.value;
        renderCs();
      };
      const csSaveBtn = document.getElementById('gt-sizes-save');
      if (csSaveBtn) {
        csSaveBtn.onclick = async () => {
          const msg = document.getElementById('gt-msg');
          const sizes = parseCourtSizes(sizesInput.value);
          if (!sizes) return;
          try {
            const r = await post(`/api/admin/leagues/${league.id}/sessions/${sid()}/build`, { sizes });
            msg.textContent = `Schedule built from your courts (${sizes.join('-')}): ${r.matches.filter((m) => m.kind === 'match').length} games for ${r.playerCount} players.` + (r.warnings.length ? ' ' + r.warnings.join(' ') : '');
            toast('Courts saved.');
          } catch (e) { msg.textContent = e.message; }
        };
      }
      const csResetBtn = document.getElementById('gt-sizes-reset');
      if (csResetBtn) {
        csResetBtn.onclick = () => {
          if (!csPlayers) return;
          delete courtSizesDraft[sid()];
          sizesInput.value = autoCourtSizes(csPlayers.length).join('-');
          renderCs();
        };
      }
      loadCs();
    }
    document.getElementById('gt-alldays').onclick = async () => {
      const l = await api(`/api/leagues/${league.id}`);
      openAllDays(l.league, l.sessions);
    };
    const moveBtn = document.getElementById('gt-move');
    if (moveBtn) {
      moveBtn.onclick = async () => {
        const msg = document.getElementById('gt-move-msg');
        const sid = +document.getElementById('gt-move-session').value;
        const newDate = document.getElementById('gt-move-date').value;
        if (!newDate) { msg.textContent = 'Pick a new date first.'; return; }
        try {
          const r = await api(`/api/admin/leagues/${league.id}/sessions/${sid}/date`, { method: 'PATCH', body: JSON.stringify({ gameDate: newDate }) });
          const moved = r.sessions.find((s) => s.id === sid);
          const later = r.sessions.filter((s) => s.session_number > moved.session_number);
          const summary = `Week ${moved.session_number} moved to ${fmtDateShort(moved.date)}.` +
            (later.length ? ` Weeks ${later[0].session_number}–${later[later.length - 1].session_number} shifted to ${later.map((s) => fmtDateShort(s.date)).join(', ')}.` : '') +
            ` Opt-ins were cleared for the moved night${later.length ? ' and every night that shifted' : ''} — players opt in again for the new dates.`;
          toast('Game day moved.');
          await renderAdmin();
          const m2 = document.getElementById('gt-move-msg');
          if (m2) m2.textContent = summary;
        } catch (e) { msg.textContent = e.message; }
      };
    }
    // ---- per-night start time (Alan, 2026-12-09) ----
    // Set the picked game day's start time on its own — the other nights
    // keep theirs, and the opt-in deadline follows the new time.
    // The time is a dropdown, not a native time input: Alan read 6:30 PM
    // as AM in the native box, so every option shows plain 12-hour words
    // ("9:00 AM", "6:30 PM"). The big "That is …" readout under it updates
    // live as the dropdown changes.
    const timeSelect = document.getElementById('gt-time');
    if (timeSelect) {
      timeSelect.onchange = () => {
        const ro = document.getElementById('gt-time-readout');
        if (ro) ro.textContent = fmtTimeInput(timeSelect.value) || '—';
      };
    }
    const timeBtn = document.getElementById('gt-time-set');
    if (timeBtn) {
      timeBtn.onclick = async () => {
        const msg = document.getElementById('gt-time-msg');
        const time = document.getElementById('gt-time').value;
        if (!time) { msg.textContent = 'Pick a time first.'; return; }
        try {
          const r = await api(`/api/admin/leagues/${league.id}/sessions/${sid()}/time`, { method: 'PATCH', body: JSON.stringify({ time }) });
          toast('Start time set.');
          await renderAdmin();
          const m2 = document.getElementById('gt-time-msg');
          if (m2) m2.textContent = `Session ${r.session.session_number} now starts at ${fmtTimeShort(r.session.starts_at)} on ${fmtDateShort(r.session.date)}. Opt-in closes 3 hours before.`;
        } catch (e) { msg.textContent = e.message; }
      };
    }

    // ---- game day tools tabs: Game day / Courts & scores / Announcement ----
    // Tab clicks only swap which panel shows — no re-render, so anything
    // typed in the Announcement form stays put.
    document.querySelectorAll('[data-gt-tab]').forEach((b) => {
      b.onclick = () => {
        toolsTab = b.dataset.gtTab;
        document.querySelectorAll('[data-gt-tab]').forEach((x) => x.classList.toggle('active', x === b));
        for (const k of ['gameday', 'courts', 'announce']) {
          const p = document.getElementById(`gt-panel-${k}`);
          if (p) p.hidden = k !== toolsTab;
        }
      };
    });
    // The Game day picker is shared by all three tabs — changing it
    // re-renders the tools so the Announcement form shows that night's
    // saved wording (or the defaults). The pick sticks via toolsSessionId.
    const gtSession = document.getElementById('gt-session');
    if (gtSession) {
      gtSession.onchange = () => {
        toolsSessionId = +gtSession.value;
        renderAdminBody(leagues, league, me);
      };
    }

    // ---- announcement banner (Game day tools → Announcement) ----
    const annSave = document.getElementById('ann-save');
    if (annSave) {
      const annSid = () => +document.getElementById('gt-session').value;
      const annSessionNow = () => l.sessions.find((s) => s.id === annSid());
      const annStateLine = (on) => {
        const s = annSessionNow();
        return s ? `Announcement is ${on ? 'ON' : 'OFF'} for Session ${s.session_number} — ${fmtDateShort(s.starts_at)}.` : '';
      };
      const annWordingSel = document.getElementById('ann-wording');
      const readAnnForm = () => {
        const borderBtn = document.querySelector('[data-ann-border][aria-pressed="true"]');
        const boxBtn = document.querySelector('[data-ann-box][aria-pressed="true"]');
        return {
          enabled: document.getElementById('ann-onoff').getAttribute('aria-checked') === 'true',
          border: borderBtn ? borderBtn.dataset.annBorder : 'redwhite',
          boxColor: boxBtn ? boxBtn.dataset.annBox : 'red',
          kicker: document.getElementById('ann-kicker').value,
          headline: document.getElementById('ann-headline').value,
          details: document.getElementById('ann-details').value,
          buttonText: document.getElementById('ann-button').value,
          showButton: document.getElementById('ann-show-button').checked,
          // Which template + wording the form is on. Saved into the
          // draft so a re-render keeps the dropdown in place; the save
          // endpoint ignores these two fields.
          template: annWordingSel && annWordingSel.dataset.annTpl ? annWordingSel.dataset.annTpl : undefined,
          wording: annWordingSel ? annWordingSel.value : undefined,
        };
      };
      const saveAnnDraft = () => saveAnnouncementDraft(annSid(), readAnnForm());
      const annOnOff = document.getElementById('ann-onoff');
      const annState = document.getElementById('ann-state');
      annOnOff.onclick = () => {
        const on = annOnOff.getAttribute('aria-checked') !== 'true';
        annOnOff.setAttribute('aria-checked', on ? 'true' : 'false');
        if (annState) annState.textContent = annStateLine(on);
        saveAnnDraft();
      };
      // Wording dropdown: one set of wordings per template. Picking a
      // variation fills headline + details + button and the template's
      // border + box; the kicker is never touched. The pick is saved in
      // the draft (via readAnnForm's template/wording) so a re-render
      // keeps the dropdown on the same template + wording. Hand-editing
      // the words after picking a variation leaves the dropdown alone.
      const annPopulateWording = (tplKey, label) => {
        if (!annWordingSel) return;
        const list = ANNOUNCEMENT_WORDINGS[tplKey] || [];
        annWordingSel.innerHTML = list.map((w) => `<option value="${esc(w.label)}">${esc(w.label)}</option>`).join('');
        annWordingSel.dataset.annTpl = tplKey;
        const pick = list.find((w) => w.label === label) || list[0];
        if (pick) annWordingSel.value = pick.label;
      };
      const annFillWording = (tplKey, label) => {
        const next = announcementWithWording(readAnnForm(), tplKey, label);
        document.querySelectorAll('[data-ann-border]').forEach((x) => x.setAttribute('aria-pressed', x.dataset.annBorder === next.border ? 'true' : 'false'));
        document.querySelectorAll('[data-ann-box]').forEach((x) => x.setAttribute('aria-pressed', x.dataset.annBox === next.box ? 'true' : 'false'));
        document.getElementById('ann-headline').value = next.headline;
        document.getElementById('ann-details').value = next.details;
        document.getElementById('ann-button').value = next.buttonText;
        if (annWordingSel) {
          annWordingSel.dataset.annTpl = tplKey;
          annWordingSel.value = next.wording;
        }
        // A template turns the announcement on; the kicker is never changed.
        if (annOnOff.getAttribute('aria-checked') !== 'true') {
          annOnOff.setAttribute('aria-checked', 'true');
          if (annState) annState.textContent = annStateLine(true);
        }
        saveAnnDraft();
      };
      document.querySelectorAll('[data-ann-tpl]').forEach((b) => {
        b.onclick = () => {
          const key = b.dataset.annTpl;
          if (!ANNOUNCEMENT_TEMPLATES[key]) return;
          annPopulateWording(key, null);
          annFillWording(key, null);
        };
      });
      if (annWordingSel) {
        annWordingSel.addEventListener('change', () => {
          annFillWording(annWordingSel.dataset.annTpl, annWordingSel.value);
        });
      }
      document.querySelectorAll('[data-ann-border]').forEach((b) => {
        b.onclick = () => {
          document.querySelectorAll('[data-ann-border]').forEach((x) => x.setAttribute('aria-pressed', x === b ? 'true' : 'false'));
          saveAnnDraft();
        };
      });
      document.querySelectorAll('[data-ann-box]').forEach((b) => {
        b.onclick = () => {
          document.querySelectorAll('[data-ann-box]').forEach((x) => x.setAttribute('aria-pressed', x === b ? 'true' : 'false'));
          saveAnnDraft();
        };
      });
      ['ann-kicker', 'ann-headline', 'ann-details', 'ann-button'].forEach((id) => {
        document.getElementById(id).addEventListener('input', saveAnnDraft);
      });
      document.getElementById('ann-show-button').addEventListener('change', saveAnnDraft);
      annSave.onclick = async () => {
        const msg = document.getElementById('ann-msg');
        try {
          const r = await post(`/api/admin/leagues/${league.id}/sessions/${annSid()}/announcement`, readAnnForm());
          clearAnnouncementDraft(annSid());
          const savedText = r.announcement.enabled
            ? 'Saved — players see it on the landing page now.'
            : 'Saved, but switched off — players see the normal page.';
          msg.textContent = savedText;
          // Refresh the saved value the form shows, without losing the tab.
          await renderAdminBody(leagues, league, me);
          const m2 = document.getElementById('ann-msg');
          if (m2) m2.textContent = savedText;
        } catch (e) { msg.textContent = e.message; }
      };
    }
  }

  // ---- announce ----
  const anGen = document.getElementById('an-gen');
  if (anGen) {
    document.querySelectorAll('input[name="an-mode"]').forEach((r) => {
      r.onchange = () => {
        const one = document.querySelector('input[name="an-mode"]:checked').value === 'one';
        const sel = document.getElementById('an-league');
        if (sel) sel.disabled = !one;
      };
    });
    anGen.onclick = async () => {
      const out = document.getElementById('an-out');
      const mode = document.querySelector('input[name="an-mode"]:checked').value;
      try {
        if (mode === 'all') {
          const data = await api('/api/admin/announce-all');
          lastAnnounce = { mode, data };
          out.innerHTML = announceAllHtml(data);
        } else if (mode === 'join') {
          const data = await api('/api/admin/announce-all');
          lastAnnounce = { mode, data };
          out.innerHTML = announceJoinHtml(data);
        } else {
          const lid = +document.getElementById('an-league').value;
          const data = await api(`/api/admin/leagues/${lid}/announce`);
          lastAnnounce = { mode, data };
          out.innerHTML = announceHtml({ ...data, free: announceFreeLeague });
        }
        wireAnnounceCopy();
      } catch (e) { out.innerHTML = `<div class="banner warn">${esc(e.message)}</div>`; }
    };
    // Free-league checkbox: only the single-league draft carries a fee
    // line, so only it re-renders when the box flips (and only when its
    // draft is already on screen).
    const anFree = document.getElementById('an-free');
    if (anFree) {
      anFree.onchange = () => {
        announceFreeLeague = anFree.checked;
        const out = document.getElementById('an-out');
        if (out && lastAnnounce && lastAnnounce.mode === 'one' && document.getElementById('an-email-body')) {
          out.innerHTML = announceHtml({ ...lastAnnounce.data, free: announceFreeLeague });
          wireAnnounceCopy();
        }
      };
    }
  }

  // ---- custom message: pick recipients, send by text ----
  const cmSend = document.getElementById('cm-send');
  if (cmSend) {
    const cmPicks = () => Array.from(document.querySelectorAll('.cm-pick'));
    // Remember the message text as Alan types it, so it survives a
    // re-render even before he sends it. Picks are never remembered.
    const cmTextEl = document.getElementById('cm-text');
    if (cmTextEl) cmTextEl.addEventListener('input', () => saveCustomMessageText(cmTextEl.value));
    const cmUpdate = () => {
      const n = cmPicks().filter((c) => c.checked).length;
      const el = document.getElementById('cm-count');
      if (el) el.textContent = `${n} picked`;
    };
    cmPicks().forEach((c) => { c.onchange = cmUpdate; });
    document.getElementById('cm-just-me').onclick = () => {
      const mine = cmPicks().find((c) => c.dataset.me === '1');
      cmPicks().forEach((c) => { c.checked = c === mine; });
      const msg = document.getElementById('cm-msg');
      if (!mine && msg) msg.textContent = 'Could not tell which member you are — pick your name from the list.';
      cmUpdate();
    };
    document.getElementById('cm-everyone').onclick = () => { cmPicks().forEach((c) => { c.checked = true; }); cmUpdate(); };
    document.getElementById('cm-clear').onclick = () => { cmPicks().forEach((c) => { c.checked = false; }); cmUpdate(); };
    // Per-group picks (Alan, 2026-12-10): one tap picks exactly the
    // group he can text from the device he's on — iPhone from the
    // desktop, Android from his iPhone. Like "Just me", this replaces
    // the current picks with just that group.
    document.getElementById('cm-all-iphone').onclick = () => { cmPicks().forEach((c) => { c.checked = c.dataset.group === 'iphone'; }); cmUpdate(); };
    document.getElementById('cm-all-android').onclick = () => { cmPicks().forEach((c) => { c.checked = c.dataset.group === 'android'; }); cmUpdate(); };
    cmSend.onclick = () => {
      const text = document.getElementById('cm-text').value.trim();
      const phones = cmPicks().filter((c) => c.checked).map((c) => c.value);
      const msg = document.getElementById('cm-msg');
      if (!text) { if (msg) msg.textContent = 'Type the message first.'; return; }
      if (!phones.length) { if (msg) msg.textContent = 'Pick at least one person.'; return; }
      if (msg) msg.textContent = '';
      saveCustomMessageText(text);
      location.href = smsHref(phones, text);
    };
  }

  // ---- links to send out: copy, save, delete ----
  // Save and Delete re-render just the Admin body (refreshAdminBody), so
  // the page stays where it is — the same pattern as the Registrations
  // buttons, which used to rebuild the whole page and throw the scroll
  // back to the top.
  body.querySelectorAll('button[data-sl-copy]').forEach((b) => {
    b.onclick = async () => {
      try {
        await navigator.clipboard.writeText(b.dataset.slCopy);
        toast('Link copied.');
        b.textContent = 'Copied';
        setTimeout(() => { b.textContent = 'Copy'; }, 1500);
      } catch {
        toast('Copy didn\'t work — long-press the link to copy it.');
      }
    };
  });
  body.querySelectorAll('button[data-sl-del]').forEach((b) => {
    b.onclick = async () => {
      if (!confirm('Delete this link?')) return;
      await api(`/api/admin/saved-links/${b.dataset.slDel}`, { method: 'DELETE' });
      toast('Link deleted.');
      refreshAdminBody(leagues, league, me);
    };
  });
  const slSave = document.getElementById('sl-save');
  if (slSave) {
    slSave.onclick = async () => {
      const label = document.getElementById('sl-label').value.trim();
      const category = document.getElementById('sl-cat').value.trim();
      const url = document.getElementById('sl-url').value.trim();
      const msg = document.getElementById('sl-msg');
      try {
        await post('/api/admin/saved-links', { label, url, category });
        toast('Link saved.');
        refreshAdminBody(leagues, league, me);
      } catch (e) { if (msg) msg.textContent = e.message; }
    };
  }

  // ---- admin activity: refresh every 30 seconds while on the Admin page ----
  // The tabs re-render, keeping the open tab, so typing in a passcode box
  // (or anything else on the page) is never disturbed. render() clears this interval on route change, as it does
  // for the game-day refresh. If the section is closed the wrapper is not
  // in the DOM and the cycle is skipped.
  clearInterval(refreshTimer);
  refreshTimer = setInterval(async () => {
    const wrap = document.getElementById('admin-activity');
    if (wrap) {
      try {
        const { activity: fresh } = await api('/api/admin/activity');
        lastActivityEntries = fresh;
        renderActivitySection();
      } catch { /* poll quietly fails; the next cycle retries */ }
    }
    // Alert states: a new sign-up lands while Alan sits on the Admin
    // page and the triangles light up without a refresh — the
    // Registrations + Members badges and the stripe frames on the
    // Registration / Registrations / Members sections. Badge- and
    // class-only patches — never a body re-render, so scroll and open
    // sections stay put. Runs even when the activity section is closed.
    // Admin alerts: the red dot on the header ADMIN tab and the "N new"
    // badges on the Members / Round Robin headers stay current while
    // Alan sits on the page. League-independent, so it runs even with
    // no league live; a failed fetch just skips this cycle.
    try {
      const freshAlerts = await api('/api/admin/alerts');
      updateAdminAlertBadges(freshAlerts);
    } catch { /* poll quietly fails; the next cycle retries */ }
    if (league) {
      try {
        const [freshRegs, freshRoster, freshWaiting, freshMembers, freshDetail] = await Promise.all([
          api(`/api/admin/leagues/${league.id}/registrations`),
          api(`/api/leagues/${league.id}/roster`),
          api('/api/admin/registrations/waiting'),
          api('/api/admin/members'),
          api(`/api/leagues/${league.id}`),
        ]);
        updateAdminAlertStates({
          registrations: freshRegs.registrations,
          roster: freshRoster.roster,
          waiting: freshWaiting.waiting,
          members: freshMembers.members,
          league,
          leagueDetail: freshDetail,
        });
      } catch { /* poll quietly fails; the next cycle retries */ }
    }
  }, 30000);
}

// Announce drafts: whether the single-league draft leaves the fee out
// (a free league / test run). Module state so it survives Admin
// re-renders within the page session; never persisted, defaults off.
// lastAnnounce is the last draft "Write the announcement" fetched, so
// flipping the Free checkbox can re-render it without another fetch.
let announceFreeLeague = false;
let lastAnnounce = null;

// ---------- announce drafts (client-side; nothing is sent) ----------
// ---------- Announce draft (single league; pure) ----------
// The drafts are built from the nights the players actually see —
// visibleSessions() drops the auto-filled filler weeks that pad a season
// to 8, so a picked set of 5 nights is announced as 5 nights ending on
// the last picked night, not as "8 weeks" ending on a filler date. The
// weekday word comes from those nights too: one shared weekday keeps its
// word ("Saturdays"), mixed weekdays get no day word at all.
// A free league (a test run) leaves the fee out entirely; the checkbox
// in the Announce section controls it per announcement. Extracted by
// scripts/test-announce-draft.js — keep the markers.
// ---------- Announce draft helpers (extracted by test-announce-draft.js) ----------
function announceNightsLabel(n) {
  if (n === 8) return '8 weeks';
  if (n === 1) return '1 night';
  return `${n} nights`;
}

// The weekday word for the header ("Saturdays"), from the nights the
// players see. Returns null when the nights fall on different weekdays
// (or there are no visible sessions) — the drafts then give just the time.
function announceDayLabel(shown) {
  if (!shown.length) return null;
  const days = new Set(shown.map((s) => asLocalDate(s.date).getDay()));
  if (days.size !== 1) return null;
  return `${asLocalDate(shown[0].date).toLocaleDateString('en-US', { weekday: 'long' })}s`;
}

// First and last night the players see, as date strings for fmtDateShort.
// Falls back to the league's stored start/stop when there are no visible
// sessions at all.
function announceDateRange(shown, league) {
  if (!shown.length) return { start: league.start_date, end: league.stop_date };
  return { start: shown[0].date, end: shown[shown.length - 1].date };
}

// The draft wording for one league: subject, plain-text email, rich email
// body and text message. free=false reproduces today's draft exactly for
// a full 8-week league (same weekday, same dates, same fee line).
function announceDraft({ league, sessions, free = false }) {
  const shown = [...visibleSessions(sessions)].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const dayLines = shown.map((s) => {
    const d = asLocalDate(s.date);
    return d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
  });
  const subject = `New MPA league: ${league.name} — join now`;
  const dayLabel = shown.length ? announceDayLabel(shown) : `${league.day}s`;
  const range = announceDateRange(shown, league);
  const time = fmtClock(league.time);
  const dayTime = dayLabel ? `${dayLabel} at ${time}` : time;
  const headerLine = `${dayTime} · Season ${league.season || 'not set'} · ${fmtDateShort(range.start)} – ${fmtDateShort(range.end)}`;
  const nightsLabel = shown.length ? announceNightsLabel(shown.length) : '8 weeks';
  const closeLineText = league.registration_close_date
    ? `Registration closes ${registrationCloseLabel(league.registration_close_date)}, or when it fills at ${league.max_players || 36} players — once closed, no one is let in until the next league.`
    : null;
  const feeLineText = free
    ? `It's free — nothing to pay for this league.`
    : `Joining costs $20 (YMCA member) / $40 (non-member), paid on ReClique: ${RECLIQUE_URL}`;
  const feeLineHtml = free
    ? `<p>It's free — nothing to pay for this league.</p>`
    : `<p>Joining costs $20 (YMCA member) / $40 (non-member), paid on ReClique: <a href="${RECLIQUE_URL}">${RECLIQUE_URL}</a></p>`;
  const emailText = [
    `A new MPA league is open: ${league.name}`,
    ``,
    `${league.type} · Skill ${league.skill} · ${league.format}`,
    headerLine,
    `At the YMCA, 601 26th Ave SE, Moultrie, GA 31768`,
    ``,
    `Game days:`,
    ...dayLines.map((d) => `• ${d} at ${time}`),
    ``,
    feeLineText,
    ``,
    `Three steps to join:`,
    `1. Get a free DUPR account: ${DUPR_SIGNUP_URL}`,
    `2. Become a free MPA member`,
    `3. Join the league — sign up here: ${APP_URL}/#/join/${league.id}`,
    ``,
    `Tip: if the DUPR link won't open from your email or text, copy it and paste it into Safari.`,
    ``,
    `Moultrie Pickleball Association`,
  ].join('\n');
  const emailBodyHtml = [
    `<p><strong>A new MPA league is open: ${esc(league.name)}</strong></p>`,
    `<p>${esc(league.type)} · Skill ${esc(league.skill)} · ${esc(league.format)}<br>${esc(dayTime)} · Season ${esc(league.season || 'not set')} · ${fmtDateShort(range.start)} – ${fmtDateShort(range.end)}<br>At the YMCA, 601 26th Ave SE, Moultrie, GA 31768</p>`,
    `<p><strong>Game days:</strong><br>${dayLines.map((d) => `• ${esc(d)} at ${esc(time)}`).join('<br>')}</p>`,
    feeLineHtml,
    ...(closeLineText ? [`<p>${esc(closeLineText)}</p>`] : []),
    `<p><strong>Three steps to join:</strong><br>1. Get a free DUPR account: <a href="${DUPR_SIGNUP_URL}">${DUPR_SIGNUP_URL}</a><br>2. Become a free MPA member<br>3. Join the league — sign up here: <a href="${APP_URL}/#/join/${league.id}">${APP_URL}/#/join/${league.id}</a></p>`,
    `<p><em>Tip: if the DUPR link won't open from your email or text, copy it and paste it into Safari.</em></p>`,
    `<p>Moultrie Pickleball Association</p>`,
  ].join('');
  const textDayTime = dayLabel ? `${dayLabel} ${time}` : time;
  const textDraft = [
    `New MPA league: ${league.name} — ${league.format}, ${textDayTime} at the YMCA in Moultrie.`,
    `Starts ${fmtDateShort(range.start)}, ${nightsLabel}. ${free ? 'Free.' : '$20 member / $40 non-member.'}`,
    `Sign up (about 2 minutes): ${APP_URL}/#/join/${league.id}`,
    `Need a DUPR account first (free): ${DUPR_SIGNUP_URL}`,
    `Tip: if the DUPR link won't open from your email or text, copy it and paste it into Safari.`,
    `— Moultrie Pickleball Association`,
  ].join('\n');
  return { subject, emailText, emailBodyHtml, textDraft };
}

function announceHtml({ league, sessions, members, memberCount, withEmail, withPhone, free = false }) {
  const { subject, emailText, emailBodyHtml, textDraft } = announceDraft({ league, sessions, free });
  const emails = members.filter((m) => m.email).map((m) => m.email).join(', ');
  const phones = members.filter((m) => m.phone).map((m) => m.phone).join(', ');
  return `
    <div class="card"><h3>Email draft</h3>
      <label>Subject</label><input type="text" id="an-subject" value="${esc(subject)}" readonly>
      <div class="btnrow"><button class="btn secondary small" id="an-copy-subject">Copy subject</button>
      <button class="btn small" id="an-copy-email">Copy email</button>${emails ? `<a class="btn small" href="mailto:${esc(emails.replace(/ /g, ''))}?subject=${encodeURIComponent(subject)}&amp;body=${encodeURIComponent(emailText)}">Send by email</a>` : ''}</div>
      <div class="draft" id="an-email-body">${emailBodyHtml}</div>
      <p class="fineprint">Copy keeps the links clickable when pasted into email.</p>
    </div>
    <div class="card"><h3>Text message draft</h3>
      <pre class="draft-text" id="an-text-body">${esc(textDraft)}</pre>
      <div class="btnrow"><button class="btn small" id="an-copy-text">Copy text</button>${phones ? `<a class="btn small" href="${esc(smsHref(members.filter((m) => m.phone).map((m) => m.phone), textDraft))}">Send by text</a>` : ''}</div>
    </div>
    <div class="card"><h3>Who it goes to — MPA members (${memberCount})</h3>
      <p class="muted small">${withEmail} with an email on file · ${withPhone} with a phone number</p>
      <div class="btnrow">
        <button class="btn secondary small" id="an-copy-emails" ${emails ? '' : 'disabled'}>Copy email addresses</button>
        <button class="btn secondary small" id="an-copy-phones" ${phones ? '' : 'disabled'}>Copy phone numbers</button>
      </div>
      <p class="fineprint">Nothing is sent by the app — copy the drafts and send them from your own email or phone.</p>
    </div>
    <div id="an-data" data-emails="${esc(emails)}" data-phones="${esc(phones)}" data-email-text="${esc(emailText)}" hidden></div>`;
}
// ---------- /Announce draft helpers ----------

// ---------- all-leagues announcement (client-side; nothing is sent) ----------
// Lists every league with registration open, so each person picks the one
// for their skill and taps through to that league's join page. Same card
// structure and ids as announceHtml, so the copy buttons wire up the same.
function announceAllHtml({ leagues, members, memberCount, withEmail, withPhone }) {
  const open = leagues.filter((l) => registrationStateOf(l).open);
  const subject = `New MPA leagues are open — pick yours and join`;
  const leagueLines = open.map((l) =>
    `• ${l.name} — ${l.type} · Skill ${l.skill} · ${l.format} · ${l.day}s ${fmtClock(l.time)} · ${fmtDateShort(l.start_date)} – ${fmtDateShort(l.stop_date)} · ${l.player_count ?? ''} player(s)${l.registration_close_date ? ` · Registration closes ${registrationCloseLabel(l.registration_close_date)}, or when it fills at ${l.max_players || 36}` : ''} — Join: ${APP_URL}/#/join/${l.id}`
  );
  const emailText = [
    `New MPA leagues are open — pick the one for your skill and join.`,
    ``,
    ...(open.length ? leagueLines : [`No leagues are open for registration right now — check back soon.`]),
    ``,
    `Joining costs $20 (YMCA member) / $40 (non-member), paid on ReClique: ${RECLIQUE_URL}`,
    ``,
    `Three steps to join:`,
    `1. Get a free DUPR account: ${DUPR_SIGNUP_URL}`,
    `2. Become a free MPA member`,
    `3. Pick your league and join: ${APP_URL}/`,
    ``,
    `Tip: if the DUPR link won't open from your email or text, copy it and paste it into Safari.`,
    ``,
    `Moultrie Pickleball Association`,
  ].join('\n');
  const emailBodyHtml = [
    `<p><strong>New MPA leagues are open — pick the one for your skill and join.</strong></p>`,
    ...(open.length ? [`<p>${open.map((l) => `• <strong>${esc(l.name)}</strong> — ${esc(l.type)} · Skill ${esc(l.skill)} · ${esc(l.format)}<br>${esc(l.day)}s ${esc(fmtClock(l.time))} · ${fmtDateShort(l.start_date)} – ${fmtDateShort(l.stop_date)} · ${l.player_count ?? ''} player(s)<br>Join: <a href="${APP_URL}/#/join/${l.id}">${APP_URL}/#/join/${l.id}</a>`).join('<br><br>')}</p>`] : [`<p>No leagues are open for registration right now — check back soon.</p>`]),
    `<p>Joining costs $20 (YMCA member) / $40 (non-member), paid on ReClique: <a href="${RECLIQUE_URL}">${RECLIQUE_URL}</a></p>`,
    `<p><strong>Three steps to join:</strong><br>1. Get a free DUPR account: <a href="${DUPR_SIGNUP_URL}">${DUPR_SIGNUP_URL}</a><br>2. Become a free MPA member<br>3. Pick your league and join: <a href="${APP_URL}/">${APP_URL}/</a></p>`,
    `<p><em>Tip: if the DUPR link won't open from your email or text, copy it and paste it into Safari.</em></p>`,
    `<p>Moultrie Pickleball Association</p>`,
  ].join('');
  const textDraft = [
    `New MPA leagues are open — pick the one for your skill and join.`,
    ...open.map((l) => `• ${l.name} (${l.skill}, ${l.day}s ${fmtClock(l.time)})`),
    `See them all and join: ${APP_URL}/`,
    `$20 member / $40 non-member. Need a DUPR account first (free): ${DUPR_SIGNUP_URL}`,
    `Tip: if the DUPR link won't open from your email or text, copy it and paste it into Safari.`,
    `— Moultrie Pickleball Association`,
  ].join('\n');
  const emails = members.filter((m) => m.email).map((m) => m.email).join(', ');
  const phones = members.filter((m) => m.phone).map((m) => m.phone).join(', ');
  return `
    <div class="card"><h3>Email draft — all open leagues (${open.length})</h3>
      <label>Subject</label><input type="text" id="an-subject" value="${esc(subject)}" readonly>
      <div class="btnrow"><button class="btn secondary small" id="an-copy-subject">Copy subject</button>
      <button class="btn small" id="an-copy-email">Copy email</button>${emails ? `<a class="btn small" href="mailto:${esc(emails.replace(/ /g, ''))}?subject=${encodeURIComponent(subject)}&amp;body=${encodeURIComponent(emailText)}">Send by email</a>` : ''}</div>
      <div class="draft" id="an-email-body">${emailBodyHtml}</div>
      <p class="fineprint">Copy keeps the links clickable when pasted into email.</p>
    </div>
    <div class="card"><h3>Text message draft</h3>
      <pre class="draft-text" id="an-text-body">${esc(textDraft)}</pre>
      <div class="btnrow"><button class="btn small" id="an-copy-text">Copy text</button>${phones ? `<a class="btn small" href="${esc(smsHref(members.filter((m) => m.phone).map((m) => m.phone), textDraft))}">Send by text</a>` : ''}</div>
    </div>
    <div class="card"><h3>Who it goes to — MPA members (${memberCount})</h3>
      <p class="muted small">${withEmail} with an email on file · ${withPhone} with a phone number</p>
      <div class="btnrow">
        <button class="btn secondary small" id="an-copy-emails" ${emails ? '' : 'disabled'}>Copy email addresses</button>
        <button class="btn secondary small" id="an-copy-phones" ${phones ? '' : 'disabled'}>Copy phone numbers</button>
      </div>
      <p class="fineprint">Nothing is sent by the app — copy the drafts and send them from your own email or phone.</p>
    </div>
    <div id="an-data" data-emails="${esc(emails)}" data-phones="${esc(phones)}" data-email-text="${esc(emailText)}" hidden></div>`;
}

// ---------- Join MPA invitation (client-side; nothing is sent) ----------
// A general invite to join the association — no league attached. Same card
// structure and ids as the other drafts, so the copy and send buttons wire
// up the same, plus an "Invite someone new" card that texts the invite to
// a phone number typed in by the organizer.
function announceJoinHtml({ members, memberCount, withEmail, withPhone }) {
  const subject = `Join the Moultrie Pickleball Association — free to join`;
  const emailText = [
    `Join the Moultrie Pickleball Association — membership is free.`,
    ``,
    `MPA ladder leagues are in the works at the YMCA in Moultrie, GA — Coed Doubles, Women's Doubles, and more, for every skill level. Join now and pick the league for your skill when play starts.`,
    ``,
    `Two steps to join:`,
    `1. Get a free DUPR account: ${DUPR_SIGNUP_URL}`,
    `2. Become a free MPA member`,
    ``,
    `If you can't open DUPR, you can rate yourself instead when you join.`,
    ``,
    `Playing in an MPA league won't change your DUPR rating — league scores stay here and are never sent to DUPR.`,
    ``,
    `Join here: ${APP_URL}/`,
    ``,

    `Tip: if the DUPR link won't open from your email or text, copy it and paste it into Safari.`,
    ``,
    `Moultrie Pickleball Association`,
  ].join('\n');
  const emailBodyHtml = [
    `<p><strong>Join the Moultrie Pickleball Association — membership is free.</strong></p>`,
    `<p>MPA ladder leagues are in the works at the YMCA in Moultrie, GA — Coed Doubles, Women's Doubles, and more, for every skill level. Join now and pick the league for your skill when play starts.</p>`,
    `<p><strong>Two steps to join:</strong><br>1. Get a free DUPR account: <a href="${DUPR_SIGNUP_URL}">${DUPR_SIGNUP_URL}</a><br>2. Become a free MPA member</p>`,
    `<p>If you can't open DUPR, you can rate yourself instead when you join.</p>`,
    `<p>Playing in an MPA league won't change your DUPR rating — league scores stay here and are never sent to DUPR.</p>`,
    `<p>Join here: <a href="${APP_URL}/">${APP_URL}/</a></p>`,
    `<p><em>Tip: if the DUPR link won't open from your email or text, copy it and paste it into Safari.</em></p>`,
    `<p>Moultrie Pickleball Association</p>`,
  ].join('');
  const textDraft = [
    `Join the Moultrie Pickleball Association — it's free.`,
    `1. Get a free DUPR account: ${DUPR_SIGNUP_URL}`,
    `2. Become a free MPA member`,
    `If you can't open DUPR, you can rate yourself instead when you join.`,
    `League play won't change your DUPR rating — scores stay here, never sent to DUPR.`,
    `Join here: ${APP_URL}/`,
    `Tip: if the DUPR link won't open from your email or text, copy it and paste it into Safari.`,
    `— Moultrie Pickleball Association`,
  ].join('\n');
  const emails = members.filter((m) => m.email).map((m) => m.email).join(', ');
  const phones = members.filter((m) => m.phone).map((m) => m.phone).join(', ');
  return `
    <div class="card"><h3>Email draft — Join MPA</h3>
      <label>Subject</label><input type="text" id="an-subject" value="${esc(subject)}" readonly>
      <div class="btnrow"><button class="btn secondary small" id="an-copy-subject">Copy subject</button>
      <button class="btn small" id="an-copy-email">Copy email</button>${emails ? `<a class="btn small" href="mailto:${esc(emails.replace(/ /g, ''))}?subject=${encodeURIComponent(subject)}&amp;body=${encodeURIComponent(emailText)}">Send by email</a>` : ''}</div>
      <div class="draft" id="an-email-body">${emailBodyHtml}</div>
      <p class="fineprint">Copy keeps the links clickable when pasted into email.</p>
    </div>
    <div class="card"><h3>Text message draft</h3>
      <pre class="draft-text" id="an-text-body">${esc(textDraft)}</pre>
      <div class="btnrow"><button class="btn small" id="an-copy-text">Copy text</button>${phones ? `<a class="btn small" href="${esc(smsHref(members.filter((m) => m.phone).map((m) => m.phone), textDraft))}">Send by text</a>` : ''}</div>
    </div>
    <div class="card"><h3>Invite someone new</h3>
      <p class="muted small">Text the Join MPA invite to someone who isn't a member yet — type their number and send.</p>
      <label>Phone number</label><input type="tel" id="an-invite-phone" placeholder="e.g. 229-555-0123">
      <div class="btnrow"><button class="btn" id="an-invite-send">Text the invite</button></div>
      <p class="fineprint" id="an-invite-msg"></p>
    </div>
    <div class="card"><h3>Who it goes to — MPA members (${memberCount})</h3>
      <p class="muted small">${withEmail} with an email on file · ${withPhone} with a phone number</p>
      <div class="btnrow">
        <button class="btn secondary small" id="an-copy-emails" ${emails ? '' : 'disabled'}>Copy email addresses</button>
        <button class="btn secondary small" id="an-copy-phones" ${phones ? '' : 'disabled'}>Copy phone numbers</button>
      </div>
      <p class="fineprint">Nothing is sent by the app — copy the drafts and send them from your own email or phone.</p>
    </div>
    <div id="an-data" data-emails="${esc(emails)}" data-phones="${esc(phones)}" data-email-text="${esc(emailText)}" hidden></div>`;
}

async function copyRich(html, text) {
  try {
    const item = new ClipboardItem({
      'text/html': new Blob([html], { type: 'text/html' }),
      'text/plain': new Blob([text], { type: 'text/plain' }),
    });
    await navigator.clipboard.write([item]);
    toast('Copied — links stay clickable when pasted.');
  } catch {
    try {
      await navigator.clipboard.writeText(text);
      toast('Copied as plain text (this browser refused the rich copy).');
    } catch { toast('Copy failed — select the draft text manually.'); }
  }
}

function wireAnnounceCopy(data) {
  const d = document.getElementById('an-data');
  document.getElementById('an-copy-subject').onclick = async () => {
    try { await navigator.clipboard.writeText(document.getElementById('an-subject').value); toast('Subject copied.'); }
    catch { toast('Copy failed — select the subject manually.'); }
  };
  document.getElementById('an-copy-email').onclick = () => {
    copyRich(document.getElementById('an-email-body').innerHTML, d.dataset.emailText);
  };
  document.getElementById('an-copy-text').onclick = async () => {
    try { await navigator.clipboard.writeText(document.getElementById('an-text-body').textContent); toast('Text copied.'); }
    catch { toast('Copy failed — select the text manually.'); }
  };
  document.getElementById('an-copy-emails').onclick = async () => {
    try { await navigator.clipboard.writeText(d.dataset.emails); toast('Email addresses copied.'); }
    catch { toast('Copy failed.'); }
  };
  document.getElementById('an-copy-phones').onclick = async () => {
    try { await navigator.clipboard.writeText(d.dataset.phones); toast('Phone numbers copied.'); }
    catch { toast('Copy failed.'); }
  };
  // Join MPA invite: text the invite to a number typed in by the organizer.
  const inviteBtn = document.getElementById('an-invite-send');
  if (inviteBtn) {
    inviteBtn.onclick = () => {
      const num = document.getElementById('an-invite-phone').value.replace(/[^+0-9]/g, '');
      const msg = document.getElementById('an-invite-msg');
      if (!num) { if (msg) msg.textContent = 'Enter a phone number first.'; return; }
      location.href = `sms:${num}?&body=${encodeURIComponent(document.getElementById('an-text-body').textContent)}`;
    };
  }
}

// ---------- members page ----------
async function renderMembersPage() {
  const id = getIdentity();
  app.innerHTML = `<p><a href="#/">&larr; Back</a></p>
    <h1>Members</h1>
    <p class="muted">Free MPA members. Email and phone are never shown here — only the admin sees them.</p>
    <div id="newSeasonSlot"></div>
    <div class="btnrow"><button class="btn" id="memJoinBtn">Become a Member</button></div>
    <div id="memFormSlot"></div>
    <div id="memDir"></div>`;
  // A new season reaches existing members as join cards.
  if (id) {
    try {
      const [{ leagues }, mine, pending] = await Promise.all([
        api('/api/leagues'),
        myLeagues(id.personId),
        myPendingRegistrations(id.personId),
      ]);
      const mineIds = new Set(mine.map((l) => l.id));
      const pendingIds = new Set(pending.map((r) => r.league_id));
      const open = leagues.filter((l) => !mineIds.has(l.id) && !pendingIds.has(l.id));
      const slot = document.getElementById('newSeasonSlot');
      if (slot && (open.length || pending.length)) {
        slot.innerHTML = pending.map((r) => `<div class="card"><strong>You're signed up for ${esc(r.name)}</strong><br><span class="muted small">The organizer will add you to the roster.</span></div>`).join('') + (open.length ? `<h2>A new season is open</h2>` + open.map((l) => { const rs = registrationStateOf(l); return `<div class="card new-season">
          <strong>${esc(l.name)}</strong><br>
          <span class="muted small">${esc(l.type)} · ${esc(l.skill)} · ${esc(l.format)} · ${esc(l.day)}s ${esc(fmtClock(l.time))} · ${esc(l.season || 'Season not set')}<br>${esc(registrationStatusLine(rs))}</span>
          ${rs.open ? `<div class="btnrow"><a class="btn green small" href="#/join/${l.id}">Join this league</a></div>` : ''}
        </div>`; }).join('') : '');
      }
    } catch { /* join cards are a bonus — the directory still loads */ }
  }
  document.getElementById('memJoinBtn').onclick = () => {
    renderMemberForm(document.getElementById('memFormSlot'), () => renderMembersPage());
  };
  renderMembersDirectory(document.getElementById('memDir'));
}

// ---------- join the league ----------
// ---------- Membership gate (client, join page) ----------
// Joining a league requires being an MPA member first. The server
// enforces it on submit; these are the courtesy checks so a non-member
// sees the member-first path instead of a bare error. joinIsMember
// mirrors the server exactly: the signer-upper must be a member under
// their OWN name. A DUPR ID belonging to someone else does not pass —
// Jana Wear signed up with Michael Lane Wear's DUPR ID (EWVLJJ) and
// the old DUPR-first check let her through. A member signing up with
// a newly added DUPR ID still passes: the name check below matches
// her member row, whatever DUPR ID she types.
function joinMemberFirstHtml() {
  return `<div class="card">
    <h3>Join MPA first</h3>
    <p>You need to be an MPA member first — join MPA, then sign up for the league.</p>
    <p class="muted small">Joining MPA is free and automatic, and takes about a minute. Once you're a member, come back here and join the league.</p>
    <p class="fineprint">Already a member? Make sure this device knows who you are — tap your name on the Members page — then come back here.</p>
    <div class="btnrow"><a class="btn" href="#/members">Become a free MPA member</a>
    <button class="btn secondary" id="j-mf-back">Back</button></div>
  </div>`;
}
// Registration close (Alan, 2026-12-12): full, date-passed, or
// switch-closed — the sign-up form never shows and no one can be
// added until the next league. The server 409 on submit is the
// backstop (a spot can fill between page load and submit).
function joinLeagueFullHtml(league) {
  const count = league.player_count ?? 0;
  const max = league.max_players || 36;
  return `<div class="card">
    <h3>This league is full (${count}/${max})</h3>
    <p>Registration is closed and the roster is locked — no one can be added until the next league. Join MPA so you're ready when the next league opens.</p>
    <div class="btnrow"><a class="btn" href="#/members">Become a free MPA member</a>
    <a class="btn secondary" href="#/">Back</a></div>
  </div>`;
}
async function joinIsMember(body) {
  if (body.duprId) {
    try {
      const { member } = await api(`/api/members/by-dupr/${encodeURIComponent(body.duprId)}`);
      // The DUPR ID must belong to the person signing up: a hit for
      // someone else is not a pass — fall through to the name check.
      if (member && (member.name || '').toLowerCase() === (body.name || '').toLowerCase()) return true;
    } catch { /* fall through to the name check */ }
  }
  if (!body.name) return false;
  try {
    const { members } = await api(`/api/members/search?q=${encodeURIComponent(body.name)}`);
    return (members || []).some((m) => (m.name || '').toLowerCase() === body.name.toLowerCase());
  } catch { return false; }
}

// ---------- Join page redirect (already rostered) ----------
// A player who already belongs to this league never needs the join form:
// a home-screen shortcut or an old join link landing on #/join/{id}
// sends them straight to their league page instead, where the opt-in
// banner and the Current Game Day button live. Returns the hash to go
// to, or null to show the join form as usual. Extracted by
// scripts/test-join-redirect.js — keep the markers.
function joinRedirectTarget(identity, leagueId, myLeaguesList) {
  if (!identity || !identity.personId || !leagueId) return null;
  return (myLeaguesList || []).some((l) => l && l.id === leagueId) ? `#/league/${leagueId}` : null;
}
// ---------- /Join page redirect ----------

async function renderJoinPage(leagueId) {
  app.innerHTML = `<p><a href="#/">&larr; Back</a></p><h1>Join the League</h1><p class="muted">Loading…</p>`;
  try {
    const { leagues } = await api('/api/leagues');
    if (!leagues.length) {
      app.innerHTML = `<div class="card"><p>No leagues are open yet.</p></div>`;
      return;
    }
    let league = leagueId ? leagues.find((l) => l.id === leagueId) : leagues[0];
    if (!league) league = leagues[0];
    const detail = await api(`/api/leagues/${league.id}`);
    const id = getIdentity();
    // Already on this league's roster? Skip the join form entirely and
    // send them to their league page — this is the "open it once and it
    // always shows my page" path for players whose shortcut or link
    // points at #/join. Before the prefill fetch, so no wasted call.
    if (id) {
      const target = joinRedirectTarget(id, league.id, await myLeagues(id.personId).catch(() => []));
      if (target) { location.hash = target; return; }
    }
    let prefill = null;
    if (id) {
      try { prefill = await api(`/api/people/${id.personId}/profile`); } catch { /* no prefill */ }
    }
    const memberBanner = prefill && prefill.member
      ? `<div class="banner finished">You're already an MPA member — your name and DUPR are filled in below.</div>`
      : '';
    const step1Done = prefill && prefill.person && prefill.person.dupr_id;
    // A returning self-rated player has a rating but no DUPR ID — open
    // Step 1 in self-rate mode, with their level picked when it matches.
    const selfPrefill = prefill && prefill.person && !prefill.person.dupr_id && prefill.person.dupr_rating != null;
    const selfLevel0 = (selfPrefill && [2.5, 3.0, 3.5, 4.0, 4.5, 5.0].includes(Number(prefill.person.dupr_rating)))
      ? Number(prefill.person.dupr_rating) : null;
    const regState = registrationStateOf(league, detail);
    const leagueFull = regState.reason === 'full';
    app.innerHTML = `
      <p><a href="#/">&larr; Back</a></p>
      <h1>Join the League</h1>
      ${memberBanner}
      ${leagueFull ? joinLeagueFullHtml(league) : !regState.open ? `<div class="card reg-closed"><strong>🔒 Registration Closed</strong><br>
        <span class="muted small">${esc(registrationStatusLine(regState))} No one can be added to ${esc(league.name)} until the next league.</span></div>` : `
      <p class="muted small">${esc(registrationStatusLine(regState))}</p>
      <label>League</label>
      <select id="j-league">${leagues.map((l) => `<option value="${l.id}" ${l.id === league.id ? 'selected' : ''}>${esc(l.name)} — ${esc(l.day)}s ${esc(fmtClock(l.time))}</option>`).join('')}</select>
      <div id="j-step1" class="card" style="${step1Done ? 'display:none' : ''}">
        <h3>Step 1 — Your rating</h3>
        <p class="muted small">A DUPR account is the standard way to join MPA. <a href="${DUPR_SIGNUP_URL}" target="_blank" rel="noopener">Create one free</a>. Don't have one yet? Rate yourself — you can add your DUPR account later.</p>
        <label class="radio"><input type="radio" name="j-mode" value="dupr" ${selfPrefill ? '' : 'checked'}> I have a DUPR account</label><br>
        <label class="radio"><input type="radio" name="j-mode" value="self" ${selfPrefill ? 'checked' : ''}> I don't have one yet — I'll rate myself</label>
        <div id="j-dupr-fields" style="${selfPrefill ? 'display:none' : ''}">
          <label>DUPR ID</label><input type="text" id="j-dupr" value="${step1Done ? esc(prefill.person.dupr_id) : ''}">
          <p class="fineprint">6 letters and numbers, like 7D6WR0.</p>
          <label>DUPR doubles rating</label><input type="number" step="0.001" id="j-rating" value="${step1Done && prefill.person.dupr_rating != null ? prefill.person.dupr_rating : ''}" placeholder="e.g. 3.643">
        </div>
        <div id="j-self-fields" style="${selfPrefill ? '' : 'display:none'}">
          <label>Your level</label>
          <div class="level-pick" id="j-levels">${[2.5, 3.0, 3.5, 4.0, 4.5, 5.0].map((lv) => `<button type="button" data-level="${lv}" class="${selfLevel0 === lv ? 'picked' : ''}">${lv.toFixed(1)}</button>`).join('')}</div>
          <p class="fineprint">Pick the level you play at. The league's skill range still applies — a level outside it can't join.</p>
        </div>
        <div class="btnrow"><button class="btn" id="j-to2">Continue</button></div>
        <p class="fineprint" id="j-err1"></p>
      </div>
      <div id="j-step2" class="card" style="${step1Done ? '' : 'display:none'}">
        <h3>Step 2 — Your details</h3>
        <p class="fineprint" id="j-member-note"></p>
        <label>Full name</label><input type="text" id="j-name" value="${prefill ? esc(prefill.person.name) : ''}">
        <div class="field-row">
          <div><label>Email</label><input type="text" id="j-email" value="${prefill && prefill.member ? esc(prefill.member.email || '') : ''}"></div>
          <div><label>Phone</label><input type="text" id="j-phone" value="${prefill && prefill.member ? esc(prefill.member.phone || '') : ''}"></div>
        </div>
        ${phoneTypePickerHtml('j-phonetype', prefill && prefill.person ? prefill.person.phone_type : null)}
        <label>YMCA membership</label>
        <label class="radio"><input type="radio" name="j-mtype" value="member" checked> YMCA member</label><br>
        <label class="radio"><input type="radio" name="j-mtype" value="non-member"> Non-member</label>
        <p class="fineprint">Nothing is charged here.</p>
        <div class="btnrow"><button class="btn green" id="j-submit">Sign up</button></div>
        <p class="fineprint" id="j-err2"></p>
      </div>
      <div id="j-done"></div>`}
      <p class="muted small">A new season reaches existing members as a join card — signing up again never repeats the DUPR and member steps.</p>`;
    if (!regState.open) return;
    document.getElementById('j-league').onchange = (e) => { location.hash = `#/join/${e.target.value}`; };
    // Self-rating fallback: the level picker (2.5–5.0) and the DUPR / self-rate switch.
    let selfLevel = selfLevel0;
    document.querySelectorAll('input[name="j-mode"]').forEach((r) => {
      r.addEventListener('change', () => {
        const self = document.querySelector('input[name="j-mode"]:checked').value === 'self';
        document.getElementById('j-dupr-fields').style.display = self ? 'none' : '';
        document.getElementById('j-self-fields').style.display = self ? '' : 'none';
        document.getElementById('j-err1').textContent = '';
      });
    });
    document.querySelectorAll('#j-levels button').forEach((b) => {
      b.addEventListener('click', () => {
        document.querySelectorAll('#j-levels button').forEach((x) => x.classList.remove('picked'));
        b.classList.add('picked');
        selfLevel = +b.dataset.level;
      });
    });
    document.getElementById('j-to2')?.addEventListener('click', async () => {
      const err = document.getElementById('j-err1');
      const mode = document.querySelector('input[name="j-mode"]:checked')?.value || 'dupr';
      if (mode === 'self') {
        if (selfLevel == null) { err.textContent = 'Pick your level.'; return; }
        const skillErr = skillRangeError(league.skill, selfLevel, 'rating');
        if (skillErr) { err.textContent = skillErr; return; }
        const note = document.getElementById('j-member-note');
        if (note) note.textContent = `You're joining with a self-rating of ${selfLevel.toFixed(1)} — add your DUPR account later and we'll swap it in.`;
        document.getElementById('j-step1').style.display = 'none';
        document.getElementById('j-step2').style.display = '';
        return;
      }
      const dupr = normDuprId(document.getElementById('j-dupr').value);
      const ratingVal = document.getElementById('j-rating').value;
      if (!dupr) { err.textContent = 'Enter your DUPR ID.'; return; }
      const idErr = duprIdError(dupr);
      if (idErr) { err.textContent = idErr; return; }
      document.getElementById('j-dupr').value = dupr;
      if (!ratingVal) { err.textContent = 'Enter your DUPR doubles rating.'; return; }
      const rating = +ratingVal;
      // The league's skill band is the qualifier — checked here and again
      // on the server when the sign-up is submitted.
      const skillErr = skillRangeError(league.skill, rating);
      if (skillErr) { err.textContent = skillErr; return; }
      // Member check: the DUPR ID must belong to the person signing
      // up. A hit for someone else is not a welcome — Jana Wear typed
      // Michael Lane Wear's DUPR ID (EWVLJJ) and the old code greeted
      // her as Michael and filled in his name. Only fill in the name
      // when the hit is this device's own member; otherwise the name
      // is typed in Step 2 and membership is checked by name on
      // submit. A device already signed in as a member (prefill.member)
      // skips the block: the server still checks the submitted
      // name/DUPR on sign-up.
      let found = null;
      try { ({ member: found } = await api(`/api/members/by-dupr/${encodeURIComponent(dupr)}`)); } catch { /* not a member yet */ }
      const note = document.getElementById('j-member-note');
      const ownDupr = found && prefill && prefill.person
        && (found.name || '').toLowerCase() === (prefill.person.name || '').toLowerCase();
      if (ownDupr) {
        document.getElementById('j-name').value = found.name;
        if (note) note.textContent = `Welcome back, ${found.name} — you're already an MPA member. Your name is filled in below.`;
      } else if (prefill && prefill.member) {
        if (note) note.textContent = `Welcome back — you're already an MPA member. Your DUPR ID isn't on your member record yet; add it on your profile and we'll match it next time.`;
      } else if (found) {
        // That DUPR ID is on file, but this device hasn't identified
        // as its owner — don't fill in someone else's name. Type your
        // name in Step 2; membership is checked by name when you sign up.
        if (note) note.textContent = `That DUPR ID is on file — type your name below and we'll check your membership when you sign up.`;
      } else {
        document.getElementById('j-step1').style.display = 'none';
        document.getElementById('j-step2').style.display = 'none';
        document.getElementById('j-done').innerHTML = joinMemberFirstHtml();
        document.getElementById('j-mf-back').onclick = () => {
          document.getElementById('j-done').innerHTML = '';
          document.getElementById('j-step1').style.display = '';
        };
        return;
      }
      document.getElementById('j-step1').style.display = 'none';
      document.getElementById('j-step2').style.display = '';
    });
    document.getElementById('j-submit').onclick = async () => {
      const err = document.getElementById('j-err2');
      const lid = +document.getElementById('j-league').value;
      const mode = document.querySelector('input[name="j-mode"]:checked')?.value || 'dupr';
      const body = {
        name: document.getElementById('j-name').value.trim(),
        duprId: mode === 'self' ? null : normDuprId(document.getElementById('j-dupr').value),
        duprRating: mode === 'self' ? null : (document.getElementById('j-rating').value ? +document.getElementById('j-rating').value : null),
        selfRated: mode === 'self',
        selfRating: mode === 'self' ? selfLevel : null,
        email: document.getElementById('j-email').value.trim(),
        phone: document.getElementById('j-phone').value.trim(),
        phoneType: document.getElementById('j-phonetype').value || null,
        membershipType: document.querySelector('input[name="j-mtype"]:checked').value,
      };
      // Membership gate (client): the server enforces it on submit,
      // but check first so a non-member sees the member-first path
      // instead of a bare error. A device already signed in as a
      // member skips the check — the server still verifies the
      // submitted details.
      if (!(prefill && prefill.member) && !(await joinIsMember(body))) {
        document.getElementById('j-step2').style.display = 'none';
        document.getElementById('j-done').innerHTML = joinMemberFirstHtml();
        document.getElementById('j-mf-back').onclick = () => {
          document.getElementById('j-done').innerHTML = '';
          document.getElementById('j-step2').style.display = '';
        };
        return;
      }
      try {
        const { registration } = await api(`/api/leagues/${lid}/registrations`, { method: 'POST', body: JSON.stringify(body) });
        myLeaguesCache = null; // new signup is a pending registration — refetch on next view
        setCoverStep('dupr');
        setCoverStep('member');
        setCoverStep('joined');
        document.getElementById('j-done').innerHTML = `
          <div class="banner finished">✓ You're signed up for ${esc(leagues.find((l) => l.id === lid).name)}.
          The organizer will add you to the league.</div>
          <div class="btnrow"><a class="btn secondary" href="#/league/${lid}">View the league</a></div>`;
        document.getElementById('j-step2').style.display = 'none';
      } catch (e) {
        // The league filled between the page load and the submit: the
        // server's threshold check turned this away — show the full
        // card, not an error.
        if (String(e.message || '').includes('league is full')) {
          document.getElementById('j-step2').style.display = 'none';
          document.getElementById('j-done').innerHTML = joinLeagueFullHtml(leagues.find((l) => l.id === lid));
          return;
        }
        // Already on the roster: the sign-up guard turned this away
        // because the player is already in the league — show the
        // "already in" notice, not an error.
        if (String(e.message || '').includes('already in this league')) {
          document.getElementById('j-step2').style.display = 'none';
          document.getElementById('j-done').innerHTML = `
          <div class="banner finished">✓ You're already in ${esc(leagues.find((l) => l.id === lid).name)}.</div>
          <div class="btnrow"><a class="btn secondary" href="#/league/${lid}">View the league</a></div>`;
          return;
        }
        // The server's membership gate: show the member-first path
        // instead of a bare error (e.g. a membership lapsed between
        // the pre-check and the submit, or the lookups disagreed).
        if (String(e.message || '').includes('MPA member first')) {
          document.getElementById('j-step2').style.display = 'none';
          document.getElementById('j-done').innerHTML = joinMemberFirstHtml();
          document.getElementById('j-mf-back').onclick = () => {
            document.getElementById('j-done').innerHTML = '';
            document.getElementById('j-step2').style.display = '';
          };
          return;
        }
        err.textContent = e.message;
      }
    };
  } catch (e) {
    app.innerHTML = `<div class="banner warn">${esc(e.message)}</div>`;
  }
}

// ---------- My Leagues hub ----------
let hubTab = 'registered';
let hubFilter = 'active';
async function renderMyLeagues() {
  const id = getIdentity();
  app.innerHTML = `<h1>My Leagues</h1><p class="muted">Loading…</p>`;
  try {
    const me = await api('/api/admin/me').catch(() => ({ admin: false }));
    const { leagues } = await api('/api/leagues');
    const mine = id ? await myLeagues(id.personId).catch(() => []) : [];
    const mineIds = new Set(mine.map((l) => l.id));
    const favIds = new Set(favs());
    const byId = new Map(leagues.map((l) => [l.id, l]));
    const bySeason = (list) => {
      const groups = {};
      for (const l of list) {
        const key = l.season || 'Season not set';
        (groups[key] = groups[key] || []).push(l);
      }
      return groups;
    };
    // Active/Past needs session status: fetch details per league (cheap at this scale).
    const details = {};
    for (const l of leagues) {
      try { details[l.id] = await api(`/api/leagues/${l.id}`); } catch { /* ignore */ }
    }
    const pastIds = new Set(leagues.filter((l) => {
      const d = details[l.id];
      return d && d.sessions.length && d.sessions.every((s) => s.status === 'completed');
    }).map((l) => l.id));
    const inFilter = (l) => (hubFilter === 'active' ? !pastIds.has(l.id) : pastIds.has(l.id));

    let list = [];
    if (hubTab === 'registered') list = mine.map((m) => byId.get(m.id)).filter(Boolean);
    if (hubTab === 'managing') list = me.admin ? leagues : [];
    if (hubTab === 'favorites') list = leagues.filter((l) => favIds.has(l.id));
    list = list.filter(inFilter);
    const groups = bySeason(list);

    app.innerHTML = `
      <h1>My Leagues</h1>
      <div class="tabs">
        <button data-tab="registered" class="${hubTab === 'registered' ? 'active' : ''}">Registered</button>
        <button data-tab="managing" class="${hubTab === 'managing' ? 'active' : ''}">Managing</button>
        <button data-tab="favorites" class="${hubTab === 'favorites' ? 'active' : ''}">Favorites</button>
      </div>
      <div class="btnrow">
        <button class="btn secondary small ${hubFilter === 'active' ? '' : ''}" id="hubActive">Active</button>
        <button class="btn secondary small" id="hubPast">Past</button>
        <span class="muted small" style="align-self:center">${hubFilter === 'active' ? 'Showing active leagues' : 'Showing past leagues'}</span>
      </div>
      <div class="searchrow"><input type="text" id="hubSearch" placeholder="Search for league…" autocomplete="off"></div>
      <div id="hubList">
        ${Object.entries(groups).map(([season, ls]) => `<h2>${esc(season)}</h2>${ls.map(leagueCardHtml).join('')}`).join('') || '<p class="muted">No leagues here yet.</p>'}
      </div>
      <div class="card"><h3>Get the app on your phone or computer</h3>
        <p class="muted small">There is no App Store or Google Play listing for the MPA app — it is a web page. Add it to your home screen instead:</p>
        <p class="small"><strong>iPhone:</strong> open the app in Safari → Share → "Add to Home Screen" → Add.<br>
        <strong>Android:</strong> open the app in Chrome → menu → "Add to Home screen".<br>
        <strong>Desktop:</strong> open the app in your browser and bookmark it, or use your browser's "Install" / "Add to Home Screen" option.</p>
      </div>`;
    app.querySelectorAll('.tabs button').forEach((b) => {
      b.onclick = () => { hubTab = b.dataset.tab; renderMyLeagues(); };
    });
    document.getElementById('hubActive').onclick = () => { hubFilter = 'active'; renderMyLeagues(); };
    document.getElementById('hubPast').onclick = () => { hubFilter = 'past'; renderMyLeagues(); };
    document.getElementById('hubSearch').addEventListener('input', (e) => {
      const q = e.target.value.toLowerCase();
      document.getElementById('hubList').querySelectorAll('.league-card').forEach((card) => {
        card.style.display = card.textContent.toLowerCase().includes(q) ? '' : 'none';
      });
    });
    bindFavButtons();
  } catch (e) {
    app.innerHTML = `<div class="banner warn">${esc(e.message)}</div>`;
  }
}

// ---------- My Dashboard ----------
async function renderDashboard() {
  const id = getIdentity();
  if (!id) {
    app.innerHTML = `<div class="card"><h2>My Dashboard</h2><p class="muted">Pick your name first — tap your name on a game day RSVP list, or <a href="#/">find your league</a>.</p></div>`;
    return;
  }
  app.innerHTML = `<h1>My Dashboard</h1><p class="muted">Loading…</p>`;
  try {
    const { person, leagues } = await api(`/api/people/${id.personId}/dashboard`);
    app.innerHTML = `<h1>My Dashboard</h1><p class="muted">${esc(person.name)}</p>` +
      (leagues.map(({ league, standings, games }) => `
        <div class="card">
          <h2>${esc(league.name)}</h2>
          ${standings ? `<p>Rank <strong>${standings.rank}</strong> · E/P Diff% − Penalty <strong>${Number(standings.score).toFixed(3)}%</strong>
            (${Number(standings.epDiff).toFixed(3)}% − ${Number(standings.penalty).toFixed(1)})<br>
            Record <strong>${standings.wins}W–${standings.losses}L</strong> · Points ${standings.earned}/${standings.possible} · Game days ${standings.played} · Missed ${standings.missed}</p>`
          : '<p class="muted">No standings yet — the first night has not been played.</p>'}
          <h3>Games played (${games.length})</h3>
          ${games.map((g) => `<div class="person-row"><span class="who"><span class="nm">Session ${g.sessionNumber} · ${fmtDateShort(g.date)} · Court ${g.court} · Round ${g.round}</span>
            <div class="fp">with ${esc(g.partner || '—')} vs ${g.opponents.map(esc).join(' & ')} — ${g.myScore}–${g.theirScore} (to ${g.target})</div></span>
            <strong>${g.result}</strong></div>`).join('') || '<p class="muted">No games scored yet.</p>'}
        </div>`).join('') || '<p class="muted">You are not in a league yet.</p>');
  } catch (e) {
    app.innerHTML = `<div class="banner warn">${esc(e.message)}</div>`;
  }
}

// ---------- My Profile ----------
async function renderProfile() {
  const id = getIdentity();
  if (!id) {
    app.innerHTML = `<div class="card"><h2>My Profile</h2><p class="muted">Pick your name first — tap your name on a game day RSVP list, or <a href="#/">find your league</a>.</p></div>`;
    return;
  }
  app.innerHTML = `<h1>My Profile</h1><p class="muted">Loading…</p>`;
  try {
    const { person, member } = await api(`/api/people/${id.personId}/profile`);
    const v = (x) => (x == null ? '' : esc(x));
    // Rating mode (Alan, 2026-12-08): the same DUPR / self-rate switch
    // as the Admin Edit form, so a member without a DUPR account can
    // fix a missing rating from their own profile. The level starts
    // pre-picked from the stored rating when self-rated.
    const selfRated = !!(member && member.self_rated);
    const pfLevels = [2.5, 3.0, 3.5, 4.0, 4.5, 5.0];
    let pfLevel = (selfRated && pfLevels.includes(Number(member.dupr_rating))) ? Number(member.dupr_rating) : null;
    app.innerHTML = `
      <h1>My Profile</h1>
      <p class="muted">Your free MPA member record. Your name cannot be changed here — the organizer fixes it from Admin.</p>
      ${!member ? '<div class="banner">You do not have a free member record yet. Saving below creates one.</div>' : ''}
      ${member && member.self_rated ? '<div class="banner">You joined with a self-rating — add your DUPR ID and rating below to swap it in.</div>' : ''}
      <div class="card">
        <label>Full name</label><input type="text" value="${v(person.name)}" disabled>
        <div class="field-row">
          <div><label>Email <span class="req">*</span></label><input type="text" id="pf-email" value="${member ? v(member.email) : ''}"></div>
          <div><label>Phone <span class="req">*</span></label><input type="text" id="pf-phone" value="${member ? v(member.phone) : ''}"></div>
        </div>
        ${phoneTypePickerHtml('pf-phonetype', person.phone_type, true)}
        <label>Rating <span class="req">*</span></label>
        <label class="radio"><input type="radio" name="pf-mode" value="dupr" ${selfRated ? '' : 'checked'}> Has a DUPR account</label><br>
        <label class="radio"><input type="radio" name="pf-mode" value="self" ${selfRated ? 'checked' : ''}> Self-rated — no DUPR account yet</label>
        <div id="pf-dupr-fields" style="${selfRated ? 'display:none' : ''}">
          <div class="field-row">
            <div><label>DUPR ID</label><input type="text" id="pf-dupr" value="${v(person.dupr_id)}"><p class="fineprint">6 letters and numbers, like 7D6WR0.</p></div>
            <div><label>DUPR doubles rating</label><input type="number" step="0.001" id="pf-rating" value="${person.dupr_rating ?? ''}"></div>
          </div>
        </div>
        <div id="pf-self-fields" style="${selfRated ? '' : 'display:none'}">
          <label>Level</label>
          <div class="level-pick" id="pf-levels">${pfLevels.map((lv) => `<button type="button" data-level="${lv}"${selfRated && Number(member.dupr_rating) === lv ? ' class="picked"' : ''}>${lv.toFixed(1)}</button>`).join('')}</div>
          <p class="fineprint">Pick the level you play at. A DUPR account can be added later and we'll swap it in.</p>
        </div>
        <label>DUPR profile link</label><input type="text" id="pf-profile" value="${v(person.dupr_profile_url)}" placeholder="https://…">
        <div class="field-row">
          <div><label>Resides</label><input type="text" id="pf-resides" value="${v(person.resides)}"></div>
          <div><label>Age</label><input type="number" id="pf-age" value="${person.age ?? ''}"></div>
        </div>
        <div class="field-row">
          <div><label>Country</label><input type="text" id="pf-country" value="${v(person.country)}"></div>
          <div><label>Profile photo URL</label><input type="text" id="pf-photo" value="${v(person.photo_url)}" placeholder="https://…"></div>
        </div>
        <div class="field-row">
          <div><label>Nickname</label><input type="text" id="pf-nick" value="${member ? v(member.nickname) : ''}"></div>
          <div><label>Gender</label><select id="pf-gender"><option value="">—</option><option ${member && member.gender === 'Female' ? 'selected' : ''}>Female</option><option ${member && member.gender === 'Male' ? 'selected' : ''}>Male</option></select></div>
        </div>
        <div class="field-row">
          <div><label>Height</label><input type="text" id="pf-height" value="${member ? v(member.height) : ''}"></div>
          <div><label>Handed</label><select id="pf-handed"><option value="">—</option><option ${member && member.handed === 'Right' ? 'selected' : ''}>Right</option><option ${member && member.handed === 'Left' ? 'selected' : ''}>Left</option></select></div>
        </div>
        <div class="field-row">
          <div><label>Singles rating</label><input type="number" step="0.001" id="pf-singles" value="${member && member.singles_rating != null ? member.singles_rating : ''}"></div>
          <div><label>Skinny Singles rating</label><input type="number" step="0.001" id="pf-skinny" value="${member && member.skinny_rating != null ? member.skinny_rating : ''}"></div>
        </div>
        <div class="btnrow"><button class="btn" id="pf-save">Save profile</button></div>
        <p class="fineprint" id="pf-err"></p>
      </div>`;
    document.querySelectorAll('input[name="pf-mode"]').forEach((r) => {
      r.addEventListener('change', () => {
        const self = document.querySelector('input[name="pf-mode"]:checked').value === 'self';
        document.getElementById('pf-dupr-fields').style.display = self ? 'none' : '';
        document.getElementById('pf-self-fields').style.display = self ? '' : 'none';
        document.getElementById('pf-err').textContent = '';
      });
    });
    document.querySelectorAll('#pf-levels button').forEach((b) => {
      b.addEventListener('click', () => {
        document.querySelectorAll('#pf-levels button').forEach((x) => x.classList.remove('picked'));
        b.classList.add('picked');
        pfLevel = +b.dataset.level;
      });
    });
    document.getElementById('pf-save').onclick = async () => {
      const err = document.getElementById('pf-err');
      // Required fields (Alan, 2026-12-08): the save is blocked with a
      // named error until they are filled — same rule as sign-up, so the
      // red flag cannot be dismissed by saving around it.
      const email = document.getElementById('pf-email').value.trim();
      const phone = document.getElementById('pf-phone').value.trim();
      const phoneType = document.getElementById('pf-phonetype').value || null;
      if (!email || !email.includes('@')) { err.textContent = 'A valid email is required.'; return; }
      if (!phone) { err.textContent = 'A phone number is required.'; return; }
      if (!phoneType) { err.textContent = 'Phone type is required — pick iPhone or Android.'; return; }
      // Rating: one of the two paths must be complete. DUPR path needs
      // the ID and the doubles rating; self-rate path needs a level.
      const mode = document.querySelector('input[name="pf-mode"]:checked')?.value || 'dupr';
      let duprId = null;
      let duprRating = null;
      if (mode === 'self') {
        if (pfLevel == null) { err.textContent = 'Pick your level.'; return; }
      } else {
        duprId = normDuprId(document.getElementById('pf-dupr').value);
        duprRating = document.getElementById('pf-rating').value ? +document.getElementById('pf-rating').value : null;
        if (!duprId) { err.textContent = 'A DUPR ID is required — or rate yourself if you do not have a DUPR account yet.'; return; }
        const idErr = duprIdError(duprId, false);
        if (idErr) { err.textContent = idErr; return; }
        if (duprRating == null) { err.textContent = 'A DUPR doubles rating is required.'; return; }
      }
      try {
        await api(`/api/people/${id.personId}/profile`, {
          method: 'PATCH',
          body: JSON.stringify({
            email: email || null,
            phone: phone || null,
            phoneType,
            duprId,
            duprRating,
            selfRated: mode === 'self',
            selfRating: mode === 'self' ? pfLevel : null,
            duprProfileUrl: document.getElementById('pf-profile').value.trim() || null,
            resides: document.getElementById('pf-resides').value.trim() || null,
            age: document.getElementById('pf-age').value ? +document.getElementById('pf-age').value : null,
            country: document.getElementById('pf-country').value.trim() || null,
            photoUrl: document.getElementById('pf-photo').value.trim() || null,
            nickname: document.getElementById('pf-nick').value.trim() || null,
            gender: document.getElementById('pf-gender').value || null,
            height: document.getElementById('pf-height').value.trim() || null,
            handed: document.getElementById('pf-handed').value || null,
            singlesRating: document.getElementById('pf-singles').value ? +document.getElementById('pf-singles').value : null,
            skinnyRating: document.getElementById('pf-skinny').value ? +document.getElementById('pf-skinny').value : null,
          }),
        });
        setCoverStep('dupr');
        setCoverStep('member');
        toast('Profile saved.');
        renderProfile();
      } catch (e) { err.textContent = e.message; }
    };
  } catch (e) {
    app.innerHTML = `<div class="banner warn">${esc(e.message)}</div>`;
  }
}

renderIdentity();
render();

// ---------- Round Robin ----------
// One-off nights, separate from leagues. Fixed doubles teams stay together
// all night; every team plays every other team once, one game to 15.
// Free charity nights have no fee and no payouts; money-ball nights have a
// per-person entry fee and a payout structure (House Rule default: 3rd place
// gets its entry fee back, 1st and 2nd split the rest 60/40).
// Scoring mirrors the league flow: one match at a time, SCORE button,
// dedicated score screen, finished matches below.
let rrScoreMatchId = null;
// Round robin scoring rule, shared by match cards and score screens.
// Side-out is "First to 11, win by 1"; rally is "Rally scoring — first
// to 15/21, win by 2" (a point on every rally, win by 2, no freeze).
// The event carries scoring + game_target (migration 030); a match's
// target_score is the night's target.
function rrRuleLine(event, target) {
  const t = target || (event && event.game_target) || 11;
  return event && event.scoring === 'rally'
    ? `Rally scoring — first to ${t}, win by 2`
    : `First to ${t}, win by 1`;
}

// Client mirror of scoreError in server/lib/roundrobin.js: returns the
// error message when the score cannot stand, else null. Side-out is
// first to the target exactly; rally needs at least the target AND a
// lead of 2 (the game runs past the target until someone leads by 2).
function rrScoreError(n1, n2, target, scoring) {
  if (n1 == null || n2 == null) return 'Enter both scores.';
  if (n1 === n2) return 'Scores cannot tie.';
  const hi = Math.max(n1, n2);
  const lo = Math.min(n1, n2);
  if (hi < target) return `One side must reach ${target} (games to ${target}).`;
  if (scoring === 'rally') {
    if (hi - lo < 2) return 'Win by 2 — the game continues until one side leads by 2.';
    return null;
  }
  if (hi > target) return `First to ${target} — the game ends at ${target}.`;
  return null;
}
// Partner picked in the join box (survives the 30s refresh), and the first
// solo picked for Admin pairing. Both carry the event id they belong to,
// so a stale pick from another night is ignored.
let rrJoinPartner = null; // { personId, name, eventId }
let rrPairFirst = null; // { id, eventId, name }

// Member search shared by the join pickers: members first, then any other
// person record, merged by person id — the same merge as Find your league.
async function rrSearchPeople(q) {
  const [{ people }, { members }] = await Promise.all([
    api(`/api/people/search?q=${encodeURIComponent(q)}`).catch(() => ({ people: [] })),
    api(`/api/members/search?q=${encodeURIComponent(q)}`).catch(() => ({ members: [] })),
  ]);
  const byId = new Map();
  for (const p of people || []) {
    byId.set(p.id, { personId: p.id, name: p.name, dupr_id: p.dupr_id, dupr_rating: p.dupr_rating, self_rated: p.self_rated });
  }
  for (const m of members || []) {
    if (m.person_id && !byId.has(m.person_id)) {
      byId.set(m.person_id, { personId: m.person_id, name: m.name, dupr_id: m.dupr_id, dupr_rating: m.dupr_rating, self_rated: m.self_rated });
    }
  }
  return [...byId.values()];
}

function rrPersonRowHtml(p) {
  return `<div class="person-row tappable" data-pid="${p.personId}" data-name="${esc(p.name)}">
    <span class="who"><span class="nm">${esc(p.name)}</span>
    <div class="fp">${p.dupr_id ? `DUPR ${esc(p.dupr_id)} · ${p.dupr_rating ?? ''}` : (p.self_rated ? `Self-rated ${p.dupr_rating ?? ''}` : 'No DUPR on file')}</div></span></div>`;
}

// Admin member picker for night teams/players: a searchable dropdown over
// the member list (GET /api/members) — members only, never free text, so
// every team/player is linked to a real member. One slot per pick; the
// pick survives the 30s refresh because it lives in `memberPickSlots`,
// scoped by event id like rrJoinPartner.
const memberPickSlots = {};
function memberPickSlot(id, eventId) {
  const s = memberPickSlots[id];
  if (!s || s.eventId !== eventId) memberPickSlots[id] = { eventId, pick: null };
  return memberPickSlots[id];
}
function memberRatingLabel(m) {
  if (m.self_rated) return `Self-rated ${m.dupr_rating ?? ''}`;
  return m.dupr_rating != null ? `${m.dupr_rating}` : 'No rating';
}
// A slot counts as filled when a member is picked, or a guest name has
// been typed in.
function memberPickReady(pick) {
  return !!pick && (!pick.guest || !!String(pick.name || '').trim());
}
// Request-body fields for one slot: person id for a member, guest name
// for a guest.
function memberPickBody(pick, idKey, guestKey) {
  return pick.personId != null ? { [idKey]: pick.personId } : { [guestKey]: pick.name.trim() };
}
// Renders one picker slot into the <div id="slotId">: a search box listing
// every member (filtered as you type), or the picked member with a Change
// button. With `allowGuest`, the list also offers "Guest (not a member)…",
// which reveals a name field instead — a guest has no identity in the
// app, so they can't open the night or enter a score. `exclude(m)` drops
// members who must not be offered — already on the night, or picked in
// the other slot. `onChange` runs after each pick/clear (e.g. to enable
// the Add button).
function renderMemberPicker(slotId, members, exclude, onChange, allowGuest) {
  const slot = memberPickSlots[slotId];
  const box = document.getElementById(slotId);
  if (!box || !slot) return;
  if (slot.pick) {
    if (slot.pick.guest) {
      box.innerHTML = `<p><span class="muted">Guest (not a member)</span></p>
        <div class="searchrow"><input type="text" id="${slotId}-guest" placeholder="Guest's name" autocomplete="off" value="${esc(slot.pick.name || '')}"></div>
        <p><button class="btn secondary small" data-pick-members="${slotId}">Back to member list</button></p>`;
      const g = document.getElementById(`${slotId}-guest`);
      g.addEventListener('input', () => { slot.pick.name = g.value; if (onChange) onChange(); });
      box.querySelector('[data-pick-members]').onclick = () => {
        slot.pick = null;
        renderMemberPicker(slotId, members, exclude, onChange, allowGuest);
        if (onChange) onChange();
      };
      return;
    }
    box.innerHTML = `<p>Picked: <strong>${esc(slot.pick.name)}</strong> <span class="muted">${esc(memberRatingLabel(slot.pick))}</span> <button class="btn secondary small" data-pick-clear="${slotId}">Change</button></p>`;
    box.querySelector('[data-pick-clear]').onclick = () => {
      slot.pick = null;
      renderMemberPicker(slotId, members, exclude, onChange, allowGuest);
      if (onChange) onChange();
    };
    return;
  }
  box.innerHTML = `<div class="searchrow"><input type="text" id="${slotId}-q" placeholder="Search members…" autocomplete="off"></div><div id="${slotId}-list"></div>`;
  const q = document.getElementById(`${slotId}-q`);
  const list = document.getElementById(`${slotId}-list`);
  const draw = () => {
    const needle = q.value.trim().toLowerCase();
    const rows = members.filter((m) => !exclude(m) && (!needle || m.name.toLowerCase().includes(needle)));
    let html = rows.length
      ? rows.map((m) => `<div class="person-row tappable" data-pid="${m.person_id}"><span class="who"><span class="nm">${esc(m.name)}</span><div class="fp">${esc(memberRatingLabel(m))}</div></span></div>`).join('')
      : '<p class="muted">No member matches — check the spelling, or become a member first.</p>';
    if (allowGuest) {
      html += `<div class="person-row tappable" data-guest="1"><span class="who"><span class="nm">Guest (not a member)…</span><div class="fp">Type a name — guests can't open the night or enter scores</div></span></div>`;
    }
    list.innerHTML = html;
    list.querySelectorAll('.person-row').forEach((row) => {
      row.onclick = () => {
        if (row.dataset.guest) {
          slot.pick = { guest: true, name: '' };
          renderMemberPicker(slotId, members, exclude, onChange, allowGuest);
          if (onChange) onChange();
          const g = document.getElementById(`${slotId}-guest`);
          if (g) g.focus();
          return;
        }
        const m = members.find((x) => x.person_id === +row.dataset.pid);
        if (!m) return;
        slot.pick = { personId: m.person_id, name: m.name, dupr_rating: m.dupr_rating, self_rated: m.self_rated };
        renderMemberPicker(slotId, members, exclude, onChange, allowGuest);
        if (onChange) onChange();
      };
    });
  };
  q.addEventListener('input', draw);
  draw();
}

const RR_PAYOUTS = [
  { id: 'house', label: 'House rule — 3rd gets entry back, 1st & 2nd split the rest 60/40' },
  { id: 'winner-take-all', label: 'Winner-take-all — 100%' },
  { id: 'top-two-60-40', label: 'Top-two — 60/40' },
  { id: 'top-two-66-33', label: 'Top-two — 66.7/33.3' },
  { id: 'top-three-50-30-20', label: 'Top-three — 50/30/20' },
  { id: 'top-four-40-30-20-10', label: 'Top-four — 40/30/20/10' },
];

// Winner rules for rotating nights (migration 016): how the night ranks
// players — E/P Diff% (default), most total points, or most game wins
// first. Fixed-team nights always rank by E/P.
const ROT_WINNER_RULES = [
  { id: 'ep', label: 'E/P Diff%', desc: 'points earned over possible' },
  { id: 'points', label: 'Most total points', desc: 'total points banked across the night' },
  { id: 'wins', label: 'Most game wins first', desc: 'most games won, then E/P' },
];
function rotWinnerLabel(rule) {
  const r = ROT_WINNER_RULES.find((x) => x.id === rule);
  return r ? r.label : 'E/P Diff%';
}
// One line per player in a rotating night's standings, by the night's
// winner rule: the rule's metric first, then the rest.
function rotStandingLine(s, rule) {
  const ep = s.ep == null ? '—' : `${(s.ep * 100).toFixed(1)}%`;
  if (rule === 'points') return `${s.earned} pts · ${s.w}W–${s.l}L · E/P ${ep}`;
  if (rule === 'wins') return `${s.w} wins · E/P ${ep} · ${s.earned} pts`;
  return `${s.w}W–${s.l}L · E/P ${ep}`;
}
// Tiebreak note under a rotating standing line: the reason the player
// sits above or below the player they were tied with, or 'Tied' when the
// chain ran out and they genuinely share the rank.
function rotTieNote(s) {
  if (s.tied) return 'Tied';
  return s.reason || '';
}
// "X of N players in" for a rotating night, "X of N teams filled" for a
// fixed one — used by the landing card and the nights list.
function rrFillLabel(e) {
  if (e.format === 'rotating') return `${e.player_count || 0} of ${e.max_players || 12} players in`;
  return `${e.team_count} of ${e.max_teams || 24} teams filled${e.solo_count ? ` · ${e.solo_count} waiting to be paired` : ''}`;
}

function rrMoney(cents) {
  const d = cents / 100;
  return '$' + (Number.isInteger(d) ? String(d) : d.toFixed(2));
}
function rrKindLabel(kind) {
  return kind === 'money' ? 'Money Ball' : 'Free Charity';
}
function rrStatusLabel(s) {
  return s === 'setup' ? 'Setting up' : s === 'playing' ? 'Playing' : 'Finished';
}
// The YYYY-MM-DD part of an event date. The API returns the stored DATE as
// an ISO string at midnight UTC — slice the date part off instead of
// building a Date from it, or the night renders a day early in EST.
function rrEventDatePart(ev) {
  return String(ev.event_date || '').slice(0, 10);
}
// "Mon Nov 23 · 6:30 PM" — weekday + date from the stored date part, time
// from the night's own start time (default 6:30 PM).
function rrWhen(ev) {
  const d = asLocalDate(rrEventDatePart(ev));
  const wd = d.toLocaleDateString('en-US', { weekday: 'short' });
  const md = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  return `${wd} ${md} · ${fmtClock(String(ev.start_time || '18:30').slice(0, 5))}`;
}
// "Sign-ups close Mon 3:30 PM" for day-3h nights (start time minus 3
// hours, same day); "Sign-ups close when full" for fill nights.
function rrCloseLabel(ev) {
  if (ev.signup_close === 'fill') return 'Sign-ups close when full';
  const [h, m] = String(ev.start_time || '18:30').slice(0, 5).split(':').map(Number);
  const close = `${String((h - 3 + 24) % 24).padStart(2, '0')}:${String(m || 0).padStart(2, '0')}`;
  const wd = asLocalDate(rrEventDatePart(ev)).toLocaleDateString('en-US', { weekday: 'short' });
  return `Sign-ups close ${wd} ${fmtClock(close)}`;
}
function rrPayoutLabel(id) {
  const p = RR_PAYOUTS.find((x) => x.id === id);
  return p ? p.label : id;
}

async function renderRRList() {
  // Nights list only — creating a night moved to the Admin page
  // ("Round Robin" section), where the create card lives.
  app.innerHTML = `<h1>Round Robin</h1>
    <p class="muted">One-off nights, separate from leagues. Fixed teams stay together all night — every team plays every other team once.</p>
    <div id="rrList"><p class="muted">Loading…</p></div>`;
  const me = await api('/api/admin/me').catch(() => ({ admin: false }));
  const { events } = await api(`/api/round-robin/events${viewerQs()}`).catch(() => ({ events: [] }));
  document.getElementById('rrList').innerHTML = events.length
    ? events
        .map((ev) => {
          const joinOpen = ev.published && ev.status === 'setup' && !me.admin;
          return `<div class="card">
        <strong>${esc(ev.name)}</strong><br>
        <span class="muted">${esc(rrWhen(ev))} · ${ev.format === 'rotating' ? 'Rotating partners · ' : ''}${ev.scoring === 'rally' ? `Rally to ${ev.game_target} · ` : ''}${rrKindLabel(ev.kind)} · ${rrStatusLabel(ev.status)}${ev.published && ev.status === 'setup' ? ' · Sign-ups open' : ''} · ${rrFillLabel(ev)}${ev.kind === 'money' ? ` · ${rrMoney(ev.fee_cents)} per person` : ''}${ev.match_count ? ` · ${ev.scored_count}/${ev.match_count} scored` : ''}</span>
        <div class="btnrow"><a class="btn ${joinOpen ? 'green ' : ''}small" href="#/roundrobin/${ev.id}">${joinOpen ? 'Join' : 'Open'}</a></div>
      </div>`;
        })
        .join('')
    : `<div class="card"><p>No round robin nights yet.</p></div>`;
}

// ---------- finished (archive) tab — Admin-only ----------
// Finishing a night/league archives it here; Delete takes it off the
// players' view but keeps it here. Restore clears deleted_at (the undo
// for an accidental delete); Delete forever, inside the archive only,
// destroys the rows. Dark page, in the preview's black-and-yellow
// palette, scoped under .fin-dark so nothing else in the app changes
// color.

// MM/DD/YYYY, in local time — asLocalDate keeps the stored date from
// shifting a day when the browser is behind UTC.
function fmtDateMDY(iso) {
  const d = asLocalDate(iso);
  if (!d || Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-US', { month: '2-digit', day: '2-digit', year: 'numeric' });
}

// Back bar on every archived results view: back to the list, plus the
// archive actions for this item (Restore on deleted items only).
function finBackBar(kind, id, state) {
  return `<div class="fin-bar">
    <a class="fin-back" href="#/finished">← Back to Finished</a>
    <span class="fin-bar-actions">
      ${state === 'deleted' ? `<button class="btn small fin-restore" data-kind="${kind}" data-id="${id}">Restore</button>` : ''}
      <button class="btn secondary small fin-delete-forever" data-kind="${kind}" data-id="${id}">Delete forever</button>
    </span>
  </div>`;
}

// Wires the back bar's Restore / Delete forever buttons. `after` runs
// after a successful action (defaults to back to the list).
function wireFinBar(after) {
  const go = after || (() => { location.hash = '#/finished'; });
  document.querySelectorAll('.fin-restore').forEach((b) => {
    b.onclick = async () => {
      b.disabled = true;
      try {
        await api(`/api/admin/archive/${b.dataset.kind}/${b.dataset.id}/restore`, { method: 'POST' });
        toast('Restored — it is back in the players’ view.');
        go();
      } catch (e) {
        toast(e.message || 'Could not restore.');
        b.disabled = false;
      }
    };
  });
  document.querySelectorAll('.fin-delete-forever').forEach((b) => {
    b.onclick = async () => {
      if (!confirm('Delete this forever? This cannot be undone.')) return;
      b.disabled = true;
      try {
        await api(`/api/admin/archive/${b.dataset.kind}/${b.dataset.id}`, { method: 'DELETE' });
        toast('Deleted forever.');
        go();
      } catch (e) {
        toast(e.message || 'Could not delete.');
        b.disabled = false;
      }
    };
  });
}

// Archive list HTML, shared by the Finished page and the Admin Archive
// section: grouped by kind, newest first (the API returns them that
// way), MM/DD/YYYY dates, Finished/Deleted pills, medal rows, and the
// View results / Restore / Delete forever actions on every card.
function finListHtml(items) {
  if (!items.length) {
    return `<div class="fin-empty"><h2>Nothing finished yet</h2><p>When a league season or a night finishes — or when something is deleted — it will show up here.</p></div>`;
  }
  const kindLabel = { league: 'League', rr: 'Round Robin', bracket: 'Bracket' };
  const groups = [
    ['league', 'Leagues'],
    ['rr', 'Round Robin nights'],
    ['bracket', 'Bracket nights'],
  ];
  return groups.map(([kind, title]) => {
    const list = items.filter((i) => i.kind === kind);
    if (!list.length) return '';
    return `<section class="fin-section"><h2>${title} <span class="fin-count">${list.length}</span></h2><div class="fin-grid">` +
      list.map((it) => {
        const medals = (it.top || []).map((t, i) => `<div class="fin-medal-row"><span class="fin-medal">${medalSvg(i + 1, 'small')}</span><span>${esc(t)}</span></div>`).join('');
        return `<article class="fin-card">
          <div class="fin-card-top"><h3>${esc(it.name)}</h3><span class="fin-pill fin-pill-${it.state}">${it.state === 'deleted' ? 'Deleted' : 'Finished'}</span></div>
          <p class="fin-meta">${fmtDateMDY(it.date)} · ${kindLabel[it.kind]}</p>
          ${it.meta ? `<p class="fin-meta">${esc(it.meta)}</p>` : ''}
          ${it.headline ? `<p class="fin-headline">${esc(it.headline)}</p>` : ''}
          ${medals ? `<div class="fin-medals">${medals}</div>` : ''}
          <a class="fin-view" href="#/finished/${it.kind}/${it.id}">View results</a>
          <div class="fin-actions">
            ${it.state === 'deleted' ? `<button class="btn small fin-restore" data-kind="${it.kind}" data-id="${it.id}">Restore</button>` : ''}
            <button class="btn secondary small fin-delete-forever" data-kind="${it.kind}" data-id="${it.id}">Delete forever</button>
          </div>
        </article>`;
      }).join('') + `</div></section>`;
  }).join('');
}

async function renderFinished() {
  const me = await api('/api/admin/me').catch(() => ({ admin: false }));
  if (!me.admin) {
    app.innerHTML = `<div class="fin-dark"><h1>Finished</h1><p>This page is for Admins only.</p></div>`;
    return;
  }
  app.innerHTML = `<div class="fin-dark"><h1>Finished</h1>
    <p class="fin-lede">Finished leagues and nights live here — and so do deleted ones, until you delete them forever.</p>
    <p class="fin-rule">Finishing a night or a league archives it. Deleting one takes it off the players' view, but the archive still holds it — restore it here, or delete it forever.</p>
    <div id="fin-list"><p class="muted">Loading…</p></div></div>`;
  let data;
  try {
    data = await api('/api/admin/archive');
  } catch (e) {
    document.getElementById('fin-list').innerHTML = `<p>${esc(e.message || 'Could not load the archive.')}</p>`;
    return;
  }
  document.getElementById('fin-list').innerHTML = finListHtml(data.items || []);
  wireFinBar(() => renderFinished());
}

async function renderArchivedLeague(id) {
  const me = await api('/api/admin/me').catch(() => ({ admin: false }));
  if (!me.admin) {
    app.innerHTML = `<div class="fin-dark"><h1>Finished</h1><p>This page is for Admins only.</p></div>`;
    return;
  }
  app.innerHTML = `<div class="fin-dark"><p class="muted">Loading…</p></div>`;
  let d;
  try {
    d = await api(`/api/admin/archive/league/${id}`);
  } catch (e) {
    app.innerHTML = `<div class="fin-dark">${finBackBar('league', id, 'finished')}<p>${esc(e.message || 'Could not load this league.')}</p></div>`;
    wireFinBar();
    return;
  }
  const l = d.league;
  const champ = d.champion;
  const rows = d.standings || [];
  app.innerHTML = `<div class="fin-dark">${finBackBar('league', id, d.state)}
    <h1>${esc(l.name)}</h1>
    <p class="fin-meta">${fmtDateMDY(d.date)} · League · ${[l.type, l.season].filter(Boolean).join(' · ')}</p>
    <p class="fin-readonly">Read-only — this league is in the archive.</p>
    ${champ ? `<div class="fin-champ"><div class="fin-champ-label">🏆 Champion</div><div class="fin-champ-name">${esc(champ.name)}</div><div class="fin-champ-how">${champ.epDiff.toFixed(1)}% E/P Diff</div></div>` : ''}
    <div class="card"><h2>Standings</h2>
      ${rows.length ? `<table class="fin-table"><thead><tr><th>#</th><th>Player</th><th>E/P Diff</th><th>Score</th><th>W–L</th><th>Played</th></tr></thead><tbody>
      ${rows.map((r) => `<tr${r.rank === 1 ? ' class="fin-champ-row"' : ''}><td>${r.rank}</td><td>${esc(r.name)}</td><td>${r.epDiff.toFixed(1)}%</td><td>${r.earned}/${r.possible}</td><td>${r.wins}–${r.losses}</td><td>${r.played}</td></tr>`).join('')}
      </tbody></table>` : '<p class="muted">No standings recorded.</p>'}
    </div>
    <div class="card"><h2>Game days</h2>
      ${(d.sessions || []).map((s) => `<div class="fin-session"><span>Week ${s.session_number}</span><span>${fmtDateMDY(s.date)}</span><span class="badge ${s.status === 'completed' ? 'completed' : 'upcoming'}">${s.status === 'completed' ? 'Finished' : s.status === 'in_progress' ? 'In progress' : 'Upcoming'}</span></div>`).join('') || '<p class="muted">No game days.</p>'}
    </div>
  </div>`;
  wireFinBar();
}

async function renderRREvent(id, opts = {}) {
  const archived = !!opts.archived;
  // Same refresh discipline as game days: clear the old timer before
  // setting a new one. No refresh while a score screen is open, so typed
  // scores are never wiped mid-entry.
  clearInterval(refreshTimer);
  if (archived) rrScoreMatchId = null; // archived nights never open a score screen
  const data = opts.data || await api(rrEventUrl(id, archived)).catch((e) => ({ error: e.message }));
  if (data.error || !data.event) {
    app.innerHTML = archived
      ? `<div class="fin-dark">${finBackBar('rr', id, 'finished')}<p>${esc(data.error || 'Not found.')}</p></div>`
      : `<div class="banner warn">${esc(data.error || 'Not found.')}</div>`;
    if (archived) wireFinBar();
    return;
  }
  // Rotating nights have their own page (players, not teams) — the fixed
  // path below is untouched.
  if (data.event.format === 'rotating') { renderRotEvent(id, data, opts); return; }
  noteRenderedData(`rr:${id}`, data);
  const { event, teams, solos = [], matches, standings, payouts, byes, isAdmin } = data;
  // Admin-only "NEW" tags on sign-ups the admin has not seen yet: the
  // rr seen marker from /api/admin/alerts. Players never see these —
  // showAdmin is false for them (and when viewing as player).
  let rrSeenAt = null;
  if (isAdmin && !archived) {
    try { ({ rrSeenAt } = await api('/api/admin/alerts')); } catch { rrSeenAt = null; }
  }
  // "View as player": when an Admin flips the switch, the page renders
  // exactly as a player sees it — every admin-control gate below reads
  // showAdmin, never isAdmin. Archived nights are read-only, so no admin
  // controls show at all.
  const showAdmin = archived ? false : isAdmin && !viewAsPlayer();
  // Member list for the Admin add-team picker (members only, never typed).
  const members = (showAdmin && event.status === 'setup')
    ? (await api('/api/members').catch(() => ({ members: [] }))).members || []
    : [];
  const byId = new Map(teams.map((t) => [t.id, t]));
  // Matches arrive ordered by round, court — number them 1..N for the night
  // so every card has its own number (the old "Match ${round}" label put
  // "Match 1" on every Round 1 card).
  const numOf = new Map(matches.map((m, i) => [m.id, i + 1]));
  const finished = event.status === 'completed';
  if (rrScoreMatchId) {
    const open = matches.find((m) => m.id === rrScoreMatchId);
    if (open) { renderRRScoreView(id, open, byId, numOf.get(open.id), event); return; }
    rrScoreMatchId = null;
  }
  let html = `${archived ? finBackBar('rr', id, data.state || 'finished') : ''}
    <h1>${esc(event.name)}</h1>
    <p class="muted">${esc(rrWhen(event))} · ${rrKindLabel(event.kind)} · ${rrStatusLabel(event.status)}</p>
    ${archived ? `<p class="fin-readonly">Read-only — this night is in the archive.${data.state === 'deleted' ? ' It was deleted, so players can no longer see it.' : ''}</p>` : ''}
    ${!archived && isAdmin ? `<div class="btnrow"><button class="btn secondary small" id="rr-view-toggle">${viewAsPlayer() ? 'Viewing as: Player — switch to Organizer' : 'Viewing as: Organizer — switch to Player'}</button></div>` : ''}
    ${event.status === 'setup' ? `<p class="muted">${esc(rrCloseLabel(event))}</p>` : ''}`;
  if (finished) html += `<div class="banner finished">Night finished — final standings and payouts below.</div>`;
  const placeLabel = (n) => ['1ST', '2ND', '3RD'][n - 1] || `${n}TH`;
  if (event.kind === 'money' && payouts) {
    const standingByTeam = new Map(standings.map((s) => [s.teamId, s]));
    html += `<div class="card medal-flag">${FLAG_WRAP_HTML}<strong>Pot ${rrMoney(payouts.potCents)}</strong> <span class="muted">— ${teams.length * 2} players × ${rrMoney(event.fee_cents)} · ${esc(rrPayoutLabel(event.payout))}</span>
      ${payouts.places
        .map((p) => {
          const s = p.teamId != null ? standingByTeam.get(p.teamId) : null;
          return `<div class="rr-place">
            <div class="rr-medal">${medalSvg(p.place, 'mid')}</div>
            <div class="rr-place-info">
              <div class="rr-place-label">${placeLabel(p.place)} PLACE</div>
              <div class="rr-place-team">${s ? esc(s.label) : '<span class="muted">—</span>'}</div>
              ${s ? `<div class="muted">${s.w}W–${s.l}L · E/P ${s.ep == null ? '—' : (s.ep * 100).toFixed(1) + '%'}</div>` : ''}
            </div>
            <div class="rr-place-amount"><strong>${rrMoney(p.amountCents)}</strong>${p.note ? `<div class="muted">${esc(p.note)}</div>` : ''}</div>
          </div>`;
        })
        .join('')}
      ${flagPauseBtnHtml()}
    </div>`;
  }
  // Free play: same medal winners view as money ball, without the money —
  // top 3 teams that have played, "Leaders" while playing, "Winners" once
  // the night is finished. The full standings list below is unchanged.
  if (event.kind !== 'money' && standings.some((s) => s.played > 0)) {
    html += `<div class="card medal-flag">${FLAG_WRAP_HTML}<strong>${finished ? 'Winners' : 'Leaders'}</strong>
      ${standings.filter((s) => s.played > 0).slice(0, 3)
        .map((s) => `<div class="rr-place">
          <div class="rr-medal">${medalSvg(s.rank, 'mid')}</div>
          <div class="rr-place-info">
            <div class="rr-place-label">${placeLabel(s.rank)} PLACE</div>
            <div class="rr-place-team">${esc(s.label)}</div>
            <div class="muted">${s.w}W–${s.l}L · E/P ${s.ep == null ? '—' : (s.ep * 100).toFixed(1) + '%'}</div>
          </div>
        </div>`)
        .join('')}
      ${flagPauseBtnHtml()}
    </div>`;
  }
  // Where the viewer stands on this night (person ids come from the
  // self-join endpoints; hand-added teams carry NULL ids and never match).
  const meId = getIdentity() ? getIdentity().personId : null;
  const myTeam = meId ? teams.find((t) => t.person1_id === meId || t.person2_id === meId) : null;
  const mySolo = meId ? solos.find((s) => s.person_id === meId) : null;
  const nightFull = teams.length >= (event.max_teams || 24);
  if (!archived && event.status === 'setup' && event.published) {
    // Join box — members join themselves. The organizer's add-by-hand form
    // stays below in the Teams card, and joining closes on its own once
    // the night is built (status playing).
    html += `<div class="card" id="rr-join-box"><h3>Join this night</h3>`;
    if (!meId) {
      html += `<p class="muted">Sign-ups are open — tap your name to join.</p>
        <div class="searchrow"><input type="text" id="rr-who-q" placeholder="Search your name…" autocomplete="off"></div>
        <div id="rr-who-list"><p class="muted">Type your name above.</p></div>
        <p class="muted">Not a member yet? <a href="#/members">Become a free MPA member</a> first.</p>`;
    } else if (myTeam) {
      html += `<p>You're in — <strong>${esc(myTeam.label)}</strong></p>
        <div class="btnrow"><button class="btn secondary small" id="rr-leave">Leave this night</button></div>`;
    } else if (mySolo) {
      html += `<p>You're signed up solo — waiting to be paired.</p>
        <div class="btnrow"><button class="btn secondary small" id="rr-leave">Leave this night</button></div>`;
    } else {
      const partner = rrJoinPartner && rrJoinPartner.eventId === id ? rrJoinPartner : null;
      html += `<p>Join as <strong>${esc(getIdentity().name)}</strong></p>
        <label>Partner (for a team)</label>
        <div class="searchrow"><input type="text" id="rr-partner-q" placeholder="Search your partner's name…" autocomplete="off"></div>
        <div id="rr-partner-list">${partner ? `<p>Partner: <strong>${esc(partner.name)}</strong> <button class="btn secondary small" id="rr-partner-clear">Change</button></p>` : '<p class="muted">Pick a partner, or join solo and the organizer will pair you up.</p>'}</div>
        <div class="btnrow"><button class="btn" id="rr-join-team" ${partner && !nightFull ? '' : 'disabled'}>Join as a team</button>
        <button class="btn secondary" id="rr-join-solo" ${nightFull ? 'disabled' : ''}>Join solo</button></div>
        ${nightFull ? `<p class="muted">This night is full (${event.max_teams || 24} teams).</p>` : ''}`;
    }
    html += `</div>`;
  }
  if (event.status === 'setup') {
    html += `<div class="card"><h3>Teams — ${teams.length}</h3>
      ${teams.map((t) => `<div>${esc(t.label)}${showAdmin && isNewRrRow(t, rrSeenAt) ? newTagHtml() : ''}${showAdmin ? ` <button class="btn secondary small" data-rm-team="${t.id}">Remove</button>` : ''}</div>`).join('') || '<p class="muted">No teams yet.</p>'}
      ${showAdmin ? `<label>Player 1</label><div id="rr-p1"></div><label>Player 2</label><div id="rr-p2"></div>
      <div class="btnrow"><button class="btn small" id="rr-add-team">Add team</button></div>` : '<p class="muted">Waiting for the organizer to add teams and build the night.</p>'}
    </div>`;
    if (solos.length) {
      html += `<div class="card"><h3>Waiting to be paired — ${solos.length}</h3>
        ${solos.map((s) => {
          const picked = showAdmin && rrPairFirst && rrPairFirst.eventId === id && rrPairFirst.id === s.id;
          return `<div>${esc(s.name)}${showAdmin && isNewRrRow(s, rrSeenAt) ? newTagHtml() : ''}${showAdmin ? ` <button class="btn secondary small" data-rr-pair="${s.id}"${picked ? ' disabled' : ''}>${picked ? 'Picked — now tap a second solo' : 'Pair'}</button>` : ''}</div>`;
        }).join('')}
        ${showAdmin ? '<p class="muted">Tap Pair on two solos to make them a team.</p>' : '<p class="muted">The organizer pairs solos into teams.</p>'}
      </div>`;
    }
    if (showAdmin) {
      html += `<div class="card"><h3>Night settings</h3>
        ${event.kind === 'money' ? `<p>Entry fee per person ($) <input type="text" inputmode="decimal" id="rr-edit-fee" value="${(event.fee_cents / 100).toFixed(2)}" style="width:80px"></p>
        <p>Payout <select id="rr-edit-payout">${RR_PAYOUTS.map((p) => `<option value="${p.id}"${p.id === event.payout ? ' selected' : ''}>${esc(p.label)}</option>`).join('')}</select></p>
        <div class="btnrow"><button class="btn small" id="rr-save-settings">Save settings</button></div>` : '<p class="muted">Free charity night — no fee, no payouts. To run this as a money ball instead, delete it and create a new night.</p>'}
        <p>Sign-ups: <strong>${event.published ? 'Open — members can join' : 'Closed — members cannot join'}</strong></p>
        <div class="btnrow"><button class="btn secondary small" id="rr-publish">${event.published ? 'Unpublish' : 'Publish'}</button>${event.published ? '<button class="btn secondary small" id="rr-close-signups">Close signups</button>' : ''}</div>
        <div class="btnrow"><button class="btn" id="rr-build" ${teams.length < 2 ? 'disabled' : ''}>Build the night</button>
        <button class="btn secondary small" id="rr-delete">Delete night</button></div>
        <p class="muted">Building pairs every team against every other team once — ${teams.length} teams make ${teams.length * (teams.length - 1) / 2} games to 11.</p>
      </div>`;
    }
  }
  if (matches.length) {
    const games = matches;
    const done = games.filter((m) => m.score1 != null);
    const byeForRound = (round) => byes.find((b) => b.round === round);
    const cardHtml = (m, isCurrentRound) => {
      const bye = byeForRound(m.round);
      const scored = m.score1 != null;
      const t1Win = scored && m.score1 > m.score2;
      const t2Win = scored && m.score2 > m.score1;
      const teamRow = (label, won, lost, score) =>
        `<div class="teams${won ? ' rr-team-win' : lost ? ' rr-team-lose' : ''}">${esc(label)}${scored ? ` <span class="rr-score">${score}</span>` : ''}</div>`;
      // SCORE button: only on an unplayed match in the round in play —
      // the preview shows no button on a match that already has a score.
      const canScore = !archived && !finished && !scored && isCurrentRound;
      // Edit link: Admin-only, on a scored match while the night is still
      // playing — reopens the same score screen, so a mistyped score can
      // be fixed without the big SCORE button coming back.
      const canEdit = !finished && scored && showAdmin;
      return `<div class="match-card">
        <div class="teams">Match ${numOf.get(m.id)}</div>
        <p class="muted">${rrRuleLine(event, m.target_score)}</p>
        <div class="muted">Court ${m.court} · Round ${m.round}</div>
        ${teamRow(byId.get(m.team1_id)?.label || '', t1Win, t2Win, m.score1)}
        <div class="vs">VS</div>
        ${teamRow(byId.get(m.team2_id)?.label || '', t2Win, t1Win, m.score2)}
        ${bye ? `<div class="bye-row">${esc(byId.get(bye.teamId)?.label || '')} — BYE</div>` : ''}
        ${canScore ? `<button class="btn" data-rr-score="${m.id}">SCORE</button>` : ''}
        ${canEdit ? `<button class="rr-edit" data-rr-score="${m.id}">Edit</button>` : ''}
      </div>`;
    };
    // Rounds stack: the round in play on top, the rounds already played
    // drop down below it in order, then the rounds still to come. Only
    // the round in play gets SCORE buttons on its unplayed matches.
    const upcoming = games.filter((m) => m.score1 == null);
    const rounds = [...new Set(games.map((m) => m.round))].sort((a, b) => a - b);
    const currentRound = upcoming.length ? Math.min(...upcoming.map((m) => m.round)) : null;
    const nextRound = currentRound == null ? null : Math.min(...rounds.filter((r) => r > currentRound), Infinity);
    const roundStatus = (r) => {
      if (r === currentRound) return ['playing', 'Now playing'];
      if (games.filter((m) => m.round === r).every((m) => m.score1 != null)) return ['completed', 'Completed'];
      return r === nextRound ? ['next', 'Up next'] : ['upcoming', 'Upcoming'];
    };
    html += `<h2>Matches</h2>`;
    const orderedRounds = currentRound == null ? rounds : [currentRound, ...rounds.filter((r) => r !== currentRound)];
    for (const r of orderedRounds) {
      const [cls, label] = roundStatus(r);
      html += `<section class="rr-round"><h3>Round ${r} <span class="badge ${cls}">${label}</span></h3><div class="rr-matches">` + games.filter((m) => m.round === r).map((m) => cardHtml(m, r === currentRound)).join('') + `</div></section>`;
    }
    if (standings.length && standings.some((s) => s.played > 0)) {
      html += `<div class="card"><h3>Standings</h3>
        ${standings
          .map(
            (s) => `<div>${s.rank}. <strong>${esc(s.label)}</strong> — ${s.w}W-${s.l}L · E/P ${s.ep == null ? '—' : (s.ep * 100).toFixed(1) + '%'}</div>`
          )
          .join('')}
      </div>`;
    }
    if (showAdmin && event.status === 'playing') {
      html += `<div class="btnrow"><button class="btn" id="rr-finish">Finish the night</button>${done.length === 0 ? '<button class="btn secondary" id="rr-rebuild">Rebuild the night</button>' : ''}<button class="btn secondary" id="rr-delete">Delete night</button></div>`;
    }
    if (showAdmin && finished) {
      html += `<div class="btnrow"><button class="btn secondary" id="rr-reopen">Reopen the night</button><button class="btn secondary" id="rr-delete">Delete night</button></div>`;
    }
  }
  // Archived nights render inside the dark Finished shell; the live
  // night page keeps the app's normal light theme.
  if (archived) html = `<div class="fin-dark">${html}</div>`;
  app.innerHTML = html;
  paintFlags();
  // "View as player" switch: flips the per-device flag and re-renders.
  // Archived nights have no toggle — they are read-only for everyone.
  const viewToggle = document.getElementById('rr-view-toggle');
  if (viewToggle) {
    viewToggle.onclick = () => { setViewAsPlayer(!viewAsPlayer()); renderRREvent(id, opts); };
  }
  // Pause the wave: toggles body.paused and re-renders so the button
  // label follows the state.
  const flagPause = document.getElementById('flag-pause');
  if (flagPause) {
    flagPause.onclick = () => { document.body.classList.toggle('paused'); renderRREvent(id, opts); };
  }
  app.querySelectorAll('button[data-rr-score]').forEach((b) => {
    b.onclick = () => { rrScoreMatchId = +b.dataset.rrScore; renderRREvent(id, opts); };
  });
  app.querySelectorAll('button[data-rm-team]').forEach((b) => {
    b.onclick = async () => {
      try {
        await api(`/api/admin/round-robin/events/${id}/teams/${b.dataset.rmTeam}`, { method: 'DELETE' });
        renderRREvent(id);
      } catch (e) { toast(e.message); }
    };
  });
  // Admin add-team pickers: members already on the night — on a team (by
  // person id, or by name on a legacy hand-added team) or signed up solo —
  // are excluded, as is the pick in the other slot.
  const rrTeamTaken = (m) =>
    teams.some((t) => t.person1_id === m.person_id || t.person2_id === m.person_id
      || [t.player1, t.player2].some((n) => n && n.toLowerCase() === m.name.toLowerCase()))
    || solos.some((s) => s.person_id === m.person_id);
  const rrP1 = memberPickSlot('rr-p1', id);
  const rrP2 = memberPickSlot('rr-p2', id);
  const addBtn = document.getElementById('rr-add-team');
  if (addBtn) {
    const rrSyncAdd = () => { addBtn.disabled = !(memberPickReady(rrP1.pick) && memberPickReady(rrP2.pick)); };
    const rrDrawP1 = () => renderMemberPicker('rr-p1', members, (m) => rrTeamTaken(m) || (rrP2.pick && rrP2.pick.personId === m.person_id), () => { rrSyncAdd(); if (!rrP2.pick) rrDrawP2(); }, true);
    const rrDrawP2 = () => renderMemberPicker('rr-p2', members, (m) => rrTeamTaken(m) || (rrP1.pick && rrP1.pick.personId === m.person_id), () => { rrSyncAdd(); if (!rrP1.pick) rrDrawP1(); }, true);
    rrDrawP1(); rrDrawP2(); rrSyncAdd();
    addBtn.onclick = async () => {
      if (!memberPickReady(rrP1.pick) || !memberPickReady(rrP2.pick)) { toast('Pick a member or add a guest for each player.'); return; }
      if (rrP1.pick.personId != null && rrP1.pick.personId === rrP2.pick.personId) { toast('The two players on a team must be different people.'); return; }
      try {
        await post(`/api/admin/round-robin/events/${id}/teams`, { ...memberPickBody(rrP1.pick, 'person1Id', 'guest1'), ...memberPickBody(rrP2.pick, 'person2Id', 'guest2') });
        rrP1.pick = null; rrP2.pick = null;
        renderRREvent(id);
      } catch (e) { toast(e.message); }
    };
  }
  const saveBtn = document.getElementById('rr-save-settings');
  if (saveBtn) {
    saveBtn.onclick = async () => {
      const fee = parseFloat(document.getElementById('rr-edit-fee').value);
      if (Number.isNaN(fee) || fee < 0) { toast('Entry fee must be $0 or more.'); return; }
      try {
        await api(`/api/admin/round-robin/events/${id}`, {
          method: 'PATCH',
          body: JSON.stringify({ fee_cents: Math.round(fee * 100), payout: document.getElementById('rr-edit-payout').value }),
        });
        toast('Settings saved.');
        renderRREvent(id);
      } catch (e) { toast(e.message); }
    };
  }
  const buildBtn = document.getElementById('rr-build');
  if (buildBtn) {
    buildBtn.onclick = async () => {
      try {
        const r = await post(`/api/admin/round-robin/events/${id}/build`, {});
        toast(`${r.matches} games built over ${r.rounds} rounds.`);
        renderRREvent(id);
      } catch (e) { toast(e.message); }
    };
  }
  const delBtn = document.getElementById('rr-delete');
  if (delBtn) {
    delBtn.onclick = async () => {
      if (!confirm('Delete this night, its teams and all its scores? This cannot be undone.')) return;
      try {
        await api(`/api/admin/round-robin/events/${id}`, { method: 'DELETE' });
        toast('Night deleted.');
        location.hash = '#/roundrobin';
      } catch (e) { toast(e.message); }
    };
  }
  const finBtn = document.getElementById('rr-finish');
  if (finBtn) {
    finBtn.onclick = async () => {
      try {
        await post(`/api/admin/round-robin/events/${id}/finish`, {});
        toast('Night finished.');
        renderRREvent(id);
      } catch (e) {
        if (/unscored/.test(e.message) && confirm(`${e.message} Finish anyway?`)) {
          try {
            await post(`/api/admin/round-robin/events/${id}/finish`, { force: true });
            toast('Night finished.');
            renderRREvent(id);
          } catch (e2) { toast(e2.message); }
        } else if (!/unscored/.test(e.message)) {
          toast(e.message);
        }
      }
    };
  }
  const rebuildBtn = document.getElementById('rr-rebuild');
  if (rebuildBtn) {
    rebuildBtn.onclick = async () => {
      if (!confirm('Rebuild the schedule? No scores have been entered yet, so nothing is lost.')) return;
      try {
        const r = await post(`/api/admin/round-robin/events/${id}/build`, {});
        toast(`${r.matches} games built over ${r.rounds} rounds.`);
        renderRREvent(id);
      } catch (e) { toast(e.message); }
    };
  }
  const reopenBtn = document.getElementById('rr-reopen');
  if (reopenBtn) {
    reopenBtn.onclick = async () => {
      try {
        await post(`/api/admin/round-robin/events/${id}/reopen`, {});
        toast('Night reopened.');
        renderRREvent(id);
      } catch (e) { toast(e.message); }
    };
  }
  // ---- self-join wiring ----
  const whoQ = document.getElementById('rr-who-q');
  if (whoQ) {
    const whoList = document.getElementById('rr-who-list');
    whoQ.addEventListener('input', async () => {
      const q = whoQ.value.trim();
      if (q.length < 2) { whoList.innerHTML = '<p class="muted">Type your name above.</p>'; return; }
      const rows = await rrSearchPeople(q);
      if (!rows.length) { whoList.innerHTML = '<p class="muted">No match — check the spelling, or become a member first.</p>'; return; }
      whoList.innerHTML = rows.map(rrPersonRowHtml).join('');
      whoList.querySelectorAll('.person-row').forEach((row) => {
        row.onclick = () => {
          setIdentity(+row.dataset.pid, row.dataset.name);
          toast(`Hi ${row.dataset.name} — welcome back.`);
          renderRREvent(id);
        };
      });
    });
  }
  const partnerQ = document.getElementById('rr-partner-q');
  if (partnerQ) {
    const partnerList = document.getElementById('rr-partner-list');
    partnerQ.addEventListener('input', async () => {
      const q = partnerQ.value.trim();
      if (q.length < 2) { partnerList.innerHTML = '<p class="muted">Pick a partner, or join solo and the organizer will pair you up.</p>'; return; }
      const rows = (await rrSearchPeople(q)).filter((p) => p.personId !== meId);
      if (!rows.length) { partnerList.innerHTML = '<p class="muted">No match — check the spelling.</p>'; return; }
      partnerList.innerHTML = rows.map(rrPersonRowHtml).join('');
      partnerList.querySelectorAll('.person-row').forEach((row) => {
        row.onclick = () => {
          rrJoinPartner = { personId: +row.dataset.pid, name: row.dataset.name, eventId: id };
          partnerList.innerHTML = `<p>Partner: <strong>${esc(rrJoinPartner.name)}</strong> <button class="btn secondary small" id="rr-partner-clear">Change</button></p>`;
          const joinTeamBtn = document.getElementById('rr-join-team');
          if (joinTeamBtn) joinTeamBtn.disabled = false;
          wirePartnerClear();
        };
      });
    });
  }
  function wirePartnerClear() {
    const clearBtn = document.getElementById('rr-partner-clear');
    if (clearBtn) {
      clearBtn.onclick = () => {
        rrJoinPartner = null;
        document.getElementById('rr-partner-list').innerHTML = '<p class="muted">Pick a partner, or join solo and the organizer will pair you up.</p>';
        const joinTeamBtn = document.getElementById('rr-join-team');
        if (joinTeamBtn) joinTeamBtn.disabled = true;
      };
    }
  }
  wirePartnerClear();
  const joinTeamBtn = document.getElementById('rr-join-team');
  if (joinTeamBtn) {
    joinTeamBtn.onclick = async () => {
      if (!rrJoinPartner || rrJoinPartner.eventId !== id) { toast('Pick a partner first.'); return; }
      try {
        await post(`/api/round-robin/events/${id}/join-team`, { personId: meId, partnerPersonId: rrJoinPartner.personId });
        toast(`You're in — ${getIdentity().name} & ${rrJoinPartner.name}.`);
        rrJoinPartner = null;
        renderRREvent(id);
      } catch (e) { toast(e.message); }
    };
  }
  const joinSoloBtn = document.getElementById('rr-join-solo');
  if (joinSoloBtn) {
    joinSoloBtn.onclick = async () => {
      try {
        await post(`/api/round-robin/events/${id}/join-solo`, { personId: meId });
        toast('Signed up solo — the organizer will pair you up.');
        renderRREvent(id);
      } catch (e) { toast(e.message); }
    };
  }
  const leaveBtn = document.getElementById('rr-leave');
  if (leaveBtn) {
    leaveBtn.onclick = async () => {
      try {
        await post(`/api/round-robin/events/${id}/leave`, { personId: meId });
        toast('You left this night.');
        renderRREvent(id);
      } catch (e) { toast(e.message); }
    };
  }
  app.querySelectorAll('button[data-rr-pair]').forEach((b) => {
    b.onclick = async () => {
      const soloId = +b.dataset.rrPair;
      if (!rrPairFirst || rrPairFirst.eventId !== id) {
        const solo = solos.find((s) => s.id === soloId);
        rrPairFirst = { id: soloId, eventId: id, name: solo ? solo.name : '' };
        toast(`Picked ${rrPairFirst.name || 'solo'} — now tap a second solo to pair them.`);
        renderRREvent(id);
        return;
      }
      if (rrPairFirst.id === soloId) { rrPairFirst = null; renderRREvent(id); return; }
      try {
        await post(`/api/admin/round-robin/events/${id}/pair`, { soloIdA: rrPairFirst.id, soloIdB: soloId });
        toast('Paired into a team.');
        rrPairFirst = null;
        renderRREvent(id);
      } catch (e) { toast(e.message); }
    };
  });
  const pubBtn = document.getElementById('rr-publish');
  if (pubBtn) {
    pubBtn.onclick = async () => {
      try {
        await api(`/api/admin/round-robin/events/${id}`, { method: 'PATCH', body: JSON.stringify({ published: !event.published }) });
        toast(event.published ? 'Night unpublished — sign-ups closed.' : 'Night published — members can join.');
        renderRREvent(id);
      } catch (e) { toast(e.message); }
    };
  }
  const closeBtn = document.getElementById('rr-close-signups');
  if (closeBtn) {
    closeBtn.onclick = async () => {
      try {
        await api(`/api/admin/round-robin/events/${id}`, { method: 'PATCH', body: JSON.stringify({ published: false }) });
        toast('Sign-ups closed.');
        renderRREvent(id);
      } catch (e) { toast(e.message); }
    };
  }
  if (!rrScoreMatchId) {
    refreshTimer = setInterval(async () => {
      // Don't wipe a join in progress — if the viewer is typing in the
      // join box, skip this refresh cycle.
      const ae = document.activeElement;
      if (ae && ae.closest && ae.closest('#rr-join-box')) return;
      await quietRefresh(`rr:${id}`,
        () => api(rrEventUrl(id, archived)),
        (fresh) => renderRREvent(id, { ...opts, data: fresh }));
    }, 30000);
  }
}

// Dedicated one-match score screen, mirroring the league flow: stacked
// names, plain score boxes, white card.
function renderRRScoreView(id, m, byId, num, event) {
  const t1 = esc(byId.get(m.team1_id)?.label || '');
  const t2 = esc(byId.get(m.team2_id)?.label || '');
  const scored = m.score1 != null;
  app.innerHTML = `
    <div class="match-card">
      <h3>Match ${num} · Court ${m.court} · Round ${m.round}</h3>
      <p class="muted">${rrRuleLine(event, m.target_score)}</p>
      ${event && event.scoring === 'rally' ? '<p class="muted">Point on every rally.</p>' : ''}
      <div class="teams">${t1}</div>
      <div class="score-row">
        <input type="text" inputmode="numeric" id="rr-s1" value="${scored ? m.score1 : ''}" placeholder="—" aria-label="Team 1 score">
      </div>
      <div class="vs" style="text-align:center">VS</div>
      <div class="teams">${t2}</div>
      <div class="score-row">
        <input type="text" inputmode="numeric" id="rr-s2" value="${scored ? m.score2 : ''}" placeholder="—" aria-label="Team 2 score">
      </div>
      <div class="score-row">
        <button class="btn" id="rr-svSave">Save score</button>
        ${scored ? `<button class="btn secondary small" id="rr-svClear">Clear</button>` : ''}
        <button class="btn secondary" id="rr-svBack">Back</button>
      </div>
    </div>`;
  document.getElementById('rr-svBack').onclick = () => { rrScoreMatchId = null; renderRREvent(id); };
  document.getElementById('rr-svSave').onclick = async () => {
    const s1 = document.getElementById('rr-s1').value;
    const s2 = document.getElementById('rr-s2').value;
    const n1 = s1 === '' ? null : +s1;
    const n2 = s2 === '' ? null : +s2;
    if (n1 == null || n2 == null) { toast('Enter both scores.'); return; }
    if (!Number.isInteger(n1) || !Number.isInteger(n2) || n1 < 0 || n2 < 0 || n1 > 30 || n2 > 30) { toast('Scores must be whole numbers from 0 to 30.'); return; }
    const err = rrScoreError(n1, n2, m.target_score, event && event.scoring);
    if (err) { toast(err); return; }
    try {
      await post(`/api/round-robin/events/${id}/matches/${m.id}/score`, { score1: n1, score2: n2 });
      toast('Score saved.');
      rrScoreMatchId = null;
      renderRREvent(id);
    } catch (e) { toast(e.message); }
  };
  const clearBtn = document.getElementById('rr-svClear');
  if (clearBtn) {
    clearBtn.onclick = async () => {
      try {
        await post(`/api/round-robin/events/${id}/matches/${m.id}/score`, { score1: null, score2: null });
        toast('Score cleared.');
        rrScoreMatchId = null;
        renderRREvent(id);
      } catch (e) { toast(e.message); }
    };
  }
}

// ---------- Rotating partners ----------
// Same night shape as a fixed-team round robin, but players rotate
// partners every round and each player carries their own points into a
// personal bank. The winner is the top player by the night's winner rule,
// not the top team. Free play only — no fee, no payouts.
async function renderRotEvent(id, data, opts = {}) {
  const archived = !!opts.archived;
  clearInterval(refreshTimer);
  if (archived) rrScoreMatchId = null; // archived nights never open a score screen
  if (!data) {
    data = await api(rrEventUrl(id, archived)).catch((e) => ({ error: e.message }));
    if (data.error || !data.event) {
      app.innerHTML = archived
        ? `<div class="fin-dark">${finBackBar('rr', id, 'finished')}<p>${esc(data.error || 'Not found.')}</p></div>`
        : `<div class="banner warn">${esc(data.error || 'Not found.')}</div>`;
      if (archived) wireFinBar();
      return;
    }
  }
  noteRenderedData(`rr-rot:${id}`, data);
  const { event, players, matches, standings, byes, mainPlayerId, rotatorIds, isAdmin } = data;
  // Admin-only "NEW" tags on players who signed up since the rr seen
  // marker — same set the Round Robin "N new" badge counts. Players
  // never see these.
  let rrSeenAt = null;
  if (isAdmin && !archived) {
    try { ({ rrSeenAt } = await api('/api/admin/alerts')); } catch { rrSeenAt = null; }
  }
  // "View as player": when an Admin flips the switch, the page renders
  // exactly as a player sees it — every admin-control gate below reads
  // showAdmin, never isAdmin.
  const showAdmin = archived ? false : isAdmin && !viewAsPlayer();
  // Member list for the Admin add-player picker (members only, never typed).
  // Needed in setup and while playing — a late arrival is added on the
  // spot once the night has started.
  const members = (showAdmin && (event.status === 'setup' || event.status === 'playing'))
    ? (await api('/api/members').catch(() => ({ members: [] }))).members || []
    : [];
  const playersById = new Map(players.map((p) => [p.id, p]));
  const numOf = new Map(matches.map((m, i) => [m.id, i + 1]));
  const finished = event.status === 'completed';
  const rule = event.winner_rule || 'ep';
  if (rrScoreMatchId) {
    const open = matches.find((m) => m.id === rrScoreMatchId);
    if (open) { renderRotScoreView(id, open, playersById, numOf.get(open.id), event); return; }
    rrScoreMatchId = null;
  }
  const mainPlayer = mainPlayerId ? playersById.get(mainPlayerId) : null;
  const rotators = (rotatorIds || []).map((rid) => playersById.get(rid)).filter(Boolean);
  const placeLabel = (n) => ['1ST', '2ND', '3RD'][n - 1] || `${n}TH`;
  let html = `${archived ? finBackBar('rr', id, data.state || 'finished') : ''}
    <h1>${esc(event.name)}</h1>
    <p class="muted">${esc(rrWhen(event))} · Free Charity · Rotating partners · Winner: ${esc(rotWinnerLabel(rule))} · ${rrStatusLabel(event.status)}</p>
    ${archived ? `<p class="fin-readonly">Read-only — this night is in the archive.${data.state === 'deleted' ? ' It was deleted, so players can no longer see it.' : ''}</p>` : ''}
    ${!archived && isAdmin ? `<div class="btnrow"><button class="btn secondary small" id="rot-view-toggle">${viewAsPlayer() ? 'Viewing as: Player — switch to Organizer' : 'Viewing as: Organizer — switch to Player'}</button></div>` : ''}
    ${event.status === 'setup' ? `<p class="muted">${esc(rrCloseLabel(event))}</p>` : ''}`;
  if (finished) html += `<div class="banner finished">Night finished — final standings below.</div>`;
  // Leaders while playing, Winners once finished — top 3 places (a
  // genuine tie can put more than 3 players on the card) among players
  // who have played, by the night's winner rule and tiebreakers.
  if (standings.some((s) => s.played > 0)) {
    html += `<div class="card medal-flag">${FLAG_WRAP_HTML}<strong>${finished ? 'Winners' : 'Leaders'}</strong>
      ${standings.filter((s) => s.played > 0 && s.rank <= 3)
        .map((s) => `<div class="rr-place">
          <div class="rr-medal">${medalSvg(s.rank, 'mid')}</div>
          <div class="rr-place-info">
            <div class="rr-place-label">${placeLabel(s.rank)} PLACE</div>
            <div class="rr-place-team">${esc(s.name)}</div>
            <div class="muted">${rotStandingLine(s, rule)}</div>
            ${rotTieNote(s) ? `<div class="muted">${esc(rotTieNote(s))}</div>` : ''}
          </div>
        </div>`)
        .join('')}
      ${flagPauseBtnHtml()}
    </div>`;
  }
  const meId = getIdentity() ? getIdentity().personId : null;
  const myPlayer = meId ? players.find((p) => p.person_id === meId) : null;
  const nightFull = players.length >= (event.max_players || 12);
  if (!archived && event.status === 'setup' && event.published) {
    html += `<div class="card" id="rr-join-box"><h3>Join this night</h3>`;
    if (!meId) {
      html += `<p class="muted">Sign-ups are open — tap your name to join.</p>
        <div class="searchrow"><input type="text" id="rr-who-q" placeholder="Search your name…" autocomplete="off"></div>
        <div id="rr-who-list"><p class="muted">Type your name above.</p></div>
        <p class="muted">Not a member yet? <a href="#/members">Become a free MPA member</a> first.</p>`;
    } else if (myPlayer) {
      html += `<p>You're in — <strong>${esc(myPlayer.name)}</strong></p>
        <div class="btnrow"><button class="btn secondary small" id="rr-leave">Leave this night</button></div>`;
    } else {
      html += `<p>Join as <strong>${esc(getIdentity().name)}</strong> — partners rotate every round, and your points are yours.</p>
        <div class="btnrow"><button class="btn" id="rr-join" ${nightFull ? 'disabled' : ''}>Join this night</button></div>
        ${nightFull ? `<p class="muted">This night is full (${event.max_players || 12} players).</p>` : ''}`;
    }
    html += `</div>`;
  }
  // Players card: in setup for everyone (Admin adds, players see the
  // list), and while playing for the Admin only — so a late arrival can
  // be added on the spot. Remove buttons and the Main + rotators picker
  // stay setup-only: removing a player or changing the main mid-night
  // would break the schedule.
  if (event.status === 'setup' || (showAdmin && event.status === 'playing')) {
    const rotNames = rotators.map((p) => esc(p.name)).join(', ');
    const canRemove = showAdmin && event.status === 'setup';
    html += `<div class="card"><h3>Players — ${players.length}</h3>
      ${players.map((p) => `<div>${esc(p.name)}${showAdmin && isNewRrRow(p, rrSeenAt) ? newTagHtml() : ''}${p.id === mainPlayerId ? ' <span class="br-seed">MAIN</span>' : ''}${(rotatorIds || []).includes(p.id) ? ` <span class="muted">rotates with ${esc(mainPlayer ? mainPlayer.name : 'the main')}</span>` : ''}${canRemove ? ` <button class="btn secondary small" data-rm-player="${p.id}">Remove</button>` : ''}</div>`).join('') || '<p class="muted">No players yet.</p>'}
      ${showAdmin ? `<label>Player</label><div id="rot-p"></div>
      <div class="btnrow"><button class="btn small" id="rr-add-player">Add player</button></div>` : '<p class="muted">Waiting for the organizer to add players and build the night.</p>'}
    </div>`;
    if (showAdmin && event.status === 'setup') {
      html += `<div class="card"><h3>Main player + rotators</h3>
        <p class="muted">One main player — the others take turns partnering the main. Whoever isn't with the main that round partners with someone from the rest of the field. Nobody sits out because of the main/rotator setup.</p>
        <label>Main player</label>
        <div class="level-pick" id="rr-main-pick">${players.map((p) => `<button type="button" data-rot-main="${p.id}"${p.id === mainPlayerId ? ' class="picked"' : ''}>${esc(p.name)}</button>`).join('') || '<span class="muted">Add players first.</span>'}</div>
        <label>Rotates with ${mainPlayer ? esc(mainPlayer.name) : 'the main'}</label>
        <div class="level-pick" id="rr-rot-pick">${mainPlayer ? players.filter((p) => p.id !== mainPlayerId).map((p) => `<button type="button" data-rot-rot="${p.id}"${(rotatorIds || []).includes(p.id) ? ' class="picked"' : ''}>${esc(p.name)}</button>`).join('') : '<span class="muted">Pick a main player first.</span>'}</div>
        <p class="muted">${mainPlayer ? `Main: <strong>${esc(mainPlayer.name)}</strong>${rotNames ? ` · Rotators: <strong>${rotNames}</strong>` : ' · No rotators yet — everyone rotates freely.'}` : 'No main player picked yet — everyone rotates freely.'}</p>
      </div>`;
      html += `<div class="card"><h3>Night settings</h3>
        <p>Winner decided by <select id="rr-edit-winner">${ROT_WINNER_RULES.map((r) => `<option value="${r.id}"${r.id === rule ? ' selected' : ''}>${esc(r.label)} — ${esc(r.desc)}</option>`).join('')}</select></p>
        <div class="btnrow"><button class="btn small" id="rr-save-settings">Save settings</button></div>
        <p>Sign-ups: <strong>${event.published ? 'Open — members can join' : 'Closed — members cannot join'}</strong></p>
        <div class="btnrow"><button class="btn secondary small" id="rr-publish">${event.published ? 'Unpublish' : 'Publish'}</button>${event.published ? '<button class="btn secondary small" id="rr-close-signups">Close signups</button>' : ''}</div>
        <div class="btnrow"><button class="btn" id="rr-build" ${players.length < 4 ? 'disabled' : ''}>Build the night</button>
        <button class="btn secondary small" id="rr-delete">Delete night</button></div>
        <p class="muted">Building rotates partners every round — ${players.length} players make ${5 * Math.floor(players.length / 4)} games to 11 over 5 rounds.</p>
      </div>`;
    }
  }
  if (matches.length) {
    const games = matches;
    const done = games.filter((m) => m.score1 != null);
    const sideLabel = (a, b) => `${esc(playersById.get(a)?.name || '')} & ${esc(playersById.get(b)?.name || '')}`;
    const cardHtml = (m, isCurrentRound) => {
      const scored = m.score1 != null;
      const s1Win = scored && m.score1 > m.score2;
      const s2Win = scored && m.score2 > m.score1;
      const teamRow = (label, won, lost, score) =>
        `<div class="teams${won ? ' rr-team-win' : lost ? ' rr-team-lose' : ''}">${label}${scored ? ` <span class="rr-score">${score}</span>` : ''}</div>`;
      const canScore = !archived && !finished && !scored && isCurrentRound;
      const canEdit = !finished && scored && showAdmin;
      return `<div class="match-card">
        <div class="teams">Match ${numOf.get(m.id)}</div>
        <p class="muted">${rrRuleLine(event, m.target_score)}</p>
        <div class="muted">Court ${m.court} · Round ${m.round}</div>
        ${teamRow(sideLabel(m.p1_id, m.p2_id), s1Win, s2Win, m.score1)}
        <div class="vs">VS</div>
        ${teamRow(sideLabel(m.p3_id, m.p4_id), s2Win, s1Win, m.score2)}
        ${canScore ? `<button class="btn" data-rr-score="${m.id}">SCORE</button>` : ''}
        ${canEdit ? `<button class="rr-edit" data-rr-score="${m.id}">Edit</button>` : ''}
      </div>`;
    };
    const upcoming = games.filter((m) => m.score1 == null);
    const rounds = [...new Set(games.map((m) => m.round))].sort((a, b) => a - b);
    const currentRound = upcoming.length ? Math.min(...upcoming.map((m) => m.round)) : null;
    const nextRound = currentRound == null ? null : Math.min(...rounds.filter((r) => r > currentRound), Infinity);
    const roundStatus = (r) => {
      if (r === currentRound) return ['playing', 'Now playing'];
      if (games.filter((m) => m.round === r).every((m) => m.score1 != null)) return ['completed', 'Completed'];
      return r === nextRound ? ['next', 'Up next'] : ['upcoming', 'Upcoming'];
    };
    html += `<h2>Matches</h2>`;
    const orderedRounds = currentRound == null ? rounds : [currentRound, ...rounds.filter((r) => r !== currentRound)];
    for (const r of orderedRounds) {
      const [cls, label] = roundStatus(r);
      const roundByes = (byes || []).filter((b) => b.round === r);
      html += `<section class="rr-round"><h3>Round ${r} <span class="badge ${cls}">${label}</span></h3>${roundByes.length ? `<p class="muted">Sitting out: ${roundByes.map((b) => esc(playersById.get(b.playerId)?.name || '')).join(', ')}</p>` : ''}<div class="rr-matches">` + games.filter((m) => m.round === r).map((m) => cardHtml(m, r === currentRound)).join('') + `</div></section>`;
    }
    if (standings.length && standings.some((s) => s.played > 0)) {
      html += `<div class="card"><h3>Standings</h3>
        ${standings
          .map(
            (s) => `<div>${s.rank}. <strong>${esc(s.name)}</strong>${meId && playersById.get(s.playerId)?.person_id === meId ? ' <span class="you-badge">YOU</span>' : ''} — ${rotStandingLine(s, rule)}${rotTieNote(s) ? ` · ${esc(rotTieNote(s))}` : ''}</div>`
          )
          .join('')}
      </div>`;
    }
    if (showAdmin && event.status === 'playing') {
      html += `<div class="btnrow"><button class="btn" id="rr-finish">Finish the night</button>${done.length === 0 ? '<button class="btn secondary" id="rr-rebuild">Rebuild the night</button>' : ''}<button class="btn secondary" id="rr-delete">Delete night</button></div>`;
    }
    if (showAdmin && finished) {
      html += `<div class="btnrow"><button class="btn secondary" id="rr-reopen">Reopen the night</button><button class="btn secondary" id="rr-delete">Delete night</button></div>`;
    }
  }
  // Archived nights render inside the dark Finished shell; the live
  // night page keeps the app's normal light theme.
  if (archived) html = `<div class="fin-dark">${html}</div>`;
  app.innerHTML = html;
  paintFlags();
  if (archived) wireFinBar();

  // ----- wiring -----
  // "View as player" switch: flips the per-device flag and re-renders.
  const viewToggle = document.getElementById('rot-view-toggle');
  if (viewToggle) {
    viewToggle.onclick = () => { setViewAsPlayer(!viewAsPlayer()); renderRotEvent(id, null, opts); };
  }
  // Pause the wave: toggles body.paused and re-renders so the button
  // label follows the state.
  const flagPause = document.getElementById('flag-pause');
  if (flagPause) {
    flagPause.onclick = () => { document.body.classList.toggle('paused'); renderRotEvent(id, null, opts); };
  }
  const finishBtn = document.getElementById('rr-finish');
  if (finishBtn) {
    finishBtn.onclick = async () => {
      try {
        await post(`/api/admin/round-robin/events/${id}/finish`, {});
        toast('Night finished.');
        renderRotEvent(id);
      } catch (e) {
        if (/unscored/.test(e.message) && confirm(`${e.message} Finish anyway?`)) {
          try {
            await post(`/api/admin/round-robin/events/${id}/finish`, { force: true });
            toast('Night finished.');
            renderRotEvent(id);
          } catch (e2) { toast(e2.message); }
        } else if (!/unscored/.test(e.message)) {
          toast(e.message);
        }
      }
    };
  }
  const rebuildBtn = document.getElementById('rr-rebuild');
  if (rebuildBtn) {
    rebuildBtn.onclick = async () => {
      if (!confirm('Rebuild the night? The current schedule is replaced.')) return;
      try {
        await post(`/api/admin/round-robin/events/${id}/build`, {});
        toast('Night rebuilt.');
        renderRotEvent(id);
      } catch (e) { toast(e.message); }
    };
  }
  const reopenBtn = document.getElementById('rr-reopen');
  if (reopenBtn) {
    reopenBtn.onclick = async () => {
      try {
        await post(`/api/admin/round-robin/events/${id}/reopen`, {});
        toast('Night reopened.');
        renderRotEvent(id);
      } catch (e) { toast(e.message); }
    };
  }
  const deleteBtn = document.getElementById('rr-delete');
  if (deleteBtn) {
    deleteBtn.onclick = async () => {
      if (!confirm('Delete this night? This cannot be undone.')) return;
      try {
        await fetch(`/api/admin/round-robin/events/${id}`, { method: 'DELETE' });
        location.hash = '#/roundrobin';
      } catch (e) { toast(e.message); }
    };
  }
  const buildBtn = document.getElementById('rr-build');
  if (buildBtn) {
    buildBtn.onclick = async () => {
      try {
        const r = await post(`/api/admin/round-robin/events/${id}/build`, {});
        toast(`${r.matches} games built over ${r.rounds} rounds.`);
        renderRotEvent(id);
      } catch (e) { toast(e.message); }
    };
  }
  const publishBtn = document.getElementById('rr-publish');
  if (publishBtn) {
    publishBtn.onclick = async () => {
      try {
        await post(`/api/admin/round-robin/events/${id}`, { published: !event.published });
        renderRotEvent(id);
      } catch (e) { toast(e.message); }
    };
  }
  const closeBtn = document.getElementById('rr-close-signups');
  if (closeBtn) {
    closeBtn.onclick = async () => {
      try {
        await post(`/api/admin/round-robin/events/${id}`, { published: false });
        renderRotEvent(id);
      } catch (e) { toast(e.message); }
    };
  }
  const saveSettingsBtn = document.getElementById('rr-save-settings');
  if (saveSettingsBtn) {
    saveSettingsBtn.onclick = async () => {
      try {
        await post(`/api/admin/round-robin/events/${id}`, {
          winner_rule: document.getElementById('rr-edit-winner').value,
        });
        toast('Settings saved.');
        renderRotEvent(id);
      } catch (e) { toast(e.message); }
    };
  }
  // Admin add-player picker: members already on the night (by person id,
  // or by name on a legacy hand-added player) are excluded.
  const rotPick = memberPickSlot('rot-p', id);
  const addPlayerBtn = document.getElementById('rr-add-player');
  if (addPlayerBtn) {
    const rotTaken = (m) => players.some((p) => p.person_id === m.person_id
      || (p.name && p.name.toLowerCase() === m.name.toLowerCase()));
    const rotSyncAdd = () => { addPlayerBtn.disabled = !memberPickReady(rotPick.pick); };
    renderMemberPicker('rot-p', members, rotTaken, rotSyncAdd, true);
    rotSyncAdd();
    addPlayerBtn.onclick = async () => {
      if (!memberPickReady(rotPick.pick)) { toast('Pick a member or add a guest.'); return; }
      try {
        const r = await post(`/api/admin/round-robin/events/${id}/players`, memberPickBody(rotPick.pick, 'personId', 'guest'));
        toast(r.joinsFromRound
          ? `${rotPick.pick.name.trim()} added — joins from Round ${r.joinsFromRound}.`
          : `${rotPick.pick.name.trim()} added.`);
        rotPick.pick = null;
        renderRotEvent(id);
      } catch (e) { toast(e.message); }
    };
  }
  app.querySelectorAll('[data-rm-player]').forEach((btn) => {
    btn.onclick = async () => {
      try {
        await fetch(`/api/admin/round-robin/events/${id}/players/${btn.dataset.rmPlayer}`, { method: 'DELETE' });
        renderRotEvent(id);
      } catch (e) { toast(e.message); }
    };
  });
  const saveRotation = async (nextMain, nextRotators) => {
    try {
      await post(`/api/admin/round-robin/events/${id}/rotation`, { mainPlayerId: nextMain, rotatorPlayerIds: nextRotators });
      renderRotEvent(id);
    } catch (e) { toast(e.message); }
  };
  app.querySelectorAll('button[data-rot-main]').forEach((b) => {
    b.onclick = () => {
      const picked = +b.dataset.rotMain;
      // Tapping the current main clears the main player.
      const nextMain = picked === mainPlayerId ? null : picked;
      const nextRotators = (rotatorIds || []).filter((x) => x !== nextMain);
      saveRotation(nextMain, nextRotators);
    };
  });
  app.querySelectorAll('button[data-rot-rot]').forEach((b) => {
    b.onclick = () => {
      const picked = +b.dataset.rotRot;
      let nextRotators = [...(rotatorIds || [])];
      if (nextRotators.includes(picked)) nextRotators = nextRotators.filter((x) => x !== picked);
      else {
        if (nextRotators.length >= 5) { toast('At most 5 players rotate with the main player.'); return; }
        nextRotators.push(picked);
      }
      saveRotation(mainPlayerId, nextRotators);
    };
  });
  const joinBtn = document.getElementById('rr-join');
  if (joinBtn) {
    joinBtn.onclick = async () => {
      if (!meId) return;
      try {
        const r = await post(`/api/round-robin/events/${id}/join`, { personId: meId });
        toast(`You're in — ${r.player.name}.`);
        renderRotEvent(id);
      } catch (e) { toast(e.message); }
    };
  }
  const leaveBtn = document.getElementById('rr-leave');
  if (leaveBtn) {
    leaveBtn.onclick = async () => {
      try {
        await post(`/api/round-robin/events/${id}/leave`, {});
        toast('You left the night.');
        renderRotEvent(id);
      } catch (e) { toast(e.message); }
    };
  }
  const whoQ = document.getElementById('rr-who-q');
  if (whoQ) {
    let whoTimer = null;
    whoQ.oninput = () => {
      clearTimeout(whoTimer);
      whoTimer = setTimeout(async () => {
        const q = whoQ.value.trim();
        const list = document.getElementById('rr-who-list');
        if (!list) return;
        if (q.length < 2) { list.innerHTML = '<p class="muted">Type your name above.</p>'; return; }
        list.innerHTML = '<p class="muted">Searching…</p>';
        const res = await api(`/api/members/search?q=${encodeURIComponent(q)}`).catch(() => ({ members: [] }));
        const rows = res.members || [];
        list.innerHTML = rows.length
          ? rows.map((m) => `<div class="rr-person-row" data-person-id="${m.id}" data-person-name="${esc(m.name)}"><span>${esc(m.name)}</span><span class="muted">${m.self_rated ? 'Self-rated ' : ''}${m.dupr_rating ?? '—'}</span></div>`).join('')
          : `<p class="muted">No member found for “${esc(q)}”.</p>`;
        list.querySelectorAll('.rr-person-row').forEach((row) => {
          row.onclick = async () => {
            try {
              const r = await post(`/api/round-robin/events/${id}/join`, { personId: +row.dataset.personId });
              setIdentity(r.player.person_id, r.player.name);
              toast(`You're in — ${r.player.name}.`);
              renderRotEvent(id);
            } catch (e) { toast(e.message); }
          };
        });
      }, 250);
    };
  }
  app.querySelectorAll('button[data-rr-score]').forEach((b) => {
    b.onclick = () => {
      rrScoreMatchId = +b.dataset.rrScore;
      renderRotEvent(id, data, opts);
    };
  });
  refreshTimer = setInterval(async () => {
    // Only the join view refreshes, and never while the viewer is typing
    // in the join box — same guard as the fixed-team night.
    if (!document.getElementById('rr-join-box')) return;
    const ae = document.activeElement;
    if (ae && ae.closest && ae.closest('#rr-join-box')) return;
    await quietRefresh(`rr-rot:${id}`,
      () => api(rrEventUrl(id, archived)),
      (fresh) => renderRotEvent(id, fresh, opts));
  }, 30000);
}

// Dedicated one-match score screen for a rotating night: stacked pairs,
// plain score boxes, white card — same shape as the fixed-team screen.
function renderRotScoreView(id, m, playersById, num, event) {
  const s1 = `${esc(playersById.get(m.p1_id)?.name || '')} & ${esc(playersById.get(m.p2_id)?.name || '')}`;
  const s2 = `${esc(playersById.get(m.p3_id)?.name || '')} & ${esc(playersById.get(m.p4_id)?.name || '')}`;
  const scored = m.score1 != null;
  app.innerHTML = `
    <div class="match-card">
      <h3>Match ${num} · Court ${m.court} · Round ${m.round}</h3>
      <p class="muted">${rrRuleLine(event, m.target_score)}</p>
      ${event && event.scoring === 'rally' ? '<p class="muted">Point on every rally.</p>' : ''}
      <div class="teams">${s1}</div>
      <div class="score-row">
        <input type="text" inputmode="numeric" id="rr-s1" value="${scored ? m.score1 : ''}" placeholder="—" aria-label="Side 1 score">
      </div>
      <div class="vs" style="text-align:center">VS</div>
      <div class="teams">${s2}</div>
      <div class="score-row">
        <input type="text" inputmode="numeric" id="rr-s2" value="${scored ? m.score2 : ''}" placeholder="—" aria-label="Side 2 score">
      </div>
      <div class="score-row">
        <button class="btn" id="rr-svSave">Save score</button>
        ${scored ? `<button class="btn secondary small" id="rr-svClear">Clear</button>` : ''}
        <button class="btn secondary" id="rr-svBack">Back</button>
      </div>
    </div>`;
  document.getElementById('rr-svBack').onclick = () => { rrScoreMatchId = null; renderRotEvent(id); };
  document.getElementById('rr-svSave').onclick = async () => {
    const s1v = document.getElementById('rr-s1').value.trim();
    const s2v = document.getElementById('rr-s2').value.trim();
    if (s1v === '' || s2v === '') { toast('Enter both scores.'); return; }
    const n1 = +s1v;
    const n2 = +s2v;
    if (!Number.isInteger(n1) || !Number.isInteger(n2) || n1 < 0 || n2 < 0) { toast('Scores must be whole numbers.'); return; }
    const err = rrScoreError(n1, n2, m.target_score, event && event.scoring);
    if (err) { toast(err); return; }
    try {
      await post(`/api/round-robin/events/${id}/matches/${m.id}/score`, { score1: n1, score2: n2 });
      toast('Score saved.');
      rrScoreMatchId = null;
      renderRotEvent(id);
    } catch (e) { toast(e.message); }
  };
  const clearBtn = document.getElementById('rr-svClear');
  if (clearBtn) {
    clearBtn.onclick = async () => {
      try {
        await post(`/api/round-robin/events/${id}/matches/${m.id}/score`, { score1: null, score2: null });
        toast('Score cleared.');
        rrScoreMatchId = null;
        renderRotEvent(id);
      } catch (e) { toast(e.message); }
    };
  }
}

// ---------- Bracket ----------
// One-off double-elimination nights, separate from leagues and round robin.
// Fixed doubles teams stay together all night; teams are seeded by combined
// doubles rating, losers drop to a second bracket, lose twice and you're out.
// The winners-bracket champion meets the losers-bracket champion in the
// grand final, with a reset game if the losers champion wins the first final.
// Scoring mirrors the round robin flow: one match at a time, SCORE button,
// dedicated score screen, finished matches below.
//
// Two differences from round robin, both forced by the shape of a bracket:
// - A bracket night plays several matches at once (the whole play-in round
//   is ready on the first night), so a SCORE button sits on every match
//   whose teams are both decided and that has no score yet — not only on
//   one "round in play". Rounds are badged Now playing / Completed /
//   Waiting instead of being reordered, so the bracket always reads in
//   bracket order (winners rounds, then losers rounds, then grand final).
// - There is no standings table and no court assignment: a bracket has no
//   E/P order until it resolves, and matches are not scheduled onto courts.
let brScoreMatchId = null;
// Partner picked in the join box (survives the 30s refresh), and the first
// solo picked for Admin pairing. Both carry the event id they belong to,
// so a stale pick from another night is ignored.
let brJoinPartner = null; // { personId, name, eventId }
let brPairFirst = null; // { id, eventId, name }
const BRACKET_SIZES = [4, 6, 8, 10, 12, 16];

function brNextPow2(n) {
  let b = 1;
  while (b < n) b *= 2;
  return b;
}

// Round titles. Winners bracket by match count, with a play-in label when
// the top seeds waited on byes; losers bracket by index, the last round
// being the Losers Final; G is the Grand Final / Reset Game.
function brRoundTitle(bracket, round, count, n, isLastWb, isLastLb) {
  if (bracket === 'G') return round === 0 ? 'Grand Final' : 'Reset Game';
  if (bracket === 'W') {
    // The play-in check comes first: for 6 and 10 teams the play-in has
    // only 2 matches, which would otherwise read as a semifinal.
    if (round === 0 && brNextPow2(n) > n) return 'Winners Round 1 · Play-in';
    if (isLastWb) return 'Winners Final';
    if (count === 2) return 'Winners Semifinal';
    if (count === 4) return 'Winners Quarterfinal';
    if (count === 8) return 'Winners Round of 16';
    return `Winners Round ${round + 1}`;
  }
  if (isLastLb) return 'Losers Final';
  return `Losers Round ${round + 1}`;
}

// Gold trophy, drawn as inline SVG (never an emoji) — shared by the
// champion banner and the bracket tree's winner column.
const BR_TROPHY_SVG = `<svg class="br-trophy" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><path d="M18 8h28v8a14 14 0 0 1-28 0V8z" fill="#8a6100"/><path d="M18 12c-9 0-9 10 1 10" fill="none" stroke="#8a6100" stroke-width="4" stroke-linecap="round"/><path d="M46 12c9 0 9 10-1 10" fill="none" stroke="#8a6100" stroke-width="4" stroke-linecap="round"/><rect x="29.5" y="32" width="5" height="9" fill="#8a6100"/><rect x="22" y="41" width="20" height="5" rx="2" fill="#8a6100"/><rect x="17" y="46" width="30" height="6" rx="2" fill="#8a6100"/><path d="M32 13l1.7 3.4 3.8.6-2.8 2.7.7 3.8-3.4-1.8-3.4 1.8.7-3.8-2.8-2.7 3.8-.6z" fill="#fff3bf"/></svg>`;

// Pure layout for the bracket tree: columns of matches in bracket order —
// winners rounds, then losers rounds, then one grand-final column holding
// both grand-final games. A column draws the vertical elbow between its
// feeders only when the previous winners round had exactly twice as many
// matches — the clean two-to-one feed. Losers columns never draw it: their
// boxes are also fed by teams dropping down from the winners side, so the
// drop-in is explained in the caption under the tree instead.
function brTreeColumns(roundGroups) {
  const cols = [];
  let prevW = null;
  for (const g of roundGroups) {
    if (g.bracket === 'G') {
      const gf = cols.find((c) => c.bracket === 'G');
      if (gf) { gf.matches.push(...g.matches); continue; }
      cols.push({ bracket: 'G', head: 'Grand Final', matches: [...g.matches], vertical: false });
      continue;
    }
    const vertical = g.bracket === 'W' && !!prevW && prevW.matches.length === 2 * g.matches.length;
    cols.push({ bracket: g.bracket, head: g.title, matches: [...g.matches], vertical });
    if (g.bracket === 'W') prevW = g;
  }
  return cols;
}

async function renderBrList() {
  // Nights list only — creating a night lives on the Admin page
  // ("Bracket" section), where the create card lives.
  app.innerHTML = `<h1>Bracket</h1>
    <p class="muted">One-off double-elimination bracket nights, separate from leagues. Fixed teams stay together all night — lose twice and you're out, and the winners-bracket champion meets the losers-bracket champion in the grand final.</p>
    <div id="brList"><p class="muted">Loading…</p></div>`;
  const me = await api('/api/admin/me').catch(() => ({ admin: false }));
  const { events } = await api(`/api/bracket/events${viewerQs()}`).catch(() => ({ events: [] }));
  document.getElementById('brList').innerHTML = events.length
    ? events
        .map((ev) => {
          const joinOpen = ev.published && ev.status === 'setup' && !me.admin;
          return `<div class="card">
        <strong>${esc(ev.name)}</strong><br>
        <span class="muted">${esc(rrWhen(ev))} · Double elimination · ${rrKindLabel(ev.kind)} · ${rrStatusLabel(ev.status)}${ev.published && ev.status === 'setup' ? ' · Sign-ups open' : ''} · ${ev.team_count} team(s)${ev.solo_count ? ` · ${ev.solo_count} waiting to be paired` : ''}${ev.kind === 'money' ? ` · ${rrMoney(ev.fee_cents)} per person` : ''}${ev.match_count ? ` · ${ev.scored_count}/${ev.match_count} scored` : ''}</span>
        <div class="btnrow"><a class="btn ${joinOpen ? 'green ' : ''}small" href="#/bracket/${ev.id}">${joinOpen ? 'Join' : 'Open'}</a></div>
      </div>`;
        })
        .join('')
    : `<div class="card"><p>No bracket nights yet.</p></div>`;
}

async function renderBrEvent(id, opts = {}) {
  const archived = !!opts.archived;
  // Same refresh discipline as game days and round robin: clear the old
  // timer before setting a new one. No refresh while a score screen is
  // open, so typed scores are never wiped mid-entry.
  clearInterval(refreshTimer);
  if (archived) brScoreMatchId = null; // archived nights never open a score screen
  const data = opts.data || await api(brEventUrl(id, archived)).catch((e) => ({ error: e.message }));
  if (data.error || !data.event) {
    app.innerHTML = archived
      ? `<div class="fin-dark">${finBackBar('bracket', id, 'finished')}<p>${esc(data.error || 'Not found.')}</p></div>`
      : `<div class="banner warn">${esc(data.error || 'Not found.')}</div>`;
    if (archived) wireFinBar();
    return;
  }
  noteRenderedData(`br:${id}`, data);
  const { event, teams, solos = [], matches, podium, records, payouts, isAdmin } = data;
  // "View as player": when an Admin flips the switch, the page renders
  // exactly as a player sees it — every admin-control gate below reads
  // showAdmin, never isAdmin.
  const showAdmin = archived ? false : isAdmin && !viewAsPlayer();
  // Member list for the Admin add-team picker (members only, never typed).
  const members = (showAdmin && event.status === 'setup')
    ? (await api('/api/members').catch(() => ({ members: [] }))).members || []
    : [];
  const byId = new Map(teams.map((t) => [t.id, t]));
  const recByTeam = new Map(records.map((r) => [r.teamId, r]));
  const matchesById = new Map(matches.map((m) => [m.id, m]));
  // Matches arrive in creation order — number them 1..N for the night so
  // every card has its own number.
  const numOf = new Map(matches.map((m, i) => [m.id, i + 1]));
  const finished = event.status === 'completed';
  // Round groups, in bracket order: winners rounds, then losers rounds,
  // then the grand final. Each group knows its title and its match count.
  const maxWbRound = Math.max(-1, ...matches.filter((m) => m.bracket === 'W').map((m) => m.round));
  const maxLbRound = Math.max(-1, ...matches.filter((m) => m.bracket === 'L').map((m) => m.round));
  const roundGroups = [];
  for (const br of ['W', 'L', 'G']) {
    const rounds = [...new Set(matches.filter((m) => m.bracket === br).map((m) => m.round))].sort((a, b) => a - b);
    for (const r of rounds) {
      const ms = matches.filter((m) => m.bracket === br && m.round === r);
      roundGroups.push({
        bracket: br,
        round: r,
        matches: ms,
        title: brRoundTitle(br, r, ms.length, teams.length, br === 'W' && r === maxWbRound, br === 'L' && r === maxLbRound),
      });
    }
  }
  const titleOf = (m) => {
    const g = roundGroups.find((x) => x.bracket === m.bracket && x.round === m.round);
    return g ? g.title : '';
  };
  // A slot that hasn't resolved yet: say who it will be ("Winner · Winners
  // Quarterfinal · Game 2"). Seed slots always resolve once the night is
  // built, so they only show as a fallback.
  const slotLabel = (slot) => {
    if (slot.type === 'seed') return `#${slot.ref}`;
    const src = matchesById.get(slot.ref);
    if (!src) return '—';
    return `${slot.type === 'winner' ? 'Winner' : 'Loser'} · ${titleOf(src)} · Game ${src.game_no}`;
  };
  const gf1 = matches.find((m) => m.bracket === 'G' && m.round === 0);
  const gf1Decided = !!gf1 && gf1.score1 != null;
  if (brScoreMatchId) {
    const open = matches.find((m) => m.id === brScoreMatchId);
    if (open) { renderBrScoreView(id, open, byId, numOf.get(open.id), titleOf(open)); return; }
    brScoreMatchId = null;
  }
  let html = `${archived ? finBackBar('bracket', id, data.state || 'finished') : ''}
    <h1>${esc(event.name)}</h1>
    <p class="muted">${esc(rrWhen(event))} · Double elimination · ${rrKindLabel(event.kind)} · ${rrStatusLabel(event.status)}</p>
    ${archived ? `<p class="fin-readonly">Read-only — this night is in the archive.${data.state === 'deleted' ? ' It was deleted, so players can no longer see it.' : ''}</p>` : ''}
    ${!archived && isAdmin ? `<div class="btnrow"><button class="btn secondary small" id="br-view-toggle">${viewAsPlayer() ? 'Viewing as: Player — switch to Organizer' : 'Viewing as: Organizer — switch to Player'}</button></div>` : ''}
    ${event.status === 'setup' ? `<p class="muted">${esc(rrCloseLabel(event))}</p>` : ''}`;
  // Champion banner — as soon as the grand final decides a champion, even
  // before the night is marked finished. Gated on the podium, never on
  // `finished`: the night can sit at "playing" with every match scored
  // and still have a champion to show.
  const gf2 = matches.find((m) => m.bracket === 'G' && m.round === 1);
  const champTeam = podium && podium.champion != null ? byId.get(podium.champion) : null;
  const runnerTeam = podium && podium.runnerUp != null ? byId.get(podium.runnerUp) : null;
  const champRec = champTeam ? recByTeam.get(champTeam.id) : null;
  const gfLine = (() => {
    if (!champTeam || !gf1 || gf1.score1 == null) return '';
    const champScore = (m) => (m.team1_id === champTeam.id ? m.score1 : m.score2);
    const oppScore = (m) => (m.team1_id === champTeam.id ? m.score2 : m.score1);
    const over = runnerTeam ? ` over ${esc(runnerTeam.label)}` : '';
    if (gf2 && gf2.score1 != null) {
      return `Lost the first Grand Final ${champScore(gf1)}–${oppScore(gf1)}, won the reset ${champScore(gf2)}–${oppScore(gf2)}${over}`;
    }
    return `Won the Grand Final ${champScore(gf1)}–${oppScore(gf1)}${over}`;
  })();
  if (champTeam) {
    html += `<div class="br-champ">
      <div class="br-champ-shimmer"></div>
      <span class="br-spark" style="top:10%;left:5%;font-size:14px">✦</span>
      <span class="br-spark" style="top:6%;left:24%;font-size:11px;animation-delay:.4s">✦</span>
      <span class="br-spark" style="top:16%;left:42%;font-size:15px;animation-delay:.9s">✦</span>
      <span class="br-spark" style="top:8%;left:63%;font-size:12px;animation-delay:.2s">✦</span>
      <span class="br-spark" style="top:14%;left:82%;font-size:14px;animation-delay:1.2s">✦</span>
      <span class="br-spark" style="top:22%;left:93%;font-size:11px;animation-delay:.7s">✦</span>
      <span class="br-spark" style="top:68%;left:4%;font-size:12px;animation-delay:1.5s">✦</span>
      <span class="br-spark" style="top:82%;left:16%;font-size:11px;animation-delay:.5s">✦</span>
      <span class="br-spark" style="top:86%;left:55%;font-size:13px;animation-delay:1.1s">✦</span>
      <span class="br-spark" style="top:74%;left:90%;font-size:12px;animation-delay:.3s">✦</span>
      <div class="br-champ-trophy">${BR_TROPHY_SVG}</div>
      <div class="br-champ-label">CHAMPIONS</div>
      <div class="br-champ-team"><span class="br-seed">#${champTeam.seed}</span>${esc(champTeam.label)}</div>
      <div class="br-champ-sub">#${champTeam.seed} seed${champRec ? ` · ${champRec.w}W–${champRec.l}L` : ''} · ${esc(event.name)}</div>
      ${gfLine ? `<div class="br-champ-gf">${gfLine}</div>` : ''}
    </div>`;
  }
  if (finished) html += `<div class="banner finished">Night finished — final standings and payouts below.</div>`;
  const placeLabel = (n) => ['1ST', '2ND', '3RD'][n - 1] || `${n}TH`;
  if (event.kind === 'money' && payouts) {
    html += `<div class="card medal-flag">${FLAG_WRAP_HTML}<strong>Pot ${rrMoney(payouts.potCents)}</strong> <span class="muted">— ${teams.length * 2} players × ${rrMoney(event.fee_cents)} · ${esc(rrPayoutLabel(event.payout))}</span>
      ${payouts.places
        .map((p) => {
          const t = p.teamId != null ? byId.get(p.teamId) : null;
          const r = p.teamId != null ? recByTeam.get(p.teamId) : null;
          return `<div class="rr-place">
            <div class="rr-medal">${medalSvg(p.place, 'mid')}</div>
            <div class="rr-place-info">
              <div class="rr-place-label">${placeLabel(p.place)} PLACE</div>
              <div class="rr-place-team">${t ? `<span class="br-seed">#${t.seed}</span>${esc(t.label)}` : '<span class="muted">—</span>'}</div>
              ${r ? `<div class="muted">${r.w}W–${r.l}L</div>` : ''}
            </div>
            <div class="rr-place-amount"><strong>${rrMoney(p.amountCents)}</strong>${p.note ? `<div class="muted">${esc(p.note)}</div>` : ''}</div>
          </div>`;
        })
        .join('')}
      ${flagPauseBtnHtml()}
    </div>`;
  }
  // Free play: same medal winners view as money ball, without the money —
  // the podium (champion, runner-up, 3rd) once the night is finished. While
  // the night is still playing there is no Leaders card: a bracket has no
  // standings order until it resolves.
  if (event.kind !== 'money' && finished && podium) {
    const won = [
      { place: 1, teamId: podium.champion },
      { place: 2, teamId: podium.runnerUp },
      { place: 3, teamId: podium.third },
    ].filter((p) => p.teamId != null);
    if (won.length) {
      html += `<div class="card medal-flag">${FLAG_WRAP_HTML}<strong>Winners</strong>
        ${won
          .map((p) => {
            const t = byId.get(p.teamId);
            const r = recByTeam.get(p.teamId);
            return `<div class="rr-place">
              <div class="rr-medal">${medalSvg(p.place, 'mid')}</div>
              <div class="rr-place-info">
                <div class="rr-place-label">${placeLabel(p.place)} PLACE</div>
                <div class="rr-place-team">${t ? `<span class="br-seed">#${t.seed}</span>${esc(t.label)}` : '<span class="muted">—</span>'}</div>
                ${r ? `<div class="muted">${r.w}W–${r.l}L</div>` : ''}
              </div>
            </div>`;
          })
          .join('')}
        ${flagPauseBtnHtml()}
      </div>`;
    }
  }
  // Where the viewer stands on this night (person ids come from the
  // self-join endpoints; hand-added teams carry NULL ids and never match).
  const meId = getIdentity() ? getIdentity().personId : null;
  const myTeam = meId ? teams.find((t) => t.person1_id === meId || t.person2_id === meId) : null;
  const mySolo = meId ? solos.find((s) => s.person_id === meId) : null;
  const nightFull = teams.length >= (event.max_teams || 12);
  if (!archived && event.status === 'setup' && event.published) {
    // Join box — members join themselves. The organizer's add-by-hand form
    // stays below in the Teams card, and joining closes on its own once
    // the night is built (status playing).
    html += `<div class="card" id="br-join-box"><h3>Join this night</h3>`;
    if (!meId) {
      html += `<p class="muted">Sign-ups are open — tap your name to join.</p>
        <div class="searchrow"><input type="text" id="br-who-q" placeholder="Search your name…" autocomplete="off"></div>
        <div id="br-who-list"><p class="muted">Type your name above.</p></div>
        <p class="muted">Not a member yet? <a href="#/members">Become a free MPA member</a> first.</p>`;
    } else if (myTeam) {
      html += `<p>You're in — <strong>${esc(myTeam.label)}</strong></p>
        <div class="btnrow"><button class="btn secondary small" id="br-leave">Leave this night</button></div>`;
    } else if (mySolo) {
      html += `<p>You're signed up solo — waiting to be paired.</p>
        <div class="btnrow"><button class="btn secondary small" id="br-leave">Leave this night</button></div>`;
    } else {
      const partner = brJoinPartner && brJoinPartner.eventId === id ? brJoinPartner : null;
      html += `<p>Join as <strong>${esc(getIdentity().name)}</strong></p>
        <label>Partner (for a team)</label>
        <div class="searchrow"><input type="text" id="br-partner-q" placeholder="Search your partner's name…" autocomplete="off"></div>
        <div id="br-partner-list">${partner ? `<p>Partner: <strong>${esc(partner.name)}</strong> <button class="btn secondary small" id="br-partner-clear">Change</button></p>` : '<p class="muted">Pick a partner, or join solo and the organizer will pair you up.</p>'}</div>
        <div class="btnrow"><button class="btn" id="br-join-team" ${partner && !nightFull ? '' : 'disabled'}>Join as a team</button>
        <button class="btn secondary" id="br-join-solo" ${nightFull ? 'disabled' : ''}>Join solo</button></div>
        ${nightFull ? `<p class="muted">This night is full (${event.max_teams || 12} teams).</p>` : ''}`;
    }
    html += `</div>`;
  }
  if (event.status === 'setup') {
    html += `<div class="card"><h3>Teams — ${teams.length}</h3>
      ${teams.map((t) => `<div>${esc(t.label)}${showAdmin ? ` <button class="btn secondary small" data-rm-team="${t.id}">Remove</button>` : ''}</div>`).join('') || '<p class="muted">No teams yet.</p>'}
      ${showAdmin ? `<label>Player 1</label><div id="br-p1"></div><label>Player 2</label><div id="br-p2"></div>
      <div class="btnrow"><button class="btn small" id="br-add-team">Add team</button></div>` : '<p class="muted">Waiting for the organizer to add teams and build the night.</p>'}
    </div>`;
    if (solos.length) {
      html += `<div class="card"><h3>Waiting to be paired — ${solos.length}</h3>
        ${solos.map((s) => {
          const picked = showAdmin && brPairFirst && brPairFirst.eventId === id && brPairFirst.id === s.id;
          return `<div>${esc(s.name)}${showAdmin ? ` <button class="btn secondary small" data-br-pair="${s.id}"${picked ? ' disabled' : ''}>${picked ? 'Picked — now tap a second solo' : 'Pair'}</button>` : ''}</div>`;
        }).join('')}
        ${showAdmin ? '<p class="muted">Tap Pair on two solos to make them a team.</p>' : '<p class="muted">The organizer pairs solos into teams.</p>'}
      </div>`;
    }
    if (showAdmin) {
      const canBuild = BRACKET_SIZES.includes(teams.length);
      html += `<div class="card"><h3>Night settings</h3>
        ${event.kind === 'money' ? `<p>Entry fee per person ($) <input type="text" inputmode="decimal" id="br-edit-fee" value="${(event.fee_cents / 100).toFixed(2)}" style="width:80px"></p>
        <p>Payout <select id="br-edit-payout">${RR_PAYOUTS.filter((p) => p.id !== 'top-four-40-30-20-10').map((p) => `<option value="${p.id}"${p.id === event.payout ? ' selected' : ''}>${esc(p.label)}</option>`).join('')}</select></p>
        <div class="btnrow"><button class="btn small" id="br-save-settings">Save settings</button></div>` : '<p class="muted">Free charity night — no fee, no payouts. To run this as a money ball instead, delete it and create a new night.</p>'}
        <p>Sign-ups: <strong>${event.published ? 'Open — members can join' : 'Closed — members cannot join'}</strong></p>
        <div class="btnrow"><button class="btn secondary small" id="br-publish">${event.published ? 'Unpublish' : 'Publish'}</button>${event.published ? '<button class="btn secondary small" id="br-close-signups">Close signups</button>' : ''}</div>
        <div class="btnrow"><button class="btn" id="br-build" ${canBuild ? '' : 'disabled'}>Build the bracket</button>
        <button class="btn secondary small" id="br-delete">Delete night</button></div>
        ${canBuild
          ? `<p class="muted">Building seeds the teams by combined doubles rating and builds the double-elimination bracket — ${teams.length} teams make ${2 * teams.length - 2} games to 11 (+1 if a reset game is needed).</p>`
          : `<p class="muted">A bracket needs 4, 6, 8, 10, 12 or 16 teams — ${teams.length} signed up. Add or remove a team, then build.</p>`}
      </div>`;
    }
  }
  if (matches.length) {
    const games = matches;
    const done = games.filter((m) => m.score1 != null);
    const teamCell = (m, which) => {
      const teamId = which === 1 ? m.team1_id : m.team2_id;
      const team = teamId != null ? byId.get(teamId) : null;
      if (team) return `<span class="br-seed">#${team.seed}</span>${esc(team.label)}`;
      const slot = which === 1 ? { type: m.slot1_type, ref: m.slot1_ref } : { type: m.slot2_type, ref: m.slot2_ref };
      return `<span class="br-slot-wait">${esc(slotLabel(slot))}</span>`;
    };
    const cardHtml = (m) => {
      const scored = m.score1 != null;
      const t1Win = scored && m.score1 > m.score2;
      const t2Win = scored && m.score2 > m.score1;
      const teamRow = (cell, won, lost, score) =>
        `<div class="teams${won ? ' rr-team-win' : lost ? ' rr-team-lose' : ''}">${cell}${scored ? ` <span class="rr-score">${score}</span>` : ''}</div>`;
      // SCORE button: on every unplayed match whose teams are both decided
      // and that is actually going to be played (the reset game only when
      // it is needed) — a bracket plays several matches at once, so there
      // is no single "round in play" to gate on.
      const canScore = !archived && !finished && !scored && m.ready && m.active;
      // Edit link: Admin-only, on a scored match while the night is still
      // playing — reopens the same score screen, so a mistyped score can
      // be fixed without the big SCORE button coming back.
      const canEdit = !finished && scored && showAdmin;
      const isReset = m.bracket === 'G' && m.round === 1;
      const noReset = isReset && !m.active && gf1Decided;
      return `<div class="match-card">
        <div class="teams">Match ${numOf.get(m.id)}</div>
        <p class="muted">First to ${m.target_score}, win by 1</p>
        <div class="muted">${esc(titleOf(m))} · Game ${m.game_no}</div>
        ${teamRow(teamCell(m, 1), t1Win, t2Win, m.score1)}
        <div class="vs">VS</div>
        ${teamRow(teamCell(m, 2), t2Win, t1Win, m.score2)}
        ${noReset ? `<p class="muted">No reset game needed — the winners-bracket champion won the grand final.</p>` : ''}
        ${canScore ? `<button class="btn" data-br-score="${m.id}">SCORE</button>` : ''}
        ${canEdit ? `<button class="rr-edit" data-br-score="${m.id}">Edit</button>` : ''}
      </div>`;
    };
    // Bracket sections stay in bracket order — winners rounds, then losers
    // rounds, then the grand final — each badged by whether it has a match
    // ready to score, is fully scored, or is still waiting on earlier
    // results. (Round robin reorders its rounds with the round in play on
    // top; a bracket has several playable rounds at once, so reordering
    // would shuffle the bracket as the night goes on.)
    // Complete bracket tree — display only. The round cards below stay the
    // scoring surface (SCORE buttons, Edit links). Two rows, winners on
    // top and losers below, flowing into the grand final and the trophy,
    // like a paper bracket. Columns are 196px and the strip scrolls
    // sideways on a phone so the boxes stay legible.
    const treeCols = brTreeColumns(roundGroups);
    const treeW = treeCols.filter((c) => c.bracket === 'W');
    const treeL = treeCols.filter((c) => c.bracket === 'L');
    const gfCol = treeCols.find((c) => c.bracket === 'G');
    const treeMax = Math.max(treeW.length, treeL.length);
    const treeN = treeMax + (gfCol ? 1 : 0) + 1; // data columns + grand final + trophy
    const treeMatchHtml = (m) => {
      const scored = m.score1 != null;
      const t1Win = scored && m.score1 > m.score2;
      const t2Win = scored && m.score2 > m.score1;
      const label = m.bracket === 'G' && m.round === 1 ? 'Grand Final · Reset game' : `${esc(titleOf(m))} · Game ${m.game_no}`;
      const treeRow = (which, won, lost, score) =>
        `<div class="teams${won ? ' rr-team-win' : lost ? ' rr-team-lose' : ''}">${teamCell(m, which)}${scored ? ` <span class="rr-score">${score}</span>` : ''}</div>`;
      return `<div class="br-tree-match">
        <div class="br-tree-matchlabel">${label}</div>
        ${treeRow(1, t1Win, t2Win, m.score1)}
        <div class="br-tree-vs">VS</div>
        ${treeRow(2, t2Win, t1Win, m.score2)}
      </div>`;
    };
    const treeColHtml = (col, colIdx, rowSpec, center, spine) => {
      // Vertical elbow between a receiver and its two feeders: with the
      // column's boxes spread by space-around, receiver j's feeders sit at
      // (j+0.25)/n and (j+0.75)/n of the column height.
      const elbows = col.vertical
        ? col.matches.map((_, j) => `<i class="br-tree-elbow" style="top:${((j + 0.25) * 100 / col.matches.length).toFixed(1)}%;height:${(50 / col.matches.length).toFixed(1)}%"></i>`).join('')
        : '';
      return `<div class="br-tree-col${colIdx === 1 ? ' br-tree-col-first' : ''}" style="grid-column:${colIdx};grid-row:${rowSpec}">
        <div class="br-tree-colhead">${esc(col.head)}</div>
        <div class="br-tree-colbody${center ? ' br-tree-colbody-center' : ''}">${spine ? '<i class="br-tree-spine"></i>' : ''}${elbows}${col.matches.map(treeMatchHtml).join('')}</div>
      </div>`;
    };
    // Empty cells in the shorter row get a horizontal connector at the
    // height of that row's last (single) match, so the flow reaches the
    // grand final instead of stopping at a gap.
    const treeGapHtml = (colIdx, rowSpec) => `<div class="br-tree-gap" style="grid-column:${colIdx};grid-row:${rowSpec}"><div class="br-tree-gap-spacer"></div><div class="br-tree-gap-body"><i></i></div></div>`;
    const treeWinnerHtml = champTeam
      ? `<div class="br-tree-winner"><div class="br-tree-trophy">${BR_TROPHY_SVG}</div><div class="br-tree-winnerlabel">WINNER</div><div class="br-tree-winnerteam"><span class="br-seed">#${champTeam.seed}</span>${esc(champTeam.label)}</div></div>`
      : `<div class="br-tree-winner"><div class="br-tree-trophy">${BR_TROPHY_SVG}</div><div class="br-tree-winnerlabel">WINNER</div><div class="muted">To be decided</div></div>`;
    const treeGaps = [];
    for (let c = treeW.length + 1; c <= treeMax; c++) treeGaps.push(treeGapHtml(c, 1));
    for (let c = treeL.length + 1; c <= treeMax; c++) treeGaps.push(treeGapHtml(c, 2));
    html += `<h2>The complete bracket</h2>
    <div class="br-tree"><div class="br-tree-grid" style="grid-template-columns:repeat(${treeN}, 196px)">
      ${treeW.map((c, i) => treeColHtml(c, i + 1, 1, false, false)).join('')}
      ${treeL.map((c, i) => treeColHtml(c, i + 1, 2, false, false)).join('')}
      ${treeGaps.join('')}
      ${gfCol ? treeColHtml(gfCol, treeMax + 1, '1 / 3', true, true) : ''}
      <div class="br-tree-col" style="grid-column:${treeN};grid-row:1 / 3">
        <div class="br-tree-colhead">Champion</div>
        <div class="br-tree-colbody br-tree-colbody-center"><i class="br-tree-spine"></i>${treeWinnerHtml}</div>
      </div>
    </div>
    <p class="muted small">Losers from the Winners' Bracket drop into the Losers' Bracket below · The Losers Final winner meets the Winners Final winner in the Grand Final. On a phone, swipe sideways to see the whole bracket.</p></div>`;
    html += `<h2>Bracket</h2>`;
    for (const g of roundGroups) {
      const allScored = g.matches.every((m) => m.score1 != null);
      const anyReady = g.matches.some((m) => m.score1 == null && m.ready && m.active);
      const [cls, label] = allScored
        ? ['completed', 'Completed']
        : anyReady
          ? ['playing', 'Now playing']
          : ['upcoming', 'Waiting'];
      html += `<section class="rr-round"><h3>${esc(g.title)} <span class="badge ${cls}">${label}</span></h3><div class="rr-matches">` + g.matches.map(cardHtml).join('') + `</div></section>`;
    }
    if (showAdmin && event.status === 'playing') {
      html += `<div class="btnrow"><button class="btn" id="br-finish">Finish the night</button>${done.length === 0 ? '<button class="btn secondary" id="br-rebuild">Rebuild the night</button>' : ''}<button class="btn secondary" id="br-delete">Delete night</button></div>`;
    }
    if (showAdmin && finished) {
      html += `<div class="btnrow"><button class="btn secondary" id="br-reopen">Reopen the night</button><button class="btn secondary" id="br-delete">Delete night</button></div>`;
    }
  }
  // Archived nights render inside the dark Finished shell; the live
  // night page keeps the app's normal light theme.
  if (archived) html = `<div class="fin-dark">${html}</div>`;
  app.innerHTML = html;
  paintFlags();
  if (archived) wireFinBar();
  // "View as player" switch: flips the per-device flag and re-renders.
  const viewToggle = document.getElementById('br-view-toggle');
  if (viewToggle) {
    viewToggle.onclick = () => { setViewAsPlayer(!viewAsPlayer()); renderBrEvent(id, opts); };
  }
  // Pause the wave: toggles body.paused and re-renders so the button
  // label follows the state.
  const flagPause = document.getElementById('flag-pause');
  if (flagPause) {
    flagPause.onclick = () => { document.body.classList.toggle('paused'); renderBrEvent(id, opts); };
  }
  app.querySelectorAll('button[data-br-score]').forEach((b) => {
    b.onclick = () => { brScoreMatchId = +b.dataset.brScore; renderBrEvent(id, opts); };
  });
  app.querySelectorAll('button[data-rm-team]').forEach((b) => {
    b.onclick = async () => {
      try {
        await api(`/api/admin/bracket/events/${id}/teams/${b.dataset.rmTeam}`, { method: 'DELETE' });
        renderBrEvent(id);
      } catch (e) { toast(e.message); }
    };
  });
  // Admin add-team pickers: same guards as round robin — members already
  // on the night (by person id, or by name on a legacy hand-added team)
  // are excluded, as is the pick in the other slot.
  const brTeamTaken = (m) =>
    teams.some((t) => t.person1_id === m.person_id || t.person2_id === m.person_id
      || [t.player1, t.player2].some((n) => n && n.toLowerCase() === m.name.toLowerCase()))
    || solos.some((s) => s.person_id === m.person_id);
  const brP1 = memberPickSlot('br-p1', id);
  const brP2 = memberPickSlot('br-p2', id);
  const addBtn = document.getElementById('br-add-team');
  if (addBtn) {
    const brSyncAdd = () => { addBtn.disabled = !(memberPickReady(brP1.pick) && memberPickReady(brP2.pick)); };
    const brDrawP1 = () => renderMemberPicker('br-p1', members, (m) => brTeamTaken(m) || (brP2.pick && brP2.pick.personId === m.person_id), () => { brSyncAdd(); if (!brP2.pick) brDrawP2(); }, true);
    const brDrawP2 = () => renderMemberPicker('br-p2', members, (m) => brTeamTaken(m) || (brP1.pick && brP1.pick.personId === m.person_id), () => { brSyncAdd(); if (!brP1.pick) brDrawP1(); }, true);
    brDrawP1(); brDrawP2(); brSyncAdd();
    addBtn.onclick = async () => {
      if (!memberPickReady(brP1.pick) || !memberPickReady(brP2.pick)) { toast('Pick a member or add a guest for each player.'); return; }
      if (brP1.pick.personId != null && brP1.pick.personId === brP2.pick.personId) { toast('The two players on a team must be different people.'); return; }
      try {
        await post(`/api/admin/bracket/events/${id}/teams`, { ...memberPickBody(brP1.pick, 'person1Id', 'guest1'), ...memberPickBody(brP2.pick, 'person2Id', 'guest2') });
        brP1.pick = null; brP2.pick = null;
        renderBrEvent(id);
      } catch (e) { toast(e.message); }
    };
  }
  const saveBtn = document.getElementById('br-save-settings');
  if (saveBtn) {
    saveBtn.onclick = async () => {
      const fee = parseFloat(document.getElementById('br-edit-fee').value);
      if (Number.isNaN(fee) || fee < 0) { toast('Entry fee must be $0 or more.'); return; }
      try {
        await api(`/api/admin/bracket/events/${id}`, {
          method: 'PATCH',
          body: JSON.stringify({ fee_cents: Math.round(fee * 100), payout: document.getElementById('br-edit-payout').value }),
        });
        toast('Settings saved.');
        renderBrEvent(id);
      } catch (e) { toast(e.message); }
    };
  }
  const buildBtn = document.getElementById('br-build');
  if (buildBtn) {
    buildBtn.onclick = async () => {
      try {
        const r = await post(`/api/admin/bracket/events/${id}/build`, {});
        toast(`Bracket built — ${r.games} games to a champion.`);
        renderBrEvent(id);
      } catch (e) { toast(e.message); }
    };
  }
  const delBtn = document.getElementById('br-delete');
  if (delBtn) {
    delBtn.onclick = async () => {
      if (!confirm('Delete this night, its teams and all its scores? This cannot be undone.')) return;
      try {
        await api(`/api/admin/bracket/events/${id}`, { method: 'DELETE' });
        toast('Night deleted.');
        location.hash = '#/bracket';
      } catch (e) { toast(e.message); }
    };
  }
  const finBtn = document.getElementById('br-finish');
  if (finBtn) {
    finBtn.onclick = async () => {
      try {
        await post(`/api/admin/bracket/events/${id}/finish`, {});
        toast('Night finished.');
        renderBrEvent(id);
      } catch (e) {
        if (/unscored/.test(e.message) && confirm(`${e.message} Finish anyway?`)) {
          try {
            await post(`/api/admin/bracket/events/${id}/finish`, { force: true });
            toast('Night finished.');
            renderBrEvent(id);
          } catch (e2) { toast(e2.message); }
        } else if (!/unscored/.test(e.message)) {
          toast(e.message);
        }
      }
    };
  }
  const rebuildBtn = document.getElementById('br-rebuild');
  if (rebuildBtn) {
    rebuildBtn.onclick = async () => {
      if (!confirm('Rebuild the bracket? No scores have been entered yet, so nothing is lost.')) return;
      try {
        const r = await post(`/api/admin/bracket/events/${id}/build`, {});
        toast(`Bracket built — ${r.games} games to a champion.`);
        renderBrEvent(id);
      } catch (e) { toast(e.message); }
    };
  }
  const reopenBtn = document.getElementById('br-reopen');
  if (reopenBtn) {
    reopenBtn.onclick = async () => {
      try {
        await post(`/api/admin/bracket/events/${id}/reopen`, {});
        toast('Night reopened.');
        renderBrEvent(id);
      } catch (e) { toast(e.message); }
    };
  }
  // ---- self-join wiring ----
  const whoQ = document.getElementById('br-who-q');
  if (whoQ) {
    const whoList = document.getElementById('br-who-list');
    whoQ.addEventListener('input', async () => {
      const q = whoQ.value.trim();
      if (q.length < 2) { whoList.innerHTML = '<p class="muted">Type your name above.</p>'; return; }
      const rows = await rrSearchPeople(q);
      if (!rows.length) { whoList.innerHTML = '<p class="muted">No match — check the spelling, or become a member first.</p>'; return; }
      whoList.innerHTML = rows.map(rrPersonRowHtml).join('');
      whoList.querySelectorAll('.person-row').forEach((row) => {
        row.onclick = () => {
          setIdentity(+row.dataset.pid, row.dataset.name);
          toast(`Hi ${row.dataset.name} — welcome back.`);
          renderBrEvent(id);
        };
      });
    });
  }
  const partnerQ = document.getElementById('br-partner-q');
  if (partnerQ) {
    const partnerList = document.getElementById('br-partner-list');
    partnerQ.addEventListener('input', async () => {
      const q = partnerQ.value.trim();
      if (q.length < 2) { partnerList.innerHTML = '<p class="muted">Pick a partner, or join solo and the organizer will pair you up.</p>'; return; }
      const rows = (await rrSearchPeople(q)).filter((p) => p.personId !== meId);
      if (!rows.length) { partnerList.innerHTML = '<p class="muted">No match — check the spelling.</p>'; return; }
      partnerList.innerHTML = rows.map(rrPersonRowHtml).join('');
      partnerList.querySelectorAll('.person-row').forEach((row) => {
        row.onclick = () => {
          brJoinPartner = { personId: +row.dataset.pid, name: row.dataset.name, eventId: id };
          partnerList.innerHTML = `<p>Partner: <strong>${esc(brJoinPartner.name)}</strong> <button class="btn secondary small" id="br-partner-clear">Change</button></p>`;
          const joinTeamBtn = document.getElementById('br-join-team');
          if (joinTeamBtn) joinTeamBtn.disabled = false;
          wirePartnerClear();
        };
      });
    });
  }
  function wirePartnerClear() {
    const clearBtn = document.getElementById('br-partner-clear');
    if (clearBtn) {
      clearBtn.onclick = () => {
        brJoinPartner = null;
        document.getElementById('br-partner-list').innerHTML = '<p class="muted">Pick a partner, or join solo and the organizer will pair you up.</p>';
        const joinTeamBtn = document.getElementById('br-join-team');
        if (joinTeamBtn) joinTeamBtn.disabled = true;
      };
    }
  }
  wirePartnerClear();
  const joinTeamBtn = document.getElementById('br-join-team');
  if (joinTeamBtn) {
    joinTeamBtn.onclick = async () => {
      if (!brJoinPartner || brJoinPartner.eventId !== id) { toast('Pick a partner first.'); return; }
      try {
        await post(`/api/bracket/events/${id}/join-team`, { personId: meId, partnerPersonId: brJoinPartner.personId });
        toast(`You're in — ${getIdentity().name} & ${brJoinPartner.name}.`);
        brJoinPartner = null;
        renderBrEvent(id);
      } catch (e) { toast(e.message); }
    };
  }
  const joinSoloBtn = document.getElementById('br-join-solo');
  if (joinSoloBtn) {
    joinSoloBtn.onclick = async () => {
      try {
        await post(`/api/bracket/events/${id}/join-solo`, { personId: meId });
        toast('Signed up solo — the organizer will pair you up.');
        renderBrEvent(id);
      } catch (e) { toast(e.message); }
    };
  }
  const leaveBtn = document.getElementById('br-leave');
  if (leaveBtn) {
    leaveBtn.onclick = async () => {
      try {
        await post(`/api/bracket/events/${id}/leave`, { personId: meId });
        toast('You left this night.');
        renderBrEvent(id);
      } catch (e) { toast(e.message); }
    };
  }
  app.querySelectorAll('button[data-br-pair]').forEach((b) => {
    b.onclick = async () => {
      const soloId = +b.dataset.brPair;
      if (!brPairFirst || brPairFirst.eventId !== id) {
        const solo = solos.find((s) => s.id === soloId);
        brPairFirst = { id: soloId, eventId: id, name: solo ? solo.name : '' };
        toast(`Picked ${brPairFirst.name || 'solo'} — now tap a second solo to pair them.`);
        renderBrEvent(id);
        return;
      }
      if (brPairFirst.id === soloId) { brPairFirst = null; renderBrEvent(id); return; }
      try {
        await post(`/api/admin/bracket/events/${id}/pair`, { soloIdA: brPairFirst.id, soloIdB: soloId });
        toast('Paired into a team.');
        brPairFirst = null;
        renderBrEvent(id);
      } catch (e) { toast(e.message); }
    };
  });
  const pubBtn = document.getElementById('br-publish');
  if (pubBtn) {
    pubBtn.onclick = async () => {
      try {
        await api(`/api/admin/bracket/events/${id}`, { method: 'PATCH', body: JSON.stringify({ published: !event.published }) });
        toast(event.published ? 'Night unpublished — sign-ups closed.' : 'Night published — members can join.');
        renderBrEvent(id);
      } catch (e) { toast(e.message); }
    };
  }
  const closeBtn = document.getElementById('br-close-signups');
  if (closeBtn) {
    closeBtn.onclick = async () => {
      try {
        await api(`/api/admin/bracket/events/${id}`, { method: 'PATCH', body: JSON.stringify({ published: false }) });
        toast('Sign-ups closed.');
        renderBrEvent(id);
      } catch (e) { toast(e.message); }
    };
  }
  if (!brScoreMatchId) {
    refreshTimer = setInterval(async () => {
      // Don't wipe a join in progress — if the viewer is typing in the
      // join box, skip this refresh cycle.
      const ae = document.activeElement;
      if (ae && ae.closest && ae.closest('#br-join-box')) return;
      await quietRefresh(`br:${id}`,
        () => api(brEventUrl(id, archived)),
        (fresh) => renderBrEvent(id, { ...opts, data: fresh }));
    }, 30000);
  }
}

// Dedicated one-match score screen, mirroring the round robin flow:
// stacked names (with seed chips), plain score boxes, white card.
function renderBrScoreView(id, m, byId, num, title) {
  const t1 = byId.get(m.team1_id);
  const t2 = byId.get(m.team2_id);
  const teamLine = (t) => (t ? `<span class="br-seed">#${t.seed}</span>${esc(t.label)}` : '—');
  const scored = m.score1 != null;
  app.innerHTML = `
    <div class="match-card">
      <h3>Match ${num} · ${esc(title)} · Game ${m.game_no}</h3>
      <p class="muted">Games to ${m.target_score}</p>
      <div class="teams">${teamLine(t1)}</div>
      <div class="score-row">
        <input type="text" inputmode="numeric" id="br-s1" value="${scored ? m.score1 : ''}" placeholder="—" aria-label="Team 1 score">
      </div>
      <div class="vs" style="text-align:center">VS</div>
      <div class="teams">${teamLine(t2)}</div>
      <div class="score-row">
        <input type="text" inputmode="numeric" id="br-s2" value="${scored ? m.score2 : ''}" placeholder="—" aria-label="Team 2 score">
      </div>
      <div class="score-row">
        <button class="btn" id="br-svSave">Save score</button>
        ${scored ? `<button class="btn secondary small" id="br-svClear">Clear</button>` : ''}
        <button class="btn secondary" id="br-svBack">Back</button>
      </div>
    </div>`;
  document.getElementById('br-svBack').onclick = () => { brScoreMatchId = null; renderBrEvent(id); };
  document.getElementById('br-svSave').onclick = async () => {
    const s1 = document.getElementById('br-s1').value;
    const s2 = document.getElementById('br-s2').value;
    const n1 = s1 === '' ? null : +s1;
    const n2 = s2 === '' ? null : +s2;
    if (n1 == null || n2 == null) { toast('Enter both scores.'); return; }
    if (!Number.isInteger(n1) || !Number.isInteger(n2) || n1 < 0 || n2 < 0 || n1 > 30 || n2 > 30) { toast('Scores must be whole numbers from 0 to 30.'); return; }
    if (n1 === n2) { toast('Scores cannot tie.'); return; }
    if (Math.max(n1, n2) < m.target_score) { toast(`One side must reach ${m.target_score} (games to ${m.target_score}).`); return; }
    if (Math.max(n1, n2) > m.target_score) { toast(`First to ${m.target_score} — the game ends at ${m.target_score}.`); return; }
    try {
      await post(`/api/bracket/events/${id}/matches/${m.id}/score`, { score1: n1, score2: n2 });
      toast('Score saved.');
      brScoreMatchId = null;
      renderBrEvent(id);
    } catch (e) { toast(e.message); }
  };
  const clearBtn = document.getElementById('br-svClear');
  if (clearBtn) {
    clearBtn.onclick = async () => {
      try {
        await post(`/api/bracket/events/${id}/matches/${m.id}/score`, { score1: null, score2: null });
        toast('Score cleared.');
        brScoreMatchId = null;
        renderBrEvent(id);
      } catch (e) { toast(e.message); }
    };
  }
}
