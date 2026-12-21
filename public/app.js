'use strict';
(() => {
// this site has never used a service worker; remove any left in this browser by an earlier site on
// the domain, since one could keep serving old answers
try { if (navigator.serviceWorker && navigator.serviceWorker.getRegistrations) navigator.serviceWorker.getRegistrations().then((rs) => rs.forEach((r) => r.unregister())).catch(() => {}); } catch (e) { /* ignore */ }

// ---------- data ----------
const RAW = 'AP|Andhra Pradesh|E69999|🟥,AR|Arunachal Pradesh|C91DA6|🟪,AS|Assam|3EAA09|🟩,BR|Bihar|EFCF8F|🟨,CG|Chhattisgarh|818F24|🟨,GA|Goa|00A6A6|🟦,GJ|Gujarat|7E98CE|🟦,HR|Haryana|25F425|🟩,HP|Himachal Pradesh|55F6F6|🟦,JH|Jharkhand|816131|🟫,KA|Karnataka|D62839|🟥,KL|Kerala|2FA05A|🟩,MP|Madhya Pradesh|96F655|🟩,MH|Maharashtra|A63F62|🟥,MN|Manipur|8525F4|🟪,ML|Meghalaya|A3DCB6|🟩,MZ|Mizoram|DCA3D0|🟪,NL|Nagaland|DA500B|🟫,OD|Odisha|A64D3F|🟫,PB|Punjab|D8F425|🟨,RJ|Rajasthan|FF5DA2|🟪,SK|Sikkim|318161|🟩,TN|Tamil Nadu|F7C600|🟨,TG|Telangana|DC8FEF|🟪,TR|Tripura|F425F4|🟪,UP|Uttar Pradesh|8F8FEF|🟦,UK|Uttarakhand|25F485|🟩,WB|West Bengal|7B2FBE|🟪,AN|Andaman and Nicobar Islands|316C81|🟦,CH|Chandigarh|CBF986|🟩,DH|Dadra and Nagar Haveli and Daman and Diu|AA7409|🟫,DL|Delhi|1F6FEB|🟦,JK|Jammu and Kashmir|F4F4F4|⬜,LA|Ladakh|86DAF9|🟦,LD|Lakshadweep|25F4CA|🟦,PY|Puducherry|F68B55|🟧';
const STATES = RAW.split(',').map((x) => { const [code, name, c, sq] = x.split('|'); return { code, name, color: '#' + c, sq }; });
const BY = {};
STATES.forEach((s) => { BY[s.code] = s; });
const CATS = { gk: 'GK', sports: 'Sports', science: 'Science', maths: 'Maths', india: 'India', geography: 'Geography' };
const Q_MS = 12000, REVEAL_MS = 1800, PEND_MAX_AGE = 15 * 60000;
const REASONS = [['wrong', 'Wrong answer'], ['unclear', 'Unclear'], ['outdated', 'Outdated'], ['other', 'Other']];
const FF = 'system-ui,-apple-system,"Segoe UI",Roboto,sans-serif';

const app = document.getElementById('app');
const toasts = document.getElementById('toasts');
const meBtn = document.getElementById('me');
let CFG = { siteUrl: 'https://smarteststate.in', tipUrl: null, tipLabel: 'Buy me a coffee', siteName: 'Smartest State', turnstileSiteKey: null, sponsors: [], sponsorSlots: 10, sponsorSlotsOpen: 0, sponsorEmail: null, paused: false };
// where the player seems to be (from the request's location) and the state this device already has
let WHERE = { detected: null, current: null, lockedUntil: 0 };
const guessState = () => myState() || (BY[WHERE.current] ? WHERE.current : null) || (BY[WHERE.detected] ? WHERE.detected : null);
const isLocked = () => WHERE.lockedUntil > Date.now();

// ---------- storage (falls back to memory if localStorage is blocked) ----------
const mem = {};
const store = {
  get(k) { try { const v = localStorage.getItem(k); return v === null ? (k in mem ? mem[k] : null) : v; } catch (e) { return k in mem ? mem[k] : null; } },
  set(k, v) { mem[k] = String(v); try { localStorage.setItem(k, String(v)); } catch (e) { /* memory only */ } },
  del(k) { delete mem[k]; try { localStorage.removeItem(k); } catch (e) { /* ignore */ } },
  getJ(k, d) { try { const v = this.get(k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
  setJ(k, v) { this.set(k, JSON.stringify(v)); },
};
const num = (k) => parseInt(store.get(k) || '0', 10) || 0;

function device() {
  let d = store.get('sq_device');
  if (!d || !/^[a-f0-9]{16,64}$/.test(d)) {
    const b = new Uint8Array(16);
    crypto.getRandomValues(b);
    d = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
    store.set('sq_device', d);
  }
  return d;
}
const myState = () => { const s = store.get('sq_state'); return BY[s] ? s : null; };

// ---------- helpers ----------
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  if (attrs) {
    for (const k in attrs) {
      const v = attrs[k];
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'style') el.style.cssText = v;
      else if (k.slice(0, 2) === 'on') el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : v);
    }
  }
  for (const c of kids.flat(9)) if (c != null && c !== false) el.append(c instanceof Node ? c : String(c));
  return el;
}
function ink(hex) {
  const n = parseInt(hex.slice(1), 16);
  return (0.299 * (n >> 16 & 255) + 0.587 * (n >> 8 & 255) + 0.114 * (n & 255)) > 150 ? '#0F1B2D' : '#FFFFFF';
}
// two-colour badges (Karnataka's yellow over red)
const TWO = { KA: '#FFD23F' };
function chip(code, size) {
  const s = BY[code];
  if (!s) return h('span', { class: 'chip q ' + (size || ''), 'aria-hidden': 'true' }, '?');
  const two = TWO[code];
  const bg = two ? `linear-gradient(180deg,${two} 50%,${s.color} 50%)` : s.color;
  return h('span', { class: 'chip ' + (size || '') + (two ? ' two' : ''), style: `background:${bg};color:${two ? '#FFFFFF' : ink(s.color)}`, 'aria-hidden': 'true' }, s.code);
}
const name = (code) => (BY[code] ? BY[code].name : 'your opponent');
const now = () => performance.now();
const fmtN = (n) => Number(n || 0).toLocaleString('en-IN');
const fmtDate = (ms) => new Date(ms).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
function sParam() {
  const s = (new URLSearchParams(location.search).get('s') || '').toUpperCase();
  return BY[s] ? s : null;
}
function safeUrl(u) { return typeof u === 'string' && (/^https:\/\/[^\s"'<>]+$/.test(u) || /^\/[^/\s][^\s"'<>]*$/.test(u)) ? u : null; }

// ---------- run control: every screen change cancels the timers of the last one ----------
let RUN = 0, timers = [], leaveHook = null;
function later(fn, ms) { const run = RUN; const id = setTimeout(() => { if (run === RUN) fn(); }, Math.max(0, ms)); timers.push(id); return id; }
const wait = (ms) => new Promise((r) => later(r, ms));
function reset() {
  if (leaveHook) { const f = leaveHook; leaveHook = null; f(); }
  timers.forEach(clearTimeout); timers = []; RUN++;
}

// ---------- API ----------
async function api(path, body) {
  // cache: 'no-store': answers here are always live, so the browser never reuses an old copy
  const opt = { method: body ? 'POST' : 'GET', cache: 'no-store', credentials: 'same-origin', headers: { 'x-device': device(), 'x-session': store.get('sq_session') || '' } };
  if (body) { opt.headers['content-type'] = 'application/json'; opt.body = JSON.stringify(body); }
  let r;
  try { r = await fetch('/api' + path, opt); } catch (e) { return { ok: false, status: 0, data: { error: 'network' } }; }
  let d = {};
  try { d = await r.json(); } catch (e) { /* empty body */ }
  return { ok: r.ok, status: r.status, data: d || {} };
}

// ---------- sponsors ----------
const sponsorMail = () => (CFG.sponsorEmail && /^[^\s@<>"]+@[^\s@<>"]+$/.test(CFG.sponsorEmail)
  ? 'mailto:' + CFG.sponsorEmail + '?subject=' + encodeURIComponent('Sponsor ' + (CFG.siteName || 'Smartest State')) : null);
// "9 of 10 sponsor slots open", under the home page's sponsor card, so brands know there's room
function slotsLine() {
  const open = +CFG.sponsorSlotsOpen || 0, all = +CFG.sponsorSlots || 10, mail = sponsorMail();
  if (open <= 0) return null;
  return h('p', { class: 'slots muted small' },
    `${open} of ${all} sponsor slots open`,
    mail && [' · ', h('a', { href: mail }, CFG.sponsorEmail)]);
}
function sponsorNow() {
  const list = Array.isArray(CFG.sponsors) ? CFG.sponsors.slice(0, 10) : [];
  return list.length ? list[num('sq_sponsor_i') % list.length] : null;
}
function sponsorCard(sp) {
  if (!sp) return null;
  const link = safeUrl(sp.link), logo = safeUrl(sp.logo);
  return h('aside', { class: 'sponsor', 'aria-label': 'Sponsor' },
    logo ? h('img', { src: logo, alt: `${sp.name} logo`, width: 40, height: 40, loading: 'lazy' }) : h('span', { class: 'sp-mark', 'aria-hidden': 'true' }, String(sp.name || '?').charAt(0)),
    h('div', { class: 'sp-tx' },
      h('small', null, 'Sponsored by'),
      h('b', null, sp.name),
      sp.tagline && h('span', { class: 'sp-tag' }, sp.tagline)),
    link && h('a', { class: 'sp-go', href: link, target: '_blank', rel: 'sponsored noopener' }, 'Visit'));
}
// the result screen's sponsor card, a little bigger, between the result and "Your answers"
function sponsorFeature(G) {
  const sp = G.sp;
  if (!sp) return null;
  const link = safeUrl(sp.link), logo = safeUrl(sp.logo);
  const tap = () => {
    // counted once per game on the server; sendBeacon survives the page opening a new tab
    try { navigator.sendBeacon('/api/click', new Blob([JSON.stringify({ t: G.g.token })], { type: 'text/plain' })); } catch (e) { /* ignore */ }
  };
  return h('aside', { class: 'spf', 'aria-label': 'Sponsor' },
    h('div', { class: 'spf-top' },
      logo ? h('img', { src: logo, alt: `${sp.name} logo`, width: 56, height: 56 }) : h('span', { class: 'sp-mark big', 'aria-hidden': 'true' }, String(sp.name || '?').charAt(0)),
      h('div', null, h('small', null, 'This game was sponsored by'), h('b', null, sp.name), sp.tagline && h('span', { class: 'sp-tag' }, sp.tagline))),
    sp.details && h('p', { class: 'spf-d' }, sp.details),
    link && h('a', { class: 'btn spf-go', href: link, target: '_blank', rel: 'sponsored noopener', onclick: tap }, `Visit ${sp.name}`));
}
// one quiet line on the duel intro: small logo, who sponsors, their tagline
function sponsorLine(sp) {
  if (!sp) return null;
  const logo = safeUrl(sp.logo);
  return h('p', { class: 'spl' },
    logo && h('img', { src: logo, alt: '', width: 18, height: 18 }),
    h('span', null, `This game is sponsored by ${sp.name}`, sp.tagline ? ` · ${sp.tagline}` : ''));
}

// ---------- top bar ----------
function paintMe() {
  const s = myState();
  meBtn.hidden = !s;
  if (s) {
    meBtn.replaceChildren(chip(s, 'sm'), h('span', null, BY[s].name));
    meBtn.setAttribute('aria-label', `Your state: ${BY[s].name}. Tap to change.`);
  }
}
function changeState() {
  reset();
  renderPicker((d, asked) => {
    WHERE.current = d.state; WHERE.lockedUntil = d.lockedUntil || 0;
    if (d.state !== asked) lockNotice(d, () => route()); else route();
  }, 'Change your state');
}
meBtn.addEventListener('click', () => { if (location.hash !== '#/play') changeState(); });

// ---------- toasts ----------
function toast(...kids) {
  const el = h('div', { class: 'toast', role: 'status' }, ...kids);
  toasts.append(el);
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 350); }, 5000);
}

// ---------- simple screens ----------
function loading(text) { app.replaceChildren(h('div', { class: 'center' }, h('div', { class: 'spin' }), h('p', { class: 'muted' }, text))); }
function msgScreen(title, text, retry) {
  app.replaceChildren(h('div', { class: 'center' }, h('h2', null, title), text && h('p', { class: 'muted' }, text),
    h('div', { class: 'actions' }, retry && h('button', { class: 'btn primary', type: 'button', onclick: retry }, 'Try again'), h('a', { class: 'btn', href: '#/' }, 'Home'))));
}
function footer() {
  return h('footer', { class: 'foot' },
    h('a', { href: '/about.html' }, 'About'), h('a', { href: '/privacy.html' }, 'Privacy'),
    tipUrl() && h('a', { href: tipUrl(), target: '_blank', rel: 'noopener' }, CFG.tipLabel || 'Support the game'),
    sponsorMail() && h('a', { href: sponsorMail() }, 'Sponsor the game'));
}

// ---------- home and ranking ----------
let BOARD = null, boardAt = 0;
async function getBoard() {
  if (BOARD && Date.now() - boardAt < 15000) return BOARD; // moving between screens; a page reload always fetches
  const r = await api('/leaderboard?t=' + Date.now()); // unique address: nothing between here and the server can hand back an old copy
  if (r.ok && r.data && Array.isArray(r.data.ranked)) { BOARD = r.data; boardAt = Date.now(); }
  return BOARD;
}

function boardSection() {
  const body = h('div', null, h('p', { class: 'muted small' }, 'Loading ranking…'));
  const tot = h('div', { class: 'totals' });
  const shareBox = h('div');
  const sec = h('section', { class: 'board', id: 'ranking' },
    h('h2', null, 'State ranking'),
    tot,
    shareBox,
    h('p', { class: 'note' }, 'Ranked by share of correct answers. A state appears after 50 games.'),
    body);
  const run = RUN;
  getBoard().then((b) => {
    if (run !== RUN) return;
    if (!b) { body.replaceChildren(h('p', { class: 'empty' }, 'The ranking could not load. Pull to refresh in a moment.')); return; }
    const mine = myState(), min = b.minGames || 50;
    const ranked = b.ranked.length
      ? h('ol', { class: 'rows' }, b.ranked.map((r) => h('li', { class: 'row' + (r.state === mine ? ' mine' : '') },
        h('span', { class: 'rank' }, r.rank), chip(r.state),
        h('div', { class: 'nm' }, h('b', null, name(r.state)), h('small', null, `${fmtN(r.games)} ${r.games === 1 ? 'game' : 'games'}`)),
        h('div', { class: 'pc' }, h('b', null, Number(r.pct).toFixed(1) + '%'), r.duelPct != null && h('small', null, `duels won ${Math.round(r.duelPct)}%`)))))
      : h('p', { class: 'empty' }, `No state has reached ${min} games yet. Every game you play moves yours closer.`);
    const un = b.unranked.length ? [h('h3', { class: 'sub' }, 'Not ranked yet'),
      h('ul', { class: 'rows' }, b.unranked.map((r) => h('li', { class: 'row ur' + (r.state === mine ? ' mine' : '') },
        chip(r.state),
        h('div', { class: 'nm' }, h('b', null, name(r.state)),
          h('div', { class: 'prog', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': min, 'aria-valuenow': r.games },
            h('i', { style: `width:${Math.min(100, (100 * r.games) / min)}%` }))),
        h('span', { class: 'cnt' }, `${fmtN(r.games)} ${r.games === 1 ? 'game' : 'games'}`))))] : null;
    body.replaceChildren(ranked, ...(un || []));
    shareBox.replaceChildren(h('p', { class: 'share-lead' }, 'Share the ranking so more states join in:'), shareRow(() => SHARE_TEXT, homeUrl));
    tot.replaceChildren(...[
      b.totals && h('span', { class: 'tg' }, h('b', null, fmtN(b.totals.games)), ' games played'),
      b.playingNow != null && h('span', { class: 'live' }, h('i', { 'aria-hidden': 'true' }), h('b', null, fmtN(b.playingNow)), ' playing now'),
    ].filter(Boolean));
  });
  return sec;
}

// "Playing for Karnataka · Change", shown before the first game so a wrong guess is easy to fix
function whereLine() {
  const st = guessState();
  if (!st) return h('p', { class: 'where muted' }, 'You pick your state before the first question.');
  const fromLoc = !myState() && !WHERE.current;
  return h('div', { class: 'where' },
    h('div', { class: 'where-row' },
      chip(st, 'sm'), h('span', { class: 'where-tx' }, 'Playing for ', h('b', null, BY[st].name)),
      !isLocked() && h('button', { class: 'btn ghost sm', type: 'button', onclick: changeState }, 'Change')),
    isLocked()
      ? h('p', { class: 'muted small' }, `Set until ${fmtDate(WHERE.lockedUntil)}`)
      : fromLoc && h('p', { class: 'muted small' }, 'Picked from your location. Change it if that is wrong.'));
}

function renderHome(boardOnly) {
  const s = sParam();
  app.replaceChildren(h('div', { class: 'home' },
    !boardOnly && [
      h('div', { class: 'cats', 'aria-label': 'Question categories' }, Object.values(CATS).map((c) => h('span', { class: 'cat' }, c))),
      s && h('div', { class: 'banner' }, chip(s, 'sm'), `${BY[s].name} needs you`),
      h('section', { class: 'hero' },
        h('h1', null, 'Which state in India is smartest?'),
        h('p', null, 'Take on a stranger from another state: 5 questions, 12 seconds each. Every right answer counts for your state.'),
        h('a', { class: 'btn primary big', href: '#/play' }, 'Play now'),
        whereLine(),
        inviteCard()),
      sponsorCard(sponsorNow()),
      slotsLine(),
    ],
    boardOnly && h('p', { style: 'margin:16px 0 0' }, h('a', { href: '#/' }, '← Home')),
    boardSection(),
    boardOnly && h('a', { class: 'btn primary big', href: '#/play', style: 'margin-top:18px' }, 'Play now'),
    footer()));
}

// ---------- Turnstile ----------
let tsPromise = null;
function loadTs() {
  if (!tsPromise) {
    tsPromise = new Promise((res, rej) => {
      const sc = document.createElement('script');
      sc.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      sc.async = true;
      sc.onload = () => (window.turnstile ? res(window.turnstile) : rej());
      sc.onerror = () => { tsPromise = null; rej(); };
      document.head.append(sc);
    });
  }
  return tsPromise;
}
async function tsWidget(el, onToken, onLost) {
  try {
    const t = await loadTs();
    return { reset: (id => () => { try { t.reset(id); } catch (e) { /* ignore */ } })(t.render(el, {
      sitekey: CFG.turnstileSiteKey, theme: 'dark', size: 'flexible',
      callback: onToken, 'expired-callback': onLost, 'error-callback': onLost,
    })) };
  } catch (e) {
    el.replaceChildren(h('p', { class: 'err' }, 'The bot check could not load. Check your connection and reload.'));
    return null;
  }
}

async function hello(state, token) {
  const r = await api('/hello', { state, turnstile: token || '', device: device() });
  if (r.ok) {
    store.set('sq_session', r.data.session);
    if (BY[r.data.state]) store.set('sq_state', r.data.state);
    if (r.data.device && /^[a-f0-9]{16,64}$/.test(r.data.device)) store.set('sq_device', r.data.device);
    paintMe();
  }
  return r;
}
function helloError(r) {
  const e = r.data.error;
  if (e === 'turnstile') return 'The bot check did not go through. Please try again.';
  if (r.status === 0) return 'No connection. Check your internet and try again.';
  return 'Something went wrong. Please try again.';
}

// ---------- state picker ----------
function renderPicker(done, title) {
  let sel = guessState() || sParam(), token = null, widget = null;
  const needTs = !!CFG.turnstileSiteKey;
  const list = h('ul', { class: 'picks', role: 'listbox', 'aria-label': 'States and union territories' });
  const btn = h('button', { class: 'btn primary big', type: 'button' });
  const err = h('p', { class: 'err', role: 'alert' });
  const ts = h('div', { class: 'ts' });
  const search = h('input', { type: 'search', placeholder: 'Search your state', 'aria-label': 'Search your state', autocomplete: 'off' });
  function draw() {
    const q = search.value.trim().toLowerCase();
    list.replaceChildren(...STATES.filter((s) => !q || s.name.toLowerCase().indexOf(q) >= 0 || s.code.toLowerCase() === q)
      .map((s) => h('li', null, h('button', {
        class: 'pick' + (s.code === sel ? ' on' : ''), type: 'button', role: 'option', 'aria-selected': s.code === sel ? 'true' : 'false',
        onclick: () => { sel = s.code; draw(); upd(); },
      }, chip(s.code), h('span', null, s.name)))));
  }
  function upd() {
    btn.disabled = !sel || (needTs && !token);
    btn.textContent = sel ? `Play for ${BY[sel].name}` : 'Pick your state';
    if (title === 'Change your state' && sel) btn.textContent = `Set ${BY[sel].name}`;
  }
  search.addEventListener('input', draw);
  btn.addEventListener('click', async () => {
    if (!sel) return;
    btn.disabled = true; err.textContent = '';
    const asked = sel;
    const r = await hello(asked, token);
    token = null;
    if (!r.ok) { err.textContent = helloError(r); if (widget) widget.reset(); upd(); return; }
    done(r.data, asked);
  });
  app.replaceChildren(h('div', { class: 'picker' },
    h('h1', null, title || 'Pick your state'),
    h('p', { class: 'muted' }, 'Your answers count for the state you pick. Only your state is ever shown, never you.'),
    BY[WHERE.detected] && !myState() && h('p', { class: 'muted small' }, `From your location we guessed ${BY[WHERE.detected].name}. Pick another if that's wrong.`),
    search, list,
    h('div', { class: 'pickbar' }, ts, err, btn, h('p', { class: 'muted small' }, 'You can change it until your first game. After that it stays for 30 days.'))));
  draw(); upd();
  if (sel) { const on = list.querySelector('.on'); if (on && on.scrollIntoView) on.scrollIntoView({ block: 'center' }); }
  if (needTs) tsWidget(ts, (t) => { token = t; upd(); }, () => { token = null; upd(); }).then((w) => { widget = w; });
}
function lockNotice(d, go) {
  app.replaceChildren(h('div', { class: 'center' },
    h('div', { class: 'vs' }, chip(d.state, 'lg')),
    h('h2', null, `Your state is set to ${name(d.state)} until ${fmtDate(d.lockedUntil)}`),
    h('p', { class: 'muted' }, 'A state stays the same for 30 days after your first game with it.'),
    h('div', { class: 'actions' }, h('button', { class: 'btn primary', type: 'button', onclick: go }, 'Continue'))));
}

// quiet re-check when the session has run out
function recheck() {
  return new Promise((res) => {
    const st = guessState();
    if (!st) return res(false);
    if (!CFG.turnstileSiteKey) { hello(st, '').then((r) => res(r.ok)); return; }
    const box = h('div', { class: 'ts' });
    const err = h('p', { class: 'err', role: 'alert' });
    app.replaceChildren(h('div', { class: 'center' }, h('h2', null, 'Quick check'), h('p', { class: 'muted' }, 'Making sure a person is playing, not a bot.'), box, err));
    let w = null, busy = false;
    tsWidget(box, async (tok) => {
      if (busy) return; busy = true;
      const r = await hello(st, tok);
      busy = false;
      if (r.ok) res(true); else { err.textContent = helloError(r); if (w) w.reset(); }
    }, () => {}).then((x) => { w = x; if (!x) res(false); });
  });
}

// ---------- play flow ----------
function playFlow() {
  const st = guessState();
  if (!st) {
    // no location and no saved state: the picker is the fallback
    renderPicker((d, asked) => {
      WHERE.current = d.state; WHERE.lockedUntil = d.lockedUntil || 0;
      reset();
      if (d.state !== asked) lockNotice(d, () => { reset(); startGame(); });
      else startGame();
    });
    return;
  }
  if (!store.get('sq_session') || myState() !== st) {
    // confirm the shown state with the server (and the bot check), then play
    recheck().then((ok) => {
      if (!ok) { playPicker(); return; }
      WHERE.current = myState();
      reset(); startGame();
    });
    return;
  }
  startGame();
}
function playPicker() {
  renderPicker((d, asked) => {
    WHERE.current = d.state; WHERE.lockedUntil = d.lockedUntil || 0;
    reset();
    if (d.state !== asked) lockNotice(d, () => { reset(); startGame(); });
    else startGame();
  });
}

async function startGame() {
  const run = RUN;
  const alive = () => run === RUN;
  loading('Finding you an opponent…');
  let rechecked = false, tries = 0;
  for (;;) {
    const r = await api('/start', {});
    if (!alive()) return;
    if (r.ok) return duel(r.data, run);
    const e = r.data.error;
    if (r.status === 401 && !rechecked) {
      rechecked = true;
      const ok = await recheck();
      if (!alive()) return;
      if (!ok) return msgScreen('Could not start', 'We could not confirm your session. Please try again.', retry);
      loading('Finding you an opponent…');
      continue;
    }
    if (e === 'too_fast' && tries++ < 8) { await wait(3000); if (!alive()) return; continue; }
    if (e === 'pick_state') { store.del('sq_session'); return playFlow(); }
    if (e === 'paused') return msgScreen('Busy right now', 'Lots of players right now, try again in a minute.', retry);
    if (e === 'no_questions') return msgScreen('Back shortly', 'New questions are being loaded. Please try again in a few minutes.', retry);
    if (r.status === 0) return msgScreen('No connection', 'Check your internet and try again.', retry);
    return msgScreen('Could not start', 'Something went wrong. Please try again.', retry);
  }
}
function retry() { reset(); startGame(); }

function scoreView(G) {
  return G.ch
    ? h('div', { class: 'score', 'aria-label': `${name(G.me)} ${G.you}, ${name(G.opp)} ${G.them}` }, chip(G.me, 'sm'), `${G.you} – ${G.them}`, chip(G.opp, 'sm'))
    : h('div', { class: 'score', 'aria-label': `${name(G.me)} ${G.you}` }, chip(G.me, 'sm'), String(G.you));
}

async function duel(g, run) {
  const me = myState();
  const G = { g, me, ch: g.role === 'challenger', opp: g.opponent, you: 0, them: 0, review: [], sp: (CFG.sponsors || []).find((x) => x.name === g.sponsor) || sponsorNow(), q: '?e=' + encodeURIComponent(g.entryId) + '&t=' + encodeURIComponent(g.token) };
  const showAt = now() + (g.opensIn || 0);
  const cd = h('div', { class: 'cd', 'aria-live': 'polite' });
  app.replaceChildren(h('div', { class: 'intro' },
    h('span', { class: 'tag' }, 'Real player · 5 questions · 12 s each'),
    h('div', { class: 'vs' },
      h('div', { class: 'side' }, chip(me, 'lg'), h('span', null, 'You')),
      h('span', { class: 'vsx' }, 'vs'),
      h('div', { class: 'side' }, chip(G.ch ? G.opp : null, 'lg'), h('span', null, G.ch ? name(G.opp) : '?'))),
    h('h2', null, G.ch ? `You vs ${name(G.opp)}` : 'You vs ?'),
    !G.ch && h('p', { class: 'muted' }, 'Your opponent will be a real player from another state'),
    cd,
    sponsorLine(G.sp)));
  const tick = () => { const s = Math.ceil((showAt - now()) / 1000); cd.textContent = s > 0 ? s : 'Go!'; if (s > 0) later(tick, (showAt - now()) % 1000 || 1000); };
  tick();
  let q = await getQ(G, showAt, run);
  for (;;) {
    if (!q || run !== RUN) return;
    const res = await playQ(G, q, run);
    if (!res || run !== RUN) return;
    if (res.final) return finish(G, res.final);
    q = await getQ(G, res.nextAt, run);
  }
}

async function getQ(G, showAt, run) {
  const d = showAt - now() - 250;
  if (d > 0) await wait(d);
  for (let i = 0; i < 60; i++) {
    if (run !== RUN) return null;
    const r = await api('/question' + G.q);
    if (run !== RUN) return null;
    if (r.ok) {
      const q = r.data, arr = now();
      q.start = q.msLeft < Q_MS ? arr - (Q_MS - q.msLeft) : Math.max(arr, showAt);
      if (q.start > now()) await wait(q.start - now());
      return run === RUN ? q : null;
    }
    if (r.status === 425 || r.status === 0) { await wait(r.status === 0 ? 800 : 300); continue; }
    if (r.data.error === 'finished') { msgScreen('This game has ended', 'Start a new match whenever you like.', retry); return null; }
    msgScreen('Lost the game', 'Something went wrong with this match. Please start a new one.', retry);
    return null;
  }
  msgScreen('Connection trouble', 'We could not reach the server. Please start a new match.', retry);
  return null;
}

function playQ(G, q, run) {
  return new Promise((resolve) => {
    const oppName = name(G.opp);
    let locked = false;
    const opts = q.options.map((o, i) => h('button', { class: 'opt', type: 'button', onclick: () => pick(i) }, o));
    const bar = h('i');
    const pill = h('span', { class: 'pill', hidden: true }, chip(G.opp, 'xs'), `${oppName} has answered`);
    const status = h('span');
    const foot = h('div', { class: 'qfoot', 'aria-live': 'polite' }, pill, status);
    let score = scoreView(G);
    app.replaceChildren(h('div', { class: 'duel' },
      h('div', { class: 'dhead' }, score, h('span', { class: 'step' }, `Question ${q.step + 1} of ${q.total}`)),
      h('div', { class: 'timer' }, bar),
      h('div', { class: 'qcat' }, CATS[q.cat] || q.cat),
      h('h2', { class: 'qq' }, q.q),
      h('div', { class: 'opts' }, opts),
      foot));
    const left = q.start + Q_MS - now();
    bar.style.width = Math.max(0, (100 * left) / Q_MS) + '%';
    requestAnimationFrame(() => requestAnimationFrame(() => {
      bar.style.transition = `width ${Math.max(0, left)}ms linear`;
      bar.style.width = '0%';
    }));
    later(() => bar.classList.add('low'), left - 3000);
    if (G.ch && q.oppMs != null && q.oppMs < Q_MS) later(() => { if (!locked) pill.hidden = false; }, q.start + q.oppMs - now());
    later(() => pick(-1), left);

    async function pick(i) {
      if (locked) return;
      locked = true;
      opts.forEach((b) => { b.disabled = true; });
      if (i >= 0) opts[i].classList.add('sel');
      const w = bar.getBoundingClientRect().width;
      bar.style.transition = 'none';
      bar.style.width = w + 'px';
      let r;
      for (let k = 0; k < 3; k++) {
        r = await api('/answer', { e: G.g.entryId, t: G.g.token, step: q.step, choice: i });
        if (run !== RUN) return resolve(null);
        if (r.status !== 0) break;
        await wait(600);
      }
      const respAt = now();
      if (!r.ok) {
        if (r.data.error === 'wrong_step') return resolve({ nextAt: now() });
        msgScreen('Lost the game', r.status === 0 ? 'Your connection dropped during the match.' : 'Something went wrong with this match.', retry);
        return resolve(null);
      }
      const a = r.data;
      // each answer returns the next sealed game token; later calls must use it
      if (a.token) { G.g.token = a.token; G.q = '?e=' + encodeURIComponent(G.g.entryId) + '&t=' + encodeURIComponent(a.token); }
      const hold = G.ch && a.oppMs != null ? Math.max(0, a.oppMs - a.ms) : 0;
      pill.hidden = true;
      if (hold > 0) { status.textContent = `Waiting for ${oppName}…`; status.className = 'waitp'; }
      later(() => {
        G.you = a.you;
        if (a.opp != null) G.them = a.opp;
        opts.forEach((b, j) => {
          if (j === a.correctPick) b.classList.add('ok');
          else if (j === a.yourPick) b.classList.add('bad');
        });
        if (G.ch && a.oppPick != null && a.oppPick >= 0 && opts[a.oppPick]) {
          opts[a.oppPick].append(h('span', { class: 'om', 'aria-label': `${oppName} picked this` }, chip(G.opp, 'xs'), h('span', { class: a.oppCorrect ? 'y' : 'n' }, a.oppCorrect ? '✓' : '✗')));
        }
        const notes = [a.yourPick < 0 ? "Time's up" : a.correct ? 'Correct!' : 'Not this time'];
        if (G.ch && a.oppPick != null && a.oppPick < 0) notes.push(`${oppName} ran out of time`);
        status.className = '';
        status.textContent = notes.join(' · ');
        const s2 = scoreView(G); score.replaceWith(s2); score = s2;
        G.review.push({ step: q.step, q: q.q, options: q.options, correct: a.correctPick, pick: a.yourPick });
      }, hold);
      if (a.final) later(() => resolve({ final: a.final }), hold + REVEAL_MS);
      else resolve({ nextAt: respAt + (a.nextIn != null ? a.nextIn : hold + REVEAL_MS) });
    }
  });
}

// ---------- result ----------
// "You 4/5 · 23.4 s   Bihar 4/5 · 27.1 s": time spent on right answers, which breaks a tie
const secs = (ms) => (Math.round((ms || 0) / 100) / 10).toFixed(1) + ' s';
function timesLine(r, duelDone) {
  if (r.youMs == null || !duelDone) return null; // only once there's an opponent to compare with
  return h('div', { class: 'times' },
    h('span', null, h('b', null, 'You '), `${r.you}/5 · ${secs(r.youMs)}`),
    duelDone && r.oppMs != null && h('span', null, h('b', null, `${name(r.oppState)} `), `${r.opp}/5 · ${secs(r.oppMs)}`),
    h('small', null, 'Time on right answers. It decides a tie.'));
}
function outcomeLine(r) {
  const o = name(r.oppState);
  if (r.outcome === 'win') return `You beat ${o} ${r.you}–${r.opp}`;
  if (r.outcome === 'loss') return `${o} beat you ${r.opp}–${r.you}`;
  if (r.outcome === 'draw') return `You tied with ${o} ${r.you}–${r.opp}`;
  return `You scored ${r.you}/5`;
}

// the result told state against state: "Karnataka beat Tamil Nadu 4–3"
function stateLine(me, r) {
  const m = name(me), o = name(r.oppState);
  if (r.outcome === 'win') return `${m} beat ${o} ${r.you}–${r.opp}`;
  if (r.outcome === 'loss') return `${o} beat ${m} ${r.opp}–${r.you}`;
  return `${m} and ${o} tied ${r.you}–${r.opp}`;
}
function forLine(me, r) {
  if (r.outcome === 'win') return `You won it for ${name(me)}`;
  if (r.outcome === 'loss') return `Your opponent won it for ${name(r.oppState)}`;
  return 'Same score, same time';
}
// all-time record between the two states (this duel included), from /api/h2h
function h2hCard(H, won) {
  if (!H || !BY[H.me] || !BY[H.opp] || !H.total) return null;
  const me = BY[H.me], op = BY[H.opp];
  const pc = (n) => Math.round((n / H.total) * 100);
  const side = (s, n, right) => h('div', { class: 'h2h-s' + (right ? ' r' : '') }, chip(s.code, ''),
    h('div', null, h('b', null, fmtN(n)), h('small', null, `wins · ${pc(n)}%`)));
  const gap = H.wins - H.losses;
  let line;
  if (H.total === 1) line = `First ever ${me.name} vs ${op.name} duel`;
  else if (gap === 0) line = 'The rivalry is level';
  else {
    const lead = gap > 0 ? me.name : op.name;
    const still = (gap > 0 && !won) || (gap < 0 && won);
    line = [gap > 0 && won ? h('span', { class: 'up', 'aria-hidden': 'true' }, '▲ ') : '', `${lead} ${still ? 'still ' : ''}leads the rivalry by ${fmtN(Math.abs(gap))}`];
  }
  const seg = (n, color) => (n ? h('i', { style: `width:${(n / H.total) * 100}%;background:${color}` }) : '');
  return h('div', { class: 'h2h' },
    h('div', { class: 'h2h-t' }, h('span', null, `${me.name} vs ${op.name} · all time`), h('span', null, `${fmtN(H.total)} ${H.total === 1 ? 'duel' : 'duels'}`)),
    h('div', { class: 'h2h-row' }, side(me, H.wins, false), h('div', { class: 'h2h-d' }, h('b', null, fmtN(H.draws)), 'draws'), side(op, H.losses, true)),
    h('div', { class: 'h2h-bar', 'aria-hidden': 'true' }, seg(H.wins, me.color), seg(H.draws, '#5A6B85'), seg(H.losses, op.color)),
    h('p', { class: 'h2h-l' }, ...[].concat(line)));
}

function finish(G, final) {
  const games = num('sq_games') + 1;
  store.set('sq_games', games);
  store.set('sq_sponsor_i', num('sq_sponsor_i') + 1);
  G.final = final;
  G.res = final.role === 'challenger' && final.outcome
    ? { you: final.you, opp: final.opp, outcome: final.outcome, oppState: final.oppState, resolved: true, youMs: final.youMs, oppMs: final.oppMs }
    : { you: final.you, opp: null, outcome: null, oppState: null, resolved: false, youMs: final.youMs, oppMs: null };
  renderResult(G, games);
}

function renderResult(G, games) {
  const run = RUN;
  const head = h('div');
  const sub = h('p', { class: 'sub2', 'aria-live': 'polite' });
  const h2hBox = h('div');
  const shareBtn = h('button', { class: 'btn', type: 'button', onclick: () => doShare(G) }, 'Share');
  // X is where most players come from, so it gets its own button on every device
  const xBtn = h('a', { class: 'btn primary xbtn', target: '_blank', rel: 'noopener' }, h('span', { class: 'xlogo', 'aria-hidden': 'true' }, '𝕏'), 'Post on X');
  function paint() {
    const r = G.res;
    const duelDone = r.resolved && r.oppState;
    head.replaceChildren(
      h('div', { class: 'big' }, chip(G.me, 'lg'),
        h('span', { class: 'n' }, duelDone ? `${r.you}–${r.opp}` : `${r.you}/5`),
        chip(duelDone ? r.oppState : null, 'lg')),
      h('div', { class: 'out' + (duelDone ? ' st' : '') + (r.outcome === 'win' ? ' win' : '') }, duelDone ? stateLine(G.me, r) : `You scored ${r.you}/5`),
      duelDone ? h('div', { class: 'you' }, forLine(G.me, r)) : '',
      timesLine(r, duelDone) || '');
    h2hBox.replaceChildren(h2hCard(G.h2h, r.outcome === 'win') || '');
    // the head-to-head comes once, when the duel is decided; it then goes into the card, X post and image
    if (duelDone && G.h2h === undefined) {
      G.h2h = null;
      api('/h2h' + G.q).then((x) => {
        if (run !== RUN || !x.ok || !x.data || x.data.opp !== r.oppState) return;
        G.h2h = x.data;
        paint();
      });
    }
    if (duelDone && r.you === r.opp && r.outcome !== 'draw') sub.textContent = 'Same score, so the faster time on right answers won.';
    xBtn.href = xIntent(shareText(G));
    G.file = null;
    makeImage(G).then((f) => { G.file = f; });
  }
  paint();
  leaveHook = () => { if (!G.res.resolved) addPending(G.g.entryId, G.g.token); };
  const chai = games >= 10 && !!tipUrl() && !store.get('sq_chai');
  if (chai) store.set('sq_chai', '1');
  app.replaceChildren(h('div', { class: 'res' },
    head, sub, h2hBox,
    h('div', { class: 'actions' }, xBtn, shareBtn,
      h('button', { class: 'btn', type: 'button', onclick: () => { reset(); startGame(); } }, 'Next match'),
      h('a', { class: 'btn', href: '#/' }, 'Home')),
    chai && h('div', { class: 'card' }, 'Enjoying it? ', h('a', { href: tipUrl(), target: '_blank', rel: 'noopener' }, CFG.tipLabel || 'Support the game')),
    sponsorFeature(G),
    h('h3', { class: 'sub' }, 'Your answers'),
    h('ol', { class: 'rv' }, G.review.map((it, i) => h('li', null,
      h('div', { class: 'rq' }, `${i + 1}. `, it.q),
      h('div', { class: 'ra' },
        it.pick === it.correct
          ? h('span', { class: 'good' }, '✓ ', it.options[it.correct])
          : [h('span', { class: 'badt' }, '✗ ', it.pick >= 0 ? it.options[it.pick] : 'No answer'), h('span', { class: 'good' }, '✓ ', it.options[it.correct])]),
      reportBox(G.final.questionIds ? G.final.questionIds[it.step] : null))))));

  if (G.res.resolved) return;
  // opener: wait for a real challenger, but never block the next match
  const started = Date.now();
  sub.replaceChildren(h('span', { class: 'waitp' }, 'Waiting for your opponent…'));
  const poll = async () => {
    if (run !== RUN) return;
    const r = await api('/result' + G.q);
    if (run !== RUN) return;
    if (r.ok) {
      const d = r.data;
      if (d.status === 'resolved' && d.outcome) {
        // d.youMs / d.oppMs: time on correct answers
        const first = !G.res.resolved;
        G.res = { you: d.you, opp: d.opp, outcome: d.outcome, oppState: d.oppState, resolved: true, youMs: d.youMs, oppMs: d.oppMs };
        if (first) paint();
        sub.textContent = d.challengers > 1 ? `${d.beatYou} of ${d.challengers} challengers beat you so far` : (d.you === d.opp && d.outcome !== 'draw' ? 'Same score, so the faster time on right answers won.' : '');
        later(poll, 15000);
        return;
      }
      if (d.status === 'opponent_playing' && d.oppState) {
        sub.replaceChildren(h('span', { class: 'waitp', style: 'display:inline-flex;align-items:center;gap:6px' }, chip(d.oppState, 'xs'), `${name(d.oppState)} is playing…`));
      } else if (!G.res.resolved) {
        sub.replaceChildren(h('span', { class: 'waitp' }, 'Waiting for your opponent…'), h('br'), h('span', { class: 'small' }, 'Start your next match. Your result will pop up when it lands.'));
      }
    }
    if (Date.now() - started < PEND_MAX_AGE) later(poll, 2000);
    else if (!G.res.resolved) sub.textContent = 'No challenger yet. Your score still counts for your state.';
  };
  later(poll, 1500);
}

function reportBox(id) {
  if (id == null) return null;
  const box = h('div', { class: 'rep' });
  box.append(h('button', { class: 'link small', type: 'button', onclick: () => {
    box.replaceChildren(h('span', { class: 'muted small' }, 'What is wrong?'), ...REASONS.map(([code, label]) =>
      h('button', { class: 'rbtn', type: 'button', onclick: async () => {
        box.replaceChildren(h('span', { class: 'muted small' }, 'Sending…'));
        const r = await api('/report', { id, reason: code });
        box.replaceChildren(h('span', { class: 'muted small' }, r.ok ? 'Thanks, we will check it.' : 'Could not send. Please try later.'));
      } }, label)));
  } }, 'Report'));
  return box;
}

// ---------- pending opener results ----------
function pend() {
  const p = store.getJ('sq_pending', []);
  return Array.isArray(p) ? p.filter((x) => x && x.e && x.t && Date.now() - (x.at || 0) < PEND_MAX_AGE) : [];
}
let pollId = null;
function addPending(e, t) {
  const p = pend().filter((x) => x.e !== e);
  p.push({ e, t, at: Date.now(), s: myState() });
  store.setJ('sq_pending', p.slice(-5));
  startPoll();
}
function startPoll() { if (!pollId && pend().length) pollId = setInterval(pollPending, 10000); }
async function pollPending() {
  const p = pend();
  store.setJ('sq_pending', p);
  if (!p.length) { clearInterval(pollId); pollId = null; return; }
  if (app.querySelector('.duel')) return; // keep question screens clean; check again in 10 s
  const r = await api('/pending', { items: p.map((x) => ({ e: x.e, t: x.t })) });
  if (!r.ok || !Array.isArray(r.data.items)) return;
  const drop = {};
  r.data.items.forEach((it) => {
    if (!it.r) { drop[it.e] = 1; return; }
    if (it.r.status === 'resolved' && it.r.outcome) {
      drop[it.e] = 1;
      const me = (p.find((x) => x.e === it.e) || {}).s || myState();
      toast(chip(me, 'xs'), chip(it.r.oppState, 'xs'), outcomeLine(it.r) + (it.r.outcome === 'win' ? ' ✓' : ''));
    }
  });
  const left = pend().filter((x) => !drop[x.e]);
  store.setJ('sq_pending', left);
  if (!left.length) { clearInterval(pollId); pollId = null; }
}

// ---------- share ----------
function shareText(G) {
  const m = BY[G.me], r = G.res;
  if (r.resolved && BY[r.oppState] && r.outcome) {
    const o = BY[r.oppState];
    const v = r.outcome === 'win' ? 'beat' : r.outcome === 'loss' ? 'lost to' : 'tied with';
    const H = G.h2h && G.h2h.opp === r.oppState && G.h2h.total > 1 ? G.h2h : null;
    const all = H ? ` All time: ${m.name} ${fmtN(H.wins)}, ${o.name} ${fmtN(H.losses)}${H.draws ? `, ${fmtN(H.draws)} draws` : ''}.` : '';
    return `${m.sq} ${m.name} ${v} ${o.sq} ${o.name} ${r.you}–${r.opp} at general knowledge.${all} Which state in India is smartest? #SmartestState`;
  }
  return `${m.sq} ${m.name} scored ${r.you}/5 at general knowledge. Which state in India is smartest? #SmartestState`;
}
// share links point at the real domain (SITE_URL), even when testing on localhost or workers.dev
const siteBase = () => (CFG.siteUrl && /^https:\/\/[a-z0-9.-]+$/i.test(CFG.siteUrl) ? CFG.siteUrl : location.origin);
const shareUrl = () => { const st = myState() || guessState(); return siteBase() + (st ? '/?s=' + st : '/'); };

function rr(x, X, Y, W, H, R) {
  x.beginPath(); x.moveTo(X + R, Y); x.arcTo(X + W, Y, X + W, Y + H, R); x.arcTo(X + W, Y + H, X, Y + H, R);
  x.arcTo(X, Y + H, X, Y, R); x.arcTo(X, Y, X + W, Y, R); x.closePath(); x.fill();
}
function fitText(x, t, cx, y, maxW, size, weight, color) {
  let s = size;
  do { x.font = `${weight} ${s}px ${FF}`; s -= 2; } while (x.measureText(t).width > maxW && s > 18);
  x.fillStyle = color; x.fillText(t, cx, y);
}
// the site logo (same shapes as favicon.svg), drawn on the share image
function drawLogo(x, X, Y, S) {
  const k = S / 64;
  x.save(); x.translate(X, Y); x.scale(k, k);
  x.fillStyle = '#FFB703'; rr(x, 0, 0, 64, 64, 14);
  x.strokeStyle = '#0F1B2D'; x.lineWidth = 8; x.lineCap = 'round'; x.lineJoin = 'round';
  x.stroke(new Path2D('M42 22c-3-5-19-6-19 3 0 9 19 6 19 16 0 9-17 9-21 3'));
  x.fillStyle = '#0F1B2D'; x.fill(new Path2D('M48 6l2.4 5.6L56 14l-5.6 2.4L48 22l-2.4-5.6L40 14l5.6-2.4z'));
  x.restore();
}
function makeImage(G) {
  return new Promise((res) => {
    try {
      const c = document.createElement('canvas');
      c.width = c.height = 1080;
      const x = c.getContext('2d');
      x.fillStyle = '#0F1B2D'; x.fillRect(0, 0, 1080, 1080);
      x.fillStyle = '#FFB703'; x.fillRect(0, 0, 1080, 16);
      x.textAlign = 'center'; x.textBaseline = 'alphabetic';
      drawLogo(x, 380, 52, 64);
      x.textAlign = 'left'; x.font = `850 46px ${FF}`; x.fillStyle = '#F4F1EA'; x.fillText('Smartest State', 462, 100); x.textAlign = 'center';
      fitText(x, 'Which state in India is smartest?', 540, 190, 960, 52, 700, '#A9B4C6');
      const r = G.res, duelDone = r.resolved && BY[r.oppState];
      const block = (code, cx) => {
        const s = BY[code];
        if (s && TWO[s.code]) { const gr = x.createLinearGradient(0, 240, 0, 580); gr.addColorStop(0, TWO[s.code]); gr.addColorStop(0.5, TWO[s.code]); gr.addColorStop(0.5, s.color); gr.addColorStop(1, s.color); x.fillStyle = gr; }
        else x.fillStyle = s ? s.color : '#1F3350';
        rr(x, cx - 170, 240, 340, 340, 48);
        x.font = `900 150px ${FF}`; x.fillStyle = s ? (TWO[s.code] ? '#FFFFFF' : ink(s.color)) : '#A9B4C6';
        if (s && TWO[s.code]) { x.shadowColor = 'rgba(0,0,0,.55)'; x.shadowBlur = 10; x.shadowOffsetY = 4; }
        x.fillText(s ? s.code : '?', cx, 465);
        x.shadowColor = 'transparent'; x.shadowBlur = 0; x.shadowOffsetY = 0;
        fitText(x, s ? s.name : 'Opponent', cx, 650, 440, 46, 700, '#F4F1EA');
      };
      if (duelDone) {
        block(G.me, 290); block(r.oppState, 790);
        x.font = `800 48px ${FF}`; x.fillStyle = '#A9B4C6'; x.fillText('vs', 540, 425);
        const H = G.h2h && G.h2h.opp === r.oppState && G.h2h.total > 1 ? G.h2h : null;
        x.font = `900 150px ${FF}`; x.fillStyle = '#FFB703'; x.fillText(`${r.you} – ${r.opp}`, 540, H ? 810 : 840);
        fitText(x, stateLine(G.me, r).replace(/ \d+–\d+$/, ''), 540, H ? 878 : 920, 960, 42, 600, '#A9B4C6');
        if (H) fitText(x, `All time: ${BY[G.me].name} ${fmtN(H.wins)} – ${fmtN(H.losses)} ${BY[r.oppState].name}`, 540, 940, 960, 38, 700, '#F4F1EA');
      } else {
        block(G.me, 540);
        x.font = `900 150px ${FF}`; x.fillStyle = '#FFB703'; x.fillText(`${r.you}/5`, 540, 840);
        fitText(x, 'correct answers', 540, 910, 960, 42, 600, '#A9B4C6');
      }
      x.fillStyle = '#17263D'; x.fillRect(0, 970, 1080, 110);
      fitText(x, siteBase().replace(/^https?:\/\//, ''), 540, 1040, 960, 44, 700, '#2EC4B6');
      c.toBlob((b) => {
        if (!b) return res(null);
        try { res(new File([b], 'smartest-state.png', { type: 'image/png' })); } catch (e) { res(null); }
      }, 'image/png');
    } catch (e) { res(null); }
  });
}

async function doShare(G) {
  const text = shareText(G) + '\n' + shareUrl();
  if (G.file && navigator.canShare) {
    let ok = false;
    try { ok = navigator.canShare({ files: [G.file] }); } catch (e) { ok = false; }
    if (ok) {
      try { await navigator.share({ files: [G.file], text }); return; } catch (e) { if (e && e.name === 'AbortError') return; }
    }
  }
  if (navigator.share) {
    try { await navigator.share({ text }); return; } catch (e) { if (e && e.name === 'AbortError') return; }
  }
  openSheet(text, G.file);
}

// X's post composer with the result line, #SmartestState and the link (opens the X app on phones)
function xIntent(text, url) {
  return 'https://twitter.com/intent/tweet?text=' + encodeURIComponent(text) + '&url=' + encodeURIComponent(url || shareUrl());
}
// share buttons: WhatsApp (groups), X, and Copy link
function shareRow(getText, getUrl) {
  const wa = h('a', { class: 'btn sm', target: '_blank', rel: 'noopener', href: '#' }, 'WhatsApp');
  const x = h('a', { class: 'btn sm xbtn', target: '_blank', rel: 'noopener', href: '#' }, h('span', { class: 'xlogo', 'aria-hidden': 'true' }, '𝕏'), 'Post');
  const set = () => {
    wa.href = 'https://wa.me/?text=' + encodeURIComponent(getText() + ' ' + getUrl());
    x.href = xIntent(getText() + ' #SmartestState', getUrl());
  };
  set();
  wa.addEventListener('click', set); x.addEventListener('click', set);
  const copy = h('button', { class: 'btn sm', type: 'button' }, 'Copy link');
  copy.addEventListener('click', async () => {
    const t = getText() + ' ' + getUrl();
    let ok = false;
    try { await navigator.clipboard.writeText(t); ok = true; } catch (e) {
      const ta = h('textarea', { style: 'position:fixed;opacity:0' }); ta.value = t; document.body.append(ta); ta.select();
      try { ok = document.execCommand('copy'); } catch (e2) { ok = false; }
      ta.remove();
    }
    copy.textContent = ok ? 'Copied' : 'Copy failed';
    later(() => { copy.textContent = 'Copy link'; }, 2500);
  });
  const row = h('div', { class: 'share-row' }, wa, x, copy);
  row.refresh = set;
  return row;
}
// one plain ask for every group, whatever states are in it (no rank, no state pride)
const SHARE_TEXT = 'Which state in India is smartest? Play a quick 5-question duel against someone from another state and help settle it.';
const homeUrl = () => siteBase() + '/';
// the home page's ask under Play now
function inviteCard() {
  return h('div', { class: 'invite' },
    h('b', null, "Help us find India's smartest state."),
    h('p', null, 'Share this in your groups so people from every state play. More players make the ranking fairer.'),
    shareRow(() => SHARE_TEXT, homeUrl));
}
// the tip link (Topmate, Buy Me a Coffee or any https page) comes from TIP_URL in wrangler.toml
const tipUrl = () => safeUrl(CFG.tipUrl);

function openSheet(text, file) {
  const enc = encodeURIComponent(text);
  const copyBtn = h('button', { class: 'btn', type: 'button' }, 'Copy');
  copyBtn.addEventListener('click', async () => {
    let ok = false;
    try { await navigator.clipboard.writeText(text); ok = true; } catch (e) {
      const ta = h('textarea', { style: 'position:fixed;opacity:0' }); ta.value = text; document.body.append(ta); ta.select();
      try { ok = document.execCommand('copy'); } catch (e2) { ok = false; }
      ta.remove();
    }
    copyBtn.textContent = ok ? 'Copied' : 'Copy failed';
  });
  let url = null;
  const close = () => { veil.remove(); if (url) URL.revokeObjectURL(url); };
  if (file) url = URL.createObjectURL(file);
  const veil = h('div', { class: 'veil', onclick: (ev) => { if (ev.target === veil) close(); } },
    h('div', { class: 'sheet', role: 'dialog', 'aria-label': 'Share your result' },
      h('h3', null, 'Share your result'),
      h('pre', null, text),
      h('div', { class: 'grid' },
        h('a', { class: 'btn', href: 'https://twitter.com/intent/tweet?text=' + enc, target: '_blank', rel: 'noopener' }, 'Post on X'),
        h('a', { class: 'btn', href: 'https://wa.me/?text=' + enc, target: '_blank', rel: 'noopener' }, 'WhatsApp'),
        copyBtn,
        url && h('a', { class: 'btn', href: url, download: 'smartest-state.png' }, 'Save image')),
      h('button', { class: 'btn', type: 'button', style: 'width:100%;margin-top:10px', onclick: close }, 'Close')));
  document.body.append(veil);
}

// ---------- router ----------
function route() {
  reset();
  document.querySelectorAll('.veil').forEach((v) => v.remove());
  window.scrollTo(0, 0);
  const r = location.hash.replace(/^#/, '') || '/';
  if (r === '/play') playFlow();
  else if (r === '/board') renderHome(true);
  else renderHome(false);
}

async function boot() {
  device();
  paintMe();
  const [r, w] = await Promise.all([api('/config'), api('/whereami')]);
  if (r.ok && r.data) Object.assign(CFG, r.data);
  if (w.ok && w.data) {
    WHERE = { detected: w.data.detected || null, current: w.data.current || null, lockedUntil: +w.data.lockedUntil || 0 };
    if (!myState() && BY[WHERE.current]) { store.set('sq_state', WHERE.current); paintMe(); }
  }
  document.getElementById('brand').textContent = CFG.siteName || 'Smartest State';
  window.addEventListener('hashchange', route);
  route();
  startPoll();
}
boot();
})();
