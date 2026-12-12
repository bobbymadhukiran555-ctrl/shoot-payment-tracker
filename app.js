'use strict';

/* ---------------- state ---------------- */
const DATA_KEY = 'spt.data.v1';
const CFG_KEY = 'spt.cfg.v1';
const DEFAULT_REPO = 'bobbymadhukiran555-ctrl/shoot-payment-data';
const STAGES = ['Shoot', 'Not Edited', 'Edited'];

let data = { updatedAt: 0, shoots: [] };
let cfg = { repo: DEFAULT_REPO, file: 'shoots.json', token: '', sha: null, syncedAt: 0 };
let view = 'board';
let year = 'All';
let q = '';
let fStage = '';
let fPay = '';
let undoState = null;
let editingId = null;
let pushTimer = null;

/* ---------------- helpers ---------------- */
const $ = (sel) => document.querySelector(sel);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = (v) => Number(v) || 0;
const inr = (n) => '₹' + num(n).toLocaleString('en-IN');
const yearOf = (iso) => (iso || '').slice(0, 4);
const todayISO = () => new Date().toISOString().slice(0, 10);
const daysBetween = (a, b) => Math.round((new Date(b) - new Date(a)) / 86400000);
const fmtDate = (iso) => (iso ? new Date(iso + 'T00:00:00').toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');

/* ---------------- storage ---------------- */
function loadLocal() {
  try { const s = JSON.parse(localStorage.getItem(DATA_KEY)); if (s && Array.isArray(s.shoots)) data = s; } catch {}
  try { const c = JSON.parse(localStorage.getItem(CFG_KEY)); if (c) cfg = { ...cfg, ...c }; } catch {}
}
const saveLocal = () => localStorage.setItem(DATA_KEY, JSON.stringify(data));
const saveCfg = () => localStorage.setItem(CFG_KEY, JSON.stringify(cfg));

const b64encode = (str) => {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
};
const b64decode = (b64) => new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/\s/g, '')), (c) => c.charCodeAt(0)));

const fileUrl = () => `https://api.github.com/repos/${cfg.repo}/contents/${cfg.file}`;
const ghHeaders = () => ({
  Authorization: `Bearer ${cfg.token}`,
  Accept: 'application/vnd.github+json',
  'X-GitHub-Api-Version': '2022-11-28'
});

async function pull() {
  if (!cfg.token) return false;
  const res = await fetch(`${fileUrl()}?ref=main&t=${Date.now()}`, { headers: ghHeaders(), cache: 'no-store' });
  if (res.status === 404) return false;
  if (!res.ok) throw new Error(res.status === 401 ? 'Token rejected' : 'Read failed (' + res.status + ')');
  const body = await res.json();
  cfg.sha = body.sha;
  saveCfg();
  const remote = JSON.parse(b64decode(body.content));
  cfg.syncedAt = Date.now();
  saveCfg();
  if ((remote.updatedAt || 0) > (data.updatedAt || 0)) {
    localStorage.setItem('spt.data.prev', JSON.stringify(data));   // keep what the remote replaces
    data = { updatedAt: remote.updatedAt || 0, shoots: remote.shoots || [] };
    saveLocal();
    return true;
  }
  return false;
}

async function pushOnce() {
  const content = JSON.stringify({ updatedAt: data.updatedAt, shoots: data.shoots }, null, 2);
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await fetch(fileUrl(), {
      method: 'PUT',
      headers: { ...ghHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: 'Update shoot tracker',
        content: b64encode(content),
        branch: 'main',
        ...(cfg.sha ? { sha: cfg.sha } : {})
      })
    });
    if (res.ok) {
      cfg.sha = (await res.json()).content.sha;
      saveCfg();
      return;
    }
    if (res.status === 409 || res.status === 422) {
      const cur = await fetch(`${fileUrl()}?ref=main&t=${Date.now()}`, { headers: ghHeaders(), cache: 'no-store' });
      cfg.sha = cur.ok ? (await cur.json()).sha : null;
      continue;
    }
    if (res.status === 401) throw new Error('Token rejected');
    if (res.status === 404) throw new Error('Repo or file not found');
    throw new Error('Save failed (' + res.status + ')');
  }
  throw new Error('Save conflicted, tap to retry');
}

function setSync(state, text) {
  const el = $('#sync');
  el.dataset.state = state;
  el.textContent = text || { local: 'Local only', saving: 'Saving…', saved: 'Saved', error: 'Not saved' }[state];
}

function queuePush() {
  if (!cfg.token) return setSync('local', 'Local only');
  setSync('saving');
  clearTimeout(pushTimer);
  pushTimer = setTimeout(async () => {
    try {
      await pushOnce();
      cfg.syncedAt = Date.now();
      saveCfg();
      setSync('saved', 'Saved ' + new Date(cfg.syncedAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }));
    } catch (e) {
      setSync('error', e.message + ' — tap to retry');
    }
  }, 900);
}

/* ---------------- model ---------------- */
function calc(s) {
  const amount = num(s.amount);
  const toR = num(s.toReceive);
  const billed = amount + toR;
  const collected = (s.paid ? amount : 0) + (s.settled && toR ? toR : 0);
  const pending = Math.max(0, billed - collected);
  return { billed, collected, pending, pct: billed ? Math.round((collected / billed) * 100) : 0 };
}

function totals(list) {
  return list.reduce((t, s) => {
    const c = calc(s);
    t.billed += c.billed; t.collected += c.collected; t.pending += c.pending;
    if (!s.paid) t.unpaid += 1;
    if (toR(s) > 0 && !s.settled) t.unsettled += 1;
    if (s.stage !== 'Edited') t.unedited += 1;
    return t;
  }, { billed: 0, collected: 0, pending: 0, unpaid: 0, unsettled: 0, unedited: 0 });
}
const toR = (s) => num(s.toReceive);
const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);

function visible() {
  return data.shoots
    .filter((s) => {
      const y = yearOf(s.shootDate);
      if (view === 'board' || view === 'ledger') {
        if (year !== 'All' && y !== year) return false;
      } else if (y !== view) return false;
      if (q && ![s.client, s.type, s.notes].join(' ').toLowerCase().includes(q.toLowerCase())) return false;
      if (fStage && s.stage !== fStage) return false;
      if (fPay) {
        const pending = calc(s).pending;
        if (fPay === 'Paid' && !s.paid) return false;
        if (fPay === 'Unpaid' && s.paid) return false;
        if (fPay === 'Pending' && pending <= 0) return false;
      }
      return true;
    })
    .sort((a, b) => (b.shootDate || '').localeCompare(a.shootDate || ''));
}

const byId = (id) => data.shoots.find((s) => s.id === id);

/* ---------------- commit + undo ---------------- */
function commit(label, fn) {
  undoState = { label, shoots: structuredClone(data.shoots) };
  fn();
  data.updatedAt = Date.now();
  saveLocal();
  render();
  showBanner(label);
  queuePush();
}

let bannerTimer = null;
function showBanner(text) {
  $('#bannerText').textContent = text;
  $('#undo').hidden = !undoState;
  const b = $('#banner');
  b.hidden = false;
  clearTimeout(bannerTimer);
  bannerTimer = setTimeout(() => { b.hidden = true; undoState = null; }, 9000);
}

function undo() {
  if (!undoState) return;
  data.shoots = undoState.shoots;
  data.updatedAt = Date.now();
  undoState = null;
  saveLocal();
  render();
  $('#banner').hidden = true;
  queuePush();
}

/* ---------------- rendering ---------------- */
function render() {
  renderTabs();
  renderYearSeg();
  const list = visible();
  const sheet = view !== 'board' && view !== 'ledger';
  $('.kpis').hidden = sheet;
  $('#yearseg').hidden = sheet;
  $('#tools').hidden = false;
  if (sheet) $('#view').innerHTML = sheetHtml(view, list);
  else {
    renderKpis(list);
    $('#view').innerHTML = view === 'board' ? boardHtml(list) : ledgerHtml(list);
  }
}

function renderTabs() {
  const years = [...new Set(['2026', '2027', ...data.shoots.map((s) => yearOf(s.shootDate)).filter(Boolean)])].sort();
  $('#tabs').innerHTML = [['board', 'Board'], ['ledger', 'Ledger'], ...years.map((y) => [y, y])]
    .map(([v, label]) => `<button type="button" data-view="${esc(v)}" class="${view === v ? 'on' : ''}">${esc(label)}</button>`)
    .join('');
}

function renderYearSeg() {
  const years = ['All', ...new Set(['2026', '2027', ...data.shoots.map((s) => yearOf(s.shootDate)).filter(Boolean)])].sort((a, b) => (a === 'All' ? -1 : b === 'All' ? 1 : a.localeCompare(b)));
  $('#yearseg').innerHTML = years
    .map((y) => `<button type="button" data-year="${esc(y)}" class="${year === y ? 'on' : ''}">${esc(y)}</button>`)
    .join('');
}

function renderKpis(list) {
  const t = totals(list);
  const cells = [
    ['Shoots', list.length, ''],
    ['Billed', inr(t.billed), ''],
    ['Paid', inr(t.collected), 'good'],
    ['Pending', inr(t.pending), t.pending ? 'warn' : ''],
    ['Collected', pct(t.collected, t.billed) + '%', 'good']
  ];
  $('.kpis').innerHTML = cells
    .map(([label, value, cls]) => `<div class="kpi ${cls}"><span>${label}</span><b>${esc(value)}</b></div>`)
    .join('');
}

/* ----- board ----- */
function cardHtml(s) {
  const c = calc(s);
  return `<article class="card" draggable="true" data-id="${esc(s.id)}">
    <button type="button" class="card-del" data-act="del" data-id="${esc(s.id)}" aria-label="Delete ${esc(s.client || 'shoot')}">✕</button>
    <div class="name" data-act="edit" data-id="${esc(s.id)}">${esc(s.client || 'Untitled')}</div>
    <div class="meta">${esc([s.type, fmtDate(s.shootDate)].filter((x) => x && x !== '—').join(' · ') || 'No date')}</div>
    <div class="line">
      <span class="amt">₹<input type="number" min="0" step="1" value="${num(s.amount)}" data-field="amount" data-id="${esc(s.id)}" aria-label="Payment amount"></span>
      ${c.pending ? `<span class="chip pending">Pending ${esc(inr(c.pending))}</span>` : ''}
    </div>
    <div class="line">
      <button type="button" class="chip ${s.paid ? 'paid' : 'unpaid'}" data-act="paid" data-id="${esc(s.id)}">${s.paid ? 'Paid' : 'Unpaid'}</button>
      ${toR(s) ? `<button type="button" class="chip ${s.settled ? 'paid' : 'pending'}" data-act="settle" data-id="${esc(s.id)}">${s.settled ? 'Settled' : 'Not settled'} ${esc(inr(toR(s)))}</button>` : ''}
      <span class="chip">${esc(s.stage)}</span>
    </div>
  </article>`;
}

function boardHtml(list) {
  const cols = [
    { k: 'Shoot', test: (s) => s.paid && s.stage === 'Shoot' },
    { k: 'Not Edited', test: (s) => s.paid && s.stage === 'Not Edited' },
    { k: 'Edited', test: (s) => s.paid && s.stage === 'Edited' },
    { k: 'Unpaid', test: (s) => !s.paid }
  ];
  return `<div class="board">${cols
    .map((col) => {
      const items = list.filter(col.test);
      return `<section class="col" data-col="${esc(col.k)}">
        <div class="col-head ${col.k === 'Unpaid' ? 'unpaid' : ''}">${esc(col.k)} <em>${items.length}</em></div>
        <div class="col-body">${items.map(cardHtml).join('') || '<p class="empty">Drop a card here</p>'}</div>
      </section>`;
    })
    .join('')}</div>`;
}

/* ----- ledger ----- */
function ledgerHtml(list) {
  const rows = list
    .map((s, i) => {
      const c = calc(s);
      return `<tr>
      <td class="num">${i + 1}</td>
      <td><button type="button" class="link" data-act="edit" data-id="${esc(s.id)}">${esc(s.client || 'Untitled')}</button></td>
      <td>${esc(s.type || '—')}</td>
      <td><select data-field="stage" data-id="${esc(s.id)}">${STAGES.map((st) => `<option ${st === s.stage ? 'selected' : ''}>${st}</option>`).join('')}</select></td>
      <td>${esc(fmtDate(s.shootDate))}</td>
      <td><select data-field="paid" data-id="${esc(s.id)}"><option ${s.paid ? 'selected' : ''} value="paid">Paid</option><option ${s.paid ? '' : 'selected'} value="unpaid">Unpaid</option></select></td>
      <td class="num">₹<input type="number" min="0" step="1" value="${num(s.amount)}" data-field="amount" data-id="${esc(s.id)}" aria-label="Payment amount"></td>
      <td class="num">₹<input type="number" min="0" step="1" value="${num(s.toReceive)}" data-field="toReceive" data-id="${esc(s.id)}" aria-label="Amount to receive"></td>
      <td>${toR(s) ? `<button type="button" class="chip ${s.settled ? 'paid' : 'pending'}" data-act="settle" data-id="${esc(s.id)}">${s.settled ? 'Settled' : 'Not settled'}</button>` : '<span class="muted">—</span>'}</td>
      <td class="num ${c.pending ? '' : 'muted'}">${esc(inr(c.pending))}</td>
      <td>${esc(s.notes || '')}</td>
      <td><button type="button" class="tiny" data-act="del" data-id="${esc(s.id)}">Delete</button></td>
    </tr>`;
    })
    .join('');
  return `<div class="tablewrap"><table>
    <thead><tr>
      <th>S.No.</th><th>Client / Project</th><th>Type</th><th>Edit status</th><th>Shoot date</th>
      <th>Payment</th><th>Amount</th><th>To receive</th><th>Settlement</th><th>Pending</th><th>Notes</th><th></th>
    </tr></thead>
    <tbody>${rows || `<tr><td colspan="12" class="empty">No shoots match. Add one with “Add shoot”.</td></tr>`}</tbody>
  </table></div>`;
}

/* ----- year sheet ----- */
function sheetHtml(y, list) {
  const t = totals(list);
  const paidCount = list.filter((s) => s.paid).length;
  const unpaidCount = list.length - paidCount;
  const unsettled = list.filter((s) => toR(s) > 0 && !s.settled).length;
  const stages = STAGES.map((st) => [st, list.filter((s) => s.stage === st).length]);

  const segments = [
    [paidCount, 'var(--paid)', 'Paid'],
    [unpaidCount, 'var(--unpaid)', 'Unpaid'],
    [unsettled, 'var(--pending)', 'Not settled']
  ];
  const totalSeg = segments.reduce((a, [n]) => a + n, 0) || 1;
  let at = 0;
  const gradient = segments
    .filter(([n]) => n)
    .map(([n, color]) => {
      const from = (at / totalSeg) * 100;
      at += n;
      return `${color} ${from}% ${(at / totalSeg) * 100}%`;
    })
    .join(', ') || 'var(--chip) 0 100%';

  const maxStage = Math.max(1, ...stages.map(([, n]) => n));

  const rows = list
    .map((s, i) => {
      const c = calc(s);
      return `<tr>
      <td class="num">${i + 1}</td>
      <td>${esc(s.client || 'Untitled')}</td>
      <td>${esc(s.type || '—')}</td>
      <td>${esc(fmtDate(s.shootDate))}</td>
      <td>${esc(fmtDate(s.paidDate))}</td>
      <td class="num">${esc(inr(s.amount))}</td>
      <td class="num">${toR(s) ? esc(inr(toR(s))) : '—'}</td>
      <td><span class="chip ${s.paid ? 'paid' : 'unpaid'}">${s.paid ? 'Paid' : 'Unpaid'}</span></td>
      <td>${esc(s.stage)}</td>
      <td class="num">${s.paidDate && s.shootDate ? daysBetween(s.shootDate, s.paidDate) : '—'}</td>
      <td class="num">${s.shootDate ? daysBetween(s.shootDate, todayISO()) : '—'}</td>
      <td>${esc(s.notes || '')}</td>
    </tr>`;
    })
    .join('');

  return `<div class="sheet">
    <div class="sheet-head">
      <h2>${esc(y)}</h2>
      <p>${list.length} shoot${list.length === 1 ? '' : 's'} · rows fill automatically as you add shoots</p>
    </div>
    <section class="kpis" style="border:1px solid var(--line);border-radius:12px;overflow:hidden">
      ${[
        ['Total shoots', list.length, ''],
        ['Total billed', inr(t.billed), ''],
        ['Total paid', inr(t.collected), 'good'],
        ['Pending', inr(t.pending), t.pending ? 'warn' : ''],
        ['Collection', pct(t.collected, t.billed) + '%', 'good'],
        ['Unedited', t.unedited, t.unedited ? 'warn' : '']
      ].map(([label, value, cls]) => `<div class="kpi ${cls}"><span>${label}</span><b>${esc(value)}</b></div>`).join('')}
    </section>

    <div class="tablewrap" style="margin:16px 0 0">
      <table>
        <thead><tr>
          <th>S.No.</th><th>Client / Project</th><th>Type</th><th>Shoot date</th><th>Paid date</th>
          <th>Amount</th><th>To receive</th><th>Payment</th><th>Edit status</th><th>Days to pay</th><th>Days from shoot</th><th>Notes</th>
        </tr></thead>
        <tbody>${rows || '<tr><td colspan="12" class="empty">Nothing logged for this year yet.</td></tr>'}</tbody>
      </table>
    </div>

    <div class="sheet-grid">
      <div class="panel">
        <h3>Payment status breakdown</h3>
        <div class="donut">
          <div class="donut-ring" style="background:conic-gradient(${gradient})"></div>
          <div class="legend">${segments.map(([n, color, label]) => `<span><i style="background:${color}"></i>${label} — ${n}</span>`).join('')}</div>
        </div>
      </div>
      <div class="panel">
        <h3>Edit stage distribution</h3>
        <div class="bars">${stages.map(([label, n]) => `<div class="bar"><b>${n}</b><i style="height:${Math.round((n / maxStage) * 100)}%"></i><span>${esc(label)}</span></div>`).join('')}</div>
      </div>
    </div>
  </div>`;
}

/* ---------------- drawer ---------------- */
function openDrawer(id) {
  editingId = id || null;
  const s = id ? byId(id) : null;
  $('#drawerTitle').textContent = s ? 'Edit shoot' : 'Add shoot';
  $('#f-client').value = s?.client || '';
  $('#f-type').value = s?.type || '';
  $('#f-stage').value = s?.stage || 'Shoot';
  $('#f-shootDate').value = s?.shootDate || todayISO();
  $('#f-paidDate').value = s?.paidDate || '';
  $('#f-amount').value = s ? num(s.amount) : '';
  $('#f-toReceive').value = s ? num(s.toReceive) : '';
  $('#f-paid').checked = !!s?.paid;
  $('#f-settled').checked = !!s?.settled;
  $('#f-notes').value = s?.notes || '';
  $('#deleteShoot').hidden = !s;
  $('#drawer').hidden = false;
  $('#f-client').focus();
}
const closeDrawer = () => { $('#drawer').hidden = true; editingId = null; };

$('#form').addEventListener('submit', (e) => {
  e.preventDefault();
  const patch = {
    client: $('#f-client').value.trim(),
    type: $('#f-type').value.trim(),
    stage: $('#f-stage').value,
    shootDate: $('#f-shootDate').value,
    paidDate: $('#f-paidDate').value,
    amount: num($('#f-amount').value),
    toReceive: num($('#f-toReceive').value),
    paid: $('#f-paid').checked,
    settled: $('#f-settled').checked,
    notes: $('#f-notes').value.trim()
  };
  if (!patch.client) return $('#f-client').focus();
  if (patch.toReceive > 0 && !editingId) patch.settled = false;
  const id = editingId;
  commit(id ? 'Shoot updated' : 'Shoot added', () => {
    if (id) Object.assign(byId(id), patch);
    else data.shoots.push({ id: crypto.randomUUID(), ...patch });
  });
  closeDrawer();
});

$('#deleteShoot').addEventListener('click', () => {
  if (!editingId) return;
  const id = editingId;
  commit('Shoot deleted', () => { data.shoots = data.shoots.filter((s) => s.id !== id); });
  closeDrawer();
});

$('#f-toReceive').addEventListener('input', (e) => {
  if (num(e.target.value) > 0) $('#f-settled').checked = false;   // a new receivable is not settled yet
});

/* ---------------- pin lock ---------------- */
async function hashPin(pin) {
  try {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('spt:' + pin));
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
  } catch {
    return 'plain:' + pin;   // file:// has no crypto.subtle
  }
}

function lockApp() {
  if (!cfg.pinHash) return;
  $('#lock').hidden = false;
  $('#pinInput').value = '';
  $('#pinErr').textContent = '';
  $('#pinInput').focus();
}

async function unlockApp() {
  if ((await hashPin($('#pinInput').value.trim())) === cfg.pinHash) {
    $('#lock').hidden = true;
    if (cfg.token) {
      await syncNow();                                   // entering the PIN pulls the latest from GitHub
    } else {
      showBanner('Not paired — scan the code from your laptop to sync');
    }
    return;
  }
  $('#pinErr').textContent = 'Wrong PIN';
  $('#pinInput').value = '';
  const card = document.querySelector('.lock-card');
  card.classList.add('shake');
  setTimeout(() => card.classList.remove('shake'), 300);
}

$('#pinGo').addEventListener('click', unlockApp);
$('#pinInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') unlockApp(); });
$('#lockNow').addEventListener('click', lockApp);

/* ---------------- pairing ---------------- */
function pairLink() {
  const base = location.origin + location.pathname + '#p=' + cfg.token;
  const extra = (cfg.repo !== DEFAULT_REPO ? '&r=' + cfg.repo : '') + (cfg.file !== 'shoots.json' ? '&f=' + cfg.file : '');
  return base + extra;
}

function readPairHash() {
  if (!location.hash.startsWith('#p=')) return null;
  const params = new URLSearchParams(location.hash.slice(1));
  const token = params.get('p');
  return token ? { token, repo: params.get('r') || cfg.repo, file: params.get('f') || cfg.file } : null;
}

$('#showPair').addEventListener('click', () => {
  if (!cfg.token) {
    $('#settingsState').textContent = 'Add a token first — the phone needs it to read your repo.';
    return;
  }
  const link = pairLink();
  $('#pairState').textContent = '';
  try {
    QR.draw($('#pairCanvas'), link, 240);
    $('#pairCanvas').hidden = false;
    $('#pairLink').hidden = true;
  } catch (e) {
    // too long to encode: fall back to the link itself
    $('#pairCanvas').hidden = true;
    $('#pairLink').hidden = false;
    $('#pairLink').value = link;
    $('#pairState').textContent = 'Too long for a QR code: copy the link and open it on the phone.';
  }
  $('#pairDlg').showModal();
  $('#settingsDlg').close();
});

$('#copyPair').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(pairLink());
    $('#pairState').textContent = 'Link copied.';
  } catch {
    $('#pairState').textContent = 'Copy failed — long-press the link.';
  }
});
$('#restorePrev').addEventListener('click', () => {
  let prev = null;
  try { prev = JSON.parse(localStorage.getItem('spt.data.prev')); } catch {}
  if (!prev || !Array.isArray(prev.shoots)) {
    $('#settingsState').textContent = 'No earlier copy saved on this device yet.';
    return;
  }
  commit('Restored the previous copy', () => { data.shoots = prev.shoots; });
  $('#settingsState').textContent = 'Restored ' + prev.shoots.length + ' shoot(s) from before the last sync.';
});

$('#closePair').addEventListener('click', () => { $('#pairDlg').close(); $('#pairCanvas').getContext('2d').clearRect(0, 0, 9999, 9999); });

/* ---------------- events ---------------- */
$('#add').addEventListener('click', () => openDrawer(null));
$('#closeDrawer').addEventListener('click', closeDrawer);
$('#undo').addEventListener('click', undo);

$('#tabs').addEventListener('click', (e) => {
  const b = e.target.closest('[data-view]');
  if (!b) return;
  view = b.dataset.view;
  render();
});
$('#yearseg').addEventListener('click', (e) => {
  const b = e.target.closest('[data-year]');
  if (!b) return;
  year = b.dataset.year;
  render();
});
$('#search').addEventListener('input', (e) => { q = e.target.value; render(); });
$('#fStage').addEventListener('change', (e) => { fStage = e.target.value; render(); });
$('#fPay').addEventListener('change', (e) => { fPay = e.target.value; render(); });

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const s = byId(el.dataset.id);
  if (!s) return;
  if (el.dataset.act === 'edit') return openDrawer(s.id);
  if (el.dataset.act === 'paid') {
    const next = !s.paid;
    commit(next ? 'Marked paid' : 'Marked unpaid', () => {
      s.paid = next;
      if (next && !s.paidDate) s.paidDate = todayISO();
    });
  }
  if (el.dataset.act === 'settle') {
    const next = !s.settled;
    commit(next ? 'Receivable settled' : 'Receivable not settled', () => { s.settled = next; });
  }
  if (el.dataset.act === 'del') {
    if (!confirm(`Delete “${s.client || 'Untitled'}”? You can undo right after.`)) return;
    commit('Shoot deleted', () => { data.shoots = data.shoots.filter((x) => x.id !== s.id); });
  }
});

document.addEventListener('change', (e) => {
  const el = e.target.closest('[data-field]');
  if (!el) return;
  const s = byId(el.dataset.id);
  if (!s) return;
  const field = el.dataset.field;
  if (field === 'paid') {
    const next = el.value === 'paid';
    commit(next ? 'Marked paid' : 'Marked unpaid', () => {
      s.paid = next;
      if (next && !s.paidDate) s.paidDate = todayISO();
    });
  } else if (field === 'stage') {
    commit('Edit status updated', () => { s.stage = el.value; });
  } else if (field === 'amount' || field === 'toReceive') {
    const value = num(el.value);
    if (num(s[field]) === value) return;
    commit('Payment updated', () => {
      s[field] = value;
      if (field === 'toReceive' && value > 0) s.settled = false;
    });
  }
});

/* ----- drag and drop (pointer users; phones use the chips and selects) ----- */
document.addEventListener('dragstart', (e) => {
  const card = e.target.closest('.card');
  if (!card) return;
  e.dataTransfer.setData('text/plain', card.dataset.id);
  e.dataTransfer.effectAllowed = 'move';
  card.style.opacity = '.5';
});
document.addEventListener('dragend', (e) => {
  const card = e.target.closest('.card');
  if (card) card.style.opacity = '';
  document.querySelectorAll('.col.over').forEach((c) => c.classList.remove('over'));
});
document.addEventListener('dragover', (e) => {
  const col = e.target.closest('.col');
  if (!col) return;
  e.preventDefault();
  document.querySelectorAll('.col.over').forEach((c) => c !== col && c.classList.remove('over'));
  col.classList.add('over');
});
document.addEventListener('drop', (e) => {
  const col = e.target.closest('.col');
  if (!col) return;
  e.preventDefault();
  const id = e.dataTransfer.getData('text/plain');
  const s = byId(id);
  if (!s) return;
  const target = col.dataset.col;
  if (target === 'Unpaid') {
    if (s.paid) commit('Marked unpaid', () => { s.paid = false; });
  } else if (s.stage !== target || !s.paid) {
    commit('Moved to ' + target, () => { s.stage = target; s.paid = true; });
  }
  col.classList.remove('over');
});

/* ---------------- settings ---------------- */
$('#openSettings').addEventListener('click', () => {
  $('#s-repo').value = cfg.repo;
  $('#s-file').value = cfg.file;
  $('#s-token').value = cfg.token;
  $('#s-pin').value = '';
  $('#clearPin').hidden = !cfg.pinHash;
  $('#settingsState').textContent = cfg.token
    ? (cfg.syncedAt ? 'Connected. Last sync ' + new Date(cfg.syncedAt).toLocaleString('en-GB') : 'Connected. Nothing saved yet.')
    : 'No token: data stays in this browser only.';
  $('#settingsDlg').showModal();
});

$('#saveSettings').addEventListener('click', async () => {
  cfg.repo = $('#s-repo').value.trim() || DEFAULT_REPO;
  cfg.file = $('#s-file').value.trim() || 'shoots.json';
  cfg.token = $('#s-token').value.trim();
  const pin = $('#s-pin').value.trim();
  if (/^\d{4}$/.test(pin)) cfg.pinHash = await hashPin(pin);
  cfg.sha = null;
  saveCfg();
  $('#lockNow').hidden = !cfg.pinHash;
  $('#settingsState').textContent = 'Checking…';
  if (!cfg.token) {
    setSync('local', 'Local only');
    $('#settingsState').textContent = 'Saved in this browser only. Add a token to sync.';
    render();
    return;
  }
  try {
    await pull();
    await pushOnce();
    cfg.syncedAt = Date.now();
    saveCfg();
    setSync('saved', 'Connected');
    $('#settingsState').textContent = 'Connected. Data saved to ' + cfg.repo + '/' + cfg.file + '.';
    data.updatedAt = Date.now();
    saveLocal();
    render();
  } catch (e) {
    setSync('error', 'Not connected — open Settings');
    $('#settingsState').textContent = 'Failed: ' + e.message;
  }
});

$('#clearPin').addEventListener('click', () => {
  cfg.pinHash = '';
  saveCfg();
  $('#clearPin').hidden = true;
  $('#lockNow').hidden = true;
  $('#lock').hidden = true;
  $('#settingsState').textContent = 'PIN removed.';
});

$('#clearSettings').addEventListener('click', () => {
  cfg.token = '';
  cfg.sha = null;
  saveCfg();
  setSync('local', 'Local only');
  $('#s-token').value = '';
  $('#settingsState').textContent = 'Token forgotten. Data stays in this browser only.';
});

$('#sync').addEventListener('click', async () => {
  if (!cfg.token) return $('#openSettings').click();
  setSync('saving');
  try { await pushOnce(); cfg.syncedAt = Date.now(); saveCfg(); setSync('saved', 'Saved'); }
  catch (e) { setSync('error', e.message + ' — tap to retry'); }
});

/* ---------------- boot ---------------- */
loadLocal();
const paired = readPairHash();
if (paired) {
  cfg.token = paired.token;
  cfg.repo = paired.repo;
  cfg.file = paired.file;
  cfg.sha = null;
  saveCfg();
  history.replaceState(null, '', location.pathname + location.search);   // keep the token out of the address bar
}
if (cfg.pinHash) {
  $('#lock').hidden = false;
  $('#lockNow').hidden = false;
  $('#lockHint').textContent = cfg.token
    ? 'Your shoots load from GitHub as soon as you unlock.'
    : 'Not paired yet. Pair this device once from the laptop, then this PIN brings your shoots in.';
  $('#pinInput').focus();
}
render();
setSync(cfg.token ? 'saved' : 'local', cfg.token ? 'Connected' : 'Local only');
if (paired) showBanner('Paired with your laptop');

async function syncNow() {
  if (!cfg.token || !$('#lock').hidden) return;
  try {
    const changed = await pull();
    if (changed) render();
    setSync('saved', changed ? 'Updated from GitHub' : 'Synced');
  } catch (e) {
    setSync('error', e.message + ' — tap to retry');
  }
}

if (cfg.token) {
  pull()
    .then((changed) => { if (changed) render(); setSync('saved', 'Connected'); })
    .catch((e) => setSync('error', e.message + ' — open Settings'));
}

// ponytail: pull when the tab comes back into view rather than on a timer; enough for two devices that are not open at the same minute
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') syncNow(); });
window.addEventListener('online', syncNow);

// ponytail: hooks for the browser check, harmless in normal use
window.__spt = { get data() { return data; }, cfg, commit, render, pull, pushOnce, syncNow };
