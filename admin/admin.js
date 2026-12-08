// 출장 여비 — 담당자 화면: 출장 만들기(명단 붙여넣기·지난 출장 복사), 제출 현황·처리, 직원 명단, 유류대
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm';
import { SUPABASE_URL, SUPABASE_KEY } from '../app/config.js';

const sb = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: true, storageKey: 'trip-auth' } });   // 직원 앱과 같은 로그인
const FN = SUPABASE_URL + '/functions/v1/api';
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const won = n => (Math.round(Number(n) || 0)).toLocaleString('ko-KR');
const WD = '일월화수목금토';
const md = d => { const [y, m, dd] = String(d).split('-').map(Number); return `${m}/${dd}(${WD[new Date(y, m - 1, dd).getDay()]})`; };
const days = (s, e) => { const out = []; if (!s || !e || s > e) return out; for (let d = new Date(s + 'T00:00:00Z'); d <= new Date(e + 'T00:00:00Z') && out.length < 31; d.setUTCDate(d.getUTCDate() + 1)) out.push(d.toISOString().slice(0, 10)); return out; };
const addDays = (d, n) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const today = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
const toast = m => { const t = $('toast'); t.textContent = m; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => { t.hidden = true; }, 2800); };

async function api(action, body = {}) {
  const { data } = await sb.auth.getSession();
  const res = await fetch(FN, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: SUPABASE_KEY,
    ...(data.session ? { Authorization: 'Bearer ' + data.session.access_token } : {}) }, body: JSON.stringify({ action, ...body }) });
  const j = await res.json().catch(() => ({ error: '서버 응답을 읽지 못했습니다.' }));
  if (!res.ok || j.error) throw new Error(j.error || '서버 오류 ' + res.status);
  return j;
}
const run = async (fn, okMsg) => { try { const r = await fn(); if (okMsg) toast(okMsg); return r; } catch (e) { toast(e.message); return null; } };

const S = { tab: 'trips', me: null, branches: [], emps: [], trips: [], sel: null, detail: null, form: null, staffQ: '' };
const STATUS = { 제출: 'b-sub', 보완요청: 'b-bad', 확인완료: 'b-ok', 마감: 'b-ok' };

// ── 명단 붙여넣기 → 직원 맞추기 ──
const TITLES = /(지부장|지회장|위원장|부위원장|사무국장|사무처장|국장|부장|차장|과장|대리|주임|대의원|조합원|님)$/;
function matchPaste(text) {
  const seen = new Set(), out = [];
  String(text || '').split(/[\n,，;·\t]+/).map(x => x.trim()).filter(Boolean).forEach(raw => {
    const hint = (raw.match(/[(（]([^)）]+)[)）]/) || [])[1] || '';
    let key = raw.replace(/[(（][^)）]*[)）]/g, '').replace(/\s+/g, ' ').trim();
    const parts = key.split(' ');
    const byNo = parts.find(p => /^[A-Za-z]?\d{4,}$/.test(p));
    if (parts.length > 1 && TITLES.test(parts[parts.length - 1])) key = parts.slice(0, -1).join(' ');
    key = key.replace(TITLES, '').trim();
    let hits;
    if (byNo) { hits = S.emps.filter(e => e.emp_no === byNo); key = byNo; }
    else {
      const nm = key.replace(/\s/g, '');
      hits = S.emps.filter(e => e.active && e.name === nm);
      if (!hits.length && parts.length > 1) { const p0 = parts[0]; hits = S.emps.filter(e => e.active && e.name === p0); if (hits.length) key = p0; }
      if (hint && hits.length > 1) { const h = hits.filter(e => String(e.branch || '').includes(hint)); if (h.length) hits = h; }
    }
    const id = key + '|' + hint; if (!key || seen.has(id)) return; seen.add(id);
    out.push({ raw, key, hits, pick: hits.length === 1 ? hits[0].emp_no : '' });
  });
  return out;
}
const matchHtml = (list, where) => {
  if (!list.length) return '';
  const ok = list.filter(x => x.pick).length, amb = list.filter(x => x.hits.length > 1 && !x.pick).length, miss = list.filter(x => !x.hits.length).length;
  return `<div class="k">맞춘 사람 <b>${ok}</b>명${amb ? ` · 같은 이름 <b>${amb}</b>건(골라 주세요)` : ''}${miss ? ` · 명단에 없음 <b>${miss}</b>건` : ''}</div>
    <ul class="mlist">${list.map((x, i) => !x.hits.length ? `<li class="miss">${esc(x.raw)} <span class="r k">직원 명단에 없음</span></li>`
      : x.hits.length > 1 ? `<li class="${x.pick ? '' : 'amb'}">${esc(x.key)} <select class="r" data-pick="${where}" data-i="${i}"><option value="">누구인가요?</option>${x.hits.map(h => `<option value="${esc(h.emp_no)}" ${x.pick === h.emp_no ? 'selected' : ''}>${esc(h.branch || '소속 없음')} · ${esc(h.emp_no)}</option>`).join('')}</select></li>`
      : `<li><b>${esc(x.hits[0].name)}</b> <span class="k">${esc(x.hits[0].branch || '소속 없음')} · ${esc(x.hits[0].emp_no)}</span><button type="button" class="lk2 bad r" data-unpick="${where}" data-i="${i}">빼기</button></li>`).join('')}</ul>`;
};

// ══ 출장 탭 ══
function newForm(from) {
  const s = today();
  return { purpose: from?.purpose || '', destination: from?.destination || '진주본사', start: from ? '' : s, end: from ? '' : s, lodging: from?.lodging || '없음',
    mealMode: 'all', mealAll: '', mealDays: {}, deadline: '', paste: '', match: [], copyFrom: from?.id || '' };
}
function tripsTab() {
  const f = S.form || (S.form = newForm());
  const dl = days(f.start, f.end);
  const purposes = [...new Set(S.trips.map(t => t.purpose))];
  const name = f.purpose && f.start ? `${f.purpose}(${md(f.start).replace(/\(.\)/, '').replace('/', '.')}${f.end && f.end !== f.start ? '~' + md(f.end).replace(/\(.\)/, '').replace('/', '.') : ''})` : '';
  return `<div class="grid">
  <section class="panel" aria-label="출장 만들기"><h2>출장 만들기</h2>
    <div class="acts"><select class="in" id="copySel" style="flex:1"><option value="">지난 출장 복사 (대상자·식수까지)</option>${S.trips.slice(0, 40).map(t => `<option value="${t.id}" ${f.copyFrom === t.id ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select></div>
    <label class="field"><span>출장 목적</span><input class="in" id="f_purpose" list="purposes" value="${esc(f.purpose)}" placeholder="예: 임단협 교섭 역량강화 워크숍"></label>
    <datalist id="purposes">${purposes.map(p => `<option value="${esc(p)}">`).join('')}</datalist>
    <div class="row2"><label class="field"><span>출장지 (기본 도착지)</span><input class="in" id="f_destination" list="dests" value="${esc(f.destination)}"></label>
      <label class="field"><span>숙박</span><select class="in" id="f_lodging">${['없음', '조합 제공', '개인 부담'].map(x => `<option ${f.lodging === x ? 'selected' : ''}>${x}</option>`).join('')}</select></label></div>
    <datalist id="dests">${S.branches.map(b => `<option value="${esc(b.name)}">`).join('')}</datalist>
    <div class="row2"><label class="field"><span>시작일</span><input class="in" type="date" id="f_start" value="${esc(f.start)}"></label>
      <label class="field"><span>종료일</span><input class="in" type="date" id="f_end" value="${esc(f.end)}" min="${esc(f.start)}"></label></div>
    <div class="field"><span>식수 (담당자가 정함 · 직원은 다르면 사유를 적고 고침)</span>
      <div class="acts"><label><input type="radio" name="mm" value="all" ${f.mealMode === 'all' ? 'checked' : ''}> 날마다 같게</label><label><input type="radio" name="mm" value="day" ${f.mealMode === 'day' ? 'checked' : ''}> 날짜별로</label><label><input type="radio" name="mm" value="none" ${f.mealMode === 'none' ? 'checked' : ''}> 정하지 않음 (직원이 입력)</label></div>
      ${f.mealMode === 'all' ? `<select class="in" id="f_mealAll" style="max-width:160px"><option value="">고르세요</option>${[0, 1, 2, 3].map(n => `<option value="${n}" ${String(f.mealAll) === String(n) ? 'selected' : ''}>하루 ${n}끼</option>`).join('')}</select>` : ''}
      ${f.mealMode === 'day' ? `<div class="days">${dl.map(d => `<label>${md(d)}<select data-mday="${d}"><option value="">-</option>${[0, 1, 2, 3].map(n => `<option ${String(f.mealDays[d]) === String(n) ? 'selected' : ''}>${n}</option>`).join('')}</select></label>`).join('')}</div>` : ''}</div>
    <label class="field"><span>청구 마감일 (비우면 종료일 + 7일로 안내)</span><input class="in" type="date" id="f_deadline" value="${esc(f.deadline)}" style="max-width:200px"></label>
    <label class="field"><span>대상자 — 공문·메신저의 참석자 명단을 그대로 붙여넣으세요 (이름 또는 사번, 줄바꿈·쉼표 모두 돼요)</span>
      <textarea class="in" id="f_paste" placeholder="홍길동, 김영희 지부장, 20190455&#10;이민수(세종)">${esc(f.paste)}</textarea></label>
    <div id="matchBox">${matchHtml(f.match, 'form')}</div>
    ${name ? `<div class="note ok">출장명: <b>${esc(name)}</b> (같은 이름이 있으면 뒤에 번호)</div>` : ''}
    <button type="button" class="btn" id="mkTrip">출장 만들기</button>
  </section>
  <section class="panel" aria-label="출장 목록"><h2>출장 목록</h2>
    <div class="scroll"><table><tr><th>출장</th><th>기간</th><th class="n">대상</th><th>제출 현황</th></tr>
      ${S.trips.map(t => { const c = t.counts || {}; const sub = Object.values(c).reduce((a, b) => a + b, 0);
        return `<tr class="trow ${S.sel === t.id ? 'sel' : ''}" data-trip="${t.id}" tabindex="0"><td><b>${esc(t.purpose)}</b><br><span class="k">${esc(t.destination)}${t.closed ? ' · 마감' : ''}</span></td>
          <td>${md(t.start_date)}${t.end_date !== t.start_date ? '~' + md(t.end_date) : ''}</td><td class="n">${t.members}</td>
          <td>${sub}/${t.members} 제출${c['보완요청'] ? ` <span class="badge b-bad">보완 ${c['보완요청']}</span>` : ''}${c['제출'] ? ` <span class="badge b-sub">확인 대기 ${c['제출']}</span>` : ''}</td></tr>`; }).join('') || '<tr><td colspan="4" class="k">아직 출장이 없어요.</td></tr>'}
    </table></div>
  </section></div>
  ${S.detail ? detailHtml() : ''}`;
}
function detailHtml() {
  const { trip: t, people } = S.detail;
  const n = people.length, st = k => people.filter(p => (p.claim?.status || '미제출') === k).length;
  const c = { 확인완료: st('확인완료') + st('마감'), 보완요청: st('보완요청'), 제출: st('제출'), 미제출: st('미제출') };
  const pc = k => n ? (c[k] / n * 100) + '%' : '0';
  const dl = t.deadline || addDays(t.end_date, 7);
  const total = people.reduce((a, p) => a + (p.claim?.totals?.total || 0), 0);
  return `<section class="panel" id="detail" aria-label="제출 현황"><h2>제출 현황 · ${esc(t.name)}</h2>
    <div class="k">${md(t.start_date)}${t.end_date !== t.start_date ? ' ~ ' + md(t.end_date) : ''} · ${esc(t.destination)} · 숙박 ${esc(t.lodging)} · 식수 ${(t.trip_meals || []).map(m => (m.day ? md(m.day) + ' ' : '') + m.meals + '끼').join(', ') || '정하지 않음'} · 마감 ${md(dl)}${t.closed ? ' · <b>마감됨</b>' : ''}</div>
    <div class="prog" aria-hidden="true"><i style="width:${pc('확인완료')};background:var(--ok)"></i><i style="width:${pc('보완요청')};background:var(--bad)"></i><i style="width:${pc('제출')};background:var(--navy)"></i></div>
    <div class="legend"><span style="--c:var(--ok)">확인완료 ${c.확인완료}</span><span style="--c:var(--bad)">보완요청 ${c.보완요청}</span><span style="--c:var(--navy)">확인 대기 ${c.제출}</span><span style="--c:var(--line)">미제출 ${c.미제출}</span><span>청구 합계 ${won(total)}원</span></div>
    <div class="acts">
      ${c.제출 ? `<button type="button" class="btn sm" id="okAll">확인 대기 ${c.제출}건 모두 확인완료</button>` : ''}
      ${c.미제출 ? `<button type="button" class="btn line sm" id="copyMissing">미제출 ${c.미제출}명 이름 복사</button>` : ''}
      <button type="button" class="btn line sm" id="csv">입금 목록 내려받기 (CSV)</button>
      <button type="button" class="btn line sm" id="addMem">대상자 더하기</button>
      <button type="button" class="btn line sm" id="editTrip">마감일 바꾸기</button>
      ${t.closed ? '<button type="button" class="btn ghost sm" id="reopen">마감 풀기</button>' : '<button type="button" class="btn ghost sm" id="close">출장 마감</button>'}
      ${people.every(p => !p.claim) ? '<button type="button" class="btn ghost sm" id="delTrip">출장 지우기</button>' : ''}
    </div>
    <div class="scroll"><table><tr><th>이름</th><th>소속</th><th class="n">청구액</th><th>상태</th><th>처리</th></tr>
      ${people.map(p => { const cl = p.claim;
        return `<tr><td><b>${esc(p.name)}</b><br><span class="k">${esc(p.emp_no)}${p.activated ? '' : ' · 앱 미가입'}</span></td>
          <td>${esc(cl?.branch || p.branch || '-')}${cl && cl.branch_registered && cl.branch !== cl.branch_registered ? ' <span class="badge b-due">소속 변경</span>' : ''}</td>
          <td class="n">${cl ? won(cl.totals?.total) + '원' : '-'}</td>
          <td>${cl ? `<span class="badge ${STATUS[cl.status]}">${esc(cl.status)}</span>${cl.status === '보완요청' ? `<br><span class="k">${esc(cl.fix_memo)}</span>` : ''}${cl.meal_changes ? `<br><span class="k">식수 변경: ${esc(cl.meal_changes)}</span>` : ''}` : '<span class="badge b-mute">미제출</span>'}</td>
          <td><div class="acts">${cl ? `<button type="button" class="lk2" data-pdf="${cl.id}">PDF</button>
            ${cl.status === '제출' ? `<button type="button" class="lk2" data-ok="${cl.id}">확인완료</button>` : ''}
            ${['제출', '확인완료'].includes(cl.status) && !t.closed ? `<button type="button" class="lk2 bad" data-fix="${cl.id}" data-name="${esc(p.name)}">보완요청</button>` : ''}
            ${['보완요청', '확인완료'].includes(cl.status) && !t.closed ? `<button type="button" class="lk2" data-undo="${cl.id}">제출로 되돌리기</button>` : ''}
            <button type="button" class="lk2" data-remake="${cl.id}">PDF 다시 만들기</button>`
            : `<button type="button" class="lk2 bad" data-rm="${esc(p.emp_no)}" data-name="${esc(p.name)}">대상자에서 빼기</button>`}</div></td></tr>`; }).join('')}
    </table></div></section>`;
}

// ══ 직원 탭 ══
function staffTab() {
  const q = S.staffQ.trim();
  const list = S.emps.filter(e => !q || e.name.includes(q) || e.emp_no.includes(q) || String(e.branch || '').includes(q));
  return `<div class="grid">
  <section class="panel"><h2>직원 명단 붙여넣기</h2>
    <p class="k" style="margin:0">엑셀에서 <b>사번 · 이름 · 소속</b> 세 칸을 복사해 붙여넣으세요 (소속은 없어도 돼요). 이미 있는 사번은 이름·소속을 새로 고쳐요.</p>
    <textarea class="in" id="impText" placeholder="20231234	홍길동	대전지사"></textarea>
    <button type="button" class="btn" id="imp">명단 저장</button>
    <div id="impResult"></div>
  </section>
  <section class="panel"><h2>직원 ${S.emps.length}명</h2>
    <input class="in" id="staffQ" placeholder="이름·사번·소속으로 찾기" value="${esc(S.staffQ)}">
    <div class="scroll"><table><tr><th>사번</th><th>이름</th><th>소속</th><th>앱</th><th></th></tr>
      ${list.slice(0, 300).map(e => `<tr><td>${esc(e.emp_no)}</td><td>${esc(e.name)}${e.is_admin ? ' <span class="badge b-sub">담당자</span>' : ''}${e.active ? '' : ' <span class="badge b-mute">퇴직·제외</span>'}</td><td>${esc(e.branch || '-')}</td>
        <td>${e.auth_user_id ? '<span class="badge b-ok">가입</span>' : '<span class="badge b-mute">미가입</span>'}</td>
        <td>${e.auth_user_id ? `<button type="button" class="lk2 bad" data-reset="${esc(e.emp_no)}" data-name="${esc(e.name)}">PIN 초기화</button>` : ''}</td></tr>`).join('')}
    </table></div></section></div>`;
}

// ══ 설정 탭 ══
function settingsTab() {
  return `<div class="grid"><section class="panel"><h2>유류대 단가 (원/km)</h2>
    <p class="k" style="margin:0">분기마다 한 줄 넣으세요. 출장 시작일 기준으로 가장 최근 단가가 쓰여요.</p>
    <table><tr><th>적용 시작일</th><th class="n">단가</th><th>메모</th></tr>${(S.fuel || []).map(r => `<tr><td>${esc(r.start_date)}</td><td class="n">${r.rate}</td><td>${esc(r.note || '')}</td></tr>`).join('')}</table>
    <div class="row3"><input class="in" type="date" id="fuelDate"><input class="in" id="fuelRate" inputmode="numeric" placeholder="단가"><input class="in" id="fuelNote" placeholder="메모"></div>
    <button type="button" class="btn" id="fuelSave">단가 저장</button></section>
    <section class="panel"><h2>앱 주소</h2><p class="k" style="margin:0">직원에게 이 주소를 보내 주세요. 휴대폰에서 열고 "홈 화면에 추가"를 누르면 앱처럼 쓸 수 있어요.</p>
      <input class="in" readonly value="${esc(new URL('../app/', location.href).href)}"><button type="button" class="btn line" id="copyUrl">주소 복사</button></section></div>`;
}

// ══ 그리기 · 불러오기 ══
function render() {
  document.querySelectorAll('#tabs button').forEach(b => b.setAttribute('aria-pressed', b.dataset.tab === S.tab));
  $('main').innerHTML = S.tab === 'trips' ? tripsTab() : S.tab === 'staff' ? staffTab() : settingsTab();
}
async function loadEmps() { const { data, error } = await sb.from('employees').select('emp_no,name,branch,active,is_admin,auth_user_id').order('name'); if (error) throw error; S.emps = data; }
async function loadTrips() { S.trips = (await api('admin.trips')).trips; }
async function loadDetail(id) { S.sel = id; S.detail = await api('admin.trip', { trip_id: id }); }
async function reload() { await Promise.all([loadTrips(), S.sel ? loadDetail(S.sel) : null]); render(); }

// ══ 누름 ══
$('tabs').onclick = async e => {
  const b = e.target.closest('[data-tab]'); if (!b) return;
  S.tab = b.dataset.tab;
  if (S.tab === 'settings') { const { data } = await sb.from('fuel_rates').select('*').order('start_date', { ascending: false }); S.fuel = data || []; }
  render();
};
$('logout').onclick = async () => { await sb.auth.signOut(); location.href = '../app/'; };
$('main').addEventListener('click', async e => {
  const el = e.target.closest('button, [data-trip]'); if (!el) return;
  const f = S.form, d = S.detail;
  if (el.dataset.trip) { await run(() => loadDetail(el.dataset.trip)); render(); $('detail')?.scrollIntoView({ behavior: 'smooth' }); return; }
  if (el.dataset.unpick) { f.match.splice(+el.dataset.i, 1); return render(); }
  if (el.id === 'mkTrip') return makeTrip();
  // 현황 처리
  if (el.dataset.pdf) { const w = window.open('', '_blank'); const r = await run(() => api('claim', { claim_id: el.dataset.pdf })); if (r?.pdf && w) w.location = r.pdf; else w?.close(); return; }
  if (el.dataset.remake) { const r = await run(() => api('admin.remake_pdf', { claim_id: el.dataset.remake }), 'PDF를 다시 만들었어요'); if (r?.pdf) window.open(r.pdf, '_blank'); return; }
  if (el.dataset.ok) { await run(() => api('admin.set_status', { claim_id: el.dataset.ok, status: '확인완료' }), '확인완료'); return reload(); }
  if (el.dataset.undo) { await run(() => api('admin.set_status', { claim_id: el.dataset.undo, status: '제출' }), '제출 상태로 되돌렸어요'); return reload(); }
  if (el.dataset.fix) return fixDialog(el.dataset.fix, el.dataset.name);
  if (el.dataset.rm) { if (!confirm(`${el.dataset.name} 님을 이 출장 대상자에서 뺄까요?`)) return; await run(() => api('admin.remove_member', { trip_id: d.trip.id, emp_no: el.dataset.rm }), '뺐어요'); return reload(); }
  if (el.id === 'okAll') {
    const ids = d.people.filter(p => p.claim?.status === '제출').map(p => p.claim.id);
    if (!confirm(`확인 대기 ${ids.length}건을 모두 확인완료로 바꿀까요? PDF를 먼저 살펴봤는지 확인하세요.`)) return;
    for (const id of ids) await run(() => api('admin.set_status', { claim_id: id, status: '확인완료' }));
    toast(`${ids.length}건 확인완료`); return reload();
  }
  if (el.id === 'copyMissing') { const names = d.people.filter(p => !p.claim).map(p => p.name).join(', '); await navigator.clipboard.writeText(names).catch(() => {}); return toast('미제출자 이름을 복사했어요: ' + names); }
  if (el.id === 'csv') return downloadCsv();
  if (el.id === 'addMem') return addMembersDialog();
  if (el.id === 'editTrip') return deadlineDialog();
  if (el.id === 'close') { if (!confirm('출장을 마감할까요? 확인완료 건은 마감으로 바뀌고 직원은 더 고칠 수 없어요.')) return; await run(() => api('admin.close_trip', { trip_id: d.trip.id }), '마감했어요'); return reload(); }
  if (el.id === 'reopen') { await run(() => api('admin.close_trip', { trip_id: d.trip.id, closed: false }), '마감을 풀었어요'); return reload(); }
  if (el.id === 'delTrip') { if (!confirm(`'${d.trip.name}' 출장을 지울까요?`)) return; if (await run(() => api('admin.delete_trip', { trip_id: d.trip.id }), '지웠어요')) { S.sel = null; S.detail = null; } return reload(); }
  // 직원
  if (el.id === 'imp') {
    const r = await run(() => api('admin.import_employees', { text: $('impText').value }));
    if (r) { await loadEmps(); render(); $('impResult').innerHTML = `<div class="note ok">${r.saved}명 저장했어요.</div>${r.skipped.length ? `<div class="note warn">확인할 줄:<br>${r.skipped.map(esc).join('<br>')}</div>` : ''}`; }
    return;
  }
  if (el.dataset.reset) { if (!confirm(`${el.dataset.name} 님의 PIN을 초기화할까요? 다음에 앱에서 [처음 왔어요]로 새 PIN을 정해요.`)) return; await run(() => api('admin.reset_pin', { emp_no: el.dataset.reset }), 'PIN을 초기화했어요'); await loadEmps(); return render(); }
  // 설정
  if (el.id === 'fuelSave') { await run(() => api('admin.set_fuel', { start_date: $('fuelDate').value, rate: $('fuelRate').value, note: $('fuelNote').value }), '저장했어요'); const { data } = await sb.from('fuel_rates').select('*').order('start_date', { ascending: false }); S.fuel = data || []; return render(); }
  if (el.id === 'copyUrl') { await navigator.clipboard.writeText(new URL('../app/', location.href).href).catch(() => {}); return toast('주소를 복사했어요'); }
});
$('main').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.dataset.trip) e.target.click(); });
$('main').addEventListener('input', e => {
  const t = e.target, f = S.form;
  if (t.id === 'staffQ') { S.staffQ = t.value; const pos = t.selectionStart; render(); $('staffQ').focus(); $('staffQ').setSelectionRange(pos, pos); return; }
  if (!f) return;
  if (t.id === 'f_paste') { f.paste = t.value; f.match = matchPaste(t.value); $('matchBox').innerHTML = matchHtml(f.match, 'form'); return; }
  if (t.id?.startsWith('f_')) { f[t.id.slice(2)] = t.value; return; }
  if (t.name === 'mm') { f.mealMode = t.value; return render(); }
  if (t.dataset.mday) { f.mealDays[t.dataset.mday] = t.value; return; }
});
$('main').addEventListener('change', async e => {
  const t = e.target, f = S.form;
  if (f && t.id?.startsWith('f_') && t.id !== 'f_paste') {   // 날짜·식수·목적을 바꾸면 출장명·날짜별 식수 다시 그림
    f[t.id.slice(2)] = t.value;
    if (t.id === 'f_start' && (!f.end || f.end < f.start)) f.end = f.start;
    return render();
  }
  if (t.dataset.pick === 'form') { f.match[+t.dataset.i].pick = t.value; return render(); }
  if (t.dataset.pick === 'dlg') { S.dlgMatch[+t.dataset.i].pick = t.value; return; }
  if (t.id === 'copySel') {
    const src = S.trips.find(x => x.id === t.value); if (!src) { S.form = newForm(); return render(); }
    const det = await run(() => api('admin.trip', { trip_id: src.id })); if (!det) return;
    S.form = newForm(src);
    const meals = det.trip.trip_meals || [];
    const all = meals.find(m => !m.day);
    if (all) { S.form.mealMode = 'all'; S.form.mealAll = String(all.meals); } else if (!meals.length) S.form.mealMode = 'none';
    S.form.paste = det.people.map(p => p.emp_no + ' ' + p.name).join('\n'); S.form.match = matchPaste(S.form.paste);
    render(); toast('복사했어요. 날짜만 고르면 돼요.'); $('f_start')?.focus();
  }
});

async function makeTrip() {
  const f = S.form;
  if (!f.purpose.trim() || !f.destination.trim() || !f.start) return toast('목적·출장지·기간을 넣어 주세요.');
  if (f.match.some(x => x.hits.length > 1 && !x.pick)) return toast('같은 이름인 사람을 골라 주세요.');
  const members = f.match.filter(x => x.pick).map(x => x.pick);
  if (!members.length && !confirm('대상자 없이 출장을 만들까요? 나중에 더할 수 있어요.')) return;
  const meals = f.mealMode === 'all' ? (f.mealAll === '' ? null : Number(f.mealAll)) : f.mealMode === 'day' ? f.mealDays : null;
  const miss = f.match.filter(x => !x.hits.length).map(x => x.raw);
  const r = await run(() => api('admin.create_trip', { purpose: f.purpose.trim(), destination: f.destination.trim(), start_date: f.start, end_date: f.end || f.start, lodging: f.lodging, meals, deadline: f.deadline || null, members: members.join('\n') }));
  if (!r) return;
  toast(`'${r.trip.name}' 만들었어요 · 대상자 ${r.added}명${miss.length ? ` · 명단에 없는 ${miss.length}명은 빠짐` : ''}`);
  S.form = newForm(); await loadTrips(); await loadDetail(r.trip.id); render();
}
function fixDialog(id, name) {
  const dlg = $('dlg');
  dlg.innerHTML = `<h3>${esc(name)} 님에게 보완요청</h3><label class="field"><span>무엇을 고쳐야 하나요? (직원 앱에 그대로 보여요)</span><textarea class="in" id="fixMemo" placeholder="예: 10/16 통행료 영수증을 올려 주세요"></textarea></label>
    <div class="acts" style="margin-top:12px"><button type="button" class="btn bad" id="fixGo">보완요청 보내기</button><button type="button" class="btn ghost" id="dlgX">닫기</button></div>`;
  dlg.showModal(); $('fixMemo').focus();
  $('dlgX').onclick = () => dlg.close();
  $('fixGo').onclick = async () => { const m = $('fixMemo').value.trim(); if (!m) return toast('내용을 적어 주세요.'); if (await run(() => api('admin.set_status', { claim_id: id, status: '보완요청', memo: m }), '보완요청을 보냈어요')) { dlg.close(); reload(); } };
}
function addMembersDialog() {
  const dlg = $('dlg'); S.dlgMatch = [];
  dlg.innerHTML = `<h3>대상자 더하기</h3><label class="field"><span>이름 또는 사번을 붙여넣으세요</span><textarea class="in" id="dlgPaste"></textarea></label><div id="dlgMatch"></div>
    <div class="acts" style="margin-top:12px"><button type="button" class="btn" id="dlgGo">더하기</button><button type="button" class="btn ghost" id="dlgX">닫기</button></div>`;
  dlg.showModal();
  $('dlgPaste').oninput = e => { S.dlgMatch = matchPaste(e.target.value); $('dlgMatch').innerHTML = matchHtml(S.dlgMatch, 'dlg'); };
  $('dlgMatch').onclick = e => { const b = e.target.closest('[data-unpick]'); if (b) { S.dlgMatch.splice(+b.dataset.i, 1); $('dlgMatch').innerHTML = matchHtml(S.dlgMatch, 'dlg'); } };
  $('dlgX').onclick = () => dlg.close();
  $('dlgGo').onclick = async () => {
    const ids = S.dlgMatch.filter(x => x.pick).map(x => x.pick); if (!ids.length) return toast('더할 사람이 없어요.');
    const r = await run(() => api('admin.add_members', { trip_id: S.detail.trip.id, members: ids.join('\n') }));
    if (r) { toast(`${r.added}명 더했어요`); dlg.close(); reload(); }
  };
}
function deadlineDialog() {
  const dlg = $('dlg'), t = S.detail.trip;
  dlg.innerHTML = `<h3>마감일 바꾸기</h3><label class="field"><span>청구 마감일 (비우면 종료일 + 7일)</span><input class="in" type="date" id="dlgDl" value="${esc(t.deadline || '')}"></label>
    <div class="acts" style="margin-top:12px"><button type="button" class="btn" id="dlgGo">저장</button><button type="button" class="btn ghost" id="dlgX">닫기</button></div>`;
  dlg.showModal(); $('dlgX').onclick = () => dlg.close();
  $('dlgGo').onclick = async () => { if (await run(() => api('admin.update_trip', { trip_id: t.id, deadline: $('dlgDl').value }), '저장했어요')) { dlg.close(); reload(); } };
}
async function downloadCsv() {
  const t = S.detail.trip;
  const { data, error } = await sb.from('claims').select('emp_no,status,branch,bank,account,holder,totals,employees(name)').eq('trip_id', t.id);
  if (error) return toast(error.message);
  const q = v => '"' + String(v ?? '').replace(/"/g, '""') + '"';
  const head = ['사번', '성명', '소속', '상태', '은행', '계좌번호', '예금주', '운임', '일비', '숙박비', '식비', '기타', '합계'];
  const lines = data.map(c => [c.emp_no, c.employees?.name, c.branch, c.status, c.bank, c.account, c.holder, c.totals.fare, c.totals.daily, c.totals.lodging, c.totals.meal, c.totals.etc, c.totals.total].map(q).join(','));
  const blob = new Blob(['﻿' + [head.map(q).join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `${t.name}_입금목록.csv`;
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// ── 시작: 로그인 확인 ──
function loginHtml(err) {
  return `<div class="panel center"><h2>담당자 로그인</h2><p class="k">직원 앱과 같은 사번·PIN으로 들어와요.</p>
    <label class="field"><span>사번</span><input class="in" id="lEmp" inputmode="numeric"></label>
    <label class="field"><span>PIN</span><input class="in" id="lPin" type="password" inputmode="numeric" maxlength="6"></label>
    ${err ? `<div class="note bad">${esc(err)}</div>` : ''}<button type="button" class="btn" id="lGo">들어가기</button>
    <a href="../app/" class="k">처음이면 직원 앱에서 PIN을 먼저 정하세요</a></div>`;
}
async function start(err) {
  const { data } = await sb.auth.getSession();
  if (!data.session) {
    $('main').innerHTML = loginHtml(err); $('tabs').hidden = true;
    $('lGo').onclick = async () => {
      const { error } = await sb.auth.signInWithPassword({ email: $('lEmp').value.trim() + '@trip.local', password: $('lPin').value.trim() });
      start(error ? '사번이나 PIN이 맞지 않아요.' : '');
    };
    return;
  }
  try {
    const r = await api('me');
    if (!r.me.is_admin) { $('main').innerHTML = `<div class="panel center"><h2>담당자만 쓰는 화면이에요</h2><a class="btn" href="../app/">직원 앱으로</a></div>`; $('tabs').hidden = true; return; }
    S.me = r.me; S.branches = r.branches; $('who').textContent = r.me.name + ' 님'; $('tabs').hidden = false;
    await Promise.all([loadEmps(), loadTrips()]);
    render();
  } catch (e) { $('main').innerHTML = `<div class="panel center"><div class="note bad">${esc(e.message)}</div><button type="button" class="btn" onclick="location.reload()">다시 시도</button></div>`; }
}
start();
