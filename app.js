/* 外部人員入場管理 PWA */
(() => {
  'use strict';
  const C = window.APP_CONFIG;
  let toggleHazard = () => {};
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


  /* ---------- 作業許可表（勾到對應段落展開） ---------- */
  const PERMITS = {
    '高處作業須知': { title: '高處作業許可申請表', groups: [
      ['使用機具', ['電焊機','電鑽','砂輪機','吊車','施工架','移動梯','合梯']],
      ['作業危害', ['墜落','感電','物體飛落','倒塌、崩塌','火災、爆炸','被夾、被捲']],
      ['同時許可', ['無','動火','局限空間','停機上鎖','電氣（活電）','吊掛']],
      ['作業類別', ['屋頂、雨遮作業','高空工作車作業','施工架組拆作業','繩索作業','其他 2 公尺以上作業']],
      ['指定危險作業', ['不屬於','易踏穿屋頂','繩索作業','吊籠','50 公尺以上施工架組拆']],
    ], checks: ['開口、邊緣已設護欄、護蓋或安全網','工作台、施工架穩固，已設安全上下設備','易踏穿屋頂、天花板已設 30 公分以上踏板，下方設格柵或安全網','安全母索、錨錠點及捲揚式防墜器完好','人員佩戴安全帽及全身背負式安全帶（CNS 14253-1）','梯子完好、防滑；合梯有硬質繫材，不站立於頂板','高空工作車外伸撐座完全伸出，未超過積載荷重','下方已圍籬、警示並管制人員，工具及材料有防落措施','天候無強風、大雨；人員無酒醉或身體不適','監督人員在場，已完成危害告知'] },
    '電氣設備作業須知': { title: '零動力及設備上鎖許可申請單', groups: [
      ['能源種類（隔離及上鎖）', ['電能','氣壓','液壓','蒸氣、熱能','重力、彈簧等機械能','化學品、其他管線']],
    ], checks: ['已了解能源之型態、數量、危害性及控制方法','相關機械已停止運轉及送料','所有能源來源均已隔離、上鎖、掛牌','殘壓等儲存能量已釋放或有效控制，並防止機件落下','已測試設備無法啟動，且控制已恢復至關的位置','衝剪機械已使用安全擋塊、安全插梢或安全開關鎖匙','作業人員（含承攬商）已了解危害及上鎖掛牌規定'] },
    '吊掛與堆高機作業': { title: '吊掛作業申請及點檢表', groups: [
      ['機具型式', ['固定式起重機','移動式起重機','吊籠（須政府通報）','人字臂起重桿']],
    ], checks: ['起重機具、操作人員及吊掛人員均具有效合格證明','荷物重量已確認，未超過該作業半徑之額定荷重','鋼索、吊鏈、纖維帶、吊鉤等吊掛用具完好，防脫裝置有效','過捲預防、制動器、過負荷警報正常；遙控器方向鍵標示完整清晰','地盤穩固，外伸撐座完全伸出並固定，軟弱處已鋪設墊板','作業半徑已圍籬、警示並派員管制，吊掛物下方無人','指揮信號已統一，指派專人指揮','與架空電線保持安全距離，或已採絕緣、停電措施','荷物重心、吊點及捆紮已確認，已試吊確認無傾斜、鬆脫','天候無強風、大雨等危險；人員戴安全帽及穿安全鞋','承辦單位人員在場，已完成危害告知'] },
    '動火作業須知': { title: '動火作業申請及點檢表', groups: [
      ['動火種類', ['電焊','氬焊','氧乙炔','熔斷、切割','研磨','明火加熱']],
      ['同時許可', ['無','局限空間','高處','停機上鎖','電氣（活電）','吊掛']],
    ], checks: ['動火半徑 12 公尺內無可燃物；無法移除者已用防火毯等遮蔽','動火地點附近已備妥有效滅火器，監火人員在場','電焊機電纜無破損、接地良好，已設自動電擊防止裝置及漏電斷路器','氣體鋼瓶直立固定，管線無洩漏，已裝防止逆火裝置','作業人員使用防護面罩、眼鏡、手套等適當防護具','已設置警戒標示及管制區；2 公尺以上作業已有防墜措施','火花可能掉落之開口、縫隙及下方樓層已防護','相關設備之動力源、電源已切斷、上鎖及掛牌','相關管線閥件已關斷、盲封並掛標示','容器、管線、油桶內之危險物、油類、粉塵已清除、洩壓及通風','作業區通風良好，附近無易燃液體、氣體作業','火警探測器已採防誤動作措施，並安排替代監視'] },
    '局限/缺氧作業': { title: '局限空間作業進入許可證', groups: [
      ['作業場所可能之危害', ['缺氧、中毒','感電','塌陷','被夾、被捲','火災、爆炸','高溫、低溫','照明不足','墜落','物體飛落']],
      ['能源隔離措施', ['導管已隔絕並設盲板','電源已關閉、上鎖、掛牌','高溫、低溫系統已隔絕','附屬設備已隔絕','殘壓已釋放']],
      ['防護、救援設備及其他安全措施', ['空氣呼吸器','全身背負式安全帶','救生索','機械吊升救援設備','通訊設備','防護衣','人員活動偵測裝置','警報系統堪用','持續通風','同時動火，已取得動火許可','作業及監視人員已接受防護、救援設備使用及緊急救援訓練']],
    ], checks: [] },
  };
  function permitPanel(section) {
    const p = PERMITS[section]; if (!p) return '';
    const groups = p.groups.map(([g, items]) => `<fieldset class="checks"><legend>${esc(g)}</legend><div class="checkgrid">${items.map((i) => `<label class="check"><input type="checkbox" data-permit="${esc(section)}" data-group="${esc(g)}" value="${esc(i)}"> ${esc(i)}</label>`).join('')}</div></fieldset>`).join('');
    const checks = p.checks.length ? `<fieldset class="checks"><legend>作業前安全點檢（合格 V／不合格 X／不適用 N/A）</legend>${p.checks.map((c, idx) => `<label>${idx + 1}. ${esc(c)}<select data-permit-check="${esc(section)}" data-item="${esc(c)}"><option value="">未填</option><option>V</option><option>X</option><option>N/A</option></select></label>`).join('')}</fieldset>` : '';
    return `<div class="permit" data-permit-panel="${esc(section)}" hidden><h4>${esc(p.title)}</h4>${groups}${checks}</div>`;
  }
  function initPermits() { $$('input[name="noticeSection"]', form).forEach((cb) => {
    const panelHtml = permitPanel(cb.value);
    if (!panelHtml) return;
    cb.closest('fieldset').insertAdjacentHTML('afterend', panelHtml);
    cb.addEventListener('change', () => { $(`[data-permit-panel="${cb.value}"]`, form).hidden = !cb.checked; });
  }); }
  function collectPermits() {
    const out = {};
    $$('input[data-permit]:checked', form).forEach((i) => { (out[i.dataset.permit] = out[i.dataset.permit] || {})[i.dataset.group] = [...((out[i.dataset.permit] || {})[i.dataset.group] || []), i.value]; });
    $$('select[data-permit-check]', form).forEach((s) => { if (s.value) { const k = s.dataset.permitCheck; (out[k] = out[k] || {}).點檢 = [...((out[k] || {}).點檢 || []), s.dataset.item + '=' + s.value]; } });
    const active = new Set($$('input[name="noticeSection"]:checked', form).map((i) => i.value));
    Object.keys(out).forEach((k) => { if (!active.has(k)) delete out[k]; });
    return JSON.stringify(out);
  }

  /* ---------- 附表05 風險評估（必填） ---------- */
  const DANGER = ['無','易踏穿屋頂','繩索作業','吊籠','局限空間清理或維修','營建用升降機組裝、維修','塔式起重機升高、拆卸','人字臂起重桿組拆','施工架 50 公尺以上組拆','模板支撐 7 公尺以上且 100 平方公尺以上灌漿','開挖 18 公尺以上且 500 平方公尺以上及擋土支撐組拆'];
  $('#dangerChecks').innerHTML = DANGER.map((d) => `<label class="check"><input type="checkbox" name="dangerWork" value="${esc(d)}"> ${esc(d)}</label>`).join('');
  let riskRowCount = 0;
  function addRiskRow() {
    riskRowCount += 1;
    const n = riskRowCount;
    $('#riskRows').insertAdjacentHTML('beforeend', `<fieldset class="checks risk-row"><legend>評估列 ${n}</legend>
      <label>① 作業步驟 *<input data-r="step" maxlength="200"></label>
      <label>② 危害與可能後果 *<input data-r="hazard" maxlength="200"></label>
      <label>③ 必要的防護措施 *<input data-r="measure" maxlength="300"></label>
      <div class="grid2">
        <label>③ 現況<select data-r="status"><option value="">請選擇</option><option>全部</option><option>部分</option><option>未做</option><option>不適用</option></select></label>
        <label>嚴重度<select data-r="severity"><option value="">請選擇</option><option>3</option><option>2</option><option>1</option></select></label>
        <label>可能性<select data-r="likelihood"><option value="">請選擇</option><option>1</option><option>2</option><option>3</option></select></label>
        <label>④ 風險（自動）<input data-r="risk" readonly></label>
      </div>
      <label>⑤ 要補強的措施（不適用請寫原因）<input data-r="improve" maxlength="300"></label>
      <div class="grid2">
        <label>負責人<input data-r="owner" maxlength="50"></label>
        <label>補強後現況<select data-r="afterStatus"><option value="">請選擇</option><option>全部</option><option>部分</option><option>未做</option></select></label>
        <label>⑥ 殘餘風險／動工前確認<select data-r="residual"><option value="">請選擇</option><option>高</option><option>中</option><option>低</option><option>已到位</option></select></label>
      </div></fieldset>`);
    const row = $('#riskRows').lastElementChild;
    const calc = () => { const s = Number($('[data-r="severity"]', row).value), l = Number($('[data-r="likelihood"]', row).value); $('[data-r="risk"]', row).value = s && l ? String(s * l) + (s * l >= 6 ? '（高）' : s * l >= 3 ? '（中）' : '（低）') : ''; };
    $$('select', row).forEach((s) => s.addEventListener('change', calc));
  }
  addRiskRow();
  $('#riskAdd').addEventListener('click', addRiskRow);
  form.riskDate.value = new Date().toLocaleDateString('sv-SE');
  function collectRisk() {
    const rows = $$('.risk-row', form).map((row) => { const o = {}; $$('[data-r]', row).forEach((i) => { o[i.dataset.r] = i.value.trim(); }); return o; }).filter((r) => r.step || r.hazard);
    return { category: (form.riskCategory && form.riskCategory.value) || '', jointWork: form.jointWork.value, riskDate: form.riskDate.value,
      workContent: form.workContent.value.trim(), parallelWork: form.parallelWork.value.trim(),
      dangerWork: $$('input[name="dangerWork"]:checked', form).map((i) => i.value), govReportNo: form.govReportNo.value.trim(),
      rows, result: (form.riskResult && form.riskResult.value) || '', supervisor: form.riskSupervisor.value.trim() };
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
    const hazardExempt = ['參訪', '其他'].includes(f.purpose);
    if (!hazardExempt && !f.consent) missing.push('勾選危害告知同意');
    if (!form.privacyConsent.checked) missing.push('勾選個資告知同意');
    if (!hazardExempt && !sigDirty) missing.push('施工人員簽名');
    if (!hazardExempt && !f.projectName) missing.push('工程名稱');
    if (!hazardExempt && !f.workLocation) missing.push('施工地點');
    const hazards = $$('input[name="hazard"]:checked', form).map((i) => i.value);
    if (f.hazardOther) hazards.push('其他:' + f.hazardOther);
    if (!hazardExempt && !hazards.length) missing.push('潛在危害勾選');
    const noticeSections = $$('input[name="noticeSection"]:checked', form).map((i) => i.value);
    if (!hazardExempt && !noticeSections.length) missing.push('注意事項勾選');
    const risk = collectRisk();
    if (!hazardExempt && !risk.category) missing.push('附表05評估類別');
    if (!hazardExempt && !risk.workContent) missing.push('附表05作業內容');
    if (!hazardExempt && (!risk.rows.length || risk.rows.some((r) => !r.step || !r.hazard || !r.measure || !r.severity || !r.likelihood))) missing.push('附表05評估列（步驟/危害/防護/嚴重度/可能性）');
    if (!hazardExempt && !risk.result) missing.push('附表05評估結果');
    if (missing.length) return toast('請確認：' + missing.join('、'), true);
    const names = f.roster.split('\n').length;
    if (names !== f.headcount && !(await confirmDlg(`進場人數填 ${f.headcount} 人，但姓名有 ${names} 位，仍要送出嗎？`))) return;

    store.set('lastApplicant', { company: f.company, contactName: f.contactName, phone: f.phone, guestEmail: f.guestEmail, internalContact: f.internalContact });
    const payload = hazardExempt ? { action: 'submit', ...f, consent: true, projectName: '', workLocation: '', hazards: '', noticeSections: '', permitData: '{}', riskData: '', signature: '', privacyConsent: true } : { action: 'submit', ...f, hazards: hazards.join('、'), noticeSections: noticeSections.join('、'), permitData: collectPermits(), riskData: JSON.stringify(risk), signature: sigPad ? sigPad.toDataURL('image/png') : '', privacyConsent: true };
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
      const who = $('.who', box).value.trim();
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
        ${role === 'safety' ? row('Email', it.guestEmail) + row('危害告知', it.consent) + row('工程/地點', [it.projectName, it.workLocation].filter(Boolean).join(' / ')) + row('潛在危害', it.hazards) + row('注意事項', it.noticeSections) + (it.signatureUrl ? `<dt>簽名</dt><dd><a href="${esc(it.signatureUrl)}" target="_blank" rel="noopener">查看簽名圖</a></dd>` : row('簽名', '（無）')) : ''}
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
      const r = await api({ ...payload, id, pin: s.pin, reviewer: s.who, guardName: role === 'guard' ? s.who : '' });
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
  const HAZARDS = ['墜落、滾落','感電','崩(倒)塌','物料掉落','跌倒','衝撞、被撞','夾、捲、切、割、擦傷','火災','爆炸','缺氧','交通事故','中毒','感染','物體破裂','粉塵危害','踩踏','異常氣壓','與高低溫之接觸','與危害物之接觸','輻射曝露及污染'];
  $('#hazardChecks').innerHTML = HAZARDS.map((h) => `<label class="check"><input type="checkbox" name="hazard" value="${esc(h)}"> ${esc(h)}</label>`).join('');
  // 注意事項依段落分組，每段加勾選框
  const sections = []; let cur = null;
  C.HAZARD_NOTICE.forEach((t) => {
    if (/^(一般作業須知|高處作業須知|電氣設備作業須知|吊掛與堆高機作業|動火作業須知|局限\/缺氧作業|其他注意事項)/.test(t)) { cur = { title: t.replace(/[:：]$/, ''), lines: [] }; sections.push(cur); }
    else if (cur) cur.lines.push(t);
  });
  $('#hazardList').innerHTML = sections.map((s) => `<fieldset class="checks"><legend><label class="check"><input type="checkbox" name="noticeSection" value="${esc(s.title)}"> ${esc(s.title)}</label></legend><ol>${s.lines.map((l) => `<li>${esc(l.replace(/^\d+\.\s*/, ''))}</li>`).join('')}</ol></fieldset>`).join('');
  form.noticeDate.value = new Date().toLocaleDateString('sv-SE'); initPermits();
    toggleHazard = () => { $('#hazardBox').hidden = ['參訪', '其他'].includes(form.purpose.value); };
    form.purpose.addEventListener('change', toggleHazard); toggleHazard();
  initForm(DEFAULT_TYPES, DEFAULT_PURPOSES); resetDefaults(); toggleHazard();
  const lastReviewer = store.get('lastReviewer', '') || (session('safety') || {}).who || '';
  const whoSel = $('#tab-safety .who'); if (whoSel && [...whoSel.options].some((o) => o.value === lastReviewer)) whoSel.value = lastReviewer;
  const safetySession = session('safety');
  if (safetySession && whoSel && ![...whoSel.options].some((o) => o.value === String(safetySession.who || '').replace(/[\s　]/g, ''))) { localStorage.removeItem('session-safety'); toast('審核人姓名格式已更新，請重新登入選擇審核人', true); }
  else if (safetySession) { safetySession.who = String(safetySession.who || '').replace(/[\s　]/g, ''); store.set('session-safety', safetySession); }
  const guardSession = session('guard'); const guardSel = $('#tab-guard .who');
  if (guardSession && guardSel && ![...guardSel.options].some((o) => o.value === String(guardSession.who || '').replace(/[\s　]/g, ''))) { localStorage.removeItem('session-guard'); toast('警衛審核人已更新，請重新登入選擇姓名', true); }
  setPanel('safety'); setPanel('guard'); renderOutbox(); net();
  fetch(C.API_URL + '?action=ping').then((r) => r.json()).then((d) => {
    if (d.ok && d.entryTypes) { const t = form.entryType.value, p = form.purpose.value; initForm(d.entryTypes, d.purposes); form.entryType.value = t; form.purpose.value = p; toggleHazard(); }
  }).catch(() => {});
  const start = location.hash.slice(1);
  showTab(['apply', 'status', 'safety', 'guard'].includes(start) ? start : 'apply');
})();
