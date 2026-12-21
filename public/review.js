// Check questions by hand: answer a random mix from the bank, flag bad ones, see your score.
// Needs the ADMIN_TOKEN. Flags are saved on the server (GET /api/admin/flags) and can be
// downloaded here as flagged.json for scripts/remove-questions.mjs.
(() => {
  'use strict';
  const app = document.getElementById('app');
  const CATS = { gk: 'GK', sports: 'Sports', science: 'Science', maths: 'Maths', india: 'India', geography: 'Geography' };
  const REASONS = [['wrong_answer', 'Wrong answer'], ['ambiguous', 'Ambiguous'], ['outdated', 'Outdated'], ['too_long', 'Too long'], ['other', 'Other']];
  const SAVE = 'sq_review_v1';

  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const c of kids.flat(9)) if (c != null && c !== false) el.append(c instanceof Node ? c : String(c));
    return el;
  }
  // replaceChildren with the same flattening and skipping as h()
  const put = (...kids) => app.replaceChildren(...kids.flat(9).filter((c) => c != null && c !== false && c !== 0).map((c) => (c instanceof Node ? c : String(c))));
  const token = () => sessionStorage.getItem('sq_admin') || '';
  async function api(path, body) {
    const r = await fetch('/api/admin/' + path, {
      method: body ? 'POST' : 'GET',
      headers: { authorization: 'Bearer ' + token(), 'content-type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!r.ok) throw new Error(r.status === 403 ? 'The admin token is wrong.' : 'The server said ' + r.status);
    return r.json();
  }
  const load = () => { try { return JSON.parse(localStorage.getItem(SAVE)); } catch (e) { return null; } };
  const save = (S) => localStorage.setItem(SAVE, JSON.stringify(S));

  // ---------- start ----------
  function start() {
    const prev = load();
    const tok = h('input', { type: 'password', autocomplete: 'off', value: token(), 'aria-label': 'Admin token' });
    const n = h('input', { type: 'number', min: 6, max: 600, value: 300, 'aria-label': 'How many questions' });
    const timer = h('input', { type: 'checkbox', id: 'tm' });
    const err = h('p', { class: 'err', role: 'alert' });
    const go = h('button', { class: 'btn primary big', type: 'button', onclick: async () => {
      sessionStorage.setItem('sq_admin', tok.value.trim());
      go.disabled = true; err.textContent = '';
      try {
        const qs = await api('review?n=' + Math.min(600, Math.max(6, +n.value || 300)));
        if (!qs.length) throw new Error('No live questions came back. Is the database loaded?');
        const S = { qs, i: 0, picks: {}, flags: {}, timer: timer.checked, started: Date.now() };
        save(S); ask(S);
      } catch (e) { err.textContent = e.message; go.disabled = false; }
    } }, 'Start');
    put(
      h('h1', null, 'Check questions yourself'),
      h('p', { class: 'muted' }, 'Answer a random mix from the bank, the same number from each category. Flag any question that is wrong, unclear, out of date or too long. At the end you see your score overall and by category.'),
      h('label', null, 'Admin token'), tok,
      h('label', null, 'How many questions'), n,
      h('div', { class: 'row' }, timer, h('label', { for: 'tm', style: 'margin:0' }, '12-second timer, like the game')),
      err, h('div', { style: 'margin-top:16px' }, go),
      prev && prev.qs && prev.i < prev.qs.length && h('div', { style: 'margin-top:12px' },
        h('button', { class: 'btn big', type: 'button', onclick: () => ask(prev) }, `Carry on where you left off (${prev.i} of ${prev.qs.length})`)));
  }

  // ---------- one question ----------
  let tick = null;
  function ask(S) {
    clearInterval(tick);
    if (S.i >= S.qs.length) return summary(S);
    const q = S.qs[S.i];
    let answered = false;
    const clock = h('span', { class: 't' });
    const opts = q.o.map((o, k) => h('button', { class: 'op', type: 'button', onclick: () => pick(k) }, o));
    const flagRow = h('div', { class: 'flags' }, h('span', { class: 'muted small', style: 'align-self:center' }, 'Flag:'),
      REASONS.map(([code, label]) => h('button', { type: 'button', class: S.flags[q.id] === code ? 'on' : null, onclick: (e) => flag(code, e.currentTarget) }, label)));
    const next = h('button', { class: 'btn primary big', type: 'button', hidden: true, onclick: () => { S.i++; save(S); ask(S); } }, S.i + 1 < S.qs.length ? 'Next' : 'See my score');
    function pick(k) {
      if (answered) return;
      answered = true; clearInterval(tick);
      S.picks[q.id] = k; save(S);
      opts.forEach((b, j) => { b.disabled = true; if (j === q.a) b.classList.add('ok'); else if (j === k) b.classList.add('no'); });
      next.hidden = false; next.focus();
    }
    async function flag(code, btn) {
      const was = S.flags[q.id] === code;
      if (was) return;
      S.flags[q.id] = code; save(S);
      flagRow.querySelectorAll('button').forEach((b) => b.classList.remove('on'));
      btn.classList.add('on');
      try { await api('flag', { id: q.id, reason: code }); } catch (e) { btn.title = 'Saved here only: ' + e.message; }
    }
    put(
      h('div', { class: 'bar' }, h('span', null, `${S.i + 1} of ${S.qs.length} · ${CATS[q.cat] || q.cat}`), clock),
      h('div', { class: 'qq' }, q.q), opts, flagRow, h('div', { style: 'margin-top:16px' }, next),
      h('p', { class: 'muted small', style: 'margin-top:14px' }, `Question id ${q.id}. Your progress is saved in this browser.`));
    if (S.timer) {
      const end = Date.now() + 12000;
      const upd = () => { const s = Math.max(0, Math.ceil((end - Date.now()) / 1000)); clock.textContent = s + ' s'; if (s === 0 && !answered) pick(-1); };
      upd(); tick = setInterval(upd, 200);
    }
  }

  // ---------- score ----------
  function summary(S) {
    const by = {};
    let right = 0;
    for (const q of S.qs) {
      const b = (by[q.cat] ??= { n: 0, r: 0 });
      b.n++;
      if (S.picks[q.id] === q.a) { b.r++; right++; }
    }
    const pct = (r, n) => (n ? ((100 * r) / n).toFixed(1) : '0.0') + '%';
    const flagged = S.qs.filter((q) => S.flags[q.id]).map((q) => ({ id: q.id, cat: q.cat, reason: S.flags[q.id], q: q.q, options: q.o, answer: q.o[q.a] }));
    const blob = new Blob([JSON.stringify(flagged, null, 2)], { type: 'application/json' });
    put(
      h('h1', null, `You got ${right} of ${S.qs.length} right: ${pct(right, S.qs.length)}`),
      h('table', null, h('tr', null, h('th', null, 'Category'), h('th', { class: 'n' }, 'Right'), h('th', { class: 'n' }, 'Score')),
        Object.entries(by).map(([c, b]) => h('tr', null, h('td', null, CATS[c] || c), h('td', { class: 'n t' }, `${b.r}/${b.n}`), h('td', { class: 'n t' }, pct(b.r, b.n))))),
      h('p', null, `${flagged.length} flagged.`),
      flagged.length && h('a', { class: 'btn', href: URL.createObjectURL(blob), download: 'flagged.json' }, 'Download flagged.json'),
      flagged.length && h('ul', null, flagged.map((f) => h('li', { style: 'margin:8px 0' }, h('b', null, `#${f.id} `), f.q, h('br'), h('span', { class: 'muted small' }, `${f.reason.replace('_', ' ')} · answer: ${f.answer}`)))),
      h('div', { style: 'margin-top:18px' }, h('button', { class: 'btn primary big', type: 'button', onclick: () => { localStorage.removeItem(SAVE); start(); } }, 'Start a new check')));
  }

  start();
})();
