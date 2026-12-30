/* 外部人員入場管理 PWA */
(() => {
  'use strict';
  const C = window.APP_CONFIG;
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const store = {
    get: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
    set: (k, v) => localStorage.setItem(k, JSON.stringify(v)),
  };
  const DEFAULT_TYPES = ['預期入場', '臨時入場'];
  const DEFAULT_PURPOSES = ['參訪', '工程施工', '設備維護', '送貨', '其他'];

  /* ---------- API ---------- */
  async function api(payload) {
    if (!C.API_URL || C.API_URL.includes('請貼上')) throw new Error('尚未設定 API_URL（config.js）');
    const res = await fetch(C.API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload),
      redirect: 'follow',
    });
    if (!res.ok) throw new Error('伺服器回應錯誤（' + res.status + '）');
    const data = await res.json();
    if (!data.ok) throw new Error(data.error || '操作失敗');
    return data;
  }

  /* ---------- UI helpers ---------- */
  let toastTimer;
  function toast(msg, err) {
    const t = $('#toast');
    t.textContent = msg; t.className = 'toast' + (err ? ' err' : ''); t.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.hidden = true), err ? 5000 : 3000);
  }
  function busy(el, on) { el.classList.toggle('loading', on); $$('button', el).forEach((b) => (b.disabled = on)); }

  function dialog(title, html) {
    return new Promise((resolve) => {
      const d = $('#dlg');
      $('#dlgTitle').textContent = title;
      $('#dlgBody').innerHTML = html;
      d.returnValue = '';
      d.onclose = () => {
        if (d.returnValue !== 'ok') return resolve(null);
        const out = {};
        $$('[name]', $('#dlgBody')).forEach((i) => (out[i.name] = i.value.trim()));
        resolve(out);
      };
      d.showModal();
      const first = $('input,textarea', $('#dlgBody')); if (first) first.focus();
    });
  }

  async function confirmDlg(msg) {
    const r = await dialog('請確認', `<p>${esc(msg).replace(/\n/g, '<br>')}</p>`);
    return r !== null;
  }
  // 顯示狀態：已還證=已離場、已發證未還證=已入場（在廠內），其餘用審核狀態
  function displayStatus(it) {
    if (it.returnedAt) return '已離場';
    if (it.issuedAt) return '已入場（在廠內）';
    return it.status;
  }

  /* ---------- Tabs ---------- */
  function showTab(name) {
    $$('.tab').forEach((s) => (s.hidden = s.id !== 'tab-' + name));
    $$('.tabbar button').forEach((b) => b.classList.toggle('on', b.dataset.tab === name));
    location.hash = name;
    if (name === 'safety' || name === 'guard') { const s = session(name); if (s) loadList(name); }
    if (name === 'status') renderMyApps();
  }
  $$('.tabbar button').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.tab)));

  /* ---------- Apply ---------- */
  const form = $('#applyForm');
  function fillSelect(sel, opts) { sel.innerHTML = opts.map((o) => `<option>${esc(o)}</option>`).join(''); }
  function initForm(types, purposes) {
    fillSelect(form.entryType, types); fillSelect(form.purpose, purposes);
  }
  function resetDefaults() {
    const now = new Date(Date.now() + 30 * 60000);
    form.entryDate.value = now.toLocaleDateString('sv-SE');
    form.entryTime.value = now.toTimeString().slice(0, 5);
    const last = store.get('lastApplicant', null);
    if (last) ['company', 'contactName', 'phone', 'guestEmail', 'internalContact'].forEach((k) => { if (!form[k].value) form[k].value = last[k] || ''; });
  }


  /* ---------- 簽名板 ---------- */
  const sigPad = $('#sigPad');
  let sigDirty = false;
  function sigInit() {
    if (!sigPad) return;
    const ctx = sigPad.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, sigPad.width, sigPad.height);
    ctx.strokeStyle = '#111'; ctx.lineWidth = 3; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    sigDirty = false;
  }
  if (sigPad) {
    sigInit();
    const ctx = sigPad.getContext('2d');
    let drawing = false, last = null;
    const pos = (e) => { const r = sigPad.getBoundingClientRect(); return { x: (e.clientX - r.left) * sigPad.width / r.width, y: (e.clientY - r.top) * sigPad.height / r.height }; };
    sigPad.addEventListener('pointerdown', (e) => { e.preventDefault(); sigPad.setPointerCapture(e.pointerId); drawing = true; last = pos(e); });
    sigPad.addEventListener('pointermove', (e) => { if (!drawing) return; const p = pos(e); ctx.beginPath(); ctx.moveTo(last.x, last.y); ctx.lineTo(p.x, p.y); ctx.stroke(); last = p; sigDirty = true; });
    ['pointerup', 'pointercancel'].forEach((ev) => sigPad.addEventListener(ev, () => { drawing = false; }));
    $('#sigClear').addEventListener('click', sigInit);
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(form));
    f.consent = form.consent.checked;
    f.headcount = Number(f.headcount);
    f.roster = (f.roster || '').split(/\n|、|,|，/).map((s) => s.trim()).filter(Boolean).join('\n');
    f.plate = (f.plate || '').replace(/\s+/g, '').toUpperCase();
    const missing = [];
    [['company', '廠商名稱'], ['contactName', '訪客姓名'], ['phone', '聯絡電話'], ['internalContact', '受訪單位／內部負責人'],
      ['entryDate', '進場日期'], ['entryTime', '進場時間'], ['roster', '入場人員姓名']].forEach(([k, n]) => { if (!f[k]) missing.push(n); });
    if (!(f.headcount >= 1)) missing.push('進場人數');
    if (f.guestEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.guestEmail)) missing.push('Email 格式');
    if (!f.consent) missing.push('勾選危害告知同意');
    if (!sigDirty) missing.push('施工人員簽名');
    if (missing.length) return toast('請確認：' + missing.join('、'), true);
    const names = f.roster.split('\n').length;
    if (names !== f.headcount && !(await confirmDlg(`進場人數填 ${f.headcount} 人，但姓名有 ${names} 位，仍要送出嗎？`))) return;

    store.set('lastApplicant', { company: f.company, contactName: f.contactName, phone: f.phone, guestEmail: f.guestEmail, internalContact: f.internalContact });
    const payload = { action: 'submit', ...f, signature: sigPad ? sigPad.toDataURL('image/png') : '' };
    busy(form, true);
    try {
      const r = await api(payload);
      onSubmitted(r.applicationId, f);
    } catch (err) {
      if (!navigator.onLine || err instanceof TypeError) {
        const box = store.get('outbox', []); box.push(payload); store.set('outbox', box);
        renderOutbox(); toast('目前無法連線，已暫存，連線後自動送出');
        form.reset(); resetDefaults(); sigInit();
      } else toast(err.message, true);
    } finally { busy(form, false); }
  });

  function onSubmitted(id, f) {
    const mine = store.get('myApps', []);
    mine.unshift({ id, company: f.company, date: f.entryDate + ' ' + f.entryTime, phone: f.phone });
    store.set('myApps', mine.slice(0, 30));
    $('#doneId').textContent = id || '（已送出）';
    form.hidden = true; $('#applyDone').hidden = false; window.scrollTo(0, 0);
  }
  $('#againBtn').addEventListener('click', () => {
    form.reset(); resetDefaults(); sigInit(); form.hidden = false; $('#applyDone').hidden = true;
  });

  async function flushOutbox() {
    let box = store.get('outbox', []);
    if (!box.length || !navigator.onLine) return renderOutbox();
    const left = [];
    for (const p of box) {
      try { const r = await api(p); onSubmittedQuiet(r.applicationId, p); }
      catch (err) { if (err instanceof TypeError) left.push(p); else toast('暫存申請送出失敗：' + err.message, true); }
    }
    store.set('outbox', left); renderOutbox();
    if (left.length < box.length) toast('暫存的申請已送出 ' + (box.length - left.length) + ' 筆');
  }
  function onSubmittedQuiet(id, f) {
    const mine = store.get('myApps', []);
    mine.unshift({ id, company: f.company, date: f.entryDate + ' ' + f.entryTime, phone: f.phone });
    store.set('myApps', mine.slice(0, 30));
  }
  function renderOutbox() {
    const n = store.get('outbox', []).length;
    $('#outbox').hidden = !n; $('#outbox').textContent = `有 ${n} 筆申請等待連線後送出`;
  }

  /* ---------- Status ---------- */
  $('#statusForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    await lookup(f.id.trim(), f.phone.trim());
  });
  async function lookup(id, phone) {
    const box = $('#statusResult');
    box.innerHTML = '<div class="card muted">查詢中…</div>';
    try {
      const { item: it } = await api({ action: 'status', id, phone });
      const ds = displayStatus(it);
      box.innerHTML = `<div class="item s-${esc(it.status)}"><div class="head"><span class="co">${esc(it.company)}</span>
        <span class="pill s-${esc(it.status)}">${esc(ds)}</span></div>
        <div class="meta">${esc(it.id)}｜預計 ${esc(it.entryDate)} ${esc(it.entryTime)}</div>
        ${it.rejectReason ? `<p class="warn">原因：${esc(it.rejectReason)}</p>` : ''}
        ${it.returnedAt ? `<p>證件已於 ${esc(it.returnedAt)} 歸還，已離場。</p>`
          : it.issuedAt ? `<p>已發證入場（證號 ${esc(it.badgeNo)}，${esc(it.issuedAt)}），離場時請至警衛室還證。</p>`
          : it.status === '准予入場' ? '<p>請於預計時間至警衛室報到，核對身分後換證入場。</p>' : ''}</div>`;
    } catch (err) { box.innerHTML = `<div class="card warn">${esc(err.message)}</div>`; }
  }
  function renderMyApps() {
    const mine = store.get('myApps', []);
    $('#myApps').hidden = !mine.length;
    $('#myAppsList').innerHTML = mine.map((m, i) =>
      `<li><a href="#" data-i="${i}">${esc(m.id)}</a>　${esc(m.company)}　${esc(m.date)}</li>`).join('');
  }
  $('#myAppsList').addEventListener('click', (e) => {
    const a = e.target.closest('a'); if (!a) return; e.preventDefault();
    const m = store.get('myApps', [])[a.dataset.i];
    $('#statusForm').id.value = m.id; $('#statusForm').phone.value = m.phone; lookup(m.id, m.phone);
  });

  /* ---------- Login (safety / guard) ---------- */
  const session = (role) => store.get('session-' + role, null);
  function setPanel(role) {
    const sec = $('#tab-' + role), s = session(role);
    $('.login', sec).hidden = !!s; $('.panel', sec).hidden = !s;
  }
  $$('.login').forEach((box) => {
    const role = box.dataset.role;
    $('.loginBtn', box).addEventListener('click', async () => {
      const pin = $('.pin', box).value.trim();
      const who = role === 'safety' ? $('.who', box).value.trim() : '警衛室';
      if (!pin) return toast('請輸入 PIN', true);
      if (!who) return toast('請選擇審核人姓名', true);
      busy(box, true);
      try {
        await api({ action: 'login', role, pin });
        store.set('session-' + role, { pin, who }); if (role === 'safety') store.set('lastReviewer', who); $('.pin', box).value = '';
        setPanel(role); loadList(role);
      } catch (err) { toast(err.message, true); } finally { busy(box, false); }
    });
  });
  $$('.logout').forEach((b) => b.addEventListener('click', () => {
    const role = b.closest('.tab').id.replace('tab-', '');
    localStorage.removeItem('session-' + role); cache[role] = []; setPanel(role);
  }));
  $$('.refresh').forEach((b) => b.addEventListener('click', () => loadList(b.closest('.tab').id.replace('tab-', ''))));
  $$('.search').forEach((i) => i.addEventListener('input', () => render(i.closest('.tab').id.replace('tab-', ''))));
  $$('.seg').forEach((seg) => seg.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    $$('button', seg).forEach((x) => x.classList.toggle('on', x === b));
    render(seg.closest('.tab').id.replace('tab-', ''));
  }));

  /* ---------- Lists ---------- */
  const cache = { safety: [], guard: [] };
  async function loadList(role) {
    const s = session(role); if (!s) return;
    const list = $(role === 'safety' ? '#safetyList' : '#guardList');
    list.innerHTML = '<div class="empty">載入中…</div>';
    try {
      const r = await api({ action: role === 'safety' ? 'list' : 'guardList', pin: s.pin });
      cache[role] = r.items; render(role);
    } catch (err) {
      list.innerHTML = `<div class="empty warn">${esc(err.message)}</div>`;
      if (/PIN/.test(err.message)) { localStorage.removeItem('session-' + role); setPanel(role); }
    }
  }
  const filterOf = (role) => $(`#${role}Filter .on`).dataset.f;
  function matches(it, q) {
    if (!q) return true;
    return [it.company, it.contactName, it.roster, it.plate, it.id, it.internalContact, it.phone].join(' ').toLowerCase().includes(q);
  }
  function render(role) {
    const sec = $('#tab-' + role), q = $('.search', sec).value.trim().toLowerCase(), f = filterOf(role);
    let items = cache[role].filter((it) => matches(it, q));
    if (role === 'safety') items = items.filter((it) => !f || it.status === f);
    else items = items.filter((it) => (f === 'wait' ? !it.issuedAt : f === 'in' ? it.issuedAt && !it.returnedAt : it.returnedAt));
    if (role === 'guard') items.sort((a, b) => (a.entryDate + a.entryTime).localeCompare(b.entryDate + b.entryTime));
    const list = $(role === 'safety' ? '#safetyList' : '#guardList');
    list.innerHTML = items.length ? items.map((it) => card(it, role)).join('') : '<div class="empty">沒有資料</div>';
  }
  function card(it, role) {
    const row = (k, v) => (v ? `<dt>${k}</dt><dd>${esc(v)}</dd>` : '');
    let acts = '';
    if (role === 'safety') {
      acts = it.status === '待審核'
        ? `<button class="ok" data-act="approve">准予入場</button><button class="no" data-act="reject">退件</button>`
        : it.status === '准予入場'
          ? `<button class="ghost" data-act="cancel">取消核准（退件）</button>`
          : `<button class="ghost" data-act="pending">改回待審核</button>`;
    } else {
      acts = !it.issuedAt ? `<button class="ok" data-act="issue">發${esc(it.badgeType)}</button>`
        : !it.returnedAt ? `<button class="primary" data-act="return">還證離場</button>` : '';
    }
    return `<div class="item s-${esc(it.status)}" data-id="${esc(it.id)}">
      <div class="head"><span class="co">${esc(it.company)}</span><span class="pill s-${esc(it.status)}">${esc(displayStatus(it))}</span></div>
      <div class="meta">${esc(it.entryDate)} ${esc(it.entryTime)}｜${esc(it.entryType)}｜${esc(it.purpose)}</div>
      <dl>
        ${row('申請編號', it.id.startsWith('ROW-') ? '' : it.id)}
        ${row('聯絡人', it.contactName + '　' + it.phone)}
        ${row('受訪單位', it.internalContact)}
        ${row('人數', it.headcount + ' 人')}
        ${row('人員', it.roster)}
        ${row('車牌', it.plate)}
        ${row('應發證件', it.badgeType)}
        ${role === 'safety' ? row('Email', it.guestEmail) + row('危害告知', it.consent) + (it.signatureUrl ? `<dt>簽名</dt><dd><a href="${esc(it.signatureUrl)}" target="_blank" rel="noopener">查看簽名圖</a></dd>` : row('簽名', '（無）')) : ''}
        ${row('審核', it.reviewer ? it.reviewer + '　' + it.reviewDate : '')}
        ${row('退件原因', it.rejectReason)}
        ${row('證號', it.badgeNo)}
        ${row('發證', it.issuedAt)}
        ${row('還證', it.returnedAt)}
        ${role === 'safety' ? row('系統備註', it.systemLog) : ''}
      </dl>
      <div class="acts">${acts}</div></div>`;
  }

  ['#safetyList', '#guardList'].forEach((sel) => $(sel).addEventListener('click', async (e) => {
    const b = e.target.closest('button[data-act]'); if (!b) return;
    const el = b.closest('.item'), id = el.dataset.id, act = b.dataset.act;
    const role = sel === '#safetyList' ? 'safety' : 'guard', s = session(role);
    const it = cache[role].find((x) => x.id === id);
    let payload;
    if (act === 'approve') {
      if (!(await confirmDlg(`核准「${it.company}」入場？\n系統會通知警衛室${it.guestEmail ? '與申請人' : ''}。`))) return;
      payload = { action: 'review', status: '准予入場' };
    } else if (act === 'reject' || act === 'cancel') {
      const r = await dialog(act === 'cancel' ? '取消核准（改為退件）' : '退件',
        `<label>退件原因 *<textarea name="reason" rows="3" required></textarea></label>`);
      if (!r) return; if (!r.reason) return toast('請填寫退件原因', true);
      payload = { action: 'review', status: '退件', reason: r.reason };
    } else if (act === 'pending') {
      if (!(await confirmDlg('改回「待審核」？'))) return;
      payload = { action: 'review', status: '待審核' };
    } else if (act === 'issue') {
      const r = await dialog(`發${it.badgeType}`, `<p class="muted">${esc(it.company)}｜${esc(it.roster)}</p>
        <label>${esc(it.badgeType)}證號 *<input name="badgeNo" inputmode="numeric" required></label>`);
      if (!r) return; if (!r.badgeNo) return toast('請輸入證號', true);
      payload = { action: 'issue', badgeNo: r.badgeNo };
    } else if (act === 'return') {
      if (!(await confirmDlg(`確認「${it.company}」證號 ${it.badgeNo} 已歸還？`))) return;
      payload = { action: 'return' };
    }
    busy(el, true);
    try {
      const r = await api({ ...payload, id, pin: s.pin, reviewer: s.who });
      const i = cache[role].findIndex((x) => x.id === id);
      if (r.item) cache[role][i] = r.item;
      toast(r.message || '已更新');
      render(role);
    } catch (err) { toast(err.message, true); busy(el, false); }
  }));

  /* ---------- Install / offline ---------- */
  let deferred;
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e; $('#installBtn').hidden = false; });
  $('#installBtn').addEventListener('click', async () => { if (!deferred) return; deferred.prompt(); await deferred.userChoice; deferred = null; $('#installBtn').hidden = true; });
  const net = () => { $('#offline').hidden = navigator.onLine; if (navigator.onLine) flushOutbox(); };
  window.addEventListener('online', net); window.addEventListener('offline', net);
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

  /* ---------- Boot ---------- */
  document.title = C.APP_TITLE; $('#brand').textContent = C.APP_TITLE; $('#company').textContent = C.COMPANY_NAME;
  $('#hazardList').innerHTML = C.HAZARD_NOTICE.map((t) => `<li>${esc(t)}</li>`).join('');
  initForm(DEFAULT_TYPES, DEFAULT_PURPOSES); resetDefaults();
  const lastReviewer = store.get('lastReviewer', '') || (session('safety') || {}).who || '';
  const whoSel = $('#tab-safety .who'); if (whoSel && [...whoSel.options].some((o) => o.value === lastReviewer)) whoSel.value = lastReviewer;
  setPanel('safety'); setPanel('guard'); renderOutbox(); net();
  fetch(C.API_URL + '?action=ping').then((r) => r.json()).then((d) => {
    if (d.ok && d.entryTypes) { const t = form.entryType.value, p = form.purpose.value; initForm(d.entryTypes, d.purposes); form.entryType.value = t; form.purpose.value = p; }
  }).catch(() => {});
  const start = location.hash.slice(1);
  showTab(['apply', 'status', 'safety', 'guard'].includes(start) ? start : 'apply');
})();
